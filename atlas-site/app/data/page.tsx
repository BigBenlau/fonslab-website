import type { Metadata } from "next";
import { Suspense } from "react";
import { DownloadCatalog } from "@/components/DownloadCatalog";
import { catalogUrl } from "@/lib/archive";

export const metadata: Metadata = { title: "歷史資料下載" };

export default function Data() {
  return (
    <main id="main" className="wrap workspace-page">
      <header className="page-intro">
        <p className="eyebrow">Data archive</p>
        <h1>歷史資料下載</h1>
        <p>依網路、資料集與 UTC 日期選擇檔案。每份發佈清單列出來源、涵蓋範圍、缺口與 SHA-256 校驗碼。</p>
      </header>
      <Suspense fallback={<p className="catalog-state">正在讀取下載目錄…</p>}>
        <DownloadCatalog />
      </Suspense>
      <noscript><p>可直接開啟<a className="text-link" href={catalogUrl}>靜態檔案目錄</a>查看檔案網址。</p></noscript>
    </main>
  );
}
