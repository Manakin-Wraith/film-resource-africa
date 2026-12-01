# Opportunity Registry Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Split the scanner into discover and monitor jobs around the `opportunities` table, tag every entry `africa`/`ai`/`both`, and make the pipeline observable.

**Architecture:** New `scanner/` folder of ESM modules. Pure logic (scheduling, focus derivation, health, dedup) lives in `scanner/lib/` and is unit-tested offline with `node:test`. `discover.mjs` only inserts; `monitor.mjs` works rows whose `next_check_at <= now`; `report.mjs` emails weekly health. Existing `scan_opportunities.mjs` keeps working until Task 9, then is removed. Extraction is by moving existing functions, not rewriting them, to keep shipped fixes.

**Tech Stack:** Node ESM `.mjs`, `node:test`, Playwright, Supabase REST (service-role key from `.env.local` / Actions secrets), Resend, Claude API (`claude-sonnet-4-6` for extraction, `claude-haiku-4-5-20251001` for email extraction, as the scanner uses today), GitHub Actions.

**Spec:** `docs/superpowers/specs/2026-12-01-opportunity-registry-design.md`

## Global Constraints

- Production DB project `rcgynwcttgvqcnbyfhiz`. Schema changes are applied by the owner (Supabase Dashboard or the connected MCP, after explicit approval); the SQL file must be idempotent (`IF NOT EXISTS`).
- Code must run before the migration is applied: reads of new columns tolerate `undefined`, and writes of new columns are skipped when the migration flag check fails (Task 2 provides `hasRegistryColumns()`).
- Preserve: anti-invention rail, `EXCLUDE_DOMAINS`, human-keep lock (`review_locked_at`), roll-forward triggers, `cycle_history`, Africa-relevance gate, `_isActualOpportunity` gate.
- `--dry-run` writes nothing to Supabase and sends no email.
- News code, pages and data are out of scope and must not change.
- No production DB writes or workflow enabling without the owner's explicit go-ahead in that step.

## Review Focus

1. Human-locked entry (`review_locked_at` set) changes on its source page: monitor records the change for review but never overwrites locked fields.
2. Source is a PDF or unreachable for weeks: entry gets `health='unreachable'`/`needs_review` and backoff, never abandoned and never marked closed by mistake.
3. Deadline in the past with a rolling or recurring programme: monitor does not close it on date alone; follows `cycle_history`/reopen rules.
4. A generic AI grant that is not for film/media creators: classifier rejects it (AI-only must still be a film/media opportunity).
5. Gmail auth fails or a source errors: run is recorded in `scanner_runs.skipped_sources`, and the run is not reported as comprehensive.

---

### Task 1: Find out why the schedule stopped, and restore it

**Files:**
- Create: `.github/workflows/keepalive.yml`
- Modify: `.github/workflows/daily-scan.yml`

**Interfaces:**
- Produces: a weekly workflow that re-enables the other workflows; the health report (Task 8) is the backstop.

Facts already established: `gh workflow list --all` shows "FRA Opportunity Scanner — disabled_inactivity"; repo is public; last scheduled run 2026-10-04; last push 2026-11-03.

- [ ] **Step 1:** Run `gh run list --workflow=daily-scan.yml --limit 3` and `gh workflow view daily-scan.yml`; record last-run date and state in the PR description.
- [ ] **Step 2:** With the owner's go-ahead, run `gh workflow enable daily-scan.yml`, then `gh workflow run daily-scan.yml` and confirm the run succeeds. This writes to production (inserts pending rows), so ask first.
- [ ] **Step 3:** Create `keepalive.yml`: `schedule` weekly plus `workflow_dispatch`, `permissions: actions: write`, one step running `gh workflow enable` for each workflow file using `GH_TOKEN: ${{ github.token }}`.
- [ ] **Step 4:** Note in the PR that a scheduled keepalive in a public repo can itself be disabled by inactivity; the 48h job-missing alert in Task 8 is the backstop, and a Vercel-cron-to-`workflow_dispatch` trigger is the escalation if it recurs.
- [ ] **Step 5:** Commit `ci: keepalive for scheduled workflows`.

