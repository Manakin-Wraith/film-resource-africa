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

Required env (`.env.local`, gitignored): `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `RESEND_API_KEY`, `NEXT_PUBLIC_SITE_URL`. Scanner discovery also needs `BRAVE_SEARCH_API_KEY` (free Brave Search API key; also a GitHub secret; never commit it). Scripts also use Gmail OAuth vars and `VAULT_GITHUB_*` (see `.github/workflows/daily-scan.yml`), and some root scripts still use `ANTHROPIC_API_KEY` (see the remaining-Anthropic list below). `scanner/discover.mjs` and `scanner/monitor.mjs` do not use Anthropic.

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
   - **No Anthropic in discover/monitor** (owner decision 2026-12-02). Classification is **rules only** (`scanner/lib/classify.mjs`): a candidate is accepted only when (1) the page reads as an opportunity (`regexExtractFields._isActualOpportunity === true`, plus `hasOpportunitySignal`; `false` rejects), (2) it is not a news-article URL, excluded domain, junk title, non-film call (design contest, volunteers, rules document) or a closed call (past deadline or "closed" wording), (3) it is Africa-relevant (`isAfricaRelevant`) and/or AI-relevant (`relevance_keywords.ai`, or the word AI plus film evidence), and (4) it passes the film/media gate (`film_media_gate` in `scanner_config.json`: a strong term in title/snippet/url, or enough strong+weak evidence in the page head). Africa-only and AI-only entries both need the gate; focus is `deriveFocus` (`africa`|`ai`|`both`). Fields come from `regexExtractFields` only and are never invented. Weak evidence is rejected, and every rejection has a reason code counted in `counts.rejection_reasons` (watch it to tune yield). `monitor.mjs` extraction is regex only. Matching is accent-insensitive and covers English, French, Portuguese (and basic Arabic film terms); other languages are not recognised. Africa evidence is word-bounded and scored (a hit in title/url/snippet, or 2 distinct body hits). At least one strong film term is required (weak terms like media/video never pass alone). Roundup/newsletter pages (title patterns and hosts in `roundup_rejection`) are rejected for web-search sources, not org pages. Remembered rejections are stamped with `RULES_VERSION` (`counts.rules_version`); bump it in `classify.mjs` when tuning so old rejections stop applying.
   - **Web search** in `discover.mjs` uses the **Brave Search API** (`GET https://api.search.brave.com/res/v1/web/search?q=&count=10`, header `X-Subscription-Token: $BRAVE_SEARCH_API_KEY`, secret `BRAVE_SEARCH_API_KEY`). Results (title, url, description as snippet) are only leads; each page is still fetched and classified. Missing key: reported as skipped source `web_search: BRAVE_SEARCH_API_KEY not set`, no crash. 401/403 (bad key), 402 (credit/usage) and 429 `QUOTA_LIMITED` stop the web-search phase and are surfaced in skippedSources with distinct messages; 429 `RATE_LIMITED` is transient. Requests are spaced `min_interval_ms` (1100) apart. Quota: Brave's free credit is $5/month at $5 per 1,000 requests (about 1,000 requests); `max_queries_per_run` is 12, two runs a day = about 720 requests/month (744 in a 31-day month), under that with margin. Brave's `X-RateLimit-Remaining` (monthly value) is recorded as `counts.web_search_quota_remaining`, warned about when low (<100 or <10%), and shown in the weekly health email. A dead web-search phase (missing key, key/quota/credit error, or every query failing) records the run `ok:false`. Re-check Brave's current free allowance before raising the cap. Rotation: the 12-query window advances by one 12-hour slot per run whether or not the previous run succeeded, so with 35 queries every query is searched about once every 3 runs. The signal/relevance gates read title + snippet + URL path words; dropped leads are counted in `counts.filtered_by_signal`.
   - **Gmail is parked**: `sources.gmail.enabled` in `scanner_config.json` is `false` (owner decision 2026-12-02). Both `discover.mjs` and the legacy `scan_opportunities.mjs` skip Gmail with no API calls and no skippedSources entry; discover records `counts.parked_sources: ['gmail']` and the weekly health email shows an informational "Parked sources" section. Flip it to `true` (or delete the key) to re-enable. The Claude-based Gmail extractor was deleted from `discover.mjs`: enabling Gmail there reports the skipped source `gmail: no extractor available` and makes no network call; re-enabling Gmail needs a new extractor that does not use Anthropic.
   - **Remaining Anthropic usage** (audit 2026-12-02): `scan_opportunities.mjs` (legacy monolith) holds `claudeExtractFromEmail` (Gmail leads, Haiku), `claudeEnrichFields` (Sonnet, field extraction) and their callers. The supported run (`--news-only --enrich`, `daily-scan.yml`) only reaches `claudeExtractFromEmail`, and only when Gmail is un-parked; with Gmail parked it makes no Anthropic call. A missing key or an API error (no credit) makes it return no leads, log one warning line and write nothing. The enrichment/re-verify/insert paths that call `claudeEnrichFields` are unreachable with `--news-only` (they fall back to regex when no key). Other: `.github/workflows/daily-scan.yml` still passes `ANTHROPIC_API_KEY`; `src/lib/prs/scoring.ts` (PRS assessments, needs `ANTHROPIC_API_KEY`, throws if missing).
   - Enrichment/repair: `enrich_spotlight_batch.mjs`, `reenrich_truncated_news.mjs`, `fix_*`, `audit_*`; helpers in `summary_utils.mjs`, `digest_utils.mjs`.
   - Email senders (Resend): `send_weekly_newsletter.mjs` (curated digest content is configured in this file), `send_members_mailer.mjs`, `send_midweek_news.mjs`, `send_community_spotlight.mjs`, etc.
   - `remotion-afx/` is a separate Remotion project (own `package.json`) for AFX explainer video.

## Gotchas for scripts (from AGENTS.md)

- `scanner/discover.mjs --dry-run` skips Supabase writes, email and logo downloads; `scanner/monitor.mjs --dry-run` prints decisions and writes nothing; `scanner/report.mjs --dry-run` prints the report only. All still call external services (discover needs `BRAVE_SEARCH_API_KEY` for web search). Check source pages for closed calls and past deadlines; Gmail auth failures mean newsletter coverage is incomplete, so report skipped sources.
- `scan_opportunities.mjs --dry-run` (news path) skips Supabase writes, enrichment-backlog writes and admin emails, but still calls external services and may download logos into `public/logos`.
- Pending Spotlight articles are `public.news` rows with `status = 'pending'`. Enrich with `node enrich_spotlight_batch.mjs --dry-run --preview-content --ids=<ids>`, review against the source, then rerun without `--dry-run`. Always pass `--ids` (the defaults belong to an old batch). It never publishes. Afterwards confirm content, `image_url`, `is_truncated = false`, and still-pending status. The `is_truncated` flag can be falsely set or falsely clear, so inspect content. The news detail page shows `summary` above `content`; compare both with the source.
- `send_weekly_newsletter.mjs --dry-run` is **not** read-only: it saves a draft to Supabase and updates pro-tip usage (`--preview` also does when a tip is available). Use the offline `node --test send_weekly_newsletter.test.mjs` unless remote writes are authorised. `--test-send=<email>` sends to one address only.
- Before deploying to production, verify the analytics component in `src/app/layout.tsx`.
