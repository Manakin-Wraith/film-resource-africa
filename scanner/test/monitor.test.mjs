import test from 'node:test';
import assert from 'node:assert/strict';
import { processOpportunity, parseArgs } from '../monitor.mjs';

const DAY = 86400000;
const NOW = new Date('2026-12-01T00:00:00Z');
const isoPlusDays = (d) => new Date(NOW.getTime() + d * DAY).toISOString();
const plusDays = (d) => isoPlusDays(d).slice(0, 10);
const daysFromNow = (iso) => (new Date(iso).getTime() - NOW.getTime()) / DAY;

const PAD = ' Apply now for this fund. Eligibility, submission guidelines, application form, call for entries and award details follow.'.repeat(3);
const page = (extra) => ({ text: `Film Fund Africa. ${extra}.${PAD}` });
const fetchOk = (extra) => async () => page(extra);
const fetchFail = async () => { throw new Error('timeout'); };

const baseOpp = (o = {}) => ({
  id: 1, title: 'Film Fund', status: 'approved', 'Apply:': 'https://fund.example/apply',
  'Next Deadline': '15 December 2026', deadline_date: '2026-12-15', content_hash: null,
  last_verified_at: isoPlusDays(-3), check_fail_count: 0, review_reason: null, review_locked_at: null,
  cycle_history: [{ deadline: '2026-12-15', recorded_at: '2026-10-01T00:00:00Z', source: 'insert' }], ...o,
});

test('unchanged hash: last_verified_at bumped, +30d (far deadline), fail count reset', async () => {
  const opp = baseOpp({ deadline_date: plusDays(90) });
  const first = await processOpportunity(opp, { fetchPage: fetchOk('Deadline: 1 March 2027'), now: NOW });
  const again = await processOpportunity({ ...opp, content_hash: first.patch.content_hash, check_fail_count: 2 },
    { fetchPage: fetchOk('Deadline: 1 March 2027'), now: NOW });
  assert.equal(again.outcome, 'unchanged');
  assert.equal(again.patch.last_verified_at, NOW.toISOString());
  assert.equal(again.patch.check_fail_count, 0);
  assert.equal(daysFromNow(again.patch.next_check_at), 30);
  assert.equal(again.patch.health, 'ok');
  assert.equal(again.patch.deadline_date, undefined);
});

test('unchanged hash clears a stale unreachable flag but keeps other review reasons', async () => {
  const opp = baseOpp({ deadline_date: plusDays(90) });
  const h = (await processOpportunity(opp, { fetchPage: fetchOk('x'), now: NOW })).patch.content_hash;
  const a = await processOpportunity({ ...opp, content_hash: h, review_reason: 'source unreachable (3 attempts)' }, { fetchPage: fetchOk('x'), now: NOW });
  assert.equal(a.patch.review_reason, null);
  const b = await processOpportunity({ ...opp, content_hash: h, review_reason: 'unverified source' }, { fetchPage: fetchOk('x'), now: NOW });
  assert.equal(b.patch.review_reason, undefined);
  assert.equal(b.patch.health, 'needs_review');
});

test('changed deadline: deadline_date updated and cycle appended (shift)', async () => {
  const opp = baseOpp({ content_hash: 'old' });
  const r = await processOpportunity(opp, { fetchPage: fetchOk('Deadline: 20 January 2027'), now: NOW });
  assert.equal(r.outcome, 'changed');
  assert.equal(r.patch.deadline_date, '2027-01-20');
  assert.equal(r.patch['Next Deadline'], '20 January 2027');
  assert.equal(r.patch.cycle_history.at(-1).deadline, '2027-01-20');
  assert.equal(r.patch.cycle_history.at(-1).source, 'shift');
  assert.equal(r.patch.cycle_history.length, 2);
  assert.ok(r.patch.content_hash);
});

test('passed deadline on an open row: closed', async () => {
  const opp = baseOpp({ content_hash: 'old' });
  const r = await processOpportunity(opp, { fetchPage: fetchOk('Deadline: 10 November 2026'), now: NOW });
  assert.equal(r.outcome, 'closed');
  assert.equal(r.patch.status, 'closed');
  assert.equal(r.patch.cycle_history.at(-1).source, 'closed');
});

test('closed row with a future deadline on the page: reopened -> pending with review_reason', async () => {
  const opp = baseOpp({ status: 'closed', deadline_date: '2026-06-01', content_hash: 'old' });
  const r = await processOpportunity(opp, { fetchPage: fetchOk('Applications now open! Deadline: 15 March 2027'), now: NOW });
  assert.equal(r.outcome, 'reopened');
  assert.equal(r.patch.status, 'pending');
  assert.equal(r.patch.deadline_date, '2027-03-15');
  assert.match(r.patch.review_reason, /reopened/);
  assert.equal(r.patch.health, 'needs_review');
  assert.equal(r.patch.cycle_history.at(-1).source, 'reopen');
});

