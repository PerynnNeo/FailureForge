"""Build the repository-root Vercel project using the Build Output API v3."""
import json
import os
from pathlib import Path
import re
import shutil
import subprocess
import sys
import tempfile
from urllib.parse import parse_qsl, urlsplit


ROOT = Path(__file__).resolve().parents[1]
WEB = ROOT / "apps" / "web"
READ = ["GET", "HEAD"]


def public_routes(recordings, static):
    """Match specific recorded queries before the default response for a path."""
    by_path = {}
    for source, target in recordings.items():
        url = urlsplit(source)
        if not url.path.startswith("/api/") or url.netloc or url.fragment:
            raise ValueError(f"Unexpected recorded route: {source}")
        asset = (static / target.lstrip("/")).resolve()
        if not target.startswith("/") or static.resolve() not in asset.parents or not asset.is_file():
            raise ValueError(f"Missing public response for {source}: {target}")
        query = dict(parse_qsl(url.query, strict_parsing=True)) if url.query else {}
        by_path.setdefault(url.path, []).append((query, target))

    routes = []
    for path, variants in sorted(by_path.items()):
        keys = {key for query, _ in variants for key in query}
        for query, target in sorted(variants, key=lambda variant: -len(variant[0])):
            rule = {"src": "^" + re.escape(path) + "$", "methods": READ, "dest": target}
            if query:
                rule["has"] = [{"type": "query", "key": k, "value": re.escape(v)} for k, v in sorted(query.items())]
            if keys - query.keys():
                rule["missing"] = [{"type": "query", "key": k} for k in sorted(keys - query.keys())]
            if path.endswith("/export") and target.endswith(".zip"):
                rule["headers"] = {"Content-Disposition": 'attachment; filename="failureforge-case.zip"'}
            routes.append(rule)
    for code, methods, detail in [
        (404, READ, "This resource is not part of the recorded demo."),
        (405, None, "The public demo is read-only. Open a private workbench to run new tests."),
    ]:
        name = f"/_demo/error-{code}.json"
        asset = static / name.lstrip("/")
        asset.parent.mkdir(parents=True, exist_ok=True)
        asset.write_text(json.dumps({"detail": detail}), encoding="utf-8")
        rule = {"src": "^/api(?:/.*)?$", "dest": name, "status": code}
        if methods:
            rule["methods"] = methods
        else:
            rule["headers"] = {"Allow": "GET, HEAD"}
        routes.append(rule)
    routes.extend([{"src": "^/$", "methods": READ, "dest": "/index.html"}, {"handle": "filesystem"}])
    if len(routes) > 2048:
        raise ValueError("The recording manifest exceeds the Vercel route limit.")
    return routes


def private_routes(from_env):
    origin = urlsplit(from_env.get("FAILUREFORGE_BACKEND_ORIGIN", ""))
    if (origin.scheme != "https" or not origin.hostname or origin.username is not None
            or origin.password is not None or origin.path not in ("", "/") or origin.query or origin.fragment
            or not re.fullmatch(r"[A-Za-z0-9.-]+(?::[0-9]+)?", origin.netloc)):
        raise ValueError("Private mode needs FAILUREFORGE_BACKEND_ORIGIN set to an HTTPS origin without a path or credentials.")
    if origin.hostname in {from_env.get(k) for k in ("VERCEL_URL", "VERCEL_BRANCH_URL", "VERCEL_PROJECT_PRODUCTION_URL")}:
        raise ValueError("The backend origin must be different from the Vercel site.")
    # The authenticated upstream serves the app and same-origin API together.
    # Its auth challenge and media range responses pass through the external rewrite.
    return [{"src": "^/(.*)$", "dest": f"https://{origin.netloc}/$1",
             "headers": {"Cache-Control": "private, no-store", "Vercel-CDN-Cache-Control": "no-store"}}]


def build():
    mode = os.environ.get("FAILUREFORGE_DEPLOY_MODE", "demo")
    if mode not in ("demo", "private"):
        raise ValueError("FAILUREFORGE_DEPLOY_MODE must be demo or private.")
    if mode == "demo" and os.environ.get("FAILUREFORGE_BACKEND_ORIGIN"):
        raise ValueError("Select private mode explicitly when configuring a backend origin.")
    parent = ROOT / ".vercel"
    parent.mkdir(exist_ok=True)
    with tempfile.TemporaryDirectory(prefix="build-", dir=parent) as scratch:
        output = Path(scratch) / "output"
        static = output / "static"
        static.mkdir(parents=True)
        if mode == "demo":
            npm = shutil.which("npm.cmd" if os.name == "nt" else "npm")
            if not npm:
                raise RuntimeError("Install Node.js and npm before running the build.")
            subprocess.run([npm, "run", "build", "--", "--outDir", str(static)], cwd=WEB,
                           env={**os.environ, "VITE_FAILUREFORGE_PUBLIC_DEMO": "1"}, check=True)
            subprocess.run([sys.executable, str(ROOT / "deploy/vercel_snapshot.py"), "--web-dir", str(static)], cwd=ROOT, check=True)
            recordings = json.loads((ROOT / "deploy/vercel_routes.json").read_text(encoding="utf-8"))
            if not recordings or not (static / "index.html").is_file():
                raise ValueError("The public workbench build is incomplete.")
            routes = public_routes(recordings, static)
            from vercel_live import package
            routes = package(ROOT, output, Path(scratch), npm) + routes
        else:
            routes = private_routes(os.environ)
        (output / "config.json").write_text(json.dumps({"version": 3, "routes": routes}, indent=2), encoding="utf-8")
        destination = parent / "output"
        previous = Path(scratch) / "previous"
        if destination.exists():
            # A cached build can live on a different container filesystem layer.
            shutil.move(destination, previous)
        try:
            output.rename(destination)
        except OSError:
            if previous.exists():
                previous.rename(destination)
            raise
    print(f"Prepared Vercel {mode} deployment in .vercel/output ({len(routes)} routing rules).")


if __name__ == "__main__":
    build()
