# Email 通知基礎

Issue #86 建立 `pending -> in_progress` 的 Email tracer。Ticket 狀態由 Postgres trigger 產生 delivery，Edge Function 只接受持有內部 service secret 的呼叫，再透過 Resend 寄送繁中 HTML 與 plain text Email。

Issue #87 加入持久化回收：暫時性寄送失敗會依約五分鐘、十五分鐘、一小時與六小時排定下次嘗試；`pg_cron` 每五分鐘接手 pending、已到期 failed 與逾時卡住的 sending delivery。每筆 delivery 最多五次 claim 嘗試，達上限後保留為 failed。Resend 的永久 4xx 錯誤不會進入持久重試。

Issue #89 加入 `new_ticket` 事件：Ticket 會在必要資料與報修照片提交完成後設定 `notification_ready_at`，trigger 只對符合 Category、active 且已訂閱的 Technician 建立 delivery，並以 Email 呈現最多 160 字的問題描述摘要，不包含 Reporter 電話或 Email。

同一 readiness 點也會產生 `report_submitted` Submission Confirmation：以 `reporter_email` 為收件人，歸入 Reporter 的 own-status 偏好項目，讓匿名報修者也收到報修成功確認。

Ticket 通知使用 Recipient Role 決定收件者語意：Technician 自主接單建立 `in_progress`，管理員指派才建立 `assigned`；同一個 Account 同時是 Reporter 與 Technician 時，兩種 role 可各自建立 Email Delivery。Email copy 由 event type 與 recipient role 決定，不使用 fallback；`notification_log` 保存 `recipient_role`，claim RPC 會回傳給 `send-ticket-email`。

## Discord 社交通知

Issue #209 讓個人設定綁定一個自己的 Discord Webhook。Database 沿用同一份 `notification_log`，新增 `channel`、`target_fingerprint` 與 `recipient_role`：Email row 以 event + recipient Email + recipient role 為單位，Social row 以 event + Discord Webhook target 為單位，因此多個 Account 綁定同一個 target 時同一事件只建立一筆 Social Delivery。

綁定前會先 POST 一則測試訊息，只用 `service_role` 保存 URL、不可逆 SHA-256 fingerprint 與 default-off 的 Social Notification Switch；personal settings 只顯示是否綁定，不會回傳或記錄 URL。綁定嘗試由 `reserve_social_webhook_attempt` 以 15 分鐘最多 5 次把關。

Sender 是獨立的 `send-ticket-social`，同樣只接受內部 service secret。它 claim Social Delivery，用 `resolve_social_notification_target` 解析 target 對應、active、enabled 且事件偏好啟用的 Account，再 POST Discord Webhook，訊息為 Discord Embed（左側色條與粗體狀態標題、短編號、類別、地點、更新時間，標題可點開追蹤連結），並固定 `allowed_mentions.parse = []`；Discord 429/5xx 與網路錯誤沿用既有持久重試，其他 4xx 為 terminal failure。

收件規則沿用 In-app Notification：新 Ticket 送 active Admin 與訂閱該 Category 的 active Technician，狀態變更送 assigned Technician、登入 Reporter 與 active Admin。狀態與指派通知三個通道皆不排除操作者。匿名報修者只走 Email，不會產生 Social Delivery。偏好依 recipient role、項目與 channel 分開保存；own-status 一律使用 Reporter recipient role，即使該帳號是 Admin 或 Technician。同一事件有多個 role 項目符合時，任一項目對該 channel 開啟就會送出；共用 Discord target 時，任一綁定帳號對該事件/channel 開啟即可送出。

## 逾期與維修期限延長通知

Pending / In Progress Ticket 的逾期時鐘與 SLA Extension 存在 `ticket_overdue_state`；Pending 三日、In Progress 七日。SLA Extension 會替換逾期邊界，只允許 Admin 或負責 Technician 設定，只有 Admin 可清除，並以 `status_change` 記事留下期限、原因與處理者。

