"use client";

import { createContext, createElement, useContext, useEffect, useState, type ReactNode } from "react";
import { catalogUrl } from "./archive";
import { parseCatalog, type Release } from "./catalog";
import datasets from "./datasets.json";

export type { Release } from "./catalog";

type CatalogState = { releases: Release[] | null; invalid: number; error: boolean };
const empty: CatalogState = { releases: null, invalid: 0, error: false };
const Catalog = createContext<(CatalogState & { retry: () => void }) | null>(null);

export function CatalogProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState(empty);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    async function read() {
      try {
        const response = await fetch(catalogUrl, { cache: "no-store", signal: controller.signal });
        if (!response.ok) throw new Error("catalog");
        const catalog = parseCatalog(await response.json(), datasets);
        if (!controller.signal.aborted) setState({ ...catalog, error: false });
      } catch {
        if (!controller.signal.aborted) setState({ ...empty, error: true });
      }
    }
    void read();
    return () => controller.abort();
  }, [attempt]);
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
