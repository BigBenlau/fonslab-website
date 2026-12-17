"""SQLite state kept outside the archive and static site. All times are UTC epoch seconds."""

from contextlib import contextmanager
from datetime import datetime, timezone
import fcntl
import hashlib
import os
from pathlib import Path
import re
import secrets
import getpass
import sqlite3
import time

PROJECT = Path(__file__).resolve().parents[1]

NETWORKS = ("ethereum", "hypercore")

# Each confirmed receipt has one row per purchased network. A combined purchase
# can therefore lose Ethereum access without interrupting HyperCore access.
SCHEMA = """
CREATE TABLE IF NOT EXISTS accounts (
  id TEXT PRIMARY KEY, email TEXT NOT NULL UNIQUE, password_hash TEXT NOT NULL, created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS payments (
  reference TEXT NOT NULL, account TEXT NOT NULL REFERENCES accounts(id),
  network TEXT NOT NULL CHECK (network IN ('ethereum','hypercore')),
  confirmed_at INTEGER NOT NULL, expires_at INTEGER, revoked_at INTEGER,
  PRIMARY KEY(reference, network),
  CHECK (expires_at IS NULL OR expires_at > confirmed_at)
);
CREATE INDEX IF NOT EXISTS payments_by_account ON payments(account);
CREATE TABLE IF NOT EXISTS sessions (
  digest TEXT PRIMARY KEY, account TEXT NOT NULL REFERENCES accounts(id), expires_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS sessions_by_account ON sessions(account);
CREATE TABLE IF NOT EXISTS passes (
  digest TEXT PRIMARY KEY, session TEXT NOT NULL REFERENCES sessions(digest) ON DELETE CASCADE,
  resource TEXT NOT NULL, checksum TEXT, expires_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS pass_networks (
  pass_digest TEXT NOT NULL REFERENCES passes(digest) ON DELETE CASCADE,
  network TEXT NOT NULL CHECK (network IN ('ethereum','hypercore')),
  PRIMARY KEY(pass_digest, network)
);
CREATE INDEX IF NOT EXISTS passes_by_session ON passes(session);
-- Additive tables keep existing accounts, receipts and active grants intact.
CREATE TABLE IF NOT EXISTS verified (
  account TEXT PRIMARY KEY REFERENCES accounts(id), verified_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS requests (
  account TEXT NOT NULL REFERENCES accounts(id),
  task TEXT NOT NULL CHECK(task IN ('verify','reset','ethereum','hypercore')),
  requested_at INTEGER NOT NULL, PRIMARY KEY(account,task)
);
CREATE TABLE IF NOT EXISTS codes (
  account TEXT NOT NULL REFERENCES accounts(id), purpose TEXT NOT NULL, digest TEXT NOT NULL,
  expires_at INTEGER NOT NULL, PRIMARY KEY(account,purpose)
);
CREATE TABLE IF NOT EXISTS activity (
  account TEXT NOT NULL REFERENCES accounts(id), action TEXT NOT NULL, detail TEXT NOT NULL,
  actor TEXT NOT NULL, at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS attempts (
  bucket TEXT PRIMARY KEY, started INTEGER NOT NULL, count INTEGER NOT NULL
);
"""


def digest(value):
    return hashlib.sha256(value.encode()).hexdigest()


def database_path():
    return Path(os.environ.get("ATLAS_DB", "/srv/atlas-private/accounts.sqlite3")).resolve()


def archive_path():
    return (Path(os.environ.get("ATLAS_STORE", "/srv/atlas-store")) / "published").resolve()


def initialize(path, published):
    path = Path(path).resolve()
    excluded = (Path(published), PROJECT / "out", PROJECT / "public")
    if any(path.is_relative_to(p.resolve()) for p in excluded):
        raise ValueError("ATLAS_DB must be outside the archive and static directories")
    path.parent.mkdir(mode=0o700, parents=True, exist_ok=True)
    # Concurrent workers must not try to switch a new database to WAL at the same time.
    with path.with_suffix(path.suffix + ".init.lock").open("a") as lock:
        fcntl.flock(lock, fcntl.LOCK_EX)
        path.touch(mode=0o600, exist_ok=True)
        with connect(path) as db:
            db.execute("PRAGMA journal_mode=WAL")
            db.executescript(SCHEMA)


