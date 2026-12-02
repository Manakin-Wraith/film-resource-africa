# Root cleanup table (proposal only, nothing moved or deleted)

Produced for Task 9 Step 1 of the opportunity-registry plan. **No file has been moved or deleted; the owner has not approved any.** Applying any `archive` or `delete` row is an owner action.

Sources listed: `git ls-files` in the `feat/opportunity-registry` worktree (122 root-level files in main, 32 of them untracked) and a read-only `ls` of the main checkout root. Rows marked **U** are untracked in main (absent from the worktree). Reference evidence = grep of `.github/`, `package.json`, `src/`, `docs/`, `scripts/`, `supabase/`, `CLAUDE.md`, `AGENTS.md`, `README.md` and the root `*.mjs/*.sh/*.md/*.json`. Dependency-only references (docs mentioning a design file) are noted where relevant.

Decisions: `keep` (in use or referenced), `archive` (move to `archive/` later, history preserved), `delete` (no value, regenerable or secret-bearing), `ask owner` (cannot tell from evidence).

Key points:
- `scan_opportunities.mjs` stays: `daily-scan.yml` runs it with `--news-only --enrich` as the news path.
- `scanner_config.json` stays: read by `scan_opportunities.mjs` and the new `scanner/` code.
- Nothing at root is imported by `src/` or run by `package.json` scripts other than config files.
- The five `insert_*.sh` files embed a Supabase URL and a publishable (anon) key in source. Not a service key, but worth removing from the tree.

## 1. Live pipeline and email scripts

| File | Decision | Why |
|---|---|---|
| scan_opportunities.mjs | keep | `daily-scan.yml` runs `--news-only --enrich`; sole news path for now (owner ruling) |
| scanner_config.json | keep | Imported by `scan_opportunities.mjs`; referenced by the registry spec/plan |
| summary_utils.mjs | keep | Imported by `scan_opportunities.mjs` and `scripts/enrich_single_news.mjs`; named in CLAUDE.md |
| digest_utils.mjs | keep | Named in CLAUDE.md; imported by `insert_digest_2026-04-24.mjs` (only other importer is a one-off); ask owner if the newsletter should use it |
| enrich_spotlight_batch.mjs (U) | keep | Documented in CLAUDE.md/AGENTS.md; has a node:test file |
| enrich_spotlight_batch.test.mjs (U) | keep | Run per CLAUDE.md; only exists in main |
| reenrich_truncated_news.mjs (U) | keep | Named in CLAUDE.md; imported/referenced by `enrich_pending_news.mjs` and `enrich_spotlight_batch.mjs` |
| enrich_pending_news.mjs (U) | keep | Referenced by `enrich_spotlight_batch.mjs`; targeted pending-news enrichment |
| send_weekly_newsletter.mjs | keep | Documented in CLAUDE.md/AGENTS.md; has tests |
| send_weekly_newsletter.test.mjs (U) | keep | Run per CLAUDE.md; only exists in main |
| send_members_mailer.mjs (U) | keep | Named in CLAUDE.md |
| send_midweek_news.mjs | keep | Named in CLAUDE.md |
| send_community_spotlight.mjs | keep | Named in CLAUDE.md; reads `community_spotlight_preview.html` |
| send_last_minute_mailer.mjs | ask owner | Recurring Friday mailer by its header, but no workflow/doc references it |
| snapshot_growth.mjs | ask owner | Daily growth snapshot by its header; no workflow runs it, so unclear if still scheduled elsewhere |
| enrich_news_content.mjs | ask owner | Generic thin-news enrichment; overlaps `enrich_spotlight_batch.mjs`/`reenrich_truncated_news.mjs`; unreferenced |
| enrich_logos.mjs | ask owner | Batch logo enrichment; unreferenced, but logos-in-Storage work may still use it |
| enrich_og_images.mjs | ask owner | Batch OG image enrichment; unreferenced but generic, not one-off |
| enrich_screenshots.mjs | ask owner | Banner screenshots via Playwright; unreferenced but generic |
| auto_publish.mjs | ask owner | Approves pending rows without review; unreferenced, risky if run by mistake |
| send_partnership_email.mjs | ask owner | Partnership outreach sender; unreferenced, may be reusable |
| preview_partnership_email.mjs | ask owner | Local preview for the above; keep or archive with it |
| seed_directory_listings.mjs | ask owner | Header says "reusable seed script"; paired with `seed_directory_listings.sql` |

