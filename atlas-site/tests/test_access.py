from concurrent.futures import ThreadPoolExecutor
import hashlib
import os
from pathlib import Path
import sys
import tempfile
import time
import unittest
from unittest.mock import patch

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))

from access.server import create_app, CLI_SECONDS, SESSION_SECONDS, TICKET_SECONDS
from access.store import connect, confirm_payment, digest, initialize, revoke, issue_code
from scripts import archive

ORIGIN = "https://atlas.test"
HEADERS = {"Origin": ORIGIN, "X-Atlas-Request": "1"}
CREDENTIALS = {"email": "Researcher@example.test", "password": "a synthetic passphrase"}
FIXTURES = ROOT / "tests" / "fixtures"


class PaidDownloads(unittest.TestCase):
    def setUp(self):
        directory = tempfile.TemporaryDirectory()
        self.addCleanup(directory.cleanup)
        store = Path(directory.name)
        self.published = store / "published"
        self.db = store / "private" / "accounts.sqlite3"
        self.info = archive.publish(store, FIXTURES / "blocks.jsonl", archive.read_json(FIXTURES / "blocks.json"))
        self.resource = self.info["path"] + "/" + self.info["fileName"]
        self.manifest = self.info["path"] + "/manifest.json"
        self.url = "/archive/" + self.resource
        self.app = create_app(origin=ORIGIN, published=self.published, database=self.db, accelerated=False)
        self.app.testing = True
        self.client = self.app.test_client()

    def post(self, action, data=None):
        return self.client.post("/access/" + action, json={} if data is None else data, headers=HEADERS)

    def register(self):
        response = self.post("register", CREDENTIALS)
        self.assertEqual(response.status_code, 200)
        user = response.json["user"]
        self.assertEqual(user["access"]["ethereum"]["status"], "inactive")
        self.account = user["accountId"]
        with connect(self.db) as db:
            code = issue_code(db, user["email"], "verify")
        verified = self.post("verify", {"email": user["email"], "code": code})
        self.assertTrue(verified.json["user"]["verified"])
        return response

    def test_mailbox_and_request_are_distinct_from_payment(self):
        user = self.post("register", CREDENTIALS).json["user"]
        self.assertFalse(user["verified"])
        self.assertEqual(self.post("apply", {"network": "ethereum"}).status_code, 403)
        with self.assertRaises(ValueError), connect(self.db) as db:
            confirm_payment(db, user["accountId"], user["email"], "NEW", "ethereum", None)
        with connect(self.db) as db:
            code = issue_code(db, user["email"], "verify")
        self.assertEqual(self.post("verify", {"email": user["email"], "code": code}).status_code, 200)
        self.assertEqual(self.post("apply", {"network": "hypercore"}).status_code, 400)
        for _ in range(2):
            self.assertEqual(self.post("apply", {"network": "ethereum"}).status_code, 200)
        self.assertEqual(self.status(), "pending")
        self.assertEqual(self.issue().status_code, 403)
        with connect(self.db) as db:
            self.assertEqual(db.execute("SELECT count(*) FROM requests").fetchone()[0], 1)
            confirm_payment(db, user["accountId"], user["email"], "NEW", "ethereum", None)
        self.assertEqual(self.status(), "active")
        self.assertEqual(self.status("hypercore"), "inactive")

    def test_reset_single_use_revokes_every_session_and_pass(self):
        self.pay()
        ticket = self.issue().json["token"]
        for email in (CREDENTIALS["email"], "absent@example.test"):
            self.assertEqual(self.post("request-code", {"purpose": "reset", "email": email}).json, {"user": None})
        with connect(self.db) as db:
            code = issue_code(db, CREDENTIALS["email"], "reset")
        fields = dict(CREDENTIALS, password="a new synthetic password", code=code)
        with patch("access.server.time.time", return_value=time.time()+1801):
            self.assertEqual(self.post("reset", fields).status_code, 400)
        with connect(self.db) as db:
            fields["code"] = issue_code(db, CREDENTIALS["email"], "reset")
        self.assertEqual(self.post("reset", fields).status_code, 200)
        self.assertEqual(self.post("reset", fields).status_code, 400)
        self.assertEqual(self.redeem(ticket).status_code, 401)
        self.assertEqual(self.post("login", CREDENTIALS).status_code, 401)
        self.assertEqual(self.post("login", dict(CREDENTIALS, password=fields["password"])).status_code, 200)

    def pay(self, expires=None, network="ethereum"):
        self.register()
        with connect(self.db) as db:
            self.assertTrue(confirm_payment(db, self.account, CREDENTIALS["email"], "TEST-1", network, expires))
        self.assertEqual(self.status(), "active")

    def status(self, network="ethereum"):
        return self.client.get("/access/session").json["user"]["access"][network]["status"]

    def issue(self, resource=None, checksum=None):
        return self.post("ticket", {"resource": resource or self.resource, "sha256": checksum or self.info["sha256"]})

    def redeem(self, token, resource=None):
        return self.client.post("/archive/" + (resource or self.resource), data={"ticket": token},
                                headers={"Origin": ORIGIN})

    def bearer(self, token, url=None):
        return self.app.test_client().get(url or self.url, headers={"Authorization": "Bearer " + token})

    def test_workers_can_initialize_the_same_new_database(self):
        path = self.db.parent / "shared.sqlite3"
        with ThreadPoolExecutor(max_workers=4) as pool:
            list(pool.map(lambda _: initialize(path, self.published), range(8)))
        with connect(path) as db:
            self.assertEqual(db.execute("PRAGMA journal_mode").fetchone()[0], "wal")
            self.assertEqual(db.execute("SELECT COUNT(*) FROM payments").fetchone()[0], 0)

    def test_only_metadata_public_and_payment_never_self_asserted(self):
        response = self.client.get("/archive/catalog.json")
        self.assertEqual(response.json["releases"], [self.info])
        self.assertEqual(response.headers["Access-Control-Allow-Origin"], "*")
        response.close()
        self.assertEqual(self.client.get("/access/session").json, {"user": None})
        self.assertEqual(self.client.get(self.url).status_code, 401)
        self.assertEqual(self.client.head(self.url).status_code, 401)
        self.assertEqual(self.client.get("/archive/" + self.manifest).status_code, 401)
        self.assertEqual(self.issue().status_code, 401)
        self.assertEqual(self.post("register", dict(CREDENTIALS, paid="true")).status_code, 400)
        response = self.register()
        for flag in ("__Host-atlas=", "HttpOnly", "Secure", "SameSite=Lax"):
            self.assertIn(flag, response.headers["Set-Cookie"])
        self.assertEqual(response.headers["Cache-Control"], "private, no-store")
        self.assertEqual(self.client.get(self.url + "?paid=1").status_code, 403)
        self.assertEqual(self.client.get("/archive/" + self.manifest).status_code, 403)
        self.assertEqual(self.issue().status_code, 403)
        self.assertEqual(self.post("cli").status_code, 403)
        self.assertEqual(self.post("confirm-payment").status_code, 404)
        with connect(self.db) as db:
            stored = db.execute("SELECT password_hash FROM accounts").fetchone()[0]
            self.assertTrue(stored.startswith("$argon2id$"))
            self.assertNotIn(CREDENTIALS["password"], stored)
            self.assertEqual(db.execute("SELECT digest FROM sessions").fetchone()[0],
                             digest(self.client.get_cookie("__Host-atlas").value))

    def test_login_and_logout_invalidate_tokens(self):
        self.pay()
        token = self.issue().json["token"]
        cli = self.post("cli").json["token"]
        self.assertEqual(self.post("logout").status_code, 200)
        self.assertEqual(self.redeem(token).status_code, 401)
        self.assertEqual(self.bearer(cli).status_code, 401)
        self.assertEqual(self.client.get(self.url).status_code, 401)
        self.assertEqual(self.post("login", dict(CREDENTIALS, password="wrong password for test")).status_code, 401)
        self.assertEqual(self.post("login", CREDENTIALS).json["user"]["access"]["ethereum"]["status"], "active")
        self.assertEqual(self.post("register", dict(CREDENTIALS, email=CREDENTIALS["email"].lower())).status_code, 409)
        response = self.client.get(self.url, headers={"Range": "bytes=0-1"})
        self.assertEqual(response.status_code, 206)
        self.assertEqual(response.data, b"PK")
        response.close()

    def test_origin_password_and_request_limits(self):
        for headers in ({}, dict(HEADERS, Origin="https://foreign.test"), {"Origin": ORIGIN}):
            self.assertEqual(self.client.post("/access/register", headers=headers, json=CREDENTIALS).status_code, 403)
        self.assertEqual(self.post("register", dict(CREDENTIALS, password="short")).status_code, 400)
        self.assertEqual(self.post("register", dict(CREDENTIALS, email="malformed")).status_code, 400)
        self.register()
        with connect(self.db) as db:
            db.execute("UPDATE attempts SET count=12")
        self.assertEqual(self.post("login", CREDENTIALS).status_code, 429)

    def test_console_checks_both_identifiers_and_unique_receipt(self):
        self.register()
        with self.assertRaises(ValueError), connect(self.db) as db:
            confirm_payment(db, self.account, "other@example.test", "TEST", "ethereum", None)
        with self.assertRaises(ValueError), connect(self.db) as db:
            confirm_payment(db, self.account, CREDENTIALS["email"], "TEST", "ethereum", int(time.time()) - 1)
        with connect(self.db) as db:
            self.assertTrue(confirm_payment(db, self.account, CREDENTIALS["email"], "TEST", "ethereum", None))
        with connect(self.db) as db:
            self.assertFalse(confirm_payment(db, self.account, CREDENTIALS["email"], "TEST", "ethereum", None))
            self.assertEqual(db.execute("SELECT COUNT(*) FROM payments").fetchone()[0], 1)
        other = self.app.test_client()
        result = other.post("/access/register", headers=HEADERS, json=dict(CREDENTIALS, email="other@example.test"))
        with self.assertRaises(ValueError), connect(self.db) as db:
            confirm_payment(db, result.json["user"]["accountId"], "other@example.test", "TEST", "ethereum", None)
        self.assertEqual(other.get(self.url).status_code, 403)

    def test_ticket_for_one_release_one_use_even_from_a_separate_host(self):
        self.pay()
        self.assertEqual(self.issue(checksum="0" * 64).status_code, 409)
        token = self.issue().json["token"]
        self.assertEqual(self.bearer(token).status_code, 401)
        self.assertEqual(self.redeem(token, self.manifest).status_code, 401)
        guest = self.app.test_client()
        self.assertEqual(guest.post(self.url, data={"ticket": token}).status_code, 403)
        response = guest.post(self.url, data={"ticket": token}, headers={"Origin": ORIGIN})
        self.assertEqual(response.status_code, 200)
        self.assertEqual(hashlib.sha256(response.data).hexdigest(), self.info["sha256"])
        self.assertIn("attachment", response.headers["Content-Disposition"])
        self.assertEqual(response.headers["Cache-Control"], "private, no-store")
        response.close()
        self.assertEqual(self.redeem(token).status_code, 401)
        response = self.redeem(self.issue(self.manifest).json["token"], self.manifest)
        self.assertEqual(response.json, self.info)
        response.close()

    @unittest.skipUnless(os.environ.get("ATLAS_TEST_HTTP") == "1", "enable loopback with ATLAS_TEST_HTTP=1")
    def test_loopback_delivery_probe_and_checksum_precondition(self):
        from scripts.check_delivery import check_delivery
        from werkzeug.serving import make_server
        from threading import Thread
        self.pay()
        token = self.post("cli").json["token"]
        host = make_server("127.0.0.1", 0, self.app)
        worker = Thread(target=host.serve_forever, daemon=True)
        worker.start()
        url = f"http://127.0.0.1:{host.server_port}"
        try:
            check_delivery(url, url, self.resource, [url+"/old-release.zip"],
                           token=token, checksum=self.info["sha256"])
        finally:
            host.shutdown()
            host.server_close()
            worker.join()
        response = self.client.get(self.url, headers={"Authorization": "Bearer "+token,
                                   "X-Atlas-SHA256": "0"*64, "Range": "bytes=1-"})
        self.assertEqual(response.status_code, 409)

    def test_public_indexes_and_revalidation(self):
        for name in ("summary.json", "indexes/ethereum/blocks/mainnet/2025-01.json"):
            response = self.client.get("/archive/" + name)
            self.assertEqual(response.status_code, 200)
            self.assertEqual(response.headers["Access-Control-Allow-Origin"], "*")
            again = self.client.get("/archive/" + name, headers={"If-None-Match": response.headers["ETag"]})
            self.assertEqual(again.status_code, 304)
            again.close()
            response.close()
        self.assertEqual(self.client.get("/archive/indexes/ethereum/blocks/mainnet/manifest.json").status_code, 404)

    def test_private_backup_retains_grants_without_session_secrets(self):
        from access.__main__ import main
        self.pay()
        self.issue()
        target = self.db.with_name("saved.sqlite3")
        with patch.dict("os.environ", ATLAS_DB=str(self.db)), patch.object(sys, "argv", ["access","backup",str(target)]):
            main()
        with connect(target) as db:
            self.assertEqual(db.execute("SELECT count(*) FROM sessions").fetchone()[0], 0)
            self.assertEqual(db.execute("SELECT count(*) FROM passes").fetchone()[0], 0)
            self.assertEqual(db.execute("SELECT count(*) FROM payments").fetchone()[0], 1)

    def test_private_frame_error_contains_only_fixed_error_code(self):
        self.pay()
        result = self.client.post(self.url+"?frame=1", headers={"Origin": ORIGIN}, data={"ticket":"sensitive-value"})
        self.assertEqual(result.status_code, 401)
        self.assertIn(b'parent.postMessage({atlasError:"signin"}', result.data)
        self.assertNotIn(b"sensitive-value", result.data)
        self.assertIn("frame-ancestors "+ORIGIN, result.headers["Content-Security-Policy"])

    def test_scope_and_catalog_rechecked_when_ticket_used(self):
        self.pay()
        self.assertEqual(self.issue(self.resource + "/../../not-a-release").status_code, 404)
        self.assertEqual(self.client.get("/_atlas_files/" + self.resource).status_code, 404)
        folder = self.published / self.info["path"]
        (folder / "unlisted.zip").write_bytes(b"hidden")
        self.assertEqual(self.issue(self.info["path"] + "/unlisted.zip").status_code, 404)
        token = self.issue().json["token"]
        catalog = {"formatVersion": 1, "releases": [dict(self.info, sha256="1"*64)]}
        archive.write_json(self.published / "catalog.json", catalog)
        self.assertEqual(self.redeem(token).status_code, 409)
        archive.write_json(self.published / "catalog.json", dict(catalog, releases=[]))
        self.assertEqual(self.client.get(self.url).status_code, 404)

    def test_hourly_allowlist_reloads_on_publication_and_blocks_old_days(self):
        self.pay()
        self.assertEqual(self.issue().status_code, 200)
        old = dict(self.info, endUtc="2025-01-02T00:00:00Z")
        archive.write_json(self.published / "catalog.json", {"formatVersion": 1, "releases": [old]})
        self.assertEqual(self.client.get(self.url).status_code, 404)
        self.assertEqual(self.issue().status_code, 404)
        archive.replace_catalog(self.published.parent, self.published, {"formatVersion": 1, "releases": [self.info]})
        self.assertEqual(self.issue().status_code, 200)

    def test_command_token_rotation_and_expiry(self):
        self.pay()
        old = self.post("cli").json["token"]
        token = self.post("cli").json["token"]
        self.assertEqual(self.bearer(old).status_code, 401)
        response = self.bearer(token)
        self.assertEqual(response.status_code, 200)
        response.close()
        self.assertEqual(self.redeem(token).status_code, 401)
        once = self.issue().json["token"]
        now = int(time.time())
        for duration, check in [(TICKET_SECONDS, lambda: self.redeem(once)), (CLI_SECONDS, lambda: self.bearer(token)),
                                (SESSION_SECONDS, self.issue)]:
            with patch("access.server.time.time", return_value=now + duration):
                self.assertEqual(check().status_code, 401)

    def test_revocation_cancels_existing_browser_and_command_access(self):
        self.pay()
        ticket = self.issue().json["token"]
        token = self.post("cli").json["token"]
        with connect(self.db) as db:
            revoke(db, self.account, "ethereum")
        self.assertEqual(self.status(), "revoked")
        self.assertEqual(self.redeem(ticket).status_code, 401)
        self.assertEqual(self.bearer(token).status_code, 401)
        self.assertEqual(self.issue().status_code, 403)
        self.assertEqual(self.client.get(self.url).status_code, 403)
        with self.assertRaises(ValueError), connect(self.db) as db:
            confirm_payment(db, self.account, CREDENTIALS["email"], "TEST-1", "ethereum", None)

    def test_payment_expiry_checked_on_each_request(self):
        expiry = int(time.time()) + 30
        self.pay(expires=expiry)
        ticket = self.issue().json["token"]
        token = self.post("cli").json["token"]
        with patch("access.server.time.time", return_value=expiry):
            self.assertEqual(self.status(), "expired")
            self.assertEqual(self.redeem(ticket).status_code, 403)
            self.assertEqual(self.bearer(token).status_code, 403)
            self.assertEqual(self.client.head(self.url).status_code, 403)
            self.assertEqual(self.issue().status_code, 403)

    def test_acceleration_only_after_approval_and_private_configuration(self):
        with self.assertRaises(ValueError):
            create_app(origin="http://atlas.test", published=self.published, database=self.db)
        with self.assertRaises(ValueError):
            initialize(self.published / "db", self.published)
        app = create_app(origin=ORIGIN, database=self.db, published=self.published, accelerated=True)
        self.client = app.test_client()
        self.assertNotIn("X-Accel-Redirect", self.client.get(self.url).headers)
        self.pay()
        response = self.redeem(self.issue().json["token"])
        self.assertEqual(response.headers["X-Accel-Redirect"], "/_atlas_files/" + self.resource)
        self.assertIn("attachment", response.headers["Content-Disposition"])
        self.assertEqual(response.data, b"")

    def snapshot(self):
        state = self.db.parent / "state.rmp"
        state.write_bytes(b"\x81\xa4test\x01")
        return archive.publish(self.published.parent, state, {
            "network": "hypercore", "dataset": "abci-state", "scope": "mainnet", "kind": "snapshot",
            "snapshotHeight": 100, "snapshotTimeUtc": "2025-01-01T00:01:23.456Z",
            "source": "Synthetic only", "schemaVersion": "test", "timeConvention": "UTC",
            "expectedRecords": 1, "coverage": "complete", "gaps": [],
            "expectedSha256": hashlib.sha256(state.read_bytes()).hexdigest(),
        })

    def test_only_ethereum_cannot_access_hypercore_or_reuse_receipt(self):
        info = self.snapshot()
        resource = info["path"] + "/" + info["fileName"]
        self.pay()
        token = self.post("cli").json["token"]
        self.assertEqual(self.status("hypercore"), "inactive")
        self.assertEqual(self.issue(resource, info["sha256"]).status_code, 403)
        self.assertEqual(self.client.get("/archive/" + resource).status_code, 403)
        self.assertEqual(self.client.head("/archive/" + info["path"] + "/manifest.json").status_code, 403)
        self.assertEqual(self.bearer(token, "/archive/" + resource).status_code, 403)
        with self.assertRaises(ValueError), connect(self.db) as db:
            confirm_payment(db, self.account, CREDENTIALS["email"], "TEST-1", "hypercore", None)
        with connect(self.db) as db:
            confirm_payment(db, self.account, CREDENTIALS["email"], "TEST-2", "hypercore", None)
        self.assertEqual(self.bearer(token, "/archive/" + resource).status_code, 403)
        response = self.redeem(self.issue(resource, info["sha256"]).json["token"], resource)
        self.assertEqual(response.status_code, 200)
        response.close()

    def test_two_networks_independent_expiry_and_revocation(self):
        info = self.snapshot()
        resource = info["path"] + "/" + info["fileName"]
        expiry = int(time.time()) + 40
        self.pay(expires=expiry)
        with connect(self.db) as db:
            confirm_payment(db, self.account, CREDENTIALS["email"], "TEST-2", "hypercore", expiry+1000)
        token = self.post("cli").json["token"]
        ticket = self.issue(resource, info["sha256"]).json["token"]
        with patch("access.server.time.time", return_value=expiry):
            self.assertEqual(self.status("ethereum"), "expired")
            self.assertEqual(self.status("hypercore"), "active")
            self.assertEqual(self.bearer(token).status_code, 403)
            response = self.bearer(token, "/archive/" + resource)
            self.assertEqual(response.status_code, 200)
            response.close()
        with connect(self.db) as db:
            revoke(db, self.account, "ethereum")
        self.assertEqual(self.status("ethereum"), "revoked")
        self.assertEqual(self.status("hypercore"), "active")
        self.assertEqual(self.issue().status_code, 403)
        self.assertEqual(self.bearer(token).status_code, 403)
        response = self.redeem(ticket, resource)
        self.assertEqual(response.status_code, 200)
        response.close()
        with connect(self.db) as db:
            confirm_payment(db, self.account, CREDENTIALS["email"], "TEST-3", "ethereum", None)
        self.assertEqual(self.bearer(token).status_code, 403)
        response = self.bearer(token, "/archive/" + resource)
        self.assertEqual(response.status_code, 200)
        response.close()

    def test_combined_receipt_and_network_specific_revocation(self):
        self.pay(network="both")
        self.assertEqual(self.status("hypercore"), "active")
        with connect(self.db) as db:
            self.assertFalse(confirm_payment(db, self.account, CREDENTIALS["email"], "TEST-1", "both", None))
        with connect(self.db) as db:
            revoke(db, self.account, "ethereum")
        self.assertEqual(self.status("ethereum"), "revoked")
        self.assertEqual(self.status("hypercore"), "active")
        with connect(self.db) as db:
            revoke(db, self.account, "both")
        self.assertEqual(self.status("hypercore"), "revoked")
        self.assertEqual(self.post("cli").status_code, 403)
