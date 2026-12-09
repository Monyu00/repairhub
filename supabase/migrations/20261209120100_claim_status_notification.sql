CREATE OR REPLACE FUNCTION public.enqueue_ticket_status_notification()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  event_type TEXT;
  reporter_notified BOOLEAN;
  technician_notified BOOLEAN;
  admin_notified BOOLEAN;
  assignment_changed BOOLEAN;
  self_claimed BOOLEAN;
  eligible_recipient RECORD;
  kind_notified BOOLEAN;
  notified_recipient_ids UUID[] := ARRAY[]::UUID[];
  target_fingerprints TEXT[] := ARRAY[]::TEXT[];
BEGIN
  assignment_changed := OLD.assigned_to IS DISTINCT FROM NEW.assigned_to;
  self_claimed := assignment_changed
    AND NEW.assigned_to IS NOT NULL
    AND auth.uid() = NEW.assigned_to;

  BEGIN
    IF OLD.status = 'pending'::public.ticket_status AND NEW.status = 'in_progress'::public.ticket_status THEN
      event_type := 'in_progress';
      reporter_notified := TRUE;
      technician_notified := self_claimed;
      admin_notified := TRUE;
    ELSIF OLD.status = 'in_progress'::public.ticket_status AND NEW.status = 'completed'::public.ticket_status THEN
      event_type := 'completed';
      reporter_notified := TRUE;
      technician_notified := TRUE;
      admin_notified := TRUE;
    ELSIF OLD.status = 'completed'::public.ticket_status AND NEW.status = 'closed'::public.ticket_status THEN
      event_type := 'closed';
      reporter_notified := TRUE;
      technician_notified := TRUE;
      admin_notified := TRUE;
    ELSIF OLD.status = 'in_progress'::public.ticket_status AND NEW.status = 'pending'::public.ticket_status THEN
      event_type := 'pending';
      reporter_notified := TRUE;
      technician_notified := TRUE;
      admin_notified := TRUE;
    ELSIF OLD.status = 'completed'::public.ticket_status AND NEW.status = 'in_progress'::public.ticket_status THEN
      event_type := 'in_progress';
      reporter_notified := TRUE;
      technician_notified := TRUE;
      admin_notified := TRUE;
    ELSIF OLD.status IN ('pending'::public.ticket_status, 'in_progress'::public.ticket_status)
      AND NEW.status = 'cancelled'::public.ticket_status THEN
      event_type := 'cancelled';
      reporter_notified := TRUE;
      technician_notified := TRUE;
      admin_notified := TRUE;
    ELSE
      RETURN NEW;
    END IF;

    FOR eligible_recipient IN
      SELECT *
      FROM public.resolve_ticket_status_eligibility(NEW.id, event_type)
    LOOP
      kind_notified := (
        (eligible_recipient.recipient_kind = 'reporter'::TEXT AND reporter_notified)
        OR (eligible_recipient.recipient_kind = 'technician'::TEXT AND technician_notified
          AND NOT (assignment_changed AND NOT self_claimed AND NEW.assigned_to IS NOT NULL))
        OR (eligible_recipient.recipient_kind = 'admin'::TEXT AND admin_notified)
      );

      IF eligible_recipient.eligible_for_in_app
        AND kind_notified
        AND NOT (eligible_recipient.recipient_id = ANY (notified_recipient_ids)) THEN
        notified_recipient_ids := notified_recipient_ids || eligible_recipient.recipient_id;

        INSERT INTO public.notifications (
          recipient_id,
          ticket_id,
          event_type
        )
        VALUES (
          eligible_recipient.recipient_id,
          NEW.id,
          event_type
        );
      END IF;

      IF eligible_recipient.eligible_for_email
        AND kind_notified THEN
        PERFORM public.enqueue_notification_delivery(
          NEW.id,
          event_type,
          eligible_recipient.recipient_email,
          NEW.updated_at,
          'email',
          NULL,
          eligible_recipient.recipient_kind
        );
      END IF;

      IF eligible_recipient.eligible_for_social
        AND kind_notified
        AND NOT (eligible_recipient.target_fingerprint = ANY (target_fingerprints)) THEN
        target_fingerprints := target_fingerprints || eligible_recipient.target_fingerprint;

        PERFORM public.enqueue_notification_delivery(
          NEW.id,
          event_type,
          NULL,
          NEW.updated_at,
          'social',
          eligible_recipient.target_fingerprint,
          eligible_recipient.recipient_kind
        );
      END IF;
    END LOOP;
  EXCEPTION WHEN others THEN
    RAISE WARNING 'Ticket status notification could not be queued for ticket %: %', NEW.id, SQLERRM;
  END;

  RETURN NEW;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.enqueue_ticket_status_notification() FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.enqueue_ticket_status_notification() FROM anon, authenticated;

-- An autonomous claim is represented by in_progress; assigned remains an Admin action.
CREATE OR REPLACE FUNCTION public.enqueue_in_app_ticket_event_notification()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  recipient_email TEXT;
  target_fingerprint TEXT;
BEGIN
  IF OLD.assigned_to IS DISTINCT FROM NEW.assigned_to
    AND NEW.assigned_to IS NOT NULL
    AND auth.uid() <> NEW.assigned_to THEN
    BEGIN
      SELECT auth_user.email, webhook.target_fingerprint
      INTO recipient_email, target_fingerprint
      FROM public.profiles AS profile
      JOIN auth.users AS auth_user ON auth_user.id = profile.id
      LEFT JOIN public.social_webhooks AS webhook ON webhook.account_id = profile.id
      WHERE profile.id = NEW.assigned_to
        AND profile.user_role = 'technician'::public.user_role
        AND profile.is_active IS TRUE
        AND btrim(auth_user.email) <> '';

      IF recipient_email IS NOT NULL THEN
        IF public.notification_preference_enabled(
          recipient_email, 'technician', 'assigned_ticket_status', 'in_app'
        ) THEN
          INSERT INTO public.notifications (
            recipient_id,
            ticket_id,
            event_type
          )
          VALUES (
            NEW.assigned_to,
            NEW.id,
            'assigned'
          );
        END IF;

        IF target_fingerprint IS NOT NULL
          AND public.notification_preference_enabled(
            recipient_email, 'technician', 'assigned_ticket_status', 'discord'
          ) THEN
          PERFORM public.enqueue_notification_delivery(
            NEW.id,
            'assigned',
            NULL,
            NEW.updated_at,
            'social',
            target_fingerprint,
            'technician',
            'assigned_ticket_status'
          );
        END IF;

        IF public.notification_preference_enabled(
          recipient_email, 'technician', 'assigned_ticket_status', 'email'
        ) THEN
          PERFORM public.enqueue_notification_delivery(
            NEW.id,
            'assigned',
            recipient_email,
            NEW.updated_at,
            'email',
            NULL,
            'technician',
            'assigned_ticket_status'
          );
        END IF;
      END IF;
    EXCEPTION WHEN others THEN
      RAISE WARNING 'Admin assignment could not be notified for ticket %: %', NEW.id, SQLERRM;
    END;
  END IF;

  RETURN NEW;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.enqueue_in_app_ticket_event_notification() FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.enqueue_in_app_ticket_event_notification() FROM anon, authenticated;
