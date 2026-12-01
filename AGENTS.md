# Opportunity scans

- Run `node scan_opportunities.mjs --dry-run` to scan and deduplicate without Supabase inserts, maintenance updates, enrichment-backlog writes, or admin emails. It still calls external services and can download new files into `public/logos`.
- The normal scan includes news and opportunities. Pre-insert checks process only the first 10 news candidates and 15 opportunity candidates; discovery totals are not counts of verified, open opportunities.
- Check source pages for closed calls and past deadlines before recommending results. Gmail authentication failures leave newsletter coverage incomplete; report skipped sources rather than treating an otherwise successful run as comprehensive.
- Validate scanner syntax with `node --check scan_opportunities.mjs`.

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
