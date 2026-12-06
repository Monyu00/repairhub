CREATE TABLE public.ticket_overdue_state (
  ticket_id UUID PRIMARY KEY REFERENCES public.tickets ON DELETE CASCADE,
  status_entered_at TIMESTAMPTZ NOT NULL,
  sla_extension_deadline DATE,
  sla_extension_reason TEXT,
  sla_extension_handler TEXT,
  sla_extension_updated_at TIMESTAMPTZ,
  CONSTRAINT ticket_overdue_state_extension_complete CHECK (
    (
      sla_extension_deadline IS NULL
      AND sla_extension_reason IS NULL
      AND sla_extension_handler IS NULL
      AND sla_extension_updated_at IS NULL
    )
    OR (
      sla_extension_deadline IS NOT NULL
      AND btrim(sla_extension_reason) <> ''
      AND btrim(sla_extension_handler) <> ''
      AND sla_extension_updated_at IS NOT NULL
    )
  )
);

ALTER TABLE public.ticket_overdue_state ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Allow active staff to read ticket overdue state"
  ON public.ticket_overdue_state
  FOR SELECT
  TO authenticated
  USING (
    EXISTS (
      SELECT 1
      FROM public.profiles
      WHERE id = (SELECT auth.uid())
        AND user_role IN ('admin'::public.user_role, 'technician'::public.user_role)
        AND is_active IS TRUE
    )
  );

REVOKE ALL ON public.ticket_overdue_state FROM PUBLIC;
REVOKE ALL ON public.ticket_overdue_state FROM anon, authenticated;
GRANT SELECT ON public.ticket_overdue_state TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.maintain_ticket_overdue_state()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    INSERT INTO public.ticket_overdue_state (ticket_id, status_entered_at)
    VALUES (NEW.id, COALESCE(NEW.created_at, pg_catalog.now()))
    ON CONFLICT (ticket_id) DO NOTHING;
  ELSE
    IF OLD.status IN ('pending'::public.ticket_status, 'in_progress'::public.ticket_status)
      AND NEW.status IN ('pending'::public.ticket_status, 'in_progress'::public.ticket_status) THEN
      INSERT INTO public.ticket_overdue_state (ticket_id, status_entered_at)
      VALUES (NEW.id, pg_catalog.now())
      ON CONFLICT (ticket_id) DO UPDATE
        SET status_entered_at = EXCLUDED.status_entered_at;
    ELSE
      INSERT INTO public.ticket_overdue_state (ticket_id, status_entered_at)
      VALUES (NEW.id, pg_catalog.now())
      ON CONFLICT (ticket_id) DO UPDATE
        SET status_entered_at = EXCLUDED.status_entered_at,
          sla_extension_deadline = NULL,
          sla_extension_reason = NULL,
          sla_extension_handler = NULL,
          sla_extension_updated_at = NULL;
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.maintain_ticket_overdue_state() FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.maintain_ticket_overdue_state() FROM anon, authenticated;

DROP TRIGGER IF EXISTS maintain_ticket_overdue_state_on_insert ON public.tickets;
DROP TRIGGER IF EXISTS maintain_ticket_overdue_state_on_status_change ON public.tickets;

CREATE TRIGGER maintain_ticket_overdue_state_on_insert
  AFTER INSERT ON public.tickets
  FOR EACH ROW
  EXECUTE FUNCTION public.maintain_ticket_overdue_state();

CREATE TRIGGER maintain_ticket_overdue_state_on_status_change
  AFTER UPDATE OF status
  ON public.tickets
  FOR EACH ROW
  WHEN (OLD.status IS DISTINCT FROM NEW.status)
  EXECUTE FUNCTION public.maintain_ticket_overdue_state();

INSERT INTO public.ticket_overdue_state (ticket_id, status_entered_at)
SELECT id, updated_at
FROM public.tickets
WHERE status IN ('pending'::public.ticket_status, 'in_progress'::public.ticket_status)
ON CONFLICT (ticket_id) DO UPDATE
  SET status_entered_at = EXCLUDED.status_entered_at;