`pg_cron` 每日 01:00 UTC 執行 `notify_overdue_tickets()`，對剛逾期或 SLA Extension 逾期的 Ticket 建立 `ticket_overdue`；設定 SLA Extension 後立即建立 `ticket_sla_extended`。兩種事件都送 active Admin，並分別使用 overdue 與 SLA-extension 偏好項目；去重鍵包含事件時間，因此新的逾期邊界會再次通知，舊事件不會重播。

## 必要 secrets

在 Supabase Vault 建立下列兩個 secret，兩者都不得寫入 repo：

- `repairhub_project_url`：專案 API URL，例如 `https://<project-ref>.supabase.co`
- `repairhub_edge_function_secret`：DB 呼叫 Edge Function 的隨機內部 secret

Edge Function secrets：

- `REPAIRHUB_EDGE_FUNCTION_SECRET`：必須與 Vault 的 `repairhub_edge_function_secret` 完全相同
- `RESEND_API_KEY`
- `RESEND_FROM`
- `RESEND_REPLY_TO`
- `APP_BASE_URL`

Vault 的值必須是純文字。若以 bytea 存入（`vault.secrets.secret`），`vault.decrypted_secrets` 會是
`\x...` 轉義字串：`repairhub_project_url` 會讓 `net.http_post` 丟 `invalid URL ...: Bad scheme`，
`repairhub_edge_function_secret` 會讓 Edge Function 回 401，兩者都會讓 trigger 中斷 Ticket 寫入。
可用下列語句檢查是否為純文字：

```sql
select name, decrypted_secret like 'https://%' as is_plain_url
from vault.decrypted_secrets where name like 'repairhub%';
```

部署前請先撤銷或輪替舊版 Edge Function 曾使用的 Resend API key，再設定只用於此版本的 `RESEND_API_KEY`。

本機可建立 `supabase/functions/.env`，內容可參考 `supabase/functions/.env.example`。此檔案已加入 `.gitignore`。

## 部署

正式環境請執行互動式 provisioning wizard；它會開啟外部服務頁面、以隱藏輸入收集 secrets、寫入已 gitignore 的 `supabase/functions/.env`，並依序部署 Edge Function、migration 與 cron。

```bash
bash scripts/setup-email-notifications.sh
```

Wizard 會依下列順序處理：

1. 建立 南臺校園維修通報系統 專用的 scoped Supabase access token，並驗證 `notify.monyu.dev` 的 SPF、DKIM 與 DMARC。
2. 建立限制在 `notify.monyu.dev` 的 Resend sending key，設定 Edge Function secrets 與 Supabase Vault。
3. 先部署新版 `send-ticket-email`，再收斂既有 production 的 `pg_net` schema，最後套用 migration 與 retry cron。
4. 以真實可收信地址完成核心通知事件、重播去重與暫時性失敗 retry 的 E2E。

不要在正式環境使用 `supabase login`，因為瀏覽器登入流程會建立全帳號權限的 token。`SUPABASE_ACCESS_TOKEN` 與資料庫密碼只存在於該次 shell 環境，不會寫入 repo。`RESEND_REPLY_TO` 必須是可收信的監控信箱。

目前所有通知事件（`new_ticket`、`report_submitted`、`assigned`、`pending`、`in_progress`、`completed`、`closed`、`cancelled`、`ticket_overdue`、`ticket_sla_extended`）都不接收 Resend delivery webhook，這點與 Issue #32 的 out-of-scope 一致；重播去重由 `notification_log` 的 claim 邊界驗證，因此不需要建立沒有 consumer 的 webhook secret。

## Production E2E

Wizard 最後會要求部署者建立一筆真實測試 Ticket，依序確認（Email 與 Social 兩個通道分別驗證，偏好依收件角色分開）：

