"use client";

import { useState } from "react";
import { useSearchParams } from "next/navigation";
import Link from "next/link";
import { ChevronDown, Copy, Check } from "lucide-react";
import { AccessNotice, DownloadButton, useAccess } from "./Account";
import { archiveBaseUrl } from "@/lib/archive";
import { useCatalog, type Release } from "@/lib/useCatalog";
import { recordTime, timeKey } from "@/lib/catalog";
import { continuity, type Span } from "@/lib/coverage";
import { filterFiles } from "@/lib/filter";
import { basePath, labels, networkNames, type Labels, type Locale } from "@/lib/i18n";
import datasets from "@/lib/datasets.json";

type Dataset = (typeof datasets)[number];

function displayTime(value: string) {
  return value.replace("T", " ").replace(/Z$/, "");
}
function size(bytes: number) {
  const unit = bytes ? Math.min(4, Math.floor(Math.log2(bytes) / 10)) : 0;
  return (bytes / 1024 ** unit).toFixed(unit ? 1 : 0) + " " + ["B", "KiB", "MiB", "GiB", "TiB"][unit];
}
function base(r: Release) { return archiveBaseUrl + r.path + "/"; }
function href(r: Release) { return base(r) + (r.fileName ?? "data.ndjson.gz"); }
function filename(r: Release) { return r.fileName ?? r.path.replaceAll("/", "-") + ".ndjson.gz"; }
function absolute(r: Release) { return new URL(href(r), window.location.href).href; }

