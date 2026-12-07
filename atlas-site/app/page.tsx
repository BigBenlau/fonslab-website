import { BookOpen, Database, Layers } from "lucide-react";
import Image from "next/image";
import Link from "next/link";
import datasets from "@/lib/datasets.json";

export default function Home() {
  return (
    <main id="main">
      <section className="hero wrap">
        <div className="hero-copy">
          <p className="eyebrow">Financial data infrastructure</p>
          <h1>
            金融研究的
            <br />
            <em>鏈上原始資料</em>
          </h1>
          <p className="lead">
            Atlas Finance AI 為機構與研究團隊整理鏈上歷史資料。首批涵蓋 Ethereum 主網的區塊與交易，以及 Hyperliquid HyperCore 的市場對照表與逐筆成交。
          </p>
          <div className="actions">
            <a className="button primary" href="/data/">
              查看下載目錄
            </a>
            <Link className="text-link" href="/#about">
              認識 Atlas
            </Link>
          </div>
        </div>
        <div className="hero-visual">
          <Image
            unoptimized
            src="/images/atrium.webp"
            alt="日光穿過玻璃中庭，映出層疊的建築線條"
            width="1250"
            height="1360"
            fetchPriority="high"
          />
        </div>
      </section>
      <div className="fact-band">
        <dl className="facts wrap">
          <div>
            <dt>網路覆蓋</dt>
            <dd>Ethereum · HyperCore</dd>
          </div>
          <div>
            <dt>交付格式</dt>
            <dd>NDJSON · gzip</dd>
          </div>
          <div>
            <dt>存取方式</dt>
            <dd>分區檔案下載</dd>
          </div>
        </dl>
      </div>
      <section className="section wrap" id="catalog">
        <div className="section-intro">
          <div>
            <p className="eyebrow">Data catalog</p>
            <h2>資料目錄</h2>
          </div>
          <p>
            選擇資料集可查看欄位、單位和切檔方式。下載目錄列出已發佈的時段、檔案版本與校驗碼。
          </p>
        </div>
        <div className="collection-grid">
          <article className="collection">
            <div className="collection-label">
              <Database size={22} strokeWidth={1.5} />
              <span>執行層資料</span>
            </div>
            <h3>
              Ethereum <i>Mainnet</i>
            </h3>
            <p>研究一筆交易何時上鏈，可用 Blocks 查區塊時間，再用 Transactions 查發送者、接收者與金額。兩份檔案按同一 UTC 日期和區塊高度範圍整理。</p>
            <ul className="dataset-links">
              {datasets.filter((item) => item.network === "ethereum").map((item) => (
                <li key={item.id}><a lang="en" href={`/docs/#ethereum-${item.id}`}>{item.title}</a></li>
              ))}
            </ul>
          </article>
          <article className="collection">
            <div className="collection-label">
              <Layers size={22} strokeWidth={1.5} />
              <span>交易市場資料</span>
            </div>
            <h3>Hyperliquid <i>HyperCore</i></h3>
            <p>研究市場成交量，可用 Market Reference 確認現貨或永續合約，再按市場和 UTC 小時選取 Trades。每筆撮合只計算一次。</p>
            <ul className="dataset-links">
              {datasets.filter((item) => item.network === "hypercore").map((item) => (
                <li key={item.id}><a lang="en" href={`/docs/#hypercore-${item.id}`}>{item.title}</a></li>
              ))}
            </ul>
          </article>
        </div>
      </section>
      <section className="about" id="about">
        <div className="wrap section about-grid">
          <div className="about-image">
            <Image
              unoptimized
              src="/images/facade.webp"
              alt="層層相疊的玻璃與石材建築立面"
              loading="lazy"
              width="1120"
              height="790"
            />
          </div>
          <div>
            <p className="eyebrow">About Atlas</p>
            <h2>
              為機構研究建立
              <br />
              可追溯的資料基礎
            </h2>
            <p>
              Atlas Finance AI 為金融機構、研究人員與 AI Agent 整理金融資料。我們從自建節點匯出歷史紀錄，保留區塊雜湊、成交時間和原始欄位。研究者可依發佈清單追溯資料來源，用校驗碼確認使用的是同一份檔案。
            </p>
            <h3>研究方向</h3>
            <p>
              我們計劃結合傳統金融資料、鏈上活動與機構內部研究，分析 DeFi 協議的資金流向。團隊也在研究如何讓 AI 助手依權限查詢資料，並保留每次查詢的來源與紀錄。
            </p>
            <h3>項目研究團隊</h3>
            <p>
              澳門大學周笑波教授擔任項目負責人，王也教授擔任共同負責人。團隊的研究背景涵蓋分散式系統、金融科技、區塊鏈與資訊安全。
            </p>
          </div>
        </div>
      </section>
      <section className="developer-band">
        <div className="wrap developer-in">
          <div>
            <p className="eyebrow light">Data handbook</p>
            <h2>把原始資料接入研究流程</h2>
            <p>先確認紀錄粒度、欄位單位和缺口，再選擇符合研究需要的資料分區。</p>
          </div>
          <a className="button on-dark" href="/docs/">
            <BookOpen size={18} aria-hidden="true" />
            閱讀資料字典
          </a>
        </div>
      </section>
    </main>
  );
}
