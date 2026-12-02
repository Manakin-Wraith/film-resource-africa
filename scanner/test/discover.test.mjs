import test from 'node:test';
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import { parseArgs, mergeFields, decideStatus, buildOppRecord, makeRelevanceFilter, collectKnownUrls, mergeRejectedUrls, urlKey, selectFreshCandidates, buildRunCounts, finishRun, loadRejectedMemory, screenCandidate, REJECTED_URL_CAP, collectGmail, isGmailEnabled, parseQuotaHeaders, isQuotaLow, webSearchOk, webSearch, buildBraveRequest, parseBraveResponse, collectWebSearch, cleanSnippet, selectQueries, gateText, urlPathWords, orgPageFallbackVerdict } from '../discover.mjs';
import { isDuplicate, normalizeUrl } from '../lib/dedup.mjs';
import { hasOpportunitySignal } from '../lib/dedup.mjs';
import { setExcludeDomains } from '../lib/extract.mjs';
import { RULES_VERSION } from '../lib/classify.mjs';

setExcludeDomains({ exclude_domains: { list: [] } });

const NOW = new Date('2026-12-01T00:00:00Z');

test('parseArgs reads --dry-run and --limit', () => {
  assert.deepEqual(parseArgs(['--dry-run', '--limit=10']), { dryRun: true, limit: 10 });
  assert.deepEqual(parseArgs([]), { dryRun: false, limit: null });
  assert.equal(parseArgs(['--limit=abc']).limit, null);
});

test('mergeFields keeps false and drops empty/TBC', () => {
  const m = mergeFields({ Cost: 'Free', 'Next Deadline': 'x' }, {}, { _isActualOpportunity: false, 'Next Deadline': 'TBC', Cost: '', category: 'Festivals' });
  assert.equal(m._isActualOpportunity, false);
  assert.equal(m['Next Deadline'], 'x');
  assert.equal(m.Cost, 'Free');
  assert.equal(m.category, 'Festivals');
});

const full = { _isActualOpportunity: true, 'Next Deadline': '30 June 2027', 'Who Can Apply / Eligibility': 'a', 'What Do You Get If Selected?': 'b', 'What to Submit': 'c' };

test('decideStatus: anti-invention rail', () => {
  assert.equal(decideStatus({ url: 'https://x.org/a' }, full).status, 'pending');
  assert.equal(decideStatus({ url: 'https://lnkd.in/a' }, full).status, 'unverified');
  assert.equal(decideStatus({ url: 'https://x.org/a', _emailDeadline: '1 May 2027' }, { _isActualOpportunity: true }).status, 'unverified');
  assert.equal(decideStatus({ url: 'https://x.org/a' }, { ...full, 'What to Submit': 'TBC', 'What Do You Get If Selected?': 'TBC' }).status, 'needs_enrichment');
});

test('buildOppRecord writes focus/next_check_at only with registry columns', () => {
  const item = { title: 'Fund', url: 'https://x.org/a', snippet: 's' };
  const d = decideStatus(item, full);
  const withReg = buildOppRecord({ item, scraped: full, decision: d, focus: 'ai', registry: true, now: NOW });
  assert.equal(withReg.focus, 'ai');
  assert.equal(withReg.next_check_at, NOW.toISOString());
  assert.equal(withReg['Apply:'], 'https://x.org/a');
  assert.equal(withReg.deadline_date, '2027-06-30');
  const noReg = buildOppRecord({ item, scraped: full, decision: d, focus: 'ai', registry: false, now: NOW });
  assert.equal('focus' in noReg, false);
  assert.equal('next_check_at' in noReg, false);
});

test('relevance filter needs min keyword matches (AI group included)', () => {
  const f = makeRelevanceFilter({ relevance_keywords: { ai: ['ai film', 'generative video'] }, filters: { min_keyword_matches: 2 } });
  assert.equal(f('AI film lab for generative video'), true);
  assert.equal(f('AI film lab'), false);
});