function CopyText({ label, value, t }: { label: string; value: () => string; t: Labels }) {
  const [manual, setManual] = useState(false);
  const [copied, setCopied] = useState(false);
  async function copy() {
    const text = value();
    try {
      await navigator.clipboard.writeText(text);
      setManual(false);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch { setManual(true); }
  }
  return <div className="copy-action">
    <button type="button" className="text-link" onClick={copy} aria-live="polite">
      {copied ? <Check size={14}/> : <Copy size={14}/>}{copied ? t.guideCopied : label}
    </button>
    {manual && <label>{t.manualCopy}<textarea readOnly value={value()} onFocus={e => e.currentTarget.select()}/></label>}
  </div>;
}

function CoverageReport({files, t, query, windows, warnOnly}: {
  files: Release[]; t: Labels; query?: Pick<URLSearchParams, "get">; windows?: Span[]; warnOnly?: boolean;
}) {
  const spans = continuity(files, query, windows).filter(s => !warnOnly || s.missing.length || s.partial);
  if (!spans.length) return null;
  return <div className="coverage-report">
    <strong>{warnOnly ? t.selectedGaps : t.periodHealth}</strong>
    {spans.map(s => <div key={s.network+s.dataset+s.scope}>
      <span>{datasets.find(d => d.id === s.dataset)?.title} · {s.scope}　{t.present} {s.count}/{s.expected}</span>
      {s.empty > 0 && <span> · {t.zeroHours} {s.empty}</span>}
      {s.partial > 0 && <span className="warning"> · {t.partialHours} {s.partial}</span>}
      {s.missing.length > 0 && <details className="warning" open={s.missing.length <= 3}>
        <summary>{t.missingHours} {s.expected - s.count} · {s.missing[0]}</summary>
        {s.missing.slice(1).map(v => <div key={v}>{v}</div>)}
      </details>}
    </div>)}
    {!warnOnly && <small>{t.healthNote}</small>}
  </div>;
}

export function Availability({ locale, dataset }: { locale: Locale; dataset: Dataset }) {
  const { releases, error } = useCatalog();
  const t = labels(locale);
  const files = releases?.filter(r => r.dataset === dataset.id && r.network === dataset.network) ?? [];
  const times = files.map(recordTime).filter((v): v is string => !!v).sort((a,b) => timeKey(a).localeCompare(timeKey(b)));
  const end = files[0]?.endUtc && dataset.id !== "abci-state" ? files[0].endUtc : times[times.length - 1];
  const gaps = files.filter(r => r.gaps.length).length;
  const latest = files.map(r => r.publishedAt).filter((v): v is string => !!v).sort().at(-1);
  return <div className="availability" role="status">
    <strong>{error ? t.statusError : releases === null ? t.loading : !files.length ? t.guideUnavailable :
      files.length === 1 ? t.statusSingle : t.statusCounts.replace("{count}", String(files.length))}</strong>
    {times.length > 0 && <p>{t.publishedSpan} · {displayTime(times[0])}{times[0] !== end && " – " + displayTime(end)} UTC</p>}
    {latest && <p>{t.recent} · {displayTime(latest)} UTC</p>}
    {gaps > 0 && <p className="warning">{t.statusGaps.replace("{count}", String(gaps))}</p>}
    <CoverageReport files={files} t={t} warnOnly/>
    {times.length > 0 && <p>{t.coverageNote}</p>}
    {files.length > times.length && <p>{t.legacyHint}</p>}
  </div>;
}

function PackageDetails({ r, t }: { r: Release; t: Labels }) {
  const { canDownload } = useAccess();
  const range = r.chain ?? r.blockRange;
  const method = { native: t.native, extracted: t.extracted, snapshot: t.snapshot }[r.kind];
  return <div className="package-detail">
    <dl className="package-meta">
      <div><dt>{t.filename}</dt><dd><code>{filename(r)}</code></dd></div>
      <div><dt>{t.source}</dt><dd>{r.source} · {method}</dd></div>
      <div><dt>{t.version}</dt><dd>{r.schemaVersion}</dd></div>
      <div><dt>{t.timing}</dt><dd>{r.timeConvention}</dd></div>
      {r.publishedAt && <div><dt>{t.publishedAt}</dt><dd>{displayTime(r.publishedAt)}</dd></div>}
      <div><dt>{r.blockRange ? t.batches : t.records}</dt><dd>{r.records.toLocaleString("en")}</dd></div>
      {range && <div><dt>{t.blocks}</dt><dd>{range.firstBlock} – {range.lastBlock}</dd></div>}
      <div><dt>SHA-256</dt><dd><code>{r.sha256}</code></dd></div>
      {r.memberName && <div><dt>{t.member}</dt><dd><code>{r.memberName}</code></dd></div>}
      {r.memberSha256 && <div><dt>{t.memberHash}</dt><dd><code>{r.memberSha256}</code></dd></div>}
      {r.chain && <div><dt>{t.finalized}</dt><dd>{r.chain.finalizedHeight} · <code>{r.chain.finalizedHash}</code></dd></div>}
      {r.gaps.map(g => <div className="warning" key={g.startUtc}><dt>{t.gap}</dt><dd>{displayTime(g.startUtc)} – {displayTime(g.endUtc)} · {g.reason}</dd></div>)}
    </dl>
    <div className="package-tools">
      <DownloadButton t={t} r={r} manifest/>
      {canDownload(r.network) && <CopyText label={t.copyUrl} value={() => absolute(r)} t={t}/>}
      <CopyText label={t.copyHash} value={() => r.sha256} t={t}/>
    </div>
  </div>;
}

function Selection({ files, t, clear }: { files: Release[]; t: Labels; clear: () => void }) {
  const { canDownload, user, open } = useAccess();
  // Selections survive filter changes and can span both networks. Check every
  // selected file so exporting never silently drops a restricted part of a selection.
  const paid = files.every(r => canDownload(r.network));
  // Export stable resource URLs and checksums for citation. Temporary credentials
  // stay out of the JSON file and copied command text.
  function exportList() {
    const data = { provider: "Atlas Finance AI", exportedAt: new Date().toISOString(), files: files.map(r => ({
      ...r, fileName: filename(r), url: absolute(r), manifestUrl: new URL("manifest.json", absolute(r)).href,
    })) };
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: "application/json" }));
    a.download = "atlas-downloads.json";
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }
  return <div className="selection-bar">
    <strong>{t.selection} {files.length} · {size(files.reduce((sum,r) => sum + r.bytes, 0))}</strong>
    <CoverageReport files={files} t={t} warnOnly/>
    {paid ? <>
      <button className="button secondary" onClick={exportList}>{t.citationList}</button>
      <CopyText t={t} label={t.copyUrls} value={() => files.map(absolute).join("\n")}/>
      <CopyText t={t} label={t.copyCommands} value={() => files.map(r =>
        "curl --fail --retry 3 -H \"Authorization: Bearer $ATLAS_TOKEN\" --output '" + filename(r) + "' '" + absolute(r).replaceAll("'", "%27") + "'").join("\n")}/>
    </> : <>
      {user && <span className="warning">{t.memberSelection}</span>}
      <button className="button secondary" onClick={open}>{user ? t.memberDownload : t.signIn}</button>
    </>}
    <button className="text-link" onClick={clear}>{t.resetSelection}</button>
  </div>;
}

