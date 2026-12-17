"use client";

import Link from "next/link";
import { ArrowRight, ArrowUpRight } from "lucide-react";
import datasets from "@/lib/datasets.json";
import { basePath, labels, networkNames, type Locale } from "@/lib/i18n";
import { useCatalog } from "@/lib/useCatalog";

export function HeroActions({ locale }: { locale: Locale }) {
  const root = basePath(locale);
  const t = labels(locale);
  const { releases, invalid, error, retry, total } = useCatalog();
  const count = releases ? total : undefined;
  return <>
    <div className="actions">
      <Link className="button primary" href={count ? "#catalog" : root + "docs/"}>
        {count ? t.explore : t.specs}<ArrowRight size={17} />
      </Link>
      <Link className="text-link" href={root + "about/"}>{t.meet}</Link>
    </div>
    <div className="home-availability" role={error ? "alert" : "status"}>
      {error ? <>{t.statusError} <button className="text-link" onClick={retry}>{t.retry}</button></>
        : count === undefined ? t.loading : count === 0 ? t.empty : count === 1 ? t.statusSingle : t.statusCounts.replace("{count}", String(count))}
      {invalid > 0 && <p className="warning">{t.invalidEntries.replace("{count}", String(invalid))}</p>}
    </div>
  </>;
}

export function HomeCatalog({ locale }: { locale: Locale }) {
  const root = basePath(locale);
  const t = labels(locale);
  const { releases, error, groups } = useCatalog();
  return <div className="collection-grid">
    {(["ethereum", "hypercore"] as const).map(network => {
      const files = releases?.filter(r => r.network === network) ?? [];
      const inventory = groups?.filter(g => g.network === network);
      const gaps = inventory?.reduce((n,g) => n+g.partial,0) ?? files.filter(r => r.gaps.length).length;
      const missing = inventory?.reduce((n,g) => n+g.missing,0) ?? 0;
      const latest = inventory?.map(g => g.end).sort().at(-1);
      const n = inventory?.reduce((n,g) => n+g.count,0) ?? files.length;
      const count = n === 1 ? t.statusSingle : t.statusCounts.replace("{count}", String(n));
      const eth = network === "ethereum";
      return <article key={network} className="collection">
        <h3 lang="en">{networkNames[network]}</h3>
        <p>{eth ? t.ethText : t.hlText}</p>
        <div className="collection-label">{eth ? t.guideHourly : t.hyperCadence}</div>
        <ul className="dataset-links" aria-label={t.dataDetails}>{datasets.filter(d => d.network === network).map(d =>
          <li key={d.id}>
            <Link href={root + "datasets/" + network + "/" + d.id + "/"}>
              <span className="sr-only">{t.dataDetails} </span><span lang="en">{d.title}</span>
              {d.id === "logs" && <small>{d.priority[locale]}</small>}
              <ArrowUpRight size={18} aria-hidden="true" />
            </Link>
          </li>)}
        </ul>
        <div className="network-files">
          {error ? t.statusError : releases === null ? t.loading : files.length ?
            <Link className="text-link" href={root + "data/?network=" + network}>{count}<ArrowRight size={15}/></Link>
            : releases.length ? t.statusNone : t.empty}
          {latest && <span>{t.latestBoundary} · {latest.slice(0,16).replace("T"," ")} UTC</span>}
          {!!missing && <span className="warning">{t.missingHours} {missing}</span>}
          {!!gaps && <span className="warning">{t.statusGaps.replace("{count}", String(gaps))}</span>}
        </div>
        <Link className="text-link network-details" href={root + "docs/#" + network}>
          {t.dataDetails}<ArrowRight size={16} aria-hidden="true"/>
        </Link>
      </article>;
    })}
  </div>;
}
