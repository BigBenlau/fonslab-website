"""Publish a height- or hour-partitioned ZIP for one Atlas dataset."""

import argparse
import fcntl
import gzip
import hashlib
import json
import os
import re
import sys
import tempfile
import zipfile
import zlib
from contextlib import contextmanager
from datetime import datetime, timedelta, timezone
from pathlib import Path

if __package__:
    from .indexes import install
    from .quality import EthereumChecks, check_market, compare_release
else:  # python scripts/archive.py ...
    from indexes import install
    from quality import EthereumChecks, check_market, compare_release


DATASETS = json.loads((Path(__file__).resolve().parents[1] / "lib/datasets.json").read_text(encoding="utf-8"))
SERIES = {(d["network"], d["id"]) for d in DATASETS}
RETIRED = {("hypercore", name) for name in ("markets", "fills", "l2-snapshots", "trades")}
BLOCK_STREAMS = {"raw-book-diffs", "order-statuses", "node-fills-by-block"}
KINDS = {
    "blocks": {"native"}, "transactions": {"native", "extracted"}, "receipts": {"native"},
    "logs": {"extracted"}, "markets": {"reference"}, "trades": {"native"},
    "fills": {"native"}, "l2-snapshots": {"snapshot", "reconstructed"},
    "abci-state": {"snapshot"}, **{name: {"native"} for name in BLOCK_STREAMS},
}
HASH = re.compile(r"[0-9a-f]{64}")
UTC = re.compile(r"[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}Z")
BASE_FIELDS = {"network", "dataset", "scope", "schemaVersion",
               "source", "timeConvention", "kind", "coverage", "gaps", "expectedRecords"}


def require(condition, message):
    if not condition:
        raise ValueError(message)


def positive_integer(value, minimum=0):
    return type(value) is int and minimum <= value <= 2**53 - 1


def utc(value):
    require(isinstance(value, str) and UTC.fullmatch(value), "時間格式應為 YYYY-MM-DDTHH:MM:SSZ")
    return datetime.strptime(value, "%Y-%m-%dT%H:%M:%SZ")


def nonempty(value):
    return isinstance(value, str) and bool(value.strip())


