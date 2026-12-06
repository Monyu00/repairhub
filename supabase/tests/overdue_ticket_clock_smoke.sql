BEGIN;

DO $overdue_ticket_clock_smoke$
DECLARE
  building_id UUID := gen_random_uuid();
  category_id UUID := gen_random_uuid();
  space_id UUID := gen_random_uuid();
  handler_id UUID := gen_random_uuid();
  admin_id UUID := gen_random_uuid();
  reporter_id UUID := gen_random_uuid();
  backfill_ticket_id UUID := gen_random_uuid();
  lifecycle_ticket_id UUID := gen_random_uuid();
  extension_ticket_id UUID := gen_random_uuid();
  previous_entry TIMESTAMPTZ;
  current_entry TIMESTAMPTZ;
  visible_count INTEGER;
  policy_count INTEGER;
  note_count INTEGER;
BEGIN
  INSERT INTO public.buildings (id, name, code)
  VALUES (building_id, 'Overdue Clock Building', 'OCB-' || left(building_id::text, 8));

  INSERT INTO public.categories (id, name, sort_order)
  VALUES (category_id, 'Overdue Clock Category', 9990);

  INSERT INTO public.spaces (id, name, floor, building_id)
  VALUES (space_id, 'Overdue Clock Space', 1, building_id);

  INSERT INTO auth.users (id, email)
  VALUES
    (handler_id, 'Handler.Overdue@Example.com'),
    (admin_id, 'Admin.Overdue@Example.com'),
    (reporter_id, 'Reporter.Overdue@Example.com');

  UPDATE public.profiles
  SET user_role = 'technician'::public.user_role
  WHERE id = handler_id;

  UPDATE public.profiles
  SET display_name = '技師 A'
  WHERE id = handler_id;

  UPDATE public.profiles
  SET user_role = 'admin'::public.user_role
  WHERE id = admin_id;

  UPDATE public.profiles
  SET display_name = '管理者 A'
  WHERE id = admin_id;

  UPDATE public.profiles
  SET display_name = 'Reporter A'
  WHERE id = reporter_id;

  INSERT INTO public.tickets (
    id,
    status,
    category_id,
    space_id,
    description,
    reporter_email,
    created_at,
    updated_at
  )
  VALUES
    (
      backfill_ticket_id,
      'pending',
      category_id,
      space_id,
      'Backfill fixture',
      'backfill.overdue@example.com',
      '2026-12-01T12:00:00+08:00',
      '2026-12-01T18:00:00+08:00'
    ),
    (
      lifecycle_ticket_id,
      'pending',
      category_id,
      space_id,
      'Lifecycle fixture',
      'lifecycle.overdue@example.com',
      '2026-12-01T00:00:00+08:00',
      '2026-12-01T00:00:00+08:00'
    ),
    (
      extension_ticket_id,
      'pending',
      category_id,
      space_id,
      'SLA Extension fixture',
      'extension.overdue@example.com',
      '2026-12-01T00:00:00+08:00',
      '2026-12-01T00:00:00+08:00'
    );

  SELECT count(*), count(*) FILTER (WHERE status_entered_at = '2026-12-01T00:00:00+08:00'::timestamptz)
  INTO visible_count, policy_count
  FROM public.ticket_overdue_state
  WHERE ticket_id = lifecycle_ticket_id;

  IF visible_count <> 1 OR policy_count <> 1 THEN
    RAISE EXCEPTION 'Expected the INSERT trigger to create status timing, found % / %.', visible_count, policy_count;
  END IF;

  DELETE FROM public.ticket_overdue_state
  WHERE ticket_id = backfill_ticket_id;

  INSERT INTO public.ticket_overdue_state (ticket_id, status_entered_at)
  SELECT id, updated_at
  FROM public.tickets
  WHERE status IN ('pending'::public.ticket_status, 'in_progress'::public.ticket_status)
  ON CONFLICT (ticket_id) DO NOTHING;

  SELECT count(*) INTO visible_count
  FROM public.ticket_overdue_state
  WHERE ticket_id = backfill_ticket_id
    AND status_entered_at = '2026-12-01T18:00:00+08:00'::timestamptz;

  IF visible_count <> 1 THEN
    RAISE EXCEPTION 'Expected the open-Ticket backfill to use updated_at.';
  END IF;

  UPDATE public.ticket_overdue_state
  SET
    sla_extension_deadline = '2026-12-10T23:59:00+08:00',
    sla_extension_reason = '等待零件',
    sla_extension_handler = '技師 A',
    sla_extension_updated_at = '2026-12-02T00:00:00+08:00'
  WHERE ticket_id = lifecycle_ticket_id;

  SELECT status_entered_at INTO previous_entry
  FROM public.ticket_overdue_state
  WHERE ticket_id = lifecycle_ticket_id;

  UPDATE public.tickets
  SET status = 'in_progress'
  WHERE id = lifecycle_ticket_id;

  SELECT count(*) INTO visible_count
  FROM public.ticket_overdue_state
  WHERE ticket_id = lifecycle_ticket_id
    AND status_entered_at > previous_entry
    AND sla_extension_deadline = '2026-12-10T23:59:00+08:00'::timestamptz
    AND sla_extension_reason = '等待零件'
    AND sla_extension_handler = '技師 A'
    AND sla_extension_updated_at = '2026-12-02T00:00:00+08:00'::timestamptz;

  IF visible_count <> 1 THEN
    RAISE EXCEPTION 'Expected the in-handling transition to reset timing and retain the SLA Extension.';
  END IF;

  UPDATE public.ticket_overdue_state
  SET
    sla_extension_deadline = '2026-12-10T23:59:00+08:00',
    sla_extension_reason = '等待零件',
    sla_extension_handler = '技師 A',
    sla_extension_updated_at = '2026-12-03T00:00:00+08:00'
  WHERE ticket_id = lifecycle_ticket_id;

  SELECT status_entered_at INTO current_entry
  FROM public.ticket_overdue_state
  WHERE ticket_id = lifecycle_ticket_id;

  UPDATE public.tickets
  SET assigned_to = handler_id
  WHERE id = lifecycle_ticket_id;

  IF EXISTS (
    SELECT 1
    FROM public.ticket_overdue_state
    WHERE ticket_id = lifecycle_ticket_id
      AND sla_extension_deadline IS NULL
  ) THEN
    RAISE EXCEPTION 'Expected an in-handling update to retain the SLA Extension.';
  END IF;

  UPDATE public.tickets
  SET status = 'completed'
  WHERE id = lifecycle_ticket_id;

  SELECT status_entered_at INTO previous_entry
  FROM public.ticket_overdue_state
  WHERE ticket_id = lifecycle_ticket_id;

  UPDATE public.tickets
  SET status = 'pending'
  WHERE id = lifecycle_ticket_id;

  SELECT count(*) INTO visible_count
  FROM public.ticket_overdue_state
  WHERE ticket_id = lifecycle_ticket_id
    AND status_entered_at > previous_entry
    AND sla_extension_deadline IS NULL
    AND sla_extension_reason IS NULL
    AND sla_extension_handler IS NULL
    AND sla_extension_updated_at IS NULL;

  IF visible_count <> 1 THEN
    RAISE EXCEPTION 'Expected reopening to reset timing and clear the SLA Extension.';
  END IF;

  PERFORM set_config(
    'request.jwt.claims',
    json_build_object('sub', admin_id::text, 'role', 'authenticated')::text,
    true
  );
  SET LOCAL ROLE authenticated;

  PERFORM public.set_ticket_sla_extension(
    extension_ticket_id,
    DATE '2026-12-20',
    '等待零件',
    false
  );

  SELECT count(*) INTO visible_count
  FROM public.ticket_overdue_state
  WHERE ticket_id = extension_ticket_id
    AND sla_extension_deadline = '2026-12-20T23:59:00+08:00'::timestamptz
    AND sla_extension_reason = '等待零件'
    AND sla_extension_handler = '管理者 A';

  IF visible_count <> 1 THEN
    RAISE EXCEPTION 'Expected Admin to store the Asia/Taipei end-of-day extension deadline.';
  END IF;

  PERFORM public.set_ticket_sla_extension(
    extension_ticket_id,
    DATE '2026-12-25',
    '廠商支援',
    false
  );

  SELECT count(*) INTO visible_count
  FROM public.ticket_overdue_state
  WHERE ticket_id = extension_ticket_id
    AND sla_extension_deadline = '2026-12-25T23:59:00+08:00'::timestamptz
    AND sla_extension_reason = '廠商支援'
    AND sla_extension_handler = '管理者 A';

  SELECT count(*) INTO note_count
  FROM public.ticket_notes
  WHERE ticket_id = extension_ticket_id
    AND type = 'status_change'
    AND content LIKE '維修期限延長（處理者：管理者 A）：%';

  IF visible_count <> 1 OR note_count <> 2 THEN
    RAISE EXCEPTION 'Expected latest-wins extension data and two audit notes, found % / %.', visible_count, note_count;
  END IF;

  UPDATE public.tickets
  SET assigned_to = handler_id
  WHERE id = extension_ticket_id;

  PERFORM public.set_ticket_sla_extension(
    extension_ticket_id,
    DATE '2026-12-30',
    '等待備料',
    false
  );

  SELECT count(*) INTO visible_count
  FROM public.ticket_overdue_state
  WHERE ticket_id = extension_ticket_id
    AND sla_extension_deadline = '2026-12-30T23:59:00+08:00'::timestamptz
    AND sla_extension_reason = '等待備料'
    AND sla_extension_handler = '技師 A';

  IF visible_count <> 1 THEN
    RAISE EXCEPTION 'Expected the assigned Technician to replace the extension.';
  END IF;

  PERFORM set_config(
    'request.jwt.claims',
    json_build_object('sub', reporter_id::text, 'role', 'authenticated')::text,
    true
  );

  BEGIN
    PERFORM public.set_ticket_sla_extension(
      extension_ticket_id,
      DATE '2026-12-31',
      '未授權',
      false
    );
    RAISE EXCEPTION 'Expected an unprivileged user to be denied the SLA Extension.';
  EXCEPTION WHEN OTHERS THEN
    IF SQLERRM <> '僅管理者或負責技師可延長維修期限' THEN
      RAISE;
    END IF;
  END;

  PERFORM set_config(
    'request.jwt.claims',
    json_build_object('sub', handler_id::text, 'role', 'authenticated')::text,
    true
  );

  BEGIN
    PERFORM public.set_ticket_sla_extension(
      extension_ticket_id,
      NULL,
      NULL,
      true
    );
    RAISE EXCEPTION 'Expected a Technician to be denied clearing the SLA Extension.';
  EXCEPTION WHEN OTHERS THEN
    IF SQLERRM <> '僅管理者可清除維修期限延長' THEN
      RAISE;
    END IF;
  END;

  PERFORM set_config(
    'request.jwt.claims',
    json_build_object('sub', admin_id::text, 'role', 'authenticated')::text,
    true
  );

  PERFORM public.set_ticket_sla_extension(
    extension_ticket_id,
    NULL,
    NULL,
    true
  );

  SELECT count(*) INTO visible_count
  FROM public.ticket_overdue_state
  WHERE ticket_id = extension_ticket_id
    AND sla_extension_deadline IS NULL
    AND sla_extension_reason IS NULL
    AND sla_extension_handler IS NULL;

  SELECT count(*) INTO note_count
  FROM public.ticket_notes
  WHERE ticket_id = extension_ticket_id
    AND type = 'status_change'
    AND content = '維修期限延長已清除（處理者：管理者 A）';

  IF visible_count <> 1 OR note_count <> 1 THEN
    RAISE EXCEPTION 'Expected Admin-only clearing and its audit note, found % / %.', visible_count, note_count;
  END IF;

  RESET ROLE;

  SELECT count(*) INTO policy_count
  FROM pg_policies
  WHERE schemaname = 'public'
    AND tablename = 'ticket_overdue_state'
    AND cmd = 'SELECT';

  IF policy_count <> 1 THEN
    RAISE EXCEPTION 'Expected exactly one overdue-state SELECT policy, found %.', policy_count;
  END IF;

  PERFORM set_config(
    'request.jwt.claims',
    json_build_object('sub', admin_id::text, 'role', 'authenticated')::text,
    true
  );
  SET LOCAL ROLE authenticated;

  SELECT count(*) INTO visible_count
  FROM public.ticket_overdue_state
  WHERE ticket_id = lifecycle_ticket_id;

  IF visible_count <> 1 THEN
    RAISE EXCEPTION 'Expected an active Admin to read overdue state.';
  END IF;

  PERFORM set_config(
    'request.jwt.claims',
    json_build_object('sub', reporter_id::text, 'role', 'authenticated')::text,
    true
  );

  SELECT count(*) INTO visible_count
  FROM public.ticket_overdue_state
  WHERE ticket_id = lifecycle_ticket_id;

  IF visible_count <> 0 THEN
    RAISE EXCEPTION 'Expected a Reporter to be denied overdue state.';
  END IF;

  RESET ROLE;
END
$overdue_ticket_clock_smoke$;

ROLLBACK;
