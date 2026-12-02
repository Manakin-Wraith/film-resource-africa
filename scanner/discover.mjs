/**
 * FRA opportunity discovery job.
 *
 * Collects opportunity candidates (Gmail newsletters, web search via the Anthropic web_search tool,
 * key organisation pages),
 * runs dedup -> relevance gate -> page fetch -> focus classifier, and inserts survivors as
 * `pending` (or `unverified` / `needs_enrichment` per the anti-invention rail) with `focus`
 * and `next_check_at = now` when the registry migration has been applied.
 *
 * Usage:
 *   node scanner/discover.mjs                 # live: inserts, records scanner_runs, emails admin
 *   node scanner/discover.mjs --dry-run       # no Supabase writes, no email, no logo downloads
 *   node scanner/discover.mjs --limit=10      # process at most 10 candidates after collection
 *
 * Needs .env.local (or process.env): NEXT_PUBLIC_SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY,
 * ANTHROPIC_API_KEY; optional GMAIL_*, RESEND_API_KEY.
 *
 * Gmail can be parked with `sources.gmail.enabled: false` in scanner_config.json (default true).
 * Web search results are only leads: every page is still fetched and classified downstream.
 */
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { loadScannerConfig } from './lib/config.mjs';
import { createDb, hasRegistryColumns, loadEnv, recordRun } from './lib/db.mjs';
import { isDuplicate, isJunkTitle, hasOpportunitySignal, normalizeUrl } from './lib/dedup.mjs';
import {
  extractDomain, setExcludeDomains, isExcludedDomain, isNonCanonicalSource, isNewsArticleUrl,
  detectCountry, detectGeoScope, isAfricaRelevant, regexExtractFields, parseDeadlineToDate,
} from './lib/extract.mjs';
import { classifyCandidate, makeAnthropicCaller } from './lib/classify.mjs';
import { deriveFocus } from './lib/focus.mjs';

const nativeFetch = globalThis.fetch;
const UA = 'Mozilla/5.0 FRA-Scanner/1.0';
const BROWSER_UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36';

// ─── Small helpers ───────────────────────────────────────────────────────────

export function parseArgs(argv) {
  const limitArg = argv.find(a => a.startsWith('--limit='));
  const limit = limitArg ? parseInt(limitArg.split('=')[1], 10) : null;
  return { dryRun: argv.includes('--dry-run'), limit: Number.isFinite(limit) && limit > 0 ? limit : null };
}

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
    const res = await nativeFetch(url, { method: 'HEAD', headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(10000), redirect: 'follow' });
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
    const res = await nativeFetch(u, { headers: { 'User-Agent': UA, Accept: 'text/html' }, signal: AbortSignal.timeout(10000), redirect: 'follow' });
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
    const res = await nativeFetch(url, { headers: { 'User-Agent': BROWSER_UA }, signal: AbortSignal.timeout(12000), redirect: 'follow' });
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

// ─── Source: Gmail ───────────────────────────────────────────────────────────

