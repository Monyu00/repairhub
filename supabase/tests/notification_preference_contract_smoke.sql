-- TS↔SQL 對拍契約：public.notification_preference_enabled(TEXT, TEXT, TEXT, TEXT)
-- TS 對應檔：src/server/notifications/preference-projection.test.ts（「契約：」案例）
-- 兩側必須覆蓋同一組案例並保持一致；任一側語意變更時，另一側必須同步修改。
--
-- 涵蓋的對拍案例：
--   1. missing nested key = disabled（item 缺漏或 channel 缺漏皆然）
--   2. legacy flat-key fallback（無 nested group 時）
--   3. own_ticket_status 一律讀 reporter group，與帳號的 user_role 無關
--   4. admin / technician 的 legacy fallback 映射
--      - technician subscribed_new_ticket → legacy new_ticket
--      - technician assigned_ticket_status → legacy ticket_status
--      - admin all_ticket_status → legacy ticket_status AND new_ticket
--      - admin overdue / sla_extended → legacy ticket_status
--      - reporter own_ticket_status → legacy ticket_status
--
-- 呼叫慣例對齊 notify_ticket_preference_item()（20261210104505_notify_ticket_event_dispatch_module.sql）：
--   reporter → own_ticket_status；technician: new_ticket → subscribed_new_ticket、其餘 → assigned_ticket_status；
--   admin: new_ticket → all_ticket_status、ticket_overdue → overdue、ticket_sla_extended → sla_extended、其餘 → all_ticket_status。
-- 本契約只涵蓋上述 production (role, item) 組合；TS resolve 對非 production 組合
-- （例如 technician × all_ticket_status）的 fallback 不屬於契約範圍。
--
-- 執行方式：與其他 *_smoke.sql 相同，於可隨時 ROLLBACK 的 disposable DB 以 psql 執行。
BEGIN;

DO $notification_preference_contract_smoke$
DECLARE
  legacy_default_id UUID := gen_random_uuid();
  legacy_status_off_id UUID := gen_random_uuid();
  legacy_new_ticket_off_id UUID := gen_random_uuid();
  legacy_both_off_id UUID := gen_random_uuid();
  legacy_both_on_id UUID := gen_random_uuid();
  nested_technician_id UUID := gen_random_uuid();
  nested_admin_id UUID := gen_random_uuid();
  nested_reporter_id UUID := gen_random_uuid();
  nested_channel_missing_id UUID := gen_random_uuid();
  decoy_admin_group_id UUID := gen_random_uuid();
  decoy_technician_group_id UUID := gen_random_uuid();
