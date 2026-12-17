import type { networkNames } from "./i18n";

type Gap = { startUtc: string; endUtc: string; reason: string };
type BlockRange = { firstBlock: number; lastBlock: number };
type Window = { startUtc: string; endUtc: string };
type Partition =
  | (Window & { snapshotHeight?: never; snapshotTimeUtc?: never })
  | (Window & { snapshotHeight: number; snapshotTimeUtc?: never }) // Legacy hourly snapshots
  | { snapshotHeight: number; snapshotTimeUtc: string; startUtc?: never; endUtc?: never };

export type Release = Partition & {
  network: keyof typeof networkNames;
  dataset: string;
  scope: string;
  records: number;
  bytes: number;
  sha256: string;
  source: string;
  schemaVersion: string;
  timeConvention: string;
  publishedAt?: string;
  kind: "native" | "extracted" | "snapshot";
  coverage: "complete" | "partial";
  gaps: Gap[];
  chain?: BlockRange & { chainId: number; finalizedHeight: number; finalizedHash: string };
  blockRange?: BlockRange;
  path: string;
  fileName?: string;
  format?: string;
  memberName?: string;
  memberSha256?: string;
};

const retired = new Set(["markets", "fills", "l2-snapshots", "trades"]);
const hash = (x: unknown) => typeof x === "string" && /^[a-f0-9]{64}$/.test(x);
const height = (x: unknown): x is number => typeof x === "number" && Number.isSafeInteger(x) && x >= 0;
const nonempty = (x: unknown) => typeof x === "string" && !!x.trim();

export function utc(value: unknown): value is string {
  if (typeof value !== "string" || !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{1,9})?Z$/.test(value)) return false;
  const ms = Date.parse(value.slice(0, 19) + "Z");
  return Number.isFinite(ms) && new Date(ms).toISOString().slice(0, 19) === value.slice(0, 19);
}

// Preserve sub-millisecond precision when comparing timestamps of different lengths.
export function timeKey(value?: string) {
  return value ? value.slice(0, 19) + value.slice(20, -1).padEnd(9, "0") : "";
}

export function recordTime(r: Release) {
  return r.snapshotHeight === undefined ? r.startUtc : r.snapshotTimeUtc;
}

export function newestFirst(a: Release, b: Release) {
  // Mixed catalogs have one total order. Unknown legacy times stay below dated
  // files and never substitute a publication time for the source block time.
  return timeKey(recordTime(b)).localeCompare(timeKey(recordTime(a)))
    || (b.snapshotHeight ?? -1) - (a.snapshotHeight ?? -1)
    || a.path.localeCompare(b.path);
}

export function nearestSnapshot(files: Release[], at: string) {
  if (!utc(at)) return undefined;
  return files.reduce<Release | undefined>((best, r) => {
    if (!r.snapshotTimeUtc || r.coverage !== "complete" || r.gaps.length || timeKey(r.snapshotTimeUtc) > timeKey(at)) return best;
    return !best || timeKey(r.snapshotTimeUtc) > timeKey(best.snapshotTimeUtc)
      || (timeKey(r.snapshotTimeUtc) === timeKey(best.snapshotTimeUtc) && r.snapshotHeight > (best.snapshotHeight ?? -1)) ? r : best;
  }, undefined);
}

