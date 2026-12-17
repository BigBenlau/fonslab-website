// Return every intersecting hour, including the partial hour after the checkpoint.
export function replayHours(checkpoint: string, endExclusive: string) {
  const start = Date.parse(checkpoint);
  const end = Date.parse(endExclusive);
  if (!Number.isFinite(start) || !Number.isFinite(end) || start >= end) return [];
  const hours: string[] = [];
  for (let time = Math.floor(start / 3600000) * 3600000; time < end; time += 3600000) {
    hours.push(new Date(time).toISOString().slice(0, 13) + ":00");
  }
  return hours;
}

import type { Release } from "./catalog";

// Only compare explicitly selected snapshots with event streams. An event-only
// download may be intentional and does not imply an order-book replay.
export function missingBridges(files: Release[]) {
  const checkpoints = files.filter(r => r.snapshotTimeUtc && r.coverage === "complete" && !r.gaps.length)
    .sort((a,b) => b.snapshotTimeUtc!.localeCompare(a.snapshotTimeUtc!));
  if (!checkpoints.length) return [];
  const events = files.filter(r => r.network === "hypercore" && r.snapshotHeight === undefined);
  return [...new Set(events.map(r => r.scope))].flatMap(scope => {
    const rows = events.filter(r => r.scope === scope);
    const end = Math.max(...rows.map(r => Date.parse(r.endUtc!)));
    const point = checkpoints.find(r => Date.parse(r.snapshotTimeUtc!) < end);
    if (!point) return [{scope, dataset:"ABCI State", missing:"", count:1}];
    const start = Math.floor(Date.parse(point.snapshotTimeUtc!)/3600000)*3600000;
    return ["raw-book-diffs","order-statuses"].flatMap(dataset => {
      const present = new Set(rows.filter(r => r.dataset === dataset && r.coverage === "complete").map(r => Date.parse(r.startUtc!)));
      let first = start;
      while (first < end && present.has(first)) first += 3600000;
      if (first === end) return [];
      return [{scope, dataset, missing:new Date(first).toISOString().slice(0,16).replace("T"," ")+" UTC",
        count:(end-start)/3600000 - [...present].filter(ms => ms >= start && ms < end).length}];
    });
  });
}
