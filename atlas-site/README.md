# Atlas Finance AI 歷史資料下載站

這個網站包括機構研究與團隊介紹、八項資料集的詳情、字典、研究教學和下載目錄。Ethereum 主網資料與 Hyperliquid HyperCore 資料由團隊現有節點在站外匯出。正式檔案與 Git 原始碼分開保存。

## Vercel

在 Vercel 匯入 `BigBenlau/fonslab-website`，將 **Root Directory** 設為 **`atlas-site`**，Production Branch 選 `main`。倉庫根目錄的 Next.js 應用是 FonsLab。既有 Vercel 專案可在 Settings → Build and Deployment 修改 Root Directory，儲存後重新部署。

[vercel.ts](vercel.ts) 指定 Next.js、`npm ci` 和 `npm run build`。Output Directory 沿用框架預設。首次部署可直接使用內建的空目錄，下載頁會顯示「首批檔案整理中」。

| English（預設） | 繁體中文 | 內容 | 編輯位置 |
| --- | --- | --- | --- |
| `/`、`/#about` | `/zh/`、`/zh/#about` | 資料基礎設施、研究用途和公司摘要 | [Home](components/Home.tsx) |
| `/about/` | `/zh/about/` | 項目使命、研究團隊、服務對象、區域發展與產品範圍 | [About](components/About.tsx) |
| `/#catalog` | `/zh/#catalog` | Ethereum 及 HyperCore 資料範圍 | [Home](components/Home.tsx) |
| `/datasets/{network}/{dataset}/` | `/zh/datasets/{network}/{dataset}/` | 八項資料的涵蓋範圍、欄位、模擬片段、下載、檢查與引用 | [DatasetPage](components/DatasetPage.tsx) |
| `/docs/` | `/zh/docs/` | 資料字典及 L4 重建指南 | [Handbook](components/Handbook.tsx) |
| `/guide/` | `/zh/guide/` | 下載指南、可用檔案數、命令列與校驗步驟 | [DownloadGuide](components/DownloadGuide.tsx) |
| `/data/` | `/zh/data/` | 下載篩選、發佈清單及檔案 | [DataPage](components/DataPage.tsx)、[DownloadCatalog](components/DownloadCatalog.tsx) |

首頁、資料詳情、下載指南和下載頁共用 [useCatalog](lib/useCatalog.ts)，開啟頁面時讀取同一份清單。首頁分網路顯示已發佈檔案數及含已知缺口的數量。空清單與讀取失敗分開顯示。指南按資料集列出檔案數，命令列選單只列出各資料集及分區最新、涵蓋完整且沒有已知缺口的 ZIP。若要下載其他時段，請從下載目錄複製對應的 ZIP 連結。

### 查找及引用檔案

在 `/data/` 先選 `network`、`dataset`，或從單項資料頁的 `#downloads` 直接查找。兩個網路均按 UTC 小時查找。單填 `day` 列出當天所有已上架的小時檔，填寫 `through` 則包含起訖兩日。指定 `hour`（00 至 23）會套用於範圍內的每一天。切換網路或資料集時保留日期及小時。語言選單保留查詢和錨點，勾選狀態只在當前頁面保留。

| 用途 | 範例 |
| --- | --- |
| Ethereum 區塊，09:00 至 10:00 前 | `/data/?network=ethereum&dataset=blocks&day=2026-12-01&hour=09` |
| Ethereum 區塊，三天內所有已上架的小時 | `/data/?network=ethereum&dataset=blocks&day=2026-12-01&through=2026-12-03` |
| HyperCore 事件，同一小時，限指定市場 | `/data/?network=hypercore&dataset=raw-book-diffs&scope=perp-btc&day=2026-12-01&hour=09` |
| 同一小時內所有已核實時間的快照 | `/data/?network=hypercore&dataset=abci-state&day=2026-12-01&hour=09` |
| 快照精確高度 | `/data/?network=hypercore&dataset=abci-state&height=900000000` |
| 快照 UTC 範圍，含起點、不含終點 | `/data/?network=hypercore&dataset=abci-state&since=2026-12-01T09:00&until=2026-12-01T10:00` |
| 不晚於研究起點的最近快照 | `/data/?network=hypercore&dataset=abci-state&at=2026-12-01T10:15` |

