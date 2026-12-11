BEGIN;

DO $$
DECLARE
  building_id UUID := gen_random_uuid();
  category_id UUID := gen_random_uuid();
  space_id UUID := gen_random_uuid();
  ready_ticket_id UUID := gen_random_uuid();
  unknown_ticket_id UUID := gen_random_uuid();
  status_ticket_disabled_id UUID := gen_random_uuid();
  status_ticket_enabled_id UUID := gen_random_uuid();
  status_ticket_gated_id UUID := gen_random_uuid();
  technician_disabled_id UUID := gen_random_uuid();
  technician_enabled_id UUID := gen_random_uuid();
  technician_explicit_true_id UUID := gen_random_uuid();
  reporter_disabled_id UUID := gen_random_uuid();
  reporter_enabled_id UUID := gen_random_uuid();
  unsupported_event_raised BOOLEAN := FALSE;
  delivery_count INTEGER;
BEGIN
  INSERT INTO public.buildings (id, name, code)
  VALUES (building_id, 'Notification Preference Smoke Building', 'NPS-' || left(building_id::text, 8));

  INSERT INTO public.categories (id, name, sort_order)
  VALUES (category_id, 'Notification Preference Smoke Category', 9995);

  INSERT INTO public.spaces (id, name, floor, building_id)
  VALUES (space_id, 'Notification Preference Smoke Space', 1, building_id);

  INSERT INTO auth.users (id, email)
  VALUES
    (technician_disabled_id, 'pref-tech-disabled@example.com'),
    (technician_enabled_id, 'pref-tech-enabled@example.com'),
    (technician_explicit_true_id, 'pref-tech-explicit-true@example.com'),
    (reporter_disabled_id, 'pref-reporter-disabled@example.com'),
    (reporter_enabled_id, 'pref-reporter-enabled@example.com');

  UPDATE public.profiles
  SET user_role = 'technician'::public.user_role
  WHERE id IN (technician_disabled_id, technician_enabled_id, technician_explicit_true_id);

  UPDATE public.profiles
  SET notification_preferences = '{"new_ticket": false}'::jsonb
  WHERE id = technician_disabled_id;

  UPDATE public.profiles
  SET notification_preferences = '{"new_ticket": true}'::jsonb
  WHERE id = technician_explicit_true_id;

  UPDATE public.profiles
  SET notification_preferences = '{"ticket_status": false}'::jsonb
  WHERE id = reporter_disabled_id;

  INSERT INTO public.technician_categories (technician_id, category_id)
  VALUES
    (technician_disabled_id, category_id),
    (technician_enabled_id, category_id),
    (technician_explicit_true_id, category_id);

  INSERT INTO public.tickets (
    id,
    status,
    category_id,
    space_id,
    description,
    reporter_email,
    reporter_phone
  )
  VALUES
    (
      ready_ticket_id,
      'pending',
      category_id,
      space_id,
      'Notification preference new-ticket smoke fixture',
      'pref-tech-disabled@example.com',
      '0912345678'
    ),
    (
      unknown_ticket_id,
      'pending',
      category_id,
      space_id,
      'Notification preference unknown-account smoke fixture',
      'pref-unknown-account@example.com',
      '0912345678'
    ),
    (
      status_ticket_disabled_id,
      'pending',
      category_id,
      space_id,
      'Notification preference status smoke fixture A',
      'pref-reporter-disabled@example.com',
      '0912345678'
    ),
    (
      status_ticket_enabled_id,
      'pending',
      category_id,
      space_id,
      'Notification preference status smoke fixture B',
      'pref-reporter-enabled@example.com',
      '0912345678'
    ),
    (
      status_ticket_gated_id,
      'pending',
      category_id,
      space_id,
      'Notification preference status smoke fixture C',
      'pref-reporter-disabled@example.com',
      '0912345678'
    );

  -- a. Two Technicians share the category; only the one with new_ticket off is skipped.
  UPDATE public.tickets
  SET notification_ready_at = now()
  WHERE id = ready_ticket_id;

  IF EXISTS (
    SELECT 1
    FROM public.notification_log
    WHERE ticket_id = ready_ticket_id
      AND recipient_email = 'pref-tech-disabled@example.com'
      AND event_type = 'new_ticket'
  ) THEN
    RAISE EXCEPTION 'a. A disabled new_ticket preference must not write a Delivery.';
  END IF;

  SELECT count(*) INTO delivery_count
  FROM public.notification_log
  WHERE ticket_id = ready_ticket_id;

  IF delivery_count <> 3 THEN
    RAISE EXCEPTION 'a. Expected two Technician Dispatches and one Reporter confirmation, found %.', delivery_count;
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM public.notification_log
    WHERE ticket_id = ready_ticket_id
      AND event_type = 'report_submitted'
      AND recipient_email = 'pref-tech-disabled@example.com'
      AND event_key = format('ticket:%s:report_submitted', ready_ticket_id)
  ) THEN
    RAISE EXCEPTION 'a. A disabled new_ticket preference must not block the ticket_status-gated Reporter confirmation.';
  END IF;

  -- b. The Reporter preference gates the status change, and completed/closed share its key.
  UPDATE public.tickets
  SET notification_ready_at = now()
  WHERE id = status_ticket_disabled_id;

  IF EXISTS (
    SELECT 1
    FROM public.notification_log
    WHERE ticket_id = status_ticket_disabled_id
      AND event_type = 'report_submitted'
  ) THEN
    RAISE EXCEPTION 'b. A disabled ticket_status preference must not write a report_submitted Delivery.';
  END IF;

  UPDATE public.tickets
  SET status = 'in_progress'
  WHERE id IN (status_ticket_disabled_id, status_ticket_enabled_id);

  IF EXISTS (
    SELECT 1
    FROM public.notification_log
    WHERE ticket_id = status_ticket_disabled_id
  ) THEN
    RAISE EXCEPTION 'b. A disabled ticket_status preference must not write a Delivery.';
  END IF;

  SELECT count(*) INTO delivery_count
  FROM public.notification_log
  WHERE ticket_id = status_ticket_enabled_id;

  IF delivery_count <> 1 THEN
    RAISE EXCEPTION 'b. Expected one Reporter Delivery with a default preference, found %.', delivery_count;
  END IF;

  PERFORM public.enqueue_notification_delivery(
    status_ticket_gated_id,
    'completed',
    'pref-reporter-disabled@example.com',
    now(),
    'email',
    NULL,
    'reporter',
    format('ticket:%s:completed', status_ticket_gated_id)
  );

  PERFORM public.enqueue_notification_delivery(
    status_ticket_gated_id,
    'closed',
    'pref-reporter-disabled@example.com',
    now(),
    'email',
    NULL,
    'reporter',
    format('ticket:%s:closed', status_ticket_gated_id)
  );

  SELECT count(*) INTO delivery_count
  FROM public.notification_log
  WHERE ticket_id = status_ticket_gated_id;

  IF delivery_count <> 2 THEN
    RAISE EXCEPTION 'b. Dispatch-owned eligibility must pass disabled preference items to transport, found %.', delivery_count;
  END IF;

  IF EXISTS (
    SELECT 1
    FROM public.notification_log
    WHERE ticket_id = status_ticket_gated_id
  ) THEN
    RAISE EXCEPTION 'b. completed and closed must use the ticket_status preference key.';
  END IF;

  -- c. Explicit false/default/true are covered by the readiness trigger above.
  -- An unknown Account without stored preferences keeps Submission Confirmation enabled.
  UPDATE public.tickets
  SET notification_ready_at = now()
  WHERE id = unknown_ticket_id;

  IF NOT EXISTS (
    SELECT 1
    FROM public.notification_log
    WHERE ticket_id = unknown_ticket_id
      AND event_type = 'report_submitted'
      AND recipient_email = 'pref-unknown-account@example.com'
  ) THEN
    RAISE EXCEPTION 'c. An unknown Account must stay enabled without raising.';
  END IF;

  BEGIN
    PERFORM public.enqueue_notification_delivery(
      status_ticket_gated_id,
      'unsupported_event',
      'pref-reporter-disabled@example.com',
      now(),
      'email',
      NULL,
      'reporter',
      'ticket:unsupported'
    );
  EXCEPTION WHEN others THEN
    IF SQLERRM LIKE 'Unsupported notification event type%' THEN
      unsupported_event_raised := TRUE;
    ELSE
      RAISE EXCEPTION 'c. Unsupported event types must still raise, found %', SQLERRM;
    END IF;
  END;

  IF NOT unsupported_event_raised THEN
    RAISE EXCEPTION 'c. Unsupported event types must still raise.';
  END IF;

  -- d. anon/authenticated keep no EXECUTE on the new helper or the enqueue functions.
  IF EXISTS (
    SELECT 1
    FROM (VALUES
      ('anon', 'public.notification_preference_enabled(TEXT, TEXT, TEXT, TEXT)'),
      ('authenticated', 'public.notification_preference_enabled(TEXT, TEXT, TEXT, TEXT)'),
      ('service_role', 'public.notification_preference_enabled(TEXT, TEXT, TEXT, TEXT)'),
      ('anon', 'public.enqueue_notification_delivery(UUID, TEXT, TEXT, TIMESTAMPTZ, TEXT, TEXT, TEXT, TEXT)'),
      ('authenticated', 'public.enqueue_notification_delivery(UUID, TEXT, TEXT, TIMESTAMPTZ, TEXT, TEXT, TEXT, TEXT)'),
      ('anon', 'public.enqueue_ticket_status_notification()'),
      ('authenticated', 'public.enqueue_ticket_status_notification()'),
      ('anon', 'public.enqueue_ticket_ready_notification()'),
      ('authenticated', 'public.enqueue_ticket_ready_notification()')
    ) AS gated(role_name, function_signature)
    WHERE has_function_privilege(gated.role_name::name, gated.function_signature::regprocedure, 'EXECUTE')
  ) THEN
    RAISE EXCEPTION 'd. anon/authenticated must not execute the gated functions.';
  END IF;
END
$$;

-- ================================================================
-- TS↔SQL 對拍契約（原 notification_preference_contract_smoke.sql，已併入本檔）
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
-- 已知分歧邊界：stored 資料畸形（nested group 非 object、channel 值非 boolean）時 TS 與 SQL 可能分歧，
-- 該情況刻意不納入契約範圍。
--
-- 執行方式：與本檔其餘案例相同，隨上方 BEGIN/ROLLBACK 在 disposable DB 以 psql 執行。
-- ================================================================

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
  -- 查無 profile 的帳號：維持啟用（對應 TS resolveNotificationPreferences(role, {} / null) 全部 key 啟用；見 preference-projection.test.ts 契約案例）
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
