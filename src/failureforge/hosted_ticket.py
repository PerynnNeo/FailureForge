"""Mint one-time browser handoffs from inside a trusted workspace host."""
from __future__ import annotations

import argparse
from contextlib import closing
import hashlib
import json
import os
from pathlib import Path
import re
import secrets
import sqlite3
import sys
import time
from urllib.parse import urlsplit


DESTINATIONS = {"project": "/#/projects/new", "shelf": "/#/projects/new?example=shelf",
                "workspace": "/#/workspace", "campaign": "/#/campaigns/new"}
HEX64 = re.compile(r"[a-f0-9]{64}")


def connect(root: Path):
    root.mkdir(mode=0o700, parents=True, exist_ok=True)
    db = sqlite3.connect(root / "launch-tickets.sqlite3", timeout=5)
    db.execute("CREATE TABLE IF NOT EXISTS tickets(digest TEXT PRIMARY KEY, owner TEXT, start TEXT, origin TEXT, expires INTEGER)")
    return db


def mint(root: Path, identity: str, start: str, origin: str) -> str:
    if not HEX64.fullmatch(identity):
        raise ValueError("Invalid workspace identity.")
    owner = hashlib.sha256(b"failureforge-visitor-v1\0" + bytes.fromhex(identity)).hexdigest()
    return mint_for_owner(root, owner, start, origin)


def mint_for_owner(root: Path, owner: str, start: str, origin: str) -> str:
    """Trusted host operation. Browser requests can redeem only the generated one-time ticket."""
    if not HEX64.fullmatch(owner) or start not in DESTINATIONS:
        raise ValueError("Invalid workspace identity or launch destination.")
    parsed = urlsplit(origin)
    if (parsed.scheme != "https" or not parsed.hostname or parsed.username is not None or parsed.password is not None
            or parsed.query or parsed.path or parsed.fragment or not re.fullmatch(r"[A-Za-z0-9.-]+(?::[0-9]+)?", parsed.netloc)):
        raise ValueError("The workspace handoff needs its exact HTTPS launch origin.")
    ticket = secrets.token_hex(32)
    digest = hashlib.sha256(ticket.encode("ascii")).hexdigest()
    now = int(time.time())
    with closing(connect(root)) as db, db:
        db.execute("BEGIN IMMEDIATE")
        db.execute("DELETE FROM tickets WHERE expires <= ?", (now,))
        if db.execute("SELECT count(*) FROM tickets").fetchone()[0] >= 64:
            raise ValueError("The host has too many pending workspace launches. Retry in 90 seconds.")
        db.execute("INSERT INTO tickets VALUES(?,?,?,?,?)", (digest, owner, start, origin, now + 90))
    return ticket


def redeem(root: Path, ticket: str, origin: str) -> tuple[str, str] | None:
    if not HEX64.fullmatch(ticket):
        return None
    digest = hashlib.sha256(ticket.encode("ascii")).hexdigest()
    with closing(connect(root)) as db, db:
        db.execute("BEGIN IMMEDIATE")
        row = db.execute("SELECT owner,start FROM tickets WHERE digest=? AND origin=? AND expires>?",
                         (digest, origin, time.time())).fetchone()
        if row:
            db.execute("DELETE FROM tickets WHERE digest=?", (digest,))
    return row


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--start", required=True, choices=tuple(DESTINATIONS))
    parser.add_argument("--origin", default=os.environ.get("FAILUREFORGE_LAUNCH_ORIGIN", ""),
                        help="Exact HTTPS origin of the launch page")
    method = parser.add_mutually_exclusive_group()
    method.add_argument("--identity-file", type=Path, help="Read the visitor secret from this file instead of stdin")
    method.add_argument("--owner-digest", help="Accept a one-way owner identifier from the trusted launcher")
    args = parser.parse_args()
    root = Path(os.environ.get("FAILUREFORGE_DATA_DIR", "data"))
    try:
        if args.owner_digest is not None:
            ticket = mint_for_owner(root, args.owner_digest, args.start, args.origin)
        else:
            identity = (args.identity_file.read_text(encoding="ascii") if args.identity_file else sys.stdin.readline(67)).strip()
            ticket = mint(root, identity, args.start, args.origin)
    except ValueError as exc:
        parser.error(str(exc))
    print(json.dumps({"ticket": ticket}))


if __name__ == "__main__":
    main()
