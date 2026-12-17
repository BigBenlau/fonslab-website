"use client";

import Link from "next/link";
import { useState } from "react";
import { ArrowRight, Check, Copy, Download } from "lucide-react";
import { AccessNotice, useAccess } from "./Account";
import { downloadCommand } from "@/lib/download";
import { newestFirst } from "@/lib/catalog";
import { archiveBaseUrl, catalogUrl } from "@/lib/archive";
import datasets from "@/lib/datasets.json";
import { basePath, labels, networkNames, type Locale } from "@/lib/i18n";
import { CatalogProvider, useCatalog, type Release } from "@/lib/useCatalog";

const listReceipts = `jq -r '
  .releases[]
  | select(.network == "ethereum" and .dataset == "receipts")
  | select(.format == "zip" and .coverage == "complete" and .gaps == [])
  | [.startUtc, (.path + "/" + .fileName), .sha256] | @tsv
' catalog.json`;

function Command({ command, locale }: { command: string; locale: Locale }) {
  const t = labels(locale);
  const [status, setStatus] = useState<"ready" | "copied" | "manual">("ready");
  async function copy() {
    try {
      await navigator.clipboard.writeText(command);
      setStatus("copied");
    } catch {
      setStatus("manual");
    }
  }
  return (
    <div className="guide-command">
      <pre><code>{command}</code></pre>
      <button type="button" onClick={copy} aria-live="polite">
        {status === "copied" ? <Check size={15} /> : <Copy size={15} />}
        {status === "copied" ? t.guideCopied : status === "manual" ? t.guideCopyFail : t.guideCopy}
      </button>
    </div>
  );
}

function Terminal({ releases, locale }: { releases: Release[]; locale: Locale }) {
  const t = labels(locale);
  const { canDownload } = useAccess();
  const [choice, setChoice] = useState("");
  // Offer one complete release per network, dataset and market. The public
  // catalog still lists other networks and releases with known gaps.
  const latest = new Map<string, Release>();
  for (const r of releases) {
    if (!canDownload(r.network) || r.format !== "zip" || r.coverage !== "complete" || r.gaps.length) continue;
    const key = [r.network, r.dataset, r.scope].join("/");
    const previous = latest.get(key);
    if (!previous || newestFirst(r, previous) < 0) latest.set(key, r);
  }
  const file = latest.get(choice);
  const url = file ? new URL(archiveBaseUrl + file.path + "/" + file.fileName, window.location.href).href : "ZIP_URL";
  const command = "curl --fail --retry 3 -H \"Authorization: Bearer $ATLAS_TOKEN\" --output atlas.zip '" + url.replaceAll("'", "%27") + "'";
  return (
    <section id="terminal">
      <h2>{t.guideShell}</h2>
      <p>{t.guideCurl}</p>
      <Command command="read -rs ATLAS_TOKEN" locale={locale}/>
      <p>{t.guideWindows}</p>
      {latest.size > 0 && <>
        <p>{t.guideLive}</p>
        <label className="guide-picker">{t.guideLatest}
          <select value={choice} onChange={(event) => setChoice(event.target.value)}>
            <option value="">{t.guideCustom}</option>
            {Array.from(latest, ([key, r]) =>
              <option key={key} value={key}>{datasets.find((d) => d.id === r.dataset)?.title} · {r.scope} · {r.snapshotHeight === undefined ? r.startUtc : "#" + r.snapshotHeight + " · " + (r.snapshotTimeUtc ?? t.legacyTime)}</option>
            )}
          </select>
        </label>
      </>}
      {file ? <Command key={url} command={downloadCommand(file, url)} locale={locale} /> :
        <><p>{t.templateOnly}</p><pre><code>{command}</code></pre></>}
      {file && <p className="guide-hash">SHA-256 <code>{file.sha256}</code></p>}
    </section>
  );
}

export function DownloadGuide({ locale }: { locale: Locale }) {
  return <CatalogProvider><GuideBody locale={locale}/></CatalogProvider>;
}

