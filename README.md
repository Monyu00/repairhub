# 南臺校園維修通報系統

校園設施報修與維修追蹤平台：從報修到結案，全程看得見。

任何人都能用手機掃碼或網頁通報設施損壞（免登入或登入皆可），維修技師接單、回報進度並上傳完工照片，管理員掌握全域派工、設備履歷、公告與統計分析。

## 角色

- **Reporter（報修者）**：校園內的學生、教職員工與訪客。現場掃碼或開網頁即可通報，並追蹤修復進度、提供滿意度評分。
- **Technician（維修技師）**：內部維修團隊成員。瀏覽所屬分類的待修工單、自主接單（Claim）、記錄維修進度並附照片完工。
- **Admin（管理員）**：總務與設施管理主管。負責工單指派（Assignment）、退回待處理（Return to Pending）、設備與空間生命週期、批次匯入地點、設備與使用者、統計報表與系統公告。

## 核心能力

- **零阻力報修**：公開報修表與 QR Code 綁定地點／空間／設備，免登入也能在數十秒內完成通報；匿名寫入由 Cloudflare Turnstile 保護。
- **地點與設備兩級管理**：地點（Building）與空間（Space）組成場域樹，設備（Equipment）可各自綁定 QR Code 並累積維修履歷。
- **批次匯入**：管理員可用格式自由的 XLSX／CSV 批次建立地點、設備與使用者；已存在記錄會略過，並逐列回報建立、略過與失敗結果。匯入或重設的使用者帳號以完整 Email 作為預設密碼，必須先改密碼才能使用管理後台。
- 新增與重設的密碼最少 8 碼。
- **工單生命週期閉環**：接單、完工（須附照片與維修說明）、報修者確認或七日自動關單、未完成重開單（Reopen）。
- **逾期與維修期限延長**：待處理超過三日或維修中超過七日為逾期報修單（Overdue Ticket）；逾期不是新狀態。負責技師或管理員可設定維修期限延長（SLA Extension），只有管理員可清除，逾期通知會送到 Admin。
- **通知**：依收件角色（報修者／技師／管理員）區分通知內容：新工單送 Admin 與已訂閱分類的技師，狀態異動送指派技師、登入報修者與 Admin，逾期與 SLA 延長送 Admin。Email、站內與 Discord 三個通道的偏好依「角色 × 項目」分開開關；登入帳號可另綁 Discord Webhook 接收社交通知。派送失敗只記錄錯誤與重試時間，不中斷工單寫入。
- **管理後台**：待修佇列、工單詳情與時間軸、維修紀錄、QR Code 批次產生與匯出、Excel／PDF 報表、滿意度分析、公告與系統設定。
- **個人設定**：側欄使用者選單可更新基本資料、修改密碼、管理 Passkey、依角色與通道調整通知偏好、綁定 Discord Webhook 與刪除帳號。
- **響應式與主題**：手機現場操作、桌面管理中心兩種密度；淺色／深色模式與主題預設檔，全站使用語意化 CSS 變數。

## 技術棧

| 層級       | 使用技術                                                                            |
| ---------- | ----------------------------------------------------------------------------------- |
| 前端框架   | Next.js 16（App Router）、React 19、TypeScript strict                               |
| 樣式與元件 | Tailwind CSS v4、shadcn/ui（`radix-nova`）、lucide-react                            |
| 後端服務   | Supabase：Auth、Postgres（含 RLS）、Storage、`pg_net`、`pg_cron`、Vault             |
| 背景工作   | Deno Edge Functions：`send-ticket-email` 走 Resend；`send-ticket-social` 走 Discord |
| 資料視覺   | TanStack Table、Recharts、ExcelJS、jsPDF、qrcode                                    |
| 工具鏈     | Biome、husky + lint-staged、tsx                                                     |

本地元件放在 `src/components/ui/` 與 `src/components/calendar/`，任何客製化都在使用處進行，不修改這些目錄。

## 快速開始

```bash
npm install
npm run dev
```

