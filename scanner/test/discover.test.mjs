import test from 'node:test';
import assert from 'node:assert/strict';
import { parseArgs, mergeFields, decideStatus, buildOppRecord, makeRelevanceFilter, collectKnownUrls, mergeRejectedUrls, loadRejectedMemory, screenCandidate, REJECTED_URL_CAP } from '../discover.mjs';
import { isDuplicate, normalizeUrl } from '../lib/dedup.mjs';
import { setExcludeDomains } from '../lib/extract.mjs';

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
    assert.equal(known.has(normalizeUrl(item.url)) || known.has(normalizeUrl(item.url).replace(/^www\./, '')), true, item.url);
  }
  assert.equal(known.has(normalizeUrl('https://other.org/x')), false);
});

test('(b) URL in prior runs rejectedUrls is skipped before callClaude', async () => {
  const db = { get: async () => [{ counts: { rejectedUrls: ['bad.org/x'] } }, { counts: {} }, { counts: null }] };
  const { urls, error } = await loadRejectedMemory(db);
  assert.equal(error, null);
  let called = 0, fetched = 0;
  const deps = {
    rejectedSet: urls, callClaude: async () => { called++; return '{}'; },
    validateUrl: async () => true, fetchPageText: async () => { fetched++; return 'text'; },
  };
  const r = await screenCandidate({ title: 'T', url: 'https://bad.org/x/', source: 'Web Search' }, deps);
  assert.equal(r.ok, false);
  assert.equal(r.kind, 'known');
  assert.equal(called, 0);
  assert.equal(fetched, 0);
});

test('loadRejectedMemory tolerates a missing table but reports other errors', async () => {
  const missing = await loadRejectedMemory({ get: async () => { throw new Error('Supabase GET scanner_runs failed: 404 {"code":"PGRST205"}'); } });
  assert.deepEqual([missing.urls.size, missing.error], [0, null]);
  const other = await loadRejectedMemory({ get: async () => { throw new Error('Supabase GET scanner_runs failed: 500 boom'); } });
  assert.match(other.error, /500/);
});

test('(c) rejected and dead URLs are returned for recording; cap respected', async () => {
  const deps = { rejectedSet: new Set(), callClaude: async () => JSON.stringify({ is_actual_opportunity: false }), validateUrl: async (u) => !u.includes('dead'), fetchPageText: async () => 'page' };
  const dead = await screenCandidate({ title: 'a', url: 'https://dead.org/a' }, deps);
  assert.equal(dead.kind, 'dead');
  assert.equal(dead.rejectUrl, 'dead.org/a');
  const rej = await screenCandidate({ title: 'b', url: 'https://x.org/b' }, deps);
  assert.equal(rej.ok, false);
  assert.equal(rej.rejectUrl, 'x.org/b');
  const merged = mergeRejectedUrls(['old.org/1', 'x.org/b'], [dead.rejectUrl, rej.rejectUrl]);
  assert.deepEqual(merged, ['old.org/1', 'dead.org/a', 'x.org/b']);
  const many = Array.from({ length: REJECTED_URL_CAP + 50 }, (_, i) => `u.org/${i}`);
  const capped = mergeRejectedUrls(many, ['new.org/z']);
  assert.equal(capped.length, REJECTED_URL_CAP);
  assert.equal(capped.at(-1), 'new.org/z');
  assert.equal(capped.includes('u.org/0'), false);
});
