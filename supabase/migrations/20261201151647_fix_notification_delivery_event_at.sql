-- The social queue rewrite omitted created_at from the claimed delivery record.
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
    created_at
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
      'event_at', delivery_record.created_at
    ),
    timeout_milliseconds := 30000
  )
  INTO request_id;

  RETURN request_id;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.invoke_notification_delivery(UUID) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.invoke_notification_delivery(UUID) FROM anon, authenticated;
