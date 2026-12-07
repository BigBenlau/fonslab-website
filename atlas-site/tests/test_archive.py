import copy
import gzip
import hashlib
import json
import tempfile
import unittest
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

    def test_bytes_immutable_versions_and_retries(self):
        info = archive.publish(self.store, self.file, descriptor())
        folder = self.store / "published" / info["path"]
        self.assertEqual(info["fileName"], "hypercore-node-fills-by-block-perp-btc-20250101T000000Z-20250101T010000Z-r1.ndjson.gz")
        self.assertEqual((folder / info["fileName"]).read_bytes(), self.file.read_bytes())
        self.assertTrue((folder / "data.ndjson.gz").samefile(folder / info["fileName"]))
        self.assertEqual(info["sha256"], hashlib.sha256(self.file.read_bytes()).hexdigest())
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
        original = archive.publish(self.store, self.file, descriptor())
        folder = self.store / "published" / original["path"]
        (folder / original.pop("fileName")).unlink()
        archive.write_json(folder / "manifest.json", original)
        archive.write_json(self.store / "published/catalog.json", {"formatVersion": 1, "releases": [original]})
        self.assertEqual(archive.publish(self.store, self.file, descriptor()), original)
        self.assertEqual(self.catalog(), [original])
        upgraded = archive.publish(self.store, self.file, descriptor(revision=2))
        self.assertTrue(upgraded["fileName"].endswith("-r2.ndjson.gz"))
        self.assertEqual((folder / "data.ndjson.gz").read_bytes(), self.file.read_bytes())

    def test_ethereum_pair_has_distinct_names_and_matching_height_range(self):
        chain = {"chainId": 1, "firstBlock": 100, "lastBlock": 100, "finalizedHeight": 110, "finalizedHash": "0x"+"1"*64}
        for dataset in ("blocks", "transactions"):
            meta = descriptor(network="ethereum", dataset=dataset, scope="mainnet", chain=chain)
            info = archive.publish(self.store, self.file, meta)
            name = "ethereum-mainnet-" + dataset + "-100-100-r1.ndjson.gz"
            self.assertEqual(info["fileName"], name)
            self.assertTrue((self.store / "published" / info["path"] / name).is_file())
        self.assertEqual(len(self.catalog()), 2)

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

    def test_native_checkpoints_partition_by_height(self):
        state = self.root / "state.rmp"
        state.write_bytes(b"\x81\xa4test\x01")
        meta = descriptor(dataset="abci-state", scope="mainnet", kind="snapshot", snapshotHeight=100,
                          expectedSha256=hashlib.sha256(state.read_bytes()).hexdigest())
        info = archive.publish(self.store, state, meta)
        self.assertEqual(info["format"], "rmp")
        self.assertEqual(info["fileName"], "hypercore-abci-state-mainnet-100-r1.rmp")
        folder = self.store / "published" / info["path"]
        self.assertEqual((folder / info["fileName"]).read_bytes(), state.read_bytes())
        self.assertFalse((folder / "data.ndjson.gz").exists())
        self.assertEqual(archive.publish(self.store, state, meta), info)
        archive.publish(self.store, state, dict(meta, snapshotHeight=101))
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
        data = self.store / "published" / info["path"] / info["fileName"]
        self.assertEqual(json.loads(gzip.decompress(data.read_bytes()))["events"], self.events)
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