function decodeBase64Url(data) {
  return data ? Buffer.from(data.replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString('utf-8') : '';
}

function extractEmailBody(payload) {
  if (!payload) return '';
  if (payload.body?.data) return decodeBase64Url(payload.body.data);
  if (!payload.parts) return '';
  let htmlPart = null, textPart = null;
  for (const part of payload.parts) {
    if (part.mimeType === 'text/plain' && part.body?.data) textPart = part;
    if (part.mimeType === 'text/html' && part.body?.data) htmlPart = part;
    if (part.mimeType?.startsWith('multipart/')) {
      const nested = extractEmailBody(part);
      if (nested) return nested;
    }
  }
  if (textPart) return decodeBase64Url(textPart.body.data);
  if (htmlPart) {
    return decodeBase64Url(htmlPart.body.data)
      .replace(/<style[\s\S]*?<\/style>/gi, '').replace(/<script[\s\S]*?<\/script>/gi, '')
      .replace(/<[^>]+>/g, ' ').replace(/\s{2,}/g, ' ').trim();
  }
  return '';
}

// Throws on API or parse failure so scanGmail records a skipped-source line (never a silent []).
export async function claudeExtractOpportunitiesFromEmail(apiKey, subject, from, body, fetchImpl = nativeFetch) {
  if (!apiKey || !body || body.length < 80) return [];
  const prompt = `Extract all film and media opportunities from this email newsletter.

From: ${from}
Subject: ${subject}

Email content:
${body.slice(0, 5500)}

Return ONLY a valid JSON array — no markdown, no explanation. Each object:
{
  "title": "specific, descriptive title",
  "description": "2–3 sentence plain-English description of what this is",
  "url": "direct apply/read-more URL if present, else null",
  "deadline": "deadline date string, 'Rolling', or null",
  "eligibility": "who can apply, else null",
  "benefits": "what is offered/awarded, else null",
  "category": "Funds & Grants | Labs & Fellowships | Festivals | Markets & Pitching | Training | Distribution"
}

Rules:
- Only include opportunities relevant to African filmmakers or to AI / creative technology in film and media
- Opportunities: grants, labs, residencies, fellowships, festivals with open calls, pitching forums
- Skip news items, unsubscribe links, footers, generic promotional copy
- Return [] if nothing relevant
- Maximum 6 items per email`;
  const res = await fetchImpl('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: { 'x-api-key': apiKey, 'anthropic-version': '2023-06-01', 'content-type': 'application/json' },
    body: JSON.stringify({ model: 'claude-haiku-4-5-20251001', max_tokens: 1024, messages: [{ role: 'user', content: prompt }] }),
    signal: AbortSignal.timeout(30000),
  });
  if (!res.ok) throw new Error(`Anthropic API ${res.status}`);
  const data = await res.json();
  const m = (data.content?.[0]?.text?.trim() || '').match(/\[[\s\S]*\]/);
  return m ? JSON.parse(m[0]) : [];
}

// Gmail is parked (deliberately off) when sources.gmail.enabled === false; absent means enabled.
export const isGmailEnabled = (config) => config?.sources?.gmail?.enabled !== false;

// Returns { items, skipped, parked }. A parked source makes no Gmail call and is not a failure.
export async function collectGmail(env, config, apiKey, scan = scanGmail) {
  if (!isGmailEnabled(config)) {
    console.log('  ⏸ Gmail is parked by config (sources.gmail.enabled=false); skipping');
    return { items: [], skipped: [], parked: ['gmail'] };
  }
  const r = await scan(env, config, apiKey);
  return { ...r, parked: [] };
}

