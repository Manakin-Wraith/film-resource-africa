# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## What this is

Film Resource Africa (FRA): a Next.js 16 (App Router, React 19, Tailwind 4) directory of film opportunities, news, and industry listings for African creators, backed by Supabase and deployed on Vercel. It also contains **AFX**, a paid finance marketplace layer (producers, funders, staff vetting) living under `src/app/afx`. Strategy docs: `docs/roadmap.md`, `docs/afx/`.

## Commands

```bash
npm run dev          # next dev --turbopack
npm run build
npm run lint         # eslint
npx tsc --noEmit     # typecheck (no script defined)
```

There is no test runner for the Next app. The only tests are node:test files for root-level scripts (need Playwright/Chromium, no network/DB):

```bash
node --test enrich_spotlight_batch.test.mjs
node --test send_weekly_newsletter.test.mjs
node --test enrich_spotlight_batch.test.mjs --test-name-pattern="<name>"   # single test
node --check <script>.mjs                                                   # syntax check a script
npm run test:scanner                                                        # scanner/ tests (node --test "scanner/test/**/*.test.mjs"; glob form needed on Node 24)
node scanner/discover.mjs [--dry-run] [--limit=n]                           # find new opportunities
node scanner/monitor.mjs [--dry-run] [--ids=1,2,3] [--budget-minutes=20]    # re-check due registry rows
node scanner/report.mjs [--dry-run]                                         # weekly scanner health report
```

