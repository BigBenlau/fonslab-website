# Atlas 帳號與付費下載

英文及繁中網站共用帳號。使用者可先瀏覽資料目錄、涵蓋範圍、缺口及校驗碼。下載 ZIP、舊格式檔案和外部 `manifest.json` 都要由自建資料伺服器核對該網路的權限。網站不處理金流，收款由管理員在站外核對。

## 管理員核帳

以下指令在資料伺服器的 `atlas-site/` 執行，使用與服務相同的虛擬環境及 `ATLAS_DB`。網頁沒有管理員或自助開通介面。以下地址、識別碼、收款編號與時間僅示範格式。

1. 使用者建立帳號後，管理員在資料主機執行以下指令。註冊產生 verify 待辦，忘記密碼則產生 reset 待辦。只把驗證碼寄到指令輸出的註冊地址，不接受代收地址。請勿記錄終端輸出或把驗證碼放在網址。每次發碼會使同用途舊碼失效，有效期 30 分鐘。使用者在「我的帳號」完成驗證，或在「忘記密碼」完成重設。重設會登出所有裝置，撤銷既有票證。參考 [OWASP 帳號復原](https://cheatsheetseries.owasp.org/cheatsheets/Forgot_Password_Cheat_Sheet.html)。

```sh
python -m access init
python -m access requests
python -m access issue-code researcher@example.org --purpose verify
# 僅處理已申請重設的帳號時執行
python -m access issue-code researcher@example.org --purpose reset
```

   使用者驗證後可按已有上架資料的網路申請，管理員用 requests 查看待辦，透過註冊電郵跟進。申請本身不授權。請在收款前確認機構或個人使用、可否轉發、歷史範圍及期限。新收款登記需要已驗證信箱，既有有效權限保持不變。共用服務帳戶請為各操作員設定 ATLAS_OPERATOR。撤銷可用 --reason 記錄原因。
2. 管理員獨立核實付款人、款項、訂單範圍和有效期，再用 `status` 核對帳號。用戶須先以驗證碼證明電郵所有權。不可單憑電郵、截圖或用戶自報已付款開通。
3. 根據已核實的收款紀錄執行對應指令。使用者更新帳號狀態即可看到兩個網路的權限及 UTC 到期時間。

```sh
source .venv/bin/activate
export ATLAS_DB=/srv/atlas-private/accounts.sqlite3
python -m access status researcher@example.org

# 只開通 Ethereum，至 2027 年 2 月 1 日 00:00 UTC 前
python -m access confirm-payment 0123456789abcdef --email researcher@example.org \
  --network ethereum --reference INV-001 --until 2027-02-01T00:00:00Z

# 另一張已核實的收據，獨立開通 HyperCore
python -m access confirm-payment 0123456789abcdef --email researcher@example.org \
  --network hypercore --reference INV-002 --until 2027-03-01T00:00:00Z

# 查看兩個網路及歷次收款
python -m access status researcher@example.org

# 只撤銷 Ethereum，保留 HyperCore
python -m access revoke 0123456789abcdef --network ethereum
```

- `--network` 必填。單筆收款涵蓋兩個網路且到期時間相同時，可選 `both`。不同到期時間以各自的收款明細編號登記。用 `revoke ID --network both` 可一併停用。
- `--until` 使用 UTC，**不包含**該時刻。首次登記須在未來。如確定不設期限，才改用 `--no-expiry`。同一網路如有多筆有效紀錄，以最晚期限為準，含不設期限的紀錄則持續有效。
- `--reference` 使用不含支付憑證的唯一收款或明細編號。相同內容重跑只登記一次。已登記的編號不可轉給另一帳號、追加網路或修改有效期。續期使用新的已核實收款編號。
- 撤銷會停用該網路所有現行授權及已發出的相關權杖，另一網路照常使用。每次新下載及續傳都重新核對。已傳出的資料無法收回，既有傳輸不會被中途切斷。
- 未設定付款說明網址時，管理員按申請紀錄聯絡用戶。本版不自動寄信、線上收款或續費。

## 本機預覽與測試

在 `atlas-site/` 使用 Node.js 22.13 以上、Python 3.10 以上與 SQLite 3.35 以上。伺服器及打包工具使用 Unix 檔案鎖，適用於 Linux 和 macOS。確保沒有設定指向正式站的 `NEXT_PUBLIC_ARCHIVE_BASE_URL` 和 `ATLAS_ACCESS_ORIGIN`。

```sh
npm ci
python3 -m venv .venv
source .venv/bin/activate
python -m pip install -r access/requirements.txt
npm test
npm run build
python -m access.preview --port 3000
```

用 [英文下載頁](http://127.0.0.1:3000/data/) 或 [繁中下載頁](http://127.0.0.1:3000/zh/data/) 測試，網址須使用 `127.0.0.1`。預覽只監聽本機，使用獨立帳號庫和空目錄。`npm run dev` 只供頁面開發。

若要驗證完整下載，在另一個終端進入 `atlas-site/`。以下資料為模擬檔，僅限本機。先使用測試電郵在頁面註冊，再將上述管理指令換成實際測試帳號與測試收據。

```sh
source .venv/bin/activate
export ATLAS_DB="$PWD/outputs/member-preview/accounts.sqlite3"
python -m access status researcher@example.org
python scripts/archive.py publish tests/fixtures/blocks.json tests/fixtures/blocks.jsonl \
  --store outputs/member-preview/store
```

重新整理下載頁。訪客和只開通 HyperCore 的帳號都無法下載此 Ethereum 範例。開通 Ethereum 後可下載並比對 SHA-256。勿將測試帳號、暫存目錄或資料庫發佈至正式環境。

## 自建資料伺服器

正式環境需要 HTTPS。假設網站為 `https://atlas.example.org`，檔案服務為 `https://data.example.org`。可將網站來源改成實際 Vercel 正式網址，須與瀏覽器的 Origin 完全相同，無路徑及結尾斜線。

### 1. 啟動驗證服務

以非 root 的專用帳戶執行。帳號庫放在僅該帳戶可存取的本機持久目錄，使用 SQLite WAL，請定期以 SQLite 的備份功能備份。服務只需讀取已發佈的檔案，發佈工具另由有寫入權限的帳戶執行。伺服器不需安裝前端依賴。

```sh
# 在 atlas-site/，以服務帳戶執行
sudo install -d -m 0700 -o "$(id -un)" -g "$(id -gn)" /srv/atlas-private
python3 -m venv .venv
source .venv/bin/activate
python -m pip install -r access/requirements.txt

export ATLAS_SITE_ORIGIN=https://atlas.example.org
export ATLAS_STORE=/srv/atlas-store
export ATLAS_DB=/srv/atlas-private/accounts.sqlite3
export ATLAS_USE_X_ACCEL=1
export ATLAS_TRUST_PROXY=1

python -m access init
gunicorn --no-control-socket --bind 127.0.0.1:8081 --workers 2 'access.server:create_app()'
```

正式常駐執行時將相同工作目錄、環境變數和啟動指令交給服務管理器。不要公開 8081。只有反向代理會覆寫 `X-Real-IP` 且後端只允許該代理存取時才能啟用 `ATLAS_TRUST_PROXY`。經 Vercel 代理時，來源位址可能由多個使用者共用。請留意登入限速及 429 回應。

### 2. 限制 Nginx 檔案入口

**先停用所有直接公開檔案的舊入口**，包括舊的 `/archive/` 靜態對映、物件儲存公開讀取、其他主機名稱及 CDN 快取。清除先前快取的原始檔。不要把 `published/`、帳號庫或其上層設為網站根目錄。

將 [archive.locations.conf](../nginx/archive.locations.conf) 複製至資料主機，在已配置 TLS 的 HTTPS `server` 區塊內引入。使用自訂儲存位置時，將 `alias` 改為相同的 `$ATLAS_STORE/published/` 實體路徑，保留末尾斜線。Nginx 需有檔案讀取權限。

```sh
sudo install -m 0644 nginx/archive.locations.conf /etc/nginx/snippets/atlas-archive.conf
```

```nginx
# 放在 data.example.org 的 HTTPS server 區塊內
include /etc/nginx/snippets/atlas-archive.conf;
```

```sh
sudo nginx -t && sudo systemctl reload nginx
```

`/archive/catalog.json`、`/archive/summary.json` 和 `/archive/indexes/` 下指定格式的月份 JSON 公開且允許跨站讀取，請勿在來源、缺口說明或其他欄位填入私人資料。其餘下載均須通過驗證。Nginx 的 [internal 位置](https://nginx.org/en/docs/http/ngx_http_core_module.html#internal) 只接受由授權服務發出的內部轉送。若不使用 Nginx 的檔案加速，設 `ATLAS_USE_X_ACCEL=0` 並將下載請求交給同一驗證服務。請勿對帳號、受保護下載或權杖啟用快取或記錄請求本文、Cookie、Authorization。

### 3. 設定 Vercel

Vercel 的 Root Directory 使用 `atlas-site`。在 Production 環境設定以下值後重新建置。兩個主機名稱都要換成自己控制的正式來源，測試部署應使用獨立測試帳號庫及相符的來源設定。

| 環境變數 | 示例 | 用途 |
| --- | --- | --- |
| `ATLAS_ACCESS_ORIGIN` | `https://data.example.org` | 帳號服務來源，無路徑及結尾斜線 |
| `NEXT_PUBLIC_ARCHIVE_BASE_URL` | `https://data.example.org/archive/` | 同一主機的清單與受保護下載路徑 |
| `NEXT_PUBLIC_PAYMENT_URL` | 選填，公開的 HTTPS 付款說明網址 | 設定後顯示「付款說明」，不會自動開通任何網路 |

[vercel.ts](../vercel.ts) 使用 [Vercel 動態設定](https://vercel.com/docs/project-configuration/vercel-ts) 和 [外部轉寫](https://vercel.com/docs/rewrites)，保留靜態匯出，僅代理十個 `/access/` 帳號端點。瀏覽器向網站同源登入，資料庫只在自建伺服器。若未指定帳號服務，網站不會轉送密碼。網站與檔案站之間不要將 Referrer-Policy 改為 no-referrer，否則瀏覽器表單可能缺少有效的 Origin。

- 密碼使用 Argon2id 雜湊。正式登入使用 Secure、HttpOnly、SameSite=Lax 的同源 Cookie，期限 12 小時。每次下載核對目前權限，參見 [OWASP 密碼保存](https://cheatsheetseries.owasp.org/cheatsheets/Password_Storage_Cheat_Sheet.html) 與 [授權檢查](https://cheatsheetseries.owasp.org/cheatsheets/Authorization_Cheat_Sheet.html)。
- 瀏覽器取得有效 60 秒的單次檔案票證，再用 POST 直接向自建資料站領取檔案。票證綁定工作階段、網路、檔案和清單校驗碼。大檔案不經 Vercel。
- 命令列在「我的帳號」取得 15 分鐘權杖。用 `Authorization: Bearer` 傳送，請勿貼進網址、清單或程式碼。權杖限產生時有效的網路，新增網路後須重新產生。新權杖會取代同一工作階段的舊權杖。登出會使該工作階段所有票證和權杖失效。
- 清單和複製的連結不含權杖。自建檔案站獨立於網站時，請從網站按下載，或使用附帶有效權杖的命令列。

### 4. 正式環境驗收

在無登入 Cookie 的終端測試。將 `RESOURCE` 換成清單中實際的 `path/fileName`。清單應回傳 200，無憑證存取檔案應回傳 401，內部路徑應回傳 404。網站的 session 查詢應回傳空帳號。請另核對所有舊資料網址均無法匿名取得檔案。

```sh
DATA=https://data.example.org
SITE=https://atlas.example.org
RESOURCE='path/fileName'
curl -fsS "$SITE/access/session"
curl -sSI "$DATA/archive/catalog.json"
curl -sSI "$DATA/archive/$RESOURCE"
curl -sSI "$DATA/_atlas_files/$RESOURCE"
```

實際使用兩個測試帳號分別開通 Ethereum 和 HyperCore，交叉驗證 ZIP、外部清單、命令列與到期／撤銷狀態。未通過前不要開放正式檔案。

### 5. 交付檢查、備份與回復

在獲授權的測試主機設定 SITE、DATA 及 RESOURCE 後執行。舊檔案網址可用多個 --legacy 指定。檢查拒絕重新導向，不向舊站傳送憑證。正式啟用前須另核對所有歷史公開入口及清除 CDN 快取。

```sh
ATLAS_TEST_HTTP=1 npm test
python3 scripts/check_delivery.py --site "$SITE" --data "$DATA" --resource "$RESOURCE" --legacy "$OLD_ZIP"
# 從測試帳號產生短效權杖，在 Bash 或 Zsh 互動輸入
read -rs ATLAS_TOKEN
ATLAS_TOKEN="$ATLAS_TOKEN" python3 scripts/check_delivery.py --site "$SITE" --data "$DATA" \
  --resource "$RESOURCE" --paid --sha256 "$EXPECTED_ZIP_SHA256"
unset ATLAS_TOKEN
python3 -m access backup /srv/atlas-private/backup-2026-12-17.sqlite3
```

付費檢查會先驗證 Range，再串流整份 ZIP 核對 SHA-256。只測試 Range 可省略 --sha256。續傳時在 curl 加上 `-H "X-Atlas-SHA256: $EXPECTED_ZIP_SHA256"`，若收到 409，請重新核對清單，以新檔名從頭下載。不要把舊的部分內容接到已更正的檔案。

請把備份放在網站和公開資料目錄之外。指令不覆寫舊檔案，會核對 SQLite 完整性及清除工作階段、票證和驗證碼。備份仍含帳號與收款資料，須限制權限。回復時先停用舊服務，將備份複製到全新的私有路徑，將 ATLAS_DB 指到該檔案，再執行 init。核對備份時間之後的所有收款及撤銷紀錄，補登異動再恢復服務。請勿在現用的 SQLite WAL 檔案旁直接覆蓋資料庫。
