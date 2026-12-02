import test from 'node:test';
import assert from 'node:assert/strict';
import { nextCheckAt, nextCheckAfterFailure, selectDue, computeHealth } from '../lib/schedule.mjs';

const DAY = 86400000;
const NOW = new Date('2026-12-01T00:00:00Z');
const plusDays = (d) => new Date(NOW.getTime() + d * DAY).toISOString().slice(0, 10);
const isoPlusDays = (d) => new Date(NOW.getTime() + d * DAY).toISOString();
const daysBetween = (iso, from = NOW) => (new Date(iso).getTime() - from.getTime()) / DAY;

// ── nextCheckAt ──────────────────────────────────────────────────────────────
test('nextCheckAt: deadline within 30 days -> now+7d', () => {
  assert.equal(nextCheckAt({ deadline_date: plusDays(10) }, NOW), isoPlusDays(7));
});

test('nextCheckAt: deadline beyond 30 days -> now+30d', () => {
  assert.equal(nextCheckAt({ deadline_date: plusDays(90) }, NOW), isoPlusDays(30));
});

test('nextCheckAt: no deadline -> now+30d', () => {
  assert.equal(nextCheckAt({ deadline_date: null }, NOW), isoPlusDays(30));
  assert.equal(nextCheckAt({}, NOW), isoPlusDays(30));
});

test('nextCheckAt: past deadline -> now+30d', () => {
  assert.equal(nextCheckAt({ deadline_date: plusDays(-5) }, NOW), isoPlusDays(30));
});

test('nextCheckAt: returns an ISO string', () => {
  assert.match(nextCheckAt({}, NOW), /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/);
});

// ── nextCheckAfterFailure ────────────────────────────────────────────────────
test('nextCheckAfterFailure: backoff 2^n days capped at 14', () => {
  const expected = { 0: 1, 1: 2, 2: 4, 3: 8, 4: 14, 5: 14 };
  for (const [n, days] of Object.entries(expected)) {
    const got = daysBetween(nextCheckAfterFailure(Number(n), NOW));
    assert.equal(got, days, `failCount ${n}`);
  }
});

// ── selectDue ────────────────────────────────────────────────────────────────
const base = (over = {}) => ({
  id: 1,
  status: 'approved',
  'Apply:': 'https://example.org/apply',
  deadline_date: null,
  last_verified_at: plusDays(-60) + 'T00:00:00Z',
  next_check_at: null,
  ...over,
});

test('selectDue: includes PDFs (monitor flags them); skips non-http URLs, missing URLs and ineligible statuses', () => {
  const rows = [
    base({ id: 1, 'Apply:': 'https://example.org/form.pdf' }),
    base({ id: 2, 'Apply:': 'https://example.org/form.PDF?x=1' }),
    base({ id: 3, 'Apply:': 'mailto:hi@example.org' }),
    base({ id: 4, 'Apply:': '' }),
    base({ id: 5, 'Apply:': undefined }),
    base({ id: 6, status: 'rejected' }),
    base({ id: 7, status: 'archived' }),
    base({ id: 8, 'Apply:': 'http://example.org/ok?file=a.pdf' }),
  ];
  assert.deepEqual(selectDue(rows, NOW, 100).map(r => r.id), [1, 2, 8]);
});

test('selectDue: accepts all eligible statuses', () => {
  const statuses = ['approved', 'pending', 'closed', 'expired', 'unverified', 'needs_enrichment'];
  const rows = statuses.map((s, i) => base({ id: i, status: s }));
  assert.equal(selectDue(rows, NOW, 100).length, statuses.length);
});

test('selectDue: skips rows not yet due, includes null next_check_at and past next_check_at', () => {
  const rows = [
    base({ id: 1, next_check_at: isoPlusDays(3) }),
    base({ id: 2, next_check_at: isoPlusDays(-1) }),
    base({ id: 3, next_check_at: null }),
    base({ id: 4, next_check_at: NOW.toISOString() }),
  ];
  assert.deepEqual(selectDue(rows, NOW, 100).map(r => r.id).sort(), [2, 3, 4]);
});

