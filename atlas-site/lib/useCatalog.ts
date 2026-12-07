"use client";

import { useEffect, useState } from "react";
import { catalogUrl } from "./archive";
import type { networkNames } from "./i18n";
import datasets from "./datasets.json";

type Gap = { startUtc: string; endUtc: string; reason: string };
type BlockRange = { firstBlock: number; lastBlock: number };
export type Release = {
  network: keyof typeof networkNames;
  dataset: string;
  scope: string;
  startUtc: string;
  endUtc: string;
  records: number;
  bytes: number;
  sha256: string;
  source: string;
  schemaVersion: string;
  timeConvention: string;
  kind: "native" | "extracted" | "snapshot";
  coverage: "complete" | "partial";
  gaps: Gap[];
  chain?: BlockRange & { chainId: number; finalizedHeight: number; finalizedHash: string };
  blockRange?: BlockRange;
  snapshotHeight?: number;
  path: string;
  fileName?: string;
  format?: string;
  memberName?: string;
  memberSha256?: string;
};

const utc = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/;
const retired = new Set(["markets", "fills", "l2-snapshots", "trades"]);

function height(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
}

function validRelease(r: Release) {
  if (!r || !datasets.some((d) => d.network === r.network && d.id === r.dataset)) return false;
  const snapshot = r.dataset === "abci-state";
  if (snapshot && (!height(r.snapshotHeight) || r.records !== 1 || r.kind !== "snapshot")) return false;
  if (r.format === "zip") {
    if (typeof r.fileName !== "string" || !/^[a-zA-Z0-9][a-zA-Z0-9_-]*\.zip$/.test(r.fileName)) return false;
    if (r.memberName !== r.fileName.slice(0, -4) + (snapshot ? ".rmp" : ".jsonl")
      || !/^[a-f0-9]{64}$/.test(r.memberSha256 ?? "")) return false;
  } else if (snapshot) {
    if (r.format !== "rmp" || typeof r.fileName !== "string" || !/^[a-zA-Z0-9][a-zA-Z0-9_-]*\.rmp$/.test(r.fileName)) return false;
  } else if (r.fileName !== undefined && (typeof r.fileName !== "string" || !/^[a-zA-Z0-9][a-zA-Z0-9_-]*\.ndjson\.gz$/.test(r.fileName))) {
    return false;
  }
  if (r.blockRange && (!height(r.blockRange.firstBlock) || !height(r.blockRange.lastBlock)
    || r.blockRange.firstBlock > r.blockRange.lastBlock)) return false;
  if (["raw-book-diffs", "order-statuses", "node-fills-by-block"].includes(r.dataset) && !r.blockRange) return false;
  if (typeof r.startUtc !== "string" || typeof r.endUtc !== "string") return false;
  const partition = snapshot && r.format === "rmp" ? String(r.snapshotHeight)
    : r.startUtc.replaceAll(":", "") + "_" + r.endUtc.replaceAll(":", "");
  const path = [r.network, r.dataset, r.scope, partition].join("/");
  // Accept existing catalog links during migration to stable partition URLs.
  return typeof r.scope === "string" && /^[a-z0-9][a-z0-9-]*$/.test(r.scope)
    && utc.test(r.startUtc) && utc.test(r.endUtc) && r.startUtc < r.endUtc
    && height(r.records)
    && Number.isSafeInteger(r.bytes) && r.bytes > 0 && /^[a-f0-9]{64}$/.test(r.sha256)
    && (r.coverage === "complete" || r.coverage === "partial") && Array.isArray(r.gaps)
    && r.gaps.every((g) => g && typeof g.startUtc === "string" && typeof g.endUtc === "string" && typeof g.reason === "string")
    && typeof r.path === "string" && (r.path === path || r.path.replace(/\/r[1-9]\d*$/, "") === path);
}

export function useCatalog() {
  const [releases, setReleases] = useState<Release[] | null>(null);
  const [error, setError] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    async function read() {
      try {
        const response = await fetch(catalogUrl, { cache: "no-store", signal: controller.signal });
        if (!response.ok) throw new Error("catalog");
        const catalog = await response.json();
        if (catalog?.formatVersion !== 1 || !Array.isArray(catalog.releases)) throw new Error("format");
        // Older catalogs may also include retired datasets.
        const active = catalog.releases.filter((r: Release) => !(r?.network === "hypercore" && retired.has(r.dataset)));
        if (!active.every(validRelease)) throw new Error("release");
        if (!controller.signal.aborted) {
          setReleases(active);
          setError(false);
        }
      } catch {
        if (!controller.signal.aborted) setError(true);
      }
    }
    void read();
    return () => controller.abort();
  }, [attempt]);

  function retry() {
    setError(false);
    setAttempt((n) => n + 1);
  }

  return { releases, error, retry };
}