function FileRow({ r, t, locale, snapshot, checked, toggle }: {
  r: Release; t: Labels; locale: Locale; snapshot: boolean; checked: boolean; toggle: () => void;
}) {
  const [expanded, setExpanded] = useState(false);
  const title = datasets.find(d => d.network === r.network && d.id === r.dataset)!.title;
  const point = r.snapshotHeight !== undefined;
  return <tbody className="file-row">
    <tr>
      <td className="choose-file"><input type="checkbox" aria-label={filename(r)} checked={checked} onChange={toggle}/></td>
      <td className="file-title">{snapshot ? <strong>{r.snapshotHeight}</strong> :
        <><Link href={basePath(locale) + "datasets/" + r.network + "/" + r.dataset + "/"} lang="en">{title}</Link>
          <small>{networkNames[r.network]} · {r.scope}</small>{point && <small>{t.snapshotHeight} {r.snapshotHeight}</small>}</>}</td>
      <td className="file-time">{point ? r.snapshotTimeUtc ? displayTime(r.snapshotTimeUtc) : t.legacyTime :
        <>{displayTime(r.startUtc)} – <wbr/>{displayTime(r.endUtc)}</>}{(!point || r.snapshotTimeUtc) && <span className="mobile-utc"> UTC</span>}</td>
      <td className="file-size">{size(r.bytes)}</td>
      <td>{snapshot ? "RMP" : <span className={r.gaps.length ? "quality partial" : "quality"}>{r.gaps.length ? t.partial : t.complete}</span>}</td>
      <td><button className="text-link expand-file" aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
        {t.openDetails}<ChevronDown size={15}/></button></td>
      <td><DownloadButton r={r} t={t}/></td>
    </tr>
    {expanded && <tr className="detail-row"><td colSpan={7}><PackageDetails r={r} t={t}/></td></tr>}
  </tbody>;
}