@contextmanager
def connect(path):
    db = sqlite3.connect(path, timeout=5)
    db.row_factory = sqlite3.Row
    # SQLite enables foreign keys per connection. Logout depends on the cascades
    # from sessions to passes and from passes to pass_networks.
    db.execute("PRAGMA foreign_keys=ON")
    try:
        with db:
            yield db
    finally:
        db.close()


def iso(seconds):
    if seconds is None:
        return None
    return datetime.fromtimestamp(seconds, timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def access_state(db, account, network, now):
    rows = db.execute(
        "SELECT expires_at, revoked_at FROM payments WHERE account=? AND network=? "
        "ORDER BY confirmed_at DESC, rowid DESC", (account, network),
    ).fetchall()
    # Overlapping renewals remain valid until the last exclusive UTC end. A NULL end
    # means ongoing access. Only use the latest receipt to explain an inactive state.
    active = [p["expires_at"] for p in rows if p["revoked_at"] is None and
              (p["expires_at"] is None or p["expires_at"] > now)]
    if active:
        return "active", None if None in active else max(active)
    if db.execute("SELECT 1 FROM requests WHERE account=? AND task=?", (account, network)).fetchone():
        return "pending", None
    if not rows:
        return "inactive", None
    if rows[0]["revoked_at"] is not None:
        return "revoked", None
    return "expired", rows[0]["expires_at"]


def profile(db, account, now):
    access = {}
    for network in NETWORKS:
        status, expires = access_state(db, account["id"], network, now)
        access[network] = {"status": status, "expiresAt": iso(expires)}
    verified = db.execute("SELECT 1 FROM verified WHERE account=?", (account["id"],)).fetchone()
    return {"accountId": account["id"], "email": account["email"], "access": access, "verified": bool(verified)}


def audit(db, account, action, detail):
    # Operators should set a stable individual identifier on shared service accounts.
    actor = os.getenv("ATLAS_OPERATOR") or getpass.getuser()
    db.execute("INSERT INTO activity VALUES(?,?,?,?,?)", (account, action, detail, actor, int(time.time())))


def enqueue(db, account, task, now):
    db.execute("INSERT OR IGNORE INTO requests VALUES(?,?,?)", (account, task, now))


def issue_code(db, email, purpose):
    """Only the local administrator sees the secret. Deliver to the registered mailbox."""
    if purpose not in ("verify", "reset"):
        raise ValueError("Unknown purpose")
    db.execute("BEGIN IMMEDIATE")
    row = db.execute("SELECT id FROM accounts WHERE email=?", (email.strip().lower(),)).fetchone()
    if not row:
        raise ValueError("Unknown account")
    account = row["id"]
    value = secrets.token_urlsafe(24)
    db.execute("INSERT OR REPLACE INTO codes VALUES(?,?,?,?)",
               (account, purpose, digest(value), int(time.time()) + 1800))
    db.execute("DELETE FROM requests WHERE account=? AND task=?", (account, purpose))
    audit(db, account, "issue-code", purpose)
    return value


def verify_code(db, account, purpose, secret, now):
    # Only consume a matching, unexpired code. A reset also proves mailbox control.
    ok = db.execute("DELETE FROM codes WHERE account=? AND purpose=? AND digest=? AND expires_at>? RETURNING account",
                    (account, purpose, digest(secret), now)).fetchone()
    if not ok:
        return False
    db.execute("INSERT OR IGNORE INTO verified VALUES(?,?)", (account, now))
    db.execute("DELETE FROM requests WHERE account=? AND task IN ('verify',?)", (account, purpose))
    return True


def targets(network):
    if network == "both":
        return NETWORKS
    if network not in NETWORKS:
        raise ValueError("Choose ethereum, hypercore or both")
    return (network,)


def confirm_payment(db, account, email, reference, network, expires):
    """Called only from the server console after independent payment reconciliation."""
    now = int(time.time())
    if not re.fullmatch(r"[A-Za-z0-9._:-]{1,128}", reference):
        raise ValueError("Use a unique receipt reference without spaces or payment credentials")
    # Serialize the receipt lookup and insert across administrators. The composite
    # key alone would allow the same receipt to be reused on a different network.
    db.execute("BEGIN IMMEDIATE")
    if not db.execute("SELECT 1 FROM accounts WHERE id=? AND email=?",
                      (account, email.strip().lower())).fetchone():
        raise ValueError("Account ID and registered email do not match")
    networks = targets(network)
    existing = db.execute("SELECT * FROM payments WHERE reference=?", (reference,)).fetchall()
    # An identical retry is safe after a lost console response. A changed scope,
    # account or expiry requires a separate reconciled receipt.
    if existing:
        if {p["network"] for p in existing} != set(networks) or any(
            p["account"] != account or p["expires_at"] != expires or p["revoked_at"] is not None for p in existing
        ):
            raise ValueError("This receipt was already recorded with different terms or revoked")
        return False
    if expires is not None and expires <= now:
        raise ValueError("Expiry must be in the future")
    if not db.execute("SELECT 1 FROM verified WHERE account=?", (account,)).fetchone():
        raise ValueError("Verify the registered email before confirming a new payment")
    db.executemany("DELETE FROM requests WHERE account=? AND task=?", [(account, n) for n in networks])
    audit(db, account, "confirm-payment", network + " " + reference)
    db.executemany("INSERT INTO payments(reference,account,network,confirmed_at,expires_at) VALUES(?,?,?,?,?)",
                   [(reference, account, name, now, expires) for name in networks])
    return True


def revoke(db, account, network, reason="manual revocation"):
    db.execute("BEGIN IMMEDIATE")
    if not db.execute("SELECT 1 FROM accounts WHERE id=?", (account,)).fetchone():
        raise ValueError("Unknown account")
    audit(db, account, "revoke", network + " " + reason)
    for name in targets(network):
        db.execute("DELETE FROM requests WHERE account=? AND task=?", (account, name))
        # Revoke all overlapping grants on this network together. Keep the receipts
        # for the payment history and to prevent accidental reactivation on retry.
        db.execute("UPDATE payments SET revoked_at=? WHERE account=? AND network=? AND revoked_at IS NULL",
                   (int(time.time()), account, name))
        # Keep the other network usable. A later payment must not revive old download passes.
        db.execute("""DELETE FROM pass_networks WHERE network=? AND pass_digest IN (
                      SELECT p.digest FROM passes p JOIN sessions s ON p.session=s.digest WHERE s.account=?
                      )""", (name, account))
    db.execute("DELETE FROM passes WHERE NOT EXISTS (SELECT 1 FROM pass_networks n WHERE n.pass_digest=passes.digest)")


def throttle(db, key, maximum, now, seconds=900):
    """Atomic fixed-window counters shared between server workers."""
    row = db.execute("""
        INSERT INTO attempts VALUES(?,?,1) ON CONFLICT(bucket) DO UPDATE SET
          count=CASE WHEN started<=? THEN 1 ELSE count+1 END,
          started=CASE WHEN started<=? THEN excluded.started ELSE started END
        RETURNING count""", (digest(key), now, now-seconds, now-seconds)).fetchone()
    return row["count"] > maximum


def cleanup(db, now):
    db.execute("DELETE FROM codes WHERE expires_at<=?", (now,))
    db.execute("DELETE FROM attempts WHERE started<=?", (now - 900,))
    db.execute("DELETE FROM sessions WHERE expires_at<=?", (now,))
    db.execute("DELETE FROM passes WHERE expires_at<=?", (now,))