### Task 2: Migration and `scanner_runs`

**Files:**
- Create: `supabase/migrations/20261201_opportunity_registry.sql`
- Create: `scanner/lib/db.mjs`
- Test: `scanner/test/db.test.mjs`

**Interfaces:**
- Produces: `loadEnv(path = '.env.local'): Record<string,string>` (falls back to `process.env` when the file is absent, as in Actions); `createDb(env): { get(table, query), getAll(table, select), insert(table, row), update(table, id, patch) }` (REST, same behaviour as existing `supabaseGet/GetAll/Insert/Update` at `scan_opportunities.mjs:333-377`); `hasRegistryColumns(db): Promise<boolean>`; `recordRun(db, run: {job, startedAt, finishedAt, ok, counts, skippedSources}): Promise<void>`.

Migration contents (idempotent): `opportunities` gains `focus text check (focus in ('africa','ai','both'))`, `next_check_at timestamptz`, `check_fail_count int default 0`, `health text default 'ok' check (health in ('ok','stale','unreachable','needs_review'))`, index on `next_check_at`; new table `scanner_runs(id bigserial pk, job text, started_at timestamptz, finished_at timestamptz, ok boolean, counts jsonb, skipped_sources jsonb)`; RLS enabled with no public policies on `scanner_runs`. Backfill: `focus='africa'` for all rows, `'both'` where `title ~* '(\mAI\M|artificial intelligence|generative)'`; `next_check_at = coalesce(last_verified_at, now())` for statuses `approved`,`pending`,`closed`,`expired`,`unverified`,`needs_enrichment`; `check_fail_count = verify_attempts`.

- [ ] **Step 1:** Write failing tests: `loadEnv` returns `process.env` values when file missing; `hasRegistryColumns` returns `false` when the REST probe (`select=focus&limit=1`) returns a 400 "column does not exist" body and `true` on 200 (inject `fetch`).
- [ ] **Step 2:** Run `node --test scanner/test/db.test.mjs`; expect FAIL (module missing).
- [ ] **Step 3:** Implement `scanner/lib/db.mjs`, moving the Supabase helper code from the monolith; all functions take an injected `fetchImpl` defaulting to `fetch`.
- [ ] **Step 4:** Run the tests; expect PASS.
- [ ] **Step 5:** Write the migration file. Owner reviews and applies it (Dashboard or MCP with approval). Verify afterwards with `select count(*) from opportunities where focus is null` returning 0.
- [ ] **Step 6:** Commit `feat(scanner): registry migration and db helpers`.

### Task 3: Pure scheduling, health and focus logic

**Files:**
- Create: `scanner/lib/schedule.mjs`, `scanner/lib/focus.mjs`
- Test: `scanner/test/schedule.test.mjs`, `scanner/test/focus.test.mjs`

**Interfaces:**
- Produces:
  - `nextCheckAt(opp, now = new Date()): string` (ISO): deadline within 30 days → `now+7d`; deadline >30 days → `now+30d`; past/none → `now+30d` (same cadence as `verifyBucket`, `scan_opportunities.mjs:1477`).
  - `nextCheckAfterFailure(failCount: number, now = new Date()): string`: `now + min(2^failCount, 14)` days.
  - `selectDue(rows, now, limit): row[]`: rows with `next_check_at <= now` or null, statuses `approved|pending|closed|expired|unverified|needs_enrichment`, non-PDF http(s) `"Apply:"` URL; ordered closing-soon first, then oldest `last_verified_at`.
  - `computeHealth(opp, now): 'ok'|'stale'|'unreachable'|'needs_review'`: `needs_review` if `review_reason`; `unreachable` if `check_fail_count >= 3`; `stale` if `last_verified_at` older than 2× its cadence; else `ok`.
  - `deriveFocus({ africa, ai }): 'africa'|'ai'|'both'|null` (null = reject).

