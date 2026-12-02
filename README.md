# Film Resource Africa (FRA)

A curated directory of global screenwriting labs, co-production funds, pitch forums, and industry news for African creators. Built with Next.js, Supabase, and deployed on Vercel.

## Getting Started

```bash
npm install
npm run dev
```

Open [http://localhost:3000](http://localhost:3000) to view the site.

### Environment Variables

Create `.env.local` with:

```
NEXT_PUBLIC_SUPABASE_URL=<supabase-url>
NEXT_PUBLIC_SUPABASE_ANON_KEY=<anon-key>
SUPABASE_SERVICE_ROLE_KEY=<service-role-key>
RESEND_API_KEY=<resend-api-key>
NEXT_PUBLIC_SITE_URL=https://film-resource-africa.com
```

## Architecture

- **Framework**: Next.js (App Router, Server Components)
- **Database**: Supabase (PostgreSQL)
- **Email**: Resend
- **Deployment**: Vercel
- **Styling**: Tailwind CSS

### Key directories

```
src/
  app/             # Pages and server actions
    actions.ts     # Supabase queries (opportunities, news, partners, etc.)
    admin/         # Admin dashboard (auth-gated)
    submit/        # Public opportunity submission form
  components/      # Client components (HomeClient, DirectoryClient, AdminClient, etc.)
scanner/                 # Opportunity registry scanner (discover, monitor, report)
scan_opportunities.mjs   # News pipeline (legacy monolith, --news-only --enrich)
```

## Content Pipeline

Opportunities are managed as a registry: the `opportunities` table, with a `focus` tag (`africa` | `ai` | `both`) and per-row monitoring fields (`next_check_at`, `check_fail_count`, `health`). Three jobs in `scanner/` run on GitHub Actions (none uses Anthropic: rules-only classifier, Brave Search for web search, Gmail parked): `discover.mjs` (adds new candidates as `pending`), `monitor.mjs` (re-checks due rows) and `report.mjs` (weekly health report). News still comes from `scan_opportunities.mjs --news-only --enrich` (`daily-scan.yml`), which uses Playwright enrichment. See `docs/superpowers/specs/2026-12-01-opportunity-registry-design.md`.

```bash
node scanner/discover.mjs [--dry-run] [--limit=n]
node scanner/monitor.mjs [--dry-run] [--ids=1,2,3] [--budget-minutes=20]
node scanner/report.mjs [--dry-run]
npm run test:scanner
```

The sections below describe the news scanner (`scan_opportunities.mjs`).

### How it works

```
┌─────────────┐   ┌───────────┐   ┌───────────┐   ┌───────────────┐
│  RSS Feeds  │   │   Gmail   │   │ Web Search│   │ Org Pages     │
│ (AFP, etc.) │   │ Newsletters│  │ (DuckDuck)│   │ (Realness...) │
└──────┬──────┘   └─────┬─────┘   └─────┬─────┘   └──────┬────────┘
       │                │               │                 │
       └────────────────┴───────┬───────┴─────────────────┘
                                │
                        ┌───────▼───────┐
                        │ Deduplicate   │
                        │ & Filter      │
                        └───────┬───────┘
                                │
                        ┌───────▼───────┐
                        │ Insert into   │
                        │ Supabase      │
                        │ (pending)     │
                        └───────┬───────┘
                                │
                     ┌──────────▼──────────┐
                     │ Playwright Enrich   │  ← --enrich flag
                     │ (headless Chromium) │
                     └─────────────────────┘
```

### Usage

```bash
# Full scan + insert: disabled by default (opportunities now come from scanner/discover.mjs).
# Exits 1 unless --news-only, --dry-run or --allow-opportunity-writes is passed.
node scan_opportunities.mjs --allow-opportunity-writes

# Scan only, no database writes
node scan_opportunities.mjs --dry-run

# Only scan for news, skip opportunity search
node scan_opportunities.mjs --news-only

# Scan + insert + Playwright enrichment pass
node scan_opportunities.mjs --news-only --enrich
```

### Playwright Enrichment (`--enrich`)

Some news sources (notably African Film Press) are JS-rendered single-page applications. A regular HTTP fetch only gets a shell HTML — the article content is rendered client-side. The `--enrich` flag adds a post-insert pass that uses **Playwright** (headless Chromium) to:

1. **Enrich thin news articles** — opens each article URL in a real browser, waits for JS to render, then extracts paragraph content from the hydrated DOM. Updates `content` and `summary` in Supabase.
2. **Enrich opportunity fields** — visits each opportunity's source page and scrapes structured data (deadline, eligibility, benefits, format, category, cost) to replace "To be confirmed" placeholders.

#### Setup

```bash
npm install playwright
npx playwright install chromium
```

If Playwright isn't installed, the enrichment step is silently skipped and the scanner runs as normal.

#### How it extracts content

- Tries semantic selectors: `article p`, `[class*="content"] p`, `main p`
- Falls back to all substantial `<p>` elements (filtered for junk like cookie banners)
- Last resort: largest text block in `div`/`section` elements
- Strips trailing noise (share buttons, related articles, newsletter CTAs)

### Data flow summary

| Source | Inserts as | Enrichment |
|---|---|---|
| RSS feeds (AFP, Sinema Focus, etc.) | News (`industry_news`, published) | Playwright scrapes full article body |
| Web search (Brave Search API, `BRAVE_SEARCH_API_KEY`) | Opportunities (`pending`) | Playwright fills deadline/eligibility/format |
| Key org pages | Opportunities (`pending`) | Same as above |
| Gmail newsletters | Email leads (logged) | Manual review |

## Admin Dashboard

Accessible at `/admin` (password-protected). Supports:

- **Opportunities**: Approve/reject pending submissions, edit fields, delete
- **Spotlight / News**: Publish/unpublish, edit content, manage categories
- **Industry Directory**: Approve company/crew listings
- **Call Sheet**: Manage crew job listings
- **Partners**: Add/edit sponsor logos and tiers

## Deployment

Deployed on Vercel. Push to `main` triggers automatic deployment.

```bash
vercel --prod
```
