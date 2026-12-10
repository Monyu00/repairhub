CREATE OR REPLACE FUNCTION public.enqueue_ticket_status_notification()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  event_type TEXT;
  assignment_changed BOOLEAN;
BEGIN
  assignment_changed := OLD.assigned_to IS DISTINCT FROM NEW.assigned_to;

  IF OLD.status = 'pending'::public.ticket_status AND NEW.status = 'in_progress'::public.ticket_status THEN
    event_type := 'in_progress';
  ELSIF OLD.status = 'in_progress'::public.ticket_status AND NEW.status = 'completed'::public.ticket_status THEN
    event_type := 'completed';
  ELSIF OLD.status = 'completed'::public.ticket_status AND NEW.status = 'closed'::public.ticket_status THEN
    event_type := 'closed';
  ELSIF OLD.status = 'in_progress'::public.ticket_status AND NEW.status = 'pending'::public.ticket_status THEN
    event_type := 'pending';
  ELSIF OLD.status = 'completed'::public.ticket_status AND NEW.status = 'in_progress'::public.ticket_status THEN
    event_type := 'in_progress';
  ELSIF OLD.status IN ('pending'::public.ticket_status, 'in_progress'::public.ticket_status)
    AND NEW.status = 'cancelled'::public.ticket_status THEN
    event_type := 'cancelled';
  END IF;

  IF event_type IS NOT NULL THEN
    BEGIN
      PERFORM public.notify_ticket_event_internal(
        NEW.id,
        event_type,
        NEW.updated_at,
        auth.uid(),
        assignment_changed
      );
    EXCEPTION WHEN others THEN
      RAISE WARNING 'Ticket status notification could not be dispatched for ticket %: %', NEW.id, SQLERRM;
    END;
  END IF;

  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.enqueue_in_app_ticket_event_notification()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF OLD.assigned_to IS DISTINCT FROM NEW.assigned_to
    AND NEW.assigned_to IS NOT NULL
    AND auth.uid() <> NEW.assigned_to THEN
    BEGIN
      PERFORM public.notify_ticket_event_internal(
        NEW.id,
        'assigned',
        NEW.updated_at,
        auth.uid(),
        TRUE
      );
    EXCEPTION WHEN others THEN
      RAISE WARNING 'Admin assignment could not be notified for ticket %: %', NEW.id, SQLERRM;
    END;
  END IF;

  RETURN NEW;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.enqueue_ticket_status_notification() FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.enqueue_ticket_status_notification() FROM anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.enqueue_in_app_ticket_event_notification() FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.enqueue_in_app_ticket_event_notification() FROM anon, authenticated;
