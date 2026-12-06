ALTER TABLE public.notification_log ADD COLUMN IF NOT EXISTS event_at TIMESTAMPTZ;

UPDATE public.notification_log
SET event_at = created_at
WHERE event_at IS NULL;

ALTER TABLE public.notification_log
  ALTER COLUMN event_at SET NOT NULL;

ALTER TABLE public.notifications
  ADD COLUMN IF NOT EXISTS event_key TEXT;

ALTER TABLE public.notifications
  DROP CONSTRAINT IF EXISTS notifications_event_type_check;

ALTER TABLE public.notifications
  ADD CONSTRAINT notifications_event_type_check
  CHECK (
    event_type IN (
      'new_ticket',
      'assigned',
      'pending',
      'in_progress',
      'completed',
      'closed',
      'cancelled',
      'ticket_overdue'
    )
  );

CREATE UNIQUE INDEX IF NOT EXISTS notifications_recipient_event_key_unique
  ON public.notifications (recipient_id, event_key)
  WHERE event_key IS NOT NULL;
