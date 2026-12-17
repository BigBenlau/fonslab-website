"""Stream validation and ordered join fingerprints for independent hourly archives."""

import hashlib
import json
import re


def check(value, reason):
    if not value:
        raise ValueError(reason)


def number(value):
    if isinstance(value, str) and re.fullmatch(r"(?:0x[\da-fA-F]+|\d+)", value):
        value = int(value, 16 if value.startswith("0x") else 10)
    check(type(value) is int and value >= 0, "缺少或無效的索引或高度")
    return value


def hex_bytes(value, size=32):
    check(isinstance(value, str) and re.fullmatch(r"0x(?:[a-fA-F0-9]{2})*", value)
          and (size is None or len(value) == 2 + 2*size), "無效的 Ethereum 雜湊或位元組欄位")
    return value.lower()


def record(digest, *items):
    # Frame each normalized tuple separately so hex and integer quantities match
    # without modifying a byte of the source delivered to the researcher.
    digest.update(json.dumps(items, separators=(",", ":")).encode() + b"\n")


class EthereumChecks:
    def __init__(self, meta):
        self.meta = meta
        self.kind = meta["dataset"]
        self.last = (-1, -1)
        self.last_log = (-1, -1)
        self.seen = set()
        self.txs = hashlib.sha256()
        self.logs = hashlib.sha256()
        self.result = {"checks": ["ethereum-fields", "ordered-positions"]}

    def transaction(self, height, block, position, tx):
        check(tx not in self.seen, "重複的交易雜湊或收據")
        self.seen.add(tx)
        record(self.txs, height, block, position, tx)

    def log(self, item, parent=None):
        check(isinstance(item, dict) and isinstance(item.get("topics"), list), "缺少事件欄位")
        height = number(item.get("blockNumber"))
        block = hex_bytes(item.get("blockHash"))
        tx = hex_bytes(item.get("transactionHash"))
        position = number(item.get("transactionIndex"))
        index = number(item.get("logIndex"))
        check(not parent or parent == (height, block, position, tx), "事件和收據不匹配")
        check((height, index) > self.last_log, "重複或倒序的 logIndex")
        if self.meta["coverage"] == "complete":
            check(index == (self.last_log[1]+1 if height == self.last_log[0] else 0), "事件索引不連續")
        self.last_log = (height, index)
        record(self.logs, height, block, position, tx, index, hex_bytes(item.get("address"), 20),
               [hex_bytes(topic) for topic in item["topics"]], hex_bytes(item.get("data"), None))

    def add(self, row):
        if self.kind == "logs":
            self.log(row)
            return
        if self.kind == "blocks":
            height = number(row.get("number"))
            block = hex_bytes(row.get("hash"))
            parent = hex_bytes(row.get("parentHash"))
            check(height > self.last[0], "區塊高度重複或倒序")
            if self.last[0] >= 0 and height == self.last[0]+1:
                check(parent == self.result["lastHash"], "相鄰區塊 parentHash 不符")
            if height == self.meta["chain"]["finalizedHeight"]:
                check(block == self.meta["chain"]["finalizedHash"].lower(), "finalizedHash 不符")
            self.result.setdefault("firstParent", parent)
            self.result["lastHash"] = block
            self.last = (height, 0)
            for pos, value in enumerate(row["transactions"]):
                self.transaction(height, block, pos, hex_bytes(value))
            return
        height = number(row["blockNumber"])
        position = number(row.get("transactionIndex"))
        block = hex_bytes(row.get("blockHash"))
        tx = hex_bytes(row.get("hash" if self.kind == "transactions" else "transactionHash"))
        check((height, position) > self.last, "重複或倒序的交易位置")
        if self.meta["coverage"] == "complete":
            check(position == (self.last[1]+1 if height == self.last[0] else 0), "交易位置不連續")
        self.last = (height, position)
        self.transaction(height, block, position, tx)
        if self.kind == "receipts":
            for item in row["logs"]:
                self.log(item, (height, block, position, tx))

    def finish(self):
        if self.kind != "logs":
            self.result["transactionsDigest"] = self.txs.hexdigest()
        if self.kind in ("receipts", "logs"):
            self.result["logsDigest"] = self.logs.hexdigest()
        return self.result


def check_market(row, meta):
    scope = meta["scope"]
    if scope == "mainnet":  # The unfiltered feed may contain multiple coins.
        return
    prefix, _, asset = scope.partition("-")
    # Numeric spot market IDs are emitted by the node as @<index>. A publisher
    # can supply the node symbol for a named spot market or a custom partition.
    expected = meta.get("market")
    if prefix == "perp" and asset:
        expected = asset
    elif prefix == "spot" and asset.isdecimal():
        expected = "@" + asset
    check(isinstance(expected, str) and expected.strip(), "自訂分區須提供原始 market 代碼")
    for event in row["events"]:
        if meta["dataset"] == "node-fills-by-block":
            event = event[1]
        elif meta["dataset"] == "order-statuses":
            event = event["order"]
        coin = event.get("coin")
        check(isinstance(coin, str) and coin.lower() == expected.lower(), "事件市場與 scope 不符")


def compare_release(new, existing):
    """Check newly available joins in either arrival order without rereading large ZIPs."""
    if new.get("snapshotHeight") is not None or new["coverage"] != "complete":
        return
    bounds = "chain" if new["network"] == "ethereum" else "blockRange"
    for old in existing:
        if (old.get("network") != new["network"] or old.get("scope") != new["scope"]
                or old.get("coverage") != "complete" or old.get("snapshotHeight") is not None
                or bounds not in old or "startUtc" not in old):
            continue
        if old["startUtc"] == new["startUtc"] and old["endUtc"] == new["endUtc"]:
            check(all(old[bounds][key] == new[bounds][key] for key in ("firstBlock", "lastBlock")),
                  "同小時資料集的區塊範圍不符")
            for key in ("transactionsDigest", "logsDigest"):
                digest = new["quality"].get(key)
                previous = old.get("quality", {}).get(key)
                if digest and previous:
                    check(digest == previous, "資料集關聯不符 " + key)
        elif old["dataset"] == new["dataset"]:
            a, b = (old, new) if old["startUtc"] < new["startUtc"] else (new, old)
            if a["endUtc"] != b["startUtc"]:
                continue
            check(a[bounds]["lastBlock"] + 1 == b[bounds]["firstBlock"], "跨小時區塊高度不連續")
            end_hash = a.get("quality", {}).get("lastHash")
            parent = b.get("quality", {}).get("firstParent")
            if end_hash and parent:
                check(end_hash == parent, "跨小時 parentHash 不符")
