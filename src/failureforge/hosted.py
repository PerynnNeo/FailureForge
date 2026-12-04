"""Single-process ASGI origin for isolated, persistent browser workspaces."""
from __future__ import annotations

import asyncio
from contextlib import asynccontextmanager
from dataclasses import dataclass, field
import hmac
import logging
import os
from pathlib import Path
import re
import secrets
import shutil
import time
from urllib.parse import parse_qs

from fastapi import FastAPI, HTTPException, Request
from starlette.datastructures import MutableHeaders
from starlette.responses import HTMLResponse, JSONResponse, RedirectResponse
from starlette.staticfiles import StaticFiles

from .api import create_app
from .hosted_ticket import DESTINATIONS, redeem
from .simulation.synthetic import SyntheticRunner
from .worker.engine import Worker


COOKIE = "__Host-failureforge-workspace"
IDENTIFIER = re.compile(r"[a-f0-9]{32}")
DAY = 86400


def setting(name: str, default: int) -> int:
    value = int(os.environ.get("FAILUREFORGE_GUEST_" + name, default))
    if value < 1:
        raise ValueError(f"FAILUREFORGE_GUEST_{name} must be positive")
    return value


class GuestStorage:
    def __init__(self, root: Path):
        self.root = root / "visitors"
        self.root.mkdir(parents=True, exist_ok=True, mode=0o700)
        keyfile = self.root / ".cookie-key"
        try:
            fd = os.open(keyfile, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
        except FileExistsError:
            pass
        else:
            with os.fdopen(fd, "wb") as f:
                f.write(secrets.token_bytes(32))
        self.secret = keyfile.read_bytes()
        if len(self.secret) != 32:
            raise RuntimeError("The persistent guest signing key is invalid.")
        self.retention_days = setting("RETENTION_DAYS", 30)
        self.max_saved = setting("MAX_WORKSPACES", 256)
        self.max_bytes = setting("STORAGE_MIB", 256) * 1024 * 1024

    def sign(self, identifier: str) -> str:
        signature = hmac.digest(self.secret, identifier.encode("ascii"), "sha256").hex()
        return f"{identifier}.{signature}"

    def identify(self, token: str, *, touch: bool = False) -> str | None:
        identifier = token.split(".", 1)[0]
        if not IDENTIFIER.fullmatch(identifier) or not token.isascii() or not hmac.compare_digest(self.sign(identifier), token):
            return None
        marker = self.root / identifier / ".last-access"
        try:
            elapsed = time.time() - marker.stat().st_mtime
            if elapsed >= self.retention_days * DAY:
                return None
            if touch and elapsed > 60:
                marker.touch(exist_ok=True)
        except FileNotFoundError:
            return None
        return identifier

    def allocate(self, active: set[str], owner: str | None = None) -> str:
        saved = 0
        for path in self.root.iterdir():
            if not IDENTIFIER.fullmatch(path.name) or path.is_symlink() or not path.is_dir():
                continue
            marker = path / ".last-access"
            last_access = (marker if marker.exists() else path).stat().st_mtime
            if path.name not in active and time.time() - last_access >= self.retention_days * DAY:
                shutil.rmtree(path)
            else:
                saved += 1
                ownership = path / ".launch-owner"
                if owner and ownership.exists() and ownership.read_text(encoding="ascii") == owner:
                    marker.touch()
                    return path.name
        if saved >= self.max_saved:
            raise HTTPException(503, "All stored visitor workspaces are in use. Existing workspaces remain available.")
        identifier = secrets.token_hex(16)
        directory = self.root / identifier
        directory.mkdir(mode=0o700)
        (directory / ".last-access").touch()
        if owner:
            (directory / ".launch-owner").write_text(owner, encoding="ascii")
        return identifier

    def check_size(self, identifier: str) -> None:
        size = 0
        for root, _, files in os.walk(self.root / identifier):
            for name in files:
                try:
                    size += (Path(root) / name).stat().st_size
                except FileNotFoundError:
                    continue  # Temporary render and SQLite journal files are short-lived.
            if size >= self.max_bytes:
                raise HTTPException(507, "This workspace reached its storage allowance. Existing evidence is available for export.")


@dataclass
class Runtime:
    app: FastAPI
    lifespan: object
    requests: int = 0
    last_access: float = field(default_factory=time.monotonic)
    writes: asyncio.Lock = field(default_factory=asyncio.Lock)
    stop: asyncio.Event = field(default_factory=asyncio.Event)
    diagnostic: asyncio.Task | None = None

    def has_work(self) -> bool:
        with self.app.state.cameras.lock:
            if self.app.state.cameras.pending:
                return True
        with self.app.state.store.connection() as db:
            services = self.app.state.scenarios
            now = time.time()
            for table, thread in (("project_runs", services.runs.thread), ("scenario_batches", services.thread)):
                if thread and thread.is_alive() and db.execute(
                    f"SELECT 1 FROM {table} WHERE status='queued' OR (status='running' AND expires>?) LIMIT 1", (now,)
                ).fetchone():
                    return True
            # An outside GPU worker owns its own durable queue; the local runtime
            # only executes synthetic benchmark jobs. Stale leases can be recovered on resume.
            return bool(self.diagnostic and not self.diagnostic.done() and db.execute("""
                SELECT 1 FROM jobs j JOIN campaigns c ON c.id=j.campaign_id WHERE c.backend='synthetic'
                AND (j.status='queued' OR (j.status='running' AND j.lease_until>?)) LIMIT 1
            """, (now,)).fetchone())

    async def run_diagnostics(self):
        worker = Worker(self.app.state.store, self.app.state.artifacts, SyntheticRunner())
        while not self.stop.is_set():
            if await asyncio.to_thread(worker.run_once):
                continue
            try:
                await asyncio.wait_for(self.stop.wait(), timeout=2)
            except asyncio.TimeoutError:
                pass

    async def close(self):
        self.stop.set()
        if self.diagnostic:
            try:
                await self.diagnostic
            except Exception:
                logging.getLogger(__name__).exception("Guest diagnostic worker stopped")
        await self.lifespan.__aexit__(None, None, None)


class Visitors:
    def __init__(self, root: Path, web: Path):
        self.storage = GuestStorage(root)
        self.web = web
        self.max_active = setting("MAX_ACTIVE", 4)
        self.runtimes: dict[str, Runtime] = {}
        self.lock = asyncio.Lock()

    async def session(self, token: str, create: bool, owner: str | None = None) -> str | None:
        async with self.lock:
            identifier = self.storage.identify(token, touch=True)
            if create and not identifier:
                # Close long-idle runtimes so an expired directory can be reclaimed.
                for key, rt in list(self.runtimes.items()):
                    if not rt.requests and not self.storage.identify(self.storage.sign(key)) and not await asyncio.to_thread(rt.has_work):
                        await rt.close()
                        del self.runtimes[key]
                identifier = await asyncio.to_thread(self.storage.allocate, set(self.runtimes), owner)
            return identifier

    @asynccontextmanager
    async def lease(self, token: str):
        async with self.lock:
            identifier = self.storage.identify(token, touch=True)
            if not identifier:
                raise HTTPException(401, "Open a visitor workspace to access its projects.")
            rt = self.runtimes.get(identifier)
            if rt is None:
                if len(self.runtimes) >= self.max_active:
                    for key, candidate in sorted(self.runtimes.items(), key=lambda item: item[1].last_access):
                        if not candidate.requests and not await asyncio.to_thread(candidate.has_work):
                            await candidate.close()
                            del self.runtimes[key]
                            break
                    else:
                        raise HTTPException(503, "The simulation host is busy. Retry shortly.", headers={"Retry-After":"3"})
                app = await asyncio.to_thread(create_app, self.storage.root / identifier, self.web)
                lifespan = app.router.lifespan_context(app)
                await lifespan.__aenter__()
                rt = Runtime(app, lifespan)
                rt.diagnostic = asyncio.create_task(rt.run_diagnostics())
                self.runtimes[identifier] = rt
            rt.requests += 1
            rt.last_access = time.monotonic()
        try:
            yield identifier, rt
        finally:
            rt.last_access = time.monotonic()
            rt.requests -= 1

    async def close(self):
        for rt in self.runtimes.values():
            await rt.close()
        self.runtimes.clear()


def create_hosted_app(data_dir: str | Path | None = None, web_dir: str | Path | None = None):
    """Serve normal API routes against the calling visitor's data only. Run one ASGI process per volume."""
    root = Path(data_dir or os.environ.get("FAILUREFORGE_DATA_DIR", "data")).resolve()
    web = Path(web_dir) if web_dir else Path(__file__).resolve().parents[2] / "apps/web/dist"
    visitors = Visitors(root, web)
    api_token = os.environ.get("FAILUREFORGE_API_TOKEN", "")
    origin_token = os.environ.get("FAILUREFORGE_ORIGIN_TOKEN", "")
    ticket_only = os.environ.get("FAILUREFORGE_GUEST_TICKET_ONLY") == "1"
    origins = {s.strip() for s in os.environ.get("FAILUREFORGE_ORIGINS", "").split(",") if s.strip()}

    @asynccontextmanager
    async def lifespan(_):
        try:
            yield
        finally:
            await visitors.close()

    app = FastAPI(lifespan=lifespan, docs_url=None, redoc_url=None, openapi_url=None)

    @app.api_route("/api/workspace/health", methods=["GET", "HEAD"])
    async def health():
        return {"status": "ok", "mode": "guest"}

    def set_session(response, identifier):
        response.set_cookie(COOKIE, visitors.storage.sign(identifier), max_age=visitors.storage.retention_days * DAY,
                            path="/", httponly=True, secure=True, samesite="strict")

    @app.post("/api/workspace/enter")
    async def enter(request: Request):
        origin = request.headers.get("origin", "")
        if not origin.startswith("https://"):
            raise HTTPException(403, "Use the workbench launch page to enter this workspace.")
        if request.headers.get("content-type", "").split(";",1)[0].strip() != "application/x-www-form-urlencoded":
            raise HTTPException(415, "This endpoint accepts a workspace handoff form.")
        body = bytearray()
        async for chunk in request.stream():
            if len(body) + len(chunk) > 256:
                raise HTTPException(413, "The workspace handoff form exceeds its limit.")
            body.extend(chunk)
        try:
            form = parse_qs(body.decode("ascii"), strict_parsing=True, max_num_fields=1)
        except (UnicodeDecodeError, ValueError):
            form = {}
        tickets = form.get("ticket", [])
        claimed = await asyncio.to_thread(redeem, root, tickets[0], origin) if len(tickets) == 1 else None
        if not claimed:
            raise HTTPException(403, "This workspace launch expired or has already been used. Launch again.")
        owner, start = claimed
        identifier = await visitors.session("", create=True, owner=owner)
        response = RedirectResponse(DESTINATIONS[start], status_code=303, headers={"Referrer-Policy":"no-referrer"})
        set_session(response, identifier)
        return response

    @app.api_route("/api/workspace/session", methods=["GET", "POST"])
    async def session(request: Request):
        identifier = await visitors.session(request.cookies.get(COOKIE, ""), request.method == "POST" and not ticket_only)
        if request.method == "POST" and ticket_only and not identifier:
            raise HTTPException(401, "Launch this workspace from FailureForge to sign in.")
        response = JSONResponse({"active": bool(identifier), "retention_days": visitors.storage.retention_days})
        if request.method == "POST" and identifier:
            set_session(response, identifier)
        return response

    @app.api_route("/", methods=["GET", "HEAD"])
    @app.api_route("/index.html", methods=["GET", "HEAD"])
    async def index():
        try:
            html = (web / "index.html").read_text(encoding="utf-8")
        except FileNotFoundError:
            raise HTTPException(503, "The hosted web application has not been built.")
        marker = '<meta name="failureforge-hosted-workspace" content="guest">'
        return HTMLResponse(html.replace("</head>", marker + "</head>", 1), headers={"Cache-Control":"private, no-store"})

    if web.is_dir():
        app.mount("/", StaticFiles(directory=web))

    async def gateway(scope, receive, send):
        if scope["type"] != "http" or not (scope["path"] == "/api" or scope["path"].startswith("/api/")):
            return await app(scope, receive, send)
        request = Request(scope)

        async def private_send(event):
            if event["type"] == "http.response.start":
                headers = MutableHeaders(scope=event)
                headers["Cache-Control"] = "private, no-store"
                headers["Vercel-CDN-Cache-Control"] = "no-store"
                headers["X-Content-Type-Options"] = "nosniff"
            await send(event)

        try:
            if origin_token and not hmac.compare_digest(request.headers.get("authorization", "").encode(), f"Bearer {origin_token}".encode()):
                raise HTTPException(401, "Origin authentication required.")
            write = request.method not in ("GET", "HEAD", "OPTIONS")
            origin = request.headers.get("origin")
            handoff = scope["path"] == "/api/workspace/enter"
            own_origin = f"https://{request.headers.get('host','')}"
            if write and not handoff and (request.headers.get("sec-fetch-site") == "cross-site" or
                                          (origin and origin not in origins and origin != own_origin)):
                raise HTTPException(403, "Origin is not allowed.")
            if handoff or scope["path"] in ("/api/workspace/health", "/api/workspace/session"):
                return await app(scope, receive, private_send)
            async with visitors.lease(request.cookies.get(COOKIE, "")) as (identifier, rt):
                # The guest can never select a store via a URL, body or request header.
                # We also validate the sandbox's dynamically assigned HTTPS origin above.
                headers = [(k,v) for k,v in scope["headers"] if k not in (b"authorization", b"cookie", b"origin")]
                if api_token:
                    headers.append((b"authorization", f"Bearer {api_token}".encode()))
                child = {**scope, "headers":headers}
                if write:
                    async with rt.writes:
                        await asyncio.to_thread(visitors.storage.check_size, identifier)
                        return await rt.app(child, receive, private_send)
                return await rt.app(child, receive, private_send)
        except HTTPException as exc:
            response = JSONResponse({"detail": exc.detail}, status_code=exc.status_code, headers=exc.headers)
            await response(scope, receive, private_send)

    return gateway
