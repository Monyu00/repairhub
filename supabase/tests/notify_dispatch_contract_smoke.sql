BEGIN;

DO $notify_dispatch_contract_smoke$
BEGIN
  IF to_regprocedure('public.resolve_ticket_new_ticket_eligibility(uuid, uuid)') IS NOT NULL THEN
    RAISE EXCEPTION 'The new-ticket eligibility resolver must be deleted.';
  END IF;

  IF to_regprocedure('public.resolve_ticket_status_eligibility(uuid)') IS NOT NULL
    OR to_regprocedure('public.resolve_ticket_status_eligibility(uuid, text)') IS NOT NULL THEN
    RAISE EXCEPTION 'Ticket status eligibility resolvers must be deleted.';
  END IF;

  IF to_regprocedure('public.resolve_ticket_submission_confirmation_eligibility(text)') IS NOT NULL THEN
    RAISE EXCEPTION 'The submission confirmation resolver must be deleted.';
  END IF;

  IF to_regprocedure('public.enqueue_admin_ticket_notification(uuid, text, timestamptz)') IS NOT NULL THEN
    RAISE EXCEPTION 'The admin ticket notification helper must be deleted.';
  END IF;

  IF to_regprocedure('public.notify_ticket_event(uuid, text, timestamptz)') IS NULL
    OR to_regprocedure('public.notify_ticket_event(uuid, text, timestamptz, uuid, boolean)') IS NOT NULL THEN
    RAISE EXCEPTION 'Ticket event dispatch must accept ticket ID, event type, and timestamp only.';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM (VALUES ('anon'), ('authenticated'), ('service_role')) AS role_name(role_name)
    WHERE has_function_privilege(
      role_name.role_name,
      'public.notify_ticket_event(UUID, TEXT, TIMESTAMPTZ)',
      'EXECUTE'
    )
  ) THEN
    RAISE EXCEPTION 'Ticket event dispatch must be SQL-internal.';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM (VALUES ('anon'), ('authenticated'), ('service_role')) AS role_name(role_name)
    WHERE has_function_privilege(
      role_name.role_name,
      'public.notification_preference_enabled(TEXT, TEXT, TEXT, TEXT)',
      'EXECUTE'
    )
  ) THEN
    RAISE EXCEPTION 'Notification preference gating must remain module-internal.';
  END IF;
END
$notify_dispatch_contract_smoke$;

ROLLBACK;
