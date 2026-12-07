"use client";

import { useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import { Download, FolderOpen } from "lucide-react";
import { archiveBaseUrl, catalogUrl } from "@/lib/archive";
import datasets from "@/lib/datasets.json";

const networks: Record<string, string> = { ethereum: "Ethereum Mainnet", hypercore: "Hyperliquid HyperCore" };
const methods: Record<string, string> = { native: "原生紀錄", extracted: "欄位抽取", reference: "參照資料", snapshot: "留存快照", reconstructed: "重建快照" };
type Gap = { startUtc: string; endUtc: string; reason: string };
type Release = {
  network: string; dataset: string; scope: string; startUtc: string; endUtc: string;
  revision: number; records: number; bytes: number; sha256: string; source: string;
  schemaVersion: string; timeConvention: string; kind: string; coverage: "complete" | "partial"; gaps: Gap[];
  chain?: { chainId: number; firstBlock: number; lastBlock: number; finalizedHeight: number; finalizedHash: string };
  sampling?: { depthPerSide: number; intervalMs: number | null; rule: string };
  path: string; fileName?: string;
};

function validRelease(r: Release) {
  if (!r || !datasets.some((d) => d.network === r.network && d.id === r.dataset)) return false;
  if (r.fileName !== undefined && (typeof r.fileName !== "string" || !/^[a-zA-Z0-9][a-zA-Z0-9_-]*\.ndjson\.gz$/.test(r.fileName))) return false;
  return /^[a-z0-9][a-z0-9-]*$/.test(r.scope) && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/.test(r.startUtc)
    && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/.test(r.endUtc) && r.startUtc < r.endUtc
    && Number.isSafeInteger(r.revision) && r.revision > 0 && Number.isSafeInteger(r.records) && r.records >= 0
    && Number.isSafeInteger(r.bytes) && r.bytes > 0 && /^[a-f0-9]{64}$/.test(r.sha256)
    && (r.coverage === "complete" || r.coverage === "partial") && Array.isArray(r.gaps)
    && r.gaps.every((g) => g && typeof g.startUtc === "string" && typeof g.endUtc === "string" && typeof g.reason === "string")
    && r.path === [r.network, r.dataset, r.scope, r.startUtc.replaceAll(":", "") + "_" + r.endUtc.replaceAll(":", ""), "r" + r.revision].join("/");
}

function displayTime(value: string) {
  return value.replace("T", " ").replace(/:00Z$/, "").replace(/Z$/, "");
}

function Package({ r }: { r: Release }) {
  const dataset = datasets.find((d) => d.network === r.network && d.id === r.dataset)!;
  const base = archiveBaseUrl + r.path + "/";
  const downloadName = r.fileName ?? r.path.replaceAll("/", "-") + ".ndjson.gz";
  return (
    <article className="package">
      <div className="package-heading">
        <div><p className="archive-network">{networks[r.network]} · {r.scope}</p><h3 lang="en">{dataset.title}</h3></div>
        <span className={r.coverage === "partial" ? "quality partial" : "quality"}>{r.coverage === "complete" ? "時段完整" : "含已知缺口"}</span>
      </div>
      <p className="archive-dates">{displayTime(r.startUtc)} 至 {displayTime(r.endUtc)} UTC</p>
      <p>{r.records.toLocaleString("zh-Hant")} 筆 · {r.bytes.toLocaleString("zh-Hant")} bytes · 修訂 r{r.revision}</p>
      {r.chain && <p>區塊 {r.chain.firstBlock.toLocaleString("zh-Hant")} 至 {r.chain.lastBlock.toLocaleString("zh-Hant")}（含兩端）</p>}
      {r.sampling && <p>每側最多 {r.sampling.depthPerSide} 層 · {r.sampling.intervalMs === null ? "依事件取樣" : "取樣間隔 " + r.sampling.intervalMs + " 毫秒"} · {r.sampling.rule}</p>}
      <details><summary>來源、校驗碼與缺口</summary>
        <dl className="package-meta">
          <div><dt>下載檔名</dt><dd><code>{downloadName}</code></dd></div>
          <div><dt>來源</dt><dd>{r.source} · {methods[r.kind]} · 格式 {r.schemaVersion}</dd></div>
          <div><dt>時間</dt><dd>{r.timeConvention}</dd></div>
          <div><dt>SHA-256</dt><dd><code>{r.sha256}</code></dd></div>
          {r.chain && <div><dt>最終確認</dt><dd>{r.chain.finalizedHeight} · <code>{r.chain.finalizedHash}</code></dd></div>}
          {r.gaps.map((gap) => <div key={gap.startUtc + gap.endUtc}><dt>缺口（UTC）</dt><dd>{displayTime(gap.startUtc)} 至 {displayTime(gap.endUtc)} · {gap.reason}</dd></div>)}
        </dl>
      </details>
      <div className="package-links">
        <a className="button primary" download={downloadName} href={base + (r.fileName ?? "data.ndjson.gz")}><Download size={16} aria-hidden="true" />下載 NDJSON.gz</a>
        <a className="text-link" href={base + "manifest.json"}>查看發佈清單</a>
      </div>
    </article>
  );
}

export function DownloadCatalog() {
  const query = useSearchParams();
  const initialNetwork = query.get("network") ?? "";
  const [network, setNetwork] = useState(Object.hasOwn(networks, initialNetwork) ? initialNetwork : "");
  const [dataset, setDataset] = useState(datasets.some((d) => d.network === network && d.id === query.get("dataset")) ? query.get("dataset")! : "");
  const [day, setDay] = useState("");
  const [scope, setScope] = useState("");
  const [releases, setReleases] = useState<Release[] | null>(null);
  const [error, setError] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [limit, setLimit] = useState(20);
  useEffect(() => {
    const controller = new AbortController();
    async function read() {
      try {
        const response = await fetch(catalogUrl, { cache: "no-store", signal: controller.signal });
        if (!response.ok) throw new Error("catalog");
        const catalog = await response.json();
        if (catalog?.formatVersion !== 1 || !Array.isArray(catalog.releases) || !catalog.releases.every(validRelease)) throw new Error("format");
        setReleases(catalog.releases);
        setError(false);
      } catch {
        if (!controller.signal.aborted) setError(true);
      }
    }
    void read();
    return () => controller.abort();
  }, [attempt]);
  const series = datasets.filter((d) => !network || d.network === network);
  const selection = (releases ?? []).filter((r) => (!network || r.network === network) && (!dataset || r.dataset === dataset));
  const scopes = Array.from(new Set(selection.map((r) => r.scope))).sort();
  const dayStart = Date.parse(day + "T00:00:00Z");
  const matches = selection.filter((r) => (!scope || r.scope === scope) && (!day || (Date.parse(r.startUtc) < dayStart + 86400000 && Date.parse(r.endUtc) > dayStart)));
  const dictionary = network ? "/docs/#" + network + (dataset ? "-" + dataset : "") : "/docs/";
  function selectDay(value: string) {
    setDay(value);
    setLimit(20);
  }
  function clear() { setNetwork(""); setDataset(""); setScope(""); setDay(""); setLimit(20); }
  return (
    <section className="archive" aria-label="下載目錄">
      <div className="archive-filters">
        <label>網路<select value={network} onChange={(e) => { setNetwork(e.target.value); setDataset(""); setScope(""); setLimit(20); }}>
          <option value="">全部網路</option>{Object.entries(networks).map(([id, name]) => <option key={id} value={id}>{name}</option>)}
        </select></label>
        <label>資料集<select value={dataset} onChange={(e) => { setDataset(e.target.value); setScope(""); setLimit(20); }}>
          <option value="">全部資料集</option>{series.map((d) => <option key={d.network + d.id} value={d.id}>{d.title}</option>)}
        </select></label>
        <label>市場或分區<select value={scope} onChange={(e) => { setScope(e.target.value); setLimit(20); }}>
          <option value="">全部分區</option>{scopes.map((s) => <option key={s} value={s}>{s}</option>)}
        </select></label>
        <label>涵蓋日期（UTC）<input type="date" value={day} onInput={(e) => selectDay(e.currentTarget.value)} onChange={(e) => selectDay(e.currentTarget.value)} /></label>
      </div>
      <div className="archive-bar"><h2>已發佈檔案</h2><a className="text-link" href={dictionary}>查看資料字典</a></div>
      {error ? <div className="catalog-state" role="alert"><p>暫時無法讀取檔案目錄。</p><button className="button secondary" onClick={() => {setError(false); setAttempt(attempt + 1);}}>重新載入</button></div>
        : releases === null ? <p className="catalog-state" role="status">正在讀取下載目錄…</p>
        : matches.length === 0 ? <div className="catalog-state" role="status">
          <FolderOpen size={32} strokeWidth={1.4} aria-hidden="true" />
          <h3>{releases.length ? "這組條件沒有符合的檔案" : "首批檔案整理中"}</h3>
          <p>{releases.length ? "可以調整日期、網路或市場，再查看其他分區。" : "首批整理中的檔案包括 Ethereum 的 Blocks、Transactions，以及 HyperCore 的 Market Reference、Trades。完成核對後，這裡會列出可下載的時段和版本。"}</p>
          {releases.length ? <button className="button secondary" onClick={clear}>清除篩選</button> : <a className="text-link" href={dictionary}>閱讀欄位與格式</a>}
        </div> : <><p className="archive-count" role="status">共 {matches.length} 份檔案</p><div className="packages">{matches.slice(0, limit).map((r) => <Package key={r.path} r={r} />)}</div>
          {matches.length > limit && <button className="button secondary load-more" onClick={() => setLimit(limit + 20)}>顯示更多檔案</button>}</>}
    </section>
  );
}