上例中的時間與高度僅示範格式。快照列表依高度遞減，`at` 依已知的區塊時間選檔。若有相同時間取較高者。舊快照若無精確區塊時間，僅能依高度識別，時間篩選會略過。缺口會在檔案詳情標明，損壞的清單條目會被略過並計數。若所有有效資料都無法讀取，網站顯示讀取失敗及重試按鈕。

可跨篩選條件勾選檔案，或勾選全部符合的結果（含尚未展開的列）。匯出 `atlas-downloads.json` 包含 `exportedAt` 及 `files`，每筆保留清單的欄位、`url` 及 `manifestUrl`。另可複製連結或 curl 指令。研究引用應保存檔名、來源、範圍或快照高度和時間、格式版本、校驗碼及下載日期。網址不變時，校驗碼可以區分更正前後的資料。

### 雙語維護

網站文案位於 [copy.json](lib/copy.json)，兩種語言共用 [datasets.json](lib/datasets.json) 的英文檔名、資料集識別與順序。每次改動同時更新每項的 `zh` 和 `en`，逐段核對範圍、數值、單位、狀態及連結。原始清單中的來源、時間約定與缺口原因按發佈者提供的文字呈現。導覽列的語言下拉選單保留網址查詢條件與章節。[locales.json](lib/locales.json) 統一設定語言名稱、簡稱、HTML 語言標記與路徑前綴，供選單及搜尋引擎替代連結共用。新增語言時須同時提供對應頁面路由及完整翻譯，並擴充語意檢查。

在 `atlas-site/` 執行 `npm run check:languages` 檢查成對欄位和技術用語。執行 `npm run build` 時自動執行這項檢查，並核對 26 個靜態頁面的語言、導覽、語言選單、字典錨點、團隊資料來源與下載連結。發佈前仍需人工比對兩版語意。

## 付費下載與自建資料伺服器

請參閱 [帳號、核帳指令、部署和驗收](access/README.md)。使用者可公開瀏覽目錄，登入後在「我的帳號」分別查看 Ethereum 和 HyperCore 的授權及到期時間。管理員在自建資料伺服器核實付款，按帳號和網路開通或撤銷。每份 ZIP、外部 manifest.json 和舊格式檔案均由伺服器驗證，複製連結本身不提供下載權限。

Vercel 保留靜態頁面。初次部署可預覽內建空清單。正式啟用時，先關閉舊的公開檔案入口，完成自建 HTTPS 伺服器設定，再設定 Vercel 的 `ATLAS_ACCESS_ORIGIN` 與 `NEXT_PUBLIC_ARCHIVE_BASE_URL`，例如 `https://data.example.org` 和 `https://data.example.org/archive/`。公開讀取僅限 `catalog.json`、`summary.json` 及分月 JSON 索引。每小時發佈新檔時只需更新資料伺服器及清單。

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

