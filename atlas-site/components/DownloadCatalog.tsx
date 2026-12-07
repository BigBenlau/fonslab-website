"use client";

import { useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import Link from "next/link";
import { Download, FolderOpen } from "lucide-react";
import { archiveBaseUrl, catalogUrl } from "@/lib/archive";
import { basePath, labels, networkNames, type Labels, type Locale } from "@/lib/i18n";
import datasets from "@/lib/datasets.json";

type Gap = { startUtc: string; endUtc: string; reason: string };
type BlockRange = { firstBlock: number; lastBlock: number };
type Release = {
  network: keyof typeof networkNames;
  dataset: string;
  scope: string;
  startUtc: string;
  endUtc: string;
  revision: number;
  records: number;
  bytes: number;
  sha256: string;
  source: string;
  schemaVersion: string;
  timeConvention: string;
  kind: "native" | "extracted" | "snapshot";
  coverage: "complete" | "partial";
  gaps: Gap[];
  chain?: BlockRange & { chainId: number; finalizedHeight: number; finalizedHash: string };
  blockRange?: BlockRange;
  snapshotHeight?: number;
  path: string;
  fileName?: string;
  format?: string;
};

const utc = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/;
const retired = new Set(["markets", "fills", "l2-snapshots", "trades"]);

function height(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
}

function validRelease(r: Release) {
  if (!r || !datasets.some((d) => d.network === r.network && d.id === r.dataset)) return false;
  if (r.dataset === "abci-state") {
    if (r.format !== "rmp" || !height(r.snapshotHeight) || r.records !== 1 || r.kind !== "snapshot"
      || typeof r.fileName !== "string" || !/^[a-zA-Z0-9][a-zA-Z0-9_-]*\.rmp$/.test(r.fileName)) return false;
  } else if (r.fileName !== undefined && (typeof r.fileName !== "string" || !/^[a-zA-Z0-9][a-zA-Z0-9_-]*\.ndjson\.gz$/.test(r.fileName))) {
    return false;
  }
  if (r.blockRange && (!height(r.blockRange.firstBlock) || !height(r.blockRange.lastBlock)
    || r.blockRange.firstBlock > r.blockRange.lastBlock)) return false;
  if (["raw-book-diffs", "order-statuses", "node-fills-by-block"].includes(r.dataset) && !r.blockRange) return false;
  if (typeof r.startUtc !== "string" || typeof r.endUtc !== "string") return false;
  const partition = r.dataset === "abci-state" ? String(r.snapshotHeight)
    : r.startUtc.replaceAll(":", "") + "_" + r.endUtc.replaceAll(":", "");
  return typeof r.scope === "string" && /^[a-z0-9][a-z0-9-]*$/.test(r.scope)
    && utc.test(r.startUtc) && utc.test(r.endUtc) && r.startUtc < r.endUtc
    && Number.isSafeInteger(r.revision) && r.revision > 0 && height(r.records)
    && Number.isSafeInteger(r.bytes) && r.bytes > 0 && /^[a-f0-9]{64}$/.test(r.sha256)
    && (r.coverage === "complete" || r.coverage === "partial") && Array.isArray(r.gaps)
    && r.gaps.every((g) => g && typeof g.startUtc === "string" && typeof g.endUtc === "string" && typeof g.reason === "string")
    && r.path === [r.network, r.dataset, r.scope, partition, "r" + r.revision].join("/");
}

function displayTime(value: string) {
  return value.replace("T", " ").replace(/:00Z$/, "").replace(/Z$/, "");
}

function Package({ r, t, locale }: { r: Release; t: Labels; locale: Locale }) {
  const dataset = datasets.find((d) => d.network === r.network && d.id === r.dataset)!;
  const base = archiveBaseUrl + r.path + "/";
  const downloadName = r.fileName ?? r.path.replaceAll("/", "-") + ".ndjson.gz";
  const range = r.chain ?? r.blockRange;
  const number = (value: number) => value.toLocaleString(locale === "zh" ? "zh-Hant" : "en");
  const method = { native: t.native, extracted: t.extracted, snapshot: t.snapshot }[r.kind];
  return (
    <article className="package">
      <div className="package-heading">
        <div><p className="archive-network">{networkNames[r.network]} · {r.scope}</p><h3 lang="en">{dataset.title}</h3></div>
        <span className={r.coverage === "partial" ? "quality partial" : "quality"}>{r.coverage === "complete" ? t.complete : t.partial}</span>
      </div>
      <p className="archive-dates">{displayTime(r.startUtc)} – {displayTime(r.endUtc)} UTC</p>
      <p>{r.blockRange ? t.batches : t.records} {number(r.records)} · {number(r.bytes)} bytes · r{r.revision}</p>
      {r.snapshotHeight !== undefined && <p>{t.snapshotHeight} {number(r.snapshotHeight)}</p>}
      {range && <p>{t.blocks} {number(range.firstBlock)} – {number(range.lastBlock)}</p>}
      <details><summary>{t.details}</summary>
        <dl className="package-meta">
          <div><dt>{t.filename}</dt><dd><code>{downloadName}</code></dd></div>
          <div><dt>{t.source}</dt><dd>{r.source} · {method}</dd></div>
          <div><dt>{t.version}</dt><dd>{r.schemaVersion}</dd></div>
          <div><dt>{t.timing}</dt><dd>{r.timeConvention}</dd></div>
          <div><dt>SHA-256</dt><dd><code>{r.sha256}</code></dd></div>
          {r.chain && <div><dt>{t.finalized}</dt><dd>{number(r.chain.finalizedHeight)} · <code>{r.chain.finalizedHash}</code></dd></div>}
          {r.gaps.map((gap) => <div key={gap.startUtc + gap.endUtc}><dt>{t.gap}</dt><dd>{displayTime(gap.startUtc)} – {displayTime(gap.endUtc)} · {gap.reason}</dd></div>)}
        </dl>
      </details>
      <div className="package-links">
        <a className="button primary" download={downloadName} href={base + (r.fileName ?? "data.ndjson.gz")}>
          <Download size={16} aria-hidden="true" />{t.download} {r.dataset === "abci-state" ? ".rmp" : "NDJSON.gz"}
        </a>
        <a className="text-link" href={base + "manifest.json"}>{t.manifest}</a>
      </div>
    </article>
  );
}

export function DownloadCatalog({ locale }: { locale: Locale }) {
  const t = labels(locale);
  const query = useSearchParams();
  const networkParam = query.get("network") ?? "";
  const network = Object.hasOwn(networkNames, networkParam) ? networkParam : "";
  const series = datasets.filter((d) => !network || d.network === network);
  const dataset = series.find((d) => d.id === query.get("dataset"))?.id ?? "";
  const day = query.get("day") ?? "";
  const scope = query.get("scope") ?? "";
  const [releases, setReleases] = useState<Release[] | null>(null);
  const [error, setError] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [limit, setLimit] = useState(20);

  function update(changes: Record<string, string>) {
    const url = new URL(window.location.href);
    for (const [key, value] of Object.entries(changes)) {
      if (value) url.searchParams.set(key, value);
      else url.searchParams.delete(key);
    }
    window.history.replaceState(null, "", url);
    setLimit(20);
  }

  useEffect(() => {
    const controller = new AbortController();
    async function read() {
      try {
        const response = await fetch(catalogUrl, { cache: "no-store", signal: controller.signal });
        if (!response.ok) throw new Error("catalog");
        const catalog = await response.json();
        if (catalog?.formatVersion !== 1 || !Array.isArray(catalog.releases)) throw new Error("format");
        // Original immutable releases may still share this catalog with the new series.
        const active = catalog.releases.filter((r: Release) => !(r?.network === "hypercore" && retired.has(r.dataset)));
        if (!active.every(validRelease)) throw new Error("release");
        if (!controller.signal.aborted) {
          setReleases(active);
          setError(false);
        }
      } catch {
        if (!controller.signal.aborted) setError(true);
      }
    }
    void read();
    return () => controller.abort();
  }, [attempt]);

  const selection = (releases ?? []).filter((r) => (!network || r.network === network) && (!dataset || r.dataset === dataset));
  const scopes = Array.from(new Set(selection.map((r) => r.scope))).sort();
  const dayStart = Date.parse(day + "T00:00:00Z");
  const matches = selection.filter((r) => (!scope || r.scope === scope) && (!day || (Date.parse(r.startUtc) < dayStart + 86400000 && Date.parse(r.endUtc) > dayStart)));
  const section = network || series.find((d) => d.id === dataset)?.network;
  const dictionary = basePath(locale) + "docs/" + (section ? "#" + section + (dataset ? "-" + dataset : "") : "");
  return (
    <section className="archive" aria-label={t.downloads}>
      <div className="archive-filters">
        <label>{t.network}<select value={network} onChange={(e) => update({network: e.target.value, dataset: "", scope: ""})}>
          <option value="">{t.allNetworks}</option>{Object.entries(networkNames).map(([id, name]) => <option key={id} value={id}>{name}</option>)}
        </select></label>
        <label>{t.dataset}<select value={dataset} onChange={(e) => update({dataset: e.target.value, scope: ""})}>
          <option value="">{t.allDatasets}</option>{series.map((d) => <option key={d.network + d.id} value={d.id}>{d.title}</option>)}
        </select></label>
        <label>{t.scope}<select value={scope} onChange={(e) => update({scope: e.target.value})}>
          <option value="">{t.allScopes}</option>{scopes.map((s) => <option key={s} value={s}>{s}</option>)}
        </select></label>
        <label>{t.date}<input type="date" value={day} onChange={(e) => update({day: e.currentTarget.value})} /></label>
      </div>
      <div className="archive-bar"><h2>{t.published}</h2><Link className="text-link" href={dictionary}>{t.docs}</Link></div>
      {error ? <div className="catalog-state" role="alert"><p>{t.error}</p>
        <button className="button secondary" onClick={() => {setError(false); setAttempt(attempt + 1);}}>{t.retry}</button></div>
        : releases === null ? <p className="catalog-state" role="status">{t.loading}</p>
        : matches.length === 0 ? <div className="catalog-state" role="status">
          <FolderOpen size={32} strokeWidth={1.4} aria-hidden="true" />
          <h3>{releases.length ? t.noMatch : t.empty}</h3>
          <p>{releases.length ? t.adjust : t.emptyBody}</p>
          {releases.length ? <button className="button secondary" onClick={() => update({network: "", dataset: "", scope: "", day: ""})}>{t.clear}</button>
            : <Link className="text-link" href={dictionary}>{t.readDocs}</Link>}
        </div> : <>
          <p className="archive-count" role="status">{t.fileCount} {matches.length}</p>
          <div className="packages">{matches.slice(0, limit).map((r) => <Package key={r.path} r={r} t={t} locale={locale} />)}</div>
          {matches.length > limit && <button className="button secondary load-more" onClick={() => setLimit(limit + 20)}>{t.more}</button>}
        </>}
    </section>
  );
}
