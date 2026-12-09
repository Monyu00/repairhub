-- Notification preferences become role, item, and channel scoped. Legacy flat keys
-- remain the fallback until an Account saves its current role.
CREATE OR REPLACE FUNCTION public.notification_preference_enabled(
  p_recipient_email TEXT,
  p_recipient_role TEXT,
  p_preference_item TEXT,
  p_channel TEXT
)
RETURNS BOOLEAN
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  stored_preference TEXT;
  legacy_status BOOLEAN;
  legacy_new_ticket BOOLEAN;
BEGIN
  SELECT
    pg_catalog.jsonb_extract_path_text(
      prefs.notification_preferences,
      p_recipient_role,
      p_preference_item,
      p_channel
    )
  INTO stored_preference
  FROM public.profiles AS prefs
  JOIN auth.users AS auth_user ON auth_user.id = prefs.id
  WHERE lower(btrim(auth_user.email)) = lower(btrim(p_recipient_email))
  LIMIT 1;

  IF stored_preference IS NOT NULL THEN
    RETURN stored_preference IS DISTINCT FROM 'false';
  END IF;

  SELECT
    COALESCE((prefs.notification_preferences ->> 'ticket_status') IS DISTINCT FROM 'false', TRUE),
    COALESCE((prefs.notification_preferences ->> 'new_ticket') IS DISTINCT FROM 'false', TRUE)
  INTO legacy_status, legacy_new_ticket
  FROM public.profiles AS prefs
  JOIN auth.users AS auth_user ON auth_user.id = prefs.id
  WHERE lower(btrim(auth_user.email)) = lower(btrim(p_recipient_email))
  LIMIT 1;

  RETURN CASE
    WHEN p_recipient_role = 'technician'::TEXT AND p_preference_item = 'subscribed_new_ticket'::TEXT
      THEN COALESCE(legacy_new_ticket, TRUE)
    WHEN p_recipient_role = 'admin'::TEXT AND p_preference_item = 'all_ticket_status'::TEXT
      THEN COALESCE(legacy_status, TRUE) AND COALESCE(legacy_new_ticket, TRUE)
    ELSE COALESCE(legacy_status, TRUE)
  END;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.notification_preference_enabled(TEXT, TEXT, TEXT, TEXT) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.notification_preference_enabled(TEXT, TEXT, TEXT, TEXT)
  FROM anon, authenticated;

