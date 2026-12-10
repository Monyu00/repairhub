BEGIN;

DO $role_aware_ticket_notifications_smoke$
DECLARE
  building_id UUID := gen_random_uuid();
  category_id UUID := gen_random_uuid();
  space_id UUID := gen_random_uuid();
  claimed_ticket_id UUID := gen_random_uuid();
  assigned_ticket_id UUID := gen_random_uuid();
  reporter_id UUID := gen_random_uuid();
  technician_id UUID := gen_random_uuid();
  admin_id UUID := gen_random_uuid();
  claimed_delivery RECORD;
  delivery_count INTEGER;
BEGIN
  INSERT INTO public.buildings (id, name, code)
  VALUES (building_id, 'Role Aware Notification Building', 'RAN-' || left(building_id::text, 8));

  INSERT INTO public.categories (id, name, sort_order)
  VALUES (category_id, 'Role Aware Notification Category', 9989);

  INSERT INTO public.spaces (id, name, floor, building_id)
  VALUES (space_id, 'Role Aware Notification Space', 1, building_id);

  INSERT INTO auth.users (id, email)
  VALUES
    (reporter_id, 'role-aware-reporter@example.com'),
    (technician_id, 'role-aware-technician@example.com'),
    (admin_id, 'role-aware-admin@example.com');

  UPDATE public.profiles
  SET user_role = 'technician'::public.user_role
  WHERE id = technician_id;

  UPDATE public.profiles
  SET user_role = 'admin'::public.user_role
  WHERE id = admin_id;

  INSERT INTO public.social_webhooks (account_id, webhook_url, target_fingerprint, enabled)
  VALUES
    (technician_id, 'https://discord.com/api/webhooks/1/role-aware-tech', 'role-aware-tech', TRUE),
    (admin_id, 'https://discord.com/api/webhooks/2/role-aware-admin', 'role-aware-admin', TRUE);

  INSERT INTO public.tickets (
    id,
    status,
    category_id,
    space_id,
    description,
    reporter_email
  )
  VALUES
    (
      claimed_ticket_id,
      'pending',
      category_id,
      space_id,
      'Autonomous claim notification smoke',
      'role-aware-reporter@example.com'
    ),
    (
      assigned_ticket_id,
      'pending',
      category_id,
      space_id,
      'Admin assignment notification smoke',
      'role-aware-reporter@example.com'
    );

  PERFORM set_config(
    'request.jwt.claims',
    json_build_object('sub', technician_id::text)::text,
    TRUE
  );

  UPDATE public.tickets
  SET
    status = 'in_progress'::public.ticket_status,
    assigned_to = technician_id
  WHERE id = claimed_ticket_id;

  PERFORM set_config('request.jwt.claims', NULL, TRUE);

  IF EXISTS (
    SELECT 1
    FROM public.notification_log
    WHERE ticket_id = claimed_ticket_id
      AND event_type = 'assigned'
  ) THEN
    RAISE EXCEPTION 'An autonomous claim must not create an assigned Delivery.';
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM public.notification_log
    WHERE ticket_id = claimed_ticket_id
      AND channel = 'email'
      AND event_type = 'in_progress'
      AND recipient_email = 'role-aware-technician@example.com'
      AND recipient_role = 'technician'
  ) THEN
    RAISE EXCEPTION 'An autonomous claim must email the Technician with the technician role.';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM public.notification_log
    WHERE ticket_id = claimed_ticket_id
      AND channel = 'email'
      AND event_type = 'in_progress'
      AND recipient_email = 'role-aware-technician@example.com'
      AND recipient_role = 'reporter'
  ) THEN
    RAISE EXCEPTION 'A Technician Account must not inherit Reporter Email copy for a claim.';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM public.notifications
    WHERE ticket_id = claimed_ticket_id
      AND recipient_id = technician_id
      AND event_type = 'assigned'
  ) THEN
    RAISE EXCEPTION 'An autonomous claim must not create an assigned In-app Notification.';
  END IF;

  SELECT * INTO claimed_delivery
  FROM public.claim_notification_delivery(
    (
      SELECT id
      FROM public.notification_log
      WHERE ticket_id = claimed_ticket_id
        AND channel = 'email'
        AND event_type = 'in_progress'
        AND recipient_email = 'role-aware-technician@example.com'
      LIMIT 1
    )
  );

  IF claimed_delivery.recipient_role IS DISTINCT FROM 'technician' THEN
    RAISE EXCEPTION 'Claim RPC must return the recipient role, found %.', claimed_delivery.recipient_role;
  END IF;

  PERFORM set_config(
    'request.jwt.claims',
    json_build_object('sub', admin_id::text)::text,
    TRUE
  );

  UPDATE public.tickets
  SET
    status = 'in_progress'::public.ticket_status,
    assigned_to = technician_id
  WHERE id = assigned_ticket_id;

  PERFORM set_config('request.jwt.claims', NULL, TRUE);

  SELECT count(*) INTO delivery_count
  FROM public.notification_log
  WHERE ticket_id = assigned_ticket_id
    AND channel = 'email'
    AND event_type = 'in_progress'
    AND recipient_email = 'role-aware-technician@example.com';

  IF delivery_count <> 0 THEN
    RAISE EXCEPTION 'An Admin assignment must not create an in_progress Technician Email, found %.', delivery_count;
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM public.notification_log
    WHERE ticket_id = assigned_ticket_id
      AND channel = 'email'
      AND event_type = 'assigned'
      AND recipient_email = 'role-aware-technician@example.com'
      AND recipient_role = 'technician'
  ) THEN
    RAISE EXCEPTION 'An Admin assignment must email the Technician with the technician role.';
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM public.notification_log
    WHERE ticket_id = assigned_ticket_id
      AND channel = 'email'
      AND event_type = 'in_progress'
      AND recipient_email = 'role-aware-admin@example.com'
      AND recipient_role = 'admin'
  ) THEN
    RAISE EXCEPTION 'An Admin assignment must email Admins with the admin role.';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM public.notifications
    WHERE ticket_id = assigned_ticket_id
      AND recipient_id = technician_id
      AND event_type = 'in_progress'
  ) THEN
    RAISE EXCEPTION 'An Admin assignment must not create an in_progress In-app Notification for the Technician.';
  END IF;

  BEGIN
    PERFORM public.enqueue_notification_delivery(
      assigned_ticket_id,
      'assigned',
      'role-aware-reporter@example.com',
      now(),
      'email',
      NULL,
      'reporter',
      format('ticket:%s:assigned', assigned_ticket_id)
    );

    RAISE EXCEPTION 'An unsupported event and recipient role must fail closed.';
  EXCEPTION WHEN raise_exception THEN
    IF SQLERRM NOT LIKE 'Unsupported notification event and recipient role:%' THEN
      RAISE;
    END IF;
  END;
END
$role_aware_ticket_notifications_smoke$;

ROLLBACK;
