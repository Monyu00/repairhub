BEGIN;

DO $role_channel_notification_preferences_smoke$
DECLARE
  building_id UUID := gen_random_uuid();
  category_id UUID := gen_random_uuid();
  space_id UUID := gen_random_uuid();
  ticket_id UUID := gen_random_uuid();
  admin_id UUID := gen_random_uuid();
  technician_id UUID := gen_random_uuid();
  eligible RECORD;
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

  IF public.notification_preference_enabled(
    'role-channel-admin@example.com', 'admin', 'all_ticket_status', 'discord'
  ) THEN
    RAISE EXCEPTION 'An explicit false Admin Discord preference must be disabled.';
  END IF;

  IF public.notification_preference_enabled(
    'role-channel-admin@example.com', 'admin', 'overdue', 'email'
  ) THEN
    RAISE EXCEPTION 'A missing nested item must fall back to the legacy ticket_status key.';
  END IF;

  IF public.notification_preference_enabled(
    'role-channel-admin@example.com', 'admin', 'all_ticket_status', 'in_app'
  ) THEN
    RAISE EXCEPTION 'The Admin all-status item must be false when either legacy key is false.';
  END IF;

  IF public.notification_preference_enabled(
    'role-channel-technician@example.com', 'technician', 'assigned_ticket_status', 'email'
  ) THEN
    RAISE EXCEPTION 'An explicit false Technician Email preference must be disabled.';
  END IF;

  IF NOT public.notification_preference_enabled(
    'role-channel-technician@example.com', 'technician', 'subscribed_new_ticket', 'email'
  ) THEN
    RAISE EXCEPTION 'A missing Technician new-ticket item must fall back to the legacy new_ticket key.';
  END IF;

  IF public.resolve_social_notification_target('shared-target-fingerprint', 'assigned') IS NULL THEN
    RAISE EXCEPTION 'A shared Discord target must resolve when any bound Account enables the item.';
  END IF;

  FOR eligible IN
    SELECT *
    FROM public.resolve_ticket_status_eligibility(ticket_id, 'completed')
    WHERE recipient_id IN (admin_id, technician_id)
  LOOP
    IF eligible.recipient_kind = 'reporter'::TEXT AND NOT eligible.eligible_for_in_app THEN
      RAISE EXCEPTION 'The Reporter own-status in-app preference must remain enabled.';
    END IF;

    IF eligible.recipient_kind = 'technician'::TEXT AND eligible.eligible_for_email THEN
      RAISE EXCEPTION 'The Technician assigned-status Email preference must be disabled.';
    END IF;

    IF eligible.recipient_kind = 'admin'::TEXT AND eligible.eligible_for_social THEN
      RAISE EXCEPTION 'The Admin all-status Discord preference must be disabled.';
    END IF;
  END LOOP;
END
$role_channel_notification_preferences_smoke$;

ROLLBACK;
