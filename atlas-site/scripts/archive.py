"""Check and publish NDJSON.gz partitions and native HyperCore state snapshots."""

import argparse
import fcntl
import gzip
import hashlib
import json
import os
import re
import shutil
import sys
import tempfile
import zlib
from contextlib import contextmanager
from datetime import datetime, timezone
from pathlib import Path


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
BASE_FIELDS = {"network", "dataset", "scope", "startUtc", "endUtc", "revision", "schemaVersion",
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
    require(BASE_FIELDS <= meta.keys(), "缺少分區欄位 " + ", ".join(sorted(BASE_FIELDS - meta.keys())))
    optional = {"chain", "sampling", "expectedSha256", "snapshotHeight", "blockRange"}
    require(not (meta.keys() - BASE_FIELDS - optional), "分區描述包含未定義欄位")
    require((meta["network"], meta["dataset"]) in SERIES | RETIRED, "資料集未收錄於字典")
    require(meta["kind"] in KINDS[meta["dataset"]], "來源類型與資料集不符")
    require(isinstance(meta["scope"], str) and re.fullmatch(r"[a-z0-9][a-z0-9-]{0,79}", meta["scope"]), "scope 須使用小寫英文、數字或連字號")
    require(utc(meta["startUtc"]) < utc(meta["endUtc"]), "分區的結束時間必須晚於起點")
    require(positive_integer(meta["revision"], 1) and positive_integer(meta["expectedRecords"]), "修訂號或預期筆數無效")
    require(all(nonempty(meta[k]) for k in ("source", "schemaVersion", "timeConvention")), "來源、格式版本與時間約定必須填寫")
    if "expectedSha256" in meta:
        require(isinstance(meta["expectedSha256"], str) and HASH.fullmatch(meta["expectedSha256"]), "預期 SHA-256 須為 64 位小寫十六進位")
    gaps = meta["gaps"]
    require(isinstance(gaps, list) and meta["coverage"] in ("complete", "partial"), "時段完整性或缺口格式無效")
    require((meta["coverage"] == "partial") == bool(gaps), "部分涵蓋的檔案須列出缺口，完整檔案的 gaps 須為空陣列")
    last = meta["startUtc"]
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
    else:
        require("snapshotHeight" not in meta, "snapshotHeight 僅用於 ABCI State")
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
    dataset, revision = meta["dataset"], meta["revision"]
    if dataset == "abci-state":
        return f"hypercore-abci-state-{meta['scope']}-{meta['snapshotHeight']}-r{revision}.rmp"
    if meta["network"] == "ethereum":
        chain = meta["chain"]
        return f"ethereum-mainnet-{dataset}-{chain['firstBlock']}-{chain['lastBlock']}-r{revision}.ndjson.gz"
    start, end = (meta[key].replace("-", "").replace(":", "") for key in ("startUtc", "endUtc"))
    return f"hypercore-{dataset}-{meta['scope']}-{start}-{end}-r{revision}.ndjson.gz"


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


def inspect_rows(raw, meta):
    bounds = meta.get("blockRange")
    complete = meta["coverage"] == "complete"
    previous = bounds["firstBlock"] - 1 if bounds else None
    records = 0
    with gzip.GzipFile(fileobj=raw) as stream:
        for records, line in enumerate(stream, 1):
            try:
                row = json.loads(line.decode("utf-8"), parse_constant=reject_constant)
            except (UnicodeError, ValueError) as exc:
                raise ValueError(f"第 {records} 行的 UTF-8 或 JSON 格式有誤") from exc
            pair = meta["dataset"] == "fills" and isinstance(row, list) and len(row) == 2 and isinstance(row[0], str) and isinstance(row[1], dict)
            require(isinstance(row, dict) or pair, f"第 {records} 行須為紀錄物件或帳戶成交回報配對")
            if bounds:
                previous = check_batch(row, meta["dataset"], bounds, previous, complete)
    if bounds and complete:
        require(previous == bounds["lastBlock"], "完整事件檔案未涵蓋最後區塊")
    return records


def inspect_file(path, meta):
    validate(meta)
    digest = hashlib.sha256()
    size = 0
    snapshot = meta["dataset"] == "abci-state"
    with path.open("rb") as raw:
        header = raw.read(2)
        if snapshot:
            require(path.suffix == ".rmp" and header and header != b"\x1f\x8b", "請提供原始 .rmp 快照")
        else:
            require(header == b"\x1f\x8b", "檔案必須是 gzip 格式")
        raw.seek(0)
        for chunk in iter(lambda: raw.read(1024 * 1024), b""):
            digest.update(chunk)
            size += len(chunk)
        raw.seek(0)
        records = 1 if snapshot else inspect_rows(raw, meta)
    require(records == meta["expectedRecords"], f"實際 {records} 筆，來源核對值為 {meta['expectedRecords']} 筆")
    checksum = digest.hexdigest()
    require("expectedSha256" not in meta or checksum == meta["expectedSha256"], "SHA-256 與預期值不符")
    public = {k: v for k, v in meta.items() if k not in ("expectedRecords", "expectedSha256")}
    window = str(meta["snapshotHeight"]) if snapshot else meta["startUtc"].replace(":", "") + "_" + meta["endUtc"].replace(":", "")
    relative = "/".join((meta["network"], meta["dataset"], meta["scope"], window, "r" + str(meta["revision"])))
    return dict(public, records=records, bytes=size, sha256=checksum, path=relative,
                fileName=data_filename(meta), format="rmp" if snapshot else "ndjson.gz")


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
        os.replace(temp, published / "catalog.json")


def initialize(store):
    with store_lock(store) as published:
        catalog = read_catalog(published)
        if not (published / "catalog.json").exists():
            replace_catalog(store, published, catalog)
    return published


def publish(store, path, meta):
    validate(meta)
    require((meta["network"], meta["dataset"]) in SERIES, "此舊版資料集已停止發佈")
    if meta["dataset"] == "abci-state":
        require(path.suffix == ".rmp", "請提供原始 .rmp 快照")
    store.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(prefix=".incoming-", dir=store) as tmp:
        package = Path(tmp) / "package"
        package.mkdir()
        data = package / data_filename(meta)
        shutil.copyfile(path, data)
        info = inspect_file(data, meta)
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
                    if entry["snapshotHeight"] == info["snapshotHeight"]:
                        current = entry
                    else:
                        others.append(entry)
                elif entry["startUtc"] == info["startUtc"] and entry["endUtc"] == info["endUtc"]:
                    current = entry
                else:
                    require(not (entry["startUtc"] < info["endUtc"] and info["startUtc"] < entry["endUtc"]), "同一資料集與市場已有重疊時段")
                    others.append(entry)
            destination = published / info["path"]
            if destination.exists():
                saved = read_json(destination / "manifest.json")
                # Older immutable manifests used the fixed data.ndjson.gz path.
                comparable = dict(info)
                if "fileName" not in saved:
                    comparable.pop("fileName")
                require({k: v for k, v in saved.items() if k != "publishedAt"} == comparable, "同一修訂已存在，更新內容或描述請遞增修訂號")
                require((destination / saved.get("fileName", "data.ndjson.gz")).is_file(), "既有發佈缺少資料檔案")
                info = saved
                if current and current["revision"] >= info["revision"]:
                    return info
            else:
                require(current is None or current["revision"] < info["revision"], "修訂號必須遞增")
                info["publishedAt"] = datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
                # Existing readers of catalog format v1 append this basename.
                if info["format"] == "ndjson.gz":
                    os.link(data, package / "data.ndjson.gz")
                write_json(package / "manifest.json", info)
                destination.parent.mkdir(parents=True, exist_ok=True)
                os.rename(package, destination)
            others.append(info)
            others.sort(key=lambda item: (item["startUtc"], item["network"], item["dataset"], item["scope"]), reverse=True)
            catalog["releases"] = others
            replace_catalog(store, published, catalog)
            return info


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    actions = parser.add_subparsers(dest="action", required=True)
    init = actions.add_parser("init", help="建立可掛載到 /archive/ 的空目錄")
    init.add_argument("--store", type=Path, required=True)
    for name in ("check", "publish"):
        command = actions.add_parser(name)
        command.add_argument("descriptor", type=Path)
        command.add_argument("file", type=Path)
        if name == "publish":
            command.add_argument("--store", type=Path, required=True)
    args = parser.parse_args()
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
