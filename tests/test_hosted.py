from concurrent.futures import ThreadPoolExecutor
import hashlib
import importlib.util
import os
import secrets
import shutil
import time

import pytest
from fastapi.testclient import TestClient

from failureforge.hosted import COOKIE, create_hosted_app
from failureforge.hosted_ticket import mint, mint_for_owner, redeem
from failureforge.persistence import Store


HOST = "https://workspace.example.org"
LAUNCH = "https://failureforge.example.org"
PROJECT = {"name": "Enclosed sensor", "entry_stage": "prototype", "analysis_type": "thermal",
           "goal": "Check the enclosure temperature", "success_criteria": "Keep the sensor below its temperature limit"}


def test_trusted_launcher_digest_resumes_the_same_owner(tmp_path):
    identity = secrets.token_hex(32)
    owner = hashlib.sha256(b'failureforge-visitor-v1\0' + bytes.fromhex(identity)).hexdigest()
    for ticket in (mint(tmp_path, identity, 'project', LAUNCH), mint_for_owner(tmp_path, owner, 'project', LAUNCH)):
        assert redeem(tmp_path, owner, LAUNCH) is None
        assert redeem(tmp_path, ticket, LAUNCH) == (owner, 'project')


def restore(client, token):
    client.cookies.clear()
    client.cookies.set(COOKIE, token, domain="workspace.example.org", path="/")


def test_two_visitors_upload_run_and_resume_in_separate_stores(tmp_path, monkeypatch):
    monkeypatch.setenv("FAILUREFORGE_API_TOKEN", "server-only-test-token")
    monkeypatch.setenv("FAILUREFORGE_GUEST_MAX_ACTIVE", "1")
    app = create_hosted_app(tmp_path, tmp_path / "no-web")
    with TestClient(app, base_url=HOST) as client:
        assert client.get("/api/workspace/health").status_code == 200
        assert client.get("/api/projects", headers={"Authorization":"Bearer server-only-test-token"}).status_code == 401
        assert not client.get("/api/workspace/session").json()["active"]
        assert client.post("/api/workspace/session", headers={"Origin":"https://another.example"}).status_code == 403
        start = client.post("/api/workspace/session", headers={"Origin": HOST})
        cookie_header = start.headers["set-cookie"].lower()
        assert all(attr in cookie_header for attr in ("secure", "httponly", "path=/", "samesite=strict"))
        assert "domain=" not in cookie_header
        first = client.cookies.get(COOKIE)
        project = client.post("/api/projects", json=PROJECT, headers={"Origin": HOST})
        assert project.status_code == 201, project.text
        url = "/api/projects/" + project.json()["id"]
        upload = client.post(url + "/assets?filename=trial.csv&kind=measurements", content=b"time_s,temperature_k\n0,297",
                             headers={"Content-Type":"application/octet-stream"})
        assert upload.status_code == 201, upload.text
        asset = url + "/assets/" + upload.json()["assets"][0]["id"]
        assert client.get(asset).content.startswith(b"time_s")
        example = next(item["example"] for item in client.get(url + "/analysis").json()["adapters"] if item["id"] == "thermal_rod")
        run = client.post(url + "/analysis", json={"adapter":"thermal_rod", "inputs":example,
                          "label":"visitor simulation", "expected_revision":upload.json()["revision"]})
        assert run.status_code == 202, run.text
        run_url = url + "/analysis/" + run.json()["id"]
        deadline = time.monotonic() + 30
        while time.monotonic() < deadline:
            record = client.get(run_url).json()
            if record["status"] not in ("queued", "running"):
                break
            time.sleep(0.05)
        assert record["status"] == "completed", record
        assert client.get(run_url + "/bundle").content[:2] == b"PK"
        if shutil.which("ffmpeg") and importlib.util.find_spec("mujoco"):
            camera = run_url + "/camera-replay"
            assert client.post(camera).status_code == 200
            deadline = time.monotonic() + 160
            while time.monotonic() < deadline:
                video = client.get(camera).json()
                if video["status"] != "rendering":
                    break
                time.sleep(0.25)
            assert video["status"] == "ready", video
            assert {item["id"] for item in video["views"]} == {"main", "detail"}
            for view in video["views"]:
                sample = client.get(view["url"], headers={"Range":"bytes=0-31"})
                assert sample.status_code == 206 and b"ftyp" in sample.content

        client.cookies.clear()
        assert client.post("/api/workspace/session").status_code == 200
        second = client.cookies.get(COOKIE)
        assert first != second
        assert client.get("/api/projects").json()["items"] == []
        for private in (url, asset, run_url, run_url + "/bundle", run_url + "/camera-replay/main.mp4"):
            assert client.get(private).status_code == 404
        restore(client, first[:32] + second[32:])
        assert client.get(url).status_code == 401
        restore(client, first)
        assert client.get(run_url).json()["evidence_hash"] == record["evidence_hash"]
        assert "no-store" in client.get(url).headers["Cache-Control"]

    with TestClient(create_hosted_app(tmp_path), base_url=HOST) as restarted:
        restore(restarted, first)
        assert restarted.get(url).json()["name"] == PROJECT["name"]
        assert restarted.get(asset).content.endswith(b"297")


