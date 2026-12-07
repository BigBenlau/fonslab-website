# Atlas Finance AI 歷史資料下載站

這個網站包括項目介紹、八項資料集的字典和下載目錄。Ethereum 主網資料與 Hyperliquid HyperCore 資料由團隊現有節點在站外匯出。正式檔案與 Git 原始碼分開保存。

## Vercel

在 Vercel 匯入 `BigBenlau/fonslab-website`，將 **Root Directory** 設為 **`atlas-site`**，Production Branch 選 `main`。倉庫根目錄的 Next.js 應用是 FonsLab。既有 Vercel 專案可在 Settings → Build and Deployment 修改 Root Directory，儲存後重新部署。

[vercel.json](vercel.json) 指定 Next.js、`npm ci` 和 `npm run build`。Output Directory 沿用框架預設。首次部署可直接使用內建的空目錄，下載頁會顯示「首批檔案整理中」。

| 網址 | 內容 | 編輯位置 |
| --- | --- | --- |
| `/`、`/#about` | Atlas Finance AI 定位、研究方向與團隊 | [app/page.tsx](app/page.tsx) |
| `/#catalog` | Ethereum Mainnet、Hyperliquid HyperCore 資料範圍 | [app/page.tsx](app/page.tsx)、[lib/datasets.json](lib/datasets.json) |
| `/docs/` | 八項資料集的欄位、切檔規則、校驗方式和下載入口 | [app/docs/page.tsx](app/docs/page.tsx)、[lib/datasets.json](lib/datasets.json) |
| `/data/` | 下載篩選、發佈清單及壓縮檔連結 | [app/data/page.tsx](app/data/page.tsx)、[components/DownloadCatalog.tsx](components/DownloadCatalog.tsx) |

### 連接自建資料儲存空間

預設讀取同站 `/archive/catalog.json`。Vercel 初次部署使用 [public/archive/catalog.json](public/archive/catalog.json)。要讀取自建儲存空間，在 Vercel 的 Environment Variables 設定 `NEXT_PUBLIC_ARCHIVE_BASE_URL` 為公開的 HTTPS 目錄網址，例如 `https://data.example.org/archive/`，然後重新部署。該網址會出現在瀏覽器中，僅填公開路徑。這個目錄應直接包含 `catalog.json` 及各資料集目錄，對應發佈工具的 `published/`。

外部儲存端需透過 CORS 允許網站讀取 `catalog.json`。建議清單使用 `Cache-Control: no-cache`，壓縮檔使用 `Content-Type: application/gzip` 和 `Content-Disposition: attachment`。瀏覽器會從同一資料目錄直接取得清單、`manifest.json` 與壓縮檔。設定好網址後，新資料發佈只需更新儲存端的資料與清單。

## 預覽網站內容

開發與部署統一使用 `main`。首次取得程式碼時執行以下指令。已有倉庫的使用者可直接進入倉庫根目錄。

```sh
git clone --branch main https://github.com/BigBenlau/fonslab-website.git atlas
cd atlas
```

使用 Node.js 22.13 以上版本，在倉庫根目錄執行以下指令。

```sh
cd atlas-site
npm ci
npm run dev
```

