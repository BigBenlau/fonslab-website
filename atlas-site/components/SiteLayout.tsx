import type { Metadata } from "next";
import Link from "next/link";
import { FooterGuideLink, Navigation, Wordmark } from "./Navigation";
import { basePath, labels, type Locale } from "@/lib/i18n";
import "@/app/globals.css";

export function pageMetadata(locale: Locale, page: "home" | "docs" | "data" | "guide"): Metadata {
  const t = labels(locale);
  const suffix = page === "home" ? "" : page + "/";
  const title = page === "guide" ? t.guide : page === "docs" ? t.docs : t.downloadTitle;
  return {
    title: page === "home" ? t.siteTitle : title + " · Atlas Finance AI",
    description: page === "guide" ? t.guideIntro : page === "data" ? t.downloadIntro : t.description,
    icons: { icon: "/favicon.svg" },
    alternates: { languages: { en: "/" + suffix, "zh-Hant": "/zh/" + suffix, "x-default": "/" + suffix } },
  };
}

export function SiteLayout({ locale, children }: { locale: Locale; children: React.ReactNode }) {
  const t = labels(locale);
  const root = basePath(locale);
  return (
    <html lang={locale === "zh" ? "zh-Hant" : "en"}>
      <body>
        <a className="skip" href="#main">{t.skip}</a>
        <Navigation locale={locale} />
        {children}
        <footer className="footer">
          <div className="wrap footer-in">
            <Link className="brand-link" href={root} aria-label={t.home}><Wordmark /></Link>
            <span>{t.tagline}</span>
            <Link href={root + "docs/"}>{t.docs}</Link>
            <FooterGuideLink locale={locale} />
            <Link href={root + "#about"}>{t.about}</Link>
          </div>
        </footer>
      </body>
    </html>
  );
}
