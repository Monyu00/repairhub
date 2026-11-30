-- Reporter contact fields are optional; notification triggers skip empty emails.
ALTER TABLE public.tickets
  ALTER COLUMN reporter_email DROP NOT NULL;
