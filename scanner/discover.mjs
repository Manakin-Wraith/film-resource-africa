/**
 * FRA opportunity discovery job.
 *
 * Collects opportunity candidates (web search via the Brave Search API, key organisation pages; Gmail
 * newsletters when un-parked), runs dedup -> relevance gate -> page fetch -> RULES-ONLY focus classifier
 * (scanner/lib/classify.mjs; no LLM anywhere in this job), and inserts survivors as
 * `pending` (or `unverified` / `needs_enrichment` per the anti-invention rail) with `focus`
 * and `next_check_at = now` when the registry migration has been applied.
 *
 * Usage:
 *   node scanner/discover.mjs                 # live: inserts, records scanner_runs, emails admin
 *   node scanner/discover.mjs --dry-run       # no Supabase writes, no email, no logo downloads
 *   node scanner/discover.mjs --limit=10      # process at most 10 candidates after collection
 *
 * Needs .env.local (or process.env): NEXT_PUBLIC_SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY;
 * BRAVE_SEARCH_API_KEY for web search (missing -> reported as a skipped source); optional RESEND_API_KEY.
 *
 * Gmail is parked with `sources.gmail.enabled: false` in scanner_config.json. The Claude-based email
 * extractor was deleted: enabling Gmail reports 'gmail: no extractor available' until a non-Anthropic
 * extractor exists.
 * Web search results are only leads: every page is still fetched and classified downstream.
 */
import { browserContextOptions, browserHeaders } from './lib/browser.mjs';
import { classifyFetchFailure, scrubUrls } from './lib/fetchfail.mjs';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { loadScannerConfig } from './lib/config.mjs';
import { createDb, hasRegistryColumns, loadEnv, recordRun } from './lib/db.mjs';
import { isDuplicate, isJunkTitle, hasOpportunitySignal, normalizeUrl } from './lib/dedup.mjs';
import {
  extractDomain, setExcludeDomains, isExcludedDomain, isNonCanonicalSource, isNewsArticleUrl,
  detectCountry, detectGeoScope, regexExtractFields, parseDeadlineToDate, looksBlocked,
} from './lib/extract.mjs';
import { classifyCandidate, RULES_VERSION } from './lib/classify.mjs';
import { expandQuery, followLeads, parseFeed, safeFetch } from './lib/leads.mjs';

const nativeFetch = globalThis.fetch;
const UA = 'Mozilla/5.0 FRA-Scanner/1.0';

// ─── Small helpers ───────────────────────────────────────────────────────────

export function parseArgs(argv) {
  const limitArg = argv.find(a => a.startsWith('--limit='));
  const limit = limitArg ? parseInt(limitArg.split('=')[1], 10) : null;
  return { dryRun: argv.includes('--dry-run'), limit: Number.isFinite(limit) && limit > 0 ? limit : null };
}