開發伺服器預設在 <http://localhost:3000>。

常用指令：

| 指令                                   | 用途                           |
| -------------------------------------- | ------------------------------ |
| `npm run dev`                          | 啟動開發伺服器                 |
| `npm run build`                        | 產出正式版本（使用 Turbopack） |
| `npm run start`                        | 啟動正式版本                   |
| `npm run lint` / `npm run check`       | Biome 檢查                     |
| `npm run check:fix` / `npm run format` | 自動修正與排版                 |
| `npm run generate:presets`             | 重新產生主題預設檔             |

資料庫 migration 依時間排序放在 `supabase/migrations/`，套用方式與通知的正式環境佈建流程見 [docs/notifications.md](docs/notifications.md)。

## 專案結構

路由與領域邏輯採共置設計：畫面元件放在所屬路由的 `_components/`，Server Actions 放在 `_actions/`，跨路由共用才進 `src/components/` 與 `src/server/`。

<details>
<summary>展開專案結構</summary>

```text
.
├── .github/
│   └── workflows/             # CI
├── .husky/                    # Git hooks
├── docs/
│   ├── adr/                   # 架構決策記錄
│   ├── agents/                # Agent 協作與議題處理規範
│   ├── diagrams/              # 架構、資料模型與狀態機圖
│   └── performance/           # 效能診斷與驗收紀錄
├── src/
│   ├── app/
│   │   ├── (public)/          # 公開報修、查詢與登入
│   │   ├── (external)/        # 密碼重設與信箱驗證流程
│   │   ├── (main)/
│   │   │   ├── change-password/ # 個人與強制改密碼
│   │   │   └── dashboard/
│   │   │       ├── _actions/    # 儀表板 Server Actions 與資料載入
│   │   │       ├── _components/ # 儀表板共用元件
│   │   │       └── (app)/       # 管理員與技師功能頁
│   │   └── auth/               # Auth callback
│   ├── components/
│   │   ├── announcements/     # 公告共用元件
│   │   ├── calendar/          # 本地日曆元件
│   │   ├── personal-settings/ # 個人設定共用元件
│   │   ├── tickets/           # 工單共用元件
│   │   ├── turnstile/         # Cloudflare Turnstile 元件
│   │   └── ui/                # 本地 shadcn/ui 元件
│   ├── config/                # 全站設定與常數
│   ├── hooks/                 # 共用 React hooks
│   ├── lib/
│   │   ├── bulk-import/       # XLSX／CSV 解析與匯入
│   │   ├── fonts/             # 字型設定
│   │   ├── notifications/     # 通知事件、偏好與共用對映
│   │   ├── preferences/       # 偏好同步工具
│   │   ├── storage/           # Supabase Storage 工具
│   │   ├── supabase/          # Supabase clients 與查詢工具
│   │   ├── users/             # 使用者資料工具
│   │   └── utils/             # 一般工具
│   ├── navigation/
│   │   └── sidebar/           # 側欄導覽資料
│   ├── scripts/               # 主題預設與啟動腳本
│   ├── server/
│   │   ├── account/           # 帳號領域邏輯
│   │   ├── announcements/     # 公告領域邏輯
│   │   ├── auth/              # 認證與授權
│   │   ├── notifications/     # 通知領域邏輯
│   │   ├── personal-settings/ # 個人設定領域邏輯
│   │   └── tickets/           # 工單生命週期與查詢
│   ├── stores/
│   │   └── preferences/       # 前端偏好狀態
│   └── styles/
│       └── presets/           # 主題預設檔
├── supabase/
│   ├── functions/
│   │   ├── _shared/delivery/  # Edge Function 共用通知轉換與派送
│   │   ├── send-ticket-email/ # Email 通知
│   │   ├── send-ticket-social/ # Discord 通知
│   │   └── tests/             # Edge Function 測試
│   ├── migrations/            # 資料庫 schema 與政策
│   └── tests/                 # 資料庫測試
└── ...
```

</details>

## 環境變數

應用程式（`.env.local`，參考 [.env.local.example](.env.local.example)）：

