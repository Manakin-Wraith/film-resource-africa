import test from 'node:test';
import assert from 'node:assert/strict';
import { parseArgs, mergeFields, decideStatus, buildOppRecord, makeRelevanceFilter } from '../discover.mjs';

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