test('(a) candidate matching an existing Apply: URL under a different title is detected, incl. rejected rows', () => {
  const rows = [
    { title: 'Old Name', 'Apply:': 'https://Fund.org/apply/', status: 'approved' },
    { title: 'Gone', 'Apply:': 'http://rejected.org/call?utm=1', status: 'rejected' },
    { title: 'No url', 'Apply:': '' },
  ];
  const known = collectKnownUrls(rows);
  const titles = new Set(rows.map(r => r.title.toLowerCase()));
  for (const item of [{ title: 'Renamed Fund 2027', url: 'https://fund.org/apply' }, { title: 'Brand new title', url: 'https://www.rejected.org/call' }]) {
    assert.equal(isDuplicate(item.title, titles), false);
    assert.equal(known.has(urlKey(item.url)), true, item.url);
  }
  assert.equal(known.has(urlKey('https://other.org/x')), false);
  // real normalizeUrl does not strip www; urlKey does, and both variants match
  assert.notEqual(normalizeUrl('https://www.a.org/x'), normalizeUrl('https://a.org/x'));
  assert.equal(urlKey('https://www.a.org/x/'), urlKey('http://a.org/x?y=1'));
});

test('(b) URL in prior runs rejectedUrls is skipped before any page fetch', async () => {
  const db = { get: async () => [{ counts: { rules_version: RULES_VERSION, rejectedUrls: ['bad.org/x'] } }, { counts: {} }, { counts: null }] };
  const { urls, error } = await loadRejectedMemory(db);
  assert.equal(error, null);
  let fetched = 0;
  const deps = {
    rejectedSet: urls,
    validateUrl: async () => true, fetchPageText: async () => { fetched++; return 'text'; },
  };
  const r = await screenCandidate({ title: 'T', url: 'https://bad.org/x/', source: 'Web Search' }, deps);
  assert.equal(r.ok, false);
  assert.equal(r.kind, 'known');
  assert.equal(r.code, 'previously_rejected');
  assert.equal(fetched, 0);
});

test('loadRejectedMemory tolerates a missing table but reports other errors', async () => {
  const missing = await loadRejectedMemory({ get: async () => { throw new Error('Supabase GET scanner_runs failed: 404 {"code":"PGRST205"}'); } });
  assert.deepEqual([missing.urls.size, missing.error], [0, null]);
  const other = await loadRejectedMemory({ get: async () => { throw new Error('Supabase GET scanner_runs failed: 500 boom'); } });
  assert.match(other.error, /500/);
});

test('(c) only deterministic rejects get a rejectUrl; dead and unreadable do not', async () => {
  const base = { rejectedSet: new Set() };
  const dead = await screenCandidate({ title: 'a', url: 'https://dead.org/a' }, { ...base, validateUrl: async () => false, fetchPageText: async () => 'p' });
  assert.equal(dead.kind, 'dead');
  assert.equal(dead.rejectUrl, null);
  const blank = await screenCandidate({ title: 'a', url: 'https://blank.org/a' }, { ...base, validateUrl: async () => true, fetchPageText: async () => '' });
  assert.equal(blank.rejectUrl, null);
  const rej = await screenCandidate({ title: 'b', url: 'https://www.x.org/b' }, { ...base, validateUrl: async () => true, fetchPageText: async () => 'page' });
  assert.equal(rej.ok, false);
  assert.equal(rej.rejectUrl, 'x.org/b');
  assert.equal(rej.code, 'weak_opportunity_evidence');
  const plat = await screenCandidate({ title: 'c', url: 'https://linkedin.com/p/1' }, { ...base, validateUrl: async () => true, fetchPageText: async () => 'page' });
  assert.equal(plat.rejectUrl, 'linkedin.com/p/1');
});

test('buildRunCounts: only this run rejects, no carry-forward, cap respected', () => {
  const c = buildRunCounts({ inserted: 1 }, ['x.org/b', 'x.org/b', 'y.org/c']);
  assert.deepEqual(c.rejectedUrls, ['x.org/b', 'y.org/c']);
  assert.equal(c.inserted, 1);
  const many = Array.from({ length: REJECTED_URL_CAP + 20 }, (_, i) => `u.org/${i}`);
  const capped = buildRunCounts({}, many).rejectedUrls;
  assert.equal(capped.length, REJECTED_URL_CAP);
  assert.equal(capped.at(-1), `u.org/${REJECTED_URL_CAP + 19}`);
  assert.equal(mergeRejectedUrls(['old.org/1'], ['new.org/2']).length, 2);
});