- 符合 Category 的 active Technician 與 active Admin 收到 `new_ticket`。
- 已綁定且開啟 Social Notification Switch 的帳號在 Discord 收到對應 Social Notification，訊息不含 Reporter 聯絡資訊或完整描述。
- Reporter 收到 `report_submitted`；匿名報修者以 Email 收到，不會產生 Social Delivery。
- 指派後被指派技師收到 `assigned`；技師自接為 `in_progress`；狀態變更（`pending`／`in_progress`／`completed`／`closed`／`cancelled`）依收件角色送達 Reporter、指派技師與 Admin，同一帳號跨角色時依各自角色偏好判斷。
- Email 文案依收件角色分開渲染；Discord 訊息為 embed、含短編號與追蹤連結，且 `allowed_mentions.parse = []`。
- `ticket_overdue` 與 `ticket_sla_extended` 由 cron 與 SLA Extension 流程觸發：可將測試 Ticket 的逾期邊界調近後驗證 Admin 收件，或以 `supabase/tests/role_aware_ticket_notifications_smoke.sql` 驗證。
- Ledger 的每筆 delivery 都是 `sent`，且 `resend_message_id` 已寫回。
- 重播已寄送的 delivery 不會再產生 Email。
- 模擬一筆暫時性失敗的 delivery 後，retry 路徑可送到 `sent`，或永久失敗會留下可診斷的 terminal state。
- `anon` 與 `authenticated` 無法讀取 `notification_log`，且 Supabase security advisors 沒有新增通知相關 finding。

密碼、API key、webhook secret 與 access token 都不得貼進 issue、PR、commit 或任何 tracked file。

## 驗證

```bash
npx --yes deno test supabase/functions/tests/delivery-execution-test.ts
npx --yes deno test supabase/functions/tests/send-ticket-email-test.ts
npx --yes deno check --frozen-lockfile supabase/functions/send-ticket-email/index.ts
```

SQL integration smoke check 位於 `supabase/tests/notification_foundation_smoke.sql`。它會建立暫時 fixture、執行檢查後 `ROLLBACK`；只可在 disposable DB 或已確認可安全交易的環境執行。
Retry 行為的 SQL integration smoke check 位於 `supabase/tests/notification_retry_smoke.sql`，同樣會在交易內驗證 claim、attempt limit 與 cron scheduling 後 `ROLLBACK`。
新 Ticket 收件人篩選的 SQL integration smoke check 位於 `supabase/tests/new_ticket_notification_smoke.sql`，會在交易內驗證 readiness gate、active/subscribed Technician 篩選與 delivery 去重後 `ROLLBACK`。
Role/channel 偏好與 status eligibility 的 SQL smoke check 位於 `supabase/tests/role_channel_notification_preferences_smoke.sql`，會在交易內驗證 nested override、legacy fallback 與 role/channel eligibility 後 `ROLLBACK`；偏好投影（preference projection）的 TS↔SQL 對拍案例併入 `supabase/tests/notification_preference_smoke.sql`，於同一交易內驗證 legacy fallback、nested key 缺漏與 own_ticket_status reporter-group 語意後 `ROLLBACK`。
Role-aware claim/assignment 的 SQL smoke check 位於 `supabase/tests/role_aware_ticket_notifications_smoke.sql`，會在交易內驗證 event 語意、三通道收件、recipient role 與 claim RPC 後 `ROLLBACK`。
社交通知的 Sandbox/DB smoke 位於 `supabase/tests/notification_social_queue_smoke.sql`、`supabase/tests/notification_social_ticket_status_smoke.sql`、`supabase/tests/social_webhook_binding_smoke.sql`；執行時需先套 #210/#211 migration，再於同一 transaction 後 `ROLLBACK`。Edge Function 測試：

```bash
npx --yes deno test --config supabase/functions/send-ticket-social/deno.json supabase/functions/tests/send-ticket-social-test.ts
npx --yes deno check --config supabase/functions/send-ticket-social/deno.json supabase/functions/send-ticket-social/index.ts

Ticket Event catalog（identity / presentation）與 fixture 對拍：

```bash
npx --yes deno test --allow-read supabase/functions/tests/event-catalog-test.ts
npx tsx --test src/lib/notifications/ticket-events.test.ts
```

兩側測試皆以 fs 讀取 repo 根層的 `tests/fixtures/ticket-events.fixture.json`（event ids + inApp 位元）；label/subject/顏色不進 fixture。
根層 `tests/fixtures/` 是跨 runtime（app/edge）共享 fixture 的例外目錄；其餘測試仍依 AGENTS.md 共位於來源旁。
```