function GuideBody({ locale }: { locale: Locale }) {
  const root = basePath(locale);
  const t = labels(locale);
  const { releases, invalid, groups, error, retry } = useCatalog();
  const chapters = [
    ["datasets", t.guideChoose], ["browser", t.guideBrowser], ["terminal", t.guideShell],
    ["verify", t.guideVerify], ["ethereum-check", t.ethTutorial], ["catalog", t.guideCatalog],
  ];
  const counts = new Map<string, number>();
  if (groups) for (const g of groups) counts.set(g.dataset, (counts.get(g.dataset) ?? 0) + g.count);
  else for (const r of releases ?? []) counts.set(r.dataset, (counts.get(r.dataset) ?? 0) + 1);
  function fileCount(dataset: string) {
    const count = counts.get(dataset);
    if (!count) return t.guideUnavailable;
    return count === 1 ? t.guideOneFile : t.guideManyFiles.replace("{count}", String(count));
  }
  return (
    <main id="main" className="wrap docs guide">
      <header className="page-intro">
        <p className="eyebrow">{t.handbook}</p>
        <h1>{t.guide}</h1>
        <p>{t.guideIntro}</p>
        <div className="actions">
          <Link className="button primary" href={root + "data/"}><Download size={16} aria-hidden="true" />{t.browse}</Link>
          <Link className="text-link" href={root + "docs/"}>{t.docs}</Link>
        </div>
      </header>
      <div className="docs-grid">
        <nav className="docs-nav" aria-label={t.chapters}>
          {chapters.map(([id, title], index) => <a key={id} href={"#" + id}>
            <span aria-hidden="true">0{index + 1}</span>{title}
          </a>)}
        </nav>
        <div className="docs-body">
          <section id="datasets">
            <h2>{t.guideChoose}</h2>
            {invalid > 0 && <p className="warning" role="alert">{t.invalidEntries.replace("{count}", String(invalid))}</p>}
            {error ? <div className="guide-status" role="alert">{t.error} <button onClick={retry}>{t.retry}</button></div>
              : <p className="guide-status" role="status">{releases === null ? t.loading : releases.length ? t.guideChooseHint : t.guideWaiting}</p>}
            {(["ethereum", "hypercore"] as const).map((network) => (
              <div className="guide-group" key={network}>
                <h3>{networkNames[network]} <span>{network === "ethereum" ? t.guideHourly : t.hyperCadence}</span></h3>
                <ul>
                  {datasets.filter((d) => d.network === network).map((d) => (
                    <li key={d.id}>
                      <Link href={root + "data/?network=" + network + "&dataset=" + d.id}>
                        <span className="guide-name"><strong lang="en">{d.title}</strong>
                          {d.id === "logs" && <small>{d.priority[locale]}</small>}
                        </span>
                        <span>{d.summary[locale]}</span>
                        <span className="guide-count">
                          {!!releases?.length && fileCount(d.id)}
                          <ArrowRight size={16} aria-hidden="true" />
                        </span>
                      </Link>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
            <p>{t.guideL4} <Link href={root + "docs/#replay"}>{t.replayGuide}</Link></p>
          </section>
          <section id="browser">
            <h2>{t.guideBrowser}</h2>
            {!!releases?.length && <AccessNotice t={t}/>}
            <ol className="guide-steps">
              {[[t.guidePaid, t.guidePaidText], [t.guidePick, t.guidePickText], [t.guideInspect, t.guideInspectText], [t.guideSave, t.guideSaveText]].map(([title, text]) =>
                <li key={title}><h3>{title}</h3><p>{text}</p></li>)}
            </ol>
            <p>{t.guideMulti}</p>
            <Link className="text-link" href={root + "data/"}>{t.browse}</Link>
          </section>
          <Terminal releases={releases ?? []} locale={locale} />
          <section id="verify">
            <h2>{t.guideVerify}</h2>
            <p>{t.guideVerifyText}</p>
            {[
              ["macOS", "shasum -a 256 atlas.zip"],
              ["Linux", "sha256sum atlas.zip"],
              ["Windows PowerShell", "Get-FileHash -Algorithm SHA256 atlas.zip"],
            ].map(([os, command]) => <div key={os}><h3>{os}</h3><Command command={command} locale={locale} /></div>)}
            <p>{t.guideMismatch}</p>
            <h3>{t.guideExtract}</h3>
            <p>{t.guideExtractText}</p>
            <Command command="unzip atlas.zip -d atlas-data" locale={locale} />
            <p>{t.guideReadText}</p>
          </section>
          <section id="ethereum-check">
            <h2>{t.ethTutorial}</h2>
            <ol className="guide-steps">
              {[[t.ethStep1, t.ethCheck1], [t.ethStep2, t.ethCheck2], [t.ethStep3, t.ethCheck3]].map(([title, body]) =>
                <li key={title}><h3>{title}</h3><p>{body}</p></li>)}
            </ol>
            <Link className="text-link" href={root + "datasets/ethereum/receipts/"}>Transaction Receipts <ArrowRight size={16}/></Link>
          </section>
          <section id="catalog">
            <h2>{t.guideCatalog}</h2>
            <p>{t.guideIndexText}</p>
            <a className="text-link" href={catalogUrl}>{t.staticCatalog} · catalog.json</a>
            <p>{t.guideUrlText}</p>
            <pre><code>{"{path}/{fileName}\n{path}/manifest.json"}</code></pre>
            <p>{t.guideSize}</p>
            <p>{t.guideExample}</p>
            <Command command={listReceipts} locale={locale} />
          </section>
        </div>
      </div>
    </main>
  );
}
