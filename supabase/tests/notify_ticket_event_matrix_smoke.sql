BEGIN;

DO $notify_ticket_event_matrix_smoke$
DECLARE
  building_id UUID := gen_random_uuid();
  category_id UUID := gen_random_uuid();
  space_id UUID := gen_random_uuid();
  reporter_id UUID := gen_random_uuid();
  technician_id UUID := gen_random_uuid();
  self_claim_technician_id UUID := gen_random_uuid();
  admin_id UUID := gen_random_uuid();
  missing_admin_id UUID := gen_random_uuid();
  legacy_admin_id UUID := gen_random_uuid();
  disabled_discord_admin_id UUID := gen_random_uuid();
  disabled_webhook_admin_id UUID := gen_random_uuid();
  status_ticket_id UUID := gen_random_uuid();
  self_claim_ticket_id UUID := gen_random_uuid();
  assignment_ticket_id UUID := gen_random_uuid();
  new_ticket_id UUID := gen_random_uuid();
  report_ticket_id UUID := gen_random_uuid();
  overdue_ticket_id UUID := gen_random_uuid();
  sla_ticket_id UUID := gen_random_uuid();
  missing_ticket_id UUID := gen_random_uuid();
  legacy_status_ticket_id UUID := gen_random_uuid();
  legacy_new_ticket_id UUID := gen_random_uuid();
  disabled_discord_ticket_id UUID := gen_random_uuid();
  disabled_webhook_ticket_id UUID := gen_random_uuid();
  dual_role_ticket_id UUID := gen_random_uuid();
  event_at TIMESTAMPTZ := '2026-12-10 08:00:00+00'::timestamptz;
  row_count INTEGER;
  duplicate_count INTEGER;
  timestamp_probe_failed BOOLEAN;