test('fetch error: 1st failure -> count 1, +2d, health stays ok, last_verified_at untouched', async () => {
  const opp = baseOpp({ check_fail_count: 0 });
  const r = await processOpportunity(opp, { fetchPage: fetchFail, now: NOW });
  assert.equal(r.outcome, 'failed');
  assert.equal(r.patch.check_fail_count, 1);
  assert.equal(daysFromNow(r.patch.next_check_at), 2);
  assert.equal(r.patch.health, 'ok');
  assert.equal(r.patch.last_verified_at, undefined);
});

test('fetch error: 3rd failure -> health unreachable', async () => {
  const r = await processOpportunity(baseOpp({ check_fail_count: 2 }), { fetchPage: fetchFail, now: NOW });
  assert.equal(r.patch.check_fail_count, 3);
  assert.equal(daysFromNow(r.patch.next_check_at), 8);
  assert.equal(r.patch.health, 'unreachable');
});

test('bot-blocked / too-short page counts as a failure', async () => {
  for (const text of ['', 'Just a moment... verifying you are human '.repeat(10)]) {
    const r = await processOpportunity(baseOpp(), { fetchPage: async () => ({ text }), now: NOW });
    assert.equal(r.outcome, 'failed');
    assert.equal(r.patch.check_fail_count, 1);
  }
});

test('extractor error is a failure and does not store a hash', async () => {
  const r = await processOpportunity(baseOpp(), { fetchPage: fetchOk('x'), now: NOW, extractFields: async () => { throw new Error('api'); } });
  assert.equal(r.outcome, 'failed');
  assert.equal(r.patch.content_hash, undefined);
});

test('locked row with changed page: patch only review_reason + health', async () => {
  const opp = baseOpp({ review_locked_at: '2026-11-01T00:00:00Z', content_hash: 'old' });
  const r = await processOpportunity(opp, { fetchPage: fetchOk('Deadline: 20 January 2027'), now: NOW });
  assert.equal(r.outcome, 'flagged');
  assert.deepEqual(Object.keys(r.patch).sort(), ['health', 'review_reason']);
  assert.equal(r.patch.health, 'needs_review');
  assert.match(r.patch.review_reason, /locked/i);
});

test('locked row, no material change: scheduling-only patch, no field overwrites', async () => {
  const opp = baseOpp({ review_locked_at: '2026-11-01T00:00:00Z', content_hash: 'old' });
  const r = await processOpportunity(opp, { fetchPage: fetchOk('Deadline: 15 December 2026'), now: NOW });
  for (const k of ['status', 'deadline_date', 'Next Deadline', 'cycle_history', 'review_reason']) assert.equal(r.patch[k], undefined, k);
  assert.ok(r.patch.last_verified_at);
});

test('PDF URL (even padded/uppercase): needs_review, +30d, never closed, no fetch', async () => {
  let called = false;
  const opp = baseOpp({ 'Apply:': '  https://x.example/Call.PDF  ', status: 'approved' });
  const r = await processOpportunity(opp, { fetchPage: async () => { called = true; return page('x'); }, now: NOW });
  assert.equal(called, false);
  assert.equal(r.outcome, 'flagged');
  assert.equal(r.patch.health, 'needs_review');
  assert.equal(r.patch.status, undefined);
  assert.equal(daysFromNow(r.patch.next_check_at), 30);
});

test('page that no longer looks like an opportunity: flagged unless approved/locked', async () => {
  const noise = { text: 'A long unrelated blog post about cooking. '.repeat(30) };
  const pending = await processOpportunity(baseOpp({ status: 'pending', content_hash: 'old' }), { fetchPage: async () => noise, now: NOW });
  assert.equal(pending.outcome, 'flagged');
  assert.match(pending.patch.review_reason, /no longer looks like an opportunity/);
  const approved = await processOpportunity(baseOpp({ status: 'approved', content_hash: 'old' }), { fetchPage: async () => noise, now: NOW });
  assert.notEqual(approved.outcome, 'flagged');
  assert.equal(approved.patch.review_reason, undefined);
});

test('excluded domain is auto-rejected', async () => {
  const r = await processOpportunity(baseOpp({ status: 'pending' }), { fetchPage: fetchOk('x'), now: NOW, isExcluded: () => true });
  assert.equal(r.patch.status, 'rejected');
});

test('parseArgs', () => {
  assert.deepEqual(parseArgs(['--dry-run', '--ids=1,2,x', '--budget-minutes=5']), { dryRun: true, ids: [1, 2], budgetMinutes: 5 });
  assert.deepEqual(parseArgs([]), { dryRun: false, ids: null, budgetMinutes: 20 });
});