const escapeHtml = (v) => String(v ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

function decodeEntities(str) {
  if (!str) return str;
  return str
    .replace(/&amp;/g, '&')
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(parseInt(n, 10)))
    .replace(/&#x([0-9a-fA-F]+);/g, (_, n) => String.fromCharCode(parseInt(n, 16)))
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'")
    .replace(/&rsquo;/g, '’').replace(/&lsquo;/g, '‘').replace(/&rdquo;/g, '”').replace(/&ldquo;/g, '“')
    .replace(/&mdash;/g, '—').replace(/&ndash;/g, '–').replace(/&hellip;/g, '…').replace(/&nbsp;/g, ' ');
}

const PLATFORM_DOMAINS = new Set([
  'lnkd.in', 'linkedin.com', 'facebook.com', 'fb.com', 'filmfreeway.com',
  'forms.gle', 'docs.google.com', 'airtable.com', 'bit.ly', 't.co',
  'tinyurl.com', 'ow.ly', 'youtube.com', 'youtu.be', 'twitter.com',
  'x.com', 'instagram.com', 'eventbrite.com', 'submittable.com',
]);
const isPlatformDomain = (d) => !!d && (PLATFORM_DOMAINS.has(d) || PLATFORM_DOMAINS.has(d.replace(/^[^.]+\./, '')));

async function validateUrl(url) {
  if (!url) return false;
  try {
    const res = await safeFetch(url, { method: 'HEAD', headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(10000) });
    return res.ok || res.status === 405;
  } catch { return false; }
}

// ─── Logo / OG image (never called in dry-run) ───────────────────────────────

const LOGOS_DIR = join(process.cwd(), 'public', 'logos');

async function fetchLogoForUrl(url) {
  const domain = extractDomain(url);
  if (!domain || isPlatformDomain(domain)) return null;
  const localPath = `/logos/${domain}.png`;
  const localFile = join(LOGOS_DIR, `${domain}.png`);
  if (existsSync(localFile)) return localPath;
  try {
    const res = await nativeFetch(`https://www.google.com/s2/favicons?domain=${domain}&sz=128`, { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(8000) });
    if (!res.ok) return null;
    const buf = Buffer.from(await res.arrayBuffer());
    if (buf.length < 200) return null;
    if (!existsSync(LOGOS_DIR)) mkdirSync(LOGOS_DIR, { recursive: true });
    writeFileSync(localFile, buf);
    return localPath;
  } catch { return null; }
}

async function fetchOgImageForUrl(url) {
  const domain = extractDomain(url);
  if (!domain || isPlatformDomain(domain)) return null;
  try {
    let u = url.trim();
    if (!u.startsWith('http')) u = 'https://' + u;
    const res = await safeFetch(u, { headers: { 'User-Agent': UA, Accept: 'text/html' }, signal: AbortSignal.timeout(10000) });
    if (!res.ok) return null;
    const html = await res.text();
    const patterns = [
      /<meta[^>]+property=["']og:image["'][^>]+content=["']([^"']+)["']/i,
      /<meta[^>]+content=["']([^"']+)["'][^>]+property=["']og:image["']/i,
      /<meta[^>]+name=["']twitter:image["'][^>]+content=["']([^"']+)["']/i,
      /<meta[^>]+content=["']([^"']+)["'][^>]+name=["']twitter:image["']/i,
    ];
    for (const p of patterns) {
      const m = html.match(p);
      if (m && m[1] && m[1].length > 15 && !m[1].includes('placeholder')) return m[1].startsWith('http') ? m[1] : new URL(m[1], u).href;
    }
    return null;
  } catch { return null; }
}

// ─── Page fetch (text for the classifier + regex fields) ─────────────────────

async function fetchPageText(url) {
  if (!url) return '';
  try {
    const res = await safeFetch(url, { headers: browserHeaders(), signal: AbortSignal.timeout(12000) });
    if (!res.ok) return '';
    const html = await res.text();
    const text = html
      .replace(/<script[\s\S]*?<\/script>/gi, '').replace(/<style[\s\S]*?<\/style>/gi, '')
      .replace(/<[^>]+>/g, ' ').replace(/\s{2,}/g, ' ').trim().slice(0, 6000);
    // Bot/challenge pages carry no opportunity content.
    if (/verif(y|ying) you are|cloudflare|just a moment|enable javascript|browser check/i.test(text.slice(0, 300))) return '';
    return text;
  } catch { return ''; }
}

// ─── Source: Gmail (parked) ──────────────────────────────────────────────────
// The Claude-based email extractor was removed with the Anthropic dependency. Gmail is parked by config
// (sources.gmail.enabled=false); if it is switched on without a replacement extractor the run reports it
// as a skipped source and makes no network call.

export const isGmailEnabled = (config) => config?.sources?.gmail?.enabled !== false;

// Returns { items, skipped, parked }.
export function collectGmail(config) {
  if (!isGmailEnabled(config)) {
    console.log('  ⏸ Gmail is parked by config (sources.gmail.enabled=false); skipping');
    return { items: [], skipped: [], parked: ['gmail'] };
  }
  return { items: [], skipped: ['gmail: no extractor available (the Anthropic-based email extractor was removed); write a non-Anthropic extractor before enabling Gmail'], parked: [] };
}

// ─── Source: web search (Brave Search API) ───────────────────────────────────
// Docs: https://api-dashboard.search.brave.com/documentation/services/web-search
// GET /res/v1/web/search?q=&count=  header X-Subscription-Token; response web.results[].{title,url,description}.
// Limits (rate-limiting guide): 429 RATE_LIMITED = per-second limit, 429 QUOTA_LIMITED = monthly quota,
// 402 = credit/usage limit. Free credit is ~1,000 requests/month ($5 at $5 per 1,000), see scanner_config.json.

export const BRAVE_ENDPOINT = 'https://api.search.brave.com/res/v1/web/search';
export const DEFAULT_QUERIES_PER_RUN = 12;    // x 2 runs/day x 30 days = 720 requests/month, under ~1,000 free
export const DEFAULT_MIN_INTERVAL_MS = 1100;  // stays under a 1 request/second limit
export const DEFAULT_RESULTS_PER_QUERY = 10;
export const SNIPPET_MAX = 300;

export function buildBraveRequest(query, { count = DEFAULT_RESULTS_PER_QUERY, apiKey } = {}) {
  const qs = new URLSearchParams({ q: query, count: String(count), text_decorations: 'false' });
  return { url: `${BRAVE_ENDPOINT}?${qs}`, init: { method: 'GET', headers: { Accept: 'application/json', 'X-Subscription-Token': apiKey } } };
}

// Strip tags (<strong> match markup) and entities, collapse whitespace, cap length.
export function cleanSnippet(raw) {
  // Decode first, then strip tags, so an escaped &lt;script&gt; cannot survive as a literal tag.
  const text = decodeEntities(String(raw ?? '')).replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();
  return text.length > SNIPPET_MAX ? `${text.slice(0, SNIPPET_MAX - 1).trimEnd()}…` : text;
}

// Words from a URL path ("/apply-film-grant-2027" -> "apply film grant 2027"): extra evidence for the
// signal/relevance gates beyond the title and a short snippet.
export function urlPathWords(url) {
  try {
    const path = decodeURIComponent(new URL(url).pathname);
    return path.replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
  } catch { return ''; }
}

// Text the signal/relevance gates see for a lead: title + snippet, plus URL path words for web-search leads.
export function gateText(item) {
  const extra = item.source === 'Web Search' ? urlPathWords(item.url) : '';
  return { title: item.title, snippet: [item.snippet, extra].filter(Boolean).join(' ') };
}

// Brave response -> lead items (http/https only, deduped by normalised URL).
export function parseBraveResponse(data) {
  const results = Array.isArray(data?.web?.results) ? data.web.results : [];
  const items = [];
  const seen = new Set();
  for (const r of results) {
    if (!r?.url || !r.title || !/^https?:\/\//i.test(r.url)) continue;
    const key = urlKey(r.url);
    if (seen.has(key)) continue;
    seen.add(key);
    items.push({ title: cleanSnippet(r.title), url: r.url, snippet: cleanSnippet(r.description), source: 'Web Search', type: 'opportunity' });
  }
  return { items };
}

// Maps an error response to a message. fatal = no later query in this run can succeed (bad key, no quota/credit).
export function braveHttpError(status, bodyText) {
  if (status === 401 || status === 403) return { fatal: true, error: `Brave Search API key rejected (HTTP ${status}); check BRAVE_SEARCH_API_KEY` };
  if (status === 402) return { fatal: true, error: `Brave Search credit/usage limit reached (HTTP 402${/USAGE_LIMIT/i.test(bodyText) ? ' USAGE_LIMIT_EXCEEDED' : ''}); add credits or raise the limit` };
  if (status === 429 && /QUOTA_LIMITED/i.test(bodyText)) return { fatal: true, error: 'Brave Search monthly quota exhausted (HTTP 429 QUOTA_LIMITED); resets next calendar month (UTC)' };
  if (status === 429) return { fatal: false, error: 'Brave Search rate limited (HTTP 429 RATE_LIMITED); too many requests per second' };
  return { fatal: false, error: `Brave Search HTTP ${status}` };
}

// Rotating window of active queries so requests per run stay bounded while every query is covered over a few runs.
export function selectQueries(queries, { perRun = DEFAULT_QUERIES_PER_RUN, now = new Date() } = {}) {
  if (!Number.isFinite(perRun) || perRun <= 0 || queries.length <= perRun) return queries;
  const slot = Math.floor(now.getTime() / (12 * 3600000)); // two slots per day, matching the schedule
  const offset = (slot * perRun) % queries.length;
  return Array.from({ length: perRun }, (_, i) => queries[(offset + i) % queries.length]);
}

// Brave sends X-RateLimit-Limit / -Policy / -Remaining / -Reset as comma-separated values: per-second first,
// monthly second (rate-limiting guide). A monthly value of 0 with a 0 limit means "no monthly figure".
export function parseQuotaHeaders(headers) {
  const get = (n) => { try { return headers?.get?.(n) ?? null; } catch { return null; } };
  const second = (v) => { if (v == null) return null; const n = Number(String(v).split(',')[1]); return Number.isFinite(n) ? n : null; };
  const remaining = second(get('x-ratelimit-remaining'));
  const limit = second(get('x-ratelimit-limit'));
  if (remaining == null) return null;
  if (remaining <= 0 && !(limit > 0)) return null;
  return { remaining, limit: limit > 0 ? limit : null, resetSeconds: second(get('x-ratelimit-reset')) };
}

export const QUOTA_LOW_ABSOLUTE = 100;
export const QUOTA_LOW_FRACTION = 0.1;
export const isQuotaLow = (q) => !!q && (q.remaining < QUOTA_LOW_ABSOLUTE || (q.limit != null && q.remaining < q.limit * QUOTA_LOW_FRACTION));

// Pure: is the web-search phase a failure for run-health purposes? A dead phase (missing key when queries
// were expected, fatal key/quota/credit error, or every attempted query errored) is not a clean run;
// a partial failure stays ok with skippedSources lines.
export function webSearchOk({ expected, hasKey, attempted, errors, fatal }) {
  if (!expected) return true;
  if (!hasKey || fatal) return false;
  return !(attempted > 0 && errors >= attempted);
}

// Returns { items, error?, fatal?, quota? }; never throws.
export async function webSearch(query, { apiKey, fetchImpl = nativeFetch, count } = {}) {
  const items = [];
  try {
    if (!apiKey) return { items, error: 'BRAVE_SEARCH_API_KEY not set', fatal: true };
    const { url, init } = buildBraveRequest(query, { count, apiKey });
    const res = await fetchImpl(url, { ...init, signal: AbortSignal.timeout(20000) });
    if (!res.ok) {
      let body = '';
      try { body = await res.text(); } catch { /* unreadable error body */ }
      return { items, ...braveHttpError(res.status, body) };
    }
    const parsed = parseBraveResponse(await res.json());
    const quota = parseQuotaHeaders(res.headers);
    return quota ? { ...parsed, quota } : parsed;
  } catch (err) {
    return { items, error: err.message };
  }
}

// Runs the queries in order with `intervalMs` between requests (injectable sleeper). Leads are gated on
// signal + relevance (counts.filtered_by_signal). Returns { items, skipped }.
export async function collectWebSearch(queries, { apiKey, isRelevant, counts, fetchImpl, sleep = (ms) => new Promise(r => setTimeout(r, ms)), intervalMs = DEFAULT_MIN_INTERVAL_MS, count } = {}) {
  if (!apiKey) return { items: [], skipped: ['web_search: BRAVE_SEARCH_API_KEY not set'], ok: webSearchOk({ expected: queries.length > 0, hasKey: false }), quota: null };
  const items = [];
  const searchErrors = [];
  let emptyQueries = 0, fatal = null, ran = 0, quota = null;
  for (let i = 0; i < queries.length; i++) {
    if (i > 0) await sleep(intervalMs);
    const q = queries[i];
    const r = await webSearch(q, { apiKey, fetchImpl, count });
    ran++;
    if (r.error) {
      console.log(`  ✗ "${q.slice(0, 40)}": ${r.error}`);
      searchErrors.push(`"${q.slice(0, 40)}": ${r.error}`);
      if (r.fatal) { fatal = r.error; break; }
      continue;
    }
    if (r.quota) quota = r.quota;
    console.log(`  ✓ "${q.slice(0, 40)}": ${r.items.length} results`);
    if (r.items.length === 0) emptyQueries++;
    for (const item of r.items) {
      if (isJunkTitle(item.title)) continue;
      const g = gateText(item);
      if (!hasOpportunitySignal(g.title, g.snippet) || !isRelevant(`${g.title} ${g.snippet}`)) { if (counts) counts.filtered_by_signal++; continue; }
      items.push(item);
    }
  }
  const skipped = [];
  if (fatal) skipped.push(`web_search: stopped after ${ran}/${queries.length} queries: ${fatal}`);
  else if (searchErrors.length) skipped.push(`web_search: ${searchErrors.length}/${queries.length} queries failed (e.g. ${searchErrors[0]})`);
  if (emptyQueries > 0) skipped.push(`web_search: ${emptyQueries}/${queries.length} queries returned no results`);
  if (isQuotaLow(quota)) skipped.push(`web_search: Brave quota low (${quota.remaining} requests remaining${quota.limit ? ` of ${quota.limit}` : ''})`);
  const ok = webSearchOk({ expected: queries.length > 0, hasKey: true, attempted: ran, errors: searchErrors.length, fatal: !!fatal });
  return { items, skipped, ok, quota };
}

// ─── Source: news feeds (leads only) ─────────────────────────────────────────
// A feed item is news about a call, never the call page, so it is only used to find the official link.

export async function collectFeedLeads(feeds, { isRelevant, fetchImpl = nativeFetch, lookup }) {
  const urls = [], skipped = [];
  for (const feed of feeds.filter(f => f.status === 'active' && f.url)) {
    try {
      const res = await safeFetch(feed.url, { headers: browserHeaders(), signal: AbortSignal.timeout(15000) }, { fetchImpl, lookup });
      if (!res.ok) { skipped.push(`rss:${feed.name}: HTTP ${res.status}`); continue; }
      for (const item of parseFeed(await res.text())) {
        if (hasOpportunitySignal(item.title, item.snippet) && isRelevant(`${item.title} ${item.snippet}`)) urls.push(item.url);
      }
    } catch (err) { skipped.push(`rss:${feed.name}: ${scrubUrls(err.message, 50)}`); }
  }
  return { urls, skipped };
}

// HTML of a page for link following; '' for errors, blocks and non-HTML files.
async function fetchHtml(url) {
  try {
    const res = await safeFetch(url, { headers: browserHeaders(), signal: AbortSignal.timeout(12000) });
    if (!res.ok || !/html/i.test(res.headers.get('content-type') || '')) return '';
    return await res.text();
  } catch { return ''; }
}

// ─── Source: key organisation pages ──────────────────────────────────────────

function extractLinksFromHtml(html, page) {
  const items = [];
  const selectorPattern = new RegExp(page.selector, 'i');
  const linkRegex = /<a[^>]+href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi;
  let m;
  while ((m = linkRegex.exec(html)) !== null) {
    const text = decodeEntities(m[2].replace(/<[^>]+>/g, '').trim());
    if (!text || text.length < 10 || text.length > 200) continue;
    if (!selectorPattern.test(text)) continue;
    if (isJunkTitle(text)) continue;
    let fullUrl;
    try { fullUrl = m[1].startsWith('http') ? m[1] : new URL(m[1], page.url).href; } catch { continue; }
    items.push({ title: text, url: fullUrl, snippet: `Found on ${page.name} website`, source: page.name, type: 'opportunity' });
  }
  return items;
}

// Verdict for an org page that went through the Playwright fallback. A page where the plain fetch was
// blocked (HTTP 401/403/429, bot wall) and Playwright still found no links, or whose body is a
// challenge/too-short page, is a skipped source, not a success. A normal long page with no matching
// links is a legitimate zero and stays a success.
export function orgPageFallbackVerdict({ name, plainStatus, pwStatus, bodyText, linkCount }) {
  const plainBlocked = plainStatus != null && classifyFetchFailure({ status: plainStatus }).kind === 'blocked';
  const pwBad = pwStatus != null && ['blocked', 'gone'].includes(classifyFetchFailure({ status: pwStatus }).kind);
  if ((plainBlocked && linkCount === 0) || looksBlocked(bodyText) || pwBad) {
    const status = pwBad ? pwStatus : plainStatus;
    return { ok: false, line: `org_page:${name}: blocked${status != null ? ` (HTTP ${status})` : ''}, Playwright fallback saw nothing` };
  }
  return { ok: true, line: null };
}

async function scanKeyPages(config) {
  const pages = config.sources.org_pages.filter(p => p.status === 'active')
    .map(p => ({ name: p.name, url: p.url, selector: p.keywords.join('|') }));
  const items = [];
  const failed = [];
  for (const page of pages) {
    try {
      const res = await nativeFetch(page.url, { headers: browserHeaders(), signal: AbortSignal.timeout(15000), redirect: 'follow' });
      if (!res.ok) { console.log(`  ⚠ ${page.name}: HTTP ${res.status}`); failed.push({ ...page, plainStatus: res.status }); continue; }
      items.push(...extractLinksFromHtml(await res.text(), page));
      console.log(`  ✓ ${page.name}: scanned`);
    } catch (err) {
      console.log(`  ⚠ ${page.name}: ${scrubUrls(err.message, 50)}`);
      failed.push(page);
    }
  }
  // Retry blocked pages with Playwright when available.
  const skipped = [];
  if (failed.length) {
    let chromium;
    try { ({ chromium } = await import('playwright')); } catch { chromium = null; }
    if (!chromium) {
      for (const p of failed) skipped.push(`org_page:${p.name}: fetch failed, Playwright unavailable`);
    } else {
      const browser = await chromium.launch({ headless: true });
      try {
      const context = await browser.newContext(browserContextOptions());
      for (const page of failed) {
        let pw;
        try {
          pw = await context.newPage();
          const resp = await pw.goto(page.url, { waitUntil: 'domcontentloaded', timeout: 20000 });
          await pw.waitForTimeout(3000);
          const found = extractLinksFromHtml(await pw.content(), page);
          const bodyText = await pw.evaluate(() => (document.body?.innerText || '').replace(/\s+/g, ' ').trim().slice(0, 6000)).catch(() => '');
          const verdict = orgPageFallbackVerdict({ name: page.name, plainStatus: page.plainStatus, pwStatus: resp?.status(), bodyText, linkCount: found.length });
          if (!verdict.ok) {
            skipped.push(verdict.line);
            console.log(`  ✗ ${page.name}: blocked, Playwright saw nothing${page.plainStatus ? ` (HTTP ${page.plainStatus})` : ''}`);
          } else {
            items.push(...found);
            console.log(`  ✓ ${page.name}: scanned via Playwright (${found.length} links)`);
          }
        } catch (err) {
          skipped.push(`org_page:${page.name}: ${scrubUrls(err.message)}`);
          console.log(`  ✗ ${page.name}: Playwright also failed`);
        } finally { if (pw) await pw.close().catch(() => {}); }
      }
      } finally { await browser.close().catch(() => {}); }
    }
  }
  return { items, skipped };
}

// ─── Relevance gate ──────────────────────────────────────────────────────────

export function makeRelevanceFilter(config) {
  const kws = Object.values(config.relevance_keywords).flat().map(k => k.toLowerCase());
  const min = config.filters?.min_keyword_matches ?? 2;
  return (text) => {
    if (!text) return false;
    const lower = text.toLowerCase();
    let score = 0;
    for (const kw of kws) if (lower.includes(kw)) score++;
    return score >= min;
  };
}

// ─── Record building (mirrors the monolith insert shape) ────────────────────

const isReal = v => v && v !== 'TBC' && v !== 'To be confirmed';

// Pure: merge regex + classifier fields. false/undefined semantics preserved — only
// undefined, '' and 'TBC' are treated as "no data"; a literal false survives.
export function mergeFields(regexFields, geoFields, classified) {
  const merged = { ...regexFields, ...geoFields };
  for (const [key, val] of Object.entries(classified)) {
    if (val !== undefined && val !== '' && val !== 'TBC') merged[key] = val;
  }
  return merged;
}

// Pure: anti-invention rail + schema-completeness gate -> { status, reviewReason }.
export function decideStatus(item, scraped) {
  const deadlineVal = scraped['Next Deadline'] || item._emailDeadline;
  const hasRealDeadline = isReal(deadlineVal);
  const coreValues = [
    deadlineVal,
    scraped['Who Can Apply / Eligibility'] || item._emailEligibility,
    scraped['What Do You Get If Selected?'] || item._emailBenefits,
    scraped['What to Submit'],
  ];
  const coreFilled = coreValues.filter(isReal).length;
  // Anti-invention rail: only a canonical page that Claude positively confirmed AND whose deadline
  // came from the page may enter the review queue as 'pending'; everything else is quarantined.
  const canonicalSource = !isNonCanonicalSource(item.url);
  const pageCorroborated = canonicalSource && scraped._isActualOpportunity === true && isReal(scraped['Next Deadline']);
  if (!pageCorroborated) {
    return {
      status: 'unverified', coreFilled, hasRealDeadline, deadlineVal,
      reviewReason: canonicalSource
        ? 'unverified source — confirm a real apply/source page exists before publishing'
        : 'unverified source — only a shortener/social link (no canonical apply page); resolve before publishing',
    };
  }
  return { status: (hasRealDeadline && coreFilled >= 3) ? 'pending' : 'needs_enrichment', coreFilled, hasRealDeadline, deadlineVal, reviewReason: null };
}

export function buildOppRecord({ item, scraped, decision, focus, registry, now = new Date(), logo = null, ogImage = null }) {
  const insDeadlineDate = decision.hasRealDeadline ? parseDeadlineToDate(decision.deadlineVal, now) : null;
  return {
    title: decodeEntities(item.title),
    'What Is It?': scraped.description || decodeEntities(item.snippet || item._emailBenefits || '') || 'Discovered via automated scan — needs review.',
    'For Films or Series?': scraped['For Films or Series?'] || 'TBC',
    'What Do You Get If Selected?': scraped['What Do You Get If Selected?'] || item._emailBenefits || 'TBC',
    'Cost': scraped['Cost'] || 'TBC',
    'Next Deadline': scraped['Next Deadline'] || item._emailDeadline || 'TBC',
    'Apply:': item.url || '',
    'Who Can Apply / Eligibility': scraped['Who Can Apply / Eligibility'] || item._emailEligibility || 'TBC',
    'What to Submit': scraped['What to Submit'] || 'TBC',
    'Strongest Submission Tips': scraped['Strongest Submission Tips'] || '',
    'CALENDAR REMINDER:': scraped['CALENDAR REMINDER:'] || '',
    status: decision.status,
    ...(decision.reviewReason ? { review_reason: decision.reviewReason } : {}),
    votes: 0,
    application_status: 'open',
    ...(scraped.category || item._emailCategory ? { category: scraped.category || item._emailCategory } : {}),
    ...(scraped._africaRelevance ? { africa_relevance: scraped._africaRelevance } : {}),
    ...(scraped._geoScope ? { geo_scope: scraped._geoScope } : {}),
    ...(insDeadlineDate ? { deadline_date: insDeadlineDate, cycle_history: [{ deadline: insDeadlineDate, recorded_at: now.toISOString(), source: 'insert' }] } : {}),
    ...(logo ? { logo } : {}),
    ...(ogImage ? { og_image_url: ogImage } : {}),
    ...(registry ? { focus, next_check_at: now.toISOString() } : {}),
  };
}

// ─── URL dedup + rejected-URL memory ─────────────────────────────────────────

export const REJECTED_URL_CAP = 500;

// Comparison key for URLs. lib/dedup normalizeUrl does not strip "www." (and the monolith relies on
// that behaviour), so discover adds www-stripping locally.
export const urlKey = (u) => normalizeUrl(u).replace(/^www\./, '');

// normalizeUrl'd "Apply:" URLs of every existing opportunity row (any status, incl. rejected/closed).
export function collectKnownUrls(rows) {
  const out = new Set();
  for (const r of rows || []) {
    const u = r?.['Apply:'];
    if (u) out.add(urlKey(u));
  }
  return out;
}

// Newest-last merge, deduped, capped to the most recent `cap` entries.
export function mergeRejectedUrls(previous, added, cap = REJECTED_URL_CAP) {
  const seen = new Set();
  const merged = [];
  for (const u of [...(previous || []), ...(added || [])].map(x => urlKey(x)).filter(Boolean)) {
    if (seen.has(u)) { merged.splice(merged.indexOf(u), 1); }
    seen.add(u);
    merged.push(u);
  }
  return merged.slice(-cap);
}

// Dedup against known titles/URLs and within the run; runs before the batch slice.
export function selectFreshCandidates(collected, { oppTitles, newsTitles, knownUrls }) {
  const seenTitles = new Set();
  const seenUrls = new Set();
  const out = [];
  for (const item of collected) {
    if (isDuplicate(item.title, oppTitles) || isDuplicate(item.title, newsTitles)) continue;
    const uKey = item.url ? urlKey(item.url) : null;
    if (uKey && knownUrls.some(set => set.has(uKey))) continue;
    const key = item.title.toLowerCase().trim();
    if (seenTitles.has(key) || (uKey && seenUrls.has(uKey))) continue;
    seenTitles.add(key);
    if (uKey) seenUrls.add(uKey);
    out.push(item);
  }
  return out;
}

// Counts recorded for this run: rejectedUrls holds ONLY this run's deterministic rejects (no
// carry-forward); retention comes from the reader unioning the last 10 runs.
export function buildRunCounts(counts, newRejected) {
  return { ...counts, rejectedUrls: mergeRejectedUrls([], newRejected) };
}

// Writes the scanner_runs row; never in dry-run. Returns true when a row was written.
export async function finishRun({ dryRun, db, record = recordRun, startedAt, counts, newRejected, skippedSources, ok = true }) {
  if (dryRun) return false;
  await record(db, { job: 'discover', startedAt, finishedAt: new Date().toISOString(), ok, counts: buildRunCounts(counts, newRejected), skippedSources });
  return true;
}

// Reads counts.rejectedUrls from the last 10 discover runs. A missing table is "no memory";
// any other read error is returned so the caller can record it in skippedSources.
// Only runs stamped with the CURRENT rules_version are trusted: tuning the rules invalidates old rejections.
export async function loadRejectedMemory(db) {
  try {
    const rows = await db.get('scanner_runs', 'select=counts&job=eq.discover&order=started_at.desc&limit=10');
    const set = new Set();
    for (const r of [...(rows || [])].reverse()) {
      if (r?.counts?.rules_version !== RULES_VERSION) continue;
      for (const u of r?.counts?.rejectedUrls || []) set.add(urlKey(u));
    }
    return { urls: set, error: null };
  } catch (err) {
    if (/ 404 | PGRST205|does not exist|relation .* not found/i.test(err.message)) return { urls: new Set(), error: null };
    return { urls: new Set(), error: err.message };
  }
}

// Only deterministic rejections carry a rejectUrl (remembered across runs); dead URLs and unreadable
// pages are transient and are retried next run.
// Pre-insert screening up to and including the rules classifier. Returns
// { ok:true, pageText, cls } or { ok:false, reason, code, kind:'reject'|'dead'|'known', rejectUrl, classified? }.
// `code` is a stable rejection reason counted per run (counts.rejection_reasons).
// Known-rejected URLs are skipped before any page fetch.
export async function screenCandidate(item, deps) {
  const { rejectedSet = new Set(), validateUrl: validate = validateUrl, fetchPageText: fetchText = fetchPageText, config, now } = deps;
  if (!item.url) return { ok: false, kind: 'reject', code: 'no_url', reason: 'no URL', rejectUrl: null };
  const key = urlKey(item.url);
  if (rejectedSet.has(key)) return { ok: false, kind: 'known', code: 'previously_rejected', reason: 'previously rejected URL', rejectUrl: null };
  if (!(await validate(item.url))) return { ok: false, kind: 'dead', reason: 'dead URL', rejectUrl: null };
  if (isPlatformDomain(extractDomain(item.url))) return { ok: false, kind: 'reject', code: 'platform_domain', reason: 'platform domain — not an application page', rejectUrl: key };
  if (isExcludedDomain(item.url)) return { ok: false, kind: 'reject', code: 'excluded_domain', reason: 'excluded domain — false-positive source', rejectUrl: key };
  if ((item.source === 'Web Search' || item.source === 'Followed link') && isNewsArticleUrl(item.url)) return { ok: false, kind: 'reject', code: 'news_article_url', reason: 'news article URL from web search', rejectUrl: key };
  const pageText = await fetchText(item.url);
  if (!pageText) return { ok: false, kind: 'reject', code: 'page_unreadable', reason: 'page unreadable / bot-blocked — cannot classify', rejectUrl: null };
  const cls = classifyCandidate({ title: item.title, snippet: item.snippet, pageText, url: item.url, source: item.source }, { config, now });
  if (!cls.isOpportunity) return { ok: false, kind: 'reject', code: cls.reason, reason: `rules classifier: ${cls.reason}`, rejectUrl: key, classified: true };
  return { ok: true, pageText, cls, classified: true };
}

// ─── Main ────────────────────────────────────────────────────────────────────

async function main() {
  const { dryRun, limit } = parseArgs(process.argv.slice(2));
  const startedAt = new Date().toISOString();
  const env = loadEnv();
  const config = loadScannerConfig(join(process.cwd(), 'scanner_config.json'));
  setExcludeDomains(config);
  const isRelevant = makeRelevanceFilter(config);

  if (!env.NEXT_PUBLIC_SUPABASE_URL || !(env.SUPABASE_SERVICE_ROLE_KEY || env.SUPABASE_SERVICE_KEY)) throw new Error('Missing Supabase env vars');
  const db = createDb(env);
  const registry = await hasRegistryColumns(db);

  console.log(`\n🎬 FRA Opportunity Discovery — ${startedAt.slice(0, 10)}`);
  console.log(`   Mode: ${dryRun ? 'DRY RUN (no writes, no email, no logo downloads)' : 'LIVE'}${limit ? `, limit ${limit}` : ''}; registry columns: ${registry ? 'yes' : 'no (focus/next_check_at not written)'}`);

  const skippedSources = [];
  const counts = { collected: 0, candidates: 0, processed: 0, inserted: 0, would_insert: 0, rejected: 0, dead_url: 0, failed: 0, classified: 0, filtered_by_signal: 0, rejection_reasons: {}, rules_version: RULES_VERSION };

  console.log('\n📦 Loading existing data...');
  const opps = await db.getAll('opportunities', 'select=title,"Apply:"');
  const news = await db.getAll('news', 'select=title,url');
  const oppTitles = new Set(opps.map(o => o.title.toLowerCase().trim()));
  const oppUrls = collectKnownUrls(opps);
  const memory = await loadRejectedMemory(db);
  if (memory.error) skippedSources.push(`scanner_runs rejected-URL memory unreadable: ${memory.error}`);
  const newRejected = [];
  const newsTitles = new Set(news.map(n => n.title.toLowerCase().trim()));
  const newsUrls = new Set(news.filter(n => n.url).map(n => urlKey(n.url)));
  console.log(`   ${oppTitles.size} opportunities, ${newsTitles.size} news articles in DB`);

  const collected = [];

  console.log('\n📧 Scanning Gmail...');
  const gm = collectGmail(config);
  skippedSources.push(...gm.skipped);
  if (gm.parked.length) counts.parked_sources = gm.parked;
  collected.push(...gm.items);

  console.log('\n🔍 Searching web for opportunities...');
  const wsConfig = config.sources.web_search;
  const allActive = wsConfig.queries.filter(q => q.status === 'active').map(q => expandQuery(q.q));
  const activeQueries = selectQueries(allActive, { perRun: wsConfig.max_queries_per_run ?? DEFAULT_QUERIES_PER_RUN });
  console.log(`   ${activeQueries.length} of ${allActive.length} active queries this run (Brave Search, ${wsConfig.min_interval_ms ?? DEFAULT_MIN_INTERVAL_MS}ms apart)`);
  const ws = await collectWebSearch(activeQueries, {
    apiKey: env.BRAVE_SEARCH_API_KEY, isRelevant, counts,
    intervalMs: wsConfig.min_interval_ms ?? DEFAULT_MIN_INTERVAL_MS, count: wsConfig.results_per_query ?? DEFAULT_RESULTS_PER_QUERY,
  });
  collected.push(...ws.items);
  skippedSources.push(...ws.skipped);
  if (ws.quota) counts.web_search_quota_remaining = ws.quota.remaining;
  console.log(`   web search: ${counts.filtered_by_signal} lead(s) dropped by signal/relevance gates`);

  console.log('\n🌐 Checking key organisation pages...');
  const kp = await scanKeyPages(config);
  skippedSources.push(...kp.skipped);
  collected.push(...kp.items);

  console.log('\n📰 Reading news feeds for leads...');
  const feedLeads = await collectFeedLeads(config.sources.rss || [], { isRelevant });
  skippedSources.push(...feedLeads.skipped);
  console.log(`   ${feedLeads.urls.length} feed item(s) look like calls`);

  counts.collected = collected.length;

  // Known URLs/titles (DB, news, remembered rejects) are dropped BEFORE batching so fresh candidates fill the batch.
  const candidates = selectFreshCandidates(collected, { oppTitles, newsTitles, knownUrls: [oppUrls, newsUrls, memory.urls] });
  counts.candidates = candidates.length;

  const batch = candidates.slice(0, limit ?? 15);
  console.log(`\n🎯 ${collected.length} collected, ${candidates.length} after dedup; processing ${batch.length}`);
  const wouldInsert = [];

  // Roundups and news articles are not opportunities, but they link to them.
  const FOLLOWABLE = new Set(['news_article_url', 'roundup_page']);
  const leadPages = [];
  const processItem = async (item) => {
    counts.processed++;
    const tag = item.title.slice(0, 55);
    const screen = await screenCandidate(item, { rejectedSet: memory.urls, config });
    if (screen.classified) counts.classified++;
    if (!screen.ok) {
      console.log(`  ✗ SKIP (${screen.reason}): ${tag}`);
      if (screen.kind === 'dead') counts.dead_url++;
      else {
        counts.rejected++;
        counts.rejection_reasons[screen.code] = (counts.rejection_reasons[screen.code] || 0) + 1;
      }
      if (screen.rejectUrl) newRejected.push(screen.rejectUrl);
      if (FOLLOWABLE.has(screen.code)) leadPages.push(item.url);
      return;
    }
    const { pageText, cls } = screen;

    const scraped = mergeFields(regexExtractFields(pageText), {
      ...(detectCountry(pageText) ? { _detectedCountry: detectCountry(pageText) } : {}),
      ...(detectGeoScope(pageText) ? { _geoScope: detectGeoScope(pageText) } : {}),
    }, cls.fields);
    const enrichedFields = Object.entries(scraped).filter(([k, v]) => !k.startsWith('_') && v && v !== 'TBC').length;

    // The rules classifier already applied the Africa / AI / film-media gates.
    const focus = cls.focus;

    const decision = decideStatus(item, scraped);
    const logo = (!dryRun) ? await fetchLogoForUrl(item.url) : null;
    const ogImage = (!dryRun) ? await fetchOgImageForUrl(item.url) : null;
    const record = buildOppRecord({ item, scraped, decision, focus, registry, logo, ogImage });
    const extras = [`focus ${focus}`, `${decision.coreFilled}/4 core`, enrichedFields > 0 && `${enrichedFields} fields`, `status ${decision.status}`, `deadline ${record['Next Deadline']}`].filter(Boolean).join(', ');

    if (dryRun) {
      console.log(`  [DRY] Would insert opp: ${decodeEntities(item.title).slice(0, 55)} (${extras}) <${item.url}>`);
      counts.would_insert++;
      wouldInsert.push({ title: record.title, url: item.url, focus, status: decision.status, deadline: record['Next Deadline'] });
    } else {
      try {
        await db.insert('opportunities', record);
        console.log(`  ✓ Inserted: ${tag} (${extras})`);
        counts.inserted++;
      } catch (err) {
        console.log(`  ✗ Failed: ${tag} — ${err.message}`);
        counts.failed++;
      }
    }
  };
  for (const item of batch) await processItem(item);

  const alreadyKnown = (url) => [oppUrls, newsUrls, memory.urls].some(set => set.has(urlKey(url)));
  const feedPages = feedLeads.urls.filter(u => !memory.urls.has(urlKey(u)));
  const followed = await followLeads([...new Set([...leadPages, ...feedPages])], { fetchHtml, isKnown: alreadyKnown });
  // Remembered so the same articles are not read again next run.
  newRejected.push(...followed.followed.map(urlKey));
  const linked = selectFreshCandidates(followed.items, { oppTitles, newsTitles, knownUrls: [oppUrls, newsUrls, memory.urls] });
  counts.lead_pages = followed.followed.length;
  counts.followed_links = linked.length;
  console.log(`\n🔗 ${followed.followed.length} lead page(s) read, ${linked.length} official link(s) to check`);
  for (const item of linked) await processItem(item);

  console.log('\n' + '─'.repeat(60));
  console.log(`📊 DISCOVERY SUMMARY — ${JSON.stringify(counts)}`);
  if (skippedSources.length) console.log(`   Skipped sources (${skippedSources.length}):\n   - ${skippedSources.join('\n   - ')}`);
  console.log('─'.repeat(60));

  if (!dryRun) {
    try {
      await finishRun({ dryRun, db, startedAt, counts, newRejected, skippedSources, ok: ws.ok });
    } catch (err) {
      console.log(`  ✗ Could not record scanner_runs row: ${err.message}`);
    }
    if (counts.inserted > 0 && env.RESEND_API_KEY) {
      const siteUrl = escapeHtml(env.NEXT_PUBLIC_SITE_URL || 'https://film-resource-africa.com');
      try {
        const r = await nativeFetch('https://api.resend.com/emails', {
          method: 'POST',
          headers: { Authorization: `Bearer ${env.RESEND_API_KEY}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({
            from: 'Film Resource Africa <hello@film-resource-africa.com>',
            to: ['hello@film-resource-africa.com'],
            subject: `FRA Discovery: ${counts.inserted} new — ${startedAt.slice(0, 10)}`,
            html: `<p><strong>${counts.inserted} new opportunity lead(s)</strong> added — <a href="${siteUrl}/admin">review in admin</a>.</p>${skippedSources.length ? `<p>Skipped sources: ${skippedSources.length}</p>` : ''}`,
          }),
        });
        console.log(r.ok ? '  ✓ Admin summary sent' : `  ✗ Email failed: ${r.status}`);
      } catch (err) { console.log(`  ✗ Email error: ${err.message}`); }
    }
  }
  console.log('\n✅ Discovery complete.\n');
}

import { fileURLToPath } from 'node:url';
if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  main().catch(err => { console.error('Fatal error:', err); process.exit(1); });
}
