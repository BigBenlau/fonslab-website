import { Suspense } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowRight, ArrowDown } from "lucide-react";
import datasets from "@/lib/datasets.json";
import { basePath, labels, networkNames, type Locale } from "@/lib/i18n";
import { CatalogProvider } from "@/lib/useCatalog";
import { Availability, DownloadCatalog } from "./DownloadCatalog";
import { localizedMetadata } from "./SiteLayout";

type Route = { network: string; dataset: string };
export type DatasetRoute = { params: Promise<Route> };

export function datasetParams() {
  return datasets.map(d => ({ network: d.network, dataset: d.id }));
}

function findDataset(route: Route) {
  return datasets.find(d => d.network === route.network && d.id === route.dataset) ?? notFound();
}

export function datasetMetadata(locale: Locale, route: Route) {
  const d = findDataset(route);
  return localizedMetadata(locale, "datasets/" + d.network + "/" + d.id + "/",
    d.title + " · " + labels(locale).range + " · Atlas Finance AI", d.summary[locale] + " " + d.storage[locale]);
}

export function DatasetPage({ locale, route }: { locale: Locale; route: Route }) {
  const t = labels(locale);
  const d = findDataset(route);
  const root = basePath(locale);
  const snapshot = d.id === "abci-state";
  const eth = d.network === "ethereum";
  const full = root + "data/?network=" + d.network + "&dataset=" + d.id;
  const links = [["overview", t.overview], ["coverage",t.bounds], ["schema",t.schema], ["sample",t.sample],
    ["downloads",t.downloads], ["checks",t.checks], ["related",t.related], ["citation",t.citation]];
  return <main className="wrap dataset-page" id="main">
    <CatalogProvider browse fixed={d}>
      <header className="page-intro">
        <p className="eyebrow"><Link href={root + "#catalog"}>{t.range}</Link> / {eth ? networkNames.ethereum : networkNames.hypercore}</p>
        <h1 lang="en">{d.title}</h1>
        <p className="dataset-intro">{d.summary[locale]}</p>
        <div className="actions">
          <a className="button primary" href="#downloads">{t.viewFiles}<ArrowDown size={16}/></a>
          <span>{snapshot ? t.byHeight : t.guideHourly} · {snapshot ? "RMP" : "JSONL"} · ZIP</span>
          {d.id === "logs" && <span className="priority">{d.priority[locale]}</span>}
        </div>
      </header>
      <nav className="section-links" aria-label={t.chapters}>{links.map(([id, title]) =>
        <a key={id} href={"#" + id}>{title}</a>)}</nav>
      <div className="detail-pair">
        <section id="overview"><h2>{t.overview}</h2><p>{d.unit[locale]}</p><p>{d.key[locale]}</p></section>
        <section id="coverage"><h2>{t.bounds}</h2><p>{d.storage[locale]}</p><Availability locale={locale} dataset={d}/></section>
      </div>
      <section className="dataset-chapter" id="schema">
        <h2>{t.schema}</h2>
        <p>{d.fields[locale]}</p>
        <table className="schema-table"><thead><tr><th>{t.fields}</th><th>{t.fieldType}</th><th>{t.meaning}</th></tr></thead>
          <tbody>{d.schema.map(row => <tr key={row.field}><th scope="row"><code>{row.field}</code></th>
            <td><code>{row.type}</code></td><td>{row.description[locale]}</td></tr>)}</tbody>
        </table>
      </section>
      <section id="sample" className="dataset-chapter">
        <h2>{t.sample}</h2><p>{t.sampleNotice} {snapshot && t.snapshotSample}</p>
        <pre tabIndex={0}><code>{JSON.stringify(d.example, null, snapshot ? 2 : 0)}</code></pre>
      </section>
      <section className="dataset-chapter" id="downloads">
        <div className="chapter-heading"><h2>{t.downloads}</h2><Link className="text-link" href={full}>{t.showFull}<ArrowRight size={16}/></Link></div>
        <Suspense fallback={<p>{t.loading}</p>}><DownloadCatalog locale={locale} fixed={d}/></Suspense>
      </section>
      <div className="detail-pair">
        <section id="checks"><h2>{t.checks}</h2><p>{snapshot ? t.snapshotValidation : t.packageValidation}</p>
          <p><strong>{t.check}</strong></p><p>{d.check[locale]}</p>
          <Link className="text-link" href={root + (eth ? "guide/#ethereum-check" : "docs/#replay")}>
            {eth ? t.ethTutorial : t.l4Tutorial}<ArrowRight size={16}/></Link>
        </section>
        <section id="related"><h2>{t.related}</h2>
          <ul className="dataset-links">{datasets.filter(item => item.network === d.network && item.id !== d.id).map(item =>
            <li key={item.id}><Link lang="en" href={root + "datasets/" + item.network + "/" + item.id + "/"}>
              {item.title}<ArrowRight size={16}/></Link></li>)}</ul>
        </section>
      </div>
      <section className="dataset-chapter" id="citation"><h2>{t.citation}</h2><p>{t.citeBody}</p>
        <Link className="text-link" href={root + "guide/#verify"}>{t.guideVerify}<ArrowRight size={16}/></Link>
      </section>
    </CatalogProvider>
  </main>;
}
