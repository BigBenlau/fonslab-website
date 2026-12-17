import { parseCatalog, timeKey, utc, type Release } from "./catalog.ts";
import type { Span } from "./coverage";

type Part = { month: string; sha256: string; count: number; first: string; low?: number; high?: number };
export type Inventory = Span & {
  count: number; partial: number; missing: number; publishedAt: string;
  latest: Release; complete: Release | null; months: Part[];
};

const count = (n: number) => Number.isSafeInteger(n) && n >= 0;
type Series = {network: string; id: string}[];

export function parseSummary(data: unknown, series: Series) {
  const s = data as {formatVersion: number; series: Inventory[]; invalid: number; updatedAt: string};
  if (s?.formatVersion !== 1 || !Array.isArray(s.series) || !count(s.invalid)
    || (s.invalid > 0 && !s.series.length) || ((s.series.length || s.updatedAt != null) && !utc(s.updatedAt))) throw Error("Invalid summary");
  const ids = new Set<string>();
  for (const group of s.series) {
    const id = [group.network, group.dataset, group.scope].join("/");
    if (ids.has(id) || !count(group.count) || !count(group.partial) || !count(group.missing)
      || !Array.isArray(group.months) || !group.months.length || group.partial > group.count
      || (group.dataset !== "abci-state" && (!utc(group.first) || !utc(group.end) || group.first >= group.end))
      || (group.publishedAt && !utc(group.publishedAt))) throw Error("Invalid series");
    ids.add(id);
    let total = 0;
    const months = new Set();
    for (const part of group.months) {
      if (!/^(?:[0-9]{4}-(0[1-9]|1[0-2])|legacy)$/.test(part.month) || months.has(part.month)
        || !/^[a-f0-9]{64}$/.test(part.sha256) || !count(part.count)
        || (part.month !== "legacy" && (!utc(part.first) || !part.first.startsWith(part.month)))) throw Error("Invalid month");
      months.add(part.month);
      total += part.count;
    }
    if (total !== group.count) throw Error("Inconsistent count");
    // Validate the representative records exactly like a full release before
    // exposing even a single download command on the public guide.
    const rows = [group.latest, ...(group.complete ? [group.complete] : [])];
    const result = parseCatalog({formatVersion:1, releases:rows},series);
    if (result.invalid || rows.some(r => [r.network,r.dataset,r.scope].join("/") !== id)) throw Error("Invalid sample");
  }
  return s;
}

export function chooseMonths(group: Inventory, query: URLSearchParams) {
  const height = query.get("height"), at = query.get("at");
  const from = query.get("since") || query.get("day");
  const until = query.get("until"), through = query.get("through") || query.get("day");
  const parts = group.months;
  if (group.dataset === "abci-state") {
    if (height) return parts.filter(p => Number(height) >= p.low! && Number(height) <= p.high!);
    if (at) {
      const target = at + (at.length === 16 ? ":00Z" : "Z");
      // Includes the previous calendar month when the requested month has
      // no checkpoint at or before the supplied instant.
      return parts.filter(p => p.first && timeKey(p.first) <= timeKey(target)).slice(0,1);
    }
  }
  if (!from && !until && !through && !query.get("hour")) {
    // A height-only legacy record cannot be assigned to a UTC month.
    return parts.filter((p,i) => i === 0 || p.month === "legacy");
  }
  const last = until ? until.slice(0,7) : through?.slice(0,7);
  return parts.filter(p => p.month !== "legacy" && (!from || p.month >= from.slice(0,7))
    && (!last || p.month <= last) && (!until || !/^-01T00:00(?::00)?$/.test(until.slice(7)) || p.month !== last));
}

export function selectedParts(groups: Inventory[], query: URLSearchParams, fixed?: Series[number]) {
  const network = fixed?.network || query.get("network"), dataset = fixed?.id || query.get("dataset");
  const subset = groups.filter(g => (!network || network === g.network) && (!dataset || dataset === g.dataset)
    && (!query.get("scope") || query.get("scope") === g.scope));
  return subset.flatMap(g => chooseMonths(g,query).map(part => ({
    path:["indexes",g.network,g.dataset,g.scope,part.month+".json"].join("/"), ...part,
  })));
}

// A saved selection contains only public paths and hashes. Map it back to
// validated monthly parts, never to URLs supplied by session storage.
export function retainedParts(groups: Inventory[], paths: string[]) {
  const wanted = new Set<string>();
  const bySeries = new Map(groups.map(g => [[g.network,g.dataset,g.scope].join("/"),g]));
  for (const path of paths) {
    if (typeof path !== "string") continue;
    const [network,dataset,scope,partition] = path.split("/");
    const id = [network,dataset,scope].join("/");
    const g = bySeries.get(id);
    if (!g || !partition) continue;
    if (dataset === "abci-state") {
      for (const m of g.months) {
        if (m.month === "legacy" || (+partition >= m.low! && +partition <= m.high!)) wanted.add(m.sha256);
      }
    } else {
      const month = g.months.find(p => p.month === partition.slice(0,7));
      if (month) wanted.add(month.sha256);
    }
  }
  return groups.flatMap(g => g.months.filter(p => wanted.has(p.sha256)).map(part => ({
    path:["indexes",g.network,g.dataset,g.scope,part.month+".json"].join("/"), ...part,
  })));
}