def validate(meta):
    require(isinstance(meta, dict), "分區描述必須是物件")
    snapshot = meta.get("dataset") == "abci-state"
    required = BASE_FIELDS | ({"snapshotHeight", "snapshotTimeUtc"} if snapshot else {"startUtc", "endUtc"})
    require(required <= meta.keys(), "缺少分區欄位 " + ", ".join(sorted(required - meta.keys())))
    optional = {"market", "chain", "sampling", "expectedSha256", "blockRange"}
    require(not (meta.keys() - required - optional), "分區描述包含未定義欄位")
    require((meta["network"], meta["dataset"]) in SERIES | RETIRED, "資料集未收錄於字典")
    require(meta["kind"] in KINDS[meta["dataset"]], "來源類型與資料集不符")
    require(isinstance(meta["scope"], str) and re.fullmatch(r"[a-z0-9][a-z0-9-]{0,79}", meta["scope"]), "scope 須使用小寫英文、數字或連字號")
    if "market" in meta:
        require(meta["dataset"] in BLOCK_STREAMS and nonempty(meta["market"]), "market 只適用於事件分區")
        if meta["scope"].startswith("perp-"):
            require(meta["market"].lower() == meta["scope"][5:], "market 與 scope 不符")
    if snapshot:
        # Block height identifies an ABCI snapshot. The verified block time lets the
        # catalog group multiple distinct snapshots into the same UTC hour.
        stamp = meta["snapshotTimeUtc"]
        require(meta["scope"] == "mainnet" and isinstance(stamp, str)
                and re.fullmatch(r"[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}(?:\.[0-9]{1,9})?Z", stamp),
                "ABCI State 須提供主網區塊的實際 snapshotTimeUtc")
        utc(stamp[:19] + "Z")  # Validate calendar fields without truncating the stored timestamp.
    else:
        # Both networks use [start, end) UTC hours. A record exactly at end belongs
        # to the next file, including when the boundary is midnight.
        start, end = utc(meta["startUtc"]), utc(meta["endUtc"])
        require(start.minute == start.second == 0 and end - start == timedelta(hours=1),
                "分區須為一個 UTC 整點小時")
    require(positive_integer(meta["expectedRecords"]), "預期筆數無效")
    require(all(nonempty(meta[k]) for k in ("source", "schemaVersion", "timeConvention")), "來源、格式版本與時間約定必須填寫")
    if "expectedSha256" in meta:
        require(isinstance(meta["expectedSha256"], str) and HASH.fullmatch(meta["expectedSha256"]), "預期 SHA-256 須為 64 位小寫十六進位")
    gaps = meta["gaps"]
    require(isinstance(gaps, list) and meta["coverage"] in ("complete", "partial"), "時段完整性或缺口格式無效")
    require((meta["coverage"] == "partial") == bool(gaps), "部分涵蓋的檔案須列出缺口，完整檔案的 gaps 須為空陣列")
    require(not snapshot or not gaps, "快照不可有時間缺口")
    last = meta.get("startUtc")
    for gap in gaps:
        require(isinstance(gap, dict) and gap.keys() == {"startUtc", "endUtc", "reason"} and nonempty(gap["reason"]), "每段缺口都須填寫起訖與原因")
        require(utc(last) <= utc(gap["startUtc"]) < utc(gap["endUtc"]) <= utc(meta["endUtc"]), "缺口超出範圍、重疊或順序有誤")
        last = gap["endUtc"]
    if meta["network"] == "ethereum":
        chain = meta.get("chain")
        require(isinstance(chain, dict) and chain.keys() == {"chainId", "firstBlock", "lastBlock", "finalizedHeight", "finalizedHash"}, "缺少主網高度或 finalized 錨點")
        require(meta["scope"] == "mainnet" and type(chain["chainId"]) is int and chain["chainId"] == 1, "Ethereum 主網須為 mainnet 與 chain ID 1")
        require(all(positive_integer(chain[k]) for k in ("firstBlock", "lastBlock", "finalizedHeight"))
                and chain["firstBlock"] <= chain["lastBlock"] <= chain["finalizedHeight"], "區塊範圍超出 finalized 高度")
        require(isinstance(chain["finalizedHash"], str) and re.fullmatch(r"0x[0-9a-fA-F]{64}", chain["finalizedHash"]), "finalizedHash 無效")
        if meta["dataset"] == "blocks" and meta["coverage"] == "complete":
            require(meta["expectedRecords"] == chain["lastBlock"] - chain["firstBlock"] + 1, "完整區塊檔案的筆數應與高度區間一致")
    else:
        require("chain" not in meta, "HyperCore 分區不使用 Ethereum 高度描述")
    if meta["dataset"] == "abci-state":
        require(positive_integer(meta.get("snapshotHeight")), "ABCI State 須填寫 snapshotHeight")
        require(meta["expectedRecords"] == 1 and meta["coverage"] == "complete", "每份 ABCI State 須為一個完整快照")
        require("expectedSha256" in meta, "請提供原始 .rmp 的 expectedSha256")
    if meta["dataset"] in BLOCK_STREAMS or "blockRange" in meta:
        require(meta["dataset"] in BLOCK_STREAMS or meta["dataset"] == "trades", "blockRange 僅用於 HyperCore 事件")
        bounds = meta.get("blockRange")
        require(isinstance(bounds, dict) and bounds.keys() == {"firstBlock", "lastBlock"}
                and all(positive_integer(v) for v in bounds.values())
                and bounds["firstBlock"] <= bounds["lastBlock"], "須提供有效 blockRange")
    if meta["dataset"] == "l2-snapshots":
        s = meta.get("sampling")
        require(isinstance(s, dict) and s.keys() == {"depthPerSide", "intervalMs", "rule"}, "盤口須列出深度、間隔和取樣規則")
        require(positive_integer(s["depthPerSide"], 1) and (s["intervalMs"] is None or positive_integer(s["intervalMs"], 1)) and nonempty(s["rule"]), "盤口取樣資訊無效")
    else:
        require("sampling" not in meta, "sampling 僅用於盤口快照")


