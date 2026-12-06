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
      'ticket_overdue',
      'ticket_sla_extended'
    )
  );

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
      'in_progress', 'completed', 'closed', 'cancelled', 'ticket_overdue',
      'ticket_sla_extended'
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

CREATE OR REPLACE FUNCTION public.notify_sla_extended(
  p_ticket_id UUID,
  p_event_at TIMESTAMPTZ
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  recipient RECORD;
  target_fingerprints TEXT[] := ARRAY[]::TEXT[];
  stable_event_key TEXT := format(
    'ticket:%s:ticket_sla_extended:%s',
    p_ticket_id,
    extract(epoch FROM p_event_at)::text
  );
BEGIN
  FOR recipient IN
    SELECT *
    FROM public.resolve_ticket_status_eligibility(p_ticket_id)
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
          'ticket_sla_extended',
          stable_event_key
        )
        ON CONFLICT (recipient_id, event_key) WHERE event_key IS NOT NULL DO NOTHING;
      END IF;

      IF recipient.eligible_for_email THEN
        PERFORM public.enqueue_notification_delivery(
          p_ticket_id,
          'ticket_sla_extended',
          recipient.recipient_email,
          p_event_at
        );
      END IF;

      IF recipient.eligible_for_social
        AND recipient.target_fingerprint IS NOT NULL
        AND NOT (recipient.target_fingerprint = ANY (target_fingerprints)) THEN
        target_fingerprints := target_fingerprints || recipient.target_fingerprint;

        PERFORM public.enqueue_notification_delivery(
          p_ticket_id,
          'ticket_sla_extended',
          NULL,
          p_event_at,
          'social',
          recipient.target_fingerprint
        );
      END IF;
    EXCEPTION WHEN others THEN
      RAISE WARNING 'SLA extension notification could not be queued for ticket %: %', p_ticket_id, SQLERRM;
    END;
  END LOOP;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.notify_sla_extended(UUID, TIMESTAMPTZ) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.notify_sla_extended(UUID, TIMESTAMPTZ) FROM anon, authenticated;
GRANT EXECUTE ON FUNCTION public.notify_sla_extended(UUID, TIMESTAMPTZ) TO authenticated;

CREATE OR REPLACE FUNCTION public.set_ticket_sla_extension(
  p_ticket_id UUID,
  p_deadline DATE,
  p_reason TEXT,
  p_clear BOOLEAN
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_actor UUID := auth.uid();
  v_role public.user_role;
  v_handler TEXT;
  v_status public.ticket_status;
  v_assigned_to UUID;
  v_today DATE := (now() AT TIME ZONE 'Asia/Taipei')::date;
  v_reason TEXT;
  v_deadline TIMESTAMPTZ;
  v_deadline_label TEXT;
  v_event_at TIMESTAMPTZ;
BEGIN
  SELECT user_role
  INTO v_role
  FROM public.profiles
  WHERE id = v_actor
    AND is_active IS TRUE;

  IF v_role IS NULL THEN
    RAISE EXCEPTION '僅管理者或負責技師可延長維修期限';
  END IF;

  SELECT status, assigned_to
  INTO v_status, v_assigned_to
  FROM public.tickets
  WHERE id = p_ticket_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION '找不到該報修單據';
  END IF;

  IF p_clear THEN
    IF v_role <> 'admin'::public.user_role THEN
      RAISE EXCEPTION '僅管理者可清除維修期限延長';
    END IF;
  ELSE
    IF v_status NOT IN ('pending'::public.ticket_status, 'in_progress'::public.ticket_status) THEN
      RAISE EXCEPTION '僅待處理或維修中的單據可延長維修期限';
    END IF;

    IF v_role <> 'admin'::public.user_role
      AND (v_role <> 'technician'::public.user_role OR v_assigned_to IS DISTINCT FROM v_actor) THEN
      RAISE EXCEPTION '僅管理者或負責技師可延長維修期限';
    END IF;

    v_reason := btrim(p_reason);
    IF v_reason = '' THEN
      RAISE EXCEPTION '請輸入延長原因';
    END IF;

    IF p_deadline IS NULL OR p_deadline <= v_today THEN
      RAISE EXCEPTION '請選擇未來日期';
    END IF;
  END IF;

  SELECT display_name
  INTO v_handler
  FROM public.profiles
  WHERE id = v_actor;

  UPDATE public.ticket_overdue_state
  SET
    sla_extension_deadline = CASE
      WHEN p_clear THEN NULL
      ELSE (p_deadline::timestamp AT TIME ZONE 'Asia/Taipei') + interval '23 hours 59 minutes'
    END,
    sla_extension_reason = CASE WHEN p_clear THEN NULL ELSE v_reason END,
    sla_extension_handler = CASE WHEN p_clear THEN NULL ELSE COALESCE(v_handler, v_actor::text) END,
    sla_extension_updated_at = now()
  WHERE ticket_id = p_ticket_id
  RETURNING sla_extension_updated_at INTO v_event_at;

  IF NOT FOUND THEN
    RAISE EXCEPTION '找不到該報修單據的狀態時鐘';
  END IF;

  IF NOT p_clear THEN
    v_deadline := (p_deadline::timestamp AT TIME ZONE 'Asia/Taipei') + interval '23 hours 59 minutes';
    v_deadline_label := pg_catalog.to_char(
      v_deadline AT TIME ZONE 'Asia/Taipei',
      'YYYY-MM-DD HH24:MI'
    );
  END IF;

  INSERT INTO public.ticket_notes (ticket_id, author_id, content, type)
  VALUES (
    p_ticket_id,
    v_actor,
    CASE
      WHEN p_clear THEN pg_catalog.format('SLA 延長已清除（處理者：%s）', COALESCE(v_handler, v_actor::text))
      ELSE pg_catalog.format(
        'SLA 延長（處理者：%s）：新期限 %s；原因：%s',
        COALESCE(v_handler, v_actor::text),
        v_deadline_label,
        v_reason
      )
    END,
    'status_change'::public.ticket_note_type
  );

  IF v_role = 'technician'::public.user_role THEN
    PERFORM public.notify_sla_extended(p_ticket_id, v_event_at);
  END IF;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.set_ticket_sla_extension(UUID, DATE, TEXT, BOOLEAN) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.set_ticket_sla_extension(UUID, DATE, TEXT, BOOLEAN) TO authenticated;