- [ ] **Step 1:** Write failing tests with fixed `now`: closing in 10 days → +7d; far deadline → +30d; no deadline → +30d; failure counts 0,1,2,3,4,5 → 1,2,4,8,14,14 days (assert exact days); `selectDue` skips PDFs and not-yet-due rows and orders closing-soon first; `computeHealth` returns each of the four values; `deriveFocus` truth table including `{false,false} → null`.
- [ ] **Step 2:** Run `node --test scanner/test/`; expect FAIL.
- [ ] **Step 3:** Implement the functions; no I/O in these modules.
- [ ] **Step 4:** Run; expect PASS.
- [ ] **Step 5:** Commit `feat(scanner): scheduling, health and focus logic`.

### Task 4: Extract shared helpers from the monolith

**Files:**
- Create: `scanner/lib/dedup.mjs`, `scanner/lib/extract.mjs`, `scanner/lib/config.mjs`
- Modify: `scan_opportunities.mjs` (import from the new modules; remove the moved bodies)
- Test: `scanner/test/dedup.test.mjs`, `scanner/test/extract.test.mjs`

**Interfaces:**
- Produces: from `dedup.mjs`: `isDuplicate(title, existingSet)`, `isJunkTitle(title)`, `hasOpportunitySignal(title, snippet)`, `stripSiteSuffix`, `normalizeUrl`; from `extract.mjs`: `parseDeadlineToDate(text, now)`, `regexExtractFields(pageText)`, `isNewsArticleUrl(url)`, `isExcludedDomain(url)`; from `config.mjs`: `loadScannerConfig(path)`. Signatures and behaviour unchanged from `scan_opportunities.mjs` lines 162–200, 379–640, 658–815, 1425–1455.

- [ ] **Step 1:** Write characterisation tests first, using real inputs: duplicate titles with site suffixes, junk titles (`JUNK_TITLE_PATTERNS`), `parseDeadlineToDate('15 March 2027')`, a PDF URL, an excluded domain, an article-style slug URL.
- [ ] **Step 2:** Run; expect FAIL (modules missing).
- [ ] **Step 3:** Move the functions and constants verbatim; replace module-level `process.argv`/`process.cwd()` reads with parameters. Update the monolith to import them.
- [ ] **Step 4:** Run `node --test scanner/test/` and `node --check scan_opportunities.mjs`; expect PASS and no syntax errors. Run `node scan_opportunities.mjs --dry-run --news-only` once and confirm it still starts and exits cleanly (no DB writes).
- [ ] **Step 5:** Commit `refactor(scanner): extract shared helpers`.

### Task 5: Classifier and discovery job

**Files:**
- Create: `scanner/lib/classify.mjs`, `scanner/discover.mjs`
- Modify: `scanner_config.json` (add AI sources)
- Test: `scanner/test/classify.test.mjs`

**Interfaces:**
- Consumes: `deriveFocus`, `isDuplicate`, `isJunkTitle`, `hasOpportunitySignal`, `createDb`, `recordRun`.
- Produces: `classifyCandidate({ title, snippet, pageText, url }, { callClaude }): Promise<{ isOpportunity: boolean, africa: boolean, ai: boolean, focus: 'africa'|'ai'|'both'|null, fields: object }>`. `callClaude(prompt): Promise<string>` is injected so tests need no network. `discover.mjs` flags: `--dry-run`, `--limit=<n>`.

`scanner_config.json` additions: an `ai` group under `relevance_keywords` (e.g. "AI filmmaking", "generative video", "AI in film", "creative technology"), AI queries in `web_search.queries` (e.g. "AI film fund 2027 open call", "generative AI filmmaker fellowship Africa"), and AI org pages. Existing `africa` entries unchanged.

