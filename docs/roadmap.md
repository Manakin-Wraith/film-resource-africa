# FRA × AFX — Roadmap

*The African film industry's discovery layer, powered by its finance-ready marketplace.*

**Last updated:** 11 December 2026 (business phases as of 4 June 2026; discovery-engine and parked items current)
**Reference specs:** [`FRA-x-AFX-spec.md`](../../../OBSIDIAN_app/OBSIDIAN_vault/PI_Brain/projects/Film-Resource-Africa/FRA-x-AFX-spec.md) · [`rebate-calculator-spec.docx`](../rebate-calculator-spec.docx) · [FRA × AFX Google Doc](https://docs.google.com/document/d/1QbgijOc18HFSw25H3lOVXCQMRd6GLrSsfm1ERdokHks/edit)

---

## Vision

FRA is the pan-African directory that filmmakers trust. AFX is the South Africa–first marketplace that turns verified, compliance-ready projects into deal flow for funders, studios, and institutional capital. **One funnel, two layers, one thesis: we are the translation layer between story and finance.**

## Product architecture

| | **FRA — Discovery Layer (free)** | **AFX — Finance Layer (paid)** |
|---|---|---|
| **Position** | Top of funnel · Pan-African | Bottom of funnel · SA first |
| **Audience** | Filmmakers, producers, writers | Funders, studios, sales agents, co-pros |
| **Surfaces** | Directory, News, Spotlight, Country pages, Call Sheet, Industry Directory, Rebate Calculator (public), Digest | Verified Project Cards, Finance-Ready checklist, QSAPE/B-BBEE math, Compliance vault, Funder dashboard |
| **Goal** | Audience, trust, SEO, creator capture | Deal flow, revenue, moat |

Both layers share accounts, project data model, and brand — AFX is the paywalled workspace sitting behind FRA.

## Geographic strategy

- **FRA** — pan-African from day one. All 54 countries, with depth where we have partner/editorial traction.
- **AFX v1** — SA-only compliance stack (QSAPE, B-BBEE, DTIC rebate, SARS tax, CIPC chain of title, 14-day shoot check, 25% skin-in-the-game proof).
- **AFX Year 1** — Nigeria and Kenya rebate modules as country plug-ins against the same data model.

## Business model

| Stream | Who pays | Price | When |
|---|---|---|---|
| Listing & Readiness | Creators | $15 / project | Months 1–3 |
| High-Signal Discovery | Studios, funds, sales agents | $250 / mo | Months 4–9 |
| Success Fees | Both sides on closed deals | 1–2% | Year 1+ |
| Data / B2G Licensing | Governments, institutions (Afreximbank, NFVF, DTIC) | Bespoke | Year 1+ |

---

## Phase 1 — Manual Matchmaker (next 30 days)

**Goal:** one closed introduction between a verified project and an enquiring SA studio.

- [ ] Ship public **Rebate & Net Exposure Calculator** (SA) at `/rebate-calculator` — standalone, shareable, SEO-optimized. First AFX-flavored wedge on FRA. Full spec: [`rebate-calculator-spec.docx`](../rebate-calculator-spec.docx).
  - **v1 (14 days):** DTIC SAFPRI + NFVF + Western Cape. Result Card + email-gated PDF.
  - **v1.1 (30 days):** KZN + Gauteng. Shareable `/r/{slug}`. Save to Project Workspace.
  - **v1.2 (60 days):** Nigeria + Kenya modules. Co-pro treaty math. Embeddable widget.
  - **Blocker:** verify current DTIC SAFPRI rate structure post-2024 restructuring.
- [ ] Airtable intake for Finance-Ready checklist (script sample, producer/director CVs, CIPC, SARS, B-BBEE cert, budget top-sheet, 25% skin proof).
- [ ] Manual verification pass by Gerhard / freelance line producer.
- [ ] Manual outbound to the "dominant SA studios" already enquiring.
- [ ] Track: applications submitted, verified, and matched.

## Phase 2 — SaaS Automation (next 90 days)

**Goal:** self-serve readiness + first paying studio subscribers.

- [ ] Project Workspace inside the Next.js app — creator creates a project once, drives everything downstream.
- [ ] Package Builder v1 — logline/synopsis sheet, director's statement, budget top-sheet (SA line items), exportable to PDF.
- [ ] Verified badge flow with line-producer auditor in the loop.
- [ ] First paid Studio subscribers ($250/mo). Handshake contracts.
- [ ] Shortlist + deadline nudges + personalized digest (FRA engagement engine feeding AFX signups).
  - [x] **Add to calendar** (shipped 2026-12-31): Google Calendar / Apple Calendar / Outlook buttons on listing pages and a Google Calendar link in FRA Weekly. See [`add-to-calendar.md`](add-to-calendar.md).
- [ ] Editorial: "What This Fund Actually Wants" briefs for the top 20 African funds (SEO + trust).
- [ ] FRA Glossary — 80 finance terms in plain English, with African context.

## Phase 3 — Institutional Engine (Year 1+)

**Goal:** AFX becomes the default deal-flow surface for African production capital.

- [ ] Nigeria + Kenya rebate modules.
- [ ] Funder dashboard with due-diligence UX — saved searches, filtered deal flow, structured project cards.
- [ ] Success-fee infrastructure (contracts, tracking, collection).
- [ ] B2G conversations — NFVF, DTIC, Afreximbank/CANEX.
- [ ] Funded Here outcome database published as annual report.
- [ ] Regional expansion: Morocco, Egypt, Ghana rebate modules.

---

## Discovery engine backlog (FRA scanner / opportunity verification)

*Engineering backlog for the automated opportunity/news pipeline. Separate from the business phases above. Opportunities are now handled by the registry scanner in `scanner/` (see below); `scan_opportunities.mjs` is kept **only for the news path** (`--news-only --enrich`). Shipped to date: enrichment + Readability/Wayback, completeness + mandatory-deadline insert gate, Phase-C re-verification cadence, anti-invention rail + non-canonical-source block, human-keep lock, email review digest, freshness/countdown badges, news Africa-relevance gate, cycle-history capture, and the opportunity registry (2026-12-02).*

**Last updated:** 11 December 2026

**Follow-ups from 11 December 2026:**
- [ ] **Monitor can read the wrong deadline.** It moved TorinoFilmLab Co-Production Fund from 16 to 11 December; the call closes 8 February 2027. 16 December is the SeriesLab date shown in the site banner (source of the 11 December value not established). Seven hand-checked rows (ids 1, 11, 12, 13, 23, 338, 796) are locked with `review_locked_at`.
- [ ] **Duplicate listings:** Hot Docs–Blue Ice has two public rows (ids 13 and 338), both now marked as a legacy programme. Hide one.
- [ ] **Newsletter signup is case-sensitive**, which creates duplicate subscribers. Save and compare emails in lowercase (`src/app/api/newsletter/route.ts`; check `src/app/actions.ts` too). The two existing duplicates were switched off.
- [ ] **GLOW (id 796):** include it in a digest before its 31 December 2026 deadline (it was added after the 11 December send). Ask the organiser (natasha@glowfilmfestival.com) to confirm the deadline (listing text 31 December, calendar 4 January) and the earliest film completion date (1 December 2024 vs a leftover 1 October 2026).

**Done 11 December 2026:** refreshed TorinoFilmLab, Sheffield MeetMarket, IDFA Bertha Classic, Talents Durban and both Blue Ice listings with new images; listed GLOW; sent Weekly Digest #28 (opportunities only) to 409 subscriptions with no send failures.

**Opportunity registry — discover → list → monitor (shipped 2026-12-02, on `main`):**
Goal: a comprehensive, current directory for **African film/media creators and AI-in-film/media**; every row tagged `focus` = `africa` | `ai` | `both`. The `opportunities` table is the registry; discovery adds to it and a separate monitor job keeps every row current. Design: `docs/superpowers/specs/2026-12-01-opportunity-registry-design.md`.
- [x] **Migration applied** (`supabase/migrations/20261201_opportunity_registry.sql`): `focus`, `next_check_at`, `check_fail_count`, `health`, plus the `scanner_runs` audit table. Backfill: 273 `africa`, 17 `both`.
- [x] **Discover job** (`scanner/discover.mjs`): web search (Brave Search API) + key org pages → dedup → **rules-only classifier** (no LLM; Africa/AI evidence + film/media gate, FR/PT/AR vocabulary, closed-call and roundup rejection) → inserts `pending`. Dry-run verified on GitHub Actions; its first scheduled run will write real rows.
- [x] **Monitor job** (`scanner/monitor.mjs`): per-row `next_check_at` (≤30 days to deadline → weekly, else monthly), exponential backoff, never abandons a row, honours `review_locked_at`, classifies fetch failures (`blocked` / `gone` / `tls` / `timeout` / `empty` / `other`). **First live run 2026-12-02:** 180 rows checked in 12 min — 6 closed, 1 reopened (pending), 2 deadlines updated; 66 fetch failures (37 blocked by the site, 17 gone, 12 other).
- [x] **Weekly health report** (`scanner/report.mjs`): counts by health/focus, overdue rows, skipped and parked sources, fetch failures by kind/domain, Brave quota, and an ALERT if a job has not run in 48h.
- [x] **Workflows:** `discover.yml`, `monitor.yml` (every 6h at :20), `report.yml` (Mondays), `keepalive.yml`, and `daily-scan.yml` = news path only. Runners pinned to `ubuntu-24.04` (Playwright does not support 26.04). Required secrets: `SUPABASE_SERVICE_ROLE_KEY`, `BRAVE_SEARCH_API_KEY` (plus the existing ones).
- [x] **No Anthropic API in discover/monitor** (owner decision). Remaining Anthropic use: the PRS assessment code in the web app and the legacy news script's Gmail extractor.
- [x] **Gmail source parked** (`sources.gmail.enabled=false` in `scanner_config.json`); shown as "parked" in the report, not as a failure.
- [ ] **Owner follow-ups:** set a usage cap on the Brave account (free credit ≈ 1,000 requests/month; discover uses ≈ 720); review `docs/superpowers/plans/2026-12-02-seed-lists-draft.md` and choose which sources to switch on; approve or amend `docs/superpowers/plans/2026-12-01-root-cleanup-table.md` (no root files have been moved or deleted); fix config entries Kenya Film Commission (real site `kenyafilmcommission.go.ke`) and Morocco CCM (`www.ccm.ma`).
- [ ] **Human review queue after the first live monitor run:** the 17 rows whose pages are gone (404/DNS), the 6 `unreachable` rows, the reopened row (pending), and the 6 newly closed rows (confirm the deadlines read).
- [ ] **Blocked sites (≈18% of checked rows, e.g. `filmfreeway.com`)** cannot be verified from GitHub's network. Accepted for now: tracked by domain in the run record and report, never flagged dead. Revisit (run those rows from a home/office network, or a scraping service) if the list matters.
- [ ] **Find more opportunities** — priority order from the 2026-12-02 brainstorm: (1) follow outbound links from roundup newsletters instead of rejecting them; (2) reopen forecasting from `cycle_history`; (3) a labelled test set from the 100 rejected and 131 approved rows to measure classifier precision/recall; then funder-level and AI-vendor watchlists (seed lists above), multilingual queries, Brave freshness filter, and member submissions. Context: the table added 187 rows in March 2026 and only 3–5 a month since May, so sources, not only the schedule, had dried up.
- [ ] **Known rule limits to tune after live runs:** `Chad …` titles and "weekly/newsletter" titles are rejected; Arabic-only calls need a Latin-script Africa mention; watch `rejection_reasons` and `no_africa_or_ai` counts.

**Opportunity lifecycle "Phase 2" — cyclical intelligence:**
- [x] **Stage 1 — cycle_history capture** (shipped 2026-06-04, PR #7). `opportunities.cycle_history` jsonb records every cycle's deadline on insert/reopen/close/shift; 109 rows backfilled. The monitor keeps appending cycles on close/reopen/shift.
- [ ] **Stage 2 — seasonal reopen prediction.** Once a programme has ≥2 recorded cycles, infer its typical reopen/deadline month and gate dormant re-verify polling to that window (weekly in-window; ~quarterly safety-net otherwise) instead of blind monthly checks. *Note: mostly inert until programmes log a 2nd cycle (months out), since the backfill only captured 1 cycle each. Now item (2) in the "find more opportunities" priority list above; the monitor's `next_check_at` makes it a small change.*
- [x] **Stage 3 — roll-forward triggers** (shipped 2026-06-04). A scan's "now open" signals (opportunity leads + news, opening-keyword-filtered) are matched to existing closed/expired programmes by own-domain (excluding generic platforms) or distinctive multi-token name, and forced into the Phase-C re-verify batch immediately. Reopen stays admin-gated, so a false match only costs one scrape.

**Other discovery-engine items:**
- [ ] **Apply-link rot remediation.** *(2026-12-02: the monitor now detects this automatically and classifies each failure; its first live run confirmed the dead destinations below — [50], [52], [60] gone, [44], [56] TLS errors — plus 12 more gone pages and 6 `unreachable` rows. The URL fixes themselves are still manual. Rows with a scheme-less `Apply:` such as `afriff.com` are now checked by normalising the URL for fetching only; the stored value is never rewritten, and only values with no usable URL, e.g. "TBC" or an email, get a 'no checkable URL' flag.)* Code fix shipped 2026-06-15 (`getApplyUrl` extracts the first real URL from freeform `Apply:` fields; was rendering `about:blank#blocked` when the field was prose). A full scan of all 278 opportunities then surfaced link-rot in the *destinations* themselves. Find current official URLs and patch:
  - **Open/upcoming, user-facing (priority):** `acp-eu-culture-programme` [44] (domain dead), `runway-hundred-film-fund` [50] (404), `1-billion-followers-summit` [52] (domain dead), `mip-africa`/`fameweekafrica` [56] (expired SSL cert), `carthage-film-festival-jcc` [60] (domain dead), `west-african-funding-summit` [137] (domain dead), `afac-nacp` [130] (cert chain, news link).
  - **Data error:** `jumpstart` [33] — `Apply:` has domains mid-string (not at start) so none is extracted; field reads "If re-launched…" — confirm programme still runs. `dfm-access` [32] — `Apply:` field holds eligibility text, not a URL (closed, so no button shows).
  - ~15 more dead destinations sit on **closed/rejected** opps where no Apply button renders — lower priority.
- [ ] News relevance is keyword-based; add edge-case keywords (e.g. SA-specific acronyms like SABC/ANC the list misses). *Owner decision 2026-12-02: no Anthropic API in the scanner, so this stays rules-based.*
- [ ] Admin: when an admin approves/keeps a flagged opp, set `review_locked_at` so future re-verify never re-flags it (currently approved-status is the implicit lock; the monitor honours both `approved` and `review_locked_at`).
- [ ] PDF opportunity pages: dedicated `pdf-parse` enrichment pass (Playwright can't read PDF bodies). *The monitor now routes PDF rows to `needs_review` with a 30-day recheck instead of failing them.*

---

## Parked: "AI in African Film" home page section

*Parked 11 December 2026, mid-brainstorm. No design approved, nothing built.*

**Goal (owner):** make FRA the place people follow AI in African film.

**Idea so far (proposal, not agreed):** a home page block with one featured African story, "Open to submit" deadlines and "Dates to watch", linking to a fuller AI in Film page.

**Open question to resume on:** how much weekly time it gets: (a) automated only, (b) about 30 minutes for a weekly curated pick (recommended), or (c) a few hours of original interviews and profiles.

**Found on 11 December 2026:**
- The home page has no AI-specific section.
- About 20 AI listings exist (category `AI & Emerging Tech`, `focus` = `ai`/`both`). Many show `open` with no deadline and look stale; clean these up before showing them automatically.
- Screenings and events do not fit the deadline-based opportunity record.
- Published news is a weak source: the newest AI-titled stories found were from early June 2026, several about Hollywood.

**Seed list supplied by the owner (NOT verified; check each before publishing):**

| Entry | Place | Date given | Link |
|---|---|---|---|
| GLOW International Film Festival (Dragon Award), **checked and listed 11 Dec 2026** (id 796) | Cape Town, 5–6 Feb 2027 | submit by 31 Dec 2026 (listing also says 4 Jan) | https://filmfreeway.com/GlowFilmFestival |
| +RAIN Film Festival | Barcelona | 15 Feb 2027 | https://www.upf.edu/en/web/rainfilmfest/ |
| World AI Film Festival | Cannes (Abidjan edition excludes South Africa) | 15 Feb 2027 | https://worldaifilmfestival.com/cannes-2027/ |
| Runway AI Festival | online | 5 Apr 2027, 18:00 SAST | https://aif.runwayml.com/terms-film |
| ITU AI for Good Film Festival | Geneva | 15 Jan to 1 May 2027 | https://aiforgood.itu.int/ai-for-good-film-festival/ |
| African AI Film Festival (screening) | Kampala | 12 Dec 2026 | https://africanaifilmfestival.org/press |
| We Are Human (showcase, not a call) | Nairobi 20 Jan, Johannesburg 28 Jan 2027 | event dates | https://wearehuman.foundation/en/international/ |

---

## North Star Metric

**Dollars of production financing won by FRA-registered projects.** Not subscribers, not listings — funded output. Reported publicly once a year as the proof of positioning.

**Phase 1 proxy:** # of projects verified + # of qualified intros to studios.
**Phase 2 proxy:** # paid studio subs + $ in ARR.
**Phase 3 proxy:** $ in deals closed through AFX + # institutional contracts.

## Open items

- [ ] Validate the "dominant SA studios already enquiring" relationship — need names, strength of signal, willingness to sign.
- [ ] Research the DTIC incentive schedule and confirm capital-deployment timing (see spec: *"They are getting their act together, now is the time."* — verify this window).
- [ ] Decide pricing test for Listing Fee ($15 flat vs. free + Premium verification upsell).
- [ ] Identify first freelance Line Producer / Verification Auditor.
- [ ] Brand architecture: "FRA powered by AFX" vs. "AFX — by FRA" — decide visible lockup.

## Reference

- [AFX executive summary (Google Doc)](https://docs.google.com/document/d/1QbgijOc18HFSw25H3lOVXCQMRd6GLrSsfm1ERdokHks/edit)
- [`FRA-x-AFX-spec.md`](../../../OBSIDIAN_app/OBSIDIAN_vault/PI_Brain/projects/Film-Resource-Africa/FRA-x-AFX-spec.md) — the strategic one-pager
- [`rebate-calculator-spec.docx`](../rebate-calculator-spec.docx) — the Phase 1 wedge, fully scoped
- [`fra-redesign-concept.html`](../fra-redesign-concept.html) — UI direction for the FRA layer
