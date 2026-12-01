-- Opportunity registry: scanner columns + scanner_runs. Idempotent. Review and apply manually.

alter table public.opportunities
  add column if not exists focus text,
  add column if not exists next_check_at timestamptz,
  add column if not exists check_fail_count int default 0,
  add column if not exists health text default 'ok';

do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'opportunities_focus_check') then
    alter table public.opportunities
      add constraint opportunities_focus_check check (focus in ('africa','ai','both'));
  end if;
  if not exists (select 1 from pg_constraint where conname = 'opportunities_health_check') then
    alter table public.opportunities
      add constraint opportunities_health_check check (health in ('ok','stale','unreachable','needs_review'));
  end if;
end $$;

create index if not exists opportunities_next_check_at_idx on public.opportunities (next_check_at);

create table if not exists public.scanner_runs (
  id bigserial primary key,
  job text,
  started_at timestamptz,
  finished_at timestamptz,
  ok boolean,
  counts jsonb,
  skipped_sources jsonb
);

-- RLS on, no policies: only the service role (which bypasses RLS) can access.
alter table public.scanner_runs enable row level security;

-- Backfill
update public.opportunities set focus = 'africa' where focus is null;
update public.opportunities set focus = 'both'
  where focus = 'africa' and title ~* '(\mAI\M|artificial intelligence|generative)';

update public.opportunities
  set next_check_at = coalesce(last_verified_at, now())
  where next_check_at is null
    and status in ('approved','pending','closed','expired','unverified','needs_enrichment');

update public.opportunities
  set check_fail_count = coalesce(verify_attempts, 0)
  where check_fail_count is null or check_fail_count = 0;