test('finishRun: dry-run never records; live run records current-run rejects', async () => {
  const calls = [];
  const record = async (_db, row) => { calls.push(row); };
  assert.equal(await finishRun({ dryRun: true, db: {}, record, startedAt: 's', counts: {}, newRejected: ['a.org/1'], skippedSources: [] }), false);
  assert.equal(calls.length, 0);
  assert.equal(await finishRun({ dryRun: false, db: {}, record, startedAt: 's', counts: { inserted: 0 }, newRejected: ['a.org/1'], skippedSources: ['g'] }), true);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].job, 'discover');
  assert.deepEqual(calls[0].counts.rejectedUrls, ['a.org/1']);
  assert.deepEqual(calls[0].skippedSources, ['g']);
});

test('known URLs are filtered before batching so fresh candidates fill the batch', () => {
  const remembered = new Set(Array.from({ length: 20 }, (_, i) => `bad.org/${i}`));
  const collected = [
    ...Array.from({ length: 20 }, (_, i) => ({ title: `Bad call number ${i} zebra`, url: `https://www.bad.org/${i}` })),
    { title: 'Fresh Fund Alpha', url: 'https://fresh.org/a' },
    { title: 'Existing Under New Name Quokka', url: 'https://old.org/x' },
  ];
  const out = selectFreshCandidates(collected, { oppTitles: new Set(), newsTitles: new Set(), knownUrls: [new Set(['old.org/x']), new Set(), remembered] });
  assert.deepEqual(out.map(i => i.title), ['Fresh Fund Alpha']);
  assert.equal(out.slice(0, 15).length, 1);
});

test('screenCandidate runs the rules classifier: accepts a real call, rejects with a reason code and counts it', async () => {
  const page = 'The Sahel Documentary Fund supports African filmmakers. Eligibility: open to filmmakers in Africa. Grants of up to USD 15,000. Deadline: 30 June 2099. Please submit a treatment and budget. Apply online. Programme details.';
  const deps = { rejectedSet: new Set(), validateUrl: async () => true, fetchPageText: async () => page };
  const ok = await screenCandidate({ title: 'Sahel Documentary Fund open call', snippet: 'Grants for African filmmakers', url: 'https://sahelfund.org/apply', source: 'Web Search' }, deps);
  assert.equal(ok.ok, true);
  assert.equal(ok.cls.focus, 'africa');
  const generic = await screenCandidate({ title: 'Rural Water Fund open call', snippet: '', url: 'https://water.org/apply' }, { ...deps, fetchPageText: async () => 'Rural Water Fund for Africa. Grants for NGOs in Kenya. Eligibility: registered NGOs. Deadline: 10 August 2099. Apply with a budget. Programme funding.' });
  assert.equal(generic.ok, false);
  assert.equal(generic.code, 'africa_without_film_media');
  assert.equal(generic.rejectUrl, 'water.org/apply');
  assert.equal((await screenCandidate({ title: 'a', url: 'https://linkedin.com/x' }, deps)).code, 'platform_domain');
});

test('I1 finishRun records ok:false when told', async () => {
  const calls = [];
  await finishRun({ dryRun: false, db: {}, record: async (_d, row) => { calls.push(row); }, startedAt: 's', counts: {}, newRejected: [], skippedSources: ['x'], ok: false });
  assert.equal(calls[0].ok, false);
  await finishRun({ dryRun: false, db: {}, record: async (_d, row) => { calls.push(row); }, startedAt: 's', counts: {}, newRejected: [], skippedSources: [] });
  assert.equal(calls[1].ok, true);
});

test('Gmail: parked = silent no-op; enabled without an extractor = skipped source, no network', async () => {
  const origFetch = globalThis.fetch;
  globalThis.fetch = () => { throw new Error('no network allowed'); };
  try {
    assert.deepEqual(collectGmail({ sources: { gmail: { enabled: false } } }), { items: [], skipped: [], parked: ['gmail'] });
    assert.equal(isGmailEnabled({ sources: { gmail: {} } }), true);
    const on = collectGmail({ sources: { gmail: { enabled: true } } });
    assert.deepEqual(on.items, []);
    assert.equal(on.skipped.length, 1);
    assert.match(on.skipped[0], /^gmail: no extractor available/);
    assert.deepEqual(on.parked, []);
  } finally { globalThis.fetch = origFetch; }
});

