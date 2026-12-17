import { publicOrigin, preview } from "@/lib/site";
import { SupportLinks } from "./SupportLinks";
import type { Metadata } from "next";
import Link from "next/link";
import { FooterGuideLink, Navigation, Wordmark } from "./Navigation";
import { basePath, labels, locales, type Locale } from "@/lib/i18n";
import "@/app/globals.css";
import "@/app/archive.css";
import "@/app/account.css";
import { AccountProvider } from "./Account";

export function pageMetadata(locale: Locale, page: "home" | "about" | "docs" | "data" | "guide"): Metadata {
  const t = labels(locale);
  const suffix = page === "home" ? "" : page + "/";
  const meta = {
    home: [t.siteTitle, t.description],
    about: [t.about + " · Atlas Finance AI", t.aboutMeta],
    guide: [t.guide + " · Atlas Finance AI", t.guideIntro],
    docs: [t.docs + " · Atlas Finance AI", t.docsMeta],
    data: [t.downloadTitle + " · Atlas Finance AI", t.downloadIntro],
  };
  const [title, description] = meta[page];
  return localizedMetadata(locale, suffix, title, description);
}

export function localizedMetadata(locale: Locale, suffix: string, title: string, description: string): Metadata {
  const canonical = publicOrigin + basePath(locale) + suffix;
  return {
    robots: preview ? {index:false, follow:false} : undefined,
    openGraph: { title, description, url:canonical, siteName:"Atlas Finance AI", type: "website", locale: locale === "zh" ? "zh_TW" : "en_US" },
    title,
    description,
    icons: { icon: "/favicon.svg" },
    alternates: {
      canonical,
      languages: {
        ...Object.fromEntries(Object.values(locales).map(({ lang, path }) => [lang, publicOrigin + path + suffix])),
        "x-default": publicOrigin + basePath("en") + suffix,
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
        <AccountProvider locale={locale}>
          <Navigation locale={locale} />
          {children}
        </AccountProvider>
        <footer className="footer">
          <div className="wrap footer-in">
            <Link className="brand-link" href={root} aria-label={t.home}><Wordmark /></Link>
            <span>{t.tagline}</span>
            <Link href={root + "docs/"}>{t.docs}</Link>
            <FooterGuideLink locale={locale} />
            <Link href={root + "about/"}>{t.about}</Link>
            <SupportLinks t={t}/>
          </div>
        </footer>
      </body>
    </html>
  );
}
