CREATE OR REPLACE FUNCTION public.resolve_ticket_status_eligibility(
  p_ticket_id UUID,
  p_actor_id UUID
)
RETURNS TABLE (
  recipient_id UUID,
  recipient_kind TEXT,
  account_email TEXT,
  recipient_email TEXT,
  eligible_for_in_app BOOLEAN,
  eligible_for_email BOOLEAN,
  eligible_for_social BOOLEAN,
  target_fingerprint TEXT
)
LANGUAGE SQL
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT
    reporter.account_id,
    'reporter'::TEXT,
    reporter.account_email,
    btrim(ticket.reporter_email),
    reporter.account_id IS NOT NULL
      AND btrim(reporter.account_email) <> ''
      AND reporter.account_id IS DISTINCT FROM p_actor_id
      AND public.notification_preference_enabled(ticket.reporter_email, 'ticket_status'),
    btrim(ticket.reporter_email) <> ''
      AND public.notification_preference_enabled(ticket.reporter_email, 'ticket_status'),
    reporter.target_fingerprint IS NOT NULL
      AND btrim(ticket.reporter_email) <> ''
      AND reporter.account_id IS DISTINCT FROM p_actor_id
      AND public.notification_preference_enabled(ticket.reporter_email, 'ticket_status'),
    reporter.target_fingerprint
  FROM public.tickets AS ticket
  LEFT JOIN LATERAL (
    SELECT
      profile.id AS account_id,
      auth_user.email AS account_email,
      CASE
        WHEN profile.is_active IS TRUE
          AND lower(btrim(auth_user.email)) = lower(btrim(ticket.reporter_email))
          AND webhook.enabled IS TRUE
          AND public.notification_preference_enabled(ticket.reporter_email, 'ticket_status')
        THEN webhook.target_fingerprint
      END AS target_fingerprint
    FROM public.profiles AS profile
    JOIN auth.users AS auth_user ON auth_user.id = profile.id
    LEFT JOIN public.social_webhooks AS webhook ON webhook.account_id = profile.id
    WHERE lower(btrim(auth_user.email)) = lower(btrim(ticket.reporter_email))
    LIMIT 1
  ) AS reporter
  ON TRUE
  WHERE ticket.id = p_ticket_id

  UNION ALL

  SELECT
    technician.account_id,
    'technician'::TEXT,
    technician.account_email,
    technician.account_email,
    btrim(technician.account_email) <> ''
      AND public.notification_preference_enabled(technician.account_email, 'ticket_status'),
    btrim(technician.account_email) <> ''
      AND public.notification_preference_enabled(technician.account_email, 'ticket_status'),
    technician.target_fingerprint IS NOT NULL
      AND technician.account_id IS DISTINCT FROM p_actor_id,
    technician.target_fingerprint
  FROM public.tickets AS ticket
  CROSS JOIN LATERAL (
    SELECT
      profile.id AS account_id,
      auth_user.email AS account_email,
      CASE
        WHEN profile.is_active IS TRUE
          AND webhook.enabled IS TRUE
          AND public.notification_preference_enabled(auth_user.email, 'ticket_status')
        THEN webhook.target_fingerprint
      END AS target_fingerprint
    FROM public.profiles AS profile
    JOIN auth.users AS auth_user ON auth_user.id = profile.id
    LEFT JOIN public.social_webhooks AS webhook ON webhook.account_id = profile.id
    WHERE profile.id = ticket.assigned_to
      AND profile.user_role = 'technician'::public.user_role
      AND profile.is_active IS TRUE
    LIMIT 1
  ) AS technician
  WHERE ticket.id = p_ticket_id
    AND technician.account_id IS NOT NULL

  UNION ALL

  SELECT
    admin.account_id,
    'admin'::TEXT,
    admin.account_email,
    admin.account_email,
    btrim(admin.account_email) <> ''
      AND public.notification_preference_enabled(admin.account_email, 'ticket_status'),
    btrim(admin.account_email) <> ''
      AND public.notification_preference_enabled(admin.account_email, 'ticket_status'),
    admin.target_fingerprint IS NOT NULL
      AND admin.account_id IS DISTINCT FROM p_actor_id,
    admin.target_fingerprint
  FROM public.tickets AS ticket
  JOIN LATERAL (
    SELECT
      profile.id AS account_id,
      auth_user.email AS account_email,
      MAX(
        CASE
          WHEN profile.is_active IS TRUE
            AND webhook.enabled IS TRUE
            AND public.notification_preference_enabled(auth_user.email, 'ticket_status')
          THEN webhook.target_fingerprint
        END
      ) AS target_fingerprint
    FROM public.profiles AS profile
    JOIN auth.users AS auth_user ON auth_user.id = profile.id
    LEFT JOIN public.social_webhooks AS webhook ON webhook.account_id = profile.id
    WHERE profile.user_role = 'admin'::public.user_role
      AND profile.is_active IS TRUE
    GROUP BY profile.id, auth_user.email
  ) AS admin
  ON TRUE
  WHERE ticket.id = p_ticket_id;