test('scanner/ has no Anthropic API usage left', async () => {
  const { readdirSync, readFileSync } = await import('node:fs');
  const dir = new URL('../', import.meta.url);
  const files = [...readdirSync(dir).filter(f => f.endsWith('.mjs')).map(f => new URL(f, dir)), ...readdirSync(new URL('lib/', dir)).map(f => new URL(`lib/${f}`, dir))];
  for (const f of files) assert.doesNotMatch(readFileSync(f, 'utf8'), /api\.anthropic\.com|ANTHROPIC_API_KEY/, f.pathname);
});

// Fixture shaped like the documented Brave web search response (web.results[].title/url/description).
const BRAVE_FIXTURE = {
  type: 'search',
  query: { original: 'african film fund open call 2026', more_results_available: true },
  web: { type: 'search', results: [
    { title: 'Example Fund &amp; Lab Open Call', url: 'https://fund.example/open-call', description: 'Applications are <strong>open</strong> to African filmmakers until 30 June 2027. &quot;Apply&quot; now.', age: 'April 30, 2026', extra_snippets: ['more'] },
    { title: 'Duplicate of the same page', url: 'https://www.fund.example/open-call/', description: 'dup' },
    { title: 'Lab Applications', url: 'https://lab.example/apply' },
    { title: 'bad scheme', url: 'javascript:alert(1)', description: 'x' },
    { title: 'ftp', url: 'ftp://x.org/a', description: 'x' },
  ] },
};
const okJson = (body) => async () => ({ ok: true, status: 200, json: async () => body });
const errResp = (status, body = '') => async () => ({ ok: false, status, text: async () => body });

test('brave: request shape (endpoint, q, count, token and accept headers)', async () => {
  let seen;
  await webSearch('african film grants', { apiKey: 'k-test', fetchImpl: async (url, init) => { seen = { url, init }; return { ok: true, json: async () => ({}) }; } });
  const u = new URL(seen.url);
  assert.equal(`${u.origin}${u.pathname}`, 'https://api.search.brave.com/res/v1/web/search');
  assert.equal(u.searchParams.get('q'), 'african film grants');
  assert.equal(u.searchParams.get('count'), '10');
  assert.equal(seen.init.method, 'GET');
  assert.equal(seen.init.headers['X-Subscription-Token'], 'k-test');
  assert.equal(seen.init.headers.Accept, 'application/json');
  assert.equal(buildBraveRequest('site:docubox.org open call', { apiKey: 'k' }).url.includes('site%3Adocubox.org'), true);
});

test('brave: parses web.results, strips tags/entities, dedupes URLs, http(s) only', async () => {
  const r = await webSearch('q', { apiKey: 'k', fetchImpl: okJson(BRAVE_FIXTURE) });
  assert.equal(r.error, undefined);
  assert.equal(r.items.length, 2);
  assert.deepEqual(r.items[0], { title: 'Example Fund & Lab Open Call', url: 'https://fund.example/open-call', snippet: 'Applications are open to African filmmakers until 30 June 2027. "Apply" now.', source: 'Web Search', type: 'opportunity' });
  assert.equal(r.items[1].snippet, '');
});

test('brave: snippets are capped', () => {
  const s = cleanSnippet('<b>' + 'word '.repeat(200) + '</b>');
  assert.ok(s.length <= 300);
  assert.ok(s.endsWith('…'));
  assert.equal(cleanSnippet(undefined), '');
});

test('brave: empty results are empty, not an error', async () => {
  assert.deepEqual(await webSearch('q', { apiKey: 'k', fetchImpl: okJson({ web: { results: [] } }) }), { items: [] });
  assert.deepEqual(parseBraveResponse({}), { items: [] });
});

