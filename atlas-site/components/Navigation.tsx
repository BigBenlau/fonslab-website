"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Check, ChevronDown, Globe2, Menu, X } from "lucide-react";
import { basePath, labels, localeCodes, locales, type Locale } from "@/lib/i18n";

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
  const languageMenu = useRef<HTMLDetailsElement>(null);
  const [suffix, setSuffix] = useState("");
  const route = pathname.slice(root.length);

  useEffect(() => {
    const menu = languageMenu.current!;
    function closeOutside(event: Event) {
      if (menu.open && !menu.contains(event.target as Node)) menu.open = false;
    }
    document.addEventListener("pointerdown", closeOutside);
    document.addEventListener("focusin", closeOutside);
    return () => {
      document.removeEventListener("pointerdown", closeOutside);
      document.removeEventListener("focusin", closeOutside);
    };
  }, []);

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
        <details
          ref={languageMenu}
          className="language-switch"
          onToggle={({ currentTarget }) => {
            if (currentTarget.open) {
              setOpen(false);
              // Download filters can change without a page navigation.
              setSuffix(window.location.search + window.location.hash);
            }
          }}
          onKeyDown={(event) => {
            if (event.key === "Escape" && event.currentTarget.open) {
              event.currentTarget.open = false;
              event.currentTarget.querySelector("summary")?.focus();
            }
          }}
        >
          <summary aria-label={t.switchLanguage + " · " + locales[locale].name}>
            <Globe2 size={16} aria-hidden="true" />
            {locales[locale].short}
            <ChevronDown size={14} aria-hidden="true" />
          </summary>
          <ul>
            {localeCodes.map((code) => {
              const option = locales[code];
              const current = code === locale;
              return (
                <li key={code}>
                  <a href={option.path + route + suffix} hrefLang={option.lang} lang={option.lang}
                    aria-current={current ? "page" : undefined}
                    onClick={(event) => {
                      if (current) {
                        event.preventDefault();
                        languageMenu.current!.querySelector("summary")?.focus();
                      }
                      languageMenu.current!.open = false;
                    }}>
                    {option.name}
                    {current && <Check size={16} aria-hidden="true" />}
                  </a>
                </li>
              );
            })}
          </ul>
        </details>
        <button className="nav-toggle" aria-label={open ? t.toggleClose : t.toggleOpen}
          aria-expanded={open} aria-controls="main-nav" onClick={() => setOpen(!open)}>
          {open ? <X /> : <Menu />}
        </button>
      </div>
    </header>
  );
}