// Returns { items, skipped } — failures are reported, not swallowed.
async function scanGmail(env, config, apiKey) {
  const items = [];
  const skipped = [];
  const refresh = env.GMAIL_REFRESH_TOKEN;
  const secret = env.GMAIL_CLIENT_SECRET || '';
  const clientId = env.GMAIL_CLIENT_ID || '812435843656-v79h346736tin3v5qrun7espa1ooe5r3.apps.googleusercontent.com';
  if (!refresh || !secret) {
    skipped.push('gmail: GMAIL_REFRESH_TOKEN / GMAIL_CLIENT_SECRET not configured');
    return { items, skipped };
  }
  let token;
  try {
    const res = await nativeFetch('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ client_id: clientId, client_secret: secret, refresh_token: refresh, grant_type: 'refresh_token' }),
      signal: AbortSignal.timeout(15000),
    });
    const data = await res.json();
    if (data.error) {
      skipped.push(`gmail: token refresh failed (${data.error_description || data.error})`);
      return { items, skipped };
    }
    token = data.access_token;
  } catch (err) {
    skipped.push(`gmail: token refresh error (${err.message})`);
    return { items, skipped };
  }

  const api = async (endpoint, params) => {
    const qs = new URLSearchParams(params).toString();
    const res = await nativeFetch(`https://gmail.googleapis.com/gmail/v1/users/me/${endpoint}?${qs}`, {
      headers: { Authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(15000),
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return res.json();
  };

  const senders = [
    ...config.sources.gmail.senders.filter(s => s.status === 'active'),
    ...config.sources.gmail.subjects.filter(s => s.status === 'active'),
  ];
  for (const sender of senders) {
    try {
      const result = await api('messages', { q: `${sender.query} is:unread newer_than:2d`, maxResults: '5' });
      const messages = result?.messages || [];
      if (!messages.length) { console.log(`  · ${sender.name}: no new messages`); continue; }
      console.log(`  ✓ ${sender.name}: ${messages.length} unread`);
      for (const msg of messages.slice(0, 3)) {
        const full = await api(`messages/${msg.id}`, { format: 'full' });
        if (!full?.payload) continue;
        const hdrs = {};
        for (const h of full.payload.headers || []) hdrs[h.name] = h.value;
        const body = extractEmailBody(full.payload);
        if (!body || body.length <= 80) continue;
        const leads = await claudeExtractOpportunitiesFromEmail(apiKey, hdrs['Subject'] || 'Untitled', hdrs['From'] || '', body);
        for (const lead of leads) {
          if (!lead?.title) continue;
          items.push({
            title: lead.title, url: lead.url || null, snippet: lead.description || '', source: sender.name, type: 'opportunity',
            _emailDeadline: lead.deadline || null, _emailEligibility: lead.eligibility || null,
            _emailBenefits: lead.benefits || null, _emailCategory: lead.category || null,
          });
        }
        console.log(`    → ${sender.name}: ${leads.length} lead(s) extracted`);
      }
    } catch (err) {
      skipped.push(`gmail:${sender.name}: ${err.message}`);
      console.log(`  ⚠ ${sender.name}: ${err.message}`);
    }
  }
  return { items, skipped };
}

// ─── Source: web search ──────────────────────────────────────────────────────

export const WEB_SEARCH_MODEL = 'claude-haiku-5-5';
export const WEB_SEARCH_TOOL = 'web_search_20250305'; // basic variant: no code-execution dependency, supported on Haiku 5.5
export const DEFAULT_MAX_USES = 2;          // searches Claude may run per query
export const DEFAULT_QUERIES_PER_RUN = 12;  // queries per run; the rest rotate in on later runs

export function buildWebSearchRequest(query, { model = WEB_SEARCH_MODEL, maxUses = DEFAULT_MAX_USES } = {}) {
  return {
    model,
    max_tokens: 2000,
    output_config: { effort: 'low' },
    tools: [{ type: WEB_SEARCH_TOOL, name: 'web_search', max_uses: maxUses }],
    messages: [{
      role: 'user',
      content: `Search the web for: ${query}\n\nFind CURRENT open calls, grants, funds, labs, fellowships, residencies, festivals with open submissions, and pitching forums for film and media creators (especially African creators, or AI and creative technology in film). Run the search, then list only what the search results actually show. Do not invent or guess any opportunity, name or URL; if nothing relevant is found, say so.`,
    }],
  };
}

// Words from a URL path ("/apply-film-grant-2027" -> "apply film grant 2027"): web_search results carry no
// snippet, so the path is the extra evidence the signal/relevance gates get beyond the title.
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

// Turns a Messages API response carrying web_search_tool_result blocks into lead items.
// Returns { items, error }: error is set only when no result could be read and a search/API error occurred.
export function parseWebSearchResponse(data) {
  const blocks = Array.isArray(data?.content) ? data.content : [];
  const snippets = new Map(); // url -> cited text (source text, never model-written)
  for (const b of blocks) {
    if (b?.type !== 'text' || !Array.isArray(b.citations)) continue;
    for (const c of b.citations) {
      if (c?.url && c.cited_text && !snippets.has(c.url)) snippets.set(c.url, c.cited_text);
    }
  }
  const items = [];
  const seen = new Set();
  let errorCode = null;
  for (const b of blocks) {
    if (b?.type !== 'web_search_tool_result') continue;
    if (!Array.isArray(b.content)) { errorCode = errorCode || b.content?.error_code || 'unknown_error'; continue; }
    for (const r of b.content) {
      if (r?.type !== 'web_search_result' || !r.url || !r.title || !/^https?:\/\//i.test(r.url)) continue;
      const key = urlKey(r.url);
      if (seen.has(key)) continue;
      seen.add(key);
      items.push({ title: decodeEntities(String(r.title).trim()), url: r.url, snippet: snippets.get(r.url) || '', source: 'Web Search', type: 'opportunity' });
    }
  }
  return items.length === 0 && errorCode ? { items, error: `web_search_tool_result error: ${errorCode}` } : { items };
}

// Rotating window of active queries so cost per run stays bounded while every query is covered over a few runs.
export function selectQueries(queries, { perRun = DEFAULT_QUERIES_PER_RUN, now = new Date() } = {}) {
  if (!Number.isFinite(perRun) || perRun <= 0 || queries.length <= perRun) return queries;
  const slot = Math.floor(now.getTime() / (12 * 3600000)); // two slots per day, matching the schedule
  const offset = (slot * perRun) % queries.length;
  return Array.from({ length: perRun }, (_, i) => queries[(offset + i) % queries.length]);
}

export async function webSearch(query, { apiKey, fetchImpl = nativeFetch, model, maxUses } = {}) {
  const items = [];
  try {
    if (!apiKey) return { items, error: 'ANTHROPIC_API_KEY not set' };
    const res = await fetchImpl('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: { 'x-api-key': apiKey, 'anthropic-version': '2023-06-01', 'content-type': 'application/json' },
      body: JSON.stringify(buildWebSearchRequest(query, { model, maxUses })),
      signal: AbortSignal.timeout(90000),
    });
    if (!res.ok) {
      let detail = '';
      try { detail = (await res.json())?.error?.message || ''; } catch { /* non-JSON error body */ }
      return { items, error: `Anthropic API HTTP ${res.status}${detail ? `: ${String(detail).slice(0, 120)}` : ''}` };
    }
    const parsed = parseWebSearchResponse(await res.json());
    if (parsed.error) { console.log(`  ✗ "${query.slice(0, 40)}": ${parsed.error}`); return parsed; }
    console.log(`  ✓ "${query.slice(0, 40)}": ${parsed.items.length} results`);
    return parsed;
  } catch (err) {
    console.log(`  ✗ "${query.slice(0, 40)}": ${err.message}`);
    return { items, error: err.message };
  }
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

async function scanKeyPages(config) {
  const pages = config.sources.org_pages.filter(p => p.status === 'active')
    .map(p => ({ name: p.name, url: p.url, selector: p.keywords.join('|') }));
  const items = [];
  const failed = [];
  for (const page of pages) {
    try {
      const res = await nativeFetch(page.url, { headers: { 'User-Agent': BROWSER_UA }, signal: AbortSignal.timeout(15000), redirect: 'follow' });
      if (!res.ok) { console.log(`  ⚠ ${page.name}: HTTP ${res.status}`); failed.push(page); continue; }
      items.push(...extractLinksFromHtml(await res.text(), page));
      console.log(`  ✓ ${page.name}: scanned`);
    } catch (err) {
      console.log(`  ⚠ ${page.name}: ${err.message.slice(0, 50)}`);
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
      const context = await browser.newContext({ userAgent: BROWSER_UA, viewport: { width: 1920, height: 1080 } });
      for (const page of failed) {
        let pw;
        try {
          pw = await context.newPage();
          await pw.goto(page.url, { waitUntil: 'domcontentloaded', timeout: 20000 });
          await pw.waitForTimeout(3000);
          const found = extractLinksFromHtml(await pw.content(), page);
          items.push(...found);
          console.log(`  ✓ ${page.name}: scanned via Playwright (${found.length} links)`);
        } catch (err) {
          skipped.push(`org_page:${page.name}: ${err.message.slice(0, 80)}`);
          console.log(`  ✗ ${page.name}: Playwright also failed`);
        } finally { if (pw) await pw.close().catch(() => {}); }
      }
      await browser.close();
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

// Classifier health for the run: any API/parse failure is reported; a run in which every attempted
// classification errored is not ok (likely an API outage or bad key), not a clean empty run.
export function summarizeClassifier(counts) {
  const errors = counts.classifier_errors || 0;
  const attempted = counts.classified || 0;
  if (errors === 0) return { ok: true, skipped: [] };
  return {
    ok: !(attempted > 0 && errors >= attempted),
    skipped: [`classifier: ${errors} of ${attempted} classifications failed (Claude API error or unparseable output); those candidates will be retried next run`],
  };
}

// Writes the scanner_runs row; never in dry-run. Returns true when a row was written.
export async function finishRun({ dryRun, db, record = recordRun, startedAt, counts, newRejected, skippedSources, ok = true }) {
  if (dryRun) return false;
  await record(db, { job: 'discover', startedAt, finishedAt: new Date().toISOString(), ok, counts: buildRunCounts(counts, newRejected), skippedSources });
  return true;
}

// Reads counts.rejectedUrls from the last 10 discover runs. A missing table is "no memory";
// any other read error is returned so the caller can record it in skippedSources.
export async function loadRejectedMemory(db) {
  try {
    const rows = await db.get('scanner_runs', 'select=counts&job=eq.discover&order=started_at.desc&limit=10');
    const set = new Set();
    for (const r of [...(rows || [])].reverse()) for (const u of r?.counts?.rejectedUrls || []) set.add(urlKey(u));
    return { urls: set, error: null };
  } catch (err) {
    if (/ 404 | PGRST205|does not exist|relation .* not found/i.test(err.message)) return { urls: new Set(), error: null };
    return { urls: new Set(), error: err.message };
  }
}

// Only deterministic rejections carry a rejectUrl (remembered across runs); dead URLs and unreadable
// pages are transient and are retried next run.
// Pre-insert screening up to and including the classifier. Returns
// { ok:true, pageText, cls } or { ok:false, reason, kind:'reject'|'dead'|'known'|'error', rejectUrl, classified? }.
// kind 'error' (classifier API/parse failure) is transient: no rejectUrl, retried next run.
// Known-rejected URLs are skipped before any page fetch or Claude call.
export async function screenCandidate(item, deps) {
  const { rejectedSet = new Set(), validateUrl: validate = validateUrl, fetchPageText: fetchText = fetchPageText, callClaude } = deps;
  if (!item.url) return { ok: false, kind: 'reject', reason: 'no URL', rejectUrl: null };
  const key = urlKey(item.url);
  if (rejectedSet.has(key)) return { ok: false, kind: 'known', reason: 'previously rejected URL', rejectUrl: null };
  if (!(await validate(item.url))) return { ok: false, kind: 'dead', reason: 'dead URL', rejectUrl: null };
  if (isPlatformDomain(extractDomain(item.url))) return { ok: false, kind: 'reject', reason: 'platform domain — not an application page', rejectUrl: key };
  if (isExcludedDomain(item.url)) return { ok: false, kind: 'reject', reason: 'excluded domain — false-positive source', rejectUrl: key };
  if (item.source === 'Web Search' && isNewsArticleUrl(item.url)) return { ok: false, kind: 'reject', reason: 'news article URL from web search', rejectUrl: key };
  const pageText = await fetchText(item.url);
  if (!pageText) return { ok: false, kind: 'reject', reason: 'page unreadable / bot-blocked — cannot classify', rejectUrl: null };
  const cls = await classifyCandidate({ title: item.title, snippet: item.snippet, pageText, url: item.url }, { callClaude });
  if (cls.error) return { ok: false, kind: 'error', reason: 'classifier error (Claude API or unparseable output) — will retry', rejectUrl: null, classified: true };
  if (!cls.isOpportunity) {
    const why = cls.fields._isActualOpportunity === false ? 'not an opportunity — blog/list/directory' : 'rejected by classifier (no film/media focus, or unparseable)';
    return { ok: false, kind: 'reject', reason: why, rejectUrl: key, classified: true };
  }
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
  if (!env.ANTHROPIC_API_KEY) throw new Error('Missing ANTHROPIC_API_KEY (needed for the focus classifier)');
  const db = createDb(env);
  const callClaude = makeAnthropicCaller(env.ANTHROPIC_API_KEY);
  const registry = await hasRegistryColumns(db);

  console.log(`\n🎬 FRA Opportunity Discovery — ${startedAt.slice(0, 10)}`);
  console.log(`   Mode: ${dryRun ? 'DRY RUN (no writes, no email, no logo downloads)' : 'LIVE'}${limit ? `, limit ${limit}` : ''}; registry columns: ${registry ? 'yes' : 'no (focus/next_check_at not written)'}`);

  const skippedSources = [];
  const counts = { collected: 0, candidates: 0, processed: 0, inserted: 0, would_insert: 0, rejected: 0, dead_url: 0, failed: 0, classified: 0, classifier_errors: 0, filtered_by_signal: 0 };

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
  const gm = await collectGmail(env, config, env.ANTHROPIC_API_KEY);
  skippedSources.push(...gm.skipped);
  if (gm.parked.length) counts.parked_sources = gm.parked;
  collected.push(...gm.items);

  console.log('\n🔍 Searching web for opportunities...');
  const wsConfig = config.sources.web_search;
  const allActive = wsConfig.queries.filter(q => q.status === 'active').map(q => q.q);
  const activeQueries = selectQueries(allActive, { perRun: wsConfig.max_queries_per_run ?? DEFAULT_QUERIES_PER_RUN });
  console.log(`   ${activeQueries.length} of ${allActive.length} active queries this run (max ${wsConfig.max_uses_per_query ?? DEFAULT_MAX_USES} searches each)`);
  let emptyQueries = 0;
  const searchErrors = [];
  for (const q of activeQueries) {
    const { items, error } = await webSearch(q, { apiKey: env.ANTHROPIC_API_KEY, model: wsConfig.model, maxUses: wsConfig.max_uses_per_query });
    if (error) { searchErrors.push(`"${q.slice(0, 40)}": ${error}`); }
    else if (items.length === 0) emptyQueries++;
    for (const item of items) {
      if (isJunkTitle(item.title)) continue;
      const g = gateText(item);
      if (!hasOpportunitySignal(g.title, g.snippet) || !isRelevant(`${g.title} ${g.snippet}`)) { counts.filtered_by_signal++; continue; }
      collected.push(item);
    }
    await new Promise(r => setTimeout(r, 500));
  }

  console.log(`   web search: ${counts.filtered_by_signal} lead(s) dropped by signal/relevance gates`);
  if (searchErrors.length > 0) {
    skippedSources.push(`web_search: ${searchErrors.length}/${activeQueries.length} queries failed (e.g. ${searchErrors[0]})`);
  }
  if (emptyQueries > 0) {
    skippedSources.push(`web_search: ${emptyQueries}/${activeQueries.length} queries returned no results (web_search tool found nothing, or the Anthropic API returned an empty result list)`);
  }

  console.log('\n🌐 Checking key organisation pages...');
  const kp = await scanKeyPages(config);
  skippedSources.push(...kp.skipped);
  collected.push(...kp.items);

  counts.collected = collected.length;

  // Known URLs/titles (DB, news, remembered rejects) are dropped BEFORE batching so fresh candidates fill the batch.
  const candidates = selectFreshCandidates(collected, { oppTitles, newsTitles, knownUrls: [oppUrls, newsUrls, memory.urls] });
  counts.candidates = candidates.length;

  const batch = candidates.slice(0, limit ?? 15);
  console.log(`\n🎯 ${collected.length} collected, ${candidates.length} after dedup; processing ${batch.length}`);
  const wouldInsert = [];

  for (const item of batch) {
    counts.processed++;
    const tag = item.title.slice(0, 55);
    const screen = await screenCandidate(item, { rejectedSet: memory.urls, callClaude });
    if (screen.classified) counts.classified++;
    if (!screen.ok) {
      console.log(`  ✗ SKIP (${screen.reason}): ${tag}`);
      if (screen.kind === 'dead') counts.dead_url++;
      else if (screen.kind === 'error') counts.classifier_errors++;
      else counts.rejected++;
      if (screen.rejectUrl) newRejected.push(screen.rejectUrl);
      continue;
    }
    const { pageText, cls } = screen;

    const scraped = mergeFields(regexExtractFields(pageText), {
      ...(detectCountry(pageText) ? { _detectedCountry: detectCountry(pageText) } : {}),
      ...(detectGeoScope(pageText) ? { _geoScope: detectGeoScope(pageText) } : {}),
    }, cls.fields);
    const enrichedFields = Object.entries(scraped).filter(([k, v]) => !k.startsWith('_') && v && v !== 'TBC').length;

    // Africa-relevance gate (shipped fix): the classifier's africa flag must be corroborated by the
    // keyword check; otherwise an Africa claim is dropped, leaving AI-only or rejecting.
    const combinedText = `${item.title} ${item.snippet || ''} ${scraped.description || ''}`;
    const africa = cls.africa && isAfricaRelevant(combinedText, item.source);
    const focus = deriveFocus({ africa, ai: cls.ai });
    if (focus === null) { console.log(`  ✗ SKIP (not Africa-relevant): ${tag}`); counts.rejected++; newRejected.push(urlKey(item.url)); continue; }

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
  }

  const clsHealth = summarizeClassifier(counts);
  skippedSources.push(...clsHealth.skipped);

  console.log('\n' + '─'.repeat(60));
  console.log(`📊 DISCOVERY SUMMARY — ${JSON.stringify(counts)}`);
  if (skippedSources.length) console.log(`   Skipped sources (${skippedSources.length}):\n   - ${skippedSources.join('\n   - ')}`);
  console.log('─'.repeat(60));

  if (!dryRun) {
    try {
      await finishRun({ dryRun, db, startedAt, counts, newRejected, skippedSources, ok: clsHealth.ok });
    } catch (err) {
      console.log(`  ✗ Could not record scanner_runs row: ${err.message}`);
    }
    if (counts.inserted > 0 && env.RESEND_API_KEY) {
      const siteUrl = env.NEXT_PUBLIC_SITE_URL || 'https://film-resource-africa.com';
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