test('selectDue: closing-soon rows come first, then oldest last_verified_at (null = oldest)', () => {
  const rows = [
    base({ id: 1, last_verified_at: plusDays(-10) + 'T00:00:00Z' }),
    base({ id: 2, last_verified_at: plusDays(-100) + 'T00:00:00Z' }),
    base({ id: 3, last_verified_at: null }),
    base({ id: 4, deadline_date: plusDays(5), last_verified_at: plusDays(-2) + 'T00:00:00Z' }),
    base({ id: 5, deadline_date: plusDays(20), last_verified_at: plusDays(-50) + 'T00:00:00Z' }),
    base({ id: 6, deadline_date: plusDays(-3), last_verified_at: plusDays(-200) + 'T00:00:00Z' }),
  ];
  // closing-soon: 5 (20d, older) and 4 (5d, newer) sorted by last_verified_at asc -> 5 then 4
  // then non-closing by last_verified_at asc: null (3), 6 (-200d), 2 (-100d), 1 (-10d)
  assert.deepEqual(selectDue(rows, NOW, 100).map(r => r.id), [5, 4, 3, 6, 2, 1]);
});

test('selectDue: a deadline beyond 30 days is not closing-soon', () => {
  const rows = [
    base({ id: 1, deadline_date: plusDays(45), last_verified_at: plusDays(-1) + 'T00:00:00Z' }),
    base({ id: 2, last_verified_at: plusDays(-5) + 'T00:00:00Z' }),
  ];
  assert.deepEqual(selectDue(rows, NOW, 100).map(r => r.id), [2, 1]);
});

test('selectDue: respects limit', () => {
  const rows = [base({ id: 1 }), base({ id: 2 }), base({ id: 3 })];
  assert.equal(selectDue(rows, NOW, 2).length, 2);
});

// ── computeHealth ────────────────────────────────────────────────────────────
test('computeHealth: review_reason -> needs_review (takes precedence)', () => {
  const opp = { review_reason: 'deadline changed', check_fail_count: 9, last_verified_at: null };
  assert.equal(computeHealth(opp, NOW), 'needs_review');
});

test('computeHealth: check_fail_count >= 3 -> unreachable', () => {
  assert.equal(computeHealth({ check_fail_count: 3, last_verified_at: plusDays(-1) + 'T00:00:00Z' }, NOW), 'unreachable');
  assert.equal(computeHealth({ check_fail_count: 2, last_verified_at: plusDays(-1) + 'T00:00:00Z' }, NOW), 'ok');
});

test('computeHealth: never verified -> stale', () => {
  assert.equal(computeHealth({ check_fail_count: 0, last_verified_at: null }, NOW), 'stale');
});

test('computeHealth: stale when older than 2x cadence (30d cadence when no near deadline)', () => {
  assert.equal(computeHealth({ last_verified_at: plusDays(-60) + 'T00:00:00Z' }, NOW), 'ok');
  assert.equal(computeHealth({ last_verified_at: plusDays(-61) + 'T00:00:00Z' }, NOW), 'stale');
});

test('computeHealth: stale when older than 2x cadence (7d cadence when closing soon)', () => {
  const opp = { deadline_date: plusDays(10), last_verified_at: plusDays(-14) + 'T00:00:00Z' };
  assert.equal(computeHealth(opp, NOW), 'ok');
  assert.equal(computeHealth({ ...opp, last_verified_at: plusDays(-15) + 'T00:00:00Z' }, NOW), 'stale');
});

test('computeHealth: returns ok for a recently verified opportunity', () => {
  assert.equal(computeHealth({ check_fail_count: 0, last_verified_at: plusDays(-1) + 'T00:00:00Z' }, NOW), 'ok');
});

// ── hardening (Task 6) ───────────────────────────────────────────────────────
test('nextCheckAfterFailure: undefined/NaN/negative failCount treated as 0 (no throw)', () => {
  for (const bad of [undefined, null, NaN, 'x', -3]) {
    assert.equal(daysBetween(nextCheckAfterFailure(bad, NOW)), 1, String(bad));
  }
});

test('nextCheckAt: deadline exactly 30 days away counts as closing soon (7d cadence)', () => {
  assert.equal(nextCheckAt({ deadline_date: plusDays(30) }, NOW), isoPlusDays(7));
  assert.equal(nextCheckAt({ deadline_date: plusDays(31) }, NOW), isoPlusDays(30));
});

test('nextCheckAt: deadline today counts as closing soon (7d cadence)', () => {
  assert.equal(nextCheckAt({ deadline_date: plusDays(0) }, NOW), isoPlusDays(7));
  const lateToday = new Date('2026-12-01T18:30:00Z');
  assert.equal(nextCheckAt({ deadline_date: '2026-12-01' }, lateToday), new Date(lateToday.getTime() + 7 * DAY).toISOString());
});

test('selectDue: unparseable next_check_at is treated as due (not stuck)', () => {
  const rows = [
    { id: 1, status: 'approved', 'Apply:': 'https://a.example/x', next_check_at: 'garbage' },
    { id: 2, status: 'approved', 'Apply:': 'https://a.example/y', next_check_at: isoPlusDays(5) },
  ];
  assert.deepEqual(selectDue(rows, NOW, 10).map(r => r.id), [1]);
});

