-- Deploy send-ticket-email and send-ticket-social with ticket_overdue before this migration.
ALTER TABLE public.notification_log
  ADD COLUMN IF NOT EXISTS event_at TIMESTAMPTZ;

UPDATE public.notification_log
SET event_at = created_at
WHERE event_at IS NULL;

ALTER TABLE public.notification_log
  ALTER COLUMN event_at SET NOT NULL;

ALTER TABLE public.notifications
  ADD COLUMN IF NOT EXISTS event_key TEXT;

ALTER TABLE public.notifications
  DROP CONSTRAINT IF EXISTS notifications_event_type_check;

ALTER TABLE public.notifications
  ADD CONSTRAINT notifications_event_type_check
  CHECK (
    event_type IN (
      'new_ticket',
      'assigned',
      'pending',
      'in_progress',
      'completed',
      'closed',
      'cancelled',
      'ticket_overdue'
    )
  );

CREATE UNIQUE INDEX IF NOT EXISTS notifications_recipient_event_key_unique
  ON public.notifications (recipient_id, event_key)
  WHERE event_key IS NOT NULL;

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
      'in_progress', 'completed', 'closed', 'cancelled', 'ticket_overdue'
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
    status,
    event_at
  )
  VALUES (
    p_ticket_id,
    p_event_type,
    stable_event_key,
    CASE WHEN p_channel = 'email' THEN recipient END,
    p_channel,
    target_fingerprint,
    'pending',
    p_event_at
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

CREATE OR REPLACE FUNCTION public.invoke_notification_delivery(p_delivery_id UUID)
RETURNS BIGINT
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  delivery_record RECORD;
  project_url TEXT;
  edge_function_secret TEXT;
  request_id BIGINT;
BEGIN
  SELECT
    id,
    ticket_id,
    event_type,
    channel,
    status,
    attempt_count,
    next_attempt_at,
    updated_at,
    event_at
  INTO delivery_record
  FROM public.notification_log
  WHERE id = p_delivery_id;

  IF NOT FOUND OR delivery_record.attempt_count >= 5 OR NOT (
    delivery_record.status = 'pending'
    OR (
      delivery_record.status = 'failed'
      AND delivery_record.next_attempt_at <= pg_catalog.now()
    )
    OR (
      delivery_record.status = 'sending'
      AND delivery_record.updated_at < pg_catalog.now() - interval '5 minutes'
    )
  ) THEN
    RETURN NULL;
  END IF;

  SELECT decrypted_secret
  INTO project_url
  FROM vault.decrypted_secrets
  WHERE name = 'repairhub_project_url'
  LIMIT 1;

  SELECT decrypted_secret
  INTO edge_function_secret
  FROM vault.decrypted_secrets
  WHERE name = 'repairhub_edge_function_secret'
  LIMIT 1;

  IF project_url IS NULL OR btrim(project_url) = '' OR edge_function_secret IS NULL OR btrim(edge_function_secret) = '' THEN
    RAISE WARNING 'Notification delivery % was queued but Vault secrets are not configured.', p_delivery_id;
    RETURN NULL;
  END IF;

  SELECT net.http_post(
    url := rtrim(project_url, '/') || CASE delivery_record.channel
      WHEN 'social' THEN '/functions/v1/send-ticket-social'
      ELSE '/functions/v1/send-ticket-email'
    END,
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'x-repairhub-service-secret', edge_function_secret
    ),
    body := jsonb_build_object(
      'delivery_id', delivery_record.id,
      'ticket_id', delivery_record.ticket_id,
      'event_type', delivery_record.event_type,
      'event_at', delivery_record.event_at
    ),
    timeout_milliseconds := 30000
  )
  INTO request_id;

  RETURN request_id;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.invoke_notification_delivery(UUID) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.invoke_notification_delivery(UUID) FROM anon, authenticated;

CREATE OR REPLACE FUNCTION public.claim_notification_delivery(p_delivery_id UUID)
RETURNS TABLE (
  id UUID,
  ticket_id UUID,
  event_type TEXT,
  event_key TEXT,
  recipient_email TEXT,
  status TEXT,
  attempt_count INTEGER,
  event_at TIMESTAMPTZ
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  RETURN QUERY
  UPDATE public.notification_log AS notification
  SET
    status = 'sending',
    attempt_count = notification.attempt_count + 1,
    next_attempt_at = NULL,
    last_error = NULL
  WHERE notification.id = (
    SELECT candidate.id
    FROM public.notification_log AS candidate
    WHERE candidate.id = p_delivery_id
      AND candidate.attempt_count < 5
      AND (
        candidate.status = 'pending'
        OR (
          candidate.status = 'failed'
          AND candidate.next_attempt_at <= pg_catalog.now()
        )
        OR (
          candidate.status = 'sending'
          AND candidate.updated_at < pg_catalog.now() - interval '5 minutes'
        )
      )
    ORDER BY candidate.id
    LIMIT 1
    FOR UPDATE SKIP LOCKED
  )
  RETURNING
    notification.id,
    notification.ticket_id,
    notification.event_type,
    notification.event_key,
    notification.recipient_email,
    notification.status,
    notification.attempt_count,
    notification.event_at;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.claim_notification_delivery(UUID) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.claim_notification_delivery(UUID) FROM anon, authenticated;
GRANT EXECUTE ON FUNCTION public.claim_notification_delivery(UUID) TO service_role;

CREATE OR REPLACE FUNCTION public.claim_social_notification_delivery(p_delivery_id UUID)
RETURNS TABLE (
  id UUID,
  ticket_id UUID,
  event_type TEXT,
  event_key TEXT,
  target_fingerprint TEXT,
  status TEXT,
  attempt_count INTEGER,
  event_at TIMESTAMPTZ
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  RETURN QUERY
  UPDATE public.notification_log AS notification
  SET
    status = 'sending',
    attempt_count = notification.attempt_count + 1,
    next_attempt_at = NULL,
    last_error = NULL
  WHERE notification.id = (
    SELECT candidate.id
    FROM public.notification_log AS candidate
    WHERE candidate.id = p_delivery_id
      AND candidate.channel = 'social'
      AND candidate.attempt_count < 5
      AND (
        candidate.status = 'pending'
        OR (
          candidate.status = 'failed'
          AND candidate.next_attempt_at <= pg_catalog.now()
        )
        OR (
          candidate.status = 'sending'
          AND candidate.updated_at < pg_catalog.now() - interval '5 minutes'
        )
      )
    ORDER BY candidate.id
    LIMIT 1
    FOR UPDATE SKIP LOCKED
  )
  RETURNING
    notification.id,
    notification.ticket_id,
    notification.event_type,
    notification.event_key,
    notification.target_fingerprint,
    notification.status,
    notification.attempt_count,
    notification.event_at;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.claim_social_notification_delivery(UUID) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.claim_social_notification_delivery(UUID) FROM anon, authenticated;
GRANT EXECUTE ON FUNCTION public.claim_social_notification_delivery(UUID) TO service_role;

SELECT cron.unschedule('repairhub-overdue-ticket-notifications');
SELECT cron.schedule(
  'repairhub-overdue-ticket-notifications',
  '0 1 * * *',
  $$SELECT public.notify_overdue_tickets()$$
);
