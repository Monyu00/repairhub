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
