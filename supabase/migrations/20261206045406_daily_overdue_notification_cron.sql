SELECT cron.schedule(
  'repairhub-overdue-ticket-notifications',
  '0 1 * * *',
  'SELECT public.notify_overdue_tickets()'
);
