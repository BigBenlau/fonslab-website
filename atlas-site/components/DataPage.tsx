import { CatalogProvider } from "@/lib/useCatalog";
import { Suspense } from "react";
import Link from "next/link";
import { DownloadCatalog } from "./DownloadCatalog";
import { catalogUrl } from "@/lib/archive";
import { basePath, labels, type Locale } from "@/lib/i18n";

export function DataPage({ locale }: { locale: Locale }) {
  const t = labels(locale);
  return (
    <main id="main" className="wrap workspace-page">
      <header className="page-intro">
        <p className="eyebrow">{t.archive}</p>
        <h1>{t.downloadTitle}</h1>
        <p>{t.downloadIntro} <Link className="text-link" href={basePath(locale) + "guide/"}>{t.guide}</Link> · <Link className="text-link" href={basePath(locale) + "docs/#replay"}>{t.replayGuide}</Link></p>
      </header>
      <CatalogProvider browse><Suspense fallback={<p className="catalog-state">{t.loading}</p>}>
        <DownloadCatalog locale={locale} />
      </Suspense></CatalogProvider>
      <noscript><p><a className="text-link" href={catalogUrl}>{t.staticCatalog}</a></p></noscript>
    </main>
  );
}
