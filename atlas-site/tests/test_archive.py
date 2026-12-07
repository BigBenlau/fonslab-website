import copy
import gzip
import hashlib
import json
import tempfile
import unittest
import zipfile
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from unittest.mock import patch

from scripts import archive


def descriptor(**updates):
    # Synthetic partition, used only inside the test's temporary directory.
    meta = {
        "network": "hypercore", "dataset": "node-fills-by-block", "scope": "perp-btc",
        "startUtc": "2025-01-01T00:00:00Z", "endUtc": "2025-01-01T01:00:00Z",
        "revision": 1, "schemaVersion": "test-v1", "source": "synthetic fixture",
        "timeConvention": "UTC", "kind": "native", "coverage": "complete", "gaps": [],
        "expectedRecords": 1,
    }
    if updates.get("network") == "ethereum":
        meta["endUtc"] = "2025-01-02T00:00:00Z"
    meta.update(updates)
    if meta["dataset"] == "node-fills-by-block":
        meta.setdefault("blockRange", {"firstBlock": 101, "lastBlock": 101})
    return meta


def fill_batch(events, height=101):
    return {"block_number": height, "block_time": "2025-01-01T00:00:00.100",
            "local_time": "2025-01-01T00:00:00.120", "events": events}


class ArchiveTests(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.root = Path(temp.name)
        self.store = self.root / "store"
        self.file = self.root / "batch.gz"
        fill = {"coin": "BTC", "px": "42.1000", "sz": "1.2", "time": 1735689600100, "tid": 7}
        self.events = [["buyer", dict(fill, side="B", oid=1)], ["seller", dict(fill, side="A", oid=2)]]
        self.file.write_bytes(gzip.compress((json.dumps(fill_batch(self.events)) + "\n").encode(), mtime=0))

    def catalog(self):
        return archive.read_catalog(self.store / "published")["releases"]

    def read_member(self, info):
        data = self.store / "published" / info["path"] / info["fileName"]
        self.assertEqual(info["sha256"], hashlib.sha256(data.read_bytes()).hexdigest())
        self.assertEqual(info["bytes"], data.stat().st_size)
        with zipfile.ZipFile(data) as package:
            self.assertEqual(package.namelist(), [info["memberName"], "manifest.json"])
            self.assertIsNone(package.testzip())
            self.assertTrue(all(item.compress_type == zipfile.ZIP_DEFLATED for item in package.infolist()))
            payload = package.read(info["memberName"])
            manifest = json.loads(package.read("manifest.json"))
            self.assertEqual(manifest["dataset"], info["dataset"])
            self.assertEqual(manifest["memberSha256"], hashlib.sha256(payload).hexdigest())
            self.assertEqual(manifest["memberBytes"], len(payload))
            self.assertEqual(manifest["memberSha256"], info["memberSha256"])
            return payload

    def test_bytes_immutable_versions_and_retries(self):
        info = archive.publish(self.store, self.file, descriptor())
        folder = self.store / "published" / info["path"]
        self.assertEqual(info["fileName"], "hypercore-node-fills-by-block-perp-btc-2025-01-01T00Z-r1.zip")
        self.assertEqual(self.read_member(info), gzip.decompress(self.file.read_bytes()))
        self.assertEqual(info["format"], "zip")
        self.assertTrue(info["memberName"].endswith(".jsonl"))
        self.assertFalse((folder / "data.ndjson.gz").exists())
        self.assertEqual(info, archive.read_json(folder / "manifest.json"))
        self.assertEqual(info, archive.publish(self.store, self.file, descriptor()))
        with self.assertRaisesRegex(ValueError, "同一修訂"):
            archive.publish(self.store, self.file, descriptor(source="different source"))
        newer = archive.publish(self.store, self.file, descriptor(revision=2, source="verified again"))
        self.assertEqual(archive.publish(self.store, self.file, descriptor()), info)
        self.assertEqual(self.catalog(), [newer])
        self.assertTrue((folder / "manifest.json").exists())
        self.assertEqual(archive.initialize(self.store), self.store / "published")
        self.assertEqual(self.catalog(), [newer])

    def test_existing_revision_without_filename_can_be_retried(self):
        meta = descriptor()
        original = dict(meta, path="hypercore/node-fills-by-block/perp-btc/2025-01-01T000000Z_2025-01-01T010000Z/r1",
                        format="ndjson.gz", records=1, bytes=self.file.stat().st_size,
                        sha256=hashlib.sha256(self.file.read_bytes()).hexdigest())
        original.pop("expectedRecords")
        folder = self.store / "published" / original["path"]
        folder.mkdir(parents=True)
        (folder / "data.ndjson.gz").write_bytes(self.file.read_bytes())
        archive.write_json(folder / "manifest.json", original)
        archive.write_json(self.store / "published/catalog.json", {"formatVersion": 1, "releases": [original]})
        self.assertEqual(archive.publish(self.store, self.file, descriptor()), original)
        self.assertEqual(self.catalog(), [original])
        upgraded = archive.publish(self.store, self.file, descriptor(revision=2))
        self.assertTrue(upgraded["fileName"].endswith("-r2.zip"))
        self.assertEqual((folder / "data.ndjson.gz").read_bytes(), self.file.read_bytes())

    def test_separate_daily_ethereum_zips(self):
        chain = {"chainId": 1, "firstBlock": 100, "lastBlock": 100, "finalizedHeight": 110, "finalizedHash": "0x"+"1"*64}
        rows = {"blocks": {"number": "0x64", "timestamp": 1735689600, "transactions": ["0xff"]},
                "transactions": {"blockNumber": 100, "hash": "0xff", "value": "0xffff"},
                "receipts": {"blockNumber": "0x64", "transactionHash": "0xff", "logs": [{"data": "0x01"}]}}
        for dataset, row in rows.items():
            meta = descriptor(network="ethereum", dataset=dataset, scope="mainnet", chain=chain)
            source = self.root / (dataset + ".jsonl")
            source.write_bytes((json.dumps(row) + "\n").encode())
            info = archive.publish(self.store, source, meta)
            self.assertEqual(info["fileName"], f"ethereum-mainnet-{dataset}-2025-01-01-r1.zip")
            self.assertEqual(self.read_member(info), source.read_bytes())
            self.assertEqual(info["sha256"], archive.inspect_file(source, meta)["sha256"])
        self.assertEqual(len(self.catalog()), 3)
        with self.assertRaisesRegex(ValueError, "交易須有"):
            archive.inspect_file(source, dict(meta, dataset="transactions"))
        with self.assertRaisesRegex(ValueError, "收據須有"):
            archive.inspect_file(self.root / "transactions.jsonl", meta)
        with self.assertRaisesRegex(ValueError, "UTC 日"):
            archive.validate(dict(meta, endUtc="2025-01-01T01:00:00Z"))
        with self.assertRaisesRegex(ValueError, "UTC 日"):
            archive.validate(dict(meta, startUtc="2025-01-01T01:00:00Z", endUtc="2025-01-02T01:00:00Z"))
        with self.assertRaisesRegex(ValueError, "高度"):
            archive.inspect_file(source, dict(meta, chain=dict(chain, firstBlock=101, lastBlock=101)))

    def test_hour_rollover_and_zip64(self):
        source = self.root / "events.jsonl"
        source.write_bytes(gzip.decompress(self.file.read_bytes()))
        with patch.object(zipfile, "ZIP64_LIMIT", 128):
            info = archive.publish(self.store, source, descriptor())
            self.assertEqual(self.read_member(info), source.read_bytes())
        second = descriptor(startUtc="2025-01-01T01:00:00Z", endUtc="2025-01-01T02:00:00Z")
        with self.assertRaisesRegex(ValueError, "block_time"):
            archive.inspect_file(source, second)
        source.write_bytes(source.read_bytes().replace(b"T00:", b"T01:"))
        later = archive.publish(self.store, source, second)
        self.assertIn("T01Z", later["fileName"])
        self.assertEqual(len(self.catalog()), 2)
        for change in ({"endUtc":"2025-01-02T00:00:00Z"}, {"startUtc":"2025-01-01T00:05:00Z",
                                                          "endUtc":"2025-01-01T01:05:00Z"}):
            with self.assertRaisesRegex(ValueError, "UTC"):
                archive.validate(descriptor(**change))

    def test_hour_boundary_preserves_node_timestamp_precision(self):
        source = self.root / "data.jsonl"
        for stamp in ("2025-01-01T00:59:59.999999999", "2025-01-01T08:00:00.000001+08:00"):
            source.write_text(json.dumps(dict(fill_batch([]), block_time=stamp)) + "\n")
            info = archive.inspect_file(source, descriptor())
            self.assertEqual(info["memberSha256"], hashlib.sha256(source.read_bytes()).hexdigest())
        for stamp in ("2025-01-01", "2025-01-01T01:00:00Z"):
            source.write_text(json.dumps(dict(fill_batch([]), block_time=stamp)) + "\n")
            with self.assertRaisesRegex(ValueError, "block_time"):
                archive.inspect_file(source, descriptor())

    def test_truncated_wrong_count_checksum_and_invalid_rows(self):
        archive.initialize(self.store)
        for updates in ({"expectedRecords": 0}, {"expectedSha256": "0"*64}):
            with self.subTest(updates=updates), self.assertRaises(ValueError):
                archive.publish(self.store, self.file, descriptor(**updates))
        original = self.file.read_bytes()
        for payload in (b"", original[:-3], gzip.compress(b"oops\n"), gzip.compress(b"null\n"), gzip.compress(b'{"x":NaN}\n')):
            self.file.write_bytes(payload)
            with self.subTest(payload=payload), self.assertRaises((ValueError, EOFError, OSError)):
                archive.publish(self.store, self.file, descriptor())
        self.assertEqual(self.catalog(), [])
        self.assertEqual(list((self.store / "published").iterdir()), [self.store / "published/catalog.json"])

    def test_empty_partition_and_native_pair(self):
        self.file.write_bytes(gzip.compress(b""))
        chain = {"chainId": 1, "firstBlock": 10, "lastBlock": 10, "finalizedHeight": 12, "finalizedHash": "0x" + "1"*64}
        info = archive.publish(self.store, self.file, descriptor(network="ethereum", dataset="logs", kind="extracted",
                                                                 scope="mainnet", chain=chain, expectedRecords=0))
        self.assertEqual(info["records"], 0)
        self.file.write_bytes(gzip.compress(b'["0xtest",{"coin":"BTC","fee":"0.01"}]\n'))
        self.assertEqual(archive.inspect_file(self.file, descriptor(dataset="fills"))["records"], 1)
        with self.assertRaises(ValueError):
            archive.inspect_file(self.file, descriptor())

    def test_hourly_checkpoint_preserves_native_state(self):
        state = self.root / "state.rmp"
        state.write_bytes(b"\x81\xa4test\x01")
        meta = descriptor(dataset="abci-state", scope="mainnet", kind="snapshot", snapshotHeight=100,
                          expectedSha256=hashlib.sha256(state.read_bytes()).hexdigest())
        info = archive.publish(self.store, state, meta)
        self.assertEqual(info["format"], "zip")
        self.assertEqual(info["fileName"], "hypercore-abci-state-mainnet-2025-01-01T00Z-h100-r1.zip")
        folder = self.store / "published" / info["path"]
        self.assertTrue(info["memberName"].endswith(".rmp"))
        self.assertEqual(self.read_member(info), state.read_bytes())
        self.assertFalse((folder / "data.ndjson.gz").exists())
        self.assertEqual(archive.publish(self.store, state, meta), info)
        with self.assertRaisesRegex(ValueError, "同一修訂"):
            archive.publish(self.store, state, dict(meta, snapshotHeight=101))
        archive.publish(self.store, state, dict(meta, snapshotHeight=101,
                        startUtc="2025-01-01T01:00:00Z", endUtc="2025-01-01T02:00:00Z"))
        self.assertEqual(len(self.catalog()), 2)
        for changes in ({"snapshotHeight": -1}, {"expectedSha256": "0"*64}, {"expectedRecords": 2}):
            with self.subTest(changes=changes), self.assertRaises(ValueError):
                archive.publish(self.store, state, dict(meta, **changes))
        state.write_bytes(b"")
        with self.assertRaises(ValueError):
            archive.inspect_file(state, dict(meta, expectedSha256=hashlib.sha256(b"").hexdigest()))

    def test_l4_block_batches_preserve_order_and_empty_blocks(self):
        samples = {
            "raw-book-diffs": {"coin": "BTC", "oid": 1, "user": "u", "side": "Bid", "px": "42",
                               "raw_book_diff": {"new": {"sz": "1.10"}}},
            "order-statuses": {"time": "t", "user": "u", "status": "open",
                               "order": {"coin": "BTC", "oid": 1, "side": "B", "limitPx": "42"}},
            "node-fills-by-block": self.events[0],
        }
        for dataset, event in samples.items():
            meta = descriptor(dataset=dataset, blockRange={"firstBlock": 101, "lastBlock": 102}, expectedRecords=2)
            rows = [fill_batch([event]), fill_batch([], 102)]
            self.file.write_bytes(gzip.compress(b"".join((json.dumps(r) + "\n").encode() for r in rows)))
            info = archive.publish(self.store, self.file, meta)
            self.assertEqual(info["blockRange"], meta["blockRange"])
            self.assertEqual(info["records"], 2)
        self.assertEqual(len(self.catalog()), 3)
        meta = descriptor(dataset="raw-book-diffs", blockRange={"firstBlock": 101, "lastBlock": 103})
        for row in ({"block_number": 102, "events": []}, {"block_number": 101, "events": [{}]},
                    {"block_number": 101, "events": []}, {"block_number": 104, "events": []}):
            self.file.write_bytes(gzip.compress(json.dumps(row).encode()))
            with self.subTest(row=row), self.assertRaises(ValueError):
                archive.inspect_file(self.file, meta)

    def test_fills_count_blocks_and_preserve_both_sides(self):
        info = archive.publish(self.store, self.file, descriptor())
        self.assertEqual(info["records"], 1)
        self.assertEqual(json.loads(self.read_member(info))["events"], self.events)
        for events in ([{"coin": "BTC", "side_info": []}], [["buyer", {}]], [self.events[0][1]]):
            self.file.write_bytes(gzip.compress(json.dumps(fill_batch(events)).encode()))
            with self.subTest(events=events), self.assertRaises(ValueError):
                archive.inspect_file(self.file, descriptor())
        with self.assertRaises(ValueError):
            archive.validate(descriptor(blockRange=None))

    def test_retired_series_are_readable_but_not_published(self):
        with self.assertRaisesRegex(ValueError, "停止發佈"):
            archive.publish(self.store, self.file, descriptor(dataset="trades"))
        meta = descriptor(dataset="markets", kind="reference")
        self.assertEqual(archive.inspect_file(self.file, meta)["records"], 1)
        with self.assertRaisesRegex(ValueError, "停止發佈"):
            archive.publish(self.store, self.file, meta)

    def test_coverage_and_overlap(self):
        gap = {"startUtc":"2025-01-01T00:01:00Z", "endUtc":"2025-01-01T00:02:00Z", "reason":"source gap"}
        info = archive.publish(self.store, self.file, descriptor(coverage="partial", gaps=[gap]))
        self.assertEqual(info["gaps"], [gap])
        for changes in ({"startUtc":"2025-01-01T00:30:00Z"}, {"coverage":"partial"}, {"gaps":[gap]},
                        {"coverage":"partial", "gaps":[gap,gap]}, {"scope":"../escape"}):
            with self.subTest(changes=changes), self.assertRaises(ValueError):
                archive.publish(self.store, self.file, descriptor(**changes))
        self.assertEqual(self.catalog(), [info])

    def test_ethereum_anchor_and_l2_sampling(self):
        chain = {"chainId":1, "firstBlock":100, "lastBlock":100, "finalizedHeight":110, "finalizedHash":"0x"+"1"*64}
        base = descriptor(network="ethereum", dataset="blocks", scope="mainnet", chain=chain)
        archive.validate(base)
        for key, value in (("chainId", 2), ("finalizedHeight", 99), ("finalizedHash", "x"), ("lastBlock", 101)):
            bad = copy.deepcopy(base)
            bad["chain"][key] = value
            with self.subTest(key=key), self.assertRaises(ValueError):
                archive.validate(bad)
        l2 = descriptor(dataset="l2-snapshots", kind="snapshot")
        with self.assertRaises(ValueError):
            archive.validate(l2)
        archive.validate(dict(l2,sampling={"depthPerSide":20, "intervalMs":None, "rule":"source event"}))

    def test_retry_after_interrupted_catalog_update(self):
        archive.initialize(self.store)
        with patch.object(archive, "replace_catalog", side_effect=OSError("interrupted")):
            with self.assertRaises(OSError):
                archive.publish(self.store, self.file, descriptor())
        self.assertEqual(self.catalog(), [])
        info = archive.publish(self.store, self.file, descriptor())
        self.assertEqual(self.catalog(), [info])

    def test_concurrent_distinct_partitions(self):
        def add(scope):
            return archive.publish(self.store, self.file, descriptor(scope=scope))
        with ThreadPoolExecutor(max_workers=5) as pool:
            results = list(pool.map(add, ("a", "b", "c", "d", "e")))
        self.assertEqual({r["path"] for r in self.catalog()}, {r["path"] for r in results})


if __name__ == "__main__":
    unittest.main()
