CREATE OR REPLACE FUNCTION public.notify_ticket_event(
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
  v_target_fingerprints TEXT[] := ARRAY[]::TEXT[];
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
        CASE candidate.user_role
          WHEN 'technician'::public.user_role THEN 'subscribed_new_ticket'
          ELSE 'all_ticket_status'
        END AS preference_item,
        'new_ticket'::TEXT AS emit_event_type,
        candidate.account_not_actor
          AND candidate.account_not_reporter
          AND candidate.account_email <> ''
          AND public.notification_preference_enabled(
            candidate.account_email, candidate.user_role::TEXT,
            CASE candidate.user_role
              WHEN 'technician'::public.user_role THEN 'subscribed_new_ticket'
              ELSE 'all_ticket_status'
            END,
            'in_app'
          ) AS emit_in_app,
        candidate.account_not_actor
          AND candidate.account_not_reporter
          AND candidate.account_email <> ''
          AND public.notification_preference_enabled(
            candidate.account_email, candidate.user_role::TEXT,
            CASE candidate.user_role
              WHEN 'technician'::public.user_role THEN 'subscribed_new_ticket'
              ELSE 'all_ticket_status'
            END,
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
              CASE profile.user_role
                WHEN 'technician'::public.user_role THEN 'subscribed_new_ticket'
                ELSE 'all_ticket_status'
              END,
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

      UNION ALL

      SELECT
        reporter.account_id,
        'reporter'::TEXT,
        reporter.account_email,
        btrim(ticket.reporter_email),
        'own_ticket_status'::TEXT,
        'report_submitted'::TEXT,
        FALSE,
        btrim(ticket.reporter_email) <> ''
          AND public.notification_preference_enabled(
            ticket.reporter_email, 'reporter', 'own_ticket_status', 'email'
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
                auth_user.email, 'reporter', 'own_ticket_status', 'discord'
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

      UNION ALL

      SELECT
        assigned.account_id,
        'technician'::TEXT,
        assigned.account_email,
        assigned.account_email,
        'assigned_ticket_status'::TEXT,
        p_event_type,
        v_actor_id IS DISTINCT FROM assigned.account_id
          AND assigned.account_email <> ''
          AND public.notification_preference_enabled(
            assigned.account_email, 'technician', 'assigned_ticket_status', 'in_app'
          ),
        v_actor_id IS DISTINCT FROM assigned.account_id
          AND assigned.account_email <> ''
          AND public.notification_preference_enabled(
            assigned.account_email, 'technician', 'assigned_ticket_status', 'email'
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
              auth_user.email, 'technician', 'assigned_ticket_status', 'discord'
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
        status_recipient.recipient_kind,
        status_recipient.account_email,
        status_recipient.recipient_email,
        status_recipient.preference_item,
        p_event_type,
        status_recipient.emit_in_app
          AND NOT (
            status_recipient.recipient_kind = 'technician'
            AND v_assignment_changed
            AND v_actor_id IS DISTINCT FROM status_recipient.recipient_id
          ),
        status_recipient.emit_email
          AND NOT (
            status_recipient.recipient_kind = 'technician'
            AND v_assignment_changed
            AND v_actor_id IS DISTINCT FROM status_recipient.recipient_id
          ),
        status_recipient.emit_social
          AND NOT (
            status_recipient.recipient_kind = 'technician'
            AND v_assignment_changed
            AND v_actor_id IS DISTINCT FROM status_recipient.recipient_id
          ),
        status_recipient.target_fingerprint
      FROM (
        SELECT
          reporter_profile.id AS recipient_id,
          'reporter'::TEXT AS recipient_kind,
          reporter_profile.email AS account_email,
          btrim(ticket.reporter_email) AS recipient_email,
          'own_ticket_status'::TEXT AS preference_item,
          reporter_profile.id IS NOT NULL
            AND btrim(reporter_profile.email) <> ''
            AND public.notification_preference_enabled(
              ticket.reporter_email, 'reporter', 'own_ticket_status', 'in_app'
            ) AS emit_in_app,
          btrim(ticket.reporter_email) <> ''
            AND public.notification_preference_enabled(
              ticket.reporter_email, 'reporter', 'own_ticket_status', 'email'
            ) AS emit_email,
          reporter_profile.id IS NOT NULL
            AND reporter_webhook.target_fingerprint IS NOT NULL
            AND public.notification_preference_enabled(
              ticket.reporter_email, 'reporter', 'own_ticket_status', 'discord'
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
          'assigned_ticket_status'::TEXT,
          TRUE,
          btrim(assigned_auth_user.email) <> ''
            AND public.notification_preference_enabled(
              assigned_auth_user.email, 'technician', 'assigned_ticket_status', 'in_app'
            ),
          btrim(assigned_auth_user.email) <> ''
            AND public.notification_preference_enabled(
              assigned_auth_user.email, 'technician', 'assigned_ticket_status', 'email'
            ),
          assigned_webhook.target_fingerprint IS NOT NULL
            AND public.notification_preference_enabled(
              assigned_auth_user.email, 'technician', 'assigned_ticket_status', 'discord'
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
          CASE p_event_type
            WHEN 'ticket_overdue'::TEXT THEN 'overdue'
            WHEN 'ticket_sla_extended'::TEXT THEN 'sla_extended'
            ELSE 'all_ticket_status'
          END,
          btrim(admin.email) <> ''
            AND public.notification_preference_enabled(
              admin.email,
              'admin',
              CASE p_event_type
                WHEN 'ticket_overdue'::TEXT THEN 'overdue'
                WHEN 'ticket_sla_extended'::TEXT THEN 'sla_extended'
                ELSE 'all_ticket_status'
              END,
              'in_app'
            ),
          btrim(admin.email) <> ''
            AND public.notification_preference_enabled(
              admin.email,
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
              admin.email,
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
        recipient_id, recipient_kind, account_email, recipient_email,
        preference_item, emit_in_app, emit_email, emit_social, target_fingerprint
      )
      WHERE p_event_type IN (
        'pending', 'in_progress', 'completed', 'closed', 'cancelled',
        'ticket_overdue', 'ticket_sla_extended'
      )
      AND NOT (
        p_event_type IN ('ticket_overdue', 'ticket_sla_extended')
        AND status_recipient.recipient_kind <> 'admin'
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
          v_recipient.preference_item
        );
      END IF;

      IF v_recipient.emit_social
        AND v_recipient.target_fingerprint IS NOT NULL
        AND NOT (v_recipient.target_fingerprint = ANY (v_target_fingerprints)) THEN
        v_target_fingerprints := v_target_fingerprints || v_recipient.target_fingerprint;

        PERFORM public.enqueue_notification_delivery(
          p_ticket_id,
          v_recipient.emit_event_type,
          NULL,
          p_event_at,
          'social',
          v_recipient.target_fingerprint,
          v_recipient.recipient_role,
          v_recipient.preference_item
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

REVOKE EXECUTE ON FUNCTION public.notify_ticket_event(
  UUID, TEXT, TIMESTAMPTZ, UUID, BOOLEAN
) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.notify_ticket_event(
  UUID, TEXT, TIMESTAMPTZ, UUID, BOOLEAN
) FROM anon, authenticated;
GRANT EXECUTE ON FUNCTION public.notify_ticket_event(
  UUID, TEXT, TIMESTAMPTZ, UUID, BOOLEAN
) TO service_role;
