"use client";

import { useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Globe2, Menu, X } from "lucide-react";
import { basePath, labels, type Locale } from "@/lib/i18n";

export function Wordmark() {
  return (
    <span className="wordmark">
      <span>Atlas</span>
      <small>Finance AI</small>
    </span>
  );
}

export function FooterGuideLink({ locale }: { locale: Locale }) {
  const pathname = usePathname();
  const root = basePath(locale);
  if (pathname.replace(/\/$/, "") === root + "docs") return null;
  return <Link href={root + "guide/"}>{labels(locale).guide}</Link>;
}

export function Navigation({ locale }: { locale: Locale }) {
  const [open, setOpen] = useState(false);
  const pathname = usePathname();
  const root = basePath(locale);
  const t = labels(locale);
  const english = locale === "en";
  const alternate = basePath(english ? "zh" : "en") + pathname.slice(root.length);
  const links = [
    { href: root + "#catalog", title: t.range },
    { href: root + "about/", title: t.about },
    { href: root + "docs/", title: t.docs },
    { href: root + "guide/", title: t.guide },
  ];

  return (
    <header className="topbar">
      <div className="wrap nav-in">
        <Link className="brand-link" href={root} aria-label={t.home} onClick={() => setOpen(false)}>
          <Wordmark />
        </Link>
        <nav id="main-nav" aria-label={t.navigation} className={open ? "nav-links open" : "nav-links"}>
          {links.map((link) => (
            <Link key={link.href} href={link.href} onClick={() => setOpen(false)}>
              {link.title}
            </Link>
          ))}
          <Link className="nav-action" href={root + "data/"} onClick={() => setOpen(false)}>
            {t.downloads}
          </Link>
        </nav>
        <a
          className="language-switch"
          href={alternate}
          hrefLang={english ? "zh-Hant" : "en"}
          aria-label={t.switchLanguage}
          onClick={(event) => {
            event.currentTarget.href = alternate + window.location.search + window.location.hash;
          }}
        >
          <Globe2 size={16} aria-hidden="true" />
          <span lang={english ? "zh-Hant" : "en"}>{english ? "繁中" : "EN"}</span>
        </a>
        <button className="nav-toggle" aria-label={open ? t.toggleClose : t.toggleOpen}
          aria-expanded={open} aria-controls="main-nav" onClick={() => setOpen(!open)}>
          {open ? <X /> : <Menu />}
        </button>
      </div>
    </header>
  );
}
