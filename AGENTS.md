# Opportunity registry scanner

The `opportunities` table is the registry. Each row has `focus` (`africa` | `ai` | `both`), `next_check_at`, `check_fail_count` and `health` (`ok` | `stale` | `unreachable` | `needs_review`); every job run is logged in `scanner_runs`. Schema: `supabase/migrations/20261201_opportunity_registry.sql` (already applied in prod). Design: `docs/superpowers/specs/2026-12-01-opportunity-registry-design.md`.

- Discovery: `node scanner/discover.mjs [--dry-run] [--limit=n]` adds candidates to the registry (pending admin review). `--dry-run` skips Supabase writes, email and logo downloads. No Anthropic: the classifier is rules only (`scanner/lib/classify.mjs`, film/media gate in `scanner_config.json`) and web search is the Brave Search API (`BRAVE_SEARCH_API_KEY`; missing key is a skipped source). Gmail is parked; its Claude-based extractor was deleted (enabling Gmail reports `gmail: no extractor available`). Rejections are counted per reason in `counts.rejection_reasons`.
- Monitor: `node scanner/monitor.mjs [--dry-run] [--ids=1,2,3] [--budget-minutes=20]` re-checks rows whose `next_check_at` is due (`--ids` ignores the schedule); extraction is regex only. `--dry-run` prints decisions and writes nothing.
- Report: `node scanner/report.mjs [--dry-run]` builds the weekly health report; `--dry-run` prints it and sends/writes nothing.
- Tests: `npm run test:scanner` (runs `node --test "scanner/test/**/*.test.mjs"`; use the glob form, the plain directory form fails on Node 24). Syntax check: `node --check scanner/*.mjs`.
- Discovery and monitor still call external services. Check source pages for closed calls and past deadlines before recommending results. Gmail authentication failures leave newsletter coverage incomplete; report skipped sources rather than treating an otherwise successful run as comprehensive.
- `scan_opportunities.mjs` is now only the news path (`--news-only --enrich`, run by `daily-scan.yml`). Do not use it for opportunities: it exits 1 without `--news-only` or `--dry-run` unless `--allow-opportunity-writes` is passed. `node --check scan_opportunities.mjs` validates it.

# Spotlight article maintenance

- Pending Spotlight articles are stored in the Supabase `public.news` table with `status = 'pending'`. Inspect content as well as `is_truncated`: short summaries can have a false truncation flag.
- Run from this directory: `node enrich_spotlight_batch.mjs --dry-run --preview-content --ids=<comma-separated-news-ids>`. Review the extracted bodies against their source pages before applying with the same command without `--dry-run`.
- Always specify IDs; the script's default IDs belong to an older batch. It requires all requested articles to remain pending and does not publish them.
- The script loads `.env.local`, requires Playwright/Chromium for scoped HTML parsing, and validates image HTTP status and content type before writing.
- Verify script syntax with `node --check enrich_spotlight_batch.mjs`. After enrichment, query the same IDs to confirm content, `image_url`, `is_truncated = false`, and unchanged pending status. A passing truncation heuristic alone does not prove the source body is complete.
- Run extraction regression tests with `node --test enrich_spotlight_batch.test.mjs` (requires Playwright/Chromium; no network or database access). Scoped extraction covers Variety `.a-content` and African Film Press `#ssr-content article`, preserves paragraphs beginning “Subscribers”, and retains source links. Preserve existing short editorial summaries.
- The news detail page displays `summary` separately above `content`. Compare both together against the source before treating an opening paragraph as missing.

# Weekly digest verification

- Curated weekly digest content is configured in `send_weekly_newsletter.mjs`. Validate with `node --check send_weekly_newsletter.mjs` and `node --test send_weekly_newsletter.test.mjs`; the tests mock environment, network, and file writes and do not send emails or access the real database.
- The newsletter script's `--dry-run` is not read-only: it saves a draft to Supabase and updates pro-tip usage. `--preview` also updates pro-tip usage when a tip is available. Use the offline tests when remote changes are not authorised.