def reject_constant(value):
    raise ValueError("無效的 JSON 數值 " + value)


def read_json(path):
    return json.loads(path.read_text(encoding="utf-8"), parse_constant=reject_constant)


def data_filename(meta):
    if meta["dataset"] == "abci-state":
        return f"hypercore-abci-state-mainnet-{meta['snapshotHeight']}.zip"
    # Validation guarantees an exact UTC hour. Keep this filename suffix in sync
    # with the browser’s release validation in lib/catalog.ts.
    stamp = meta["startUtc"][:13] + "Z"
    if meta["network"] == "ethereum":
        return f"ethereum-mainnet-{meta['dataset']}-{stamp}.zip"
    return f"hypercore-{meta['dataset']}-{meta['scope']}-{stamp}.zip"


def check_batch(row, dataset, bounds, previous, complete):
    block = row.get("block_number")
    events = row.get("events")
    require(positive_integer(block) and bounds["firstBlock"] <= block <= bounds["lastBlock"],
            "block_number 超出 blockRange")
    require(block > previous and (not complete or block == previous + 1), "區塊高度倒序、重複或缺塊")
    require(isinstance(events, list), "每個區塊須保留 events 陣列")
    if dataset == "node-fills-by-block":
        require(nonempty(row.get("block_time")) and nonempty(row.get("local_time")), "須保留 block_time 和 local_time")
        for event in events:
            require(isinstance(event, list) and len(event) == 2 and nonempty(event[0])
                    and isinstance(event[1], dict), "每筆成交回報須為 [user, fill]")
            require({"coin", "px", "sz", "side", "time", "oid", "tid"} <= event[1].keys(), "缺少 fill 欄位")
        return block
    for event in events:
        require(isinstance(event, dict), "事件須為物件")
        if dataset == "raw-book-diffs":
            require({"coin", "oid", "user", "side", "px", "raw_book_diff"} <= event.keys(), "缺少逐筆變動欄位")
            diff = event["raw_book_diff"]
            if diff == "remove":
                continue
            require(isinstance(diff, dict) and len(diff) == 1, "無效的 raw_book_diff")
            new, update = diff.get("new"), diff.get("update")
            require((isinstance(new, dict) and "sz" in new) or
                    (isinstance(update, dict) and {"origSz", "newSz"} <= update.keys()), "無效的掛單變動數量")
        elif dataset == "order-statuses":
            order = event.get("order")
            require(isinstance(order, dict) and {"coin", "oid", "side", "limitPx"} <= order.keys()
                    and {"user", "status", "time"} <= event.keys(), "缺少訂單狀態欄位")
        else:
            require({"coin", "time", "px", "sz", "side_info"} <= event.keys(), "缺少成交欄位")
    return block


