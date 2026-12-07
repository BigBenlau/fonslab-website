import type { Metadata } from "next";
import Link from "next/link";
import { Navigation, Wordmark } from "@/components/Navigation";
import "./globals.css";

export const metadata: Metadata = {
  title: { default: "Atlas Finance AI｜金融研究與鏈上原始資料", template: "%s · Atlas Finance AI" },
  description:
    "認識 Atlas 金融情報項目，瀏覽 Ethereum 主網與 Hyperliquid HyperCore 的資料字典、歷史檔案及發佈清單。",
  icons: { icon: "/favicon.svg" },
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="zh-Hant">
      <body>
        <a className="skip" href="#main">
          跳至主要內容
        </a>
        <Navigation />
        {children}
        <footer className="footer">
          <div className="wrap footer-in">
            <Link className="brand-link" href="/" aria-label="Atlas Finance AI 首頁">
              <Wordmark />
            </Link>
            <span>金融研究與鏈上資料基礎設施</span>
            <a href="/docs/">資料字典</a>
            <Link href="/#about">關於 Atlas</Link>
          </div>
        </footer>
      </body>
    </html>
  );
}