Required env (`.env.local`, gitignored): `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `RESEND_API_KEY`, `NEXT_PUBLIC_SITE_URL`. Scripts also use `ANTHROPIC_API_KEY`, Gmail OAuth vars, and `VAULT_GITHUB_*` (see `.github/workflows/daily-scan.yml`).

## Architecture

**Two halves share one repo and one Supabase project:**

1. **Web app** (`src/`) — import alias `@/*` → `src/*`.
   - `src/app/actions.ts` is the large central file of server actions and Supabase queries (opportunities, news, partners, members, projects). Check it before adding new data access.
   - `src/lib/supabase/server.ts` (cookie-based SSR client, `getSessionUser`) and `client.ts`. `src/middleware.ts` only refreshes the session when an `sb-*` cookie exists, deliberately skipping anonymous traffic to save Supabase Auth calls. Recent work has focused on cutting Supabase Disk IO (ISR, slimmer queries, logos in Storage), so keep public pages cacheable and queries narrow.
   - Page areas: public directory/opportunities/news/spotlight, `members` + `m/[username]` (member profiles), `projects` + `p/[token]`, `admin` (auth-gated), `assess` (PRS assessments, `src/lib/prs`), `rebate-calculator` (`src/lib/rebate`), and `afx/{producer,marketplace,staff,login}` with its own layout/CSS and `src/lib/afx`. `api/payfast/itn` handles PayFast payment notifications (see `docs/payfast-itn-incidents.md`).
   - UI primitives are in `src/components/ui/`; colorways in `src/lib/colorways.ts`. The design direction is the warm editorial system in `fra-redesign-v2*.html` (ochre/Fraunces).
   - Schema changes are SQL files: `supabase/migrations/` (AFX) and many ad-hoc `*.sql` at the repo root. AFX production DB migrations are applied manually by the user via the Supabase Dashboard, not through MCP.

2. **Content/email pipeline** — the opportunity scanner in `scanner/` plus ~50 standalone `.mjs` scripts at the repo root run with `node`, using the service-role key directly (not the Next app):
   - **Opportunity registry** (`scanner/`): the `opportunities` table is the registry. Columns `focus` (`africa`|`ai`|`both`), `next_check_at`, `check_fail_count`, `health` (`ok`|`stale`|`unreachable`|`needs_review`); runs are logged in `scanner_runs`. Migration `supabase/migrations/20261201_opportunity_registry.sql` is already applied in prod. `discover.mjs` inserts new candidates as `pending` for admin review; `monitor.mjs` works due rows by `next_check_at`; `report.mjs` sends the weekly health report. Helpers in `scanner/lib/`, tests in `scanner/test/`. Design: `docs/superpowers/specs/2026-12-01-opportunity-registry-design.md`.
   - Workflows (`.github/workflows/`): `discover.yml` (06:00 and 18:00 UTC), `monitor.yml` (every 6h at :20), `report.yml` (Mondays 07:00 UTC), `keepalive.yml` (Mondays 05:00 UTC, re-enables scheduled workflows), `daily-scan.yml` (06:30 and 18:30 UTC, news path only).
   - `scan_opportunities.mjs`: legacy monolith, now only the news path (`--news-only --enrich`, run by `daily-scan.yml`). Flags: `--dry-run`, `--news-only`, `--enrich`. It exits 1 without `--news-only` or `--dry-run` unless `--allow-opportunity-writes` is passed (deliberate manual use only). Opportunity discovery moved to `scanner/discover.mjs`.
   - **Web search** in `discover.mjs` uses the Anthropic `web_search_20250305` server tool on `claude-haiku-5-5` with the existing `ANTHROPIC_API_KEY` (the old DuckDuckGo scrape was blocked/empty from automated clients). Results are only leads; each page is still fetched and classified. Cost: $10 per 1,000 searches plus Haiku tokens; capped by `sources.web_search.max_queries_per_run` (12, rotating through the active queries) x `max_uses_per_query` (2) = at most 24 searches (about $0.24) per run, two runs a day. Rotation: the 12-query window advances by one 12-hour slot per run whether or not the previous run succeeded (a failed run still advances the slot, it is not retried), so with 35 queries every query is searched about once every 3 runs (roughly 1.5 days) when runs are on schedule; skipped or failed runs delay coverage of the queries in their window. Web-search leads have no snippet, so the signal/relevance gates also read URL path words; leads dropped by those gates are counted in `counts.filtered_by_signal` (watch it for yield drops).
   - **Gmail is parked**: `sources.gmail.enabled` in `scanner_config.json` is `false` (owner decision 2026-12-02). Both `discover.mjs` and the legacy `scan_opportunities.mjs` skip Gmail with no API calls and no skippedSources entry; discover records `counts.parked_sources: ['gmail']` and the weekly health email shows an informational "Parked sources" section. Flip it to `true` (or delete the key) to re-enable.
   - Enrichment/repair: `enrich_spotlight_batch.mjs`, `reenrich_truncated_news.mjs`, `fix_*`, `audit_*`; helpers in `summary_utils.mjs`, `digest_utils.mjs`.
   - Email senders (Resend): `send_weekly_newsletter.mjs` (curated digest content is configured in this file), `send_members_mailer.mjs`, `send_midweek_news.mjs`, `send_community_spotlight.mjs`, etc.
   - `remotion-afx/` is a separate Remotion project (own `package.json`) for AFX explainer video.

## Gotchas for scripts (from AGENTS.md)

- `scanner/discover.mjs --dry-run` skips Supabase writes, email and logo downloads; `scanner/monitor.mjs --dry-run` prints decisions and writes nothing; `scanner/report.mjs --dry-run` prints the report only. All still call external services. Check source pages for closed calls and past deadlines; Gmail auth failures mean newsletter coverage is incomplete, so report skipped sources.
- `scan_opportunities.mjs --dry-run` (news path) skips Supabase writes, enrichment-backlog writes and admin emails, but still calls external services and may download logos into `public/logos`.
- Pending Spotlight articles are `public.news` rows with `status = 'pending'`. Enrich with `node enrich_spotlight_batch.mjs --dry-run --preview-content --ids=<ids>`, review against the source, then rerun without `--dry-run`. Always pass `--ids` (the defaults belong to an old batch). It never publishes. Afterwards confirm content, `image_url`, `is_truncated = false`, and still-pending status. The `is_truncated` flag can be falsely set or falsely clear, so inspect content. The news detail page shows `summary` above `content`; compare both with the source.
- `send_weekly_newsletter.mjs --dry-run` is **not** read-only: it saves a draft to Supabase and updates pro-tip usage (`--preview` also does when a tip is available). Use the offline `node --test send_weekly_newsletter.test.mjs` unless remote writes are authorised. `--test-send=<email>` sends to one address only.
- Before deploying to production, verify the analytics component in `src/app/layout.tsx`.
