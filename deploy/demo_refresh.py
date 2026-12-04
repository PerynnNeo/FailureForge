"""Rebuild the allowlisted public read responses from the pinned judge archive, never from a running workspace.

Run with the project's Python dependencies. The ordinary Vercel build only needs vercel_snapshot.py.
"""
from __future__ import annotations

import asyncio
from contextlib import ExitStack
import io
import json
import os
from pathlib import Path
import re
import sys
import tempfile
from unittest.mock import patch
from urllib.parse import urlsplit
import zipfile

from vercel_snapshot import BOWL_SHA256, BUNDLE_SHA256, CASE_ARCHIVE, DEPLOY, PREFIX, ROOT, open_judge, sha

sys.path.insert(0, str(ROOT / "src"))
from failureforge.api import create_app
from failureforge.project_camera import CameraReplays


def canonical(data):
    return json.dumps(data, ensure_ascii=False, sort_keys=True, separators=(",", ":"), allow_nan=False).encode()


def add_to_zip(archive, name, data):
    entry = zipfile.ZipInfo(name, date_time=(1980, 1, 1, 0, 0, 0))
    entry.compress_type = zipfile.ZIP_DEFLATED
    entry.external_attr = 0o644 << 16
    archive.writestr(entry, data)


class Capture:
    def __init__(self, app):
        self.app = app
        self.routes = {}
        self.objects = {}
        self.responses = {}

    def add(self, url, content, suffix, source, member=None):
        name = sha(content) + "." + suffix
        self.routes[url] = "/_demo/" + name
        self.objects[name] = [source, member or name]
        if source == "response":
            self.responses[name] = content

    async def get(self, path, *, suffix="json", required=True):
        target = urlsplit(path)
        scope = {"type":"http", "asgi":{"version":"3.0", "spec_version":"2.4"}, "method":"GET",
                 "scheme":"http", "path":target.path, "raw_path":target.path.encode(), "root_path":"",
                 "query_string":target.query.encode(), "headers":[(b"host", b"localhost")],
                 "client":("127.0.0.1", 4000), "server":("localhost", 80), "http_version":"1.1"}
        body = bytearray()
        status = None

        async def receive():
            await asyncio.Event().wait()

        async def send(event):
            nonlocal status
            if event["type"] == "http.response.start":
                status = event["status"]
            elif event["type"] == "http.response.body":
                body.extend(event["body"])
        await asyncio.wait_for(self.app(scope, receive, send), timeout=30)
        if status != 200:
            if not required and status in (404, 409, 422):
                return None
            raise RuntimeError(f"Failed public read {path}: HTTP {status}, {bytes(body[:180])!r}")
        if suffix == "json":
            result = json.loads(body)
            if path.startswith("/api/episodes/") and path.endswith("/trace"):
                # The browser plots the recorded action vectors. Keep those at full
                # precision. The original downloadable archive contains every state array.
                result = {key:result[key] for key in ("episode_id", "backend", "actions")}
            self.add(path, canonical(result), suffix, "response")
            return result
        if suffix == "zip":
            # Reproducible ZIP headers for the current API-generated project export.
            buf = io.BytesIO()
            with zipfile.ZipFile(io.BytesIO(body)) as original, zipfile.ZipFile(buf, "w") as normalized:
                for member in original.namelist():
                    add_to_zip(normalized, member, original.read(member))
            body = buf.getvalue()
        self.add(path, bytes(body), suffix, "response")
        return bytes(body)


def restore_seed(root, judge, bowl):
    seed = PREFIX + "sample-data/"
    for member in judge.namelist():
        if member.startswith(seed):
            target = root / member[len(seed):]
            target.parent.mkdir(parents=True, exist_ok=True)
            target.write_bytes(judge.read(member))
    for member in bowl.namelist():
        if not re.fullmatch(r"episodes/episode_[0-9a-f]{32}/[a-z_]+\.(?:mp4|npz|json)", member):
            continue
        dest = root / "artifacts" / member
        dest.parent.mkdir(parents=True, exist_ok=True)
        dest.write_bytes(bowl.read(member))


