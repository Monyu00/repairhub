CREATE OR REPLACE FUNCTION public.enqueue_notification_delivery(
  p_ticket_id UUID,
  p_event_type TEXT,
  p_recipient_email TEXT,
  p_event_at TIMESTAMPTZ DEFAULT NULL,
  p_channel TEXT DEFAULT 'email',
  p_target_fingerprint TEXT DEFAULT NULL,
  p_recipient_role TEXT DEFAULT 'reporter',
  p_preference_item TEXT DEFAULT NULL
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  delivery_id UUID;
  delivery_status TEXT;
  preference_item TEXT;
  recipient TEXT;
  recipient_role TEXT;
  stable_event_key TEXT;
  target_fingerprint TEXT;
BEGIN
  recipient_role := lower(btrim(coalesce(p_recipient_role, 'reporter')));
  IF NOT (
    (p_event_type = 'new_ticket'::TEXT AND recipient_role IN ('technician'::TEXT, 'admin'::TEXT))
    OR (p_event_type = 'report_submitted'::TEXT AND recipient_role = 'reporter'::TEXT)
    OR (p_event_type = 'assigned'::TEXT AND recipient_role = 'technician'::TEXT)
    OR (
      p_event_type IN ('pending'::TEXT, 'in_progress'::TEXT, 'completed'::TEXT, 'closed'::TEXT, 'cancelled'::TEXT)
      AND recipient_role IN ('reporter'::TEXT, 'technician'::TEXT, 'admin'::TEXT)
    )
    OR (
      p_event_type IN ('ticket_overdue'::TEXT, 'ticket_sla_extended'::TEXT)
      AND recipient_role = 'admin'::TEXT
    )
  ) THEN
    RAISE EXCEPTION 'Unsupported notification event and recipient role: % / %', p_event_type, recipient_role;
  END IF;

  IF p_channel = 'email' THEN
    IF p_event_type NOT IN (
      'new_ticket', 'report_submitted', 'assigned', 'pending',
      'in_progress', 'completed', 'closed', 'cancelled',
      'ticket_overdue', 'ticket_sla_extended'
    ) THEN
      RAISE EXCEPTION 'Unsupported notification event type: %', p_event_type;
    END IF;

    recipient := lower(btrim(coalesce(p_recipient_email, '')));
    IF recipient = '' THEN
      RETURN;
    END IF;

    preference_item := COALESCE(
      NULLIF(btrim(coalesce(p_preference_item, '')), ''),
      CASE recipient_role
        WHEN 'technician'::TEXT THEN
          CASE p_event_type
            WHEN 'new_ticket'::TEXT THEN 'subscribed_new_ticket'
            ELSE 'assigned_ticket_status'
          END
        WHEN 'admin'::TEXT THEN
          CASE p_event_type
            WHEN 'ticket_overdue'::TEXT THEN 'overdue'
            WHEN 'ticket_sla_extended'::TEXT THEN 'sla_extended'
            ELSE 'all_ticket_status'
          END
        ELSE 'own_ticket_status'
      END
    );

    IF NOT public.notification_preference_enabled(recipient, recipient_role, preference_item, 'email') THEN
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
    recipient_role,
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
    recipient_role,
    'pending',
    COALESCE(p_event_at, pg_catalog.now())
  )
  ON CONFLICT DO NOTHING
  RETURNING id INTO delivery_id;

  IF delivery_id IS NULL THEN
    SELECT notification.id, notification.status
    INTO delivery_id, delivery_status
    FROM public.notification_log AS notification
    WHERE notification.event_key = stable_event_key
      AND notification.recipient_role = recipient_role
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

REVOKE EXECUTE ON FUNCTION public.enqueue_notification_delivery(UUID, TEXT, TEXT, TIMESTAMPTZ, TEXT, TEXT, TEXT, TEXT)
  FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.enqueue_notification_delivery(UUID, TEXT, TEXT, TIMESTAMPTZ, TEXT, TEXT, TEXT, TEXT)
  FROM anon, authenticated;
