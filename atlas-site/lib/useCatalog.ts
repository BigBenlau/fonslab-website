"use client";

import { createContext, createElement, useContext, useEffect, useState, type ReactNode } from "react";
import { archiveBaseUrl, catalogUrl } from "./archive";
import { parseCatalog, type Release } from "./catalog";
import { useAccess } from "@/components/Account";
import { parseSummary, selectedParts, retainedParts, type Inventory } from "./inventory";
import datasets from "./datasets.json";

export type { Release } from "./catalog";
type CatalogState = {
  releases: Release[] | null; invalid: number; error: boolean; loading: boolean;
  pool?: Release[]; groups?: Inventory[]; updated?: string; total: number;
};
const empty: CatalogState = { releases: null, invalid: 0, error: false, loading: false, total:0 };
const Catalog = createContext<(CatalogState & { retry: () => void }) | null>(null);

type Target = {network:string; id:string};
export function CatalogProvider({ children, browse=false, fixed }: {
  children: ReactNode; browse?: boolean; fixed?: Target;
}) {
  const { user } = useAccess();
  const account = browse ? user?.accountId : undefined;
  const [state, setState] = useState(empty);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    let generation = 0;
    let summary: ReturnType<typeof parseSummary> | undefined;
    let pending: AbortController | undefined;
    // Keep one bounded view in memory. Public JSON may revalidate via ETag.
    // Authenticated requests and protected downloads never use this cache.
    let current = new Map<string, Release[]>();
    async function view() {
      if (!summary || controller.signal.aborted) return;
      const version = ++generation;
      pending?.abort();
      pending = new AbortController();
      const signal = AbortSignal.any([pending.signal, controller.signal, AbortSignal.timeout(30000)]);
      const {series: groups, invalid, updatedAt} = summary;
      const total = groups.reduce((n,g) => n+g.count,0);
      const common = {groups, updated:updatedAt ?? undefined, total, invalid, error:false, loading:false};
      if (!browse) {
        setState({...common, releases:groups.map(g => g.complete ?? g.latest)});
        return;
      }
      const query = new URLSearchParams(window.location.search);
      const visible = selectedParts(groups,query,fixed);
      let saved: string[] = [];
      try {
        if (account) saved = Array.from(new Map<string,string>(JSON.parse(
          sessionStorage.getItem("atlas-selection:"+account) ?? "[]")).keys());
      } catch { /* Continue without browser persistence. */ }
      const requested = new Map(visible.map(p => [p.sha256,p]));
      for (const part of retainedParts(groups,saved)) requested.set(part.sha256, part);
      const parts = [...requested.values()];
      const next = new Map<string, Release[]>();
      if (parts.some(p => !current.has(p.sha256))) setState(s => ({...s, loading:true}));
      try {
        // Limit concurrency when a researcher explicitly requests many months.
        let cursor = 0;
        async function worker() {
          while (cursor < parts.length) {
            const part = parts[cursor++];
            const cached = current.get(part.sha256);
            if (cached) { next.set(part.sha256,cached); continue; }
            const response = await fetch(archiveBaseUrl + part.path, {signal, cache:"no-cache"});
            if (!response.ok) throw Error("Missing index");
            const bytes = await response.arrayBuffer();
            const hash = await crypto.subtle.digest("SHA-256",bytes);
            const digest = Array.from(new Uint8Array(hash),v => v.toString(16).padStart(2,"0")).join("");
            if (digest !== part.sha256) throw Error("Index changed");
            const rows = JSON.parse(new TextDecoder().decode(bytes)).releases;
            if (!Array.isArray(rows) || rows.length !== part.count) throw Error("Incomplete index");
            next.set(part.sha256, rows);
          }
        }
        await Promise.all(Array.from({length:Math.min(4,parts.length)}, worker));
        if (version !== generation || controller.signal.aborted) return;
        const result = parseCatalog({formatVersion:1, releases:[...next.values()].flat()}, datasets);
        current = next;
        const paths = new Set(visible.flatMap(part => next.get(part.sha256)!.map(row => row.path)));
        setState({...common, pool:result.releases, releases:result.releases.filter(r=>paths.has(r.path)),
          invalid:invalid+result.invalid});
      } catch {
        if (version === generation && !controller.signal.aborted) setState({...empty,error:true});
      }
    }
    async function read() {
      const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(15000)]);
      try {
        const response = await fetch(archiveBaseUrl+"summary.json", {cache:"no-cache", signal});
        if (response.status === 404) {
          // Only older stores lack the summary. Never mask a broken index or
          // timeout by downloading the full annual catalog behind the scenes.
          const legacy = await fetch(catalogUrl, {cache:"no-cache", signal});
          if (!legacy.ok) throw Error("catalog");
          const result = parseCatalog(await legacy.json(), datasets);
          if (!signal.aborted) setState({...empty, ...result, total:result.releases.length});
        } else {
          if (!response.ok) throw Error("summary");
          summary = parseSummary(await response.json(), datasets);
          await view();
        }
      } catch {
        if (!controller.signal.aborted) setState({...empty, error:true});
      }
    }
    void read();
    const onChange = () => { if (browse) void view(); };
    window.addEventListener("atlas-filters", onChange);
    window.addEventListener("popstate", onChange);
    return () => {
      controller.abort();
      window.removeEventListener("atlas-filters", onChange);
      window.removeEventListener("popstate", onChange);
    };
  }, [attempt, browse, fixed, account]);
  function retry() {
    setState(empty);
    setAttempt(n => n + 1);
  }
  return createElement(Catalog.Provider, { value: { ...state, retry } }, children);
}

export function useCatalog() {
  const catalog = useContext(Catalog);
  if (!catalog) throw new Error("Missing CatalogProvider");
  return catalog;
}
