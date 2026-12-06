BEGIN;

DO $daily_overdue_notification_smoke$
DECLARE
  building_id UUID := gen_random_uuid();
  category_id UUID := gen_random_uuid();
  space_id UUID := gen_random_uuid();
  active_admin_id UUID := gen_random_uuid();
  no_target_admin_id UUID := gen_random_uuid();
  disabled_preference_admin_id UUID := gen_random_uuid();
  inactive_admin_id UUID := gen_random_uuid();
  pending_ticket_id UUID := gen_random_uuid();
  extended_ticket_id UUID := gen_random_uuid();
  expired_extension_ticket_id UUID := gen_random_uuid();
  failure_ticket_id UUID := gen_random_uuid();
  active_email TEXT := 'overdue-admin-active@example.com';
  notification_count INTEGER;
  delivery_count INTEGER;
  extension_boundary TIMESTAMPTZ;
  cron_job_count INTEGER;
BEGIN
  INSERT INTO public.buildings (id, name, code)
  VALUES (building_id, 'Overdue Notice Building', 'ONB-' || left(building_id::text, 8));

  INSERT INTO public.categories (id, name, sort_order)
  VALUES (category_id, 'Overdue Notice Category', 9992);

  INSERT INTO public.spaces (id, name, floor, building_id)
  VALUES (space_id, 'Overdue Notice Space', 1, building_id);

  INSERT INTO auth.users (id, email)
  VALUES
    (active_admin_id, active_email),
    (no_target_admin_id, 'overdue-admin-no-target@example.com'),
    (disabled_preference_admin_id, 'overdue-admin-disabled@example.com'),
    (inactive_admin_id, 'overdue-admin-inactive@example.com');

  UPDATE public.profiles
  SET user_role = 'admin'::public.user_role
  WHERE id IN (
    active_admin_id,
    no_target_admin_id,
    disabled_preference_admin_id,
    inactive_admin_id
  );

  UPDATE public.profiles
  SET notification_preferences = '{"ticket_status": false}'::jsonb
  WHERE id = disabled_preference_admin_id;

  UPDATE public.profiles
  SET is_active = false
  WHERE id = inactive_admin_id;

  INSERT INTO public.social_webhooks (account_id, webhook_url, target_fingerprint, enabled)
  VALUES
    (active_admin_id, 'https://discord.com/api/webhooks/1/fake-overdue', 'overdue-active', true),
    (no_target_admin_id, 'https://discord.com/api/webhooks/2/fake-overdue-off', 'overdue-no-target', false);

  INSERT INTO public.tickets (
    id,
    status,
    category_id,
    space_id,
    description,
    reporter_email
  )
  VALUES
    (pending_ticket_id, 'pending', category_id, space_id, 'Pending overdue smoke', 'reporter-overdue@example.com'),
    (extended_ticket_id, 'in_progress', category_id, space_id, 'Extension active smoke', 'reporter-extended@example.com'),
    (expired_extension_ticket_id, 'pending', category_id, space_id, 'Extension expired smoke', 'reporter-expired@example.com');

  UPDATE public.ticket_overdue_state
  SET status_entered_at = date_trunc('day', now() AT TIME ZONE 'Asia/Taipei')
      - interval '6 days'
  WHERE ticket_id = pending_ticket_id;

  UPDATE public.ticket_overdue_state
  SET
    status_entered_at = date_trunc('day', now() AT TIME ZONE 'Asia/Taipei') - interval '20 days',
    sla_extension_deadline = (
      (now() AT TIME ZONE 'Asia/Taipei')::date + interval '1 day 23 hours 59 minutes'
    ) AT TIME ZONE 'Asia/Taipei',
    sla_extension_reason = '等待零件',
    sla_extension_handler = '技師 A',
    sla_extension_updated_at = now()
  WHERE ticket_id = extended_ticket_id;

  UPDATE public.ticket_overdue_state
  SET
    status_entered_at = date_trunc('day', now() AT TIME ZONE 'Asia/Taipei') - interval '20 days',
    sla_extension_deadline = (
      (now() AT TIME ZONE 'Asia/Taipei')::date - interval '1 minute'
    ) AT TIME ZONE 'Asia/Taipei',
    sla_extension_reason = '廠商支援',
    sla_extension_handler = '技師 B',
    sla_extension_updated_at = now()
  WHERE ticket_id = expired_extension_ticket_id;

  PERFORM public.notify_overdue_tickets();

  SELECT count(*) INTO notification_count
  FROM public.notifications
  WHERE ticket_id = pending_ticket_id
    AND event_type = 'ticket_overdue';

  IF notification_count <> 2 THEN
    RAISE EXCEPTION 'Expected two eligible Admin in-app overdue Notices, found %.', notification_count;
  END IF;

  SELECT count(*) INTO notification_count
  FROM public.notifications
  WHERE ticket_id = pending_ticket_id
    AND event_type = 'ticket_overdue'
    AND recipient_id IN (disabled_preference_admin_id, inactive_admin_id);

  IF notification_count <> 0 THEN
    RAISE EXCEPTION 'Expected disabled or inactive Admins not to receive an overdue Notice.';
  END IF;

  SELECT count(*) INTO delivery_count
  FROM public.notification_log
  WHERE ticket_id = pending_ticket_id
    AND event_type = 'ticket_overdue';

  IF delivery_count <> 2 THEN
    RAISE EXCEPTION 'Expected two Emails and one Social overdue Delivery, found %.', delivery_count;
  END IF;

  IF EXISTS (
    SELECT 1
    FROM public.notification_log
    WHERE ticket_id = extended_ticket_id
      AND event_type = 'ticket_overdue'
  ) THEN
    RAISE EXCEPTION 'Expected an active SLA Extension to suppress the overdue scan.';
  END IF;

  SELECT count(*) INTO delivery_count
  FROM public.notification_log
  WHERE ticket_id = expired_extension_ticket_id
    AND event_type = 'ticket_overdue';

  IF delivery_count <> 2 THEN
    RAISE EXCEPTION 'Expected expired Extension to create two Emails and one Social Delivery, found %.', delivery_count;
  END IF;

  SELECT count(*) INTO notification_count
  FROM public.notifications
  WHERE ticket_id = pending_ticket_id
    AND event_type = 'ticket_overdue'
    AND event_key IS NULL;

  IF notification_count <> 0 THEN
    RAISE EXCEPTION 'Expected in-app overdue Notices to carry the boundary event key.';
  END IF;

  PERFORM public.notify_overdue_tickets();

  SELECT count(*) INTO notification_count
  FROM public.notifications
  WHERE ticket_id IN (pending_ticket_id, expired_extension_ticket_id)
    AND event_type = 'ticket_overdue';

  IF notification_count <> 4 THEN
    RAISE EXCEPTION 'Expected repeated scans not to resend overdue Notices, found %.', notification_count;
  END IF;

  SELECT count(*) INTO delivery_count
  FROM public.notification_log
  WHERE ticket_id IN (pending_ticket_id, expired_extension_ticket_id)
    AND event_type = 'ticket_overdue';

  IF delivery_count <> 6 THEN
    RAISE EXCEPTION 'Expected repeated scans not to duplicate overdue Deliveries, found %.', delivery_count;
  END IF;

  UPDATE public.tickets
  SET status = 'completed'
  WHERE id = pending_ticket_id;

  UPDATE public.tickets
  SET status = 'pending'
  WHERE id = pending_ticket_id;

  UPDATE public.ticket_overdue_state
  SET status_entered_at = date_trunc('day', now() AT TIME ZONE 'Asia/Taipei') - interval '7 days'
  WHERE ticket_id = pending_ticket_id;

  PERFORM public.notify_overdue_tickets();

  SELECT count(DISTINCT event_key) INTO notification_count
  FROM public.notifications
  WHERE ticket_id = pending_ticket_id
    AND event_type = 'ticket_overdue';

  IF notification_count <> 2 THEN
    RAISE EXCEPTION 'Expected a status reset to create a new overdue boundary, found %.', notification_count;
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM public.notification_log
    WHERE ticket_id = pending_ticket_id
      AND event_type = 'ticket_overdue'
      AND channel = 'social'
      AND target_fingerprint = 'overdue-active'
  ) THEN
    RAISE EXCEPTION 'Expected the eligible Admin Social target to receive one overdue Delivery.';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM public.notification_log
    WHERE ticket_id = pending_ticket_id
      AND event_type = 'ticket_overdue'
      AND target_fingerprint = 'overdue-no-target'
  ) THEN
    RAISE EXCEPTION 'Expected a disabled Social switch not to receive an overdue Delivery.';
  END IF;

  SELECT sla_extension_deadline + interval '1 minute'
    INTO extension_boundary
  FROM public.ticket_overdue_state
  WHERE ticket_id = expired_extension_ticket_id;

  IF NOT EXISTS (
    SELECT 1
    FROM public.notification_log
    WHERE ticket_id = expired_extension_ticket_id
      AND event_type = 'ticket_overdue'
      AND event_key = format(
        'ticket:%s:ticket_overdue:%s',
        expired_extension_ticket_id,
        extract(epoch FROM extension_boundary)::text
      )
  ) THEN
    RAISE EXCEPTION 'Expected the expired Extension boundary to form the stable event key.';
  END IF;

  CREATE OR REPLACE FUNCTION public.fail_overdue_notification_log_insert()
  RETURNS TRIGGER
  LANGUAGE plpgsql
  AS $$
  BEGIN
    RAISE EXCEPTION 'simulated overdue notification ledger failure';
  END;
  $$;

  CREATE TRIGGER daily_overdue_notification_smoke_fail_ledger
    BEFORE INSERT ON public.notification_log
    FOR EACH ROW
    EXECUTE FUNCTION public.fail_overdue_notification_log_insert();

  INSERT INTO public.tickets (
    id,
    status,
    category_id,
    space_id,
    description,
    reporter_email
  )
  VALUES (
    failure_ticket_id,
    'pending',
    category_id,
    space_id,
    'Notification failure isolation smoke',
    'reporter-failure@example.com'
  );

  UPDATE public.ticket_overdue_state
  SET status_entered_at = date_trunc('day', now() AT TIME ZONE 'Asia/Taipei') - interval '6 days'
  WHERE ticket_id = failure_ticket_id;

  PERFORM public.notify_overdue_tickets();

  SELECT count(*) INTO notification_count
  FROM public.notifications
  WHERE ticket_id = failure_ticket_id
    AND event_type = 'ticket_overdue';

  IF notification_count <> 2 THEN
    RAISE EXCEPTION 'Expected in-app Notices before Email failure, found %.', notification_count;
  END IF;

  SELECT count(*) INTO delivery_count
  FROM public.notification_log
  WHERE ticket_id = failure_ticket_id;

  IF delivery_count <> 0 THEN
    RAISE EXCEPTION 'Expected a Notification ledger failure to leave no Delivery, found %.', delivery_count;
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM public.tickets
    WHERE id = pending_ticket_id
      AND status = 'pending'
  ) THEN
    RAISE EXCEPTION 'Expected Ticket state to survive a Notification ledger failure.';
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM public.ticket_overdue_state
    WHERE ticket_id = expired_extension_ticket_id
      AND sla_extension_reason = '廠商支援'
      AND sla_extension_handler = '技師 B'
  ) THEN
    RAISE EXCEPTION 'Expected Extension data to survive a Notification ledger failure.';
  END IF;

  SELECT count(*) INTO cron_job_count
  FROM cron.job
  WHERE jobname = 'repairhub-overdue-ticket-notifications'
    AND schedule = '0 1 * * *';

  IF cron_job_count <> 1 THEN
    RAISE EXCEPTION 'Expected one daily Asia/Taipei 09:00 overdue scan cron job, found %.', cron_job_count;
  END IF;
END
$daily_overdue_notification_smoke$;

ROLLBACK;
