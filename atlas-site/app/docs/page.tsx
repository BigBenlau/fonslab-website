import type { Metadata } from "next";
import datasets from "@/lib/datasets.json";

export const metadata: Metadata = { title: "資料字典" };

const networks = [
  { id: "ethereum", name: "Ethereum Mainnet", description: "首批建議下載同一 UTC 日期的 Blocks 和 Transactions。Blocks 每個已最終確認區塊一筆，列出有序交易雜湊。Transactions 每筆已納入區塊的交易一筆，含完整交易欄位。以區塊時間（Unix 秒）分日，兩份檔案使用相同的首末高度。", source: "https://github.com/ethereum/execution-apis/tree/main/src/schemas", sourceLabel: "Ethereum 執行層欄位規格" },
  { id: "hypercore", name: "Hyperliquid HyperCore", description: "原始成交和帳戶回報的紀錄粒度不同。價格和數量保留來源精度；時間保留來源格式，每份清單註明換算到 UTC 的規則。", source: "https://hyperliquid.gitbook.io/hyperliquid-docs/for-developers/nodes/l1-data-schemas", sourceLabel: "Hyperliquid 節點資料格式" },
];

export default function Handbook() {
  return (
    <main id="main" className="wrap docs">
      <header className="page-intro">
        <p className="eyebrow">Data handbook</p>
        <h1>資料字典</h1>
        <p>八個資料集的建議欄位、紀錄粒度與發佈條件。每批實際可用的時段、市場和版本都列在<a className="text-link" href="/data/">下載目錄</a>。</p>
      </header>
      <div className="docs-grid">
        <nav className="docs-nav" aria-label="字典章節">
          {networks.map((network) => <a key={network.id} href={"#" + network.id}>{network.name}</a>)}
          <a href="#delivery">檔案與版本</a>
          <a href="#sequence">如何選擇資料集</a>
        </nav>
        <div className="docs-body">
          {networks.map((network) => (
            <section className="doc-datasets" key={network.id} id={network.id}>
              <h2>{network.name}</h2>
              <p>{network.description} <a href={network.source}>{network.sourceLabel}</a>
                {network.id === "ethereum" ? <> · <a href="https://eips.ethereum.org/EIPS/eip-658">收據狀態的分叉規則</a></> : <> · <a href="https://hyperliquid.gitbook.io/hyperliquid-docs/historical-data">歷史資料說明</a></>}
              </p>
              {network.id === "ethereum" && <p>核對時，以 Transactions 的 <code>blockHash</code> 對應 Blocks 的 <code>hash</code>。將 <code>transactionIndex</code> 轉成整數後，區塊交易清單在該位置的雜湊應等於這筆交易的 <code>hash</code>。區塊即使沒有交易，也應保留一筆。研究執行成敗及實際 gas 用量可加選 Transaction Receipts；按合約追蹤事件則可加選 Event Logs。</p>}
              {datasets.filter((d) => d.network === network.id).map((d) => (
                <article id={network.id + "-" + d.id} key={d.id}>
                  <div><h3 lang="en">{d.title}</h3><span className="priority">{d.priority}</span></div>
                  <p>{d.unit}</p>
                  <dl>
                    <div><dt>建議欄位</dt><dd>{d.fields}</dd></div>
                    <div><dt>識別與關聯</dt><dd>{d.key}</dd></div>
                    <div><dt>切檔規則</dt><dd>{d.storage}</dd></div>
                    <div><dt>發佈前核對</dt><dd>{d.check}</dd></div>
                  </dl>
                  <a className="text-link" href={"/data/?network=" + d.network + "&dataset=" + d.id}>查看此資料集的檔案</a>
                </article>
              ))}
            </section>
          ))}
          <section id="delivery">
            <h2>檔案與版本</h2>
            <dl className="docs-details">
              <div><dt>格式與精度</dt><dd>每個分區提供 gzip 壓縮的 NDJSON，每行一筆 UTF-8 JSON。來源中的價格字串、十六進位整數與空值按原樣保留。衍生的對照表、攤平日誌或重建盤口會在清單註明來源及整理方法。</dd></div>
              <div><dt>涵蓋範圍</dt><dd>時間一律採 UTC，含起點、不含終點。Ethereum 高度則首尾皆含。若期間有中斷，清單列出缺口的起訖與原因。已核對的零筆分區可正常下載。</dd></div>
              <div><dt>英文檔名</dt><dd>Ethereum 檔名標示資料集、含首尾的區塊高度和修訂號，例如 <code>ethereum-mainnet-blocks-22000000-22000099-r1.ndjson.gz</code>。同批交易檔使用 <code>transactions</code>。HyperCore 檔名標示資料集、市場、UTC 起訖與修訂號。</dd></div>
              <div><dt>完整性</dt><dd>每份檔案附 manifest.json，記錄英文檔名（fileName）、來源、格式版本、分區、筆數、壓縮位元組數和 SHA-256。將下載的壓縮檔交給 <code>shasum -a 256</code> 或 <code>sha256sum</code>，所得值應與清單中的 sha256 相同。</dd></div>
              <div><dt>修訂與重現</dt><dd>更正時使用新的修訂號。目錄顯示同一分區的最新版本；先前版本的檔案與清單保留原網址。研究引用可記下分區、修訂號及校驗碼。</dd></div>
            </dl>
          </section>
          <section id="sequence">
            <h2>如何選擇資料集</h2>
            <p><strong>追蹤 Ethereum 交易。</strong>選同一天、相同高度範圍的 Blocks 和 Transactions。需要確認執行結果時加選 Transaction Receipts，追蹤合約事件時加選 Event Logs。</p>
            <p><strong>統計 HyperCore 成交量。</strong>用 Market Reference 確認交易時的市場和數量精度，再按市場與時段加總 Trades 的 <code>sz</code>。一次撮合可能產生多筆帳戶回報，直接加總 Account Fills 會重複計量。</p>
            <p><strong>分析交易成本。</strong>用 Account Fills 查看帳戶成交價與手續費，依 <code>feeToken</code> 分開統計。若要估算當時的買賣價差，請確認 L2 Order Book Snapshots 的取樣時間、深度和資料缺口。</p>
          </section>
        </div>
      </div>
    </main>
  );
}
