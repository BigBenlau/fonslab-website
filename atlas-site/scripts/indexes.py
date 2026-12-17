"""Build public inventory summaries and replace only changed monthly JSON shards."""

from collections import defaultdict
from datetime import datetime, timezone
import hashlib
import json
import os
import re
from pathlib import Path


def stamp(row):
    # Legacy snapshots without an observed timestamp must stay searchable by height.
    return (row.get("snapshotTimeUtc") or "") if row.get("snapshotHeight") is not None else row["startUtc"]


def ordered(row):
    instant = stamp(row)
    return instant[:19], instant[20:-1].ljust(9, "0"), row.get("snapshotHeight", -1)


def encode(value):
    return json.dumps(value, ensure_ascii=False, separators=(",", ":"), allow_nan=False).encode()


def stage(work, published, catalog, series):
    groups = defaultdict(list)
    invalid = 0
    for row in catalog["releases"]:
        if not isinstance(row, dict) or (row.get("network"), row.get("dataset")) not in series:
            invalid += 1
            continue
        scope = row.get("scope")
        # Only trusted components may become directories. Keep malformed legacy
        # records out of the index without attempting to rewrite their original URLs.
        if (not isinstance(scope, str) or not re.fullmatch("[a-z0-9][a-z0-9-]{0,79}", scope)
                or not row.get("path") or (row.get("snapshotHeight") is None and
                (not row.get("startUtc") or not row.get("endUtc")))):
            invalid += 1
            continue
        groups[(row["network"], row["dataset"], scope)].append(row)

    summary = {"formatVersion": 1, "series": [], "invalid": invalid,
               "updatedAt": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")}
    for (network, dataset, scope), rows in sorted(groups.items()):
        rows.sort(key=ordered, reverse=True)
        months = defaultdict(list)
        for row in rows:
            month = stamp(row)[:7] or "legacy"
            if not re.fullmatch(r"(?:[0-9]{4}-[0-9]{2}|legacy)", month):
                raise ValueError("Invalid archive month")
            months[month].append(row)
        latest = rows[0]
        complete = next((r for r in rows if r.get("coverage") == "complete" and not r.get("gaps")), None)
        snapshot = dataset == "abci-state"
        first = next((stamp(r) for r in reversed(rows) if stamp(r)), "")
        end = stamp(latest) if snapshot else latest["endUtc"]
        expected = len(rows) if snapshot else int((datetime.fromisoformat(end[:-1]) -
                                                    datetime.fromisoformat(first[:-1])).total_seconds() // 3600)
        item = dict(network=network, dataset=dataset, scope=scope, first=first, end=end, count=len(rows),
                    missing=max(0, expected-len(rows)), partial=sum(bool(r.get("gaps")) for r in rows),
                    publishedAt=max(r.get("publishedAt","") for r in rows), months=[],
                    latest=latest, complete=complete if complete != latest else None)
        for month, entries in months.items():
            payload = encode({"formatVersion": 1, "releases": entries})
            checksum = hashlib.sha256(payload).hexdigest()
            relative = Path("indexes", network, dataset, scope, month + ".json")
            destination = published / relative
            if destination.resolve() != published.resolve() / relative:
                raise ValueError("Invalid index destination")
            shard = dict(month=month, sha256=checksum, count=len(entries), first=stamp(entries[-1]))
            if snapshot:
                heights = [r["snapshotHeight"] for r in entries]
                shard.update(low=min(heights), high=max(heights))
            item["months"].append(shard)
            if destination.exists() and hashlib.sha256(destination.read_bytes()).hexdigest() == checksum:
                continue
            temp = work / relative
            temp.parent.mkdir(parents=True, exist_ok=True)
            temp.write_bytes(payload)
            yield relative
        summary["series"].append(item)
    (work / "summary.json").write_bytes(encode(summary))
    yield Path("summary.json")


def install(work, published, catalog, series):
    # The summary is the commit point for browser readers. Its SHA-256 entries
    # reject any old/new mix during replacement. Keep rollback links until then.
    paths = list(stage(work, published, catalog, series))
    changed = []
    try:
        for relative in [*paths[:-1], Path("catalog.json"), paths[-1]]:
            target = published / relative
            target.parent.mkdir(parents=True, exist_ok=True)
            backup = work / ("previous-" + str(len(changed)))
            if target.is_symlink():
                raise ValueError("Symlinked archive metadata")
            if target.exists():
                os.link(target, backup)
            os.replace(work / relative, target)
            changed.append((target, backup))
    except BaseException:
        for target, backup in reversed(changed):
            if backup.exists():
                os.replace(backup, target)
            else:
                target.unlink()
        raise
