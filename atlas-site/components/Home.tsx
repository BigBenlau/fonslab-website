import { ArrowRight, BookOpen, Database, Files, FileCheck2 } from "lucide-react";
import Image from "next/image";
import Link from "next/link";
import { basePath, labels, type Locale } from "@/lib/i18n";
import { HomeCatalog } from "./HomeCatalog";

export function Home({ locale }: { locale: Locale }) {
  const t = labels(locale);
  const root = basePath(locale);
  const infrastructure = [
    { icon: Database, title: t.collectionTitle, text: t.collectionText },
    { icon: Files, title: t.organisationTitle, text: t.organisationText },
    { icon: FileCheck2, title: t.integrityTitle, text: t.integrityBody },
  ];
  const applications = [
    [t.researchBlock, t.researchBlockBody],
    [t.researchMarket, t.researchMarketBody],
    [t.researchDefi, t.researchDefiBody],
  ];
  return (
    <main id="main">
      <section className="hero wrap">
        <div className="hero-copy">
          <p className="eyebrow">{t.intro}</p>
          <h1>{t.headline}{locale === "en" && " "}<em>{t.accent}</em></h1>
          <p className="lead">{t.lead}</p>
          <div className="actions">
            <Link className="button primary" href={root + "data/"}>{t.browse}</Link>
            <Link className="text-link" href={root + "about/"}>{t.meet}</Link>
          </div>
        </div>
        <div className="hero-visual">
          <Image unoptimized src="/images/atrium.webp" alt={t.atrium}
            width="1250" height="1360" fetchPriority="high" />
        </div>
      </section>
      <section className="fact-band" aria-label={t.infra}>
        <div className="wrap infra-grid">
          {infrastructure.map(({ icon: Icon, title, text }) => (
            <div key={title}>
              <h2><Icon size={21} strokeWidth={1.5} aria-hidden="true" />{title}</h2>
              <p>{text}</p>
            </div>
          ))}
        </div>
      </section>
      <section className="section wrap" id="catalog">
        <div className="section-intro">
          <div>
            <p className="eyebrow">{t.catalogLabel}</p>
            <h2>{t.catalog}</h2>
          </div>
          <p>{t.select}</p>
        </div>
        <HomeCatalog locale={locale} />
      </section>
      <section className="wrap editorial-section" id="research">
        <h2>{t.research}</h2>
        <div className="editorial-columns">
          {applications.map(([title, text]) => (
            <div key={title}><h3>{title}</h3><p>{text}</p></div>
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
            <p>{t.teamText}</p>
            <Link className="button secondary" href={root + "about/"}>{t.aboutMore}<ArrowRight size={16} aria-hidden="true" /></Link>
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