test('brave: error mapping distinguishes bad key, quota exhausted, credit, rate limit', async () => {
  const key = await webSearch('q', { apiKey: 'k', fetchImpl: errResp(401) });
  assert.match(key.error, /key rejected.*401.*BRAVE_SEARCH_API_KEY/); assert.equal(key.fatal, true);
  assert.match((await webSearch('q', { apiKey: 'k', fetchImpl: errResp(403) })).error, /key rejected.*403/);
  const quota = await webSearch('q', { apiKey: 'k', fetchImpl: errResp(429, '{"error":{"code":"QUOTA_LIMITED"}}') });
  assert.match(quota.error, /monthly quota exhausted/); assert.equal(quota.fatal, true);
  const rate = await webSearch('q', { apiKey: 'k', fetchImpl: errResp(429, '{"error":{"code":"RATE_LIMITED"}}') });
  assert.match(rate.error, /rate limited/); assert.equal(rate.fatal, false);
  const credit = await webSearch('q', { apiKey: 'k', fetchImpl: errResp(402, '{"error":{"code":"CREDIT_EXHAUSTED"}}') });
  assert.match(credit.error, /credit\/usage limit/); assert.equal(credit.fatal, true);
  assert.match((await webSearch('q', { apiKey: 'k', fetchImpl: errResp(500) })).error, /HTTP 500/);
  assert.equal((await webSearch('q', { apiKey: 'k', fetchImpl: async () => { throw new Error('socket hang up'); } })).error, 'socket hang up');
  assert.match((await webSearch('q', {})).error, /BRAVE_SEARCH_API_KEY not set/);
});

test('collectWebSearch: missing key is a skipped source, no request, no crash', async () => {
  const boom = async () => { throw new Error('must not fetch'); };
  const r = await collectWebSearch(['a', 'b'], { apiKey: undefined, fetchImpl: boom, isRelevant: () => true, counts: { filtered_by_signal: 0 } });
  assert.deepEqual(r, { items: [], skipped: ['web_search: BRAVE_SEARCH_API_KEY not set'], ok: false, quota: null });
});

test('collectWebSearch: spaces requests by the interval, gates leads and counts filtered_by_signal', async () => {
  const sleeps = [];
  const counts = { filtered_by_signal: 0 };
  const body = { web: { results: [
    { title: 'Film Fund Open Call', url: 'https://a.example/call', description: 'Open call for African filmmakers, apply now' },
    { title: 'Weather today', url: 'https://b.example/weather', description: 'sunny' },
  ] } };
  const relevant = makeRelevanceFilter({ relevance_keywords: { x: ['african', 'film', 'open call'] }, filters: { min_keyword_matches: 2 } });
  const r = await collectWebSearch(['q1', 'q2', 'q3'], { apiKey: 'k', fetchImpl: okJson(body), isRelevant: relevant, counts, sleep: async (ms) => { sleeps.push(ms); }, intervalMs: 1100 });
  assert.deepEqual(sleeps, [1100, 1100]); // between requests, not before the first
  assert.equal(counts.filtered_by_signal, 3);
  assert.equal(r.items.length, 3);
  assert.deepEqual(r.skipped, []);
});

test('collectWebSearch: a fatal error (quota/key) stops the run and is surfaced once in skipped sources', async () => {
  let calls = 0;
  const f = async () => { calls++; return { ok: false, status: 429, text: async () => 'QUOTA_LIMITED' }; };
  const r = await collectWebSearch(['q1', 'q2', 'q3'], { apiKey: 'k', fetchImpl: f, isRelevant: () => true, counts: { filtered_by_signal: 0 }, sleep: async () => {} });
  assert.equal(calls, 1);
  assert.equal(r.skipped.length, 1);
  assert.match(r.skipped[0], /stopped after 1\/3.*monthly quota exhausted/);
});

test('collectWebSearch: transient errors and empty queries are reported without stopping', async () => {
  const seq = [errResp(500), okJson({ web: { results: [] } }), okJson({ web: { results: [] } })];
  let i = 0;
  const r = await collectWebSearch(['q1', 'q2', 'q3'], { apiKey: 'k', fetchImpl: (...a) => seq[i++](...a), isRelevant: () => true, counts: { filtered_by_signal: 0 }, sleep: async () => {} });
  assert.equal(i, 3);
  assert.match(r.skipped[0], /1\/3 queries failed/);
  assert.match(r.skipped[1], /2\/3 queries returned no results/);
});

test('web_search config: cap keeps ~60 runs/month under the ~1,000 free requests', () => {
  const cfg = JSON.parse(readFileSync(new URL('../../scanner_config.json', import.meta.url), 'utf8')).sources.web_search;
  assert.equal(cfg.engine, 'brave_search');
  assert.ok(cfg.max_queries_per_run * 62 <= 800, 'monthly requests (2 runs/day x 31 days) leave margin under ~1,000');
  assert.ok(cfg.min_interval_ms >= 1000);
});

