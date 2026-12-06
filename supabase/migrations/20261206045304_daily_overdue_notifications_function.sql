CREATE OR REPLACE FUNCTION public.notify_overdue_tickets()
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  eligible RECORD;
  boundary TIMESTAMPTZ;
  overdue_days INTEGER;
  recipient RECORD;
  stable_event_key TEXT;
  target_fingerprints TEXT[] := ARRAY[]::TEXT[];
BEGIN
  FOR eligible IN
    SELECT
      ticket.id,
      ticket.status,
      overdue_state.status_entered_at,
      overdue_state.sla_extension_deadline
    FROM public.tickets AS ticket
    JOIN public.ticket_overdue_state AS overdue_state ON overdue_state.ticket_id = ticket.id
    WHERE ticket.status IN ('pending'::public.ticket_status, 'in_progress'::public.ticket_status)
  LOOP
    IF eligible.sla_extension_deadline IS NOT NULL THEN
      IF eligible.sla_extension_deadline >= pg_catalog.now() THEN
        CONTINUE;
      END IF;

      boundary := eligible.sla_extension_deadline + interval '1 minute';
    ELSE
      boundary := (
        (eligible.status_entered_at AT TIME ZONE 'Asia/Taipei')::date
        + CASE eligible.status
          WHEN 'pending'::public.ticket_status THEN 4
          WHEN 'in_progress'::public.ticket_status THEN 8
        END
      )::timestamp AT TIME ZONE 'Asia/Taipei';

      IF boundary >= pg_catalog.now() THEN
        CONTINUE;
      END IF;
    END IF;

    stable_event_key := format(
      'ticket:%s:ticket_overdue:%s',
      eligible.id,
      extract(epoch FROM boundary)::text
    );
    overdue_days := 1 + (
      (pg_catalog.now() AT TIME ZONE 'Asia/Taipei')::date
      - (boundary AT TIME ZONE 'Asia/Taipei')::date
    );
    target_fingerprints := ARRAY[]::TEXT[];

    FOR recipient IN
      SELECT *
      FROM public.resolve_ticket_status_eligibility(eligible.id)
      WHERE recipient_kind = 'admin'::TEXT
    LOOP
      BEGIN
        IF recipient.eligible_for_in_app THEN
          INSERT INTO public.notifications (
            recipient_id,
            ticket_id,
            event_type,
            event_key
          )
          VALUES (
            recipient.recipient_id,
            eligible.id,
            'ticket_overdue',
            stable_event_key
          )
          ON CONFLICT (recipient_id, event_key) WHERE event_key IS NOT NULL DO NOTHING;
        END IF;

        IF recipient.eligible_for_email THEN
          PERFORM public.enqueue_notification_delivery(
            eligible.id,
            'ticket_overdue',
            recipient.recipient_email,
            boundary
          );
        END IF;

        IF recipient.eligible_for_social
          AND recipient.target_fingerprint IS NOT NULL
          AND NOT (recipient.target_fingerprint = ANY (target_fingerprints)) THEN
          target_fingerprints := target_fingerprints || recipient.target_fingerprint;

          PERFORM public.enqueue_notification_delivery(
            eligible.id,
            'ticket_overdue',
            NULL,
            boundary,
            'social',
            recipient.target_fingerprint
          );
        END IF;
      EXCEPTION WHEN others THEN
        RAISE WARNING 'Overdue notification could not be queued for ticket %: %', eligible.id, SQLERRM;
      END;
    END LOOP;
  END LOOP;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.notify_overdue_tickets() FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.notify_overdue_tickets() FROM anon, authenticated;
GRANT EXECUTE ON FUNCTION public.notify_overdue_tickets() TO service_role;