test('selectDue: URL with surrounding whitespace is trimmed before the http check', () => {
  const rows = [
    { id: 1, status: 'approved', 'Apply:': '  https://a.example/call.PDF ', next_check_at: null },
    { id: 2, status: 'approved', 'Apply:': '  https://a.example/call ', next_check_at: null },
    { id: 3, status: 'approved', 'Apply:': 'https://a.example/call.pdf?x=1#p ', next_check_at: null },
  ];
  assert.deepEqual(selectDue(rows, NOW, 10).map(r => r.id), [1, 2, 3]);
  assert.equal(selectDue([{ id: 9, status: 'approved', 'Apply:': '  ftp://x ', next_check_at: null }], NOW, 10).length, 0);
});

test('computeHealth: unparseable last_verified_at is never ok -> stale (needs a fresh check)', () => {
  assert.equal(computeHealth({ check_fail_count: 0, last_verified_at: 'not-a-date' }, NOW), 'stale');
});

test('computeHealth: undefined check_fail_count is treated as 0', () => {
  assert.equal(computeHealth({ last_verified_at: plusDays(-1) + 'T00:00:00Z' }, NOW), 'ok');
});

import { normalizeApplyUrl, isCheckableUrl, isPdfUrl } from '../lib/schedule.mjs';
import { urlKey as discoverUrlKey } from '../discover.mjs';

test('normalizeApplyUrl: real prod shapes normalise (scheme-less host, host/path, label + URL)', () => {
  const table = [
    ['jcctunisie.org', 'https://jcctunisie.org'],
    ['afriff.com', 'https://afriff.com'],
    ['cphdox.dk', 'https://cphdox.dk'],
    ['fespaco.bf', 'https://fespaco.bf'],
    ['berlinale.de/en/wcf', 'https://berlinale.de/en/wcf'],
    ['durbanfilmmart.co.za/talents-durban', 'https://durbanfilmmart.co.za/talents-durban'],
    ['sundance.org/programs/episodic-story-lab', 'https://sundance.org/programs/episodic-story-lab'],
    ['itvs.org/funds/open-call', 'https://itvs.org/funds/open-call'],
    ['seriesmania.com/forum', 'https://seriesmania.com/forum'],
    ['  x.org/call?id=1#top ', 'https://x.org/call?id=1#top'],
    ['Projects in Development: https://sundance.org/programs/pid.', 'https://sundance.org/programs/pid'],
    ['See https://a.org/x and https://b.org/y', 'https://a.org/x'],
    ['https://ok.example/apply', 'https://ok.example/apply'],
    ['HTTP://UPPER.example/a', 'HTTP://UPPER.example/a'],
  ];
  for (const [raw, want] of table) assert.equal(normalizeApplyUrl(raw), want, raw);
});

test('normalizeApplyUrl: truly uncheckable values stay null', () => {
  for (const raw of ['', '   ', null, undefined, 42, 'TBC', 'Email info@x.org', 'info@x.org', 'mailto:a@b.org', 'tel:+27111234567', '+27 11 123 4567', '0111234567',
    'see website', 'Apply via the festival website', 'ftp://x.org', 'javascript:alert(1)', 'x', 'To be confirmed.']) {
    assert.equal(normalizeApplyUrl(raw), null, String(raw));
  }
});

test('normalised Apply values are checkable, selected by selectDue, and PDFs still reach the PDF branch', () => {
  assert.equal(isCheckableUrl('afriff.com'), true);
  assert.equal(isCheckableUrl('see website'), false);
  const rows = [
    { id: 1, status: 'approved', 'Apply:': 'fespaco.bf', next_check_at: null },
    { id: 2, status: 'approved', 'Apply:': 'Projects: https://su.org/p', next_check_at: null },
    { id: 3, status: 'approved', 'Apply:': 'TBC', next_check_at: null },
  ];
  assert.deepEqual(selectDue(rows, NOW, 10).map(r => r.id), [1, 2]);
  assert.equal(isPdfUrl(normalizeApplyUrl('x.org/call.pdf')), true);
});

test('stored Apply values and known-URL dedupe keys are not changed by normalisation', () => {
  const row = { 'Apply:': 'afriff.com' };
  normalizeApplyUrl(row['Apply:']);
  assert.equal(row['Apply:'], 'afriff.com');
  assert.equal(discoverUrlKey('https://www.afriff.com/'), 'afriff.com');
});
