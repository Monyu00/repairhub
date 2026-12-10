DROP FUNCTION IF EXISTS public.resolve_ticket_new_ticket_eligibility(UUID, UUID);
DROP FUNCTION IF EXISTS public.resolve_ticket_status_eligibility(UUID);
DROP FUNCTION IF EXISTS public.resolve_ticket_status_eligibility(UUID, TEXT);
DROP FUNCTION IF EXISTS public.resolve_ticket_submission_confirmation_eligibility(TEXT);
DROP FUNCTION IF EXISTS public.enqueue_admin_ticket_notification(UUID, TEXT, TIMESTAMPTZ);

REVOKE EXECUTE ON FUNCTION public.notification_preference_enabled(TEXT, TEXT, TEXT, TEXT)
  FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.notification_preference_enabled(TEXT, TEXT, TEXT, TEXT)
  FROM anon, authenticated, service_role;
