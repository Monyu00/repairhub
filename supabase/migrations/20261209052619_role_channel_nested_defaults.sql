-- Once a recipient role has nested preferences, that role is authoritative:
-- a missing item/channel is disabled instead of resurrecting legacy defaults.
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
  role_preferences JSONB;
  legacy_status BOOLEAN;
  legacy_new_ticket BOOLEAN;
BEGIN
  SELECT
    prefs.notification_preferences -> p_recipient_role,
    pg_catalog.jsonb_extract_path_text(
      prefs.notification_preferences,
      p_recipient_role,
      p_preference_item,
      p_channel
    )
  INTO role_preferences, stored_preference
  FROM public.profiles AS prefs
  JOIN auth.users AS auth_user ON auth_user.id = prefs.id
  WHERE lower(btrim(auth_user.email)) = lower(btrim(p_recipient_email))
  LIMIT 1;

  IF stored_preference IS NOT NULL THEN
    RETURN stored_preference IS DISTINCT FROM 'false';
  END IF;

  IF role_preferences IS NOT NULL THEN
    RETURN FALSE;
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