def check_partition(row, meta, index):
    """Check source times and heights where the native record carries them."""
    chain = meta.get("chain")
    if chain:
        field = "number" if meta["dataset"] == "blocks" else "blockNumber"
        value = row.get(field)
        if isinstance(value, str):
            value = int(value, 16 if value.startswith("0x") else 10)
        require(positive_integer(value) and chain["firstBlock"] <= value <= chain["lastBlock"],
                "Ethereum 高度超出分區")
        if field == "number":
            if meta["coverage"] == "complete":
                require(value == chain["firstBlock"] + index - 1, "完整區塊檔案須按高度連續排列")
            require(isinstance(row.get("transactions"), list)
                    and all(isinstance(tx, str) for tx in row["transactions"]),
                    "區塊的 transactions 須為有序交易雜湊陣列")
            stamp = row.get("timestamp")
            if isinstance(stamp, str):
                stamp = int(stamp, 16 if stamp.startswith("0x") else 10)
            require(positive_integer(stamp) and stamp < 253402300800, "無效的區塊時間")
            instant = datetime.fromtimestamp(stamp, timezone.utc)
            require(instant.strftime("%Y-%m-%dT%H") == meta["startUtc"][:13], "區塊時間超出 UTC 小時")
        elif meta["dataset"] == "transactions":
            require(nonempty(row.get("hash")) and "logs" not in row, "交易須有 hash，且不可混入收據")
        elif meta["dataset"] == "receipts":
            require(nonempty(row.get("transactionHash")) and isinstance(row.get("logs"), list),
                    "收據須有 transactionHash 和 logs 陣列")
    elif meta["dataset"] in BLOCK_STREAMS:
        stamp = row.get("block_time")
        require(nonempty(stamp) and len(stamp) >= 19, "缺少完整的 block_time")
        # Older Python versions only parse 3 or 6 fractional digits. Use whole
        # seconds for hour selection and write the original timestamp unchanged.
        whole = re.sub(r"(?<=:\d\d)\.\d+", "", stamp)
        instant = datetime.fromisoformat(whole.replace("Z", "+00:00"))
        if instant.tzinfo is not None:
            instant = instant.astimezone(timezone.utc)
        require(instant.strftime("%Y-%m-%dT%H") == meta["startUtc"][:13], "block_time 超出 UTC 小時")


def checked_lines(stream, meta, checks=None):
    bounds = meta.get("blockRange")
    previous = bounds["firstBlock"] - 1 if bounds else None
    complete = meta["coverage"] == "complete"
    for index, line in enumerate(stream, 1):
        try:
            row = json.loads(line.decode("utf-8"), parse_constant=reject_constant)
        except (UnicodeError, ValueError) as exc:
            raise ValueError(f"第 {index} 行的 UTF-8 或 JSON 格式有誤") from exc
        pair = meta["dataset"] == "fills" and isinstance(row, list) and len(row) == 2 and isinstance(row[0], str) and isinstance(row[1], dict)
        require(isinstance(row, dict) or pair, f"第 {index} 行須為紀錄物件或帳戶成交回報配對")
        check_partition(row, meta, index)
        if checks:
            checks.add(row)
        if bounds:
            previous = check_batch(row, meta["dataset"], bounds, previous, complete)
            if meta["dataset"] in BLOCK_STREAMS:
                check_market(row, meta)
        yield line
    if bounds and complete:
        require(previous == bounds["lastBlock"], "完整事件檔案未涵蓋最後區塊")


def sha256(stream):
    digest = hashlib.sha256()
    for chunk in iter(lambda: stream.read(1024 * 1024), b""):
        digest.update(chunk)
    return digest.hexdigest()


def zip_member(name):
    # Fixed timestamps make retries byte-identical.
    member = zipfile.ZipInfo(name)
    member.compress_type = zipfile.ZIP_DEFLATED
    return member


