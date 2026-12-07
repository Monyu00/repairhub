BEGIN;

DO $sla_extended_notification_smoke$
DECLARE
  building_id UUID := gen_random_uuid();
  category_id UUID := gen_random_uuid();
  space_id UUID := gen_random_uuid();
  active_admin_id UUID := gen_random_uuid();
  disabled_admin_id UUID := gen_random_uuid();
  inactive_admin_id UUID := gen_random_uuid();
  technician_id UUID := gen_random_uuid();
  other_technician_id UUID := gen_random_uuid();
  ticket_id UUID := gen_random_uuid();
  active_email TEXT := 'sla-admin-active@example.com';
  first_event_at TIMESTAMPTZ;
  second_event_at TIMESTAMPTZ;
  expected_event_key TEXT;
  notification_count INTEGER;
  delivery_count INTEGER;
BEGIN
  INSERT INTO public.buildings (id, name, code)
  VALUES (building_id, 'SLA Notice Building', 'SLN-' || left(building_id::text, 8));

  INSERT INTO public.categories (id, name, sort_order)
  VALUES (category_id, 'SLA Notice Category', 9993);

  INSERT INTO public.spaces (id, name, floor, building_id)
  VALUES (space_id, 'SLA Notice Space', 1, building_id);

  INSERT INTO auth.users (id, email)
  VALUES
    (active_admin_id, active_email),
    (disabled_admin_id, 'sla-admin-disabled@example.com'),
    (inactive_admin_id, 'sla-admin-inactive@example.com'),
    (technician_id, 'sla-technician@example.com'),
    (other_technician_id, 'sla-other-technician@example.com');

  UPDATE public.profiles
  SET user_role = 'admin'::public.user_role
  WHERE id IN (active_admin_id, disabled_admin_id, inactive_admin_id);

  UPDATE public.profiles
  SET user_role = 'technician'::public.user_role
  WHERE id IN (technician_id, other_technician_id);

  UPDATE public.profiles
  SET notification_preferences = '{"ticket_status": false}'::jsonb
  WHERE id = disabled_admin_id;

  UPDATE public.profiles
  SET is_active = false
  WHERE id = inactive_admin_id;

  INSERT INTO public.social_webhooks (account_id, webhook_url, target_fingerprint, enabled)
  VALUES
    (active_admin_id, 'https://discord.com/api/webhooks/1/fake-sla', 'sla-active', true),
    (disabled_admin_id, 'https://discord.com/api/webhooks/2/fake-sla-off', 'sla-disabled', true);

  INSERT INTO public.tickets (
    id,
    status,
    category_id,
    space_id,
    description,
    reporter_email,
    assigned_to
  )
  VALUES (
    ticket_id,
    'in_progress',
    category_id,
    space_id,
    'SLA extension notification smoke',
    'reporter-sla@example.com',
    technician_id
  );

  PERFORM set_config(
    'request.jwt.claims',
    json_build_object('sub', other_technician_id::text, 'role', 'authenticated')::text,
    true
  );

  DO $unauthorized$
  BEGIN
    PERFORM public.set_ticket_sla_extension(
      ticket_id,
      CURRENT_DATE + 1,
      '未授權延長',
      false
    );
    RAISE EXCEPTION 'Expected an unassigned Technician to be rejected.';
  EXCEPTION WHEN others THEN
    IF SQLERRM <> '僅管理者或負責技師可延長維修期限' THEN
      RAISE EXCEPTION 'Unexpected unauthorized extension error: %', SQLERRM;
    END IF;
  END
  $unauthorized$;

  IF EXISTS (
    SELECT 1
    FROM public.notification_log
    WHERE ticket_id = ticket_id
  ) THEN
    RAISE EXCEPTION 'Expected an unauthorized extension not to enqueue a notification.';
  END IF;

  PERFORM set_config(
    'request.jwt.claims',
    json_build_object('sub', technician_id::text, 'role', 'authenticated')::text,
    true
  );
  PERFORM public.set_ticket_sla_extension(
    ticket_id,
    CURRENT_DATE + 2,
    '等待零件',
    false
  );

  SELECT sla_extension_updated_at INTO first_event_at
  FROM public.ticket_overdue_state
  WHERE ticket_id = ticket_id;

  SELECT count(*) INTO notification_count
  FROM public.notifications
  WHERE ticket_id = ticket_id
    AND event_type = 'ticket_sla_extended';

  IF notification_count <> 1 THEN
    RAISE EXCEPTION 'Expected one eligible Admin in-app SLA extension Notice, found %.', notification_count;
  END IF;

  IF EXISTS (
    SELECT 1
    FROM public.notifications
    WHERE ticket_id = ticket_id
      AND recipient_id IN (disabled_admin_id, inactive_admin_id)
  ) THEN
    RAISE EXCEPTION 'Expected disabled or inactive Admins not to receive an SLA extension Notice.';
  END IF;

  SELECT count(*) INTO delivery_count
  FROM public.notification_log
  WHERE ticket_id = ticket_id
    AND event_type = 'ticket_sla_extended';

  IF delivery_count <> 2 THEN
    RAISE EXCEPTION 'Expected one Email and one Social SLA extension Delivery, found %.', delivery_count;
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM public.notification_log
    WHERE ticket_id = ticket_id
      AND event_type = 'ticket_sla_extended'
      AND recipient_email = lower(active_email)
  ) THEN
    RAISE EXCEPTION 'Expected the eligible Admin Email to receive an SLA extension Delivery.';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM public.notification_log
    WHERE ticket_id = ticket_id
      AND target_fingerprint = 'sla-disabled'
  ) THEN
    RAISE EXCEPTION 'Expected a preference-disabled Admin Social target not to receive a Delivery.';
  END IF;

  expected_event_key := format(
    'ticket:%s:ticket_sla_extended:%s',
    ticket_id,
    extract(epoch FROM first_event_at)::text
  );

  IF NOT EXISTS (
    SELECT 1
    FROM public.notifications
    WHERE ticket_id = ticket_id
      AND event_type = 'ticket_sla_extended'
      AND event_key = expected_event_key
  ) THEN
    RAISE EXCEPTION 'Expected the extension update timestamp to form the stable event key.';
  END IF;

  PERFORM public.set_ticket_sla_extension(
    ticket_id,
    CURRENT_DATE + 3,
    '廠商支援',
    false
  );

  SELECT sla_extension_updated_at INTO second_event_at
  FROM public.ticket_overdue_state
  WHERE ticket_id = ticket_id;

  IF second_event_at = first_event_at THEN
    RAISE EXCEPTION 'Expected each actual extension update to get a new event boundary.';
  END IF;

  SELECT count(*) INTO notification_count
  FROM public.notifications
  WHERE ticket_id = ticket_id
    AND event_type = 'ticket_sla_extended';

  IF notification_count <> 2 THEN
    RAISE EXCEPTION 'Expected a second extension to create a new in-app Notice, found %.', notification_count;
  END IF;

  SELECT count(*) INTO delivery_count
  FROM public.notification_log
  WHERE ticket_id = ticket_id
    AND event_type = 'ticket_sla_extended';

  IF delivery_count <> 4 THEN
    RAISE EXCEPTION 'Expected a second extension to create Email and Social Deliveries, found %.', delivery_count;
  END IF;

  IF EXISTS (
    SELECT 1
    FROM public.notifications AS notification
    JOIN public.notifications AS duplicate
      ON duplicate.ticket_id = notification.ticket_id
      AND duplicate.event_type = notification.event_type
      AND duplicate.event_key = notification.event_key
      AND duplicate.id <> notification.id
    WHERE notification.ticket_id = ticket_id
      AND notification.event_type = 'ticket_sla_extended'
  ) THEN
    RAISE EXCEPTION 'Expected retries or repeated queues not to duplicate a recipient Notice.';
  END IF;

  PERFORM set_config(
    'request.jwt.claims',
    json_build_object('sub', active_admin_id::text, 'role', 'authenticated')::text,
    true
  );
  PERFORM public.set_ticket_sla_extension(
    ticket_id,
    CURRENT_DATE + 4,
    'Admin 不應通知',
    false
  );

  SELECT count(*) INTO notification_count
  FROM public.notifications
  WHERE ticket_id = ticket_id
    AND event_type = 'ticket_sla_extended';

  IF notification_count <> 3 THEN
    RAISE EXCEPTION 'Expected an Admin extension to create the eligible Admin Notice, found %.', notification_count;
  END IF;

  SELECT count(*) INTO delivery_count
  FROM public.notification_log
  WHERE ticket_id = ticket_id
    AND event_type = 'ticket_sla_extended';

  IF delivery_count <> 6 THEN
    RAISE EXCEPTION 'Expected an Admin extension to enqueue eligible Deliveries, found %.', delivery_count;
  END IF;

  PERFORM public.set_ticket_sla_extension(
    ticket_id,
    NULL,
    NULL,
    true
  );

  SELECT count(*) INTO notification_count
  FROM public.notifications
  WHERE ticket_id = ticket_id
    AND event_type = 'ticket_sla_extended';

  IF notification_count <> 2 THEN
    RAISE EXCEPTION 'Expected clearing not to create a Notice, found %.', notification_count;
  END IF;

  SELECT count(*) INTO delivery_count
  FROM public.notification_log
  WHERE ticket_id = ticket_id
    AND event_type = 'ticket_sla_extended';

  IF delivery_count <> 4 THEN
    RAISE EXCEPTION 'Expected clearing not to enqueue a Delivery, found %.', delivery_count;
  END IF;

  CREATE OR REPLACE FUNCTION public.fail_sla_notification_log_insert()
  RETURNS TRIGGER
  LANGUAGE plpgsql
  AS $$
  BEGIN
    RAISE EXCEPTION 'simulated SLA extension notification ledger failure';
  END;
  $$;

  CREATE TRIGGER sla_extended_notification_smoke_fail_ledger
    BEFORE INSERT ON public.notification_log
    FOR EACH ROW
    EXECUTE FUNCTION public.fail_sla_notification_log_insert();

  PERFORM set_config(
    'request.jwt.claims',
    json_build_object('sub', technician_id::text, 'role', 'authenticated')::text,
    true
  );
  PERFORM public.set_ticket_sla_extension(
    ticket_id,
    CURRENT_DATE + 5,
    '佇列失敗不回滾',
    false
  );

  IF NOT EXISTS (
    SELECT 1
    FROM public.ticket_overdue_state
    WHERE ticket_id = ticket_id
      AND sla_extension_reason = '佇列失敗不回滾'
      AND sla_extension_deadline = ((CURRENT_DATE + 5)::timestamp AT TIME ZONE 'Asia/Taipei')
        + interval '23 hours 59 minutes'
  ) THEN
    RAISE EXCEPTION 'Expected Ticket extension state to survive a Notification queue failure.';
  END IF;

  SELECT count(*) INTO notification_count
  FROM public.notifications
  WHERE ticket_id = ticket_id
    AND event_type = 'ticket_sla_extended';

  IF notification_count <> 3 THEN
    RAISE EXCEPTION 'Expected in-app Notice isolation before Email failure, found %.', notification_count;
  END IF;

  SELECT count(*) INTO delivery_count
  FROM public.notification_log
  WHERE ticket_id = ticket_id
    AND event_type = 'ticket_sla_extended';

  IF delivery_count <> 4 THEN
    RAISE EXCEPTION 'Expected failed Email queueing to leave the prior Deliveries untouched, found %.', delivery_count;
  END IF;
END
$sla_extended_notification_smoke$;

ROLLBACK;
