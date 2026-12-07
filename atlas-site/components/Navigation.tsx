"use client";

import { useState } from "react";
import Link from "next/link";
import { Menu, X } from "lucide-react";

export function Wordmark() {
  return (
    <span className="wordmark">
      <span>Atlas</span>
      <small>Finance AI</small>
    </span>
  );
}

const links = [
  { href: "/#catalog", title: "資料範圍" },
  { href: "/#about", title: "關於 Atlas" },
  { href: "/docs/", title: "資料字典" },
];

export function Navigation() {
  const [open, setOpen] = useState(false);
  return (
    <header className="topbar">
      <div className="wrap nav-in">
        <Link className="brand-link" href="/" aria-label="Atlas Finance AI 首頁" onClick={() => setOpen(false)}>
          <Wordmark />
        </Link>
        <button
          className="nav-toggle"
          aria-label={open ? "收合導覽" : "展開導覽"}
          aria-expanded={open}
          aria-controls="main-nav"
          onClick={() => setOpen(!open)}
        >
          {open ? <X /> : <Menu />}
        </button>
        <nav id="main-nav" aria-label="主要導覽" className={open ? "nav-links open" : "nav-links"}>
          {links.map((link) => (
            <a key={link.href} href={link.href} onClick={() => setOpen(false)}>
              {link.title}
            </a>
          ))}
          <a className="nav-action" href="/data/" onClick={() => setOpen(false)}>
            下載目錄
          </a>
        </nav>
      </div>
    </header>
  );
}