開啟 [英文首頁](http://localhost:3000/) 或 [繁體中文首頁](http://localhost:3000/zh/)，可從右上角切換語言。這種預覽只供檢查頁面，測試登入及下載請用 [本機完整預覽](access/README.md#本機預覽與測試)。

## 自建 HTTP 靜態展示站（不含登入及檔案下載）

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

網站預設根目錄為 `/srv/atlas/current`。靜態站只連接 `/srv/atlas-store/published/catalog.json`。其餘 `/archive/` 路徑和 `/access/` 在 HTTP 站均停用。更新網站時會切換版本連結並沿用持久化資料。使用自訂路徑時，部署前設定 `ATLAS_WEB_ROOT` 與 `ATLAS_STORE`，安裝 Nginx 時加上 `--web-root "$ATLAS_WEB_ROOT"`。如有更新 Nginx 設定，重跑安裝程式以載入新設定。

## 首批選擇

| 順序 | 資料集 | 建議起步範圍與核對 |
| --- | --- | --- |
| 首批 | Ethereum Blocks、Transactions、Transaction Receipts | 取同一個 UTC 小時、同一段 finalized 高度。每個區塊一列，每筆交易對應一份收據。核對交易順序、雜湊、收據及總筆數。 |
| 延伸 | Ethereum Event Logs | 原始事件保存在收據的 logs[]。需要按地址或 topics 篩選時，可另外展開成每個事件一列。 |
| 起點 | ABCI State | 核對主網高度及來源 SHA-256，用相容版本的 hl-node 從 .rmp 匯出 L4 掛單。 |
| 重播 | Raw Book Diffs | 按區塊與原始事件順序套用新增、改量和移除，保留同價位排隊順序。 |
| 配對 | Order Status | 依區塊、市場及 oid 對照掛單屬性、狀態與取消原因。 |
| 驗證 | Node Fills by Block | 用市場、帳戶及 oid 對應訂單，按區塊、市場和 tid 核對同一撮合的雙方回報。 |

### HyperCore L4 重建

網站 `/docs/#replay` 以 10:15–11:00 UTC 為模擬研究時段。若不晚於研究起點的最近適用快照為 09:57:23 的高度 H，須同時取得 09:00 與 10:00 兩組事件檔。先讀第一組中 H 之後的事件，再讀第二組直至 11:00 前。跨日同理。若缺少銜接檔案或中間區塊，不能宣稱重播已驗證。

從 [Hyperliquid 節點](https://github.com/hyperliquid-dex/node) 匯出的 `periodic_abci_states/{date}/{height}.rmp` 選擇起始高度 H。使用與狀態相容的節點工具，執行 `hl-node --chain Mainnet compute-l4-snapshots state.rmp book.json`。保留各市場的個別掛單和同價位優先順序。從 H + 1 開始處理三份事件資料，各自依 block_number 和 events 的原序讀取。事件欄位見 [節點資料格式](https://hyperliquid.gitbook.io/hyperliquid-docs/for-developers/nodes/l1-data-schemas)。

Raw Book Diffs 的 new.sz 是新增量，update 先核對 origSz 再設為 newSz，remove 移除對應訂單。用 Order Status 核對狀態和訂單屬性，保留同區塊的多次變動。Node Fills by Block 用於核對帳戶成交，避免再次扣減掛單量。遇到缺塊、未知訂單、數量或順序不符時停止，從已驗證的快照重新開始。將結果與下一份狀態匯出的 L4 逐單核對。網站提供重建輸入，重播和狀態核對由資料使用者或站外流程執行。

[官方節點](https://github.com/hyperliquid-dex/node#flags)的 `--write-fills --batch-by-block` 將帳戶成交按區塊輸出。[官方歷史資料](https://hyperliquid.gitbook.io/hyperliquid-docs/historical-data)稱此資料集為 `node_fills_by_block`。本網站識別碼使用 `node-fills-by-block`。每行保留 local_time、block_time、block_number 與 events，每筆事件為 [user, fill]。依 block_time 切分 UTC 小時。即使 tid 相同也保留雙方原始回報，市場成交量按撮合計一次。records 為區塊行數。

### Ethereum 的三個核心檔案

| 英文資料包 | 一筆代表 | 核心內容 |
| --- | --- | --- |
| Blocks | 一個已最終確認的主網執行層區塊 | number、hash、parentHash、timestamp（Unix 秒）、gasLimit、gasUsed、各項根與有序的交易雜湊清單。空區塊的 transactions 為空陣列。 |
| Transactions | 一筆被納入該高度範圍的交易 | hash、blockHash、blockNumber、transactionIndex、from、to、value（wei）、nonce、input、gas、type、簽章與該類型適用的費率等欄位。 |
| Transaction Receipts | 一筆交易的執行結果 | transactionHash、blockHash、transactionIndex、gasUsed、status 或 root、logs[]。 |

每個 UTC 小時提供三個獨立 ZIP，使用者可只下載區塊、交易或收據。收據已包含 `logs[]`，無須另下載 Event Logs。時間採半開區間 [startUtc, endUtc)，首末高度都包含在內。用交易的 blockHash 連回區塊 hash，將 transactionIndex 轉成整數後，區塊有序清單中該位置的雜湊應等於交易 hash。完整區間的交易檔筆數應等於所有區塊交易數之和。交易沿用所屬區塊的時間，保留以 wei 表示的整數精度與建立合約時的空 to。用 transactionHash 連回收據，核對執行狀態和實際 gas 用量。參考 [Ethereum 區塊](https://ethereum.org/developers/docs/blocks/) 與 [執行層資料規格](https://github.com/ethereum/execution-apis/tree/main/src/schemas)。

## 下載單位與檔名

Ethereum 紀錄與 HyperCore 事件均以 UTC 整點切分。檔名中的 `T10Z` 表示 10:00（含）至 11:00（不含）。同一資料集和 scope 在完整一天有 24 份小時檔。分檔單位與實際上架頻率分開計算。若有舊版 Ethereum 整日 ZIP，須按所屬區塊時間重新切分、核對及發佈，不能只改檔名。

每個 ZIP 只含一個資料集的一個分區，使用 DEFLATE 並支援 ZIP64。包內有一份同名資料檔和 `manifest.json`。所有資料均依實際核對結果發佈，不承諾固定快照間隔。

| 網路及資料集 | 分區鍵 | 資料檔 |
| --- | --- | --- |
| Ethereum 主網 Blocks、Transactions、Transaction Receipts、Event Logs（延伸） | 所屬區塊時間的 UTC 整點小時，`[startUtc, endUtc)` | UTF-8 `.jsonl` |
| HyperCore Raw Book Diffs、Order Status、Node Fills by Block | `block_time` 的 UTC 整點小時，`[startUtc, endUtc)` | UTF-8 `.jsonl` |
| HyperCore ABCI State | `snapshotHeight`，另保留對應的 `snapshotTimeUtc` | 原始二進位 `.rmp` |

```text
ethereum-mainnet-blocks-2026-12-01T10Z.zip
ethereum-mainnet-transactions-2026-12-01T10Z.zip
ethereum-mainnet-receipts-2026-12-01T10Z.zip
ethereum-mainnet-logs-2026-12-01T10Z.zip
hypercore-abci-state-mainnet-900000000.zip
hypercore-raw-book-diffs-perp-btc-2026-12-01T10Z.zip
hypercore-order-statuses-perp-btc-2026-12-01T10Z.zip
hypercore-node-fills-by-block-perp-btc-2026-12-01T10Z.zip
```

### 自建儲存目錄

以下高度、時間、分區均為示例。只公開完整清單、摘要和分月索引，資料檔和外部 Manifest 均須授權。每個末層目錄放一份 ZIP 和一份外部 `manifest.json`。若從另一台機器同步，請先傳 ZIP 和外部清單、分月索引及 catalog.json，最後以原子替換方式更新 summary.json。單獨上傳 ZIP 不會讓網站自動發現檔案。

```text
published/
├── catalog.json
├── summary.json
├── indexes/ethereum/blocks/mainnet/2026-12.json
├── ethereum/
│   ├── blocks/mainnet/2026-12-01T100000Z_2026-12-01T110000Z/
│   ├── transactions/mainnet/2026-12-01T100000Z_2026-12-01T110000Z/
│   ├── receipts/mainnet/2026-12-01T100000Z_2026-12-01T110000Z/
│   └── logs/mainnet/2026-12-01T100000Z_2026-12-01T110000Z/
└── hypercore/
    ├── abci-state/mainnet/
    │   ├── 900000000/
    │   │   ├── hypercore-abci-state-mainnet-900000000.zip
    │   │   └── manifest.json
    │   ├── 900010000/
    │   └── 900020000/
    ├── raw-book-diffs/perp-btc/2026-12-01T100000Z_2026-12-01T110000Z/
    ├── order-statuses/perp-btc/2026-12-01T100000Z_2026-12-01T110000Z/
    └── node-fills-by-block/perp-btc/2026-12-01T100000Z_2026-12-01T110000Z/
```

### 快照格式遷移

先更新可同時讀取兩種快照格式的網站，再更新站外打包程式。沿用 `formatVersion: 1`。舊時段包及其網址保留，沒有核對過的區塊時間會標為未知。取得原始檔、來源雜湊與高度對應時間後，按高度重新發佈。同一高度的舊清單條目將由新條目取代，舊目錄會留在磁碟上。若兩者暫時同時出現在清單，網站優先顯示新的高度包。不要把舊小時的起點轉填為 `snapshotTimeUtc`。

## 匯出後的整理與發佈

在站外按資料集及對應的區塊高度或 UTC 時段分檔，每個檔案配一份批次描述。在 `atlas-site/` 執行以下指令。`check` 會試打包並回傳校驗結果，`publish` 會自行校驗、打包並更新下載目錄。兩者均需預留一份 ZIP 的暫存空間。

```sh
python3 scripts/archive.py check batch.json export.jsonl
python3 scripts/archive.py publish batch.json export.jsonl --store /srv/atlas-store
python3 scripts/archive.py check state.json 900000000.rmp
python3 scripts/archive.py publish state.json 900000000.rmp --store /srv/atlas-store
```

JSONL 每行一個 JSON 物件。工具逐行核對 UTF-8、JSON、分區與總筆數，也接受舊版 gzip 輸入，在打包前解壓成 JSONL。`expectedSha256` 對應輸入檔的原始位元組。快照必須填入獨立取得的校驗碼，並在站外用相容的節點工具驗證狀態。

### 狀態快照描述

`state.json` 範例中的高度及時間為模擬值。實作時以節點紀錄確認 `snapshotHeight` 和實際區塊時間，保留來源精度（秒至小數 9 位，尾端 Z）。不能使用檔案建立時間、上傳時間或小時起點。以下佔位文字必須換成實際來源、相容的節點版本與經獨立核對的 64 位小寫十六進位 SHA-256。此工具只驗證描述、原始檔校驗碼和格式，無法從二進位檔獨立證明區塊時間。

```json
{
  "network": "hypercore",
  "dataset": "abci-state",
  "scope": "mainnet",
  "kind": "snapshot",
  "snapshotHeight": 900000000,
  "snapshotTimeUtc": "2026-12-01T09:57:23.456Z",
  "schemaVersion": "<compatible node version>",
  "source": "<verified node archive reference>",
  "timeConvention": "UTC block time at snapshotHeight",
  "expectedRecords": 1,
  "expectedSha256": "<verified SHA-256 of the original .rmp>",
  "coverage": "complete",
  "gaps": []
}
```

高度分區不接受 `startUtc`、`endUtc` 或 `blockRange`。同一小時可有多份不同高度。每份 ZIP 內包含 `hypercore-abci-state-mainnet-900000000.rmp`（示例）及 `manifest.json`。包內清單保留高度、區塊時間、資料來源、`schemaVersion` 與 `memberSha256`。完成 ZIP 後，外部清單和 `catalog.json` 另記錄 `fileName`、`path`、`format`、`bytes`、ZIP 的 `sha256` 和實際發佈時間 `publishedAt`。

### 時間分區描述

以下 `batch.json` 僅示範格式。時間採 UTC，含起點、不含終點。scope 使用穩定的英數小寫代碼，例如 mainnet 或 perp-btc。首末高度都包含在內。重播分區的每一行為一個區塊，保留 `block_number`、`events` 和 `block_time`。按 `block_time` 所在的 UTC 小時分檔，未帶時區的節點時間按 UTC 解讀。空區塊仍保留空陣列。完整分區須覆蓋連續高度，expectedRecords 是區塊行數。各事件檔使用相同的分區邊界，逐一核對來源是否完整。保留節點原始排序、時間精度及每一筆獨立撮合。

```json
{
  "network": "hypercore",
  "dataset": "raw-book-diffs",
  "blockRange": {"firstBlock": 10001, "lastBlock": 10120},
  "scope": "perp-btc",
  "startUtc": "2025-01-01T00:00:00Z",
  "endUtc": "2025-01-01T01:00:00Z",
  "schemaVersion": "node-raw-book-diffs-by-block-v1",
  "source": "示例分片，請改為已核對的來源批次及整理方法",
  "timeConvention": "UTC block_time",
  "kind": "native",
  "coverage": "complete",
  "gaps": [],
  "expectedRecords": 120
}
```

- Ethereum 設 network=ethereum、scope=mainnet，dataset 分別為 blocks、transactions、receipts 或 logs。startUtc 設為 UTC 整點，endUtc 為下一個整點。交易、收據及事件日誌按所屬區塊的 timestamp 歸入同一小時，沿用該小時的高度範圍。以 chain 物件取代 blockRange，含 chainId（1）、firstBlock、lastBlock、finalizedHeight 及 finalizedHash（0x 加 64 個十六進位字元）。區塊雜湊及完整性取自本次站外核對。
- Ethereum 區塊與收據採 native，交易採 native 或 extracted，事件日誌採 extracted。
- HyperCore 事件使用 kind=native，dataset 可為 raw-book-diffs、order-statuses 或 node-fills-by-block，均須提供 blockRange。舊市場、逐筆成交、帳戶回報與 L2 版本仍保留原檔，兩個語言的目錄都只展示目前資料集。
- 若來源在區間內遺失資料，coverage 設為 partial，gaps 依序填入一或多個帶 startUtc、endUtc、reason 的物件。僅在已獨立確認整個時段確實無事件時，才能將零筆事件檔列為 complete。
- 每個 network、dataset、scope 和分區鍵只發佈一個 ZIP。修正資料時用同一高度或同一時段重新執行 `publish`，網址和檔名維持不變。相同內容可重試，內容變更時同步更新 ZIP、清單和 SHA-256。`schemaVersion` 描述資料欄位格式。
- 發佈程式先在私有暫存目錄完成檢查與打包，再取得寫入鎖，逐檔替換 ZIP、manifest.json 和 catalog.json。若更新目錄失敗，程式會還原原有檔案。網站重新載入目錄即可看到更新。

公開目錄 `catalog.json` 與受保護的外部 `/archive/{path}/manifest.json` 列出 `path`、`fileName` 和 ZIP 的 `sha256`。下載 `/archive/{path}/{fileName}` 後用 `shasum -a 256` 或 `sha256sum` 核對 ZIP，解壓後再以包內 `manifest.json` 的 `memberSha256` 核對資料檔。

## 本機驗證

[打包與驗證工具](scripts/archive.py) 使用 Python 3 標準函式庫。[自動化測試](tests/test_archive.py) 在暫存目錄產生模擬資料，核對 ZIP 內容、SHA-256、UTC 分區、資料集欄位、重複發佈及失敗還原。測試不連接節點，無法確認真實鏈上資料是否完整。

在倉庫根目錄執行以下指令，可檢查[帳號與網路授權](tests/test_access.py)、打包、雙語文案、網站轉寫，以及[清單、日期篩選與跨時段重播](tests/catalog.test.mjs)。

```sh
cd atlas-site
python3 -m venv .venv
source .venv/bin/activate
python -m pip install -r access/requirements.txt
npm test
```

以下指令在 `atlas-site/` 使用[批次描述](tests/fixtures/blocks.json)與[兩筆模擬區塊](tests/fixtures/blocks.jsonl)試打包。`check` 只印出檢查結果，`publish` 會將測試 ZIP 寫入本機 `outputs/archive-demo/`，不會放進網站下載目錄。請勿將模擬資料發佈到正式儲存空間。

```sh
python3 scripts/archive.py check tests/fixtures/blocks.json tests/fixtures/blocks.jsonl
python3 scripts/archive.py publish tests/fixtures/blocks.json tests/fixtures/blocks.jsonl --store outputs/archive-demo
find outputs/archive-demo/published -name '*.zip' -exec unzip -l {} \;
```

## 內容來源與網站定位

### FonsLab 官網與 Git 核對

2026-12-04 以本地 Git 版本 02e2654 對照 fonslab.com 實際回傳的首頁。兩者依序是首屏、機構概要、投資路徑、四個投資領域、三項團隊優勢與聯絡區。從 Git 取出的 32 段概要欄位、卡片標題及描述皆可在官網正文找到。結論適用於可見首頁內容；線上建置版本的識別仍須由部署紀錄確認。參考 [FonsLab 官網](https://www.fonslab.com/) 與 [對照的 Git 版本](https://github.com/MirrorDM/fonslab-website/tree/02e2654e975b9f2139ba9ef9177651767f06ea65)。

原站用暖白底、鼠尾草綠、襯線標題與建築攝影介紹投資業務。Atlas 沿用這組視覺語言，以機構研究問題、原始紀錄、品質核對和研究團隊串連各章節。首屏按清單狀態連到規格或資料集，資料涵蓋範圍中各項連到獨立詳情頁。

### Atlas 項目書如何對應網站

新增能力須先核對實際交付狀態，再同步更新兩種語言。項目角色來自項目書，學術職銜及學歷參照澳門大學的[周笑波](https://fic.um.edu.mo/people/waynexzhou/)和[王也](https://fic.um.edu.mo/people/wangye/)個人頁。系別和現任行政職務另核對[計算機科學系師資](https://fic.um.edu.mo/csc/acadstaff/)及[學院主管名錄](https://fic.um.edu.mo/about/deans-department-heads-and-center-directors/)。

| 投影片 | 項目書內容 | 網站處理 |
| --- | --- | --- |
| 1–4 | 面向專業用戶與 AI Agent 的金融情報基礎設施。團隊指出傳統金融、鏈上資料與機構知識分散，研究過程需要可追溯來源和治理。 | 首頁介紹項目對象與目的，首期聚焦可下載、可引用、可核驗的原始資料。 |
| 5–8 | 整體產品包括資料層、金融智能、可信調用治理與應用接入。場景涵蓋研究助手、DeFi 情報、知識庫與 Agent 資料服務。 | 第一階段聚焦歷史原始資料、資料字典與檔案交付。其他構想未列為現有能力或公開承諾。 |
| 9–12 | 資料融合需要實體識別、時間序列、語義標籤與來源管理。鏈上原始紀錄先經解析，再形成資金流、協議畫像等情報。另介紹內建助手的治理以及澳門大學研究團隊。 | 保留可回溯的原生欄位和時間，標示整理、攤平及重建方式。團隊區按項目書列出周笑波與王也的項目角色。 |
| 13–15 | 商業規劃包括終端訂閱、機構部署、治理及資料服務，由澳門與橫琴試點延伸到大灣區。 | 介紹服務對象和澳門研究背景。橫琴與大灣區僅列交流意向和研究需求，不宣稱已有合作。 |
| 16–19 | 路線分原型、試點、產品化，並列預算、預期成果及願景。 | 路線圖是項目規劃。第一版可驗收的交付是每個資料分區的檔案、時段、來源與校驗碼。 |

### 小時檔發佈前的分層核驗

`check` 和 `publish` 使用相同的逐行核驗。新檔的內外 Manifest 有 `quality.checks`，只記錄實際執行的單檔檢查。保留原始 JSONL，另從標準化關聯欄位按順序計算 SHA-256。Ethereum 需完整的區塊、父區塊及交易雜湊，交易和收據須含 blockHash、blockNumber 和 transactionIndex。事件須含所屬交易、logIndex、address、topics、data。區塊內位置從零開始，partial 檔可跳過已申報的缺口。HyperCore 的 perp-btc 對應 BTC，spot-123 對應 @123，mainnet 表示不按市場篩選。其他自訂分區需要在描述中設定 market 為原始代碼。

`publish` 在目錄鎖內比對已存在的完整檔案。相鄰小時核對高度和可得的父雜湊。同市場及小時比對區塊範圍，Blocks、Transactions、Receipts 交叉核對 transactionsDigest，Receipts 和 Logs 交叉核對 logsDigest。兩端備齊才比對，缺檔、partial 和沒有摘要的舊包不構成核驗證明。若多個相關檔案要一起更正，請在獨立的儲存目錄重建、核對，再整體切換。

站外仍須核對原始節點、最終確認錨點、實際快照區塊時間與完整來源。目錄按 network、dataset、scope 分別核對已知首末時段；首末界線外未確認供應的時間不列為缺檔。零紀錄、整份缺失、單檔內缺口分開顯示。ABCI State 以高度識別，不計入預期小時數。

### 公開摘要及分月索引

先更新自建服務，再在打包主機用既有資料目錄執行一次 `python3 scripts/archive.py reindex --store "$ATLAS_STORE"`。不改 ZIP、網址或校驗碼。日後每次 publish 都同步維護摘要、變動月份的 JSON 和完整目錄。清單和索引只可放公開資料。若清單較舊且沒有 summary.json，網站在收到 404 後回讀原有 catalog.json。

首頁與指南只讀 summary.json。目錄預設讀每個分區最近有資料的月份，指定 UTC 時段後只取相交月份。快照可由高度或指定時刻決定月份，沒有精確時間的舊資料放在 legacy.json。使用「更新目錄」可重新核對。分月檔的 SHA-256 必須與摘要相符，跨批次、檔案不完整或逾時均顯示重試提示。公開 JSON 支援條件式重新驗證。若由其他主機同步，不要改寫 JSON 空白或換行。

### 雙語搜尋、機構聯絡及瀏覽器驗收

網站含 26 個中英文頁面，正式建置同時產生 sitemap.xml 和 robots.txt。搜尋結果網址預設使用 https://atlas-finance-nine-delta.vercel.app。若正式入口更改，請在建置環境設置 `ATLAS_PUBLIC_ORIGIN` 為不含路徑的 HTTPS 來源。每頁使用自身 canonical、英文及繁中絕對替代網址和英文 x-default。預覽環境禁止索引。網址規則參考 [Google 多語網站指引](https://developers.google.com/search/docs/specialty/international/localized-versions)。

正式支援頁、使用條款及隱私說明確認後，可分別設定 `NEXT_PUBLIC_SUPPORT_URL`、`NEXT_PUBLIC_TERMS_URL` 及 `NEXT_PUBLIC_PRIVACY_URL`。只接受公開 HTTPS 網址。未設定的連結保持隱藏。授權範圍由機構與 Atlas 另行確認，網站不自動扣款。

在本機以沒有正式網站或資料主機設定的環境建置。下列額外測試需要 Playwright、瀏覽器套件和本機回環連接埠。測試帳號、驗證碼與合成 ZIP 僅存在於測試目錄。每個引擎會核對 26 頁、6 種寬度、語言切換、申請、管理員核帳、下載校驗與撤銷。

```sh
npm run build
ATLAS_TEST_HTTP=1 npm test
python3 -m pip install playwright
python3 -m playwright install chromium webkit firefox
python3 tests/browser_smoke.py --engine chromium --axe
python3 tests/browser_smoke.py --engine webkit
python3 tests/browser_smoke.py --engine firefox
```