def camera_cache(root, judge):
    """Camera caches include the byte hash of the renderer's source files.

    The packaged camera worker and the host checkout may use different line endings.
    Reuse the footage only after confirming every renderer input matches.
    """
    from failureforge import project_camera
    source = Path(project_camera.__file__).parent
    names = ["camera_render.py","camera_mesh.py","camera_scene.py","project_camera.py",
             "project_camera_fields.py","project_camera_motion.py","project_replay.py"]
    files = [source / name for name in names] + sorted((source / "visual_models").glob("*/manifest.json"))
    for path in files:
        old = judge.read(PREFIX + "src/failureforge/" + path.relative_to(source).as_posix())
        if old.replace(b"\r\n", b"\n") != path.read_bytes().replace(b"\r\n", b"\n"):
            raise RuntimeError("Re-record project camera evidence for the changed renderer: " + path.name)
    cache = root / "project-camera-replays"
    packaged, = cache.iterdir()
    implementation = CameraReplays(None, cache)
    implementation.pool.shutdown(wait=True)
    if packaged != implementation.root:
        packaged.rename(implementation.root)
    return packaged.name, implementation.root


async def collect(c, judge, bowl, camera_root, original_renderer):
    for path in ["/api/health", "/api/catalog", "/api/projects/catalog"]:
        await c.get(path)
    campaigns = await c.get("/api/campaigns")
    campaign, = campaigns["items"]
    await c.get("/api/campaigns/" + campaign["id"])
    case_id = campaign["cases"][0]["id"]
    case = await c.get("/api/cases/" + case_id)
    assert len(case["episodes"]) == 72 and case["confirmation_summary"]["denominator"] == 10
    c.add("/api/cases/" + case_id + "/export", judge.read(CASE_ARCHIVE), "zip", "judge", CASE_ARCHIVE)
    for job in campaign["jobs"]:
        await c.get("/api/jobs/" + job["id"])
    for episode in case["episodes"]:
        await c.get("/api/episodes/" + episode["id"] + "/trace")
        for role in ("main_video", "wrist_video"):
            item = next(f for f in episode["artifact_manifest"]["files"] if f["role"] == role)
            member = "episodes/" + episode["id"] + "/" + item["path"]
            data = bowl.read(member)
            if sha(data) != item["sha256"]:
                raise RuntimeError("Unverified recording " + member)
            c.add(episode["artifacts"][role], data, "mp4", "bowl", member)

    batches = await c.get("/api/project-campaigns?limit=200&offset=0")
    await c.get("/api/project-campaigns")
    for b in batches["items"]:
        base = "/api/project-campaigns/" + b["project_id"] + "/" + b["suite_id"]
        await c.get(base)
        await c.get(base + "/coverage")
    listings = await c.get("/api/projects")
    for listed in listings["items"]:
        pid = listed["id"]
        base = "/api/projects/" + pid
        project = await c.get(base)
        history = await c.get(base + "/revisions")
        for rev in history["items"]:
            await c.get(base + "/revisions/" + str(rev["revision"]))
        await c.get(base + "/export")
        await c.get("/api/project-campaigns/" + pid + "/coverage/catalog")
        for asset in project["assets"]:
            member = PREFIX + "sample-data/project-assets/" + asset["id"] + ".blob"
            data = judge.read(member)
            assert sha(data) == asset["sha256"]
            c.add(base + "/assets/" + asset["id"], data, "bin", "judge", member)
        for suffix in ("/replay-pair", "/sweeps/catalog", "/sweeps", "/environment-matrices"):
            await c.get(base + suffix)
        history = await c.get(base + "/scenarios")
        for batch in history["batches"]:
            await c.get(base + "/scenarios?generation=" + batch["id"])
            await c.get(base + "/scenarios/batches/" + batch["id"] + "/results")
        runs = (await c.get(base + "/analysis"))["runs"]
        for suite in sorted({row["suite_id"] for row in runs if row.get("suite_id")}):
            await c.get(base + "/analysis-suite/" + suite)
        for row in runs:
            run = row["id"]
            path = base + "/analysis/" + run
            await c.get(path)
            await c.get(path + "/replay-geometry", required=False)
            await c.get(path + "/bundle", suffix="zip")
            await c.get(path + "/hardware-trials", required=False)
            await c.get(path + "/hardware-trials/template.csv", suffix="csv", required=False)
            predictions = await c.get(path + "/hardware-trials/predictions", required=False)
            for pred in (predictions or {}).get("predictions", []):
                await c.get(path + "/hardware-trials/predictions/" + pred["id"])
            for other in [None] + [r["id"] for r in runs if r["id"] != run]:
                if other:
                    await c.get(path + "/compare/" + other)
                camera = path + "/camera-replay" + ("/with/" + other if other else "")
                meta = await c.get(camera)
                for view in meta.get("views", []):
                    body = await c.get(view["url"], suffix="mp4")
                    digest = sha(body)
                    name = digest + ".mp4"
                    candidates = [p for p in camera_root.glob("*/" + view["id"] + ".mp4") if sha(p.read_bytes()) == digest]
                    payload = candidates[0].relative_to(camera_root).as_posix()
                    member = PREFIX + "sample-data/project-camera-replays/" + original_renderer + "/" + payload
                    c.add(view["url"], body, "mp4", "judge", member)
                    c.responses.pop(name, None)
    assert len(listings["items"]) == 3