- [ ] **Step 1:** Write failing tests with a fake `callClaude`: (a) African film grant → `focus 'africa'`; (b) AI-film lab open globally → `'ai'`; (c) AI programme for African creators → `'both'`; (d) generic AI startup grant (not film/media) → `isOpportunity` false or `focus null`; (e) model returns `is_actual_opportunity:false` → rejected (guards the old falsy-merge bug); (f) malformed JSON → rejected, not thrown.
- [ ] **Step 2:** Run; expect FAIL.
- [ ] **Step 3:** Implement `classifyCandidate` (structured JSON prompt reusing the extraction fields of `claudeEnrichFields`, `scan_opportunities.mjs:869`). Treat `false` as a real value.
- [ ] **Step 4:** Implement `discover.mjs`: move RSS/Gmail/web-search/org-page collection (opportunity branches only) from `main()`; for each candidate run dedup → relevance gate → `classifyCandidate`; insert as `pending` with `focus`, `next_check_at = now` (only when `hasRegistryColumns`); collect skipped sources (e.g. Gmail auth error) into the run record; write `recordRun`. `--dry-run` skips all writes and email.
- [ ] **Step 5:** Run tests; then `node scanner/discover.mjs --dry-run --limit=10` and compare each printed candidate to its live source page for closed calls and past deadlines (AGENTS.md rule). Record findings in the PR.
- [ ] **Step 6:** Commit `feat(scanner): discovery job with focus classifier and AI sources`.

### Task 6: Monitor job

**Files:**
- Create: `scanner/monitor.mjs`
- Modify: `scanner/lib/extract.mjs` (move re-verify page-compare logic from `reverifyOpportunities`, `scan_opportunities.mjs:2083-2225`)
- Test: `scanner/test/monitor.test.mjs`

**Interfaces:**
- Consumes: `selectDue`, `nextCheckAt`, `nextCheckAfterFailure`, `computeHealth`, `createDb`, `recordRun`.
- Produces: `processOpportunity(opp, { fetchPage, now }): Promise<{ patch: object, outcome: 'unchanged'|'changed'|'reopened'|'closed'|'failed'|'flagged' }>` (pure given injected `fetchPage`); CLI `node scanner/monitor.mjs [--dry-run] [--ids=1,2] [--budget-minutes=20]`.

Behaviour: no fixed 40 cap; process due rows until the time budget runs out. On success set `last_verified_at`, `check_fail_count=0`, `next_check_at=nextCheckAt(...)`, `health` from `computeHealth`; on failure increment `check_fail_count`, set `next_check_at=nextCheckAfterFailure(...)`; PDFs go to `needs_review` with a 30-day recheck; locked rows (`review_locked_at`) only get `review_reason` and `health='needs_review'`, no field overwrites. Reuse existing reopen/shift/close logic and `addCycle`.

- [ ] **Step 1:** Write failing tests with a fake `fetchPage`: unchanged hash → `last_verified_at` bumped, +30d; changed deadline → `deadline_date` updated and cycle appended; fetch error 1st time → fail count 1, next check +2d, `health` stays `ok`; 3rd failure → `health 'unreachable'`; locked row with changed page → patch contains only `review_reason`/`health`; PDF URL → `needs_review`, never closed; past deadline plus a "now open" signal → `reopened`.
- [ ] **Step 2:** Run; expect FAIL.
- [ ] **Step 3:** Implement `processOpportunity` and the CLI loop; only the loop touches Supabase/Playwright.
- [ ] **Step 4:** Run tests; then `node scanner/monitor.mjs --dry-run --ids=<three approved ids>` and compare output to the live pages.
- [ ] **Step 5:** Commit `feat(scanner): queue-driven monitor job`.

### Task 7: Health report

**Files:**
- Create: `scanner/report.mjs`, `scanner/lib/health.mjs`
- Test: `scanner/test/health.test.mjs`

