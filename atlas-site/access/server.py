"""Small WSGI service for Atlas. The static site never serves private archive bytes."""

from datetime import timedelta
import json
from functools import lru_cache
import os
from pathlib import Path
import re
import secrets
import sqlite3
import time
from urllib.parse import urlsplit

from argon2 import PasswordHasher
from argon2.exceptions import VerifyMismatchError
from flask import Flask, Response, abort, jsonify, request, send_file
from werkzeug.exceptions import HTTPException

from scripts.archive import SERIES, data_filename, read_catalog, utc
from .store import (archive_path, cleanup, connect, database_path, digest, initialize, iso,
                    profile, throttle, enqueue, verify_code, NETWORKS)

SESSION_SECONDS = 12 * 3600
CLI_SECONDS = 15 * 60
TICKET_SECONDS = 60
PASSWORDS = PasswordHasher()
# Unknown emails still run Argon2 verification so they follow the same expensive path as a bad password.
DUMMY_HASH = PASSWORDS.hash(secrets.token_urlsafe(32))
EMAIL = re.compile(r"[a-z0-9.!#$%&'*+/=?^_{}|~-]{1,64}@[a-z0-9-]+(?:\.[a-z0-9-]+)+")
RESOURCE = re.compile(r"(?:[a-z0-9-]+/){3}[0-9TZ_-]+(?:/r[1-9]\d*)?/"
                      r"(?:[a-zA-Z0-9_-]+\.(?:zip|rmp|ndjson\.gz)|manifest\.json)")


@lru_cache(maxsize=1)
def release_index(published, file_identity):
    """Reindex only after catalog replacement, never cache an account or a permission."""
    index = {}
    fields = ("network", "dataset", "scope", "startUtc", "endUtc", "snapshotHeight",
              "snapshotTimeUtc", "format", "fileName", "bytes", "sha256")
    for row in read_catalog(published)["releases"]:
        if isinstance(row, dict) and isinstance(row.get("path"), str):
            index[row["path"]] = {k: row[k] for k in fields if k in row}
    return index


def catalog_networks(published):
    """Resolve inventory from the private catalog, independent of browser selections."""
    path = published / "catalog.json"
    try:
        if path.is_symlink():
            return []
        stat = path.stat()
        index = release_index(published, (stat.st_dev, stat.st_ino, stat.st_size, stat.st_mtime_ns, stat.st_ctime_ns))
        return sorted({r["network"] for r in index.values() if (r.get("network"), r.get("dataset")) in SERIES})
    except (ValueError, OSError):
        return []


def released_file(published, resource, expected=None):
    """Only exact catalog members can be served. No filesystem fallback for old URLs."""
    if not isinstance(resource, str) or len(resource) > 512 or not RESOURCE.fullmatch(resource):
        abort(404)
    folder, name = resource.rsplit("/", 1)
    catalog = published / "catalog.json"
    try:
        if catalog.is_symlink():
            abort(404)
        stat = catalog.stat()
        # The publisher replaces catalog.json atomically. Include the inode so even a
        # same-size correction invalidates this worker’s cached index.
        identity = (stat.st_dev, stat.st_ino, stat.st_size, stat.st_mtime_ns, stat.st_ctime_ns)
        row = release_index(published, identity).get(folder)
    except FileNotFoundError:
        abort(404)
    except (OSError, ValueError):
        abort(503)
    network, dataset, scope, window = folder.split("/", 3)
    if (not row or (network, dataset) not in SERIES or
            (network, dataset, scope) != (row.get("network"), row.get("dataset"), row.get("scope"))):
        abort(404)
    filename = row.get("fileName", "data.ndjson.gz")
    if name not in (filename, "manifest.json"):
        abort(404)
    if dataset != "abci-state":
        try:
            start, end = utc(row.get("startUtc")), utc(row.get("endUtc"))
        except ValueError:
            abort(404)
        canonical = row["startUtc"].replace(":", "") + "_" + row["endUtc"].replace(":", "")
        if start.minute or start.second or end - start != timedelta(hours=1) or window.split("/")[0] != canonical:
            abort(404)
        if row.get("format") == "zip" and filename != data_filename(row):
            abort(404)
    elif "snapshotTimeUtc" in row:
        if "snapshotHeight" not in row or filename != data_filename(row) or window != str(row["snapshotHeight"]):
            abort(404)
    if not isinstance(row.get("sha256"), str) or not re.fullmatch("[0-9a-f]{64}", row["sha256"]):
        abort(404)
    # A corrected release keeps its URL. Bind both the ZIP and its manifest ticket
    # to the ZIP checksum the user saw when selecting the file.
    if expected is not None and expected != row["sha256"]:
        abort(409)
    path = published / resource
    if path.resolve() != path or not path.is_file():
        abort(404)
    if name == filename and path.stat().st_size != row.get("bytes"):
        abort(409)
    return path


