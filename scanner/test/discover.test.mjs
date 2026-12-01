import test from 'node:test';
import assert from 'node:assert/strict';
import { parseArgs, mergeFields, decideStatus, buildOppRecord, makeRelevanceFilter, collectKnownUrls, mergeRejectedUrls, urlKey, selectFreshCandidates, buildRunCounts, finishRun, loadRejectedMemory, screenCandidate, REJECTED_URL_CAP } from '../discover.mjs';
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
    assert.equal(known.has(urlKey(item.url)), true, item.url);
  }
  assert.equal(known.has(urlKey('https://other.org/x')), false);
  // real normalizeUrl does not strip www; urlKey does, and both variants match
  assert.notEqual(normalizeUrl('https://www.a.org/x'), normalizeUrl('https://a.org/x'));
  assert.equal(urlKey('https://www.a.org/x/'), urlKey('http://a.org/x?y=1'));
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

test('(c) only deterministic rejects get a rejectUrl; dead and unreadable do not', async () => {
  const base = { rejectedSet: new Set(), callClaude: async () => JSON.stringify({ is_actual_opportunity: false }) };
  const dead = await screenCandidate({ title: 'a', url: 'https://dead.org/a' }, { ...base, validateUrl: async () => false, fetchPageText: async () => 'p' });
  assert.equal(dead.kind, 'dead');
  assert.equal(dead.rejectUrl, null);
  const blank = await screenCandidate({ title: 'a', url: 'https://blank.org/a' }, { ...base, validateUrl: async () => true, fetchPageText: async () => '' });
  assert.equal(blank.rejectUrl, null);
  const rej = await screenCandidate({ title: 'b', url: 'https://www.x.org/b' }, { ...base, validateUrl: async () => true, fetchPageText: async () => 'page' });
  assert.equal(rej.ok, false);
  assert.equal(rej.rejectUrl, 'x.org/b');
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
