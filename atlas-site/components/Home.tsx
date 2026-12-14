import { ArrowRight } from "lucide-react";
import Image from "next/image";
import Link from "next/link";
import { basePath, labels, type Locale } from "@/lib/i18n";
import { CatalogProvider } from "@/lib/useCatalog";
import { Audience } from "./Audience";
import { HomeCatalog, HeroActions } from "./HomeCatalog";

export function Home({ locale }: { locale: Locale }) {
  const t = labels(locale);
  const root = basePath(locale);
  const facts = [[t.networks, "Ethereum · HyperCore"], [t.partitioning, t.frequency],
    [t.formats, "JSONL · RMP"], [t.checkType, "SHA-256"]];
  const challenges = [[t.fragmented, t.fragmentedBody], [t.reconstruct, t.reconstructBody], [t.reproducible, t.reproducibleBody]];
  const methods = [[t.collectionTitle, t.collectionText], [t.organisationTitle, t.organisationText],
    [t.integrityTitle, t.integrityBody], [t.deliveryTitle, t.deliveryBody]];
  const applications = [
    [t.researchBlock, t.questionBlock, t.researchBlockBody, "guide/#ethereum-check", t.ethTutorial],
    [t.researchMarket, t.questionMarket, t.researchMarketBody, "docs/#replay", t.l4Tutorial],
    [t.researchDefi, t.questionDefi, t.researchDefiBody, "datasets/ethereum/receipts/", "Transaction Receipts"],
  ];
  return (
    <main id="main">
      <CatalogProvider>
        <section className="hero wrap">
          <div className="hero-copy">
            <p className="eyebrow">{t.intro}</p>
            <h1>{t.headline}{locale === "en" && " "}<em>{t.accent}</em></h1>
            <p className="lead">{t.lead}</p>
            <HeroActions locale={locale} />
          </div>
          <div className="hero-visual">
            <Image unoptimized src="/images/atrium.webp" alt={t.atrium}
              width="1250" height="1360" fetchPriority="high" />
          </div>
        </section>
        <section className="fact-band" aria-labelledby="infrastructure">
          <div className="wrap"><h2 className="eyebrow" id="infrastructure">{t.infra}</h2></div>
          <dl className="wrap overview-band">{facts.map(([key, value]) =>
            <div key={key}><dt>{key}</dt><dd>{value}</dd></div>)}</dl>
        </section>
        <section className="wrap section split-section" id="challenge">
          <div><p className="eyebrow">{t.challenge}</p><h2>{t.challengeTitle}</h2></div>
          <div className="challenge-list">{challenges.map(([title, text]) =>
            <div key={title}><h3>{title}</h3><p>{text}</p></div>)}</div>
        </section>
        <section id="catalog" className="coverage-band">
          <div className="wrap section">
            <p className="eyebrow">{t.catalogLabel}</p><h2>{t.catalog}</h2>
            <HomeCatalog locale={locale} />
          </div>
        </section>
      </CatalogProvider>
      <section className="wrap section" id="research">
        <h2>{t.research}</h2>
        <div className="editorial-columns">{applications.map(([area, question, body, path, action]) =>
          <article key={area}><p className="eyebrow">{area}</p><h3>{question}</h3><p>{body}</p>
            <Link className="text-link" href={root + path}>{action}<ArrowRight size={16} /></Link>
          </article>)}</div>
      </section>
      <section id="quality" className="fact-band">
        <div className="wrap section split-section">
          <div><p className="eyebrow">{t.quality}</p><h2>{t.qualityHeading}</h2>
            <Link className="text-link" href={root + "docs/#delivery"}>{t.delivery}<ArrowRight size={16} /></Link>
          </div>
          <div className="method-grid">{methods.map(([title, body], i) =>
            <div key={title}><span>0{i + 1}</span><h3>{title}</h3><p>{body}</p></div>)}</div>
        </div>
      </section>
      <Audience locale={locale} />
      <section className="about" id="about">
        <div className="wrap section about-grid">
          <div className="about-image">
            <Image unoptimized src="/images/facade.webp" alt={t.facade} loading="lazy" width="1120" height="790" />
          </div>
          <div>
            <p className="eyebrow">{t.about}</p>
            <h2>{t.aboutTitle}</h2>
            <p>{t.mission}</p>
            <p>{t.teamText}</p>
            <Link className="button secondary" href={root + "about/"}>{t.aboutMore}<ArrowRight size={16} aria-hidden="true" /></Link>
          </div>
        </div>
      </section>
      <section className="developer-band">
        <div className="wrap developer-in">
          <div><h2>{t.useData}</h2><p>{t.readFirst}</p></div>
          <div className="actions"><Link className="button on-dark" href={root + "docs/"}>{t.readDocs}<ArrowRight size={16}/></Link>
            <Link className="text-link" href={root + "guide/"}>{t.guide}</Link></div>
        </div>
      </section>
    </main>
  );
}