BEGIN
  INSERT INTO public.buildings (id, name, code)
  VALUES (building_id, 'Dispatch Module Building', 'DMB-' || left(building_id::text, 8));

  INSERT INTO public.categories (id, name, sort_order)
  VALUES (category_id, 'Dispatch Module Category', 9988);

  INSERT INTO public.spaces (id, name, floor, building_id)
  VALUES (space_id, 'Dispatch Module Space', 1, building_id);

  INSERT INTO auth.users (id, email)
  VALUES
    (reporter_id, 'Dispatch.Reporter@Example.com'),
    (technician_id, 'Dispatch.Technician@Example.com'),
    (self_claim_technician_id, 'Dispatch.Self.Claim@Example.com'),
    (admin_id, 'Dispatch.Admin@Example.com'),
    (missing_admin_id, 'Dispatch.Missing@Example.com'),
    (legacy_admin_id, 'Dispatch.Legacy@Example.com'),
    (disabled_discord_admin_id, 'Dispatch.Discord@Example.com'),
    (disabled_webhook_admin_id, 'Dispatch.Webhook@Example.com');

  UPDATE public.profiles
  SET user_role = 'technician'::public.user_role
  WHERE id IN (technician_id, self_claim_technician_id);

  UPDATE public.profiles
  SET user_role = 'admin'::public.user_role
  WHERE id IN (
    admin_id, missing_admin_id, legacy_admin_id,
    disabled_discord_admin_id, disabled_webhook_admin_id
  );

  UPDATE public.profiles
  SET notification_preferences = jsonb_build_object(
    'reporter', jsonb_build_object(
      'own_ticket_status',
      jsonb_build_object('in_app', true, 'email', true, 'discord', true)
    )
  )
  WHERE id = reporter_id;

  UPDATE public.profiles
  SET notification_preferences = jsonb_build_object(
    'technician', jsonb_build_object(
      'assigned_ticket_status',
      jsonb_build_object('in_app', true, 'email', true, 'discord', true),
      'subscribed_new_ticket',
      jsonb_build_object('in_app', true, 'email', true, 'discord', true)
    )
  )
  WHERE id IN (technician_id, self_claim_technician_id);

  UPDATE public.profiles
  SET notification_preferences = jsonb_build_object(
    'admin', jsonb_build_object(
      'all_ticket_status',
      jsonb_build_object('in_app', true, 'email', true, 'discord', true),
      'subscribed_new_ticket',
      jsonb_build_object('in_app', true, 'email', true, 'discord', true),
      'overdue',
      jsonb_build_object('in_app', true, 'email', true, 'discord', true),
      'sla_extended',
      jsonb_build_object('in_app', true, 'email', true, 'discord', true)
    )
  )
  WHERE id = admin_id;

  UPDATE public.profiles
  SET
    is_active = false,
    notification_preferences = jsonb_build_object('admin', jsonb_build_object())
  WHERE id = missing_admin_id;

  UPDATE public.profiles
  SET
    is_active = false,
    notification_preferences = jsonb_build_object('ticket_status', true, 'new_ticket', false)
  WHERE id = legacy_admin_id;

  UPDATE public.profiles
  SET
    is_active = false,
    notification_preferences = jsonb_build_object(
      'admin',
      jsonb_build_object(
        'all_ticket_status',
        jsonb_build_object('in_app', true, 'email', true, 'discord', false)
      )
    )
  WHERE id = disabled_discord_admin_id;

  UPDATE public.profiles
  SET is_active = false
  WHERE id = disabled_webhook_admin_id;

  INSERT INTO public.social_webhooks (account_id, webhook_url, target_fingerprint, enabled)
  VALUES
    (reporter_id, 'https://discord.com/api/webhooks/1/dispatch-reporter', 'dispatch-reporter-target', true),
    (technician_id, 'https://discord.com/api/webhooks/2/dispatch-technician', 'dispatch-technician-target', true),
    (self_claim_technician_id, 'https://discord.com/api/webhooks/3/dispatch-self-claim', 'dispatch-self-claim-target', true),
    (admin_id, 'https://discord.com/api/webhooks/4/dispatch-admin', 'dispatch-admin-target', true),
    (missing_admin_id, 'https://discord.com/api/webhooks/5/dispatch-missing', 'dispatch-missing-target', true),
    (legacy_admin_id, 'https://discord.com/api/webhooks/6/dispatch-legacy', 'dispatch-legacy-target', true),
    (disabled_discord_admin_id, 'https://discord.com/api/webhooks/7/dispatch-discord', 'dispatch-discord-target', true),
    (disabled_webhook_admin_id, 'https://discord.com/api/webhooks/8/dispatch-webhook', 'dispatch-webhook-target', false);

  INSERT INTO public.technician_categories (technician_id, category_id)
  VALUES
    (technician_id, category_id),
    (self_claim_technician_id, category_id);

  INSERT INTO public.tickets (
    id, status, assigned_to, category_id, space_id, description, reporter_email
  )
  VALUES
    (status_ticket_id, 'pending', technician_id, category_id, space_id, 'Dispatch status fixture', 'Dispatch.Reporter@Example.com'),
    (self_claim_ticket_id, 'pending', self_claim_technician_id, category_id, space_id, 'Dispatch self-claim fixture', 'Dispatch.Reporter@Example.com'),
    (assignment_ticket_id, 'pending', technician_id, category_id, space_id, 'Dispatch assignment fixture', 'Dispatch.Reporter@Example.com'),
    (new_ticket_id, 'pending', NULL, category_id, space_id, 'Dispatch new-ticket fixture', 'anonymous-dispatch@example.com'),
    (report_ticket_id, 'pending', NULL, category_id, space_id, 'Dispatch confirmation fixture', 'Dispatch.Reporter@Example.com'),
    (overdue_ticket_id, 'pending', technician_id, category_id, space_id, 'Dispatch overdue fixture', 'Dispatch.Reporter@Example.com'),
    (sla_ticket_id, 'pending', technician_id, category_id, space_id, 'Dispatch SLA fixture', 'Dispatch.Reporter@Example.com'),
    (missing_ticket_id, 'pending', technician_id, category_id, space_id, 'Dispatch missing fixture', 'Dispatch.Reporter@Example.com'),
    (legacy_status_ticket_id, 'pending', technician_id, category_id, space_id, 'Dispatch legacy status fixture', 'Dispatch.Reporter@Example.com'),
    (legacy_new_ticket_id, 'pending', NULL, category_id, space_id, 'Dispatch legacy new fixture', 'anonymous-dispatch@example.com'),
    (disabled_discord_ticket_id, 'pending', technician_id, category_id, space_id, 'Dispatch Discord fixture', 'Dispatch.Reporter@Example.com'),
    (disabled_webhook_ticket_id, 'pending', technician_id, category_id, space_id, 'Dispatch webhook fixture', 'Dispatch.Reporter@Example.com'),
    (dual_role_ticket_id, 'pending', technician_id, category_id, space_id, 'Dispatch dual-role fixture', 'Dispatch.Technician@Example.com');

  BEGIN
    PERFORM public.notify_ticket_event(status_ticket_id, 'in_progress', NULL);
    RAISE EXCEPTION 'Expected a missing timestamp to fail.';
  EXCEPTION WHEN OTHERS THEN
    IF SQLERRM <> 'Event timestamp is required for notification event type: in_progress' THEN
      RAISE;
    END IF;
  END;

  timestamp_probe_failed := FALSE;
  BEGIN
    EXECUTE format(
      'SELECT public.notify_ticket_event(%L, %L, %L)',
      status_ticket_id,
      'in_progress',
      'not-a-timestamp'
    );
  EXCEPTION WHEN OTHERS THEN
    timestamp_probe_failed := TRUE;
  END;

  IF NOT timestamp_probe_failed THEN
    RAISE EXCEPTION 'Expected an invalid timestamp to fail.';
  END IF;

  SELECT count(*) INTO row_count
  FROM public.notifications
  WHERE ticket_id = status_ticket_id;

  IF row_count <> 0 THEN
    RAISE EXCEPTION 'An invalid or missing timestamp must not create In-app state, found % rows.', row_count;
  END IF;

  PERFORM public.notify_ticket_event(status_ticket_id, 'in_progress', event_at);

  SELECT count(*) INTO row_count
  FROM public.notifications
  WHERE ticket_id = status_ticket_id
    AND event_type = 'in_progress'
    AND recipient_id IN (reporter_id, technician_id, admin_id);

  IF row_count <> 3 THEN
    RAISE EXCEPTION 'Expected three In-app status rows, found %.', row_count;
  END IF;

  SELECT count(*) INTO row_count
  FROM public.notification_log
  WHERE ticket_id = status_ticket_id
    AND event_type = 'in_progress'
    AND channel = 'email';

  IF row_count <> 3 THEN
    RAISE EXCEPTION 'Expected three Email status rows, found %.', row_count;
  END IF;

  SELECT count(*) INTO row_count
  FROM public.notification_log
  WHERE ticket_id = status_ticket_id
    AND event_type = 'in_progress'
    AND channel = 'social';

  IF row_count <> 3 THEN
    RAISE EXCEPTION 'Expected three Social status rows, found %.', row_count;
  END IF;

  PERFORM set_config(
    'request.jwt.claims',
    json_build_object('sub', self_claim_technician_id::text)::text,
    TRUE
  );
  PERFORM public.notify_ticket_event(
    self_claim_ticket_id,
    'in_progress',
    event_at + interval '1 minute'
  );
  PERFORM set_config('request.jwt.claims', NULL, TRUE);

  IF NOT EXISTS (
    SELECT 1
    FROM public.notifications
    WHERE ticket_id = self_claim_ticket_id
      AND recipient_id = self_claim_technician_id
      AND event_type = 'in_progress'
  ) THEN
    RAISE EXCEPTION 'A self-claim must keep the self-claimed Technician status notification.';
  END IF;

  PERFORM set_config(
    'request.jwt.claims',
    json_build_object('sub', admin_id::text)::text,
    TRUE
  );
  PERFORM public.notify_ticket_event(
    assignment_ticket_id,
    'assigned',
    event_at + interval '2 minutes'
  );
  PERFORM set_config('request.jwt.claims', NULL, TRUE);

  IF EXISTS (
    SELECT 1
    FROM public.notifications
    WHERE ticket_id = assignment_ticket_id
      AND recipient_id = technician_id
      AND event_type = 'in_progress'
  ) THEN
    RAISE EXCEPTION 'An Admin assignment must suppress the duplicate Technician status notification.';
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM public.notifications
    WHERE ticket_id = assignment_ticket_id
      AND recipient_id = technician_id
      AND event_type = 'assigned'
  ) THEN
    RAISE EXCEPTION 'An Admin assignment must notify the assigned Technician.';
  END IF;

  SELECT count(*) INTO row_count
  FROM public.notifications
  WHERE ticket_id = assignment_ticket_id
    AND recipient_id IN (reporter_id, admin_id)
    AND event_type = 'in_progress';

  IF row_count <> 2 THEN
    RAISE EXCEPTION 'An Admin assignment must still dispatch status to Reporter and Admin, found %.', row_count;
  END IF;

  PERFORM public.notify_ticket_event(new_ticket_id, 'new_ticket', NULL);
  PERFORM public.notify_ticket_event(new_ticket_id, 'new_ticket', NULL);

  SELECT count(*) INTO row_count
  FROM public.notifications
  WHERE ticket_id = new_ticket_id
    AND event_type = 'new_ticket'
    AND recipient_id IN (technician_id, admin_id);

  IF row_count <> 2 THEN
    RAISE EXCEPTION 'Expected one In-app new-ticket row per staff role, found %.', row_count;
  END IF;

  SELECT count(*) INTO row_count
  FROM public.notification_log
  WHERE ticket_id = new_ticket_id
    AND event_type = 'new_ticket'
    AND channel = 'email';

  IF row_count <> 2 THEN
    RAISE EXCEPTION 'Expected Email new-ticket rows for Technician and Admin, found %.', row_count;
  END IF;

  SELECT count(*) INTO row_count
  FROM public.notification_log
  WHERE ticket_id = new_ticket_id
    AND event_type = 'new_ticket'
    AND channel = 'social';

  IF row_count <> 2 THEN
    RAISE EXCEPTION 'Expected Social new-ticket rows for Technician and Admin, found %.', row_count;
  END IF;

  PERFORM public.notify_ticket_event(report_ticket_id, 'report_submitted', NULL);

  SELECT count(*) INTO row_count
  FROM public.notifications
  WHERE ticket_id = report_ticket_id;

  IF row_count <> 0 THEN
    RAISE EXCEPTION 'Submission Confirmation must not create an In-app row, found %.', row_count;
  END IF;

  SELECT count(*) INTO row_count
  FROM public.notification_log
  WHERE ticket_id = report_ticket_id
    AND event_type = 'report_submitted'
    AND channel = 'email';

  IF row_count <> 1 THEN
    RAISE EXCEPTION 'Expected one Submission Confirmation Email, found %.', row_count;
  END IF;

  SELECT count(*) INTO row_count
  FROM public.notifications
  WHERE ticket_id = report_ticket_id
    AND event_type = 'new_ticket'
    AND recipient_id IN (technician_id, admin_id);

  IF row_count <> 0 THEN
    RAISE EXCEPTION 'Submission Confirmation must not create staff new-ticket In-app rows, found %.', row_count;
  END IF;

  SELECT count(*) INTO row_count
  FROM public.notification_log
  WHERE ticket_id = report_ticket_id
    AND event_type = 'new_ticket'
    AND recipient_email IN ('dispatch.technician@example.com', 'dispatch.admin@example.com');

  IF row_count <> 0 THEN
    RAISE EXCEPTION 'Submission Confirmation must not create staff new-ticket Deliveries, found %.', row_count;
  END IF;

  SELECT count(*) INTO row_count
  FROM public.notification_log
  WHERE ticket_id = report_ticket_id
    AND event_type = 'report_submitted'
    AND channel = 'social';

  IF row_count <> 1 THEN
    RAISE EXCEPTION 'Expected one Submission Confirmation Social row, found %.', row_count;
  END IF;

  FOR row_count IN SELECT unnest(ARRAY[1, 2, 3, 4, 5])
  LOOP
    PERFORM public.notify_ticket_event(
      overdue_ticket_id,
      'ticket_overdue',
      event_at + row_count * interval '10 minutes'
    );
  END LOOP;

  SELECT count(DISTINCT event_key) INTO duplicate_count
  FROM public.notification_log
  WHERE ticket_id = overdue_ticket_id
    AND event_type = 'ticket_overdue'
    AND channel = 'email'
    AND recipient_email = 'dispatch.admin@example.com';

  IF duplicate_count <> 5 THEN
    RAISE EXCEPTION 'Expected distinct overdue event timestamps, found %.', duplicate_count;
  END IF;

  PERFORM public.notify_ticket_event(sla_ticket_id, 'ticket_sla_extended', event_at + interval '11 minutes');

  SELECT count(*) INTO row_count
  FROM public.notifications
  WHERE ticket_id = sla_ticket_id
    AND recipient_id = admin_id
    AND event_type = 'ticket_sla_extended';

  IF row_count <> 1 THEN
    RAISE EXCEPTION 'Expected an Admin In-app SLA-extension row, found %.', row_count;
  END IF;

  SELECT count(*) INTO row_count
  FROM public.notification_log
  WHERE ticket_id = sla_ticket_id
    AND recipient_role = 'admin'
    AND event_type = 'ticket_sla_extended';

  IF row_count <> 2 THEN
    RAISE EXCEPTION 'Expected Admin Email and Social SLA-extension rows, found %.', row_count;
  END IF;

  UPDATE public.profiles SET is_active = true WHERE id = missing_admin_id;
  PERFORM public.notify_ticket_event(missing_ticket_id, 'completed', event_at + interval '12 minutes');

  SELECT count(*) INTO row_count
  FROM public.notification_log
  WHERE ticket_id = missing_ticket_id
    AND recipient_email = 'dispatch.missing@example.com';

  IF row_count <> 0 THEN
    RAISE EXCEPTION 'A missing nested preference item must be disabled, found % rows.', row_count;
  END IF;

  SELECT count(*) INTO row_count
  FROM public.notifications
  WHERE ticket_id = missing_ticket_id
    AND recipient_id = missing_admin_id;

  IF row_count <> 0 THEN
    RAISE EXCEPTION 'A missing nested preference item must not create In-app state, found % rows.', row_count;
  END IF;

  UPDATE public.profiles SET is_active = true WHERE id = legacy_admin_id;
  PERFORM public.notify_ticket_event(legacy_status_ticket_id, 'closed', event_at + interval '13 minutes');

  SELECT count(*) INTO row_count
  FROM public.notification_log
  WHERE ticket_id = legacy_status_ticket_id
    AND recipient_email = 'dispatch.legacy@example.com';

  IF row_count <> 2 THEN
    RAISE EXCEPTION 'A legacy flat status key must enable Email and Social, found % rows.', row_count;
  END IF;

  SELECT count(*) INTO row_count
  FROM public.notifications
  WHERE ticket_id = legacy_status_ticket_id
    AND recipient_id = legacy_admin_id;

  IF row_count <> 1 THEN
    RAISE EXCEPTION 'A legacy flat status key must enable the matching In-app channel, found % rows.', row_count;
  END IF;

  PERFORM public.notify_ticket_event(legacy_new_ticket_id, 'new_ticket', NULL);

  SELECT count(*) INTO row_count
  FROM public.notification_log
  WHERE ticket_id = legacy_new_ticket_id
    AND recipient_email = 'dispatch.legacy@example.com';

  IF row_count <> 0 THEN
    RAISE EXCEPTION 'A legacy false new-ticket key must stay disabled, found % rows.', row_count;
  END IF;

  UPDATE public.profiles SET is_active = true WHERE id = disabled_discord_admin_id;
  PERFORM public.notify_ticket_event(disabled_discord_ticket_id, 'pending', event_at + interval '14 minutes');

  SELECT count(*) INTO row_count
  FROM public.notification_log
  WHERE ticket_id = disabled_discord_ticket_id
    AND recipient_email = 'dispatch.discord@example.com'
    AND channel IN ('email', 'social');

  IF row_count <> 1 THEN
    RAISE EXCEPTION 'Expected Email but no Discord row for an explicit false Discord key, found %.', row_count;
  END IF;

  UPDATE public.profiles SET is_active = true WHERE id = disabled_webhook_admin_id;
  PERFORM public.notify_ticket_event(disabled_webhook_ticket_id, 'cancelled', event_at + interval '15 minutes');

  SELECT count(*) INTO row_count
  FROM public.notification_log
  WHERE ticket_id = disabled_webhook_ticket_id
    AND recipient_email = 'dispatch.webhook@example.com'
    AND channel IN ('email', 'social');

  IF row_count <> 1 THEN
    RAISE EXCEPTION 'Expected Email but no Discord row for a disabled webhook, found %.', row_count;
  END IF;

  PERFORM public.notify_ticket_event(dual_role_ticket_id, 'completed', event_at + interval '16 minutes');

  SELECT count(*) INTO row_count
  FROM public.notification_log
  WHERE ticket_id = dual_role_ticket_id
    AND event_type = 'completed'
    AND channel = 'email'
    AND recipient_email = 'dispatch.technician@example.com';

  IF row_count <> 2 THEN
    RAISE EXCEPTION 'Expected separate Reporter and Technician role Deliveries, found %.', row_count;
  END IF;

  BEGIN
    PERFORM public.notify_ticket_event(status_ticket_id, 'assigned', NULL);
    RAISE EXCEPTION 'Expected a missing timestamp to fail.';
  EXCEPTION WHEN OTHERS THEN
    IF SQLERRM <> 'Event timestamp is required for notification event type: assigned' THEN
      RAISE;
    END IF;
  END;

  BEGIN
    PERFORM public.notify_ticket_event(status_ticket_id, 'unsupported', event_at);
    RAISE EXCEPTION 'Expected an unsupported event to fail.';
  EXCEPTION WHEN OTHERS THEN
    IF SQLERRM <> 'Unsupported notification event type: unsupported' THEN
      RAISE;
    END IF;
  END;
END
$notify_ticket_event_matrix_smoke$;

ROLLBACK;
