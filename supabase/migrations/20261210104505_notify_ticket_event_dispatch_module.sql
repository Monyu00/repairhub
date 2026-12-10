CREATE OR REPLACE FUNCTION public.enqueue_notification_delivery(
  p_ticket_id UUID,
  p_event_type TEXT,
  p_recipient_email TEXT,
  p_event_at TIMESTAMPTZ DEFAULT NULL,
  p_channel TEXT DEFAULT 'email',
  p_target_fingerprint TEXT DEFAULT NULL,
  p_recipient_role TEXT DEFAULT 'reporter',
  p_event_key TEXT DEFAULT NULL
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  delivery_id UUID;
  delivery_status TEXT;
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

  stable_event_key := lower(btrim(coalesce(p_event_key, '')));
  IF stable_event_key = '' THEN
    RAISE EXCEPTION 'Event key is required for notification delivery.';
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

CREATE OR REPLACE FUNCTION public.notify_ticket_preference_item(
  p_recipient_role TEXT,
  p_event_type TEXT
)
RETURNS TEXT
LANGUAGE SQL
IMMUTABLE
SET search_path = ''
AS $$
  SELECT CASE p_recipient_role
    WHEN 'reporter'::TEXT THEN 'own_ticket_status'::TEXT
    WHEN 'technician'::TEXT THEN
      CASE p_event_type
        WHEN 'new_ticket'::TEXT THEN 'subscribed_new_ticket'::TEXT
        ELSE 'assigned_ticket_status'::TEXT
      END
    ELSE
      CASE p_event_type
        WHEN 'new_ticket'::TEXT THEN 'all_ticket_status'::TEXT
        WHEN 'ticket_overdue'::TEXT THEN 'overdue'::TEXT
        WHEN 'ticket_sla_extended'::TEXT THEN 'sla_extended'::TEXT
        ELSE 'all_ticket_status'::TEXT
      END
  END
$$;

REVOKE EXECUTE ON FUNCTION public.notify_ticket_preference_item(TEXT, TEXT)
  FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.notify_ticket_preference_item(TEXT, TEXT)
  FROM anon, authenticated, service_role;

CREATE FUNCTION public.notify_ticket_event_internal(
  p_ticket_id UUID,
  p_event_type TEXT,
  p_event_at TIMESTAMPTZ DEFAULT NULL,
  p_actor_id UUID DEFAULT auth.uid(),
  p_assignment_changed BOOLEAN DEFAULT FALSE
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_actor_id UUID;
  v_assignment_changed BOOLEAN;
  v_event_key TEXT;
  v_recipient RECORD;
BEGIN
  IF p_event_type NOT IN (
    'new_ticket', 'report_submitted', 'assigned', 'pending',
    'in_progress', 'completed', 'closed', 'cancelled',
    'ticket_overdue', 'ticket_sla_extended'
  ) THEN
    RAISE EXCEPTION 'Unsupported notification event type: %', p_event_type;
  END IF;

  IF p_event_type NOT IN ('new_ticket', 'report_submitted') AND p_event_at IS NULL THEN
    RAISE EXCEPTION 'Event timestamp is required for notification event type: %', p_event_type;
  END IF;

  v_actor_id := p_actor_id;
  v_assignment_changed := COALESCE(p_assignment_changed, FALSE);

  IF p_event_type IN ('new_ticket', 'report_submitted') THEN
    v_event_key := format('ticket:%s:%s', p_ticket_id, p_event_type);
  ELSE
    v_event_key := format(
      'ticket:%s:%s:%s',
      p_ticket_id,
      p_event_type,
      extract(epoch FROM p_event_at)::text
    );
  END IF;

  FOR v_recipient IN
    SELECT
      notification_catalog.recipient_id,
      notification_catalog.recipient_role,
      notification_catalog.account_email,
      notification_catalog.recipient_email,
      notification_catalog.preference_item,
      notification_catalog.emit_event_type,
      notification_catalog.emit_in_app,
      notification_catalog.emit_email,
      notification_catalog.emit_social,
      notification_catalog.target_fingerprint
    FROM (
      SELECT
        candidate.account_id AS recipient_id,
        candidate.user_role::TEXT AS recipient_role,
        candidate.account_email,
        candidate.account_email AS recipient_email,
        public.notify_ticket_preference_item(candidate.user_role::TEXT, 'new_ticket') AS preference_item,
        'new_ticket'::TEXT AS emit_event_type,
        candidate.account_not_actor
          AND candidate.account_not_reporter
          AND candidate.account_email <> ''
          AND public.notification_preference_enabled(
            candidate.account_email, candidate.user_role::TEXT,
            public.notify_ticket_preference_item(candidate.user_role::TEXT, 'new_ticket'),
            'in_app'
          ) AS emit_in_app,
        candidate.account_not_actor
          AND candidate.account_not_reporter
          AND candidate.account_email <> ''
          AND public.notification_preference_enabled(
            candidate.account_email, candidate.user_role::TEXT,
            public.notify_ticket_preference_item(candidate.user_role::TEXT, 'new_ticket'),
            'email'
          ) AS emit_email,
        candidate.account_not_actor
          AND candidate.account_not_reporter
          AND candidate.social_target IS NOT NULL AS emit_social,
        candidate.social_target AS target_fingerprint
      FROM public.tickets AS ticket
      JOIN LATERAL (
        SELECT
          profile.id AS account_id,
          auth_user.email AS account_email,
          profile.user_role,
          profile.id IS DISTINCT FROM v_actor_id AS account_not_actor,
          lower(btrim(auth_user.email)) IS DISTINCT FROM lower(btrim(ticket.reporter_email))
            AS account_not_reporter,
          CASE
            WHEN public.notification_preference_enabled(
              auth_user.email,
              profile.user_role::TEXT,
              public.notify_ticket_preference_item(profile.user_role::TEXT, 'new_ticket'),
              'discord'
            )
            THEN webhook.target_fingerprint
          END AS social_target
        FROM public.profiles AS profile
        JOIN auth.users AS auth_user ON auth_user.id = profile.id
        LEFT JOIN public.social_webhooks AS webhook ON webhook.account_id = profile.id
        LEFT JOIN public.technician_categories AS subscription
          ON subscription.technician_id = profile.id
          AND subscription.category_id = ticket.category_id
        WHERE profile.is_active IS TRUE
          AND (
            profile.user_role = 'admin'::public.user_role
            OR (
              profile.user_role = 'technician'::public.user_role
              AND subscription.category_id IS NOT NULL
            )
          )
      ) AS candidate(account_id, account_email, user_role, account_not_actor, account_not_reporter, social_target)
        ON TRUE
      WHERE ticket.id = p_ticket_id
        AND p_event_type = 'new_ticket'

      UNION ALL

      SELECT
        reporter.account_id,
        'reporter'::TEXT,
        reporter.account_email,
        btrim(ticket.reporter_email),
        public.notify_ticket_preference_item('reporter', 'report_submitted') AS preference_item,
        'report_submitted'::TEXT,
        FALSE,
        btrim(ticket.reporter_email) <> ''
          AND public.notification_preference_enabled(
            ticket.reporter_email,
            'reporter',
            public.notify_ticket_preference_item('reporter', 'report_submitted'),
            'email'
          ),
        reporter.social_target IS NOT NULL,
        reporter.social_target
      FROM public.tickets AS ticket
      LEFT JOIN LATERAL (
        SELECT
          profile.id AS account_id,
          auth_user.email AS account_email,
          CASE
            WHEN webhook.enabled IS TRUE
              AND public.notification_preference_enabled(
                auth_user.email,
                'reporter',
                public.notify_ticket_preference_item('reporter', 'report_submitted'),
                'discord'
              )
            THEN webhook.target_fingerprint
          END AS social_target
        FROM public.profiles AS profile
        JOIN auth.users AS auth_user ON auth_user.id = profile.id
        LEFT JOIN public.social_webhooks AS webhook ON webhook.account_id = profile.id
        WHERE profile.is_active IS TRUE
          AND auth_user.email = lower(btrim(ticket.reporter_email))
        LIMIT 1
      ) AS reporter(account_id, account_email, social_target)
        ON TRUE
      WHERE ticket.id = p_ticket_id
        AND p_event_type = 'report_submitted'

      UNION ALL

      SELECT
        assigned.account_id,
        'technician'::TEXT,
        assigned.account_email,
        assigned.account_email,
        public.notify_ticket_preference_item('technician', p_event_type) AS preference_item,
        p_event_type,
        v_actor_id IS DISTINCT FROM assigned.account_id
          AND assigned.account_email <> ''
          AND public.notification_preference_enabled(
            assigned.account_email,
            'technician',
            public.notify_ticket_preference_item('technician', p_event_type),
            'in_app'
          ),
        v_actor_id IS DISTINCT FROM assigned.account_id
          AND assigned.account_email <> ''
          AND public.notification_preference_enabled(
            assigned.account_email,
            'technician',
            public.notify_ticket_preference_item('technician', p_event_type),
            'email'
          ),
        v_actor_id IS DISTINCT FROM assigned.account_id
          AND assigned.social_target IS NOT NULL,
        assigned.social_target
      FROM public.tickets AS ticket
      JOIN LATERAL (
        SELECT
          profile.id AS account_id,
          auth_user.email AS account_email,
          CASE
            WHEN public.notification_preference_enabled(
              auth_user.email,
              'technician',
              public.notify_ticket_preference_item('technician', p_event_type),
              'discord'
            )
            THEN webhook.target_fingerprint
          END AS social_target
        FROM public.profiles AS profile
        JOIN auth.users AS auth_user ON auth_user.id = profile.id
        LEFT JOIN public.social_webhooks AS webhook ON webhook.account_id = profile.id
        WHERE profile.id = ticket.assigned_to
          AND profile.user_role = 'technician'::public.user_role
          AND profile.is_active IS TRUE
        LIMIT 1
      ) AS assigned(account_id, account_email, social_target)
        ON TRUE
      WHERE ticket.id = p_ticket_id
        AND p_event_type = 'assigned'

      UNION ALL

      SELECT
        status_recipient.recipient_id,
        status_recipient.recipient_role,
        status_recipient.account_email,
        status_recipient.recipient_email,
        status_recipient.preference_item,
        p_event_type,
        status_recipient.emit_in_app
          AND NOT status_recipient.technician_suppressed,
        status_recipient.emit_email
          AND NOT status_recipient.technician_suppressed,
        status_recipient.emit_social
          AND NOT status_recipient.technician_suppressed,
        status_recipient.target_fingerprint
      FROM (
        SELECT
          reporter_profile.id AS recipient_id,
          'reporter'::TEXT AS recipient_role,
          reporter_profile.email AS account_email,
          btrim(ticket.reporter_email) AS recipient_email,
          public.notify_ticket_preference_item('reporter', p_event_type) AS preference_item,
          FALSE AS technician_suppressed,
          reporter_profile.id IS NOT NULL
            AND btrim(reporter_profile.email) <> ''
            AND public.notification_preference_enabled(
              ticket.reporter_email,
              'reporter',
              public.notify_ticket_preference_item('reporter', p_event_type),
              'in_app'
            ) AS emit_in_app,
          btrim(ticket.reporter_email) <> ''
            AND public.notification_preference_enabled(
              ticket.reporter_email,
              'reporter',
              public.notify_ticket_preference_item('reporter', p_event_type),
              'email'
            ) AS emit_email,
          reporter_profile.id IS NOT NULL
            AND reporter_webhook.target_fingerprint IS NOT NULL
            AND public.notification_preference_enabled(
              ticket.reporter_email,
              'reporter',
              public.notify_ticket_preference_item('reporter', p_event_type),
              'discord'
            ) AS emit_social,
          CASE
            WHEN reporter_profile.id IS NOT NULL THEN reporter_webhook.target_fingerprint
          END AS target_fingerprint
        FROM public.tickets AS ticket
        LEFT JOIN LATERAL (
          SELECT profile.id, auth_user.email
          FROM public.profiles AS profile
          JOIN auth.users AS auth_user ON auth_user.id = profile.id
          WHERE lower(btrim(auth_user.email)) = lower(btrim(ticket.reporter_email))
          LIMIT 1
        ) AS reporter_profile(id, email)
          ON TRUE
        LEFT JOIN public.social_webhooks AS reporter_webhook
          ON reporter_webhook.account_id = reporter_profile.id
        WHERE ticket.id = p_ticket_id

        UNION ALL

        SELECT
          assigned_profile.id,
          'technician'::TEXT,
          assigned_auth_user.email,
          assigned_auth_user.email,
          public.notify_ticket_preference_item('technician', p_event_type) AS preference_item,
          v_assignment_changed
            AND v_actor_id IS DISTINCT FROM assigned_profile.id AS technician_suppressed,
          TRUE,
          btrim(assigned_auth_user.email) <> ''
            AND public.notification_preference_enabled(
              assigned_auth_user.email,
              'technician',
              public.notify_ticket_preference_item('technician', p_event_type),
              'in_app'
            ),
          btrim(assigned_auth_user.email) <> ''
            AND public.notification_preference_enabled(
              assigned_auth_user.email,
              'technician',
              public.notify_ticket_preference_item('technician', p_event_type),
              'email'
            ),
          assigned_webhook.target_fingerprint IS NOT NULL
            AND public.notification_preference_enabled(
              assigned_auth_user.email,
              'technician',
              public.notify_ticket_preference_item('technician', p_event_type),
              'discord'
            ),
          assigned_webhook.target_fingerprint
        FROM public.tickets AS ticket
        JOIN public.profiles AS assigned_profile
          ON assigned_profile.id = ticket.assigned_to
        JOIN auth.users AS assigned_auth_user
          ON assigned_auth_user.id = assigned_profile.id
        LEFT JOIN public.social_webhooks AS assigned_webhook
          ON assigned_webhook.account_id = assigned_profile.id
        WHERE ticket.id = p_ticket_id
          AND assigned_profile.user_role = 'technician'::public.user_role
          AND assigned_profile.is_active IS TRUE

        UNION ALL

        SELECT
          admin.id,
          'admin'::TEXT,
          admin.email,
          admin.email,
          public.notify_ticket_preference_item('admin', p_event_type) AS preference_item,
          btrim(admin.email) <> ''
            AND public.notification_preference_enabled(
              admin.email,
              'admin',
              public.notify_ticket_preference_item('admin', p_event_type),
              'in_app'
            ),
          btrim(admin.email) <> ''
            AND public.notification_preference_enabled(
              admin.email,
              'admin',
              public.notify_ticket_preference_item('admin', p_event_type),
              'email'
            ),
          admin.target_fingerprint IS NOT NULL
            AND public.notification_preference_enabled(
              admin.email,
              'admin',
              public.notify_ticket_preference_item('admin', p_event_type),
              'discord'
            ),
          admin.target_fingerprint
        FROM public.tickets AS ticket
        JOIN LATERAL (
          SELECT
            profile.id,
            auth_user.email,
            CASE
              WHEN webhook.enabled IS TRUE THEN webhook.target_fingerprint
            END AS target_fingerprint
          FROM public.profiles AS profile
          JOIN auth.users AS auth_user ON auth_user.id = profile.id
          LEFT JOIN public.social_webhooks AS webhook ON webhook.account_id = profile.id
          WHERE profile.user_role = 'admin'::public.user_role
            AND profile.is_active IS TRUE
        ) AS admin(id, email, target_fingerprint)
          ON TRUE
        WHERE ticket.id = p_ticket_id
      ) AS status_recipient(
        recipient_id, recipient_role, account_email, recipient_email,
        preference_item, technician_suppressed, emit_in_app, emit_email, emit_social, target_fingerprint
      )
      WHERE p_event_type IN (
        'pending', 'in_progress', 'completed', 'closed', 'cancelled',
        'ticket_overdue', 'ticket_sla_extended'
      )
      AND NOT (
        p_event_type IN ('ticket_overdue', 'ticket_sla_extended')
        AND status_recipient.recipient_role <> 'admin'
      )
    ) AS notification_catalog
  LOOP
    IF NOT (
      v_recipient.emit_in_app
      OR v_recipient.emit_email
      OR v_recipient.emit_social
    ) THEN
      CONTINUE;
    END IF;

    BEGIN
      IF v_recipient.emit_in_app THEN
        INSERT INTO public.notifications (
          recipient_id,
          ticket_id,
          event_type,
          event_key
        )
        VALUES (
          v_recipient.recipient_id,
          p_ticket_id,
          v_recipient.emit_event_type,
          CASE
            WHEN v_recipient.emit_event_type IN ('ticket_overdue', 'ticket_sla_extended') THEN v_event_key
            ELSE NULL
          END
        )
        ON CONFLICT DO NOTHING;
      END IF;

      IF v_recipient.emit_email THEN
        PERFORM public.enqueue_notification_delivery(
          p_ticket_id,
          v_recipient.emit_event_type,
          v_recipient.recipient_email,
          p_event_at,
          'email',
          NULL,
          v_recipient.recipient_role,
          v_event_key
        );
      END IF;

      IF v_recipient.emit_social
        AND v_recipient.target_fingerprint IS NOT NULL THEN
        PERFORM public.enqueue_notification_delivery(
          p_ticket_id,
          v_recipient.emit_event_type,
          NULL,
          p_event_at,
          'social',
          v_recipient.target_fingerprint,
          v_recipient.recipient_role,
          v_event_key
        );
      END IF;
    EXCEPTION WHEN others THEN
      RAISE WARNING 'Ticket notification could not be dispatched for ticket %, event %: %',
        p_ticket_id,
        p_event_type,
        SQLERRM;
    END;
  END LOOP;
END;
$$;

CREATE FUNCTION public.notify_ticket_event(
  p_ticket_id UUID,
  p_event_type TEXT,
  p_event_at TIMESTAMPTZ
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
BEGIN
  PERFORM public.notify_ticket_event_internal(
    p_ticket_id,
    p_event_type,
    p_event_at,
    auth.uid(),
    FALSE
  );
END;
$$;

REVOKE EXECUTE ON FUNCTION public.notify_ticket_event_internal(
  UUID, TEXT, TIMESTAMPTZ, UUID, BOOLEAN
) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.notify_ticket_event_internal(
  UUID, TEXT, TIMESTAMPTZ, UUID, BOOLEAN
) FROM anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION public.enqueue_ticket_ready_notification()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  actor_id UUID;
BEGIN
  IF OLD.notification_ready_at IS NOT NULL OR NEW.notification_ready_at IS NULL THEN
    RETURN NEW;
  END IF;

  actor_id := auth.uid();

  BEGIN
    PERFORM public.notify_ticket_event_internal(NEW.id, 'new_ticket', NULL, actor_id, FALSE);
  EXCEPTION WHEN others THEN
    RAISE WARNING 'New-ticket notification could not be dispatched for ticket %: %', NEW.id, SQLERRM;
  END;

  BEGIN
    PERFORM public.notify_ticket_event_internal(NEW.id, 'report_submitted', NULL, actor_id, FALSE);
  EXCEPTION WHEN others THEN
    RAISE WARNING 'Submission Confirmation could not be dispatched for ticket %: %', NEW.id, SQLERRM;
  END;

  RETURN NEW;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.enqueue_ticket_ready_notification() FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.enqueue_ticket_ready_notification() FROM anon, authenticated;

CREATE OR REPLACE FUNCTION public.notify_overdue_tickets()
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  eligible RECORD;
  boundary TIMESTAMPTZ;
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

    PERFORM public.notify_ticket_event_internal(eligible.id, 'ticket_overdue', boundary, NULL, FALSE);
  END LOOP;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.notify_overdue_tickets() FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.notify_overdue_tickets() FROM anon, authenticated;
GRANT EXECUTE ON FUNCTION public.notify_overdue_tickets() TO service_role;

-- PostgreSQL replaces whole function bodies, so the SLA function is fully
-- rewritten only to route its successful extension update through dispatch.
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

  v_deadline := CASE
    WHEN p_clear THEN NULL
    ELSE (p_deadline::timestamp AT TIME ZONE 'Asia/Taipei') + interval '23 hours 59 minutes'
  END;

  IF NOT p_clear THEN
    v_deadline_label := pg_catalog.to_char(
      v_deadline AT TIME ZONE 'Asia/Taipei',
      'YYYY-MM-DD HH24:MI'
    );
  END IF;

  SELECT display_name
  INTO v_handler
  FROM public.profiles
  WHERE id = v_actor;

  UPDATE public.ticket_overdue_state
  SET
    sla_extension_deadline = CASE
      WHEN p_clear THEN NULL
      ELSE v_deadline
    END,
    sla_extension_reason = CASE WHEN p_clear THEN NULL ELSE v_reason END,
    sla_extension_handler = CASE WHEN p_clear THEN NULL ELSE COALESCE(v_handler, v_actor::text) END,
    sla_extension_updated_at = CASE WHEN p_clear THEN NULL ELSE now() END
  WHERE ticket_id = p_ticket_id
  RETURNING sla_extension_updated_at INTO v_event_at;

  IF NOT FOUND THEN
    RAISE EXCEPTION '找不到該報修單據的狀態時鐘';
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
    PERFORM public.notify_ticket_event_internal(p_ticket_id, 'ticket_sla_extended', v_event_at, v_actor, FALSE);
  END IF;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.set_ticket_sla_extension(UUID, DATE, TEXT, BOOLEAN) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.set_ticket_sla_extension(UUID, DATE, TEXT, BOOLEAN) TO authenticated;
