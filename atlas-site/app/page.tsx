import { BookOpen, Database, Layers } from "lucide-react";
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
            Atlas Finance AI 為機構與研究團隊整理 Ethereum 主網和 Hyperliquid HyperCore 的歷史紀錄。每份發佈檔案都標明涵蓋時段、資料來源與校驗碼，方便重現研究。
          </p>
          <div className="actions">
            <a className="button primary" href="/data/">
              查看下載目錄
            </a>
            <a className="text-link" href="/#about">
              認識 Atlas
            </a>
          </div>
        </div>
        <div className="hero-visual">
          <img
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
            按研究問題選擇資料集。資料字典列出每筆紀錄代表什麼，以及整理時如何核對。已發佈的時段與檔案可在下載目錄查看。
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
            <p>從 Blocks 查看區塊及交易順序，用 Transactions 取得每筆交易明細。兩份檔案按同一 UTC 日與區塊高度區間整理。收據及事件另列為延伸資料。</p>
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
            <p>用市場對照表識別現貨與永續合約，再按市場與時段研究成交、帳戶執行和已留存的盤口。</p>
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
            <img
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
              Atlas Finance AI 是我們面向專業用戶與 AI Agent
              的金融情報項目。第一階段從原始資料做起，讓研究者保留區塊雜湊、成交時間與原生欄位，方便複核研究所用的紀錄。
            </p>
            <h3>研究方向</h3>
            <p>
              項目規劃把傳統金融、DeFi、鏈上資料與機構知識整合為研究工具。後續方向包括協議畫像、供外部 Agent
              使用的 MCP 資料接口，以及內建研究助手的權限、脫敏與調用審計。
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