CREATE OR REPLACE FUNCTION public.resolve_ticket_status_eligibility(
  p_ticket_id UUID,
  p_event_type TEXT DEFAULT 'ticket_status'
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
      AND public.notification_preference_enabled(
        ticket.reporter_email, 'reporter', 'own_ticket_status', 'in_app'
      ),
    btrim(ticket.reporter_email) <> ''
      AND public.notification_preference_enabled(
        ticket.reporter_email, 'reporter', 'own_ticket_status', 'email'
      ),
    reporter.target_fingerprint IS NOT NULL
      AND btrim(ticket.reporter_email) <> ''
      AND public.notification_preference_enabled(
        ticket.reporter_email, 'reporter', 'own_ticket_status', 'discord'
      ),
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
      AND public.notification_preference_enabled(
        technician.account_email, 'technician', 'assigned_ticket_status', 'in_app'
      ),
    btrim(technician.account_email) <> ''
      AND public.notification_preference_enabled(
        technician.account_email, 'technician', 'assigned_ticket_status', 'email'
      ),
    technician.target_fingerprint IS NOT NULL
      AND public.notification_preference_enabled(
        technician.account_email, 'technician', 'assigned_ticket_status', 'discord'
      ),
    technician.target_fingerprint
  FROM public.tickets AS ticket
  CROSS JOIN LATERAL (
    SELECT
      profile.id AS account_id,
      auth_user.email AS account_email,
      CASE
        WHEN profile.is_active IS TRUE AND webhook.enabled IS TRUE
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
      AND public.notification_preference_enabled(
        admin.account_email,
        'admin',
        CASE p_event_type
          WHEN 'ticket_overdue'::TEXT THEN 'overdue'
          WHEN 'ticket_sla_extended'::TEXT THEN 'sla_extended'
          ELSE 'all_ticket_status'
        END,
        'in_app'
      ),
    btrim(admin.account_email) <> ''
      AND public.notification_preference_enabled(
        admin.account_email,
        'admin',
        CASE p_event_type
          WHEN 'ticket_overdue'::TEXT THEN 'overdue'
          WHEN 'ticket_sla_extended'::TEXT THEN 'sla_extended'
          ELSE 'all_ticket_status'
        END,
        'email'
      ),
    admin.target_fingerprint IS NOT NULL
      AND public.notification_preference_enabled(
        admin.account_email,
        'admin',
        CASE p_event_type
          WHEN 'ticket_overdue'::TEXT THEN 'overdue'
          WHEN 'ticket_sla_extended'::TEXT THEN 'sla_extended'
          ELSE 'all_ticket_status'
        END,
        'discord'
      ),
    admin.target_fingerprint
  FROM public.tickets AS ticket
  JOIN LATERAL (
    SELECT
      profile.id AS account_id,
      auth_user.email AS account_email,
      MAX(
        CASE
          WHEN profile.is_active IS TRUE AND webhook.enabled IS TRUE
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

REVOKE EXECUTE ON FUNCTION public.resolve_ticket_status_eligibility(UUID, TEXT) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.resolve_ticket_status_eligibility(UUID, TEXT) FROM anon, authenticated;
GRANT EXECUTE ON FUNCTION public.resolve_ticket_status_eligibility(UUID, TEXT) TO service_role;

CREATE OR REPLACE FUNCTION public.resolve_ticket_new_ticket_eligibility(
  p_ticket_id UUID,
  p_actor_id UUID
)
RETURNS TABLE (
  account_id UUID,
  account_email TEXT,
  user_role public.user_role,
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
    candidate.account_id,
    candidate.account_email,
    candidate.user_role,
    candidate.account_not_actor
      AND candidate.account_not_reporter
      AND public.notification_preference_enabled(
        candidate.account_email,
        candidate.user_role::TEXT,
        CASE candidate.user_role
          WHEN 'technician'::public.user_role THEN 'subscribed_new_ticket'
          ELSE 'all_ticket_status'
        END,
        'in_app'
      )
      AND btrim(candidate.account_email) <> '',
    candidate.account_not_actor
      AND candidate.account_not_reporter
      AND public.notification_preference_enabled(
        candidate.account_email,
        candidate.user_role::TEXT,
        CASE candidate.user_role
          WHEN 'technician'::public.user_role THEN 'subscribed_new_ticket'
          ELSE 'all_ticket_status'
        END,
        'email'
      )
      AND btrim(candidate.account_email) <> '',
    candidate.social_target IS NOT NULL,
    candidate.social_target
  FROM public.tickets AS ticket
  JOIN public.profiles AS candidate_profile ON TRUE
  JOIN auth.users AS candidate_auth_user ON candidate_auth_user.id = candidate_profile.id
  LEFT JOIN public.social_webhooks AS webhook ON webhook.account_id = candidate_profile.id
  LEFT JOIN public.technician_categories AS subscription
    ON subscription.technician_id = candidate_profile.id
    AND subscription.category_id = ticket.category_id
  CROSS JOIN LATERAL (
    SELECT
      candidate_profile.id,
      candidate_auth_user.email,
      candidate_profile.user_role,
      candidate_profile.id IS DISTINCT FROM p_actor_id,
      lower(btrim(candidate_auth_user.email)) IS DISTINCT FROM lower(btrim(ticket.reporter_email)),
      CASE
        WHEN candidate_profile.id IS DISTINCT FROM p_actor_id
          AND lower(btrim(candidate_auth_user.email)) IS DISTINCT FROM lower(btrim(ticket.reporter_email))
          AND public.notification_preference_enabled(
            candidate_auth_user.email,
            candidate_profile.user_role::TEXT,
            CASE candidate_profile.user_role
              WHEN 'technician'::public.user_role THEN 'subscribed_new_ticket'
              ELSE 'all_ticket_status'
            END,
            'discord'
          )
          AND webhook.enabled IS TRUE
        THEN webhook.target_fingerprint
      END
    ) AS candidate(
      account_id,
      account_email,
      user_role,
      account_not_actor,
      account_not_reporter,
      social_target
    )
  WHERE ticket.id = p_ticket_id
    AND candidate_profile.is_active IS TRUE
    AND (
      candidate_profile.user_role = 'admin'::public.user_role
      OR (
        candidate_profile.user_role = 'technician'::public.user_role
        AND subscription.category_id IS NOT NULL
      )
    );
$$;

REVOKE EXECUTE ON FUNCTION public.resolve_ticket_new_ticket_eligibility(UUID, UUID) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.resolve_ticket_new_ticket_eligibility(UUID, UUID) FROM anon, authenticated;
GRANT EXECUTE ON FUNCTION public.resolve_ticket_new_ticket_eligibility(UUID, UUID) TO service_role;

CREATE OR REPLACE FUNCTION public.resolve_ticket_submission_confirmation_eligibility(
  p_reporter_email TEXT
)
RETURNS TABLE (
  account_id UUID,
  account_email TEXT,
  recipient_email TEXT,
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
    candidate.account_id,
    candidate.account_email,
    btrim(p_reporter_email),
    btrim(p_reporter_email) <> ''
      AND public.notification_preference_enabled(
        p_reporter_email, 'reporter', 'own_ticket_status', 'email'
      ),
    candidate.target_fingerprint IS NOT NULL
      AND btrim(p_reporter_email) <> ''
      AND public.notification_preference_enabled(
        p_reporter_email, 'reporter', 'own_ticket_status', 'discord'
      ),
    candidate.target_fingerprint
  FROM (
    SELECT btrim(p_reporter_email)
  ) AS reporter(reporter_email)
  LEFT JOIN (
    SELECT
      reporter_profile.id,
      reporter_auth_user.email,
      CASE
        WHEN reporter_webhook.enabled IS TRUE THEN reporter_webhook.target_fingerprint
      END
    FROM public.profiles AS reporter_profile
    JOIN auth.users AS reporter_auth_user ON reporter_auth_user.id = reporter_profile.id
    LEFT JOIN public.social_webhooks AS reporter_webhook
      ON reporter_webhook.account_id = reporter_profile.id
    WHERE reporter_profile.is_active IS TRUE
      -- Submission Confirmation Social preserves main's exact auth Email match; mixed-case stored Emails do not match.
      AND reporter_auth_user.email = lower(btrim(p_reporter_email))
    LIMIT 1
  ) AS candidate(account_id, account_email, target_fingerprint)
    ON TRUE
  WHERE btrim(p_reporter_email) <> '';
$$;

REVOKE EXECUTE ON FUNCTION public.resolve_ticket_submission_confirmation_eligibility(TEXT) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.resolve_ticket_submission_confirmation_eligibility(TEXT) FROM anon, authenticated;
GRANT EXECUTE ON FUNCTION public.resolve_ticket_submission_confirmation_eligibility(TEXT) TO service_role;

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

    recipient_role := lower(btrim(coalesce(p_recipient_role, 'reporter')));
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

REVOKE EXECUTE ON FUNCTION public.enqueue_notification_delivery(UUID, TEXT, TEXT, TIMESTAMPTZ, TEXT, TEXT, TEXT, TEXT)
  FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.enqueue_notification_delivery(UUID, TEXT, TEXT, TIMESTAMPTZ, TEXT, TEXT, TEXT, TEXT)
  FROM anon, authenticated;

-- The defaulted replacement makes these exact old overloads ambiguous.
DROP FUNCTION IF EXISTS public.resolve_ticket_status_eligibility(UUID);
DROP FUNCTION IF EXISTS public.enqueue_notification_delivery(UUID, TEXT, TEXT, TIMESTAMPTZ, TEXT, TEXT);

CREATE OR REPLACE FUNCTION public.resolve_social_notification_target(
  p_target_fingerprint TEXT,
  p_event_type TEXT
)
RETURNS TEXT
LANGUAGE SQL
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT DISTINCT webhook.webhook_url
  FROM public.social_webhooks AS webhook
  JOIN public.profiles AS profile ON profile.id = webhook.account_id
  JOIN auth.users AS auth_user ON auth_user.id = profile.id
  WHERE webhook.target_fingerprint = lower(btrim(p_target_fingerprint))
    AND webhook.enabled IS TRUE
    AND profile.is_active IS TRUE
    AND EXISTS (
      SELECT 1
      FROM public.social_webhooks AS eligible_webhook
      JOIN public.profiles AS eligible_profile ON eligible_profile.id = eligible_webhook.account_id
      JOIN auth.users AS eligible_auth_user ON eligible_auth_user.id = eligible_profile.id
      WHERE eligible_webhook.target_fingerprint = lower(btrim(p_target_fingerprint))
        AND eligible_webhook.enabled IS TRUE
        AND eligible_profile.is_active IS TRUE
        AND public.notification_preference_enabled(
          eligible_auth_user.email,
          eligible_profile.user_role::TEXT,
          CASE
            WHEN p_event_type = 'new_ticket'::TEXT
              THEN CASE eligible_profile.user_role
                WHEN 'technician'::public.user_role THEN 'subscribed_new_ticket'
                ELSE 'all_ticket_status'
              END
            WHEN p_event_type = 'ticket_overdue'::TEXT THEN 'overdue'
            WHEN p_event_type = 'ticket_sla_extended'::TEXT THEN 'sla_extended'
            WHEN eligible_profile.user_role = 'technician'::public.user_role THEN 'assigned_ticket_status'
            WHEN eligible_profile.user_role = 'admin'::public.user_role THEN 'all_ticket_status'
            ELSE 'own_ticket_status'
          END,
          'discord'
        )
    );
$$;

REVOKE EXECUTE ON FUNCTION public.resolve_social_notification_target(TEXT, TEXT) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.resolve_social_notification_target(TEXT, TEXT) FROM anon, authenticated;
GRANT EXECUTE ON FUNCTION public.resolve_social_notification_target(TEXT, TEXT) TO service_role;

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
  eligible_recipient RECORD;
  kind_notified BOOLEAN;
  notified_recipient_ids UUID[] := ARRAY[]::UUID[];
  target_fingerprints TEXT[] := ARRAY[]::TEXT[];
BEGIN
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
      FROM public.resolve_ticket_status_eligibility(NEW.id, event_type)
    LOOP
      kind_notified := (
        (eligible_recipient.recipient_kind = 'reporter'::TEXT AND reporter_notified)
        OR (eligible_recipient.recipient_kind = 'technician'::TEXT AND technician_notified
          AND NOT (assignment_changed AND NEW.assigned_to IS NOT NULL))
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