def make_zip(path, meta, target):
    validate(meta)
    snapshot = meta["dataset"] == "abci-state"
    name = data_filename(meta)
    member = name[:-4] + (".rmp" if snapshot else ".jsonl")
    payload_hash = hashlib.sha256()
    count = 0
    checks = EthereumChecks(meta) if meta.get("chain") else None
    public = {k: v for k, v in meta.items() if k not in ("expectedRecords", "expectedSha256")}
    with path.open("rb") as raw, zipfile.ZipFile(target, "w", allowZip64=True) as output:
        header = raw.read(2)
        raw.seek(0)
        compressed = header == b"\x1f\x8b"
        if snapshot:
            require(path.suffix == ".rmp" and header and not compressed, "請提供原始 .rmp 快照")
        elif not compressed:
            require(path.suffix == ".jsonl", "請提供 UTF-8 .jsonl 或舊版 gzip 資料")
        if compressed and "expectedSha256" in meta:
            require(sha256(raw) == meta["expectedSha256"], "來源 gzip 的 SHA-256 與預期值不符")
            raw.seek(0)
        source = gzip.GzipFile(fileobj=raw, mode="rb") if compressed else raw
        with source, output.open(zip_member(member), "w", force_zip64=True) as dest:
            chunks = iter(lambda: source.read(1024 * 1024), b"") if snapshot else checked_lines(source, meta, checks)
            for chunk in chunks:
                payload_hash.update(chunk)
                dest.write(chunk)
                if not snapshot:
                    count += 1
        records = 1 if snapshot else count
        require(records == meta["expectedRecords"], f"實際 {records} 筆，來源核對值為 {meta['expectedRecords']} 筆")
        if not compressed and "expectedSha256" in meta:
            require(payload_hash.hexdigest() == meta["expectedSha256"], "來源 SHA-256 與預期值不符")
        # Report only checks performed on this file. A sibling dataset or a
        # verified source checkpoint may not yet exist when the ZIP is written.
        public["quality"] = checks.finish() if checks else {"checks": (
            ["source-sha256"] if snapshot else ["block-time", "height-order"] +
            (["market"] if meta["dataset"] in BLOCK_STREAMS and meta["scope"] != "mainnet" else []))}
        public.update(records=records, memberName=member, memberSha256=payload_hash.hexdigest(),
                      memberBytes=output.getinfo(member).file_size, compression="DEFLATE")
        # The inner manifest covers the member. The external one also covers the final ZIP.
        output.writestr(zip_member("manifest.json"), json.dumps(public, ensure_ascii=False, sort_keys=True, indent=2))
    size = target.tell()
    target.seek(0)
    window = (str(meta["snapshotHeight"]) if snapshot else
              meta["startUtc"].replace(":", "") + "_" + meta["endUtc"].replace(":", ""))
    relative = "/".join((meta["network"], meta["dataset"], meta["scope"], window))
    return dict(public, bytes=size, sha256=sha256(target), path=relative, fileName=name, format="zip")


def inspect_file(path, meta):
    with tempfile.TemporaryFile() as target:
        return make_zip(path, meta, target)


def write_json(path, data):
    with path.open("w", encoding="utf-8") as stream:
        json.dump(data, stream, ensure_ascii=False, indent=2, allow_nan=False)
        stream.write("\n")
        stream.flush()
        os.fsync(stream.fileno())


@contextmanager
def store_lock(store):
    store.mkdir(parents=True, exist_ok=True)
    with (store / ".publish.lock").open("a") as lock:
        fcntl.flock(lock, fcntl.LOCK_EX)
        published = store / "published"
        published.mkdir(exist_ok=True)
        yield published


def read_catalog(published):
    path = published / "catalog.json"
    if not path.exists():
        return {"formatVersion": 1, "releases": []}
    data = read_json(path)
    require(isinstance(data, dict) and data.get("formatVersion") == 1 and isinstance(data.get("releases"), list), "既有目錄格式有誤")
    return data


def replace_catalog(store, published, catalog):
    with tempfile.TemporaryDirectory(dir=store) as work:
        temp = Path(work) / "catalog.json"
        write_json(temp, catalog)
        install(Path(work), published, catalog, SERIES)


def initialize(store):
    with store_lock(store) as published:
        catalog = read_catalog(published)
        if not (published / "catalog.json").exists():
            replace_catalog(store, published, catalog)
    return published


