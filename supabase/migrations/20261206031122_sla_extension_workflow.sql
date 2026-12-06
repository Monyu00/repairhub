ALTER TABLE public.ticket_overdue_state
  ALTER COLUMN sla_extension_deadline TYPE TIMESTAMPTZ
  USING (
    sla_extension_deadline::timestamp AT TIME ZONE 'Asia/Taipei' + interval '23 hours 59 minutes'
  );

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
  WHERE ticket_id = p_ticket_id;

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
END;
$$;

REVOKE EXECUTE ON FUNCTION public.set_ticket_sla_extension(UUID, DATE, TEXT, BOOLEAN) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.set_ticket_sla_extension(UUID, DATE, TEXT, BOOLEAN) TO authenticated;
