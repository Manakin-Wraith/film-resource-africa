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

2. **Content/email pipeline** — ~50 standalone `.mjs` scripts at the repo root run with `node`, using the service-role key directly (not the Next app):
   - `scan_opportunities.mjs`: scans RSS, Gmail newsletters, web search, and org pages; dedups against Supabase; inserts as `pending` for admin review; `--enrich` adds Playwright enrichment. Flags: `--dry-run`, `--news-only`, `--enrich`. Runs twice daily via GitHub Actions (`daily-scan.yml`).
   - Enrichment/repair: `enrich_spotlight_batch.mjs`, `reenrich_truncated_news.mjs`, `fix_*`, `audit_*`; helpers in `summary_utils.mjs`, `digest_utils.mjs`.
   - Email senders (Resend): `send_weekly_newsletter.mjs` (curated digest content is configured in this file), `send_members_mailer.mjs`, `send_midweek_news.mjs`, `send_community_spotlight.mjs`, etc.
   - `remotion-afx/` is a separate Remotion project (own `package.json`) for AFX explainer video.

## Gotchas for scripts (from AGENTS.md)

- `scan_opportunities.mjs --dry-run` skips Supabase writes, enrichment-backlog writes and admin emails, but still calls external services and may download logos into `public/logos`. Pre-insert checks only cover the first 10 news / 15 opportunity candidates, so discovery totals are not counts of open opportunities. Check source pages for closed calls and past deadlines; Gmail auth failures mean newsletter coverage is incomplete, so report skipped sources.
- Pending Spotlight articles are `public.news` rows with `status = 'pending'`. Enrich with `node enrich_spotlight_batch.mjs --dry-run --preview-content --ids=<ids>`, review against the source, then rerun without `--dry-run`. Always pass `--ids` (the defaults belong to an old batch). It never publishes. Afterwards confirm content, `image_url`, `is_truncated = false`, and still-pending status. The `is_truncated` flag can be falsely set or falsely clear, so inspect content. The news detail page shows `summary` above `content`; compare both with the source.
- `send_weekly_newsletter.mjs --dry-run` is **not** read-only: it saves a draft to Supabase and updates pro-tip usage (`--preview` also does when a tip is available). Use the offline `node --test send_weekly_newsletter.test.mjs` unless remote writes are authorised. `--test-send=<email>` sends to one address only.
- Before deploying to production, verify the analytics component in `src/app/layout.tsx`.