## 2. One-off inserts (hardcoded content or dates)

| File | Decision | Why |
|---|---|---|
| insert_digest_2026-04-16.mjs | archive | Dated one-off digest insert |
| insert_digest_2026-04-24.mjs | archive | Dated one-off digest insert (imports `digest_utils.mjs`, which stays) |
| insert_linkedin_opps.mjs | archive | Header: one-off script for a single LinkedIn post |
| insert_nfvf_cycle1.mjs (U) | archive | Header: one-off for NFVF Cycle 1 2026/2027 |
| insert_adiaha_award_news.mjs (U) | archive | One-off Adiaha Award 2026 news and trailers |
| curious_refuge_news.mjs | archive | One-off article for a single item |
| curious_refuge_opportunity.mjs | archive | One-off opportunity from a single article |
| insert_afp_news.sh | archive | Early RSS-to-curl insert, superseded by the scanner news path; check for embedded key before archiving |
| insert_ai_opps.sh | delete | Hardcoded opportunities and embedded Supabase URL/publishable key; superseded by registry discover |
| insert_medium_priority.sh | delete | Same pattern: hardcoded rows plus embedded key |
| insert_new_march16.sh | delete | Same pattern, dated March 16 batch |
| insert_via_curl.sh | delete | Same pattern, generic curl insert superseded by scanner |
| send_itc_deadline_update.mjs | archive | One-off ITC deadline-extension alert (already sent, per project memory); unreferenced |
| backfill_dumi.mjs | archive | One member backfill (PayFast payment 2026-05-07); referenced only in `docs/payfast-itn-incidents.md` |

## 3. One-off fixes, audits, checks, maintenance

| File | Decision | Why |
|---|---|---|
| check_db.mjs | delete | Scratch table-existence probe, unreferenced |
| check_existing.mjs | archive | Dup check against a hardcoded candidate list |
| dedup_check.mjs | archive | One-off dedup audit; `scanner/lib/dedup.mjs` replaces the logic |
| audit_pending.mjs | archive | Ad-hoc pending audit; superseded by registry health/report |
| audit_news_images.mjs | ask owner | Generic news image audit; may still be handy |
| list_pending.mjs | ask owner | Generic triage listing; overlaps admin UI |
| process_pending.mjs | archive | Hardcoded pending-row processing |
| fix_news_images.mjs | ask owner | Generic og:image repair, possibly reusable |
| fix_thin_news.mjs | archive | Targeted fix for a fixed set of thin articles |
| fix_truncated_articles.mjs | ask owner | Generic truncated-article repair; overlaps `reenrich_truncated_news.mjs` |
| verify_enrich_changes.mjs | archive | Header: one-off harness for 2026-06-22 fixes |
| backfill_geo_scope.mjs | archive | One-time backfill (migration `supabase_migration_geo_scope.sql` applied) |
| backfill_welcome_emails.mjs | archive | One-time backfill paired with `add_welcome_email_tracking.sql` |
| scrape_callfor.mjs | ask owner | Source scraper for callfor.org; discovery may want it |
| migrate.mjs | archive | Old data migration using `data.json` |
| migrate-supabase.mjs | archive | Old data migration using `data.json` |
| migrate-new-opportunities.mjs | archive | Old data migration |
| data.json | archive | Seed data used only by the old migrate scripts |

## 4. SQL (applied schema and ad-hoc)

All unreferenced by code; they record schema history. Archive rather than delete since production state is the source of truth only if the owner confirms each was applied. Newer schema lives in `supabase/migrations/`.

