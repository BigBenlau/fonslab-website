"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useAccess } from "./Account";
import { usePathname } from "next/navigation";
import { Check, ChevronDown, Globe2, Menu, UserRound, X } from "lucide-react";
import { basePath, labels, localeCodes, locales, type Locale } from "@/lib/i18n";

export function Wordmark() {
  return <span className="wordmark"><span>Atlas</span><small>Finance AI</small></span>;
}

export function FooterGuideLink({ locale }: { locale: Locale }) {
  const pathname = usePathname();
  const root = basePath(locale);
  if (pathname.replace(/\/$/, "") === root + "docs") return null;
  return <Link href={root + "guide/"}>{labels(locale).guide}</Link>;
}

export function Navigation({ locale }: { locale: Locale }) {
  const access = useAccess();
  const [open, setOpen] = useState(false);
  const [suffix, setSuffix] = useState("");
  const bar = useRef<HTMLElement>(null);
  const root = basePath(locale);
  const route = usePathname().slice(root.length);
  const t = labels(locale);
  const guides = [
    ["docs/", t.docs], ["guide/", t.guide],
    ["guide/#ethereum-check", t.ethTutorial], ["docs/#replay", t.l4Tutorial],
  ];

  function close() {
    setOpen(false);
    bar.current?.querySelectorAll("details").forEach(menu => { menu.open = false; });
  }
  useEffect(() => {
    const header = bar.current!;
    function outside(event: Event) {
      if (!header.contains(event.target as Node)) setOpen(false);
      header.querySelectorAll("details[open]").forEach(menu => {
        if (!menu.contains(event.target as Node)) menu.removeAttribute("open");
      });
    }
    // A pointer click on a WebKit button may leave focus on the body.
    // Listen at the document so Escape also dismisses a touch-opened menu.
    function escape(event: KeyboardEvent) {
      if (event.key !== "Escape" || document.querySelector("dialog[open]")) return;
      const expanded = header.querySelector("details[open]");
      if (expanded) {
        expanded.removeAttribute("open");
        expanded.querySelector("summary")?.focus();
      } else if (header.querySelector(".nav-links.open")) {
        close();
        header.querySelector<HTMLButtonElement>(".nav-toggle")?.focus();
      }
    }
    document.addEventListener("keydown", escape);
    document.addEventListener("pointerdown", outside);
    document.addEventListener("focusin", outside);
    return () => {
      document.removeEventListener("keydown", escape);
      document.removeEventListener("pointerdown", outside);
      document.removeEventListener("focusin", outside);
    };
  }, []);
  return (
    <header className="topbar" ref={bar}>
      <div className="wrap nav-in">
        <Link className="brand-link" href={root} aria-label={t.home} onClick={close}><Wordmark /></Link>
        <nav id="main-nav" aria-label={t.navigation} className={open ? "nav-links open" : "nav-links"}>
          <Link href={root + "#catalog"} onClick={close}>{t.range}</Link>
          <details className="guides-menu">
            <summary>{t.guides}<ChevronDown size={15} aria-hidden="true" /></summary>
            <ul>{guides.map(([path, title]) =>
              <li key={path}><Link href={root + path} onClick={close}>{title}</Link></li>)}</ul>
          </details>
          <Link href={root + "about/"} onClick={close}>{t.about}</Link>
          <Link className="nav-action" href={root + "data/"} onClick={close}>{t.downloads}</Link>
          <button className="nav-member" aria-haspopup="dialog" onClick={() => { close(); access.open(); }}>
            <UserRound size={16} aria-hidden="true"/>{access.user ? t.member : t.signIn}
          </button>
        </nav>
        <details className="language-switch" onToggle={({ currentTarget }) => {
          if (currentTarget.open) {
            setOpen(false);
            setSuffix(window.location.search + window.location.hash);
          }
        }}>
          <summary aria-label={t.switchLanguage + " · " + locales[locale].name}>
            <Globe2 size={16} aria-hidden="true" />{locales[locale].short}<ChevronDown size={14} aria-hidden="true" />
          </summary>
          <ul>{localeCodes.map(code => {
            const option = locales[code];
            const current = code === locale;
            return <li key={code}><a href={option.path + route + suffix} hrefLang={option.lang} lang={option.lang}
              aria-current={current ? "page" : undefined} onClick={event => {
                if (current) {
                  event.preventDefault();
                  event.currentTarget.closest("details")?.querySelector("summary")?.focus();
                } else {
                  event.currentTarget.href = option.path + route + window.location.search + window.location.hash;
                }
                close();
              }}>
              {option.name}{current && <Check size={16} aria-hidden="true" />}
            </a></li>;
          })}</ul>
        </details>
        <button className="nav-toggle" aria-label={open ? t.toggleClose : t.toggleOpen}
          aria-expanded={open} aria-controls="main-nav" onClick={event => {
            setOpen(!open);
            if (!open && event.detail === 0) {
              requestAnimationFrame(() => bar.current?.querySelector<HTMLAnchorElement>("#main-nav a")?.focus());
            }
          }}>
          {open ? <X /> : <Menu />}
        </button>
      </div>
    </header>
  );
}
