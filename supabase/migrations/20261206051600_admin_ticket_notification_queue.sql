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
          p_event_at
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
          recipient.target_fingerprint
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
END;
$$;

REVOKE EXECUTE ON FUNCTION public.enqueue_admin_ticket_notification(UUID, TEXT, TIMESTAMPTZ) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.enqueue_admin_ticket_notification(UUID, TEXT, TIMESTAMPTZ)
  FROM anon, authenticated;
GRANT EXECUTE ON FUNCTION public.enqueue_admin_ticket_notification(UUID, TEXT, TIMESTAMPTZ) TO service_role;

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

    overdue_days := 1 + (
      (pg_catalog.now() AT TIME ZONE 'Asia/Taipei')::date
      - (boundary AT TIME ZONE 'Asia/Taipei')::date
    );

    PERFORM public.enqueue_admin_ticket_notification(eligible.id, 'ticket_overdue', boundary);
  END LOOP;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.notify_overdue_tickets() FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.notify_overdue_tickets() FROM anon, authenticated;
GRANT EXECUTE ON FUNCTION public.notify_overdue_tickets() TO service_role;

CREATE OR REPLACE FUNCTION public.notify_sla_extended(
  p_ticket_id UUID,
  p_event_at TIMESTAMPTZ
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  PERFORM public.enqueue_admin_ticket_notification(p_ticket_id, 'ticket_sla_extended', p_event_at);
END;
$$;

REVOKE EXECUTE ON FUNCTION public.notify_sla_extended(UUID, TIMESTAMPTZ) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.notify_sla_extended(UUID, TIMESTAMPTZ) FROM anon, authenticated;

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
    sla_extension_updated_at = CASE WHEN p_clear THEN NULL ELSE now() END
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
      WHEN p_clear THEN pg_catalog.format('維修期限延長已清除（處理者：%s）', COALESCE(v_handler, v_actor::text))
      ELSE pg_catalog.format(
        '維修期限延長（處理者：%s）：新期限 %s；原因：%s',
        COALESCE(v_handler, v_actor::text),
        v_deadline_label,
        v_reason
      )
    END,
    'status_change'::public.ticket_note_type
  );

  IF NOT p_clear THEN
    PERFORM public.enqueue_admin_ticket_notification(p_ticket_id, 'ticket_sla_extended', v_event_at);
  END IF;

  IF v_role = 'technician'::public.user_role THEN
    PERFORM public.notify_sla_extended(p_ticket_id, v_event_at);
  END IF;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.set_ticket_sla_extension(UUID, DATE, TEXT, BOOLEAN) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.set_ticket_sla_extension(UUID, DATE, TEXT, BOOLEAN) TO authenticated;