| File | Decision | Why |
|---|---|---|
| add_agency_directory_type.sql | archive | Applied schema change, unreferenced |
| add_news_status_column.sql | archive | Applied schema change |
| add_welcome_email_tracking.sql | archive | Applied; pairs with backfill script |
| create_call_sheet_table.sql | archive | Table creation, history only |
| create_contacts_table.sql | archive | Table creation |
| create_countries_table.sql | archive | Table creation |
| create_directory_listings_table.sql | archive | Table creation |
| create_directory_logos_bucket.sql | archive | Bucket creation |
| create_newsletter_clicks_table.sql | archive | Table creation |
| create_newsletter_tables.sql | archive | Table creation |
| create_partners_table.sql | archive | Table creation |
| create_prs_assessments_table.sql | ask owner | Referenced by `docs/prs-prd-section7-reconciled.md`; update the doc if moved |
| create_tweet_log_table.sql | ask owner | Referenced by `scripts/x-twitter/README.md` as the setup step |
| enrich_countries_table.sql | archive | Data enrichment, applied |
| enrich_news_content.sql | archive | Applied one-off |
| fix_timestamps.sql | archive | One-off data fix |
| seed_country_resources.sql | archive | Seed data, applied |
| seed_directory_listings.sql | ask owner | Pair of `seed_directory_listings.mjs` (see section 1) |
| supabase_growth_snapshots.sql | ask owner | Table for `snapshot_growth.mjs`; follows that decision |
| supabase_migration_geo_scope.sql | archive | Applied migration |
| supabase_migration_timestamps.sql | archive | Applied migration |
| supabase_page_views.sql | ask owner | Page-view table; check if `src/` still writes to it before archiving |
| supabase_sponsored_tables.sql | ask owner | Sponsored tables; check if `src/` still reads them |

## 5. Design assets and docs

| File | Decision | Why |
|---|---|---|
| fra-redesign-v2.html | keep | Canonical design guide per CLAUDE.md and docs |
| fra-redesign-v2-light.html | keep | Referenced by the light-warm redesign plans/specs |
| fra-redesign-concept.html | keep | Referenced by `docs/roadmap.md` and design audits |
| opportunity-page-mockup.html | keep | Referenced by the opportunity detail page spec |
| Design_brief_members_section.md | ask owner | Members design docs, unreferenced by code; could move under `docs/` |
| Design_members_directory.md | ask owner | Same |
| Design_profile_project_pages.md | ask owner | Same |
| mockup-version-a.png | archive | Old mockup image, unreferenced |
| mockup-version-b.png | archive | Old mockup image, unreferenced |
| rebate-calculator-spec.docx | keep | Referenced by `docs/roadmap.md` (could move under `docs/`) |
| community_spotlight_preview.html | ask owner | Read by `send_community_spotlight.mjs`; confirm it is a template, not just output |

## 6. Generated output (regenerable)

| File | Decision | Why |
|---|---|---|
| newsletter_preview_2026-W25.html, W27, W28, W29, W30, W31, W32, W33, W34, W35, W36, W37, W39 (13 files, U) | delete | Weekly preview output from `send_weekly_newsletter.mjs`; regenerable, untracked |
| members_mailer_preview_2026-06-10.html (U) | delete | Dated preview output, untracked, regenerable |
| enrich_run_20260702_1047.log, enrich_run_pass2_20260702_1136.log, enrich_run_pass3_20260702_1509.log, enrich_run_pass4_20260703_0932.log, enrich_run_pass5_20260703_1016.log, enrich_run_20260810_1008.log, enrich_run_20260817_1019.log, enrich_run_20260824_1129.log (8 files, U) | delete | Old enrichment run logs, untracked, no references |
| tsconfig.tsbuildinfo (U) | delete | TypeScript build cache; should be gitignored |
| next-env.d.ts (U) | keep | Next-generated, referenced by `tsconfig.json`/eslint config; leave untracked |

## 7. Project config (not cleanup candidates)

| File | Decision | Why |
|---|---|---|
| package.json, package-lock.json, tsconfig.json, next.config.ts, postcss.config.mjs, eslint.config.mjs | keep | Build/tooling |
| CLAUDE.md, AGENTS.md, README.md | keep | Project docs |

## Totals

122 root files in main: keep 28, archive 41, delete 28, ask owner 25 (counts include the grouped globs: 13 newsletter previews, 8 enrich logs).