**Interfaces:**
- Produces: `buildHealthSummary({ opportunities, runs, now }): { byHealth, byFocus, overdue: row[], reopened: row[], lastRunByJob, jobsMissing: string[] }` (`jobsMissing` = jobs with no successful run in 48h); `renderHealthEmail(summary): { subject, html }`; CLI `node scanner/report.mjs [--dry-run]` (dry-run prints, sends nothing).

- [ ] **Step 1:** Write failing tests: no run in 48h → job listed in `jobsMissing`; an `unreachable` entry appears in counts; empty tables produce a valid summary.
- [ ] **Step 2:** Run; expect FAIL.
- [ ] **Step 3:** Implement; send via Resend using the same sender and admin address the scanner's admin email uses today.
- [ ] **Step 4:** Run tests; run `node scanner/report.mjs --dry-run` and sanity-check numbers against `select health, count(*) from opportunities group by 1`.
- [ ] **Step 5:** Commit `feat(scanner): weekly health report`.

### Task 8: Workflows

**Files:**
- Create: `.github/workflows/discover.yml`, `monitor.yml`, `report.yml`
- Modify: `package.json` (`"test:scanner": "node --test scanner/test/"`)
- Modify: `.github/workflows/daily-scan.yml` (switch to `node scanner/discover.mjs`; keep news path running via the old script until the owner decides on news)

**Interfaces:**
- Consumes: the three CLIs. Secrets as in the current `daily-scan.yml`. Cron: discover `0 6,18 * * *`, monitor `0 */6 * * *`, report `0 7 * * 1`. Each also has `workflow_dispatch`. Each uploads its log artifact.

- [ ] **Step 1:** Create the workflows modelled on `daily-scan.yml` (Node 20, `npm ci`, Playwright chromium for discover/monitor only, `timeout-minutes` set to the job budget plus margin).
- [ ] **Step 2:** Add a `test` step (`npm run test:scanner`) before each job so a broken change fails before touching production.
- [ ] **Step 3:** Validate YAML with `gh workflow list` after push; trigger each with `workflow_dispatch` in `--dry-run` mode first (add a `dry_run` boolean input), then once live with the owner's go-ahead.
- [ ] **Step 4:** Commit `ci: discover, monitor and report workflows`.

### Task 9: Cleanup and docs

**Files:**
- Move/delete: root one-offs (`insert_*`, `fix_*`, `check_*`, old `*_preview_*.html`, `enrich_run_*.log`, ad-hoc `.sql`) to `archive/` or delete after listing them for the owner
- Delete: `scan_opportunities.mjs` once news handling is decided
- Modify: `CLAUDE.md`, `AGENTS.md`, `README.md`

- [ ] **Step 1:** Produce a table of every root script/file with one of: keep, archive, delete, plus why; get the owner's approval before moving or deleting anything.
- [ ] **Step 2:** Apply the approved moves; run `node --check` on kept scripts and `node --test scanner/test/ enrich_spotlight_batch.test.mjs send_weekly_newsletter.test.mjs`; expect all pass.
- [ ] **Step 3:** Update `CLAUDE.md`/`AGENTS.md` with the new commands (`discover`, `monitor`, `report`, `npm run test:scanner`) and remove stale scanner instructions.
- [ ] **Step 4:** Commit `chore: archive one-off scripts and update docs`.

### Task 10 (optional, last): Focus filter on the site

**Files:**
- Modify: `src/app/actions.ts`, the opportunities list client component

- [ ] **Step 1:** Add `focus` to the opportunities queries (keep selects narrow, per the Disk-IO work) and a `Africa | AI | All` chip filter using `FilterChip` from `src/components/ui/`.
- [ ] **Step 2:** `npm run lint` and `npx tsc --noEmit`; check the page in a browser.
- [ ] **Step 3:** Commit `feat: focus filter on opportunities`.