test('selectQueries: caps per run and rotates so every query is covered over runs', () => {
  const qs = Array.from({ length: 10 }, (_, i) => `q${i}`);
  assert.deepEqual(selectQueries(qs, { perRun: 20 }), qs);
  const at = (h) => selectQueries(qs, { perRun: 4, now: new Date(Date.UTC(2026, 11, 1, h)) });
  assert.equal(at(6).length, 4);
  const covered = new Set();
  for (let slot = 0; slot < 5; slot++) selectQueries(qs, { perRun: 4, now: new Date(slot * 12 * 3600000) }).forEach(q => covered.add(q));
  assert.equal(covered.size, 10);
});

test('recall: web-search leads are gated on title + URL path words, not the title alone', () => {
  const lead = { title: 'Example Fund', url: 'https://example.org/apply-film-grant-2027', snippet: '', source: 'Web Search' };
  assert.equal(hasOpportunitySignal(lead.title, ''), false); // the old title-only gate dropped it
  const g = gateText(lead);
  assert.equal(hasOpportunitySignal(g.title, g.snippet), true);
  assert.match(g.snippet, /apply film grant 2027/);
  // non-search leads keep title + snippet only
  assert.equal(gateText({ title: 'T', url: 'https://x.org/apply-grant', snippet: 's', source: 'Cineuropa' }).snippet, 's');
  assert.equal(urlPathWords('not a url'), '');
  // cited snippet is kept alongside the path words
  assert.match(gateText({ ...lead, snippet: 'Open to African filmmakers' }).snippet, /^Open to African filmmakers apply film grant/);
});

test('M6 rejection memory only unions runs stamped with the current rules_version', async () => {
  const db = { get: async () => [
    { counts: { rules_version: RULES_VERSION, rejectedUrls: ['new.org/a'] } },
    { counts: { rules_version: RULES_VERSION - 1, rejectedUrls: ['old.org/b'] } },
    { counts: { rejectedUrls: ['unversioned.org/c'] } },
  ] };
  const { urls } = await loadRejectedMemory(db);
  assert.deepEqual([...urls], ['new.org/a']);
});

test('M2 cleanSnippet decodes entities before stripping tags', () => {
  assert.equal(cleanSnippet('a &lt;script&gt;alert(1)&lt;/script&gt; b'), 'a alert(1) b');
  assert.equal(cleanSnippet('<b>x</b> &amp; y'), 'x & y');
});

test('I8 quota headers: monthly value (second) is read; low thresholds; missing headers tolerated', async () => {
  const hdr = (o) => ({ get: (n) => o[n.toLowerCase()] ?? null });
  assert.deepEqual(parseQuotaHeaders(hdr({ 'x-ratelimit-remaining': '1, 640', 'x-ratelimit-limit': '1, 1000', 'x-ratelimit-reset': '1, 86400' })), { remaining: 640, limit: 1000, resetSeconds: 86400 });
  assert.equal(parseQuotaHeaders(hdr({ 'x-ratelimit-remaining': '49, 0', 'x-ratelimit-limit': '50, 0' })), null); // no monthly figure
  assert.equal(parseQuotaHeaders(undefined), null);
  assert.equal(parseQuotaHeaders({ get: () => { throw new Error('x'); } }), null);
  assert.equal(isQuotaLow({ remaining: 99, limit: null }), true);
  assert.equal(isQuotaLow({ remaining: 150, limit: 2000 }), true);   // < 10%
  assert.equal(isQuotaLow({ remaining: 640, limit: 1000 }), false);
  assert.equal(isQuotaLow(null), false);
  const body = { web: { results: [{ title: 'Film Fund Open Call', url: 'https://a.example/c', description: 'Open call for African filmmakers, apply now' }] } };
  const lowResp = async () => ({ ok: true, status: 200, headers: hdr({ 'x-ratelimit-remaining': '1, 40', 'x-ratelimit-limit': '1, 1000' }), json: async () => body });
  const r = await collectWebSearch(['q1', 'q2'], { apiKey: 'k', fetchImpl: lowResp, isRelevant: () => true, counts: { filtered_by_signal: 0 }, sleep: async () => {} });
  assert.equal(r.quota.remaining, 40);
  assert.ok(r.skipped.some(s => /Brave quota low \(40 requests remaining of 1000\)/.test(s)));
  assert.equal(r.ok, true);
});