def publish(store, path, meta):
    validate(meta)
    require((meta["network"], meta["dataset"]) in SERIES, "此舊版資料集已停止發佈")
    store.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(prefix=".incoming-", dir=store) as tmp:
        package = Path(tmp) / "package"
        package.mkdir()
        data = package / data_filename(meta)
        with data.open("w+b") as target:
            info = make_zip(path, meta, target)
        with store_lock(store) as published:
            catalog = read_catalog(published)
            others = []
            current = None
            for entry in catalog["releases"]:
                same_series = all(entry[k] == info[k] for k in ("network", "dataset", "scope"))
                if not same_series:
                    others.append(entry)
                    continue
                if info["dataset"] == "abci-state":
                    # Retire the old catalog row for this height without deleting its historical URL.
                    if entry.get("snapshotHeight") == info["snapshotHeight"]:
                        current = entry
                    else:
                        others.append(entry)
                elif entry["startUtc"] == info["startUtc"] and entry["endUtc"] == info["endUtc"]:
                    current = entry
                else:
                    # Replacing a legacy daily ZIP with a single hourly ZIP would drop the
                    # other 23 hours. Rebuild those partitions separately before switching catalogs.
                    if (info["network"] == "ethereum" and entry["startUtc"] < info["endUtc"]
                            and info["startUtc"] < entry["endUtc"]
                            and utc(entry["endUtc"]) - utc(entry["startUtc"]) == timedelta(days=1)):
                        raise ValueError("舊版 Ethereum 日檔與此小時重疊，請在獨立儲存目錄重建小時檔並核對清單。")
                    require(not (entry["startUtc"] < info["endUtc"] and info["startUtc"] < entry["endUtc"]), "同一資料集與市場已有重疊時段")
                    others.append(entry)

            compare_release(info, others)
            destination = published / info["path"]
            manifest = destination / "manifest.json"
            archive = destination / info["fileName"]
            if (current and current.get("sha256") == info["sha256"] and current.get("path") == info["path"]
                    and manifest.is_file() and read_json(manifest) == current
                    and archive.is_file() and archive.stat().st_size == info["bytes"]):
                with archive.open("rb") as existing:
                    if sha256(existing) == info["sha256"]:
                        return current

            info["publishedAt"] = datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
            write_json(package / "manifest.json", info)
            others.append(info)
            others.sort(key=lambda item: (item.get("snapshotHeight", -1), item.get("startUtc", ""),
                                          item["network"], item["dataset"], item["scope"]), reverse=True)
            catalog["releases"] = others
            destination.mkdir(parents=True, exist_ok=True)
            # Keep temporary hard links only while publishing. Each replacement
            # is atomic for readers, and a failed catalog update can roll back.
            changed = []
            try:
                for target in (archive, manifest):
                    backup = Path(tmp) / target.name
                    if target.exists():
                        os.link(target, backup)
                    os.replace(package / target.name, target)
                    changed.append((target, backup))
                replace_catalog(store, published, catalog)
            except BaseException:
                for target, backup in reversed(changed):
                    if backup.exists():
                        os.replace(backup, target)
                    else:
                        target.unlink()
                raise
            return info


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    actions = parser.add_subparsers(dest="action", required=True)
    init = actions.add_parser("init", help="建立可掛載到 /archive/ 的空目錄")
    init.add_argument("--store", type=Path, required=True)
    indexes = actions.add_parser("reindex", help="為既有清單重建公開摘要及月份索引")
    indexes.add_argument("--store", type=Path, required=True)
    for name in ("check", "publish"):
        command = actions.add_parser(name)
        command.add_argument("descriptor", type=Path)
        command.add_argument("file", type=Path)
        if name == "publish":
            command.add_argument("--store", type=Path, required=True)
    args = parser.parse_args()
    if args.action == "reindex":
        with store_lock(args.store) as published:
            replace_catalog(args.store, published, read_catalog(published))
        print(published / "summary.json")
        return
    if args.action == "init":
        print(initialize(args.store))
        return
    meta = read_json(args.descriptor)
    info = inspect_file(args.file, meta) if args.action == "check" else publish(args.store, args.file, meta)
    print(json.dumps(info, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    try:
        main()
    except (OSError, EOFError, ValueError, KeyError, TypeError, zlib.error) as error:
        sys.exit("archive: " + str(error))