def main():
    with tempfile.TemporaryDirectory() as tmp, open_judge() as judge, ExitStack() as stack:
        root = Path(tmp)
        original = judge.read(CASE_ARCHIVE)
        if sha(original) != BOWL_SHA256:
            raise RuntimeError("Wrong bowl export")
        bowl = stack.enter_context(zipfile.ZipFile(io.BytesIO(original)))
        restore_seed(root, judge, bowl)
        renderer, camera_root = camera_cache(root, judge)
        # Ignore all local account and provider settings and never contact an LLM.
        stack.enter_context(patch.dict(os.environ))
        for key in [key for key in os.environ if key.startswith("FAILUREFORGE_")]:
            del os.environ[key]
        app = create_app(root, root / "no-web")
        provider = app.state.scenarios.provider
        stack.enter_context(patch.object(provider, "status", return_value={
            "available":False, "model":provider.model, "digest":None, "detail":"The public demo serves saved scenarios."}))
        # Only recorded camera data can be played on the static deployment,
        # regardless of the refresh machine's optional renderer installations.
        stack.enter_context(patch("failureforge.project_camera.shutil.which", return_value=None))
        # Stable preparation report metadata, anchored to the saved judge distribution.
        stack.enter_context(patch("failureforge.projects.utc_now", return_value="2026-12-04T16:52:26+00:00"))
        capture = Capture(app)
        asyncio.run(collect(capture, judge, bowl, camera_root, renderer))
        app.state.scenarios.close()
        if len(capture.routes) > 2000:
            raise RuntimeError("Public routes exceed the deployment budget.")
        routes = (json.dumps(capture.routes, sort_keys=True, indent=2) + "\n").encode()
        manifest = {"bundle_sha256": BUNDLE_SHA256, "routes_sha256":sha(routes), "objects":capture.objects}
        for body in capture.responses.values():
            if any(secret in body for secret in (b"C:\\\\Users\\\\", b"/home/mango/", b"/opt/failureforge/", b'"lease_token"', b'"relative_dir"')):
                raise RuntimeError("The public snapshot includes a private workspace field or path.")
        with zipfile.ZipFile(DEPLOY / "demo_responses.zip", "w") as archive:
            add_to_zip(archive, "sources.json", canonical(manifest))
            for name, data in sorted(capture.responses.items()):
                add_to_zip(archive, name, data)
        (DEPLOY / "vercel_routes.json").write_bytes(routes)
        print(f"Captured {len(capture.routes)} read routes from the immutable judge archive.")


if __name__ == "__main__":
    main()