test('I7 dead web-search phase is not a clean run (pure + via collectWebSearch)', async () => {
  assert.equal(webSearchOk({ expected: true, hasKey: false }), false);
  assert.equal(webSearchOk({ expected: false, hasKey: false }), true);
  assert.equal(webSearchOk({ expected: true, hasKey: true, attempted: 3, errors: 3, fatal: false }), false); // all errored
  assert.equal(webSearchOk({ expected: true, hasKey: true, attempted: 3, errors: 1, fatal: false }), true);  // partial failure
  assert.equal(webSearchOk({ expected: true, hasKey: true, attempted: 1, errors: 1, fatal: true }), false);
  const nokey = await collectWebSearch(['q'], { apiKey: undefined, isRelevant: () => true });
  assert.equal(nokey.ok, false);
  const quota = await collectWebSearch(['q1', 'q2'], { apiKey: 'k', fetchImpl: errResp(429, 'QUOTA_LIMITED'), isRelevant: () => true, counts: { filtered_by_signal: 0 }, sleep: async () => {} });
  assert.equal(quota.ok, false);
  const allErr = await collectWebSearch(['q1', 'q2'], { apiKey: 'k', fetchImpl: errResp(500), isRelevant: () => true, counts: { filtered_by_signal: 0 }, sleep: async () => {} });
  assert.equal(allErr.ok, false);
  const partial = [errResp(500), okJson({ web: { results: [] } })]; let i = 0;
  const part = await collectWebSearch(['q1', 'q2'], { apiKey: 'k', fetchImpl: (...a) => partial[i++](...a), isRelevant: () => true, counts: { filtered_by_signal: 0 }, sleep: async () => {} });
  assert.equal(part.ok, true);
  assert.ok(part.skipped.length > 0);
});

const NORMAL_BODY = 'Funding calls, labs and markets for African filmmakers. Browse our programmes, read the guidelines and meet the team behind the festival. '.repeat(3);

test('orgPageFallbackVerdict: plain 403 and Playwright saw no links is a skipped source', () => {
  const v = orgPageFallbackVerdict({ name: 'Durban FilmMart', plainStatus: 403, bodyText: NORMAL_BODY, linkCount: 0 });
  assert.equal(v.ok, false);
  assert.equal(v.line, 'org_page:Durban FilmMart: blocked (HTTP 403), Playwright fallback saw nothing');
});

test('orgPageFallbackVerdict: blocked/too-short body is skipped even with a non-403 plain failure', () => {
  assert.equal(orgPageFallbackVerdict({ name: 'X', plainStatus: 500, bodyText: '', linkCount: 0 }).ok, false);
  assert.equal(orgPageFallbackVerdict({ name: 'X', bodyText: 'Just a moment... ' + NORMAL_BODY, linkCount: 2 }).ok, false);
  assert.match(orgPageFallbackVerdict({ name: 'X', bodyText: '', linkCount: 0 }).line, /^org_page:X: blocked, Playwright fallback saw nothing$/);
});

test('orgPageFallbackVerdict: a normal page with zero candidate links stays a success', () => {
  assert.equal(orgPageFallbackVerdict({ name: 'X', plainStatus: 500, bodyText: NORMAL_BODY, linkCount: 0 }).ok, true);
  assert.equal(orgPageFallbackVerdict({ name: 'X', plainStatus: 403, bodyText: NORMAL_BODY, linkCount: 3 }).ok, true);
  assert.equal(orgPageFallbackVerdict({ name: 'X', plainStatus: undefined, bodyText: NORMAL_BODY, linkCount: 0 }).ok, true);
});

test('orgPageFallbackVerdict: Playwright itself getting 403 or 404 is skipped', () => {
  assert.match(orgPageFallbackVerdict({ name: 'X', plainStatus: 500, pwStatus: 403, bodyText: NORMAL_BODY, linkCount: 1 }).line, /\(HTTP 403\)/);
  assert.equal(orgPageFallbackVerdict({ name: 'X', pwStatus: 404, bodyText: NORMAL_BODY, linkCount: 0 }).ok, false);
});