| 變數                                   | 用途                                                                    |
| -------------------------------------- | ----------------------------------------------------------------------- |
| `NEXT_PUBLIC_SUPABASE_URL`             | Supabase 專案 URL（瀏覽器可見）                                         |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | 瀏覽器用的 publishable key                                              |
| `SUPABASE_SECRET_KEY`                  | 僅伺服端使用的 secret key，絕不可加 `NEXT_PUBLIC_` 前綴                 |
| `NEXT_PUBLIC_TURNSTILE_SITE_KEY`       | Cloudflare Turnstile 網站金鑰                                           |
| `TURNSTILE_SECRET_KEY`                 | Cloudflare Turnstile 驗證金鑰，Supabase Auth CAPTCHA 與應用伺服端須相同 |

Edge Function（`supabase/functions/.env`，已 gitignore，參考 [.env.example](supabase/functions/.env.example)）：

| 變數                                                 | 用途                                                    |
| ---------------------------------------------------- | ------------------------------------------------------- |
| `REPAIRHUB_EDGE_FUNCTION_SECRET`                     | DB 呼叫 Edge Function 的內部密鑰，須與 Vault 值完全相同 |
| `RESEND_API_KEY` / `RESEND_FROM` / `RESEND_REPLY_TO` | Resend 寄信設定（Email 通知）                           |
| `APP_BASE_URL`                                       | 郵件中的連結網域                                        |

Supabase Vault 另需兩個純文字 secret：`repairhub_project_url` 與 `repairhub_edge_function_secret`。兩者若以 bytea 寫入，`vault.decrypted_secrets` 會回報 `\x...` 轉義字串，導致 `net.http_post` 報 `invalid URL`、Edge Function 回 401，寫入時的 trigger 也會一併中斷；檢查與部署步驟見 [docs/notifications.md](docs/notifications.md)。

## 畫面結構

| 路徑                                            | 內容                                                    | 存取   |
| ----------------------------------------------- | ------------------------------------------------------- | ------ |
| `/`                                             | 首頁：服務說明與「我要報修」入口                        | 公開   |
| `/report`                                       | 報修表單（可選地點、空間、設備，支援上傳照片）          | 公開   |
| `/track`                                        | 報修進度查詢（免登入追蹤）                              | 公開   |
| `/login`、`/forgot-password`、`/reset-password` | 帳號流程                                                | 公開   |
| `/check-email`                                  | 註冊後等待信箱驗證                                      | 公開   |
| `/dashboard`                                    | 總覽：角色分流待辦卡、公告、快速入口                    | 登入   |
| `/dashboard/tickets`、`/dashboard/tickets/[id]` | 待修佇列與工單詳情（接單、完工、退回、取消）            | 登入   |
| `/dashboard/kanban`                             | 維修看板與表格視圖（技師自主接單與完工回報）            | 技師   |
| `/dashboard/my-tickets`                         | 我通報的工單                                            | 登入   |
| `/dashboard/equipment`                          | 設備與履歷管理（支援 XLSX／CSV 匯入）                   | 管理員 |
| `/dashboard/repair-records`                     | 維修紀錄查詢                                            | 登入   |
| `/dashboard/qr-codes`                           | QR Code 批次產生、列印與匯出                            | 管理員 |
| `/dashboard/reports`                            | 統計報表（Excel／PDF 匯出、滿意度）                     | 管理員 |
| `/dashboard/announcements`                      | 系統公告管理                                            | 管理員 |
| `/dashboard/settings`                           | 地點、空間、分類、人員與權限設定（支援 XLSX／CSV 匯入） | 管理員 |

## 系統架構

![南臺校園維修通報系統 系統架構](docs/diagrams/architecture.svg)

Mermaid 原始檔：[docs/diagrams/architecture.mmd](docs/diagrams/architecture.mmd)；圖表 HTML 來源：`docs/diagrams/architecture.html`。

