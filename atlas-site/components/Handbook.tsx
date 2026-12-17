import { ReplayLesson } from "./ReplayLesson";
import Link from "next/link";
import datasets from "@/lib/datasets.json";
import { basePath, labels, networkNames, type Locale } from "@/lib/i18n";

export function Handbook({ locale }: { locale: Locale }) {
  const root = basePath(locale);
  const t = labels(locale);
  const networks = [
    { id: "ethereum", name: networkNames.ethereum, guide: t.ethGuide, spec: t.ethSpec,
      url: "https://github.com/ethereum/execution-apis/tree/main/src/schemas" },
    { id: "hypercore", name: networkNames.hypercore, guide: t.hlGuide, spec: t.hlSpec,
      url: "https://hyperliquid.gitbook.io/hyperliquid-docs/for-developers/nodes/l1-data-schemas" },
  ];
  return (
    <main id="main" className="wrap docs">
      <header className="page-intro">
        <p className="eyebrow">{t.handbook}</p>
        <h1>{t.docs}</h1>
        <p>{t.docsLead} <Link className="text-link" href={root + "data/"}>{t.downloads}</Link>{locale === "zh" ? "。" : "."}</p>
      </header>
      <div className="docs-grid">
        <nav className="docs-nav" aria-label={t.chapters}>
          {networks.map((network) => <a key={network.id} href={"#" + network.id}>{network.name}</a>)}
          <a href="#replay">{t.replay}</a>
          <a href="#delivery">{t.delivery}</a>
        </nav>
        <div className="docs-body">
          {networks.map((network) => (
            <section className="doc-datasets" key={network.id} id={network.id}>
              <h2>{network.name}</h2>
              <p>{network.guide} <a href={network.url}>{network.spec}</a>
                {network.id === "hypercore" && <> · <a href="https://github.com/hyperliquid-dex/node">{t.node}</a></>}
              </p>
              {datasets.filter((d) => d.network === network.id).map((d) => (
                <article id={network.id + "-" + d.id} key={d.id}>
                  <div><h3 lang="en">{d.title}</h3><span className="priority">{d.priority[locale]}</span></div>
                  <p>{d.unit[locale]}</p>
                  <dl>
                    <div><dt>{t.fields}</dt><dd>{d.fields[locale]}</dd></div>
                    <div><dt>{t.identity}</dt><dd>{d.key[locale]}</dd></div>
                    <div><dt>{t.storage}</dt><dd>{d.storage[locale]}</dd></div>
                    <div><dt>{t.check}</dt><dd>{d.check[locale]}</dd></div>
                  </dl>
                  <Link className="text-link" href={root + "datasets/" + d.network + "/" + d.id + "/"}>{t.dataDetails}</Link>
                  {" · "}<Link className="text-link" href={root + "data/?network=" + d.network + "&dataset=" + d.id}>
                    {t.seeFiles}
                  </Link>
                </article>
              ))}
            </section>
          ))}
          <section id="replay">
            <h2 id="sequence">{t.replay}</h2>
            <ReplayLesson locale={locale}/>
            <h3>{t.checkpoint}</h3>
            <p>{t.start}</p>
            <pre><code>hl-node --chain Mainnet compute-l4-snapshots state.rmp book.json</code></pre>
            <Link className="text-link" href={root + "data/?network=hypercore&dataset=abci-state"}>{t.findSnapshot}</Link>
            <h3>{t.events}</h3>
            <p>{t.apply}</p>
            <h3>{t.verify}</h3>
            <p>{t.reconcile}</p>
            <Link className="text-link" href={root + "data/?network=hypercore"}>{t.browse}</Link>
          </section>
          <section id="delivery">
            <h2>{t.delivery}</h2>
            <dl className="docs-details">
              <div><dt>{t.formatTitle}</dt><dd>{t.formatText}</dd></div>
              <div><dt>{t.bounds}</dt><dd>{t.boundsText}</dd></div>
              <div><dt>{t.fileChecks}</dt><dd>{t.packageValidation}</dd></div>
              <div><dt>{t.sourceReview}</dt><dd>{t.sourceReviewText}</dd></div>
              <div><dt>{t.integrity}</dt><dd>{t.integrityText}</dd></div>
            </dl>
          </section>
        </div>
      </div>
    </main>
  );
}
