BEGIN;

DO $role_channel_notification_preferences_smoke$
DECLARE
  building_id UUID := gen_random_uuid();
  category_id UUID := gen_random_uuid();
  space_id UUID := gen_random_uuid();
  ticket_id UUID := gen_random_uuid();
  overdue_ticket_id UUID := gen_random_uuid();
  new_ticket_id UUID := gen_random_uuid();
  admin_id UUID := gen_random_uuid();
  technician_id UUID := gen_random_uuid();
  event_at TIMESTAMPTZ := '2026-12-10 08:00:00+00'::timestamptz;
  row_count INTEGER;
BEGIN
  INSERT INTO public.buildings (id, name, code)
  VALUES (building_id, 'Role Channel Preference Building', 'RCP-' || left(building_id::text, 8));

  INSERT INTO public.categories (id, name, sort_order)
  VALUES (category_id, 'Role Channel Preference Category', 9990);

  INSERT INTO public.spaces (id, name, floor, building_id)
  VALUES (space_id, 'Role Channel Preference Space', 1, building_id);

  INSERT INTO auth.users (id, email)
  VALUES
    (admin_id, 'role-channel-admin@example.com'),
    (technician_id, 'role-channel-technician@example.com');

  UPDATE public.profiles
  SET
    user_role = 'admin'::public.user_role,
    notification_preferences = jsonb_build_object(
      'ticket_status', false,
      'new_ticket', true,
      'admin', jsonb_build_object(
        'all_ticket_status', jsonb_build_object('email', true, 'discord', false)
      )
    )
  WHERE id = admin_id;

  UPDATE public.profiles
  SET
    user_role = 'technician'::public.user_role,
    notification_preferences = jsonb_build_object(
      'ticket_status', true,
      'new_ticket', true,
      'technician', jsonb_build_object(
        'assigned_ticket_status', jsonb_build_object('in_app', true, 'email', false, 'discord', true)
      )
    )
  WHERE id = technician_id;

  INSERT INTO public.social_webhooks (account_id, webhook_url, target_fingerprint, enabled)
  VALUES
    (admin_id, 'https://discord.com/api/webhooks/1/shared', 'shared-target-fingerprint', TRUE),
    (technician_id, 'https://discord.com/api/webhooks/2/shared', 'shared-target-fingerprint', TRUE);

  -- Reporter and Technician are separate recipient roles even when the Technician is the Reporter.
  INSERT INTO public.tickets (
    id,
    status,
    category_id,
    space_id,
    description,
    reporter_email,
    reporter_phone,
    assigned_to
  )
  VALUES (
    ticket_id,
    'in_progress',
    category_id,
    space_id,
    'Role channel notification preference smoke fixture',
    'role-channel-technician@example.com',
    '0912345678',
    technician_id
  );

  INSERT INTO public.tickets (
    id,
    status,
    category_id,
    space_id,
    description,
    reporter_email,
    assigned_to
  )
  VALUES
    (
      overdue_ticket_id,
      'in_progress',
      category_id,
      space_id,
      'Role channel overdue preference smoke fixture',
      'anonymous-role-channel@example.com',
      technician_id
    ),
    (
      new_ticket_id,
      'pending',
      category_id,
      space_id,
      'Role channel new-ticket preference smoke fixture',
      'anonymous-role-channel-new@example.com',
      NULL
    );

  UPDATE public.tickets
  SET status = 'completed'
  WHERE id = ticket_id;

  IF public.resolve_social_notification_target('shared-target-fingerprint', 'assigned') IS NULL THEN
    RAISE EXCEPTION 'A shared Discord target must resolve when any bound Account enables the item.';
  END IF;

  SELECT count(*) INTO row_count
  FROM public.notifications
  WHERE ticket_id = ticket_id
    AND recipient_id = technician_id
    AND event_type = 'completed';

  IF row_count <> 1 THEN
    RAISE EXCEPTION 'The assigned Technician in-app preference must produce one status row, found %.', row_count;
  END IF;

  IF EXISTS (
    SELECT 1
    FROM public.notifications
    WHERE ticket_id = ticket_id
      AND recipient_id = admin_id
  ) THEN
    RAISE EXCEPTION 'The Admin all-status in-app preference must be disabled.';
  END IF;

  SELECT count(*) INTO row_count
  FROM public.notification_log
  WHERE ticket_id = ticket_id
    AND event_type = 'completed'
    AND channel = 'email'
    AND recipient_email = 'role-channel-admin@example.com';

  IF row_count <> 1 THEN
    RAISE EXCEPTION 'The Admin all-status Email preference must produce one delivery, found %.', row_count;
  END IF;

  IF EXISTS (
    SELECT 1
    FROM public.notification_log
    WHERE ticket_id = ticket_id
      AND event_type = 'completed'
      AND channel = 'email'
      AND recipient_email = 'role-channel-technician@example.com'
  ) THEN
    RAISE EXCEPTION 'The Technician assigned-status Email preference must be disabled.';
  END IF;

  SELECT count(*) INTO row_count
  FROM public.notification_log
  WHERE ticket_id = ticket_id
    AND event_type = 'completed'
    AND channel = 'social'
    AND target_fingerprint = 'shared-target-fingerprint';

  IF row_count <> 1 THEN
    RAISE EXCEPTION 'The Technician assigned-status Discord preference must produce one deduplicated delivery, found %.', row_count;
  END IF;

  PERFORM public.notify_ticket_event(
    overdue_ticket_id,
    'ticket_overdue',
    event_at
  );

  IF EXISTS (
    SELECT 1
    FROM public.notifications
    WHERE ticket_id = overdue_ticket_id
      AND recipient_id = admin_id
  ) THEN
    RAISE EXCEPTION 'A missing Admin overdue item within a nested role must be disabled.';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM public.notification_log
    WHERE ticket_id = overdue_ticket_id
      AND recipient_email = 'role-channel-admin@example.com'
  ) THEN
    RAISE EXCEPTION 'A missing Admin overdue item must not produce Deliveries.';
  END IF;

  UPDATE public.tickets
  SET notification_ready_at = now()
  WHERE id = new_ticket_id;

  IF EXISTS (
    SELECT 1
    FROM public.notification_log
    WHERE ticket_id = new_ticket_id
      AND recipient_email = 'role-channel-technician@example.com'
      AND event_type = 'new_ticket'
  ) THEN
    RAISE EXCEPTION 'A missing Technician subscribed-new-ticket item within a nested role must be disabled.';
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM public.notification_log
    WHERE ticket_id = new_ticket_id
      AND recipient_email = 'role-channel-admin@example.com'
      AND event_type = 'new_ticket'
  ) THEN
    RAISE EXCEPTION 'An explicit true Admin all-status Email preference must produce a new-ticket Delivery.';
  END IF;
END
$role_channel_notification_preferences_smoke$;

ROLLBACK;