前台與儀表板共用 Next.js App Router：公開頁面以匿名或登入身分讀寫 Supabase，`@supabase/ssr` 管理 session；儀表板依角色（technician／admin）限制可見範圍。寫入路徑集中在 Server Action 與 `src/server/tickets/lifecycle.ts`，工單照片走 Storage 的 `ticket-photos` bucket。資料庫觸發器負責通知派送，因此寄信失敗不會回滾工單。

## 資料模型

![南臺校園維修通報系統 資料模型](docs/diagrams/data-model.svg)

工單（Ticket）是聚合根：地點（Building）與空間（Space）組成兩級場域，設備（Equipment）掛在空間下並可被工單引用；技師透過 `technician_categories` 訂閱分類，這份訂閱同時決定新工單通知的收件人。工單照片（ticket_photos）以 phase 區分報修與完工。

![工單記事與通知](docs/diagrams/data-model-detail.svg)

工單的附屬表：`ticket_notes` 同時承載維修記事與 `status_change` 流轉紀錄（對照上面的狀態機）、`notification_log` 是 Email 與 Social 派送的帳務（含收件角色 `recipient_role`、重試次數與下次嘗試時間，對照通知派送流程）、`notifications` 是每個登入帳號的站內通知記錄、`social_webhooks` 保存 Discord Webhook 的服務端綁定與 target fingerprint、`social_webhook_attempts` 記錄綁定嘗試、`announcements` 由人員發布。圖分兩張是因為 Diagram Design 的 ER 上限為 8 個實體。

Mermaid 原始檔：[docs/diagrams/data-model.mmd](docs/diagrams/data-model.mmd)（列出全部 15 張表，含各表未畫進圖的欄位與 unique 條件）。實體定義以 `supabase/migrations/` 為準；各表共通的 `created_at` / `updated_at` 等稽核欄位未畫出。

## 工單狀態

![Ticket 工單狀態機](docs/diagrams/ticket-status.svg)

Mermaid 原始檔：[docs/diagrams/ticket-status.mmd](docs/diagrams/ticket-status.mmd)。

允許的流轉由 `src/server/tickets/lifecycle.ts` 統一檢查（錯誤碼 `INVALID_PREVIOUS_STATUS`），每筆流轉都會留下 `status_change` 記事；完工逾七日未回覆由 `pg_cron` 每日 03:00 UTC 自動結單。Pending / In Progress 另由 `ticket_overdue_state` 派生逾期時鐘與 SLA Extension，逾期仍是呈現與通知標記，不是狀態機的新節點。

## 通知與派送

![Ticket 通知派送流程](docs/diagrams/notification-pipeline.svg)

Mermaid 原始檔：[docs/diagrams/notification-pipeline.mmd](docs/diagrams/notification-pipeline.mmd)。

共用派送鏈為 `enqueue_notification_delivery` → `notification_log` → `invoke_notification_delivery` → `pg_net`。`channel=email` 送 `send-ticket-email` → Resend；`channel=social` 送 `send-ticket-social` → Discord Webhook。事件鍵與 `ON CONFLICT DO NOTHING` 保證同一 Email 收件者或 Discord target 不重複寄送；每筆 delivery 最多五次 claim，其間隔約五分鐘、十五分鐘、一小時與六小時，由 `pg_cron` 每五分鐘接手 pending、已到期 failed 與逾時卡住的 sending 項目。站內通知由同一組偏好與事件資料寫入 `notifications`，不經過外部派送鏈；`notification_log` 與站內通知皆記錄收件角色，偏好依角色 × 項目 × 通道分開判斷（ADR-0015）。`ticket_overdue` 由每日 01:00 UTC cron 派生檢查；`ticket_sla_extended` 在設定延長後即時觸發，兩者收件對象為 Admin，詳情、Discord 綁定與 Vault 檢查見 [docs/notifications.md](docs/notifications.md)。

## 開發規範