def create_app(*, origin=None, database=None, published=None, accelerated=None, local=False):
    site = origin or os.environ["ATLAS_SITE_ORIGIN"]
    parsed = urlsplit(site)
    if not parsed.hostname or parsed.username or parsed.password or parsed.path or parsed.query or parsed.fragment:
        raise ValueError("ATLAS_SITE_ORIGIN must be an origin without a path or trailing slash")
    if parsed.scheme != "https" and not (local and parsed.scheme == "http" and parsed.hostname in {"127.0.0.1", "localhost"}):
        raise ValueError("Use HTTPS for account access")
    secure = parsed.scheme == "https"
    cookie = "__Host-atlas" if secure else "atlas-local"
    database = Path(database or database_path()).resolve()
    published = Path(published or archive_path()).resolve()
    if accelerated is None:
        accelerated = os.getenv("ATLAS_USE_X_ACCEL") == "1"
    initialize(database, published)
    app = Flask(__name__, static_folder=None)
    app.url_map.strict_slashes = False
    app.config.update(MAX_CONTENT_LENGTH=8192)

    @app.before_request
    def validate_request():
        if request.method == "POST":
            if request.headers.get("Origin") != site:
                abort(403)
            # The website sends JSON to its same-origin account proxy. Only the archive
            # accepts a browser form POST carrying a one-use ticket across origins.
            if request.path.startswith("/access/") and (
                not request.is_json or request.headers.get("X-Atlas-Request") != "1"
            ):
                abort(403)

    @app.after_request
    def privacy(response):
        response.headers["Cache-Control"] = "private, no-store"
        response.headers["X-Content-Type-Options"] = "nosniff"
        # Preview HTML must send its origin with the cross-host download form.
        response.headers["Referrer-Policy"] = "strict-origin" if request.endpoint == "page" else "no-referrer"
        if request.endpoint in ("catalog", "inventory"):
            response.headers["Access-Control-Allow-Origin"] = "*"
            response.headers["Cache-Control"] = "no-cache"
        return response

    @app.errorhandler(HTTPException)
    def error(exc):
        code = {400: "invalid", 401: "signin", 403: "denied", 404: "missing",
                409: "changed", 429: "limited"}.get(exc.code, "unavailable")
        # Direct browser downloads run in a dedicated frame. Only a fixed error
        # code is sent to the configured parent. Never reflect a ticket or path.
        if (request.method == "POST" and request.endpoint == "download"
                and request.headers.get("Origin") == site and request.args.get("frame") == "1"):
            nonce = secrets.token_hex(18)
            target = json.dumps(site).replace("<", r"<")
            response = Response(f'<!doctype html><script nonce="{nonce}">'
                                f'parent.postMessage({{atlasError:"{code}"}},{target})</script>',
                                status=exc.code, mimetype="text/html")
            response.headers["Content-Security-Policy"] = (
                f"default-src 'none'; script-src 'nonce-{nonce}'; frame-ancestors {site}")
            return response
        return jsonify(error=code), exc.code

    def body(*names):
        fields = request.get_json()
        if not isinstance(fields, dict) or set(fields) != set(names) or not all(isinstance(v, str) for v in fields.values()):
            abort(400)
        return fields

    def current(db, session, now):
        account = db.execute("""
            SELECT a.id,a.email FROM accounts a JOIN sessions s ON a.id=s.account
            WHERE s.digest=? AND s.expires_at>?""", (session, now)).fetchone()
        if not account:
            abort(401)
        return profile(db, account, now)

    def member(db, session, now):
        return dict(current(db, session, now), available=catalog_networks(published))

    # A CLI token can cover several paid networks. A browser ticket is restricted
    # to the network in its file path, which released_file checks against the catalog.
    def allowed(db, session, now, resource=None):
        user = current(db, session, now)
        active = [n for n, v in user["access"].items() if v["status"] == "active"]
        if resource is None:
            if not active:
                abort(403)
            return active
        network = resource.partition("/")[0]
        if network not in active:
            abort(403)
        return [network]

    def session_id():
        return digest(request.cookies.get(cookie, ""))

    @app.post("/access/register")
    @app.post("/access/login")
    def identify():
        fields = body("email", "password")
        email, password = fields["email"].strip().lower(), fields["password"]
        if any(0xD800 <= ord(char) <= 0xDFFF for char in password):
            abort(400)
        if not EMAIL.fullmatch(email) or len(email) > 254 or not 15 <= len(password) <= 128:
            abort(400)
        registering = request.path.rstrip("/").endswith("/register")
        now = int(time.time())
        with connect(database) as db:
            cleanup(db, now)
            ip = request.remote_addr or "unknown"
            if os.getenv("ATLAS_TRUST_PROXY") == "1":
                ip = request.headers.get("X-Real-IP") or ip
            limited = throttle(db, "ip:" + ip, 100, now)
            limited = throttle(db, "email:" + email, 12, now) or limited
            row = db.execute("SELECT * FROM accounts WHERE email=?", (email,)).fetchone()
        # Check the limit after committing the attempt counters. A failed login must
        # still count, and password verification should not hold the SQLite write lock.
        if limited:
            abort(429)
        with connect(database) as db:
            if registering:
                hashed = PASSWORDS.hash(password)
                account = secrets.token_hex(8)
                try:
                    db.execute("INSERT INTO accounts VALUES(?,?,?,?)", (account, email, hashed, now))
                    enqueue(db, account, "verify", now)
                except sqlite3.IntegrityError:
                    return jsonify(error="registration"), 409
            else:
                try:
                    PASSWORDS.verify(row["password_hash"] if row else DUMMY_HASH, password)
                except (VerifyMismatchError, UnicodeError):
                    return jsonify(error="credentials"), 401
                if not row:
                    abort(401)
                # Do not create a session from a password verified before a concurrent reset.
                db.execute("BEGIN IMMEDIATE")
                account = row["id"]
                if not db.execute("SELECT 1 FROM accounts WHERE id=? AND password_hash=?",
                                  (account, row["password_hash"])).fetchone():
                    abort(401)
            # Rotate the session on login. Cascading deletes also invalidate passes
            # issued to the previous session in this browser.
            db.execute("DELETE FROM sessions WHERE digest=?", (session_id(),))
            raw = secrets.token_urlsafe(32)
            db.execute("INSERT INTO sessions VALUES(?,?,?)", (digest(raw), account, now + SESSION_SECONDS))
            result = jsonify(user=member(db, digest(raw), now))
            result.set_cookie(cookie, raw, max_age=SESSION_SECONDS, httponly=True, secure=secure,
                              samesite="Lax", path="/")
            return result

    @app.get("/access/session")
    def status():
        if not request.cookies.get(cookie):
            return jsonify(user=None)
        with connect(database) as db:
            return jsonify(user=member(db, session_id(), int(time.time())))

    @app.post("/access/apply")
    def apply():
        network = body("network")["network"]
        if network not in NETWORKS or network not in catalog_networks(published):
            return jsonify(error="unlisted"), 400
        with connect(database) as db:
            db.execute("BEGIN IMMEDIATE")
            now = int(time.time())
            user = current(db, session_id(), now)
            if not user["verified"] or user["access"][network]["status"] == "active":
                abort(403)
            # An application creates a queue item only. Payment stays CLI-only.
            enqueue(db, user["accountId"], network, now)
            return jsonify(user=member(db, session_id(), now))

    @app.post("/access/request-code")
    @app.post("/access/verify")
    @app.post("/access/reset")
    def mailbox():
        action = request.path.rstrip("/").split("/")[-1]
        fields = body(*{"request-code": ("email", "purpose"), "verify": ("email", "code"),
                        "reset": ("email", "code", "password")}[action])
        email = fields["email"].strip().lower()
        purpose = fields.get("purpose", action)
        if not EMAIL.fullmatch(email) or len(email) > 254 or purpose not in ("verify", "reset"):
            abort(400)
        now = int(time.time())
        with connect(database) as db:
            cleanup(db, now)
            ip = request.remote_addr or "unknown"
            if os.getenv("ATLAS_TRUST_PROXY") == "1":
                ip = request.headers.get("X-Real-IP") or ip
            if throttle(db, "mail-ip:" + ip, 100, now) or throttle(db, "mail:" + email, 12, now):
                return jsonify(error="limited"), 429
        # Separate transaction so invalid submissions still count toward both limits.
        with connect(database) as db:
            db.execute("BEGIN IMMEDIATE")
            row = db.execute("SELECT id FROM accounts WHERE email=?", (email,)).fetchone()
            user = current(db, session_id(), now) if purpose == "verify" else None
            if user and (email != user["email"] or user["verified"]):
                abort(403)
            if action == "request-code":
                if row:
                    enqueue(db, row["id"], purpose, now)
                # Do not disclose whether a reset address is registered.
                return jsonify(user=member(db, session_id(), now) if user else None)
            code = fields["code"].strip()
            if not row or not code.isascii() or not verify_code(db, row["id"], purpose, code, int(time.time())):
                return jsonify(error="code"), 400
            if purpose == "reset":
                password = fields["password"]
                if not 15 <= len(password) <= 128 or any(0xD800 <= ord(c) <= 0xDFFF for c in password):
                    abort(400)
                db.execute("UPDATE accounts SET password_hash=? WHERE id=?", (PASSWORDS.hash(password), row["id"]))
                db.execute("DELETE FROM codes WHERE account=?", (row["id"],))
                # Session deletion cascades to every outstanding download ticket and CLI pass.
                db.execute("DELETE FROM sessions WHERE account=?", (row["id"],))
                return jsonify(user=None)
            return jsonify(user=member(db, session_id(), now))

    @app.post("/access/logout")
    def logout():
        body()
        with connect(database) as db:
            db.execute("DELETE FROM sessions WHERE digest=?", (session_id(),))
        result = jsonify(user=None)
        result.delete_cookie(cookie, path="/", secure=secure, httponly=True, samesite="Lax")
        return result

    @app.post("/access/ticket")
    @app.post("/access/cli")
    def issue():
        cli = request.path.rstrip("/").endswith("/cli")
        fields = body() if cli else body("resource", "sha256")
        now = int(time.time())
        sid = session_id()
        resource = None if cli else fields["resource"]
        with connect(database) as db:
            allowed(db, sid, now, resource)
        # Catalog I/O runs outside the write transaction. Recheck access inside it
        # in case the grant expired or an administrator revoked it during the lookup.
        if not cli:
            released_file(published, resource, fields["sha256"])
        with connect(database) as db:
            db.execute("BEGIN IMMEDIATE")
            now = int(time.time())
            networks = allowed(db, sid, now, resource)
            if throttle(db, "issue:" + sid, 180, now, seconds=60):
                return jsonify(error="limited"), 429
            db.execute("DELETE FROM passes WHERE expires_at<=?", (now,))
            if cli:
                db.execute("DELETE FROM passes WHERE session=? AND resource='*'", (sid,))
            expires = now + (CLI_SECONDS if cli else TICKET_SECONDS)
            token = secrets.token_urlsafe(32)
            key = digest(token)
            db.execute("INSERT INTO passes VALUES(?,?,?,?,?)",
                       (key, sid, "*" if cli else resource, fields.get("sha256"), expires))
            # Capture the networks at issue time. Buying another network later requires
            # a fresh token, even if the original token is still valid.
            db.executemany("INSERT INTO pass_networks VALUES(?,?)", [(key, name) for name in networks])
        return jsonify(token=token, expiresAt=iso(expires))

    @app.get("/archive/summary.json")
    @app.get("/archive/indexes/<network>/<dataset>/<scope>/<month>.json")
    def inventory(network=None, dataset=None, scope=None, month=None):
        # Only explicitly shaped public index routes may bypass file authorization.
        if network is None:
            path = published / "summary.json"
        else:
            if ((network, dataset) not in SERIES or not re.fullmatch("[a-z0-9][a-z0-9-]{0,79}", scope)
                    or not re.fullmatch(r"([0-9]{4}-[0-9]{2}|legacy)", month)):
                abort(404)
            path = published / "indexes" / network / dataset / scope / (month + ".json")
        if network is None and not path.exists() and not (published / "catalog.json").exists():
            return jsonify(formatVersion=1, series=[], invalid=0, updatedAt=None)
        if path.resolve() != path or not path.is_file():
            abort(404)
        return send_file(path, mimetype="application/json", conditional=True)

    @app.get("/archive/catalog.json")
    def catalog():
        path = published / "catalog.json"
        if path.is_symlink():
            abort(404)
        return send_file(path, mimetype="application/json") if path.is_file() else jsonify(formatVersion=1, releases=[])

    @app.route("/archive/<path:resource>", methods=["GET", "POST"])
    def download(resource):
        expected = None
        network = resource.partition("/")[0]
        ticket = digest(request.form.get("ticket", "")) if request.method == "POST" else None
        with connect(database) as db:
            db.execute("BEGIN IMMEDIATE" if request.method == "POST" else "BEGIN")
            now = int(time.time())
            if request.method == "POST":
                # A form POST downloads large payloads directly, without tokens in URLs or JS buffers.
                # DELETE ... RETURNING claims the ticket in one operation. Concurrent
                # requests for this file cannot both redeem the same ticket.
                row = db.execute("""DELETE FROM passes WHERE digest=? AND expires_at>? AND resource=?
                                    AND resource!='*' AND digest IN
                                    (SELECT pass_digest FROM pass_networks WHERE network=?)
                                    RETURNING session,checksum""", (ticket, now, resource, network)).fetchone()
                if not row:
                    abort(401)
                sid = row["session"]
                expected = row["checksum"]
            elif request.headers.get("Authorization"):
                # Resume only against the expected revision when the caller pins a ZIP hash.
                expected = request.headers.get("X-Atlas-SHA256")
                scheme, _, token = request.headers["Authorization"].partition(" ")
                if scheme.lower() != "bearer" or not token:
                    abort(401)
                row = db.execute("""SELECT session FROM passes WHERE digest=? AND resource='*'
                                    AND expires_at>?""", (digest(token), now)).fetchone()
                if not row:
                    abort(401)
                if not db.execute("SELECT 1 FROM pass_networks WHERE pass_digest=? AND network=?",
                                  (digest(token), network)).fetchone():
                    abort(403)
                sid = row["session"]
            else:
                sid = session_id()
            # Check current payment status on every transfer, including CLI range requests.
            # A valid session and an unexpired ticket can outlive a network subscription.
            allowed(db, sid, now, resource)
        path = released_file(published, resource, expected)
        # The matching Nginx location must be internal. Only the authorized response
        # may delegate streaming to the file server.
        if accelerated:
            response = Response()
            response.headers["X-Accel-Redirect"] = "/_atlas_files/" + resource
            response.headers["Content-Disposition"] = 'attachment; filename="' + path.name + '"'
            return response
        return send_file(path, as_attachment=True, conditional=True)

    return app
