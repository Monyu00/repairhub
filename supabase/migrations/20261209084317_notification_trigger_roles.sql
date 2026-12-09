CREATE OR REPLACE FUNCTION public.enqueue_ticket_ready_notification()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  actor_id UUID;
  eligible_recipient RECORD;
  submission_recipient RECORD;
  target_fingerprints TEXT[] := ARRAY[]::TEXT[];
BEGIN
  IF OLD.notification_ready_at IS NOT NULL OR NEW.notification_ready_at IS NULL THEN
    RETURN NEW;
  END IF;

  actor_id := auth.uid();

  BEGIN
    FOR eligible_recipient IN
      SELECT *
      FROM public.resolve_ticket_new_ticket_eligibility(NEW.id, actor_id)
    LOOP
      IF eligible_recipient.eligible_for_in_app THEN
        BEGIN
          INSERT INTO public.notifications (
            recipient_id,
            ticket_id,
            event_type
          )
          VALUES (
            eligible_recipient.account_id,
            NEW.id,
            'new_ticket'
          )
          ON CONFLICT (recipient_id, ticket_id, event_type)
            WHERE event_type = 'new_ticket'
          DO NOTHING;
        EXCEPTION WHEN others THEN
          RAISE WARNING 'In-app notification could not be written for ticket %: %', NEW.id, SQLERRM;
        END;
      END IF;

      IF eligible_recipient.eligible_for_email THEN
        BEGIN
          PERFORM public.enqueue_notification_delivery(
            NEW.id,
            'new_ticket',
            eligible_recipient.account_email,
            NULL,
            'email',
            NULL,
            eligible_recipient.user_role::TEXT
          );
        EXCEPTION WHEN others THEN
          RAISE WARNING 'Email notification could not be queued for ticket %: %', NEW.id, SQLERRM;
        END;
      END IF;

      IF eligible_recipient.eligible_for_social
        AND NOT (eligible_recipient.target_fingerprint = ANY (target_fingerprints)) THEN
        BEGIN
          target_fingerprints := target_fingerprints || eligible_recipient.target_fingerprint;

          PERFORM public.enqueue_notification_delivery(
            NEW.id,
            'new_ticket',
            NULL,
            NULL,
            'social',
            eligible_recipient.target_fingerprint,
            eligible_recipient.user_role::TEXT
          );
        EXCEPTION WHEN others THEN
          RAISE WARNING 'Social notification could not be queued for ticket %: %', NEW.id, SQLERRM;
        END;
      END IF;
    END LOOP;
  EXCEPTION WHEN others THEN
    RAISE WARNING 'New-ticket eligibility could not be resolved for ticket %: %', NEW.id, SQLERRM;
  END;

  BEGIN
    FOR submission_recipient IN
      SELECT *
      FROM public.resolve_ticket_submission_confirmation_eligibility(
        NEW.reporter_email
      )
    LOOP
      IF submission_recipient.eligible_for_email THEN
        BEGIN
          PERFORM public.enqueue_notification_delivery(
            NEW.id,
            'report_submitted',
            submission_recipient.recipient_email,
            NULL,
            'email',
            NULL,
            'reporter'
          );
        EXCEPTION WHEN others THEN
          RAISE WARNING 'Submission confirmation could not be queued for ticket %: %', NEW.id, SQLERRM;
        END;
      END IF;

      IF submission_recipient.eligible_for_social THEN
        BEGIN
          PERFORM public.enqueue_notification_delivery(
            NEW.id,
            'report_submitted',
            NULL,
            NULL,
            'social',
            submission_recipient.target_fingerprint,
            'reporter'
          );
        EXCEPTION WHEN others THEN
          RAISE WARNING 'Social submission confirmation could not be queued for ticket %: %', NEW.id, SQLERRM;
        END;
      END IF;
    END LOOP;
  EXCEPTION WHEN others THEN
    RAISE WARNING 'Submission confirmation eligibility could not be resolved for ticket %: %', NEW.id, SQLERRM;
  END;

  RETURN NEW;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.enqueue_ticket_ready_notification() FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.enqueue_ticket_ready_notification() FROM anon, authenticated;

CREATE OR REPLACE FUNCTION public.enqueue_admin_ticket_notification(
  p_ticket_id UUID,
  p_event_type TEXT,
  p_event_at TIMESTAMPTZ
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  recipient RECORD;
  stable_event_key TEXT;
  target_fingerprints TEXT[] := ARRAY[]::TEXT[];
BEGIN
  IF p_event_type NOT IN ('ticket_overdue'::TEXT, 'ticket_sla_extended'::TEXT) THEN
    RAISE EXCEPTION 'Unsupported admin ticket notification event type: %', p_event_type;
  END IF;

  IF p_event_at IS NULL THEN
    RAISE EXCEPTION 'Event timestamp is required for admin ticket notification event type: %', p_event_type;
  END IF;

  stable_event_key := format(
    'ticket:%s:%s:%s',
    p_ticket_id,
    p_event_type,
    extract(epoch FROM p_event_at)::text
  );

  BEGIN
    FOR recipient IN
      SELECT *
      FROM public.resolve_ticket_status_eligibility(p_ticket_id, p_event_type)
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
            p_ticket_id,
            p_event_type,
            stable_event_key
          )
          ON CONFLICT (recipient_id, event_key) WHERE event_key IS NOT NULL DO NOTHING;
        END IF;

        IF recipient.eligible_for_email THEN
          PERFORM public.enqueue_notification_delivery(
            p_ticket_id,
            p_event_type,
            recipient.recipient_email,
            p_event_at,
            'email',
            NULL,
            'admin',
            CASE p_event_type
              WHEN 'ticket_overdue'::TEXT THEN 'overdue'
              ELSE 'sla_extended'
            END
          );
        END IF;

        IF recipient.eligible_for_social
          AND recipient.target_fingerprint IS NOT NULL
          AND NOT (recipient.target_fingerprint = ANY (target_fingerprints)) THEN
          target_fingerprints := target_fingerprints || recipient.target_fingerprint;

          PERFORM public.enqueue_notification_delivery(
            p_ticket_id,
            p_event_type,
            NULL,
            p_event_at,
            'social',
            recipient.target_fingerprint,
            'admin'
          );
        END IF;
      EXCEPTION WHEN others THEN
        RAISE WARNING 'Admin ticket notification could not be queued for ticket %, recipient %, event %: %',
          p_ticket_id,
          recipient.recipient_id,
          p_event_type,
          SQLERRM;
      END;
    END LOOP;
  EXCEPTION WHEN others THEN
    RAISE WARNING 'Admin ticket notification recipients could not be resolved for ticket %, event %: %',
      p_ticket_id,
      p_event_type,
      SQLERRM;
  END;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.enqueue_admin_ticket_notification(UUID, TEXT, TIMESTAMPTZ) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.enqueue_admin_ticket_notification(UUID, TEXT, TIMESTAMPTZ)
  FROM anon, authenticated;
GRANT EXECUTE ON FUNCTION public.enqueue_admin_ticket_notification(UUID, TEXT, TIMESTAMPTZ) TO service_role;
