import type { Release } from "./catalog";

const hour = 3_600_000;
type Query = Pick<URLSearchParams,"get">;
export type Span = { network: string; dataset: string; scope: string; first: string; end: string };
const key = (r: Pick<Span, "network" | "dataset" | "scope">) => [r.network,r.dataset,r.scope].join("/");
const label = (ms: number) => new Date(ms).toISOString().slice(0,16).replace("T"," ");

// Only compare contracted/observed inventory, never an unfinished future hour.
// Partial and zero-row ZIPs occupy a slot. Irregular ABCI checkpoints occupy none.
export function continuity(rows: Release[], query?: Query, windows: Span[] = []) {
  const groups = new Map<string, { span: Span; files: Release[] }>();
  for (const span of windows) if (span.dataset !== "abci-state") groups.set(key(span), {span: {...span}, files: []});
  for (const r of rows) {
    if (r.snapshotHeight !== undefined) continue;
    const id = key(r);
    const group = groups.get(id) ?? {span: {network:r.network, dataset:r.dataset, scope:r.scope, first:r.startUtc, end:r.endUtc}, files: [] as Release[]};
    if (r.startUtc < group.span.first) group.span.first = r.startUtc;
    if (r.endUtc > group.span.end) group.span.end = r.endUtc;
    group.files.push(r);
    groups.set(id, group);
  }
  const day = query?.get("day"), through = query?.get("through") || day;
  const since = query?.get("since"), until = query?.get("until"), repeat = query?.get("hour");
  const from = since ? Math.floor(Date.parse(since+"Z")/hour)*hour : day ? Date.parse(day) : -Infinity;
  const stop = until ? Math.ceil(Date.parse(until+"Z")/hour)*hour : through ? Date.parse(through)+24*hour : Infinity;
  const step = repeat ? 24*hour : hour;
  return [...groups.values()].flatMap(({span, files}) => {
    if (query?.get("scope") && query.get("scope") !== span.scope) return [];
    let start = Math.max(from,Date.parse(span.first));
    const end = Math.min(stop,Date.parse(span.end));
    if (repeat) start += ((Number(repeat)-new Date(start).getUTCHours()+24)%24)*hour;
    if (!(start < end)) return [];
    const expected = Math.ceil((end-start)/step);
    const slots = files.filter(r => {
      const offset = Date.parse(r.startUtc!)-start;
      return offset >= 0 && offset < end-start && offset % step === 0;
    }).sort((a,b) => a.startUtc!.localeCompare(b.startUtc!));
    const missing: string[] = [];
    let cursor = start;
    // Report runs of missing files in O(published hours), even for sparse multi-year spans.
    function gap(next: number) {
      if (next > cursor) missing.push(label(cursor)+" – "+label(next-step+hour)+" UTC");
    }
    for (const file of slots) {
      const at = Date.parse(file.startUtc!);
      gap(at);
      cursor = at + step;
    }
    gap(start + expected*step);
    return [{...span, expected, count:slots.length, missing,
      partial:slots.filter(f => f.coverage === "partial").length,
      empty:slots.filter(f => !f.records && f.coverage === "complete").length}];
  });
}