$$;

REVOKE EXECUTE ON FUNCTION public.resolve_ticket_status_eligibility(UUID, UUID) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.resolve_ticket_status_eligibility(UUID, UUID) FROM anon, authenticated;
GRANT EXECUTE ON FUNCTION public.resolve_ticket_status_eligibility(UUID, UUID) TO service_role;

-- Email and Social now match the role requirements; actor exclusion remains an
-- In-app/Social rule and Email intentionally notifies even the action actor.
CREATE OR REPLACE FUNCTION public.enqueue_notification_delivery(
  p_ticket_id UUID,
  p_event_type TEXT,
  p_recipient_email TEXT,
  p_event_at TIMESTAMPTZ DEFAULT NULL,
  p_channel TEXT DEFAULT 'email',
  p_target_fingerprint TEXT DEFAULT NULL
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  delivery_id UUID;
  delivery_status TEXT;
  preference_key TEXT;
  recipient TEXT;
  stable_event_key TEXT;
  target_fingerprint TEXT;
BEGIN
  IF p_channel = 'email' THEN
    IF p_event_type NOT IN (
      'new_ticket', 'report_submitted', 'assigned', 'pending',
      'in_progress', 'completed', 'closed', 'cancelled'
    ) THEN
      RAISE EXCEPTION 'Unsupported notification event type: %', p_event_type;
    END IF;

    recipient := lower(btrim(coalesce(p_recipient_email, '')));
    IF recipient = '' THEN
      RETURN;
    END IF;

    preference_key := CASE p_event_type
      WHEN 'new_ticket' THEN 'new_ticket'
      ELSE 'ticket_status'
    END;

    IF NOT public.notification_preference_enabled(recipient, preference_key) THEN
      RETURN;
    END IF;
  ELSIF p_channel = 'social' THEN
    target_fingerprint := lower(btrim(coalesce(p_target_fingerprint, '')));
    IF target_fingerprint = '' THEN
      RETURN;
    END IF;

    IF public.resolve_social_notification_target(target_fingerprint, p_event_type) IS NULL THEN
      RETURN;
    END IF;
  ELSE
    RAISE EXCEPTION 'Unsupported notification channel: %', p_channel;
  END IF;

  IF p_event_type IN ('new_ticket', 'report_submitted') THEN
    stable_event_key := format('ticket:%s:%s', p_ticket_id, p_event_type);
  ELSIF p_event_at IS NULL THEN
    RAISE EXCEPTION 'Event timestamp is required for notification event type: %', p_event_type;
  ELSE
    stable_event_key := format(
      'ticket:%s:%s:%s',
      p_ticket_id,
      p_event_type,
      extract(epoch FROM p_event_at)::text
    );
  END IF;

  INSERT INTO public.notification_log (
    ticket_id,
    event_type,
    event_key,
    recipient_email,
    channel,
    target_fingerprint,
    status
  )
  VALUES (
    p_ticket_id,
    p_event_type,
    stable_event_key,
    CASE WHEN p_channel = 'email' THEN recipient END,
    p_channel,
    target_fingerprint,
    'pending'
  )
  ON CONFLICT DO NOTHING
  RETURNING id INTO delivery_id;

  IF delivery_id IS NULL THEN
    SELECT notification.id, notification.status
    INTO delivery_id, delivery_status
    FROM public.notification_log AS notification
    WHERE notification.event_key = stable_event_key
      AND (
        (p_channel = 'email' AND notification.recipient_email = recipient)
        OR (p_channel = 'social' AND notification.target_fingerprint = target_fingerprint)
      );
  ELSE
    delivery_status := 'pending';
  END IF;

  IF delivery_id IS NOT NULL AND delivery_status = 'pending' THEN
    BEGIN
      PERFORM public.invoke_notification_delivery(delivery_id);
    EXCEPTION WHEN others THEN
      UPDATE public.notification_log
      SET
        last_error = SQLERRM,
        next_attempt_at = pg_catalog.now() + interval '5 minutes'
      WHERE id = delivery_id;

      RAISE WARNING 'Notification delivery % could not be invoked: %', delivery_id, SQLERRM;
    END;
  END IF;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.enqueue_notification_delivery(UUID, TEXT, TEXT, TIMESTAMPTZ, TEXT, TEXT)
  FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.enqueue_notification_delivery(UUID, TEXT, TEXT, TIMESTAMPTZ, TEXT, TEXT)
  FROM anon, authenticated;

CREATE OR REPLACE FUNCTION public.enqueue_ticket_status_notification()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  actor_id UUID;
  event_type TEXT;
  reporter_notified BOOLEAN;
  technician_notified BOOLEAN;
  admin_notified BOOLEAN;
  assignment_changed BOOLEAN;
  eligible_recipient RECORD;
  kind_notified BOOLEAN;
  target_fingerprints TEXT[] := ARRAY[]::TEXT[];
BEGIN
  actor_id := auth.uid();
  assignment_changed := OLD.assigned_to IS DISTINCT FROM NEW.assigned_to;

  BEGIN
    IF OLD.status = 'pending'::public.ticket_status AND NEW.status = 'in_progress'::public.ticket_status THEN
      event_type := 'in_progress';
      reporter_notified := TRUE;
      technician_notified := FALSE;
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
      FROM public.resolve_ticket_status_eligibility(NEW.id, actor_id)
    LOOP
      kind_notified := (
        (eligible_recipient.recipient_kind = 'reporter'::TEXT AND reporter_notified)
        OR (eligible_recipient.recipient_kind = 'technician'::TEXT AND technician_notified
          AND NOT (assignment_changed AND NEW.assigned_to IS NOT NULL))
        OR (eligible_recipient.recipient_kind = 'admin'::TEXT AND admin_notified)
      );

      IF eligible_recipient.eligible_for_in_app
        AND kind_notified THEN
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
          NEW.updated_at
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
          eligible_recipient.target_fingerprint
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
    AND NEW.assigned_to IS NOT NULL THEN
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

      IF recipient_email IS NOT NULL
        AND NEW.assigned_to IS DISTINCT FROM auth.uid() THEN
        IF public.notification_preference_enabled(recipient_email, 'ticket_status') THEN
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

          IF target_fingerprint IS NOT NULL THEN
            PERFORM public.enqueue_notification_delivery(
              NEW.id,
              'assigned',
              NULL,
              NEW.updated_at,
              'social',
              target_fingerprint
            );
          END IF;
        END IF;
      END IF;

      IF recipient_email IS NOT NULL
        AND public.notification_preference_enabled(recipient_email, 'ticket_status') THEN
        PERFORM public.enqueue_notification_delivery(
          NEW.id,
          'assigned',
          recipient_email,
          NEW.updated_at
        );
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