function validRelease(r: Release, series: Set<string>) {
  if (!r || typeof r.network !== "string" || typeof r.dataset !== "string" || !series.has(r.network + "/" + r.dataset) || typeof r.scope !== "string"
    || !/^[a-z0-9][a-z0-9-]*$/.test(r.scope) || typeof r.path !== "string"
    || !height(r.records) || !height(r.bytes) || !r.bytes || !hash(r.sha256)
    || ![r.source, r.timeConvention, r.schemaVersion].every(nonempty)
    || (r.publishedAt !== undefined && !utc(r.publishedAt))
    || !["native", "extracted", "snapshot"].includes(r.kind)
    || !["complete", "partial"].includes(r.coverage) || !Array.isArray(r.gaps)
    || (r.coverage === "partial") !== (r.gaps.length > 0)) return false;

  const snapshot = r.dataset === "abci-state";
  if (snapshot) {
    if (!height(r.snapshotHeight) || r.records !== 1 || r.kind !== "snapshot" || r.gaps.length || r.blockRange) return false;
  } else if (r.snapshotHeight !== undefined || r.snapshotTimeUtc !== undefined || r.kind === "snapshot") return false;
  if (r.format !== "zip" && (r.memberName !== undefined || r.memberSha256 !== undefined)) return false;
  if (r.format === "zip") {
    if (typeof r.fileName !== "string" || !/^[a-zA-Z0-9][a-zA-Z0-9_-]*\.zip$/.test(r.fileName)
      || r.memberName !== r.fileName.slice(0, -4) + (snapshot ? ".rmp" : ".jsonl")
      || !hash(r.memberSha256)) return false;
  } else if (snapshot) {
    if (r.format !== "rmp" || typeof r.fileName !== "string" || !/^[a-zA-Z0-9][a-zA-Z0-9_-]*\.rmp$/.test(r.fileName)) return false;
  } else {
    if (r.format !== undefined && r.format !== "ndjson.gz" && r.format !== "gzip") return false;
    if (r.fileName !== undefined && (typeof r.fileName !== "string"
      || !/^[a-zA-Z0-9][a-zA-Z0-9_-]*\.ndjson\.gz$/.test(r.fileName))) return false;
  }

  if (r.network === "hypercore" && (r.chain !== undefined || (!snapshot && !r.blockRange))) return false;
  if (r.network === "ethereum" && (r.scope !== "mainnet" || r.blockRange !== undefined)) return false;
  if (r.chain && (r.chain.chainId !== 1 || !height(r.chain.finalizedHeight)
    || r.chain.lastBlock > r.chain.finalizedHeight || typeof r.chain.finalizedHash !== "string"
    || !/^0x[\da-fA-F]{64}$/.test(r.chain.finalizedHash))) return false;
  for (const bounds of [r.blockRange, r.chain]) {
    if (bounds !== undefined && (!bounds || !height(bounds.firstBlock) || !height(bounds.lastBlock)
      || bounds.firstBlock > bounds.lastBlock)) return false;
  }
  const prefix = [r.network, r.dataset, r.scope, ""].join("/");
  if (r.snapshotTimeUtc !== undefined) {
    return snapshot && r.scope === "mainnet" && utc(r.snapshotTimeUtc) && utc(r.publishedAt)
      && r.startUtc === undefined && r.endUtc === undefined && r.format === "zip"
      && r.fileName === "hypercore-abci-state-mainnet-" + r.snapshotHeight + ".zip"
      && r.path === prefix + r.snapshotHeight;
  }
  if (!utc(r.startUtc) || !utc(r.endUtc) || r.startUtc >= r.endUtc) return false;
  // Reject old daily releases even when renamed to look hourly. Legacy raw RMP
  // snapshots use a height key and may lack a precise block time.
  if (!snapshot || r.format === "zip") {
    if (!r.startUtc.endsWith(":00:00Z") || !r.endUtc.endsWith(":00:00Z")
      || Date.parse(r.endUtc) - Date.parse(r.startUtc) !== 3_600_000) return false;
    if (!snapshot && r.format === "zip") {
      const stem = r.network === "ethereum" ? "ethereum-mainnet-" + r.dataset : "hypercore-" + r.dataset + "-" + r.scope;
      if (r.fileName !== stem + "-" + r.startUtc.slice(0, 13) + "Z.zip") return false;
    }
  }
  let last = r.startUtc;
  for (const gap of r.gaps) {
    if (!gap || !utc(gap.startUtc) || !utc(gap.endUtc) || !nonempty(gap.reason)
      || timeKey(last) > timeKey(gap.startUtc) || timeKey(gap.startUtc) >= timeKey(gap.endUtc)
      || timeKey(gap.endUtc) > timeKey(r.endUtc)) return false;
    last = gap.endUtc;
  }
  const key = snapshot && r.format === "rmp" ? String(r.snapshotHeight)
    : r.startUtc.replaceAll(":", "") + "_" + r.endUtc.replaceAll(":", "");
  return r.path.replace(/\/r[1-9]\d*$/, "") === prefix + key;
}

export function parseCatalog(data: unknown, datasets: {network: string; id: string}[]) {
  const catalog = data as {formatVersion: number; releases: Release[]};
  if (catalog?.formatVersion !== 1 || !Array.isArray(catalog.releases)) throw new Error("Invalid catalog");
  const series = new Set(datasets.map(d => d.network + "/" + d.id));
  const files = new Map<string, Release>();
  let invalid = 0;
  for (const r of catalog.releases) {
    if (r?.network === "hypercore" && retired.has(r.dataset)) continue;
    if (!validRelease(r, series)) { invalid++; continue; }
    // Deduplicate migrated snapshots by height across both URL layouts. Prefer the
    // entry with a verified block time, regardless of catalog order.
    const key = r.snapshotHeight !== undefined ? [r.network, r.dataset, r.scope, r.snapshotHeight].join("/") : r.path;
    const previous = files.get(key);
    if (!previous || (r.snapshotTimeUtc && !previous.snapshotTimeUtc)) files.set(key, r);
  }
  if (invalid && !files.size) throw new Error("No usable records");
  return { releases: [...files.values()].sort(newestFirst), invalid };
}
