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
        "schemaVersion": "test-v1", "source": "synthetic fixture",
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
            self.assertNotIn("revision", manifest)
            self.assertEqual(manifest["memberSha256"], hashlib.sha256(payload).hexdigest())
            self.assertEqual(manifest["memberBytes"], len(payload))
            self.assertEqual(manifest["memberSha256"], info["memberSha256"])
            return payload

    def test_single_package_per_hour_and_retries(self):
        info = archive.publish(self.store, self.file, descriptor())
        folder = self.store / "published" / info["path"]
        self.assertEqual(info["fileName"], "hypercore-node-fills-by-block-perp-btc-2025-01-01T00Z.zip")
        self.assertEqual(self.read_member(info), gzip.decompress(self.file.read_bytes()))
        self.assertEqual(info["format"], "zip")
        self.assertTrue(info["memberName"].endswith(".jsonl"))
        self.assertNotIn("revision", info)
        self.assertEqual(info, archive.publish(self.store, self.file, descriptor()))
        self.file.write_bytes(gzip.compress(json.dumps(fill_batch([])).encode()))
        corrected = archive.publish(self.store, self.file, descriptor())
        self.assertEqual((info["path"], info["fileName"]), (corrected["path"], corrected["fileName"]))
        self.assertNotEqual(info["sha256"], corrected["sha256"])
        self.assertEqual(self.read_member(corrected), gzip.decompress(self.file.read_bytes()))
        self.assertEqual(self.catalog(), [corrected])
        self.assertEqual(corrected, archive.read_json(folder / "manifest.json"))
        self.assertEqual(set(folder.iterdir()), {folder / "manifest.json", folder / info["fileName"]})
        self.assertEqual(archive.initialize(self.store), self.store / "published")
        self.assertEqual(self.catalog(), [corrected])

    def test_failed_correction_keeps_current_package(self):
        info = archive.publish(self.store, self.file, descriptor())
        original = self.read_member(info)
        self.file.write_bytes(gzip.compress(json.dumps(fill_batch([])).encode()))
        with self.assertRaisesRegex(ValueError, "實際"):
            archive.publish(self.store, self.file, descriptor(expectedRecords=2))
        with patch.object(archive, "replace_catalog", side_effect=OSError("interrupted")):
            with self.assertRaises(OSError):
                archive.publish(self.store, self.file, descriptor())
        self.assertEqual(self.catalog(), [info])
        self.assertEqual(self.read_member(info), original)
        self.assertEqual(archive.read_json(self.store / "published" / info["path"] / "manifest.json"), info)

    def test_retry_repairs_corrupted_zip_of_same_size(self):
        info = archive.publish(self.store, self.file, descriptor())
        data = self.store / "published" / info["path"] / info["fileName"]
        with data.open("r+b") as stream:
            stream.write(b"!!")
        repaired = archive.publish(self.store, self.file, descriptor())
        self.assertEqual(self.read_member(repaired), gzip.decompress(self.file.read_bytes()))
        self.assertEqual(self.catalog(), [repaired])

    def test_example_hourly_archive(self):
        fixtures = Path(__file__).parent / "fixtures"
        meta = archive.read_json(fixtures / "blocks.json")
        source = fixtures / "blocks.jsonl"
        info = archive.publish(self.store, source, meta)
        self.assertEqual(info["fileName"], "ethereum-mainnet-blocks-2025-01-01T00Z.zip")
        self.assertEqual(info["path"], "ethereum/blocks/mainnet/2025-01-01T000000Z_2025-01-01T010000Z")
        self.assertEqual(self.read_member(info), source.read_bytes())
        corrected = archive.publish(self.store, source, dict(meta, source="corrected test description"))
        self.assertEqual(self.catalog(), [corrected])
        self.assertEqual(len(list(self.store.rglob("*.zip"))), 1)

    def test_separate_hourly_ethereum_zips(self):
        chain = {"chainId": 1, "firstBlock": 100, "lastBlock": 100, "finalizedHeight": 110, "finalizedHash": "0x"+"1"*64}
        block, tx = "0x"+"a"*64, "0x"+"b"*64
        common = {"blockNumber": 100, "blockHash": block, "transactionIndex": "0x0"}
        rows = {"blocks": {"number": "0x64", "hash": block, "parentHash": "0x"+"0"*64,
                           "timestamp": 1735689600, "transactions": [tx]},
                "transactions": dict(common, hash=tx, value="0xffff"),
                "receipts": dict(common, transactionHash=tx, logs=[])}
        for dataset, row in rows.items():
            meta = descriptor(network="ethereum", dataset=dataset, scope="mainnet", chain=chain)
            source = self.root / (dataset + ".jsonl")
            source.write_bytes((json.dumps(row) + "\n").encode())
            info = archive.publish(self.store, source, meta)
            self.assertEqual(info["fileName"], f"ethereum-mainnet-{dataset}-2025-01-01T00Z.zip")
            self.assertEqual(self.read_member(info), source.read_bytes())
            self.assertEqual(info["sha256"], archive.inspect_file(source, meta)["sha256"])
        self.assertEqual(len(self.catalog()), 3)
        with self.assertRaisesRegex(ValueError, "交易須有"):
            archive.inspect_file(source, dict(meta, dataset="transactions"))
        with self.assertRaisesRegex(ValueError, "收據須有"):
            archive.inspect_file(self.root / "transactions.jsonl", meta)
        logs = dict(meta, dataset="logs", kind="extracted")
        archive.validate(logs)
        self.assertEqual(archive.data_filename(logs), "ethereum-mainnet-logs-2025-01-01T00Z.zip")
        for change in ({"endUtc": "2025-01-02T00:00:00Z"}, {"endUtc": "2025-01-01T00:59:59Z"},
                       {"startUtc": "2025-01-01T01:05:00Z", "endUtc": "2025-01-01T02:05:00Z"}):
            with self.assertRaisesRegex(ValueError, "UTC 整點小時"):
                archive.validate(dict(meta, **change))
        with self.assertRaisesRegex(ValueError, "高度"):
            archive.inspect_file(source, dict(meta, chain=dict(chain, firstBlock=101, lastBlock=101)))

    def test_quality_gates_and_sibling_digests(self):
        meta = archive.read_json(Path(__file__).parent / "fixtures" / "blocks.json")
        meta.update(expectedRecords=1, startUtc="2026-12-01T00:00:00Z", endUtc="2026-12-01T01:00:00Z",
                    chain=dict(meta["chain"], lastBlock=100))
        source = self.root / "example.jsonl"
        examples = {d["id"]: d["example"] for d in archive.DATASETS}
        def write(*rows):
            source.write_text("".join(json.dumps(r)+"\n" for r in rows))
        for name in ("receipts", "blocks", "transactions", "logs"):
            spec = dict(meta, dataset=name, kind="extracted" if name == "logs" else "native")
            row = examples[name]
            write(row)
            self.assertIn("quality", archive.publish(self.store, source, spec))
            if name in ("transactions", "receipts"):
                write(row, row)
                with self.assertRaises(ValueError):
                    archive.inspect_file(source, dict(spec, expectedRecords=2))
        write({"blockNumber":100})
        with self.assertRaises(ValueError):
            archive.inspect_file(source, spec)
        write(dict(examples["logs"], data="0xff"))
        with self.assertRaisesRegex(ValueError, "logsDigest"):
            archive.publish(self.store, source, spec)
        write(dict(examples["transactions"], hash="0x"+"5"*64))
        with self.assertRaisesRegex(ValueError, "transactionsDigest"):
            archive.publish(self.store, source, dict(meta, dataset="transactions"))

    def test_parent_link_within_hour_and_across_midnight(self):
        fixtures = Path(__file__).parent / "fixtures"
        meta = archive.read_json(fixtures / "blocks.json")
        rows = [json.loads(r) for r in (fixtures / "blocks.jsonl").read_text().splitlines()]
        source = self.root / "blocks.jsonl"
        rows[1]["parentHash"] = "0x"+"9"*64
        source.write_text("\n".join(map(json.dumps, rows)))
        with self.assertRaisesRegex(ValueError, "parentHash"):
            archive.inspect_file(source, meta)
        archive.publish(self.store, fixtures / "blocks.jsonl", meta)
        source.write_text(json.dumps(dict(rows[0], number=99, timestamp=1735689599)))
        previous = dict(meta, expectedRecords=1, startUtc="2024-12-31T23:00:00Z", endUtc=meta["startUtc"],
                        chain=dict(meta["chain"],firstBlock=99,lastBlock=99))
        with self.assertRaisesRegex(ValueError, "跨小時 parentHash"):
            archive.publish(self.store, source, previous)

    def test_wrong_market_for_all_three_feeds(self):
        for d in archive.DATASETS:
            if d["id"] not in archive.BLOCK_STREAMS:
                continue
            source = self.root / "batch.jsonl"
            source.write_text(json.dumps(d["example"]))
            block = d["example"]["block_number"]
            meta = descriptor(dataset=d["id"], scope="perp-eth", startUtc="2026-12-01T09:00:00Z",
                              endUtc="2026-12-01T10:00:00Z", blockRange={"firstBlock":block, "lastBlock":block})
            with self.assertRaisesRegex(ValueError, "事件市場"):
                archive.inspect_file(source, meta)

    def test_ethereum_hour_boundaries_and_distinct_packages(self):
        fixtures = Path(__file__).parent / "fixtures"
        meta = archive.read_json(fixtures / "blocks.json")
        source = self.root / "blocks.jsonl"
        rows = [json.loads(line) for line in (fixtures / "blocks.jsonl").read_text().splitlines()]
        def write_times(first, last):
            source.write_text("".join(json.dumps(dict(row, timestamp=ts)) + "\n"
                                      for row, ts in zip(rows, (first, last))))
        midnight = 1735689600
        write_times(midnight, hex(midnight + 3599))
        first = archive.publish(self.store, source, meta)
        write_times(midnight, midnight + 3600)
        with self.assertRaisesRegex(ValueError, "區塊時間超出 UTC 小時"):
            archive.inspect_file(source, meta)
        late = dict(meta, startUtc="2025-01-01T23:00:00Z", endUtc="2025-01-02T00:00:00Z")
        with self.assertRaisesRegex(ValueError, "區塊時間超出 UTC 小時"):
            archive.inspect_file(source, late)
        write_times(hex(midnight + 23 * 3600), midnight + 86400 - 1)
        last = archive.publish(self.store, source, late)
        self.assertEqual(last["fileName"], "ethereum-mainnet-blocks-2025-01-01T23Z.zip")
        self.assertNotEqual(first["path"], last["path"])
        self.assertEqual(len(self.catalog()), 2)

    def test_hourly_publish_does_not_overwrite_a_legacy_day(self):
        fixtures = Path(__file__).parent / "fixtures"
        meta = archive.read_json(fixtures / "blocks.json")
        published = archive.initialize(self.store)
        legacy = {"formatVersion": 1, "releases": [dict(meta, endUtc="2025-01-02T00:00:00Z")]}
        archive.replace_catalog(self.store, published, legacy)
        with self.assertRaisesRegex(ValueError, "日檔"):
            archive.publish(self.store, fixtures / "blocks.jsonl", meta)
        self.assertEqual(archive.read_catalog(published), legacy)
        self.assertEqual(list(published.rglob("*.zip")), [])

    def test_hour_rollover_and_zip64(self):
        source = self.root / "events.jsonl"
        source.write_bytes(gzip.decompress(self.file.read_bytes()))
        with patch.object(zipfile, "ZIP64_LIMIT", 128):
            info = archive.publish(self.store, source, descriptor())
            self.assertEqual(self.read_member(info), source.read_bytes())
        second = descriptor(blockRange={"firstBlock": 102, "lastBlock": 102}, startUtc="2025-01-01T01:00:00Z", endUtc="2025-01-01T02:00:00Z")
        with self.assertRaisesRegex(ValueError, "block_time"):
            archive.inspect_file(source, second)
        source.write_bytes(source.read_bytes().replace(b"T00:", b"T01:").replace(b'"block_number": 101', b'"block_number": 102'))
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
        self.assertEqual({p.name for p in (self.store / "published").iterdir()}, {"catalog.json", "summary.json"})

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

    def snapshot(self, height=100, timestamp="2025-01-01T00:01:23.456123789Z"):
        state = self.root / "state.rmp"
        state.write_bytes(b"\x81\xa4test\x01")
        meta = descriptor(dataset="abci-state", scope="mainnet", kind="snapshot",
                          snapshotHeight=height, snapshotTimeUtc=timestamp,
                          expectedSha256=hashlib.sha256(state.read_bytes()).hexdigest())
        del meta["startUtc"], meta["endUtc"]
        return state, meta

    def test_native_snapshots_share_an_hour_without_overwriting(self):
        state, meta = self.snapshot()
        info = archive.publish(self.store, state, meta)
        self.assertEqual(info["fileName"], "hypercore-abci-state-mainnet-100.zip")
        self.assertEqual(info["path"], "hypercore/abci-state/mainnet/100")
        self.assertEqual(info["memberName"], "hypercore-abci-state-mainnet-100.rmp")
        self.assertEqual(info["snapshotTimeUtc"], meta["snapshotTimeUtc"])
        self.assertNotEqual(info["publishedAt"], info["snapshotTimeUtc"])
        self.assertNotIn("startUtc", info)
        self.assertNotIn("endUtc", info)
        self.assertEqual(self.read_member(info), state.read_bytes())
        with zipfile.ZipFile(self.store / "published" / info["path"] / info["fileName"]) as f:
            self.assertEqual(json.loads(f.read("manifest.json"))["snapshotTimeUtc"], meta["snapshotTimeUtc"])
        second = archive.publish(self.store, state, dict(meta, snapshotHeight=101,
                                 snapshotTimeUtc="2025-01-01T00:30:00Z"))
        self.assertEqual(archive.publish(self.store, state, meta), info)
        self.assertEqual(self.catalog(), [second, info])
        archive.publish(self.store, self.file, descriptor())
        self.assertEqual(len(self.catalog()), 3)
        self.assertEqual(self.read_member(info), state.read_bytes())

    def test_snapshot_correction_by_height_and_legacy_url(self):
        state, meta = self.snapshot()
        old = archive.initialize(self.store)
        folder = old / "hypercore/abci-state/mainnet/2025-01-01T000000Z_2025-01-01T010000Z"
        folder.mkdir(parents=True)
        legacy = folder / "hypercore-abci-state-mainnet-2025-01-01T00Z.zip"
        legacy.write_bytes(b"existing")
        archive.replace_catalog(self.store, old, {"formatVersion": 1, "releases": [
            dict(descriptor(dataset="abci-state", scope="mainnet", kind="snapshot", snapshotHeight=100),
                 path=str(folder.relative_to(old)), fileName=legacy.name)]})
        first = archive.publish(self.store, state, meta)
        state.write_bytes(b"\x81\xa4test\x02")
        corrected = archive.publish(self.store, state, dict(meta,
                                    expectedSha256=hashlib.sha256(state.read_bytes()).hexdigest()))
        self.assertEqual(first["path"], corrected["path"])
        self.assertEqual(first["fileName"], corrected["fileName"])
        self.assertNotEqual(first["sha256"], corrected["sha256"])
        self.assertEqual(self.catalog(), [corrected])
        self.assertEqual(legacy.read_bytes(), b"existing")
        self.assertEqual(self.read_member(corrected), state.read_bytes())

    def test_snapshot_requires_block_timestamp_and_checksum(self):
        state, meta = self.snapshot()
        for changes in ({"snapshotHeight": -1}, {"expectedSha256": "0"*64}, {"expectedRecords": 2},
                        {"snapshotTimeUtc": "2025-02-30T00:00:00Z"}, {"snapshotTimeUtc": "2025-01-01"},
                        {"startUtc": "2025-01-01T00:00:00Z"}, {"scope": "perp-btc"}):
            with self.subTest(changes=changes), self.assertRaises(ValueError):
                archive.inspect_file(state, dict(meta, **changes))
        for key in ("snapshotTimeUtc", "snapshotHeight", "expectedSha256"):
            with self.subTest(key=key), self.assertRaises(ValueError):
                archive.inspect_file(state, {k: v for k, v in meta.items() if k != key})
        with self.assertRaises(ValueError):
            archive.publish(self.store, state, {k: v for k, v in meta.items() if k != "snapshotTimeUtc"})
        self.assertFalse((self.store / "published" / "catalog.json").exists())
        state.write_bytes(b"")
        with self.assertRaises(ValueError):
            archive.inspect_file(state, dict(meta, expectedSha256=hashlib.sha256(b"").hexdigest()))

    def test_dataset_examples_match_the_partition_rules(self):
        definitions = json.loads((Path(__file__).parents[1] / "lib/datasets.json").read_text(encoding="utf-8"))
        for dataset in definitions:
            name = dataset["id"]
            row = dataset["example"]
            with self.subTest(dataset=name):
                if name == "abci-state":
                    _, meta = self.snapshot(row["snapshotHeight"], row["snapshotTimeUtc"])
                    self.assertEqual(archive.data_filename(meta), row["fileName"])
                    continue
                if dataset["network"] == "ethereum":
                    meta = descriptor(network="ethereum", dataset=name, scope="mainnet",
                                      kind="extracted" if name == "logs" else "native",
                                      startUtc="2026-12-01T00:00:00Z", endUtc="2026-12-01T01:00:00Z",
                                      chain={"chainId": 1, "firstBlock": 100, "lastBlock": 100,
                                             "finalizedHeight": 100, "finalizedHash": "0x" + "a" * 64})
                else:
                    meta = descriptor(dataset=name, startUtc="2026-12-01T09:00:00Z", endUtc="2026-12-01T10:00:00Z",
                                      blockRange={"firstBlock": 900000001, "lastBlock": 900000001})
                path = self.root / (name + ".jsonl")
                path.write_text(json.dumps(row) + "\n", encoding="utf-8")
                self.assertEqual(archive.inspect_file(path, meta)["records"], 1)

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

    def test_index_hash_and_rollback(self):
        first = archive.publish(self.store, self.file, descriptor())
        root = self.store / "published"
        path = root / "indexes/hypercore/node-fills-by-block/perp-btc/2025-01.json"
        summary = archive.read_json(root / "summary.json")
        self.assertEqual(summary["series"][0]["months"][0]["sha256"], hashlib.sha256(path.read_bytes()).hexdigest())
        self.assertEqual(archive.read_json(path)["releases"], [first])
        import os
        replace = os.replace
        def fail(source, destination):
            if source.name == "summary.json":
                raise OSError("simulated interruption")
            return replace(source, destination)
        self.file.write_bytes(gzip.compress(json.dumps(fill_batch([])).encode()))
        with patch("os.replace",side_effect=fail), self.assertRaises(OSError):
            archive.publish(self.store, self.file, descriptor())
        self.assertEqual(self.catalog(), [first])
        self.assertEqual(archive.read_json(path)["releases"], [first])
        self.assertEqual(archive.read_json(root / "summary.json"), summary)
        self.assertEqual(archive.publish(self.store, self.file, descriptor())["records"], 1)
        self.assertNotEqual(archive.read_json(root / "summary.json")["series"][0]["latest"]["sha256"], first["sha256"])

    def test_concurrent_distinct_partitions(self):
        def add(scope):
            return archive.publish(self.store, self.file, descriptor(scope=scope, market="BTC"))
        with ThreadPoolExecutor(max_workers=5) as pool:
            results = list(pool.map(add, ("a", "b", "c", "d", "e")))
        self.assertEqual({r["path"] for r in self.catalog()}, {r["path"] for r in results})


if __name__ == "__main__":
    unittest.main()