const keys = ["network", "dataset", "scope", "day", "hour", "through", "height", "at", "since", "until", "coverage"];
export function DownloadCatalog({ locale, fixed }: { locale: Locale; fixed?: Dataset }) {
  const t = labels(locale);
  const root = basePath(locale);
  const query = useSearchParams();
  const requested = query.get("network") ?? "";
  const network = fixed?.network ?? (Object.hasOwn(networkNames, requested) ? requested : "");
  const series = datasets.filter(d => !network || d.network === network);
  const dataset = fixed?.id ?? series.find(d => d.id === query.get("dataset"))?.id ?? "";
  const section = network || series.find(d => d.id === dataset)?.network;
  const snapshot = dataset === "abci-state";
  const { releases, invalid, error, retry } = useCatalog();
  const [limit, setLimit] = useState(20);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const value = (key: string) => query.get(key) ?? "";
  function update(changes: Record<string, string>) {
    const url = new URL(window.location.href);
    for (const [key, next] of Object.entries(changes)) {
      if (next) url.searchParams.set(key, next);
      else url.searchParams.delete(key);
    }
    window.history.replaceState(null, "", url);
    setLimit(20);
  }
  const reset = () => update(Object.fromEntries(keys.map(k => [k, ""])));
  const changeSeries = (changes: Record<string, string>) =>
    update({ scope: "", coverage: "", height: "", at: "", since: "", until: "", ...changes });
  const changeWindow = (key: "day" | "through" | "hour", next: string) =>
    update({ height: "", at: "", since: "", until: "", [key]: next });
  const files = (releases ?? []).filter(r => (!network || r.network === network) && (!dataset || r.dataset === dataset));
  const scopes = Array.from(new Set(files.map(r => r.scope))).sort();
  const { matches, invalidRange } = filterFiles(files, query, snapshot);
  const all = matches.length > 0 && matches.every(r => selected.has(r.path));
  const picked = (releases ?? []).filter(r => selected.has(r.path));
  function select(rows: Release[], checked: boolean) {
    const next = new Set(selected);
    rows.forEach(r => { if (checked) next.add(r.path); else next.delete(r.path); });
    setSelected(next);
  }
  const dictionary = root + "docs/" + (section ? "#" + section + (dataset ? "-" + dataset : "") : "");
  if (error) return <div className="catalog-state" role="alert"><p>{t.error}</p>
    <button className="button secondary" onClick={retry}>{t.retry}</button></div>;
  if (!releases) return <p className="catalog-state" role="status">{t.loading}</p>;
  return <section className="archive" aria-label={t.downloads}>
    {files.length > 0 && <AccessNotice t={t} network={section}/>}
    {invalid > 0 && <p className="notice warning" role="alert">{t.invalidEntries.replace("{count}", String(invalid))}</p>}
    {!releases.length ? <div className="catalog-state" role="status">
      <h2>{t.empty}</h2><p>{t.emptyBody}</p>
      <div className="actions"><Link className="text-link" href={dictionary}>{t.readDocs}</Link>
        <Link className="text-link" href={root + "guide/"}>{t.guide}</Link></div>
    </div> : <>
      <div className={snapshot ? "archive-filters snapshot-filters" : "archive-filters"}>
        {!fixed && <>
          <label>{t.network}<select name="network" value={network} onChange={e => changeSeries({ network: e.target.value, dataset: "" })}>
            <option value="">{t.allNetworks}</option>{Object.entries(networkNames).map(([id, name]) => <option key={id} value={id}>{name}</option>)}
          </select></label>
          <label>{t.dataset}<select name="dataset" value={dataset} onChange={e => changeSeries({ dataset: e.target.value })}>
            <option value="">{t.allDatasets}</option>{series.map(d => <option key={d.id} value={d.id}>{d.title}</option>)}
          </select></label>
        </>}
        {!snapshot && <label>{t.scope}<select name="scope" value={value("scope")} onChange={e => update({ scope: e.target.value })}>
          <option value="">{t.allScopes}</option>{scopes.map(s => <option key={s} value={s}>{s}</option>)}
        </select></label>}
        {!snapshot && <label>{t.bounds}<select name="coverage" value={value("coverage")} onChange={e => update({ coverage: e.target.value })}>
          <option value="">{t.allCoverage}</option><option value="complete">{t.complete}</option><option value="partial">{t.partial}</option>
        </select></label>}
        <label>{t.fromDate}<input type="date" name="day" value={value("day")} onChange={e => changeWindow("day", e.currentTarget.value)}/></label>
        <label>{t.throughDate}<input type="date" name="through" value={value("through")} onChange={e => changeWindow("through", e.currentTarget.value)}/></label>
        <label>{t.hour}<select name="hour" value={value("hour")} onChange={e => changeWindow("hour", e.target.value)}>
          <option value="">{t.allHours}</option>
          {Array.from({length:24}, (_, i) => String(i).padStart(2, "0")).map(h => <option key={h} value={h}>{h}:00</option>)}
        </select></label>
        {snapshot && <>
          <label>{t.snapshotHeight}<input name="height" inputMode="numeric" value={value("height")}
            onChange={e => update({ height:e.target.value.replace(/\D/g, ""), at:"", day:"", through:"", hour:"", since:"", until:"" })}/></label>
          {(["since", "until", "at"] as const).map(k => <label key={k}>
            {k === "since" ? t.snapshotFrom : k === "until" ? t.snapshotTo : t.before}
            <input type="datetime-local" name={k} step="1" value={value(k)}
              onChange={e => update({ day:"", through:"", hour:"", height:"", ...(k === "at" ? {since:"",until:""} : {at:""}), [k]:e.currentTarget.value })}/>
          </label>)}
        </>}
        <button type="button" className="text-link" onClick={reset}>{t.clear}</button>
      </div>
      {snapshot && files.some(r => !r.snapshotTimeUtc) && <p className="notice">{t.legacyHint}</p>}
      <div className="archive-bar"><h2>{snapshot ? t.snapshotListing : t.published}</h2><Link className="text-link" href={dictionary}>{t.docs}</Link></div>
      {!invalidRange && <CoverageReport files={files} t={t} query={query}/>}
      {picked.length > 0 && <Selection t={t} files={picked} clear={() => setSelected(new Set())}/>}
      {!matches.length ? <div className="catalog-state" role="status">
        {!files.length && (network || dataset) ? <>
          <h3>{t.guideUnavailable}</h3><p>{dataset ? t.unpublished : t.statusNone}</p>
          <Link className="text-link" href={dictionary}>{t.readDocs}</Link>
        </> : <>
          <h3>{invalidRange ? t.badRange : t.noMatch}</h3><p>{t.adjust}</p>
          <button className="button secondary" onClick={reset}>{t.clear}</button>
        </>}
      </div> : <>
        <div className="archive-count"><span role="status">{t.fileCount} {matches.length} · {size(matches.reduce((s, r) => s + r.bytes, 0))}</span>
          <label><input type="checkbox" checked={all} onChange={() => select(matches, !all)}/>{t.selectAll}</label>
        </div>
        <table className="file-table">
          <thead><tr><th aria-label={t.selection}/><th>{snapshot ? t.snapshotHeight : t.dataset}</th>
            <th>{snapshot ? t.snapshotUtc : t.window}</th><th>{t.size}</th><th>{snapshot ? t.format : t.bounds}</th>
            <th>{t.openDetails}</th><th>{t.download}</th></tr></thead>
          {matches.slice(0,limit).map(r => <FileRow key={r.path} r={r} locale={locale} snapshot={snapshot}
            t={t} checked={selected.has(r.path)} toggle={() => select([r], !selected.has(r.path))}/>)}
        </table>
        {matches.length > limit && <button className="button secondary load-more" onClick={() => setLimit(limit+20)}>{t.more}</button>}
      </>}
    </>}
  </section>;
}