BEGIN
  INSERT INTO auth.users (id, email)
  VALUES
    (legacy_default_id, 'contract-legacy-default@example.com'),
    (legacy_status_off_id, 'contract-legacy-status-off@example.com'),
    (legacy_new_ticket_off_id, 'contract-legacy-new-ticket-off@example.com'),
    (legacy_both_off_id, 'contract-legacy-both-off@example.com'),
    (legacy_both_on_id, 'contract-legacy-both-on@example.com'),
    (nested_technician_id, 'contract-nested-technician@example.com'),
    (nested_admin_id, 'contract-nested-admin@example.com'),
    (nested_reporter_id, 'contract-nested-reporter@example.com'),
    (nested_channel_missing_id, 'contract-nested-channel-missing@example.com'),
    (decoy_admin_group_id, 'contract-decoy-admin-group@example.com'),
    (decoy_technician_group_id, 'contract-decoy-technician-group@example.com');

  UPDATE public.profiles SET user_role = 'technician'::public.user_role, notification_preferences = '{}'::jsonb
  WHERE id = legacy_default_id;
  UPDATE public.profiles SET user_role = 'technician'::public.user_role, notification_preferences = '{"ticket_status": false}'::jsonb
  WHERE id = legacy_status_off_id;
  UPDATE public.profiles SET user_role = 'technician'::public.user_role, notification_preferences = '{"new_ticket": false}'::jsonb
  WHERE id = legacy_new_ticket_off_id;
  UPDATE public.profiles SET user_role = 'admin'::public.user_role, notification_preferences = '{"ticket_status": false, "new_ticket": false}'::jsonb
  WHERE id = legacy_both_off_id;
  UPDATE public.profiles SET user_role = 'admin'::public.user_role, notification_preferences = '{"ticket_status": true, "new_ticket": true}'::jsonb
  WHERE id = legacy_both_on_id;
  UPDATE public.profiles SET user_role = 'technician'::public.user_role,
    notification_preferences = '{"ticket_status": true, "new_ticket": true, "technician": {"assigned_ticket_status": {"in_app": true, "email": false, "discord": true}}}'::jsonb
  WHERE id = nested_technician_id;
  UPDATE public.profiles SET user_role = 'admin'::public.user_role,
    notification_preferences = '{"ticket_status": true, "new_ticket": true, "admin": {"overdue": {"in_app": true, "email": false, "discord": false}}}'::jsonb
  WHERE id = nested_admin_id;
  UPDATE public.profiles SET user_role = 'admin'::public.user_role,
    notification_preferences = '{"ticket_status": true, "new_ticket": true, "reporter": {"own_ticket_status": {"in_app": false, "email": true, "discord": false}}}'::jsonb
  WHERE id = nested_reporter_id;
  UPDATE public.profiles SET user_role = 'technician'::public.user_role,
    notification_preferences = '{"technician": {"assigned_ticket_status": {"in_app": true}}}'::jsonb
  WHERE id = nested_channel_missing_id;
  UPDATE public.profiles SET user_role = 'admin'::public.user_role,
    notification_preferences = '{"ticket_status": true, "new_ticket": true, "admin": {"own_ticket_status": {"in_app": false, "email": false, "discord": false}}}'::jsonb
  WHERE id = decoy_admin_group_id;
  UPDATE public.profiles SET user_role = 'technician'::public.user_role,
    notification_preferences = '{"ticket_status": true, "new_ticket": true, "technician": {"own_ticket_status": {"in_app": false, "email": false, "discord": false}}}'::jsonb
  WHERE id = decoy_technician_group_id;
END
$notification_preference_contract_smoke$;

CREATE TEMPORARY TABLE contract_cases (
  label TEXT PRIMARY KEY,
  email TEXT NOT NULL,
  role TEXT NOT NULL,
  item TEXT NOT NULL,
  channel TEXT NOT NULL,
  expected BOOLEAN NOT NULL
) ON COMMIT DROP;