- 先讀 [AGENTS.md](AGENTS.md)：本版 Next.js 有破壞性變更，寫程式前請參考 `node_modules/next/dist/docs/` 的對應指南。
- UI 文案一律繁體中文，領域術語以 [GLOSSARY.md](GLOSSARY.md) 為準（Ticket、地點、空間、設備、接單、結案…）。
- 畫面元件放在所屬路由的 `_components/`，`page.tsx` 預設維持 Server Component；跨功能共用的元件才移到 `src/components/`。
- 樣式使用語意化 theme token，不寫死色碼；需要新顏色時從 Tailwind 預設調色盤命名取用。
- 提交訊息使用英文 Conventional Commits（例如 `fix(auth): allow any email domain`），PR 內容以繁體中文撰寫。
- 提交前由 husky 執行 lint-staged（`biome check --write`）。

## 文件

- [docs/notifications.md](docs/notifications.md)：Email 與社交通知、必要 secrets 與正式環境佈建
- [PRODUCT.md](PRODUCT.md)：產品定位、使用者與能力邊界
- [GLOSSARY.md](GLOSSARY.md)：領域詞彙與禁用詞
- [DESIGN.md](DESIGN.md)：設計系統 token
- [AGENTS.md](AGENTS.md)：給 agent 的專案規範

### 決策記錄

- [0001-supabase-over-firebase.md](docs/adr/0001-supabase-over-firebase.md)：後端選用 Supabase
- [0002-mixed-auth-anonymous-and-login.md](docs/adr/0002-mixed-auth-anonymous-and-login.md)：免登入通報搭配登入追蹤
- [0003-notifications-via-database-webhook.md](docs/adr/0003-notifications-via-database-webhook.md)：通知走資料庫觸發器
- [0004-optional-ticket-space.md](docs/adr/0004-optional-ticket-space.md)：空間欄位可為空
- [0005-notification-dispatch-failures-do-not-block-tickets.md](docs/adr/0005-notification-dispatch-failures-do-not-block-tickets.md)：派送失敗不阻斷工單
- [0006-open-registration-and-login-to-any-email-domain.md](docs/adr/0006-open-registration-and-login-to-any-email-domain.md)：開放任意網域註冊登入
- [0007-bulk-import-forces-password-reset.md](docs/adr/0007-bulk-import-forces-password-reset.md)：批次匯入使用者的預設密碼需強制重設
- [0008-cloudflare-turnstile-for-anonymous-writes.md](docs/adr/0008-cloudflare-turnstile-for-anonymous-writes.md)：匿名寫入用 Cloudflare Turnstile 保護
- [0009-notification-preferences-on-profiles.md](docs/adr/0009-notification-preferences-on-profiles.md)：通知偏好存在個人檔案
- [0010-in-app-notifications-share-email-subscription-data.md](docs/adr/0010-in-app-notifications-share-email-subscription-data.md)：站內通知共用 Email 的訂閱與偏好資料
- [0011-supabase-auth-passkeys.md](docs/adr/0011-supabase-auth-passkeys.md)：Passkey 登入與個人設定管理
- [0012-social-notifications-via-discord-webhooks.md](docs/adr/0012-social-notifications-via-discord-webhooks.md)：社交通知走帳號綁定的 Discord Webhook
- [0013-optional-reporter-contact-info.md](docs/adr/0013-optional-reporter-contact-info.md)：報修者聯絡資訊可為空
- [0014-overdue-tickets-as-derived-state.md](docs/adr/0014-overdue-tickets-as-derived-state.md)：逾期報修單是派生狀態
- [0015-role-and-channel-notification-preferences.md](docs/adr/0015-role-and-channel-notification-preferences.md)：通知偏好改為依收件角色 × 項目 × 通道（取代 ADR-0009／0010 的偏好形狀）
- [0016-avatar-url-on-profiles.md](docs/adr/0016-avatar-url-on-profiles.md)：頭像存放 avatars bucket、profiles.avatar_url 為單一真相
- [0017-notifications-dispatch-through-one-eligibility-module.md](docs/adr/0017-notifications-dispatch-through-one-eligibility-module.md)：Ticket 通知集中由一個派送模組解析收件者與偏好
