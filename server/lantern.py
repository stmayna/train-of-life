#!/usr/bin/env python3
"""Train of Life — lantern words API.

Stdlib only (http.server + sqlite3). Binds 127.0.0.1; sits behind the
Cloudflare tunnel hostname api.train.mayden.id. No raw IPs stored: a salted
hash is kept only for rate limiting. Words are public by nature — this is the
one place they live, and the owner can delete any line with moderate.py.
"""
import hashlib
import json
import os
import re
import secrets
import sqlite3
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import urlparse

HERE = os.path.dirname(os.path.abspath(__file__))
DATA = os.environ.get("TOL_DATA", os.path.join(HERE, "data"))
DB = os.path.join(DATA, "words.db")
SALT_FILE = os.path.join(DATA, "salt")
HOST = "127.0.0.1"
PORT = int(os.environ.get("TOL_PORT", "8790"))

ALLOWED = {"https://train.mayden.id", "https://train-of-life.pages.dev"}
for _o in os.environ.get("TOL_EXTRA_ORIGINS", "").split(","):
    if _o.strip():
        ALLOWED.add(_o.strip())
MAX_LEN, MIN_LEN = 60, 2
GAP = 90          # seconds between two words from the same address
DAY_CAP = 12      # words per address per day
TOTAL_CAP = 5000  # the track has room for this many, then it sleeps
KEEP = 400        # newest N words handed out to the scene

os.makedirs(DATA, exist_ok=True)
if not os.path.exists(SALT_FILE):
    with open(SALT_FILE, "w") as f:
        f.write(secrets.token_hex(32))
    os.chmod(SALT_FILE, 0o600)
with open(SALT_FILE) as f:
    SALT = f.read().strip()


def db():
    con = sqlite3.connect(DB, timeout=5)
    con.execute("PRAGMA journal_mode=WAL")
    con.execute(
        """CREATE TABLE IF NOT EXISTS words(
               id INTEGER PRIMARY KEY AUTOINCREMENT,
               text TEXT NOT NULL,
               created_at INTEGER NOT NULL,
               ip_hash TEXT NOT NULL)"""
    )
    con.execute("CREATE INDEX IF NOT EXISTS idx_words_ip ON words(ip_hash, created_at)")
    return con


LOCK = threading.Lock()
CTRL = re.compile(r"[\x00-\x1f\x7f-\x9f]")
LINK = re.compile(r"(https?://|www\.|://)", re.IGNORECASE)


def clean(text):
    """Return a tidy single line, or None when it does not qualify."""
    if not isinstance(text, str):
        return None
    t = CTRL.sub(" ", text)
    t = re.sub(r"\s+", " ", t).strip()
    if LINK.search(t):
        return None
    if len(t) < MIN_LEN or len(t) > MAX_LEN:
        return None
    if not any(ch.isalnum() for ch in t):
        return None
    return t


class Handler(BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"
    server_version = "lantern"
    sys_version = ""

    def log_message(self, *args):
        pass  # quiet: no request logs, no addresses

    def _origin(self):
        o = self.headers.get("Origin", "")
        return o if o in ALLOWED else None

    def _send(self, code, obj, origin=None):
        body = json.dumps(obj, ensure_ascii=False).encode("utf-8")
        self.send_response(code)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("Referrer-Policy", "no-referrer")
        if origin:
            self.send_header("Access-Control-Allow-Origin", origin)
            self.send_header("Vary", "Origin")
        self.end_headers()
        self.wfile.write(body)

    def do_OPTIONS(self):
        o = self._origin()
        self.send_response(204 if o else 403)
        if o:
            self.send_header("Access-Control-Allow-Origin", o)
            self.send_header("Vary", "Origin")
            self.send_header("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
            self.send_header("Access-Control-Allow-Headers", "Content-Type")
            self.send_header("Access-Control-Max-Age", "86400")
        self.send_header("Content-Length", "0")
        self.end_headers()

    def do_GET(self):
        origin = self._origin()
        if urlparse(self.path).path != "/words":
            return self._send(404, {"error": "not found"}, origin)
        con = db()
        try:
            rows = con.execute(
                "SELECT text, created_at FROM words ORDER BY id DESC LIMIT ?", (KEEP,)
            ).fetchall()
        finally:
            con.close()
        rows.reverse()
        self._send(200, {"words": [{"t": t, "at": at} for t, at in rows]}, origin)

    def _ip_hash(self):
        ip = self.headers.get("CF-Connecting-IP") or self.client_address[0]
        return hashlib.sha256((SALT + ip).encode()).hexdigest()[:32]

    def do_POST(self):
        origin = self._origin()
        if urlparse(self.path).path != "/words":
            return self._send(404, {"error": "not found"}, origin)
        if not origin:
            return self._send(403, {"error": "origin"}, None)
        try:
            n = int(self.headers.get("Content-Length", "0"))
        except ValueError:
            n = 0
        if n <= 0 or n > 2048:
            return self._send(413, {"error": "too big"}, origin)
        try:
            data = json.loads(self.rfile.read(n).decode("utf-8"))
        except Exception:
            return self._send(400, {"error": "bad json"}, origin)
        t = clean(data.get("text") if isinstance(data, dict) else None)
        if t is None:
            return self._send(400, {"error": "2 to 60 characters, plain words, no links"}, origin)

        h = self._ip_hash()
        now = int(time.time())
        with LOCK:
            con = db()
            try:
                con.execute("BEGIN IMMEDIATE")
                total = con.execute("SELECT COUNT(*) FROM words").fetchone()[0]
                if total >= TOTAL_CAP:
                    con.rollback()
                    return self._send(503, {"error": "the track is full tonight"}, origin)
                last = con.execute(
                    "SELECT MAX(created_at) FROM words WHERE ip_hash=?", (h,)
                ).fetchone()[0]
                if last and now - last < GAP:
                    con.rollback()
                    return self._send(429, {"error": "slow down"}, origin)
                day = con.execute(
                    "SELECT COUNT(*) FROM words WHERE ip_hash=? AND created_at>?",
                    (h, now - 86400),
                ).fetchone()[0]
                if day >= DAY_CAP:
                    con.rollback()
                    return self._send(429, {"error": "that is enough for today"}, origin)
                cur = con.execute(
                    "INSERT INTO words(text, created_at, ip_hash) VALUES(?,?,?)", (t, now, h)
                )
                con.commit()
                wid = cur.lastrowid
            finally:
                con.close()
        self._send(201, {"ok": True, "id": wid, "t": t}, origin)

    def do_PUT(self):
        self._send(405, {"error": "method"}, None)


class Server(ThreadingHTTPServer):
    daemon_threads = True
    allow_reuse_address = True


if __name__ == "__main__":
    srv = Server((HOST, PORT), Handler)
    print(f"lantern api on http://{HOST}:{PORT}", flush=True)
    srv.serve_forever()
