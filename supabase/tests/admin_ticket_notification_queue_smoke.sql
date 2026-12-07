BEGIN;

DO $admin_ticket_notification_queue_smoke$
DECLARE
  building_id UUID := gen_random_uuid();
  category_id UUID := gen_random_uuid();
  space_id UUID := gen_random_uuid();
  eligible_admin_id UUID := gen_random_uuid();
  duplicate_admin_id UUID := gen_random_uuid();
  duplicate_second_admin_id UUID := gen_random_uuid();
  no_social_admin_id UUID := gen_random_uuid();
  disabled_admin_id UUID := gen_random_uuid();
  inactive_admin_id UUID := gen_random_uuid();
  failing_admin_id UUID := gen_random_uuid();
  success_admin_id UUID := gen_random_uuid();
  all_channel_ticket_id UUID := gen_random_uuid();
  idempotent_ticket_id UUID := gen_random_uuid();
  duplicate_social_ticket_id UUID := gen_random_uuid();
  failure_ticket_id UUID := gen_random_uuid();
  event_at TIMESTAMPTZ := '2026-01-01 09:00:00+08'::timestamptz;
  event_key TEXT;
  notification_count INTEGER;
  delivery_count INTEGER;
BEGIN
  INSERT INTO public.buildings (id, name, code)
  VALUES (building_id, 'Admin Queue Building', 'AQB-' || left(building_id::text, 8));

  INSERT INTO public.categories (id, name, sort_order)
  VALUES (category_id, 'Admin Queue Category', 9994);

  INSERT INTO public.spaces (id, name, floor, building_id)
  VALUES (space_id, 'Admin Queue Space', 1, building_id);

  INSERT INTO auth.users (id, email)
  VALUES
    (eligible_admin_id, 'admin-queue-eligible@example.com'),
    (duplicate_admin_id, 'admin-queue-duplicate@example.com'),
    (duplicate_second_admin_id, 'admin-queue-duplicate-two@example.com'),
    (no_social_admin_id, 'admin-queue-no-social@example.com'),
    (disabled_admin_id, 'admin-queue-disabled@example.com'),
    (inactive_admin_id, 'admin-queue-inactive@example.com'),
    (failing_admin_id, 'admin-queue-failing@example.com'),
    (success_admin_id, 'admin-queue-success@example.com');

  UPDATE public.profiles
  SET user_role = 'admin'::public.user_role
  WHERE id IN (
    eligible_admin_id,
    duplicate_admin_id,
    duplicate_second_admin_id,
    no_social_admin_id,
    disabled_admin_id,
    inactive_admin_id,
    failing_admin_id,
    success_admin_id
  );

  UPDATE public.profiles
  SET notification_preferences = '{"ticket_status": false}'::jsonb
  WHERE id = disabled_admin_id;

  UPDATE public.profiles
  SET is_active = false
  WHERE id = inactive_admin_id;

  INSERT INTO public.social_webhooks (account_id, webhook_url, target_fingerprint, enabled)
  VALUES
    (eligible_admin_id, 'https://discord.com/api/webhooks/1/fake-admin-queue', 'admin-queue-eligible', true),
    (duplicate_admin_id, 'https://discord.com/api/webhooks/2/fake-admin-queue-duplicate-a', 'admin-queue-duplicate', true),
    (duplicate_second_admin_id, 'https://discord.com/api/webhooks/3/fake-admin-queue-duplicate-b', 'admin-queue-duplicate', true),
    (no_social_admin_id, 'https://discord.com/api/webhooks/4/fake-admin-queue-off', 'admin-queue-no-social', false),
    (disabled_admin_id, 'https://discord.com/api/webhooks/5/fake-admin-queue-disabled', 'admin-queue-disabled', true),
    (inactive_admin_id, 'https://discord.com/api/webhooks/6/fake-admin-queue-inactive', 'admin-queue-inactive', true),
    (failing_admin_id, 'https://discord.com/api/webhooks/7/fake-admin-queue-fail', 'admin-queue-fail', true),
    (success_admin_id, 'https://discord.com/api/webhooks/8/fake-admin-queue-success', 'admin-queue-success', true);

  INSERT INTO public.tickets (
    id,
    status,
    category_id,
    space_id,
    description,
    reporter_email
  )
  VALUES
    (all_channel_ticket_id, 'pending', category_id, space_id, 'Admin queue all channels', 'reporter-admin-queue@example.com'),
    (idempotent_ticket_id, 'pending', category_id, space_id, 'Admin queue idempotency', 'reporter-admin-queue@example.com'),
    (duplicate_social_ticket_id, 'pending', category_id, space_id, 'Admin queue social dedup', 'reporter-admin-queue@example.com'),
    (failure_ticket_id, 'pending', category_id, space_id, 'Admin queue failure isolation', 'reporter-admin-queue@example.com');

  PERFORM public.enqueue_admin_ticket_notification(all_channel_ticket_id, 'ticket_overdue', event_at);

  SELECT count(*) INTO notification_count
  FROM public.notifications
  WHERE ticket_id = all_channel_ticket_id
    AND event_type = 'ticket_overdue'
    AND recipient_id IN (
      eligible_admin_id,
      duplicate_admin_id,
      duplicate_second_admin_id,
      no_social_admin_id,
      failing_admin_id,
      success_admin_id
    );

  IF notification_count <> 6 THEN
    RAISE EXCEPTION 'Expected six eligible Admin In-app Notifications, found %.', notification_count;
  END IF;

  SELECT count(*) INTO notification_count
  FROM public.notifications
  WHERE ticket_id = all_channel_ticket_id
    AND event_type = 'ticket_overdue'
    AND recipient_id = disabled_admin_id;

  IF notification_count <> 0 THEN
    RAISE EXCEPTION 'Expected the disabled Admin to have no In-app Notification, found %.', notification_count;
  END IF;

  SELECT count(*) INTO notification_count
  FROM public.notifications
  WHERE ticket_id = all_channel_ticket_id
    AND event_type = 'ticket_overdue'
    AND recipient_id = inactive_admin_id;

  IF notification_count <> 0 THEN
    RAISE EXCEPTION 'Expected the inactive Admin to have no In-app Notification, found %.', notification_count;
  END IF;

  SELECT count(*) INTO delivery_count
  FROM public.notification_log
  WHERE ticket_id = all_channel_ticket_id
    AND event_type = 'ticket_overdue';

  IF delivery_count <> 10 THEN
    RAISE EXCEPTION 'Expected six Emails and four Social Deliveries, found %.', delivery_count;
  END IF;

  event_key := format(
    'ticket:%s:ticket_overdue:%s',
    all_channel_ticket_id,
    extract(epoch FROM event_at)::text
  );

  IF NOT EXISTS (
    SELECT 1
    FROM public.notifications
    WHERE ticket_id = all_channel_ticket_id
      AND recipient_id = eligible_admin_id
      AND event_key = event_key
  ) THEN
    RAISE EXCEPTION 'Expected the boundary timestamp to form the stable In-app event key.';
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM public.notifications AS notification
    JOIN public.notification_log AS delivery
      ON delivery.ticket_id = notification.ticket_id
      AND delivery.event_type = notification.event_type
      AND delivery.event_key = notification.event_key
    WHERE notification.ticket_id = all_channel_ticket_id
      AND notification.event_type = 'ticket_overdue'
      AND notification.recipient_id = eligible_admin_id
      AND delivery.channel = 'email'
      AND delivery.recipient_email = 'admin-queue-eligible@example.com'
  ) THEN
    RAISE EXCEPTION 'Expected In-app and Email rows to use the same supported-event event key.';
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM public.notifications AS notification
    JOIN public.notification_log AS delivery
      ON delivery.ticket_id = notification.ticket_id
      AND delivery.event_type = notification.event_type
      AND delivery.event_key = notification.event_key
    WHERE notification.ticket_id = all_channel_ticket_id
      AND notification.event_type = 'ticket_overdue'
      AND notification.recipient_id = eligible_admin_id
      AND delivery.channel = 'social'
      AND delivery.target_fingerprint = 'admin-queue-eligible'
  ) THEN
    RAISE EXCEPTION 'Expected In-app and Social rows to use the same supported-event event key.';
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM public.notification_log
    WHERE ticket_id = all_channel_ticket_id
      AND event_type = 'ticket_overdue'
      AND channel = 'social'
      AND target_fingerprint = 'admin-queue-eligible'
  ) THEN
    RAISE EXCEPTION 'Expected the eligible Admin Social Delivery.';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM public.notification_log
    WHERE ticket_id = all_channel_ticket_id
      AND target_fingerprint = 'admin-queue-no-social'
  ) THEN
    RAISE EXCEPTION 'Expected a disabled Social webhook not to receive a Delivery.';
  END IF;

  SELECT count(*) INTO delivery_count
  FROM public.notification_log
  WHERE ticket_id = all_channel_ticket_id
    AND event_type = 'ticket_overdue'
    AND channel = 'email'
    AND recipient_email = 'admin-queue-disabled@example.com';

  IF delivery_count <> 0 THEN
    RAISE EXCEPTION 'Expected the disabled Admin to have no Email Delivery, found %.', delivery_count;
  END IF;

  SELECT count(*) INTO delivery_count
  FROM public.notification_log
  WHERE ticket_id = all_channel_ticket_id
    AND event_type = 'ticket_overdue'
    AND channel = 'social'
    AND target_fingerprint = 'admin-queue-disabled';

  IF delivery_count <> 0 THEN
    RAISE EXCEPTION 'Expected the disabled Admin to have no Social Delivery, found %.', delivery_count;
  END IF;

  SELECT count(*) INTO delivery_count
  FROM public.notification_log
  WHERE ticket_id = all_channel_ticket_id
    AND event_type = 'ticket_overdue'
    AND channel = 'email'
    AND recipient_email = 'admin-queue-inactive@example.com';

  IF delivery_count <> 0 THEN
    RAISE EXCEPTION 'Expected the inactive Admin to have no Email Delivery, found %.', delivery_count;
  END IF;

  SELECT count(*) INTO delivery_count
  FROM public.notification_log
  WHERE ticket_id = all_channel_ticket_id
    AND event_type = 'ticket_overdue'
    AND channel = 'social'
    AND target_fingerprint = 'admin-queue-inactive';

  IF delivery_count <> 0 THEN
    RAISE EXCEPTION 'Expected the inactive Admin to have no Social Delivery, found %.', delivery_count;
  END IF;

  IF NOT has_function_privilege('service_role', 'public.enqueue_admin_ticket_notification(UUID, TEXT, TIMESTAMPTZ)', 'EXECUTE')
    OR has_function_privilege('anon', 'public.enqueue_admin_ticket_notification(UUID, TEXT, TIMESTAMPTZ)', 'EXECUTE')
    OR has_function_privilege('authenticated', 'public.enqueue_admin_ticket_notification(UUID, TEXT, TIMESTAMPTZ)', 'EXECUTE') THEN
    RAISE EXCEPTION 'Admin ticket notification queue must be service-role-only.';
  END IF;

  DO $unsupported$
  BEGIN
    PERFORM public.enqueue_admin_ticket_notification(all_channel_ticket_id, 'unsupported', event_at);
    RAISE EXCEPTION 'Expected an unsupported event type to be rejected.';
  EXCEPTION WHEN others THEN
    IF SQLERRM <> 'Unsupported admin ticket notification event type: unsupported' THEN
      RAISE EXCEPTION 'Unexpected unsupported event error: %', SQLERRM;
    END IF;
  END
  $unsupported$;

  PERFORM public.enqueue_admin_ticket_notification(idempotent_ticket_id, 'ticket_sla_extended', event_at);
  PERFORM public.enqueue_admin_ticket_notification(idempotent_ticket_id, 'ticket_sla_extended', event_at);

  SELECT count(*) INTO notification_count
  FROM public.notifications
  WHERE ticket_id = idempotent_ticket_id
    AND event_type = 'ticket_sla_extended';

  IF notification_count <> 6 THEN
    RAISE EXCEPTION 'Expected repeated queueing to keep six In-app Notifications, found %.', notification_count;
  END IF;

  SELECT count(*) INTO delivery_count
  FROM public.notification_log
  WHERE ticket_id = idempotent_ticket_id
    AND event_type = 'ticket_sla_extended';

  IF delivery_count <> 10 THEN
    RAISE EXCEPTION 'Expected repeated queueing to keep ten Deliveries, found %.', delivery_count;
  END IF;

  PERFORM public.enqueue_admin_ticket_notification(duplicate_social_ticket_id, 'ticket_overdue', event_at);

  SELECT count(*) INTO delivery_count
  FROM public.notification_log
  WHERE ticket_id = duplicate_social_ticket_id
    AND event_type = 'ticket_overdue'
    AND channel = 'social'
    AND target_fingerprint = 'admin-queue-duplicate';

  IF delivery_count <> 1 THEN
    RAISE EXCEPTION 'Expected two duplicate Admin accounts to collapse to one Social Delivery, found %.', delivery_count;
  END IF;

  CREATE OR REPLACE FUNCTION public.fail_admin_queue_recipient_notification()
  RETURNS TRIGGER
  LANGUAGE plpgsql
  AS $$
  BEGIN
    RAISE EXCEPTION 'simulated admin recipient notification failure';
  END;
  $$;

  CREATE TRIGGER admin_ticket_notification_queue_smoke_fail_recipient
    BEFORE INSERT ON public.notifications
    FOR EACH ROW
    WHEN (NEW.recipient_id = failing_admin_id)
    EXECUTE FUNCTION public.fail_admin_queue_recipient_notification();

  PERFORM public.enqueue_admin_ticket_notification(failure_ticket_id, 'ticket_overdue', event_at);

  SELECT count(*) INTO notification_count
  FROM public.notifications
  WHERE ticket_id = failure_ticket_id
    AND recipient_id = failing_admin_id;

  IF notification_count <> 0 THEN
    RAISE EXCEPTION 'Expected the failing recipient to have no In-app Notification, found %.', notification_count;
  END IF;

  SELECT count(*) INTO notification_count
  FROM public.notifications
  WHERE ticket_id = failure_ticket_id
    AND recipient_id = success_admin_id;

  IF notification_count <> 1 THEN
    RAISE EXCEPTION 'Expected another recipient to keep its In-app Notification, found %.', notification_count;
  END IF;

  SELECT count(*) INTO delivery_count
  FROM public.notification_log
  WHERE ticket_id = failure_ticket_id
    AND channel = 'email'
    AND recipient_email = 'admin-queue-success@example.com';

  IF delivery_count <> 1 THEN
    RAISE EXCEPTION 'Expected another recipient to keep its Email Delivery, found %.', delivery_count;
  END IF;

  SELECT count(*) INTO delivery_count
  FROM public.notification_log
  WHERE ticket_id = failure_ticket_id
    AND channel = 'email'
    AND recipient_email = 'admin-queue-failing@example.com';

  IF delivery_count <> 1 THEN
    RAISE EXCEPTION 'Expected the failing recipient to keep its Email Delivery, found %.', delivery_count;
  END IF;

  SELECT count(*) INTO delivery_count
  FROM public.notification_log
  WHERE ticket_id = failure_ticket_id
    AND channel = 'social'
    AND target_fingerprint = 'admin-queue-fail';

  IF delivery_count <> 1 THEN
    RAISE EXCEPTION 'Expected the failing recipient to keep its Social Delivery, found %.', delivery_count;
  END IF;

  SELECT count(*) INTO delivery_count
  FROM public.notification_log
  WHERE ticket_id = failure_ticket_id
    AND channel = 'email'
    AND recipient_email = 'admin-queue-success@example.com';

  IF delivery_count <> 1 THEN
    RAISE EXCEPTION 'Expected another recipient to keep its Email Delivery, found %.', delivery_count;
  END IF;

  SELECT count(*) INTO delivery_count
  FROM public.notification_log
  WHERE ticket_id = failure_ticket_id
    AND channel = 'social'
    AND target_fingerprint = 'admin-queue-success';

  IF delivery_count <> 1 THEN
    RAISE EXCEPTION 'Expected another recipient to keep its Social Delivery, found %.', delivery_count;
  END IF;
END
$admin_ticket_notification_queue_smoke$;

ROLLBACK;
