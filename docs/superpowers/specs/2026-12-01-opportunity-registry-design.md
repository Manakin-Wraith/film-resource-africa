# Opportunity Registry — design

Date: 2026-12-01 · Status: draft for approval

## Intent and why

FRA's goal is a comprehensive, current directory of opportunities (grants, funds, labs, festivals, fellowships, calls) for **African filmmakers** and for **AI-in-film/media**. News is no longer a focus of the scanner.

Today `scan_opportunities.mjs` (2.8k lines) does discovery, insertion, Playwright enrichment and re-verification in one pass. Past defects (junk inserts, dropped relevance gate, sealed rows) and a likely silent stop (last scheduled run on GitHub: 2026-10-04; cause not yet confirmed) show the pipeline is hard to trust and hard to see into. The owner wants the model: **find new opportunities → add to a list → the list is scanned and monitored for updates**.

## Goals

1. Discovery only adds entries to the registry (the existing `opportunities` table); it never blocks monitoring.
2. Every entry is monitored on its own schedule and its changes are recorded (deadline, status, eligibility, reopen cycles).
3. Every entry has a **focus tag**: `africa`, `ai`, or `both`. Entries that are neither are rejected at discovery.
4. The pipeline is observable: a health report makes a stopped or degraded pipeline obvious within days.
5. The scanner lives in a `scanner/` folder with shared helpers; the root-level script clutter is cleaned up.

## Non-goals

- News ingestion/enrichment (left as-is, not extended; kept working, not refactored).
- Moving scraping off GitHub Actions (Playwright needs it).
- Redesigning the public site UI beyond exposing the focus filter (optional, last).
- PDF body parsing (flagged for human review instead; possible later).

## Anti-goals (failure even if it "works")

- Inserting non-opportunities (articles about funds, regulatory pages) or invented fields.
- Overwriting human edits: existing human-keep lock and `review_locked_at` behaviour must be preserved.
- Entries silently abandoned after repeated failures.
- Reporting "success" when sources were skipped (e.g. Gmail auth failure).

## Constraints

- Keep fixes already shipped: anti-invention rail, exclude domains, human-keep lock, roll-forward triggers, cycle_history, Africa-relevance gate.
- Runs on GitHub Actions + Supabase (service-role key); `.env.local` locally.
- Production schema changes are applied by the user (Dashboard/SQL); the migration must be a reviewable SQL file in `supabase/migrations/`, idempotent, and the code must tolerate it not yet being applied during rollout.
- `--dry-run` must remain truly side-effect-free on Supabase and email (logo downloads aside — to be fixed or documented).

## Approaches considered

1. **Tidy in place:** split the file into modules/flags, keep date-computed verify buckets. Smallest, but keeps the 40/run cap, give-up-after-5, and no first-class monitoring.
2. **Registry + job queue (chosen):** discovery enqueues; a monitor job works per-entry `next_check_at`. Monitoring is first-class and observable; keeps existing fixes.
3. **Rebuild from scratch:** cleanest on paper, discards shipped fixes, slowest and riskiest.

The owner chose approach 2.

## Design

### Data model (one migration on `opportunities`)

| Column | Purpose |
|---|---|
| `focus` text check in (`africa`,`ai`,`both`) | The tag. Backfilled for existing rows. |
| `next_check_at` timestamptz | When the monitor should next check this entry. Index on it. |
| `check_fail_count` int | Consecutive failures; drives backoff (replaces give-up-after-5). |
| `health` text (`ok`,`stale`,`unreachable`,`needs_review`) | Entry health, shown in the health report. |

Existing columns reused: `last_verified_at`, `content_hash`, `deadline_date`, `cycle_history`, `review_reason`, `review_locked_at`, `status`. Existing `verify_attempts` is superseded by `check_fail_count` (kept until cleanup).

New table `scanner_runs` (job, started_at, finished_at, ok, counts jsonb, skipped_sources jsonb) so each job writes an auditable record; the health report reads it.

### Jobs

- **Discover** (2×/day, existing cron times): Gmail, web search, org pages (RSS stays on the news path) → dedup → relevance gate → classifier assigns `focus` or rejects → insert as `pending` with `next_check_at = now` → quick enrichment. Writes a `scanner_runs` row including skipped sources.
- **Monitor** (more often, e.g. every 6h, small batches): selects `next_check_at <= now` ordered by urgency, re-fetches, updates fields/`content_hash`/`cycle_history`, sets the next `next_check_at` from the current cadence rules (≤30 days to deadline: weekly; >30 days: monthly; past/none: monthly reopen check). Failures back off exponentially up to a ceiling and set `health = unreachable`; they are never abandoned. No fixed per-run cap beyond a time budget.
- **Health report** (weekly email to admin): counts by `health` and `focus`, entries not checked within SLA, new/reopened/closed this week, last successful run per job, skipped sources, and an alert if a job has not run in 48h.

Each job is its own GitHub Actions workflow with a keep-alive so schedules are not auto-disabled by repo inactivity.

### Focus classification

One structured Claude call per candidate returns `is_opportunity`, `africa_relevant`, `ai_relevant`, plus the existing extracted fields. `focus` is derived: both true → `both`; one true → that one; neither → reject. `scanner_config.json` gains AI queries/org pages/keywords alongside the Africa ones. AI-only entries must still be opportunities for film/media creators (not generic AI grants).

### Code layout

`scanner/` with `discover.mjs`, `monitor.mjs`, `report.mjs` and `lib/` (supabase client + env loading, dedup, relevance/classify, extract/enrich, schedule, fetch). `scan_opportunities.mjs` becomes a thin shim that forwards to the new jobs until workflows are switched, then is removed. Root one-offs (`insert_*`, `fix_*`, old previews/logs, ad-hoc `.sql`) move to `archive/` or are deleted after review.

## Parts the owner decided

- Focus: Africa, AI, or both; every entry is tagged (owner: "C, tag each one").
- Discovery adds to a list; the list is scanned and monitored (owner's model).
- Approach 2.

## Left to the builder (my calls, flag if wrong)

- Exact cadence/backoff numbers and the monitor schedule (every 6h).
- Whether to expose a focus filter on the public site (proposed last, small).
- Naming of columns and the `scanner_runs` table.
- First step is diagnosing why scheduled runs stopped after 2026-10-04 and fixing it, independent of the refactor.

## Build order

1. Diagnose/restore the schedule; commit or park the pending uncommitted scanner and newsletter changes (owner decides).
2. Migration + `scanner_runs`; backfill `focus` and `next_check_at`.
3. Extract `lib/` and move verify logic into `monitor.mjs`, with tests for scheduling, dedup and focus derivation (offline, mocked network).
4. `discover.mjs` with the classifier and AI sources.
5. `report.mjs` and workflows (with keep-alive).
6. Live dry-run checks against real source pages; compare results to the page content.
7. Cleanup of root scripts; update CLAUDE.md/AGENTS.md.
