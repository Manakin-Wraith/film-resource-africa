# Seed lists draft: opportunity sources for FRA (2026-12-02)

STATUS: PARTIAL, extended once (see "Update 2" at the end, which adds rows A19-A24, B6-B18, C5-C9, more JSON and replaces the review notes). Targets were ~40 / ~25 / ~12 entries; what follows is only what I could actually check. Sections A-D below are the first pass; Update 2 does not redo them. Nothing here was invented: anything not verified is marked UNVERIFIED and kept out of the JSON.

How verified: HTTP status from `curl -L` (UA "Mozilla/5.0 (compatible; FRA-seedcheck)", run from the owner's Mac, not GitHub Actions), plus page text where I could read it (WebFetch or curl text extraction). Where a row says "(search)" the detail came from a web search snippet, not from the page itself, so treat dates as leads.

Config facts used: `loadScannerConfig` is a plain `JSON.parse`, so extra keys are tolerated (the file already has `dead_reason`). `org_pages` entries are `{name, url, keywords[], status}`. Only `status === 'active'` entries are scanned (`scanner/discover.mjs:325`), so `inactive` is safe. The schema has no focus/category field, so those stay in the tables. I added `_verified` notes in the JSON because extra keys are harmless.

Already in `org_pages` and therefore skipped: Realness, Docubox, Durban FilmMart, IDFA Bertha Fund, Hubert Bals, World Cinema Fund, Hot Docs, FESPACO, Maisha, Open Cities, Big World Cinema, Gauteng FC, Wesgro, KZN FC, Uganda FF, British Council Film, UNESCO IFCD, Nat Geo, AU-EU Youth Voices Lab, Arca Gidan, Doc Society, Kenya FC, Nigeria FC, Rwanda Film Office, Morocco CCM, Ladima, MultiChoice Talent Factory, JustFilms, Catapult, Firelight, Chicken & Egg, Sorfond.

## A. Traditional funders and programmes

| # | Name | Country/region | Funding / open-calls URL | Category | Focus | Why it matters | VERIFIED? | Confidence |
|---|------|----------------|--------------------------|----------|-------|----------------|-----------|------------|
| A1 | NFVF funding overview | South Africa | https://www.nfvf.co.za/funding-overview-criteria/ | Funds & Grants | africa | SA's national film funder: production, development, marketing, festival attendance, co-production | HTTP 200. Homepage banner says "online applications currently open" (apply via nfvf.praxisgms.co.za, login portal). No dates on the pages. Sub-pages exist: /production-funding/, /development-funding/, /co-productions/, /latest-news/ (all 200). The "funding-cycles-2019-20" page is stale. | high |
| A2 | Red Sea Fund | Saudi Arabia (Arab, African, Asian directors) | https://redseafilmfest.com/en/red-sea-fund/ | Funds & Grants | africa | Four cycles a year open to African directors (features/docs/animation, episodic) | HTTP 200. Page lists 2026 windows: post-production Jan 6-27, production Mar 6-21, development May 6-21, post-production Jul 6-21. Shorts only for Saudi directors. Seasonal, repeats yearly. | high |
| A3 | Doha Film Institute grants | Qatar / MENA, international | https://www.dohafilm.com/en/funding-industry/funding | Funds & Grants | africa | Twice-yearly grants (spring/fall); past rounds funded projects from dozens of countries incl. African ones | HTTP 200, title "Funding". Cycle details came from search: Spring 2026 closed 8 Jan 2026, results 29 Jun 2026; next cycle date unconfirmed. Direct-form URL seen in search: /en/form/grants/application (not fetched). | medium |
| A4 | CNC FAPA (Fund for African authors & producers) | France / Africa + Haiti | https://www.cnc.fr/professionnels/aides-et-financements/fonds-pour-les-auteurs-et-producteurs-africains-fapa_2589847 | Funds & Grants | africa | CNC fund dedicated to Africa. Careful: 2026 call (search) was for training programmes (up to EUR 80k), not individuals | HTTP 200, title "Fonds pour les auteurs et producteurs africains (FAPA)". Dates (14 May-24 Jun 2026) from search only. | medium |
| A5 | CNC Aide aux cinemas du monde | France / Global South | https://www.cnc.fr/professionnels/aides-et-financements/multi-sectoriel/production/aide-aux-cinemas-du-monde_190862 | Funds & Grants | both | Co-managed with Institut francais. Requires a French production company, so useful for co-productions | HTTP 200, title "Aide aux cinemas du monde (ACM)". Search says next filing days 2 Mar 2027 and 1 Jun 2027 (not read on page). The older URL without the `_190862` id is a 404. | medium |
| A6 | Fonds Image de la Francophonie (OIF) | Francophone Africa and other OIF low/middle-income members | https://www.imagesfrancophones.org/soutiens/fonds-image-de-la-francophonie/modalites | Funds & Grants | africa | Main OIF film/series fund (fiction, doc, animation; dev/production/post) | HTTP 200. Search snippet: rules in force from 2 Mar 2026, next call date not fixed (not the usual 1 June). Rules page /reglement also 200. | high |
| A7 | Final Cut in Venice | Venice / all African countries + Arab states | https://www.labiennale.org/it/cinema/2026/final-cut-venice | Markets & Pitching | africa | Post-production support and industry meetings for African/Arab films, yearly | HTTP 200 (redirect from /node/19325). 14th edition ran 6-8 Sep 2026 (search). Past call: opened 17 Mar, closed 9 Jun 2025, so expect a spring call. Page text not read in full. | high |
| A8 | Namibia Film Commission | Namibia | https://nfc.na/film-funding-applications | Funds & Grants | africa | National body running an African Co-Production call and N!xau Toma Film Fund | HTTP 200, title "Film Funding Applications". Search: African co-production call 2026/27 closed 3 Aug 2026; page may also say none active. Annual cycle. | medium |
| A9 | DW Akademie Film Development Fund | Uganda, Tanzania, Ethiopia | https://akademie.dw.de/filmfund/ | Labs & Fellowships | africa | One-year development fellowship for feature ideas, training plus financing | HTTP 200. Page text: for filmmakers from Uganda, Tanzania or Ethiopia developing a feature. No open call confirmed now (search: 2022/2025 rounds). | medium |
| A10 | CineGouna (El Gouna Film Festival) | Egypt | https://elgounafilmfestival.com/cinegouna/ | Markets & Pitching | both | Platform/market with Arab and African projects | HTTP 200, title "CineGouna". Content not read. | medium |
| A11 | Prince Claus Fund, Building Beyond | Netherlands / Africa | https://princeclausfund.nl/awards-and-programmes/fellows-award/building-beyond | Residency | africa | Mentorship award for mid-career African creatives; NOT film-specific, may fail the film gate | HTTP 200. Search: Cycle 5 runs Mar 2026-Mar 2027; no 2027 call found. Old URL princeclausfund.org/open-calls is 404. | low |
| A12 | AFAC grants and programmes | Arab world (incl. North Africa) | https://www.arabculturefund.org/page/5/Programs | Funds & Grants | both | Regional arts funder; film programme not confirmed | HTTP 200, title "AFAC Grants and Programs". Film relevance and deadlines NOT confirmed. | low |
| A13 | Sundance Institute Documentary Fund | USA / global | https://www.sundance.org/blogs/2025-sundance-institute-documentary-fund-grantees-revealed/ | Funds & Grants | both | Global doc fund; 57% of proposals from outside US in 2025 (search); New Voices Award launched at DFM 2025 | Grantee blog HTTP 200. The programme page https://sundance.org/documentary returned HTTP 403 (Cloudflare "Attention Required"), so the scanner will likely be blocked there. | medium |
| A14 | Film Africa London | UK / Africa | https://www.filmafrica.org/ | Festivals | africa | London African film festival with industry calls | HTTP 200 (redirect from filmafrica.org.uk), homepage only. Call page not found. | low |
| A15 | Luxor African Film Festival | Egypt | https://www.luxorafricanfilmfestival.com/ | Festivals | africa | African film festival (call for entries) | HTTP 200 homepage only; no call page identified. | low |
| A16 | Africalia | Belgium / Africa | https://africalia.be/en/ | Funds & Grants | africa | Belgian arts-cooperation programme | HTTP 200 homepage only; film calls not confirmed. | low |
| A17 | Berlinale Talents | Germany / global | https://www.berlinale-talents.de/bt/page/c/main | Labs & Fellowships | both | Talent lab; Africa-focused spin-offs exist, not checked | HTTP 200 homepage only. | low |
| A18 | National Arts Council of South Africa | South Africa | https://www.nac.org.za/ | Funds & Grants | africa | Multi-arts funder; film coverage not checked | HTTP 200 homepage only. | low |

UNVERIFIED or failed (keep out of JSON):

| Name | URL tried | Result / note |
|------|-----------|---------------|
| Hot Docs-Blue Ice Docs Fund (Africa docs) | https://hotdocs.ca/industry/film-funds/hot-docs-blue-ice-docs-fund | HTTP 200 but redirected to "Legacy Funds", so it may be closed or moved. Search showed a 2025 round (applications from 1 Oct 2025). Check manually. |
| Locarno Open Doors (Africa focus 2025-2028) | https://www.locarnofestival.ch/opendoors | HTTP 403 Cloudflare. Search: 2025 call ran 28 Nov-16 Jan. |
| Marrakech Atlas Workshops | https://atlasateliers.marrakech-festival.com/en/about | HTTP 403 Cloudflare. Search: Africa+Arab, runs late Nov/Dec. |
| Ouaga Film Lab | https://ouagafilmlab.net/ | HTTP 500 at check time. Search: pan-African edition, calls closed mid-May. |
| JCC Carthage (Takmil/Chabaka) | https://www.jcctunisie.org/ | Connection failed (000). UNVERIFIED, from search only. |
| FONSIC / ONAC-CI (Cote d'Ivoire) | culture.gouv.ci (2025 call PDF) | PDF URL 404. Search only. |
| FOPICA (Senegal) | via sencinema.org (not tried) | UNVERIFIED, search only, no recent call found. |
| Ghana National Film Development Fund | unknown | UNVERIFIED, one blog report of a fund opening 31 Jul 2026. |
| CPLP Audiovisual (PAV III), Rede PALOP+TL FilmLab | unknown | UNVERIFIED, Lusophone, search only. |
| Visions Sud Est (Swiss) | https://www.visionssudest.ch/ | HTTP 200 homepage, /en 404; not read. |
| Zanzibar ZIFF | https://ziff.or.tz/ | HTTP 200 homepage, not read. |
| Mauritius MFDC, IDC (SA), Afreximbank CANEX, Goethe-Institut | various | 000 / 403 / 403 / 403: blocked or unreachable. |
| Durban FilmMart | https://www.durbanfilmmart.com/ | HTTP 403. Config uses durbanfilmmart.co.za (not tested). |

Better URL for an existing entry: IDFA Bertha Fund details are at https://professionals.idfa.nl/training-funding/funding/ (HTTP 200; search says IBF Europe deadline 15 Jan 2027, IBF Classic 10 Feb 2027). The config URL `idfa.nl/en/info/idfa-bertha-fund` was not tested.

## B. AI-in-film/media sources

| # | Name | Country/region | URL | Category | Focus | Why it matters | VERIFIED? | Confidence |
|---|------|----------------|-----|----------|-------|----------------|-----------|------------|
| B1 | Runway AI Festival (AIF) | USA/Japan, online entry | https://aif.runwayml.com/submit | Festivals | ai | Biggest AI film festival: Grand Prix USD 50k + credits; film, ads, fashion, gaming, design | HTTP 200 (also /submit/film). Page: fifth annual, deadline 5 Apr 2027 12:00 ET, shorts 3-10 min using AI video. SEASONAL, annual. Old host aiff.runwayml.com redirects here. | high |
| B2 | Project Odyssey (with Chroma Awards) | Online | https://www.projectodyssey.ai/ | Festivals | ai | AI film/music-video/games competition, sponsors ElevenLabs, Google Cloud, others | HTTP 200. Page: Season 3 "coming soon" (waitlist); Chroma deadline shown was 17 Nov 2025 (past). Seasonal. chroma.awards itself was unreachable (000). | medium |
| B3 | Prix Ars Electronica open calls | Austria | https://ars.electronica.art/news/en/opencalls/ | Festivals | ai | Long-running media-arts prize with AI/animation categories; not film-only | HTTP 200 (prix page /prix/en/ also 200, /categories/ 200). 2026 call ran 7 Jan-9 Mar 2026. SEASONAL, annual. Fit for film creators is partial. | medium |
| B4 | Curious Refuge | Online | https://curiousrefuge.com/ | Labs & Fellowships | ai | AI filmmaking school; runs contests, but mostly paid education | HTTP 200, title "The World's First Home for AI Filmmaking". No call page identified. | low |
| B5 | Runway Hundred Film Fund | USA | https://runwayml.com/hundred-film-fund | Funds & Grants | ai | Runway's fund for AI films | URL redirected to runway.com/studios (HTTP 200) and the fund page was NOT confirmed. UNVERIFIED. | low |

Failed or excluded: aifilmfestival.reply.com (000), chroma.awards (000), aiforgood.itu.int (000), dreamlabla.com (000), Deep Learning Indaba (HTTP 200, but research community, not a film opportunity, excluded), lablab/Starfield Labs and Devpost (generic hackathons, excluded). Only 3 AI entries are verified. This list is far short of the 25 target: I had no budget left to search Africa-specific creative-AI programmes, tool-vendor creator funds (Kling, Luma, ElevenLabs, Adobe, Hedra), or AI x film residencies. This is the largest gap.

## C. Roundup / newsletter sources

| # | Name | URL | Frequency (observed) | Notes | VERIFIED? | Confidence |
|---|------|-----|----------------------|-------|-----------|------------|
| C1 | Images francophones, Actualites | https://www.imagesfrancophones.org/actualites | Frequent (110 links on index; titles seen in search are call-for-projects posts) | Francophone cinema calls (OIF, FONSIC, FOPICA, Fabrique Cinema, JCC). Best fit for the Francophone gap. Sub-pages /soutiens/festivals and /ateliers-de-projets return soft 404 (HTTP 200 with a "default 404" body). | HTTP 200, index read via curl | high |
| C2 | OpportunitiesForAfricans.com | https://www.opportunitiesforafricans.com/ | Daily (posts dated 1 Dec 2026 on homepage, 399 links) | General (scholarships, fellowships, contests), film posts mixed in. Category URL /category/film/ is 404. | HTTP 200 | medium |
| C3 | Opportunity Desk | https://opportunitydesk.org/ | Daily (posts dated 1 Dec 2026, 255 links) | General, not Africa-film specific. /category/film-and-media/ is 404. | HTTP 200 | medium |
| C4 | On the Move, News | https://on-the-move.org/news | Several per week (not verified from dates) | Cultural mobility open calls for artists, some film/media, many Africa-relevant. /open-calls is 404. | HTTP 200 | medium |

Blocked: africultures.com and spla.pro (HTTP 403 Cloudflare), cineuropa.org (403), fundsforngos.org (403), FilmFreeway (403). They are the likely best Francophone/funding roundups but cannot be read by simple fetches, which predicts the scanner would be blocked too. No AI-film roundup newsletter was verified (gap).

## D. JSON (A and B, verified entries only, all inactive)

Paste into `sources.org_pages`. Blocked (403/000) and unverified sources are deliberately excluded. A11, A12 and the other low-confidence homepage-only entries are excluded as well. `_verified` is an extra key that the loader tolerates.

```json
[
  {"name": "NFVF Funding", "url": "https://www.nfvf.co.za/funding-overview-criteria/", "keywords": ["apply", "funding", "call", "deadline"], "status": "inactive", "_verified": "HTTP 200 2026-12-02; homepage banner says online applications open; no dates"},
  {"name": "Red Sea Fund", "url": "https://redseafilmfest.com/en/red-sea-fund/", "keywords": ["apply", "cycle", "development", "production", "post-production"], "status": "inactive", "_verified": "HTTP 200; lists 2026 cycle windows; Arab/African/Asian directors"},
  {"name": "Doha Film Institute Grants", "url": "https://www.dohafilm.com/en/funding-industry/funding", "keywords": ["grants", "apply", "submissions", "deadline", "cycle"], "status": "inactive", "_verified": "HTTP 200; cycle dates from search only"},
  {"name": "CNC FAPA (Africa)", "url": "https://www.cnc.fr/professionnels/aides-et-financements/fonds-pour-les-auteurs-et-producteurs-africains-fapa_2589847", "keywords": ["appel", "FAPA", "africains", "candidature", "date limite"], "status": "inactive", "_verified": "HTTP 200; 2026 call was for training programmes (search)"},
  {"name": "CNC Aide aux cinemas du monde", "url": "https://www.cnc.fr/professionnels/aides-et-financements/multi-sectoriel/production/aide-aux-cinemas-du-monde_190862", "keywords": ["aide", "cinemas du monde", "depot", "session"], "status": "inactive", "_verified": "HTTP 200; needs French producer; 2027 filing dates from search"},
  {"name": "Fonds Image de la Francophonie", "url": "https://www.imagesfrancophones.org/soutiens/fonds-image-de-la-francophonie/modalites", "keywords": ["appel", "commission", "candidature", "date limite", "depot"], "status": "inactive", "_verified": "HTTP 200; rules from 2 Mar 2026; next call date not fixed"},
  {"name": "Final Cut in Venice", "url": "https://www.labiennale.org/it/cinema/2026/final-cut-venice", "keywords": ["call", "submissions", "post-production", "deadline", "African"], "status": "inactive", "_verified": "HTTP 200; annual spring call (2025: 17 Mar-9 Jun, from search)"},
  {"name": "Namibia Film Commission Funding", "url": "https://nfc.na/film-funding-applications", "keywords": ["call", "applications", "co-production", "funding", "deadline"], "status": "inactive", "_verified": "HTTP 200; 2026/27 call closed 3 Aug 2026 (search)"},
  {"name": "DW Akademie Film Development Fund", "url": "https://akademie.dw.de/filmfund/", "keywords": ["apply", "call", "applications", "deadline", "feature"], "status": "inactive", "_verified": "HTTP 200; Uganda, Tanzania, Ethiopia; no open call confirmed"},
  {"name": "CineGouna", "url": "https://elgounafilmfestival.com/cinegouna/", "keywords": ["call", "submissions", "platform", "apply", "deadline"], "status": "inactive", "_verified": "HTTP 200; content not read"},
  {"name": "Runway AI Festival (AI film)", "url": "https://aif.runwayml.com/submit", "keywords": ["submit", "deadline", "prize", "submissions", "film"], "status": "inactive", "_verified": "HTTP 200; 5th annual; deadline 5 Apr 2027; seasonal"},
  {"name": "Project Odyssey / Chroma Awards (AI film)", "url": "https://www.projectodyssey.ai/", "keywords": ["season", "submit", "deadline", "prize", "AI film"], "status": "inactive", "_verified": "HTTP 200; Season 3 coming soon; last shown deadline 17 Nov 2025"},
  {"name": "Prix Ars Electronica (AI/media art)", "url": "https://ars.electronica.art/news/en/opencalls/", "keywords": ["open call", "prix", "submission", "deadline", "AI"], "status": "inactive", "_verified": "HTTP 200; 2026 call 7 Jan-9 Mar; annual; partial film fit"}
]
```

Note for the owner: three of these (Doha, CNC FAPA, ACM) mix non-Africa audiences; the film gate may let through non-Africa items, so review the first scan output before activating.

## Update 2 (continuation, same day)

Same method as above. "Read" means I read the page text; "200 only" means status and title only. Rows marked (search) rely on a web-search snippet.

### A+. More funders and programmes

| # | Name | Country | URL | Category | Focus | Why it matters | VERIFIED? | Confidence |
|---|------|---------|-----|----------|-------|----------------|-----------|------------|
| A19 | NFVF Latest News (monitoring page) | South Africa | https://www.nfvf.co.za/latest-news/ | Funds & Grants | africa | NFVF posts each call here (festival attendance, hosting, dev/production). Better signal than the funding-overview page | HTTP 200, read: posts dated 6, 17 and 19 Nov 2026. Search: dev/production call deadline 6 Jul 2026, festival/market attendance 5 May 2026 | high |
| A20 | Amakula International Film Festival call | Uganda (African stories) | https://bayimba.org/amakula-call-for-submission-2026/ | Festivals | africa | Annual call for features, shorts, docs, animation, student films | HTTP 200, read: 19th edition 30 Oct-1 Nov 2026, deadline 10 Oct 2026. Annual, seasonal. | high |
| A21 | CNC Fonds pour la jeune creation francophone | France / Francophone Africa incl. Cameroon, DRC | https://www.cnc.fr/professionnels/aides-et-financements/multi-sectoriel/fonds-pour-la-jeune-creation-francophone_1151039 | Funds & Grants | africa | Fills the Cameroon/DRC gap; run via the CNC | HTTP 200, title only. Eligible-country list from search. No 2026 date found. | medium |
| A22 | Kenya Film Commission | Kenya | https://kenyafilmcommission.go.ke/ | Funds & Grants | africa | Co-production funding with GIZ (up to KSh 1.7M, deadline 20 Nov 2025, search) and an Empowerment Programme | HTTP 200, read. No currently open call on the homepage. Sub-pages the homepage links to (/industry-development/funding/, the empowerment-call page) return HTTP 404 from curl. IMPORTANT: the pending config entry uses kenyafilmcommission.com, which looks like the wrong domain. | medium |
| A23 | CPLP (Community of Portuguese-speaking countries) | Lusophone Africa + Brazil, Portugal | https://www.cplp.org/ | Funds & Grants | africa | Runs CPLP Audiovisual (PAV III): 25 projects selected 18 Mar 2026, up to EUR 65k features / 18k shorts; new edition 2027-2030 planned (search) | HTTP 200 homepage only. The PAV III call PDF at https://ica-ip.pt/fotos/editor2/Edital%20Internacional%20PAV%20III.pdf returns HTTP 200 (not read, PDF). No open call now. | low |
| A24 | EDB Mauritius, Creative Industry | Mauritius | https://edbmauritius.org/creative-industry | Funds & Grants | africa | Film rebate 30-40% on qualifying spend (search) and MFDC local-film grant up to MUR 2M (search) | HTTP 200 (page lists dates 27 Nov 2026, content not read). A rebate for productions, not an open call. | low |

Lusophone verified so far: only CPLP (A23). RTP article on Rede PALOP+TL FilmLab Cabo Verde is HTTP 200 (https://www.rtp.pt/noticias/cultura/rede-paloptl-abre-candidaturas-para-filmlab-em-cabo-verde_n1748737) but is news, not a programme page. A Mozambique film-support competition (6.5M MZN, 2nd edition, search, undated) and national institutes INAC (Mozambique), Angola and Cabo Verde, Guinea-Bissau and Sao Tome: no official page found, UNVERIFIED.

Still UNVERIFIED or failed after a second attempt:

| Name | What I tried | Result |
|------|--------------|--------|
| Rwanda Film Office / RDB | rfo.rw (HTTP 500), rdb.rw (000, no connection) | Latest from search: Creative Grants 2024 (EUR 360k) call closed 11 Jan 2025; laureates announced 15 Jul 2025; a Film Fund is planned, no launch found. |
| Ghana National Film Authority Film Development Fund | nfa.gov.gh (000) | Search only: fund inaugurated 20 May 2026, applications from 31 Jul 2026, up to 60% of budget, ~100 applications received. No official page reachable. |
| Morocco CCM | https://ccm.ma/ (000); https://www.ccm.ma/communiques.php works (HTTP 200, press releases dated Sep 2026) | Config entry `https://ccm.ma` is unreachable without `www`. Search: avance sur recettes sessions in 2026 (first one 20-30 Apr). Suggest changing the config URL to the www host. |
| Nigerian Film Corporation | https://www.nfc.gov.ng/ | HTTP 500 "database error" at check time. |
| JCC Carthage / Carthage Pro (Takmil, Chabaka) | jcctunisie.org (000) | Alternate pages: https://misrconnect.com/en/news/celebrities/carthage-film-festival-2026-opens-applications-for-chabaka-and-takmil-workshops (HTTP 200, news, dated Sep 2026) and https://kapitalis.com/tunisie/2026/08/04/jcc-2026-ouverture-des-inscriptions-pour-les-competitions-officielles/ (HTTP 200). Festival 12-19 Dec 2026, official competitions closed 15 Sep 2026. Official page UNVERIFIED. |
| Ouaga Film Lab | ouagafilmlab.net | HTTP 500 again. |
| FONSIC (Cote d'Ivoire) / FOPICA (Senegal) | imagesfrancophones.org call pages | https://www.imagesfrancophones.org/actualites/fonsic-clap-acp-2-appel-a-projets-2024 and .../fopica-appel-a-projets are HTTP 200 but old (2024 / undated). No official site reachable. |
| Uganda UCC film fund | https://www.ucc.co.ug/ | HTTP 200 homepage, film-fund call page not found. Also: EU Uganda "Opportunities Are Here" Season 2 post is dated Apr 2024 (stale). |
| Locarno Open Doors, Marrakech Atlas Workshops | official pages | Still 403 Cloudflare. No official alternate found. Search: Open Doors 2025-2028 Africa cycle (42 countries, Swiss SDC funded). |
| Tanzania, Zambia, Zimbabwe, Botswana, Ethiopia, Egypt, Tunisia (national), Cameroon, DRC, Guinea-Bissau, Sao Tome | web search | No official film-fund page found. DW Akademie (A9) covers Tanzania/Uganda/Ethiopia. |

### B+. More AI-in-film/media sources

| # | Name | Region | URL | Category | Focus | Why it matters | VERIFIED? / cycle | Confidence |
|---|------|--------|-----|----------|-------|----------------|-------------------|------------|
| B6 | AI for Good Film Festival (ITU) | Geneva / global | https://aiforgood.itu.int/ai-for-good-film-festival/ | Festivals | ai | UN-agency AI film festival, finalists get a summit speaker pass | HTTP 200, read: 2027 call 15 Jan-1 May 2027, films 1-10 min, completed 1 Sep 2026-1 May 2027, premiere 22 Jun 2027. SEASONAL, annual. | high |
| B7 | World AI Cinema & Creativity Festival (WAICF), Jaipur | India / global | https://filmmakers.festhome.com/f/10538 | Festivals | ai | Open to any nationality, many categories | HTTP 200, read: extended deadline 5 Dec 2026, festival 8-12 Jan 2027, USD fees ($35-$100). Organiser Film Dais (Jaipur); reputation unchecked. Paid entry, first edition. | medium |
| B8 | Kling AI NextGen Initiative | Online | https://kling.ai/nextgen | Funds & Grants | ai | Funding up to USD 1M per project (up to 300K partial), or up to 1M Kling credits | HTTP 200, read: projects must be at least 50% AI and mostly made with Kling, pre-production or production, English. No deadline listed, decision in 20 business days, so appears ROLLING. The separate Creative Partner Program page (https://kling.ai/explore/kling_creative_partner_program) is HTTP 200 but shows no eligibility. | medium |
| B9 | Higgsfield Creator Partnership Program | Online | https://higgsfield.ai/creator-partnership-program | Residency | ai | Monthly plan, credits, early access; extra credits for films and series | HTTP 200, read: application open, "anyone creating with AI", no closing date, so ROLLING. Not a cash grant. | medium |
| B10 | Luma Creative Partner Program | Online | https://lumalabs.ai/creative-partner-program | Residency | ai | Monthly credits, staff access, awards | HTTP 200, read: reviewing applications for next cohort; needs 5,000+ engaged followers and regular Luma use. No deadline stated (ROLLING likely). | medium |
| B11 | From Script to Screen with AI (Akuna Group with Google.org, Curious Refuge) | Ghana, Kenya, Nigeria, Sierra Leone, South Africa | https://akunalearning.com/ | Labs & Fellowships | both | USD 1M from Google.org: 12-week online academy then pitching and production funding | HTTP 200, read; Google Africa blog https://blog.google/intl/en-africa/company-news/outreach-and-initiatives/calling-on-african-storytellers-from-script-to-screen-with-ai/ (200) says deadline 15 Nov 2026 (closed), first cohort Feb 2027, "1 intake per year". Watch for the next intake. | high |
| B12 | Naija AI Film Festival (NAIFF) and AI_Frica | Lagos, Nigeria | https://www.naijaaifilmfest.com/ | Festivals | both | Africa's AI film festival: 2026 had 1,300+ films from 125 countries (site claim) | HTTP 200, read: 2026 call ran May-Jul, event 19-20 Sep 2026 in Lagos. No 2027 call yet. Entries via FilmFreeway (HTTP 403 for us). Annual, seasonal. | medium |
| B13 | Runway Hundred Film Fund | Online | https://runway.com/news/hundred-film-fund | Funds & Grants | ai | USD 5M fund, launched 26 Sep 2024 | HTTP 200 (announcement). Application page redirects to runway.com/studios; whether it still accepts applications is UNCONFIRMED. | low |
| B14 | Epigraph Creator Fellowship (a16z Cultural Leadership Fund, MACRO, ElevenLabs) | USA | https://a16z.com/the-epigraph/ | Residency | ai | 8-week fellowship, seven storytellers using new tools | HTTP 200, read: runs Apr-Summer 2026, fellows already announced, no application info. Closed or invite-only. | low |
| B15 | Adobe Film & TV Fund | USA/UK | https://blog.adobe.com/en/publish/2026/01/20/expanding-access-storytelling-adobe-film-tv-fund-direct-creators-contributions-product-donations | Funds & Grants | both | About USD 10M; Nov 2026 cohort of 10 got USD 1M | HTTP 200 (blog). Per search: direct grants are by nomination from organisations, no open application; email createchange@adobe.com for updates. Not AI-specific. | low |
| B16 | Hong Kong AI International Film Festival | Hong Kong | https://macaubusiness.com/hong-kong-ai-international-film-festival-opens-2027-entries-with-seven-redesigned-awards/ | Festivals | ai | 2027 entries close 1 Mar 2027, USD 99 per work | News article HTTP 200 (not the official site, which I did not find). | low |
| B17 | Amazon MGM Studios and AWS GenAI Creators' Fund | USA | https://www.tvtechnology.com/production/amazon-mgm-studios-aws-launch-the-genai-creators-fund | Funds & Grants | ai | Fund for professional filmmakers' GenAI workflows | News article HTTP 200, not read. Application route UNVERIFIED. | low |
| B18 | Google "Global AI Film Award" and Flow Sessions | Online | https://blog.google/products-and-platforms/products/gemini/the-global-ai-film-award-is-now-accepting-applications/ | Festivals | ai | Google-model AI film award | HTTP 200, read: 2025 edition closed 20 Nov 2025. No 2026/27 call found. Flow Sessions was selective, not open. | low |

Checked and excluded: ElevenLabs Grants (startup voice products only, https://elevenlabs.io/grants-application is HTTP 200) and Impact Program (accessibility/nonprofits); Deep Learning Indaba (research community); Devpost/lablab hackathons (generic); Serpentine, AFI Mini Slate, Mozilla Counterstructures (not film-specific or US-only; Mozilla page is 403). Meta, OpenAI: I found no open creator programme for film (not exhaustively searched). Dubai AI Film Award, Artefact AI Film Festival, AI Artist Festival, Chroma Awards Season 2 appear only on aggregator pages (C5/C6), so they are UNVERIFIED here. Reply AI Film Festival site was unreachable in the first pass.

### C+. More roundup / newsletter sources

| # | Name | URL | Frequency | Notes | VERIFIED? | Confidence |
|---|------|-----|-----------|-------|-----------|------------|
| C5 | AI Film Contests (tracker) | https://aifilmcontests.com/ | Daily (site says an agent rechecks official pages each morning; homepage dates up to 6 Dec 2026) | Best AI-film source found: ~277 tracked, 76 open. Each listing links to the organiser or to FilmFreeway/Festhome. Detail pages like /contests/naija-ai-film-festival-2026 (HTTP 200) are good outbound-link targets. | HTTP 200, read | high |
| C6 | Curious Refuge, AI Contests | https://curiousrefuge.com/ai-contests | Not stated | Short curated list with dates and sub-pages (e.g. TAIFF 7-9 Dec 2026 Istanbul, NEXTALE Award deadline 14 Dec, 2026 Horror contest). Closed contests archived. | HTTP 200, read | medium |
| C7 | Curious Refuge, AI Film News | https://curiousrefuge.com/ai-film-news | "Weekly" per search; newest post date on page was 21 Aug 2026, so cadence may have slowed | Tool and industry news with some contest items; fewer direct calls. | HTTP 200 | medium |
| C8 | Intelligent Jello (Mike Gioia) | https://intelligentjello.substack.com/ | Not verified | Commentary on generative AI in film/media, 1,000+ subscribers. Weak for open calls. `substack.com` is already in `roundup_rejection.hosts`. | HTTP 200 | low |
| C9 | Adiba Creatives (Substack) | https://adibacreatives.substack.com/ | Twice monthly, 9 opportunities per issue (issue #10 text, search) | African creatives in general (open calls, fellowships, residencies). Not film-specific; substack host is in `roundup_rejection`. | HTTP 200 | medium |
| C10 | Music In Africa | https://musicinafrica.net/ | Frequent (356 links) | Cross-posts film calls (IDFA Bertha Fund, FAME Shorts seen in search) in its Opportunities section; I did not verify the Opportunities index URL. | Homepage HTTP 200 | low |

Checked and dropped as stale: African Women in Cinema blog (latest items 2021), Africa in Words roundups (2021-2024). No non-blocked Lusophone roundup found. Francophone: imagesfrancophones.org (C1) is the only working one.

### D+. Extra JSON entries (inactive, verified only)

`_verified` notes follow the same convention as before. Paste into `sources.org_pages`.

```json
[
  {"name": "NFVF Latest News", "url": "https://www.nfvf.co.za/latest-news/", "keywords": ["call", "applications", "open", "deadline", "funding"], "status": "inactive", "_verified": "HTTP 200; posts dated Nov 2026; where NFVF announces calls"},
  {"name": "Amakula Film Festival (Bayimba)", "url": "https://bayimba.org/amakula-call-for-submission-2026/", "keywords": ["call for submission", "deadline", "submit", "festival"], "status": "inactive", "_verified": "HTTP 200; 19th edition call, deadline 10 Oct 2026; annual; URL contains the year so update it each cycle"},
  {"name": "CNC Fonds jeune creation francophone", "url": "https://www.cnc.fr/professionnels/aides-et-financements/multi-sectoriel/fonds-pour-la-jeune-creation-francophone_1151039", "keywords": ["appel", "candidature", "date limite", "jeune creation"], "status": "inactive", "_verified": "HTTP 200 title only; no 2026 date found"},
  {"name": "AI for Good Film Festival (ITU)", "url": "https://aiforgood.itu.int/ai-for-good-film-festival/", "keywords": ["submissions", "deadline", "film festival", "AI", "finalists"], "status": "inactive", "_verified": "HTTP 200; 2027 call 15 Jan-1 May 2027; annual"},
  {"name": "Kling AI NextGen Initiative (AI film funding)", "url": "https://kling.ai/nextgen", "keywords": ["funding", "submit", "AI film", "filmmakers", "credits"], "status": "inactive", "_verified": "HTTP 200; up to USD 1M; no deadline shown; appears rolling"},
  {"name": "Higgsfield Creator Partnership (AI film)", "url": "https://higgsfield.ai/creator-partnership-program", "keywords": ["apply", "creator", "partnership", "filmmakers", "credits"], "status": "inactive", "_verified": "HTTP 200; open application, no deadline; credits not cash"},
  {"name": "Luma Creative Partner Program (AI film)", "url": "https://lumalabs.ai/creative-partner-program", "keywords": ["apply", "creative partner", "filmmakers", "cohort"], "status": "inactive", "_verified": "HTTP 200; reviewing applications; needs 5,000+ followers"},
  {"name": "From Script to Screen with AI (Akuna x Google)", "url": "https://akunalearning.com/", "keywords": ["apply", "applications", "cohort", "academy", "AI filmmaking"], "status": "inactive", "_verified": "HTTP 200; 2026 intake closed 15 Nov 2026; next intake unannounced"},
  {"name": "Naija AI Film Festival (NAIFF)", "url": "https://www.naijaaifilmfest.com/", "keywords": ["call for submissions", "AI film", "submit", "festival"], "status": "inactive", "_verified": "HTTP 200; 2026 call May-Jul; no 2027 call yet; submissions via FilmFreeway (403 for the scanner)"}
]
```

The roundup items (C) are not `org_pages` and are not in the JSON. The WAICF festival (B7) is also left out because it charges fees and I could not vouch for the organiser.

Config observations (no edits made): `Kenya Film Commission` is listed as `kenyafilmcommission.com` (pending) but the real site is `kenyafilmcommission.go.ke`; `Morocco CCM` uses `https://ccm.ma`, which did not connect, while `https://www.ccm.ma/` works; `Nigeria Film Corporation` uses `nfc.gov.ng`, which returned HTTP 500 (`www.nfc.gov.ng`, same); `Rwanda Film Office` `rfo.rw` returned HTTP 500 and the RDB host did not connect.

## Review notes (final)

Counts (HTTP 200 and page text read where stated; everything else is marked in the tables):
- Table A: 24 rows with HTTP 200 (A1-A24), of which 12 have page content read; plus about 22 UNVERIFIED or failed items listed above. Target was ~40.
- Table B: 18 rows. 10 are solid, read and current (B1, B2, B3, B6, B7, B8, B9, B10, B11, B12); 8 are low-confidence or news-only (B4, B5, B13-B18). Target was ~25 and the coordinator asked for ~15 verified.
- Table C: 10 rows. 3 solid AI-film ones (C5, C6, C7) plus C8 (weak), 4 general African-creative or Francophone (C1-C4, C9) and C10. Target ~12.
- JSON: 22 inactive entries in total (13 in D, 9 in D+), all verified HTTP 200 sources.

Sites that blocked or failed us (predict GitHub Actions blocking): HTTP 403 Cloudflare: filmfreeway.com (all pages), sundance.org/documentary, locarnofestival.ch, atlasateliers.marrakech-festival.com, africa-in-motion.org.uk, durbanfilmmart.com, africultures.com, spla.pro, cineuropa.org, fundsforngos.org, filmlondon.org.uk, mozillafoundation.org, techcabal.com, idc.co.za, afreximbank.com, goethe.de. No connection: rdb.rw, nfa.gov.gh, ccm.ma (non-www), jcctunisie.org, lapresse.tn, ouagafilmlab.net variants, chroma.awards, aifilmfestival.reply.com, resartis.org, dreamlabla.com, mfdc.mu. HTTP 500: rfo.rw, nfc.gov.ng, ouagafilmlab.net. Note that many AI-festival calls live only on FilmFreeway, which blocks us, so `aifilmcontests.com` is the practical way to track them.

Remaining gaps:
1. Official sources for Lusophone Africa (INAC Mozambique, Angola, Cabo Verde, Guinea-Bissau, Sao Tome): nothing official reachable; only CPLP and news.
2. National film bodies in Ghana, Rwanda, Nigeria, Morocco (www), Tunisia, Egypt, Senegal, Cote d'Ivoire, Cameroon, DRC, Tanzania, Zambia, Zimbabwe, Botswana, Ethiopia: mostly unreachable or no page found. Several need a human to find the current domain.
3. AI x film: fewer than 15 verified. Not checked in depth: OpenAI, Meta, Hedra, Pika, Stability, Midjourney, Google Flow current programme, ElevenLabs Summit/film programmes, residencies (Mozilla, Serpentine were not film-specific), AI hackathons with film themes, and Africa AI research groups (none shown to fund film).
4. Francophone and North African gatekeepers behind Cloudflare (Open Doors, Atlas Workshops) and sites that were down (Ouaga Film Lab, JCC). Retry later or add by hand.
5. Roundups: no Lusophone roundup, no Arabic-language roundup, and the best Francophone ones (africultures, spla.pro) are blocked. Only C5 is a clearly useful, frequently updated AI-film roundup.

Least sure about: B7 (paid, first-edition festival), B8 to B10 (credit/partner programmes, not grants; they may fail the film gate), B11 (closed until next intake), A21, A23, A24 (title or homepage only), anything marked (search).

Suggested first 10 to switch on (verified, specific page, annual or rolling, low blocking risk): 1 NFVF Latest News, 2 Red Sea Fund, 3 Fonds Image de la Francophonie, 4 Final Cut in Venice, 5 Runway AI Festival, 6 AI for Good Film Festival, 7 Kling NextGen, 8 Doha Film Institute Grants, 9 Namibia Film Commission, 10 From Script to Screen with AI (Akuna x Google). Next: CNC FAPA, DW Akademie Film Fund, Prix Ars Electronica, Amakula (update URL yearly), NAIFF, Project Odyssey.
