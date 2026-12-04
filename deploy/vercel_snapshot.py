"""Build the public, read-only demo using the reviewed judge fixture and Python's standard library."""
from __future__ import annotations

import argparse
import hashlib
import io
import json
import re
import zipfile
from html import escape
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
DEPLOY = ROOT / "deploy"
BUNDLE = ROOT / "submission/devpost/FailureForge-judge-build.zip"
BUNDLE_SHA256 = "f4aea45406a632a1a2f2d30cf6eb514a500da528369bd83014861523ac7b3199"
BOWL_SHA256 = "5c6e3adc2a9431c2dd32efcef13d0f30ee55ba541dd9487c0b794cbf48d2e492"
PREFIX = "FailureForge-judge/"
DIST = PREFIX + "apps/web/dist/"
CASE_ARCHIVE = DIST + "examples/bowl-archive.zip"
EXAMPLES = ("bowl-frame.png", "bowl-pair.json", "rtx5090-pilot.json", "recording-credits.txt",
            "nist-physical-trial.json", "nist-prediction.json")


def sha(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def open_judge() -> zipfile.ZipFile:
    with BUNDLE.open("rb") as source:
        digest = hashlib.sha256()
        for block in iter(lambda: source.read(1024 * 1024), b""):
            digest.update(block)
    if digest.hexdigest() != BUNDLE_SHA256:
        raise ValueError("The judge archive differs from the reviewed public fixture.")
    return zipfile.ZipFile(BUNDLE)


def write_changed(path: Path, data: bytes):
    if path.exists() and path.read_bytes() == data:
        return
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_bytes(data)


def build(web: Path) -> None:
    if not (web / "index.html").is_file():
        raise ValueError("Build the web application before adding the public demo.")
    # Git checkouts may materialize tracked text with CRLF on Windows.
    route_bytes = (DEPLOY / "vercel_routes.json").read_bytes().replace(b"\r\n", b"\n")
    routes = json.loads(route_bytes)
    with open_judge() as judge, zipfile.ZipFile(DEPLOY / "demo_responses.zip") as prepared:
        meta = json.loads(prepared.read("sources.json"))
        if meta["bundle_sha256"] != BUNDLE_SHA256 or meta["routes_sha256"] != sha(route_bytes):
            raise ValueError("Public route manifest and saved API responses belong to different builds.")
        original = judge.read(CASE_ARCHIVE)
        if sha(original) != BOWL_SHA256:
            raise ValueError("The original robot archive differs from the published RTX 5090 receipt.")
        with zipfile.ZipFile(io.BytesIO(original)) as bowl:
            for route in sorted(set(routes.values())):
                if not re.fullmatch(r"/_demo/[0-9a-f]{64}\.[a-z0-9]+", route):
                    raise ValueError("Invalid static target in the reviewed route map")
                name = route.rsplit("/", 1)[1]
                source, member = meta["objects"][name]
                if source == "judge":
                    content = original if member == CASE_ARCHIVE else judge.read(member)
                elif source == "bowl":
                    content = bowl.read(member)
                elif source == "response":
                    content = prepared.read(member)
                else:
                    raise ValueError("Unrecognized demo evidence source")
                if sha(content) != name.split(".")[0]:
                    raise ValueError("Checksum mismatch for public demo asset " + name)
                write_changed(web / "_demo" / name, content)

        links_bytes = judge.read(PREFIX + "judge-links.json")
        links = json.loads(links_bytes)
        write_changed(web / "judge-links.json", links_bytes)
        for name in EXAMPLES:
            data = judge.read(DIST + "examples/" + name)
            if name == "rtx5090-pilot.json":
                # The full published pilot also contains historical setup diagnostics,
                # including an installation path. Expose just the two replay receipts.
                pilot = json.loads(data)
                data = (json.dumps({k:pilot[k] for k in ("standalone_verification", "isolated_bundle_replays")},
                                   ensure_ascii=False, indent=2) + "\n").encode()
            write_changed(web / "_demo/evidence" / name, data)
        notices = [judge.read(PREFIX + "THIRD_PARTY_NOTICES.md"), b"FailureForge application license", judge.read(PREFIX + "LICENSE")]
        for name in ("react.txt", "react-dom.txt", "scheduler.txt", "vite.txt"):
            notices.extend((name.encode(), judge.read(PREFIX + "web-component-licenses/" + name)))
        write_changed(web / "_demo/evidence/third-party-notices.txt", b"\n\n".join(notices))
        guide = (DEPLOY / "demo_guide.html").read_text(encoding="utf-8")
        for key, value in links.items():
            guide = guide.replace("{{" + key + "}}", "/" + escape(value, quote=True))
        if "{{" in guide:
            raise ValueError("The demo index references an unknown link.")
        write_changed(web / "demo.html", guide.encode())
        evidence = judge.read(DIST + "bowl-evidence.html").decode("utf-8")
        evidence = evidence.replace("/judge.html", "/demo.html").replace("/examples/", "/_demo/evidence/")
        evidence = evidence.replace("Read the RTX 5090 receipt", "Read the RTX 5090 replay receipts")
        export_route = "/api" + links["Bowl case"][1:] + "/export"
        evidence = evidence.replace("/_demo/evidence/bowl-archive.zip", routes[export_route])
        write_changed(web / "bowl-evidence.html", evidence.encode())
    print(f"Prepared {len(routes)} public read routes and {len(set(routes.values()))} verified static objects at {web}.")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--web-dir", type=Path, default=ROOT / "apps/web/dist")
    build(parser.parse_args().web_dir.resolve())