def test_ticket_bound_to_origin_target_and_owner_across_hostnames(tmp_path, monkeypatch):
    monkeypatch.setenv("FAILUREFORGE_GUEST_TICKET_ONLY", "1")
    web = tmp_path / "dist"
    web.mkdir()
    (web / "index.html").write_text("<html><head></head><body></body></html>")
    identity = secrets.token_hex(32)
    ticket = mint(tmp_path, identity, "shelf", LAUNCH)
    headers = {"Origin":LAUNCH, "Sec-Fetch-Site":"cross-site"}
    with TestClient(create_hosted_app(tmp_path, web), base_url=HOST) as client:
        for entry in ("/", "/index.html"):
            assert 'name="failureforge-hosted-workspace" content="guest"' in client.get(entry).text
        assert client.post("/api/workspace/session").status_code == 401
        assert client.post("/api/workspace/enter", data={"ticket":ticket}, headers={"Origin":HOST}).status_code == 403
        good = client.post("/api/workspace/enter", data={"ticket":ticket}, headers=headers, follow_redirects=False)
        assert good.status_code == 303 and good.headers["location"] == "/#/projects/new?example=shelf"
        assert client.post("/api/workspace/enter", data={"ticket":ticket}, headers=headers).status_code == 403
        assert client.post("/api/workspace/session").json()["active"]
        assert client.post("/api/projects", json=PROJECT, headers={"Origin": HOST}).status_code == 201
    new_host = "https://resumed.example.org"
    preview = "https://preview.example.org"
    with TestClient(create_hosted_app(tmp_path, web), base_url=new_host) as client:
        assert client.get("/api/projects").status_code == 401
        ticket = mint(tmp_path, identity, "campaign", preview)
        resumed = client.post("/api/workspace/enter", data={"ticket":ticket}, headers={"Origin":preview}, follow_redirects=False)
        assert resumed.status_code == 303 and resumed.headers["location"] == "/#/campaigns/new"
        assert [p["name"] for p in client.get("/api/projects").json()["items"]] == [PROJECT["name"]]
        client.cookies.clear()
        other = mint(tmp_path, secrets.token_hex(32), "workspace", preview)
        assert client.post("/api/workspace/enter", data={"ticket":other}, headers={"Origin":preview}, follow_redirects=False).status_code == 303
        assert client.get("/api/projects").json()["items"] == []


def test_ticket_only_one_claimant_and_expired_or_invalid_ticket_rejected(tmp_path, monkeypatch):
    owner = secrets.token_hex(32)
    for bad in ("http://test", "https://host.tld/path", "https://name@host.tld"):
        with pytest.raises(ValueError):
            mint(tmp_path, owner, "project", bad)
    with pytest.raises(ValueError):
        mint(tmp_path, owner, "https://another.example", LAUNCH)
    ticket = mint(tmp_path, owner, "project", LAUNCH)
    with ThreadPoolExecutor(max_workers=4) as pool:
        claims = list(pool.map(lambda _: redeem(tmp_path, ticket, LAUNCH), range(4)))
    assert sum(x is not None for x in claims) == 1
    expired = mint(tmp_path, owner, "project", LAUNCH)
    now = time.time()
    monkeypatch.setattr("failureforge.hosted_ticket.time.time", lambda: now + 95)
    assert redeem(tmp_path, expired, LAUNCH) is None
    assert redeem(tmp_path, "../absent", LAUNCH) is None


def test_guest_limits_expiry_and_cache_boundary(tmp_path, monkeypatch):
    monkeypatch.setenv("FAILUREFORGE_GUEST_MAX_WORKSPACES", "1")
    monkeypatch.setenv("FAILUREFORGE_GUEST_RETENTION_DAYS", "1")
    monkeypatch.setenv("FAILUREFORGE_GUEST_STORAGE_MIB", "1")
    with TestClient(create_hosted_app(tmp_path), base_url=HOST) as client:
        client.post("/api/workspace/session")
        token = client.cookies.get(COOKIE)
        folder = tmp_path / "visitors" / token.split(".")[0]
        (folder / "filled").write_bytes(b"x" * 1024**2)
        assert client.post("/api/projects", json=PROJECT).status_code == 507
        assert client.get("/api/projects").status_code == 200
        client.cookies.clear()
        assert client.post("/api/workspace/session").status_code == 503
        assert not client.cookies
        old = time.time() - 2 * 86400
        os.utime(folder / ".last-access", (old, old))
        assert client.post("/api/workspace/session").status_code == 200
        assert not folder.exists()
        restore(client, token)
        assert client.get("/api/projects").status_code == 401


def test_no_gpu_returns_execution_gate_and_stale_gpu_queue_does_not_pin_guest(tmp_path, monkeypatch):
    monkeypatch.setenv("FAILUREFORGE_GUEST_MAX_ACTIVE", "1")
    with TestClient(create_hosted_app(tmp_path), base_url=HOST) as client:
        client.post("/api/workspace/session")
        token = client.cookies.get(COOKIE)
        readiness = client.get("/api/health").json()
        assert not readiness["workers"]["libero"]["online"] and not readiness["readiness"]["qualified"]
        result = client.post("/api/campaigns", json={"backend":"libero"},
                             headers={"Idempotency-Key":"guest-live-benchmark"})
        assert result.status_code == 409 and "qualification" in result.json()["detail"]
        # Emulate a restored persistent queue originally created on a qualified GPU host.
        store = Store(tmp_path / "visitors" / token.split(".")[0] / "failureforge.sqlite3")
        store.create_campaign({"backend":"libero"}, "old-live-benchmark")
        client.cookies.clear()
        client.post("/api/workspace/session")
        assert client.get("/api/projects").status_code == 200