開啟 [首頁](http://localhost:3000/)、[下載目錄](http://localhost:3000/data/) 或 [資料字典](http://localhost:3000/docs/)。

## 透過 HTTP 部署至自建伺服器

站台使用 `http://伺服器IP:10443/`。以下以 Ubuntu 22.04 或 24.04、Node.js 22.13 以上、npm、Python 3.9 以上為例。

首次部署時，在倉庫根目錄由部署帳戶執行下列指令。已部署過的主機可沿用現有的網站目錄及資料儲存區。

```sh
sudo apt update
sudo apt install -y nginx python3
sudo systemctl enable --now nginx
sudo install -d -m 0755 -o "$(id -un)" -g "$(id -gn)" /srv/atlas /srv/atlas-store
git pull --ff-only && npm --prefix atlas-site run deploy
sudo python3 atlas-site/nginx/install.py
```

請在雲端安全組及主機防火牆放行 TCP 10443。使用 UFW 的主機可執行 `sudo ufw allow 10443/tcp`。

[站台設定](nginx/atlas.conf) 由 [安裝程式](nginx/install.py) 寫入 Ubuntu 的 `/etc/nginx/sites-available/atlas`，並透過 `sites-enabled/atlas` 啟用。安裝程式會先備份有變動的舊設定，執行 `nginx -t` 並重新載入 Nginx。若設定測試或重新載入失敗，會還原原來的站台檔案。先前若曾在 `conf.d` 另行啟用 Atlas，請檢查該設定有沒有重複監聽同一個 IP 和端口。

### 切換現有站台及驗收

如果伺服器已使用舊版 Atlas 站台，從倉庫根目錄執行以下指令，讓 Nginx 在 10443 改用 HTTP，並在伺服器本機核對首頁及下載清單。

```sh
git pull --ff-only && npm --prefix atlas-site run deploy
sudo python3 atlas-site/nginx/install.py
curl -fsSI http://127.0.0.1:10443/
curl -fsS http://127.0.0.1:10443/archive/catalog.json
```

首頁應回傳 HTTP 200。從其他裝置開啟 `http://伺服器IP:10443/data/` 和 `http://伺服器IP:10443/docs/`。使用 IPv6 時，網址的 IP 部分需加方括號，例如 `http://[2001:db8::10]:10443/`。

### 日後更新

```sh
git pull --ff-only && npm --prefix atlas-site run deploy
```

網站預設根目錄為 `/srv/atlas/current`。`/archive/` 指向 `/srv/atlas-store/published/`。更新網站時會切換版本連結並沿用持久化資料。使用自訂路徑時，部署前設定 `ATLAS_WEB_ROOT` 與 `ATLAS_STORE`，安裝 Nginx 時加上 `--web-root "$ATLAS_WEB_ROOT"`。如有更新 Nginx 設定，重跑安裝程式以載入新設定。

## 首批選擇

| 順序 | 資料集 | 建議起步範圍與核對 |
| --- | --- | --- |
| 首批 | Ethereum Blocks、Transactions | 取同一個 UTC 日、同一段 finalized 高度。每個區塊一列，每筆上鏈交易一列，核對區塊內交易順序、雜湊及總筆數。 |
| 延伸 | Ethereum Transaction Receipts、Event Logs | 依相同 UTC 與高度範圍另外發佈。收據用於實際用量與執行結果，事件用於按合約地址和 topics 篩選。 |
| 首批 | HyperCore Market Reference、Trades | 先選一個已留存且能核對的市場與小時。對照表區分現貨和永續；逐筆撮合每次成交計量一次。 |
| 第二批 | HyperCore Account Fills | 依同一市場、小時核對帳戶回報，保留費用幣別、訂單號與原始精度。 |
| 依留存情況 | HyperCore L2 Order Book Snapshots | 保留每側深度與實際取樣規則。發佈重建快照須能回溯到相容的起始狀態與有序增量。 |

每項的建議欄位、識別方式、分區與核對規則見網站 /docs/，機器可讀版本在 lib/datasets.json。市場對照表可使用 observedAt、marketType、dex、nativeMarket、baseAsset、quoteAsset、szDecimals 等整理欄位，原生市場與資產識別應一併保留，生效時間可考證時再填。欄位命名或單位變更時更新 schemaVersion。區塊整理為有序交易雜湊列表、事件從收據攤平或盤口經重建時，請在 source 說明處理方式。

### Ethereum 的兩個核心檔案

| 英文資料包 | 一筆代表 | 核心內容 |
| --- | --- | --- |
| Blocks | 一個已最終確認的主網執行層區塊 | number、hash、parentHash、timestamp（Unix 秒）、gasLimit、gasUsed、各項根與有序的交易雜湊清單。空區塊的 transactions 為空陣列。 |
| Transactions | 一筆被納入該高度範圍的交易 | hash、blockHash、blockNumber、transactionIndex、from、to、value（wei）、nonce、input、gas、type、簽章與該類型適用的費率等欄位。 |

每個 UTC 日分兩個 gzip 壓縮的 NDJSON 檔，便於分別下載或逐行讀取。時間採半開區間 [startUtc, endUtc)，首末高度都包含在內。用交易的 blockHash 連回區塊 hash，將 transactionIndex 轉成整數後，區塊有序清單中該位置的雜湊應等於交易 hash。完整區間的交易檔筆數應等於所有區塊交易數之和。交易沿用所屬區塊的時間，保留以 wei 表示的整數精度與建立合約時的空 to。需要執行狀態或實際 gas 用量時再加收據。參考 [Ethereum 區塊](https://ethereum.org/developers/docs/blocks/) 與 [執行層資料規格](https://github.com/ethereum/execution-apis/tree/main/src/schemas)。

下列是英文下載檔名的格式示例。兩個 Ethereum 檔名中的數字是相同的首末高度；HyperCore 使用市場和 UTC 起訖。r1 是該分區的修訂號。

```text
ethereum-mainnet-blocks-22000000-22000099-r1.ndjson.gz
ethereum-mainnet-transactions-22000000-22000099-r1.ndjson.gz
hypercore-trades-perp-btc-20250101T000000Z-20250101T010000Z-r1.ndjson.gz
```

## 匯出後的整理與發佈

1. 在私有整理區準備每個分區的 NDJSON.gz。每行是一個 UTF-8 JSON 紀錄；帳戶回報可保留原生 [user, fill]。維持原生數量與精度，交易、回報或盤口在只有相同時間或相同 hash 時仍可能是不同紀錄。若將來源分片按市場拆分，在紀錄外層保留穩定的來源分片及原始行號，並標明包裝格式版本。原檔同序直出時可用來源分片和行號定位。
2. 按資料字典對照來源完成逐項核對，填寫分區描述。expectedRecords 使用來源獨立核出的筆數；可加 expectedSha256 比對傳輸前的壓縮檔校驗碼。來源寫成可公開的批次或分片識別，填上原始時間單位和時區。保留本地的明細核對紀錄。
3. 先用 check 核對候選檔，然後用 publish 在自己的空間上架。兩步都檢查 gzip 校驗、逐行 UTF-8 JSON 結構、實際筆數、分區描述和壓縮檔 SHA-256。區塊鏈最終確認、交易與收據關聯及盤口連續性，須由整理人員或站外管線對原始紀錄完成核對。

```sh
python3 scripts/archive.py check batch.json export.ndjson.gz
python3 scripts/archive.py publish batch.json export.ndjson.gz --store /srv/atlas-store
```

下方為可填寫的描述範例，日期、市場和數量僅示範格式。時間採 UTC，[startUtc, endUtc)；Ethereum 的 firstBlock 和 lastBlock 都包含在內。scope 使用穩定的英數小寫代碼，例如 mainnet、perp-btc 或 spot-usdc-hype。市場區分交易所命名空間、現貨／永續及原生幣對，完整映射保存在市場對照表。

```json
{
  "network": "hypercore",
  "dataset": "trades",
  "scope": "perp-btc",
  "startUtc": "2025-01-01T00:00:00Z",
  "endUtc": "2025-01-01T01:00:00Z",
  "revision": 1,
  "schemaVersion": "node-trades-v1",
  "source": "示例分片，請改為已核對的來源批次及整理方法",
  "timeConvention": "來源 time 為 UTC 時間字串，保留原始小數秒",
  "kind": "native",
  "coverage": "complete",
  "gaps": [],
  "expectedRecords": 120
}
```

- Ethereum 的 scope 使用 mainnet，另附 chain 物件，含 chainId（1）、firstBlock、lastBlock、finalizedHeight 及 finalizedHash（0x 加 64 個十六進位字元）。區塊雜湊及完整性取自本次站外核對。
- kind 按資料集選填。區塊與收據採 native，交易採 native 或 extracted，事件日誌採 extracted，市場對照表採 reference，撮合與回報採 native。L2 採 snapshot 或 reconstructed，另附 sampling，例如 {"depthPerSide":20,"intervalMs":1000,"rule":"每秒取樣，每側最多 20 層"}。事件驅動取樣可將 intervalMs 設為 null 並填寫規則。
- 若來源在區間內遺失資料，coverage 設為 partial，gaps 依序填入一或多個帶 startUtc、endUtc、reason 的物件。僅在已獨立確認整個時段確實無事件時，才能將零筆事件檔列為 complete。
- 固定分區由 network、dataset、scope 和起訖時間識別。相同範圍的修正提高 revision。同一資料集及 scope 的不同區間不可重疊。相同修訂與內容可安全重試。舊版持續可透過原路徑下載。
- 發佈程式在儲存區的私有暫存目錄逐行校驗檔案，將完整資料檔與清單一起移入公開版本目錄，最後在寫入鎖下以原子操作更新 catalog.json。網站重新載入目錄即可看到新版本。大型檔案的磁碟空間請預留一份暫存副本。

公開目錄與每份 manifest.json 都會列出 `path` 和新版本的 `fileName`，下載網址為 `/archive/{path}/{fileName}`，旁邊是 `/archive/{path}/manifest.json`。缺少 fileName 的舊版清單仍可用 `/archive/{path}/data.ndjson.gz` 讀取。新版在本機保存一個硬連結給沿用舊網址格式的讀取程式。用 `shasum -a 256` 或 `sha256sum` 對英文檔名計算校驗碼，再與清單的 sha256 比對。

## 本機驗證

在 `atlas-site/` 執行 `npm test` 可驗證檔案檢查、舊版相容性與修訂。首批資料完成核對與發佈後，下載目錄會顯示實際的檔案與版本。

## 內容來源與網站定位

### FonsLab 官網與 Git 核對

2026-12-04 以本地 Git 版本 02e2654 對照 fonslab.com 實際回傳的首頁。兩者依序是首屏、機構概要、投資路徑、四個投資領域、三項團隊優勢與聯絡區。從 Git 取出的 32 段概要欄位、卡片標題及描述皆可在官網正文找到。結論適用於可見首頁內容；線上建置版本的識別仍須由部署紀錄確認。參考 [FonsLab 官網](https://www.fonslab.com/) 與 [對照的 Git 版本](https://github.com/MirrorDM/fonslab-website/tree/02e2654e975b9f2139ba9ef9177651767f06ea65)。

原站用暖白底、鼠尾草綠、襯線標題與建築攝影介紹投資業務。Atlas 沿用這組視覺語言，首屏說明研究用途，原站的概要列換成網路、交付格式和取得方式，內容卡片連到資料字典。下載目錄成為主要行動入口。

### Atlas 項目書如何對應網站

| 投影片 | 項目書內容 | 網站處理 |
| --- | --- | --- |
| 1–4 | 面向專業用戶與 AI Agent 的金融情報基礎設施。團隊指出傳統金融、鏈上資料與機構知識分散，研究過程需要可追溯來源和治理。 | 首頁介紹項目對象與目的，首期聚焦可下載、可引用、可核驗的原始資料。 |
| 5–8 | 整體產品包括資料層、金融智能、可信調用治理與應用接入。場景涵蓋研究助手、DeFi 情報、知識庫與 Agent 資料服務。 | 把金融與鏈上資料層落成資料字典及歷史檔案；公司介紹將智能和治理列為後續研究方向。 |
| 9–12 | 資料融合需要實體識別、時間序列、語義標籤與來源管理。鏈上原始紀錄先經解析，再形成資金流、協議畫像等情報。另介紹內建助手的治理以及澳門大學研究團隊。 | 保留可回溯的原生欄位和時間，標示整理、攤平及重建方式。團隊區按項目書列出周笑波與王也的項目角色。 |
| 13–15 | 商業規劃包括終端訂閱、機構部署、治理及資料服務，由澳門與橫琴試點延伸到大灣區。 | 用於界定網站面向的機構和研究者。產品可取得的範圍以實際上架的檔案為準。 |
| 16–19 | 路線分原型、試點、產品化，並列預算、預期成果及願景。 | 路線圖是項目規劃。第一版可驗收的交付是每個資料分區的檔案、版本、來源與校驗碼。 |
