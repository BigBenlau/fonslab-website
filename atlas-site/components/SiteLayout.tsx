import type { Metadata } from "next";
import Link from "next/link";
import { FooterGuideLink, Navigation, Wordmark } from "./Navigation";
import { basePath, labels, locales, type Locale } from "@/lib/i18n";
import "@/app/globals.css";

export function pageMetadata(locale: Locale, page: "home" | "about" | "docs" | "data" | "guide"): Metadata {
  const t = labels(locale);
  const suffix = page === "home" ? "" : page + "/";
  const meta = {
    home: [t.siteTitle, t.description],
    about: [t.about + " · Atlas Finance AI", t.aboutMeta],
    guide: [t.guide + " · Atlas Finance AI", t.guideIntro],
    docs: [t.docs + " · Atlas Finance AI", t.description],
    data: [t.downloadTitle + " · Atlas Finance AI", t.downloadIntro],
  };
  const [title, description] = meta[page];
  return {
    title,
    description,
    icons: { icon: "/favicon.svg" },
    alternates: {
      languages: {
        ...Object.fromEntries(Object.values(locales).map(({ lang, path }) => [lang, path + suffix])),
        "x-default": basePath("en") + suffix,
      },
    },
  };
}

export function SiteLayout({ locale, children }: { locale: Locale; children: React.ReactNode }) {
  const t = labels(locale);
  const root = basePath(locale);
  return (
    <html lang={locales[locale].lang}>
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
            <Link href={root + "about/"}>{t.about}</Link>
          </div>
        </footer>
      </body>
    </html>
  );
}
