import { BookOpen, Database, Layers } from "lucide-react";
import Image from "next/image";
import Link from "next/link";
import datasets from "@/lib/datasets.json";
import { basePath, labels, type Locale } from "@/lib/i18n";

export function Home({ locale }: { locale: Locale }) {
  const t = labels(locale);
  const root = basePath(locale);
  const collections = [
    { id: "ethereum", name: "Ethereum", layer: "Mainnet", icon: Database, label: t.ethLabel, text: t.ethText },
    { id: "hypercore", name: "Hyperliquid", layer: "HyperCore", icon: Layers, label: t.hlLabel, text: t.hlText },
  ];
  return (
    <main id="main">
      <section className="hero wrap">
        <div className="hero-copy">
          <p className="eyebrow">{t.intro}</p>
          <h1>{t.headline} <br /><em>{t.accent}</em></h1>
          <p className="lead">{t.lead}</p>
          <div className="actions">
            <Link className="button primary" href={root + "data/"}>{t.browse}</Link>
            <Link className="text-link" href="#about">{t.meet}</Link>
          </div>
        </div>
        <div className="hero-visual">
          <Image unoptimized src="/images/atrium.webp" alt={t.atrium}
            width="1250" height="1360" fetchPriority="high" />
        </div>
      </section>
      <div className="fact-band">
        <dl className="facts wrap">
          <div><dt>{t.coverage}</dt><dd>Ethereum · HyperCore</dd></div>
          <div><dt>{t.formats}</dt><dd>ZIP · JSONL / .rmp</dd></div>
          <div><dt>{t.access}</dt><dd>{t.partitions}</dd></div>
        </dl>
      </div>
      <section className="section wrap" id="catalog">
        <div className="section-intro">
          <div>
            <p className="eyebrow">{t.catalogLabel}</p>
            <h2>{t.catalog}</h2>
          </div>
          <p>{t.select}</p>
        </div>
        <div className="collection-grid">
          {collections.map(({ id, name, layer, icon: Icon, label, text }) => (
            <article key={id} className="collection">
              <div className="collection-label"><Icon size={22} strokeWidth={1.5} /><span>{label}</span></div>
              <h3>{name} <i>{layer}</i></h3>
              <p>{text}</p>
              <ul className="dataset-links">
                {datasets.filter((item) => item.network === id).map((item) => (
                  <li key={item.id}><Link lang="en" href={root + "docs/#" + id + "-" + item.id}>{item.title}</Link></li>
                ))}
              </ul>
            </article>
          ))}
        </div>
      </section>
      <section className="about" id="about">
        <div className="wrap section about-grid">
          <div className="about-image">
            <Image unoptimized src="/images/facade.webp" alt={t.facade} loading="lazy" width="1120" height="790" />
          </div>
          <div>
            <p className="eyebrow">{t.about}</p>
            <h2>{t.aboutTitle}</h2>
            <p>{t.mission}</p>
            <h3>{t.research}</h3>
            <p>{t.researchText}</p>
            <h3>{t.team}</h3>
            <p>{t.teamText}</p>
          </div>
        </div>
      </section>
      <section className="developer-band">
        <div className="wrap developer-in">
          <div>
            <p className="eyebrow light">{t.handbook}</p>
            <h2>{t.useData}</h2>
            <p>{t.readFirst}</p>
          </div>
          <Link className="button on-dark" href={root + "docs/"}>
            <BookOpen size={18} aria-hidden="true" />{t.readDocs}
          </Link>
        </div>
      </section>
    </main>
  );
}