INSERT INTO contract_cases (label, email, role, item, channel, expected) VALUES
  -- legacy flat-key fallback：無任何 key 時全部啟用（含未明設定的 channel）
  ('legacy default / reporter own_ticket_status', 'contract-legacy-default@example.com', 'reporter', 'own_ticket_status', 'email', TRUE),
  ('legacy default / technician assigned_ticket_status', 'contract-legacy-default@example.com', 'technician', 'assigned_ticket_status', 'email', TRUE),
  ('legacy default / technician subscribed_new_ticket', 'contract-legacy-default@example.com', 'technician', 'subscribed_new_ticket', 'email', TRUE),
  ('legacy default / admin all_ticket_status', 'contract-legacy-default@example.com', 'admin', 'all_ticket_status', 'email', TRUE),
  ('legacy default / admin overdue', 'contract-legacy-default@example.com', 'admin', 'overdue', 'email', TRUE),
  ('legacy default / admin sla_extended', 'contract-legacy-default@example.com', 'admin', 'sla_extended', 'email', TRUE),
  -- legacy flat-key fallback：ticket_status = false、new_ticket 未設（預設 true）
  ('legacy ticket_status=false / reporter own_ticket_status', 'contract-legacy-status-off@example.com', 'reporter', 'own_ticket_status', 'email', FALSE),
  ('legacy ticket_status=false / technician assigned_ticket_status', 'contract-legacy-status-off@example.com', 'technician', 'assigned_ticket_status', 'email', FALSE),
  ('legacy ticket_status=false / technician subscribed_new_ticket follows new_ticket', 'contract-legacy-status-off@example.com', 'technician', 'subscribed_new_ticket', 'email', TRUE),
  ('legacy ticket_status=false / admin all_ticket_status requires both', 'contract-legacy-status-off@example.com', 'admin', 'all_ticket_status', 'email', FALSE),
  ('legacy ticket_status=false / admin overdue', 'contract-legacy-status-off@example.com', 'admin', 'overdue', 'email', FALSE),
  ('legacy ticket_status=false / admin sla_extended', 'contract-legacy-status-off@example.com', 'admin', 'sla_extended', 'email', FALSE),
  -- legacy flat-key fallback：new_ticket = false、ticket_status 未設（預設 true）
  ('legacy new_ticket=false / reporter own_ticket_status', 'contract-legacy-new-ticket-off@example.com', 'reporter', 'own_ticket_status', 'email', TRUE),
  ('legacy new_ticket=false / technician assigned_ticket_status', 'contract-legacy-new-ticket-off@example.com', 'technician', 'assigned_ticket_status', 'email', TRUE),
  ('legacy new_ticket=false / technician subscribed_new_ticket', 'contract-legacy-new-ticket-off@example.com', 'technician', 'subscribed_new_ticket', 'email', FALSE),
  ('legacy new_ticket=false / admin all_ticket_status requires both', 'contract-legacy-new-ticket-off@example.com', 'admin', 'all_ticket_status', 'email', FALSE),
  ('legacy new_ticket=false / admin overdue', 'contract-legacy-new-ticket-off@example.com', 'admin', 'overdue', 'email', TRUE),
  ('legacy new_ticket=false / admin sla_extended', 'contract-legacy-new-ticket-off@example.com', 'admin', 'sla_extended', 'email', TRUE),
  -- legacy flat-key fallback：ticket_status = new_ticket = false
  ('legacy both off / admin all_ticket_status', 'contract-legacy-both-off@example.com', 'admin', 'all_ticket_status', 'email', FALSE),
  ('legacy both off / technician subscribed_new_ticket', 'contract-legacy-both-off@example.com', 'technician', 'subscribed_new_ticket', 'email', FALSE),
  ('legacy both off / technician assigned_ticket_status', 'contract-legacy-both-off@example.com', 'technician', 'assigned_ticket_status', 'email', FALSE),
  ('legacy both off / reporter own_ticket_status', 'contract-legacy-both-off@example.com', 'reporter', 'own_ticket_status', 'email', FALSE),
  -- legacy flat-key fallback：ticket_status = new_ticket = true
  ('legacy both on / admin all_ticket_status', 'contract-legacy-both-on@example.com', 'admin', 'all_ticket_status', 'email', TRUE),
  ('legacy both on / technician subscribed_new_ticket', 'contract-legacy-both-on@example.com', 'technician', 'subscribed_new_ticket', 'email', TRUE),
  -- nested group 存在：stored channel 逐一生效，legacy 被忽略
  ('nested technician / assigned in_app stored true', 'contract-nested-technician@example.com', 'technician', 'assigned_ticket_status', 'in_app', TRUE),
  ('nested technician / assigned email stored false', 'contract-nested-technician@example.com', 'technician', 'assigned_ticket_status', 'email', FALSE),
  ('nested technician / assigned discord stored true', 'contract-nested-technician@example.com', 'technician', 'assigned_ticket_status', 'discord', TRUE),
  -- missing nested key = disabled（nested group 存在時，缺 item 不套用 legacy）
  ('nested technician / subscribed_new_ticket missing is disabled', 'contract-nested-technician@example.com', 'technician', 'subscribed_new_ticket', 'in_app', FALSE),
  ('nested technician / subscribed_new_ticket missing is disabled (email)', 'contract-nested-technician@example.com', 'technician', 'subscribed_new_ticket', 'email', FALSE),
  ('nested technician / reporter group absent falls back to legacy', 'contract-nested-technician@example.com', 'reporter', 'own_ticket_status', 'email', TRUE),
  ('nested admin / overdue in_app stored true', 'contract-nested-admin@example.com', 'admin', 'overdue', 'in_app', TRUE),
  ('nested admin / overdue email stored false', 'contract-nested-admin@example.com', 'admin', 'overdue', 'email', FALSE),
  ('nested admin / overdue discord stored false', 'contract-nested-admin@example.com', 'admin', 'overdue', 'discord', FALSE),
  ('nested admin / all_ticket_status missing is disabled', 'contract-nested-admin@example.com', 'admin', 'all_ticket_status', 'in_app', FALSE),
  ('nested admin / all_ticket_status missing is disabled (email)', 'contract-nested-admin@example.com', 'admin', 'all_ticket_status', 'email', FALSE),
  ('nested admin / sla_extended missing is disabled', 'contract-nested-admin@example.com', 'admin', 'sla_extended', 'email', FALSE),
  -- own_ticket_status 一律讀 reporter group：stored false 逐 channel 生效，且蓋過 legacy
  ('nested reporter / own_ticket_status in_app stored false', 'contract-nested-reporter@example.com', 'reporter', 'own_ticket_status', 'in_app', FALSE),
  ('nested reporter / own_ticket_status email stored true', 'contract-nested-reporter@example.com', 'reporter', 'own_ticket_status', 'email', TRUE),
  ('nested reporter / own_ticket_status discord missing is disabled', 'contract-nested-reporter@example.com', 'reporter', 'own_ticket_status', 'discord', FALSE),
  -- nested item 存在但 channel 缺漏 = disabled
  ('nested channel missing / in_app stored true', 'contract-nested-channel-missing@example.com', 'technician', 'assigned_ticket_status', 'in_app', TRUE),
  ('nested channel missing / email is disabled', 'contract-nested-channel-missing@example.com', 'technician', 'assigned_ticket_status', 'email', FALSE),
  ('nested channel missing / discord is disabled', 'contract-nested-channel-missing@example.com', 'technician', 'assigned_ticket_status', 'discord', FALSE),
  -- own_ticket_status 不讀 technician / admin group：非 reporter group 的同名 item 不影響 resolve
  ('decoy admin group / own_ticket_status still reads reporter group', 'contract-decoy-admin-group@example.com', 'reporter', 'own_ticket_status', 'email', TRUE),
  ('decoy technician group / own_ticket_status still reads reporter group', 'contract-decoy-technician-group@example.com', 'reporter', 'own_ticket_status', 'email', TRUE),
  -- 查無 profile 的帳號：維持啟用（與 TS resolve(role, null) 的預設一致）
  ('unknown account / reporter own_ticket_status defaults enabled', 'contract-unknown-account@example.com', 'reporter', 'own_ticket_status', 'email', TRUE);

DO $notification_preference_contract_assert$
DECLARE
  r RECORD;
  actual BOOLEAN;
  failure_count INTEGER := 0;
  failures TEXT := '';
BEGIN
  FOR r IN SELECT * FROM contract_cases ORDER BY label LOOP
    actual := public.notification_preference_enabled(r.email, r.role, r.item, r.channel);
    IF actual IS DISTINCT FROM r.expected THEN
      failure_count := failure_count + 1;
      failures := failures || format('  - %s (expected %s, got %s)%s', r.label, r.expected, actual, chr(10));
    END IF;
  END LOOP;

  IF failure_count > 0 THEN
    RAISE EXCEPTION 'notification_preference_enabled contract mismatch (%):%s', failure_count, failures;
  END IF;
END
$notification_preference_contract_assert$;

ROLLBACK;
