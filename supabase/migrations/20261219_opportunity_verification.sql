-- Evidence recorded by scanner/verify.mjs for the review screen. Idempotent.
-- Apply by hand in the Supabase SQL editor.
alter table public.opportunities add column if not exists verification jsonb;
