"use client";

import Link from "next/link";
import { ArrowRight, Database, Layers } from "lucide-react";
import datasets from "@/lib/datasets.json";
import { basePath, labels, type Locale } from "@/lib/i18n";
import { useCatalog } from "@/lib/useCatalog";

export function HomeCatalog({ locale }: { locale: Locale }) {
  const root = basePath(locale);
  const t = labels(locale);
  const { releases, error, retry } = useCatalog();
  const collections = [
    { id: "ethereum", name: "Ethereum", layer: "Mainnet", icon: Database, label: t.ethLabel, text: t.ethText, cadence: t.guideDaily },
    { id: "hypercore", name: "Hyperliquid", layer: "HyperCore", icon: Layers, label: t.hlLabel, text: t.hlText, cadence: t.guideHourly },
  ];
  return (
    <>
      <div className="collection-grid">
        {collections.map(({ id, name, layer, icon: Icon, label, text, cadence }) => {
          const files = releases?.filter((r) => r.network === id) ?? [];
          const gaps = files.filter((r) => r.coverage === "partial" || r.gaps.length).length;
          const count = files.length === 1 ? t.statusSingle : t.statusCounts.replace("{count}", String(files.length));
          return (
            <article key={id} className="collection">
              <div className="collection-label"><Icon size={21} strokeWidth={1.5} aria-hidden="true" />{label}<span>{cadence}</span></div>
              <h3 lang="en">{name} <i>{layer}</i></h3>
              <p>{text}</p>
              <ul className="dataset-links">
                {datasets.filter((item) => item.network === id).map((item) => (
                  <li key={item.id}>
                    <Link lang="en" href={root + "docs/#" + id + "-" + item.id}>{item.title}</Link>
                    {item.id === "logs" && <small>{item.priority[locale]}</small>}
                  </li>
                ))}
              </ul>
              {releases && releases.length > 0 && <div className="network-files" role="status">
                {files.length ? <Link className="text-link" href={root + "data/?network=" + id}>
                  {count}<ArrowRight size={15} aria-hidden="true" />
                </Link> : t.statusNone}
                {gaps > 0 && <span>{t.statusGaps.replace("{count}", String(gaps))}</span>}
              </div>}
            </article>
          );
        })}
      </div>
      {error ? <div className="home-availability" role="alert">
        {t.statusError}<button type="button" className="text-link" onClick={retry}>{t.retry}</button>
      </div> : !releases?.length && <div className="home-availability" role="status">
        {releases === null ? t.loading : t.empty}
      </div>}
    </>
  );
}
