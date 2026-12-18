import test from 'node:test';
import assert from 'node:assert/strict';
import { processOpportunity, parseArgs, summarizeRun, finishIdleRun, planUncheckableFlags, tallyFailure, topBlockedDomains } from '../monitor.mjs';
import { selectDue, isCheckableUrl } from '../lib/schedule.mjs';
import { sanitizeDeadlineText } from '../lib/extract.mjs';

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

test('bot-blocked page is a blocked failure (count unchanged); too-short page counts as an empty failure', async () => {
  const blocked = await processOpportunity(baseOpp(), { fetchPage: async () => ({ text: 'Just a moment... verifying you are human '.repeat(10) }), now: NOW });
  assert.equal(blocked.outcome, 'failed');
  assert.equal(blocked.patch.check_fail_count, undefined);
  const empty = await processOpportunity(baseOpp(), { fetchPage: async () => ({ text: '' }), now: NOW });
  assert.equal(empty.outcome, 'failed');
  assert.equal(empty.patch.check_fail_count, 1);
});

test('extractor error is a failure and does not store a hash', async () => {
  const r = await processOpportunity(baseOpp(), { fetchPage: fetchOk('x'), now: NOW, extractFields: async () => { throw new Error('api'); } });
  assert.equal(r.outcome, 'failed');
  assert.equal(r.patch.content_hash, undefined);
});

test('locked row with shifted deadline: patch only review_reason + health + 30d recheck', async () => {
  const opp = baseOpp({ review_locked_at: '2026-11-01T00:00:00Z', content_hash: 'old' });
  const r = await processOpportunity(opp, { fetchPage: fetchOk('Deadline: 20 January 2027'), now: NOW });
  assert.equal(r.outcome, 'flagged');
  assert.deepEqual(Object.keys(r.patch).sort(), ['health', 'next_check_at', 'review_reason']);
  assert.equal(daysFromNow(r.patch.next_check_at), 30);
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

// ── fix round 1 ──────────────────────────────────────────────────────────────
const LOCK = '2026-11-01T00:00:00Z';
const noise = { text: 'A long unrelated blog post about cooking. '.repeat(30) };
const FIELD_KEYS = ['status', 'deadline_date', 'Next Deadline', 'cycle_history'];

test('I2 locked + not-an-opportunity: kept, bumped, no flag', async () => {
  const r = await processOpportunity(baseOpp({ status: 'pending', review_locked_at: LOCK, content_hash: 'old' }), { fetchPage: async () => noise, now: NOW });
  assert.equal(r.outcome, 'unchanged');
  assert.equal(r.patch.review_reason, undefined);
  assert.equal(r.patch.last_verified_at, NOW.toISOString());
  assert.ok(r.patch.next_check_at);
});

test('locked row whose own deadline has not passed: a past date on the page only flags', async () => {
  const r = await processOpportunity(baseOpp({ review_locked_at: LOCK, content_hash: 'old' }), { fetchPage: fetchOk('Deadline: 10 November 2026'), now: NOW });
  assert.equal(r.outcome, 'flagged');
  for (const k of FIELD_KEYS) assert.equal(r.patch[k], undefined, k);
  assert.equal(r.patch.health, 'needs_review');
});

const lapsed = (o = {}) => baseOpp({ review_locked_at: LOCK, deadline_date: '2026-11-20', 'Next Deadline': '20 November 2026', content_hash: 'old', ...o });
const assertClosedOnly = (r) => {
  assert.equal(r.outcome, 'closed');
  assert.equal(r.patch.status, 'closed');
  assert.equal(r.patch.deadline_date, undefined);
  assert.equal(r.patch['Next Deadline'], undefined);
  assert.equal(r.patch.cycle_history.at(-1).source, 'closed');
};

test('locked row whose own deadline has passed is closed, without rewriting its fields (page changed)', async () => {
  assertClosedOnly(await processOpportunity(lapsed(), { fetchPage: fetchOk('Deadline: 20 November 2026'), now: NOW }));
  assertClosedOnly(await processOpportunity(lapsed(), { fetchPage: fetchOk('x'), now: NOW }));
});

test('locked row past its deadline but the page shows a new future one: flagged for a human', async () => {
  const r = await processOpportunity(lapsed(), { fetchPage: fetchOk('Deadline: 20 January 2027'), now: NOW });
  assert.equal(r.outcome, 'flagged');
  for (const k of FIELD_KEYS) assert.equal(r.patch[k], undefined, k);
});

test('I2 locked + reopen: flagged only, no field overwrites', async () => {
  const r = await processOpportunity(baseOpp({ status: 'closed', deadline_date: '2026-06-01', review_locked_at: LOCK, content_hash: 'old' }), { fetchPage: fetchOk('Deadline: 15 March 2027'), now: NOW });
  assert.equal(r.outcome, 'flagged');
  for (const k of FIELD_KEYS) assert.equal(r.patch[k], undefined, k);
});

test('I2 an already-flagged locked row is still selectable after its 30d recheck', async () => {
  const r = await processOpportunity(baseOpp({ review_locked_at: LOCK, content_hash: 'old' }), { fetchPage: fetchOk('Deadline: 20 January 2027'), now: NOW });
  const row = { ...baseOpp({ review_locked_at: LOCK }), ...r.patch };
  assert.equal(selectDue([row], NOW, 10).length, 0);
  assert.equal(selectDue([row], new Date(NOW.getTime() + 31 * DAY), 10).length, 1);
});

test('I1 PDF row is selected by selectDue and flagged by processOpportunity with a 30d recheck', async () => {
  const row = baseOpp({ 'Apply:': 'https://x.example/call.pdf', next_check_at: null });
  assert.equal(selectDue([row], NOW, 10).length, 1);
  const r = await processOpportunity(row, { fetchPage: fetchOk('x'), now: NOW });
  assert.equal(r.outcome, 'flagged');
  assert.equal(r.patch.status, undefined);
  const after = { ...row, ...r.patch };
  assert.equal(selectDue([after], NOW, 10).length, 0);
  assert.equal(selectDue([after], new Date(NOW.getTime() + 31 * DAY), 10).length, 1);
});

test('I3 unchanged page but stored deadline already passed: closed with cycle', async () => {
  const opp = baseOpp({ deadline_date: '2026-11-20', 'Next Deadline': '20 November 2026' });
  const h = (await processOpportunity(opp, { fetchPage: fetchOk('x'), now: NOW })).patch.content_hash;
  const r = await processOpportunity({ ...opp, content_hash: h }, { fetchPage: fetchOk('x'), now: NOW });
  assert.equal(r.outcome, 'closed');
  assert.equal(r.patch.status, 'closed');
  assert.equal(r.patch.cycle_history.at(-1).source, 'closed');
});

test('I3 unchanged + passed deadline: already closed stays; TBC deadline stays; locked closes too', async () => {
  const opp = baseOpp({ deadline_date: '2026-11-20', 'Next Deadline': '20 November 2026' });
  const h = (await processOpportunity(opp, { fetchPage: fetchOk('x'), now: NOW })).patch.content_hash;
  const closed = await processOpportunity({ ...opp, status: 'closed', content_hash: h }, { fetchPage: fetchOk('x'), now: NOW });
  assert.equal(closed.patch.status, undefined);
  const tbc = await processOpportunity({ ...opp, 'Next Deadline': 'TBC', content_hash: h }, { fetchPage: fetchOk('x'), now: NOW });
  assert.equal(tbc.patch.status, undefined);
  const locked = await processOpportunity({ ...opp, review_locked_at: LOCK, content_hash: h }, { fetchPage: fetchOk('x'), now: NOW });
  assertClosedOnly(locked);
});

test('M1 changed page keeps non-transient review reasons; clears transient ones', async () => {
  const opp = baseOpp({ status: 'unverified', content_hash: 'old', review_reason: 'unverified source — confirm a real apply page exists' });
  const r = await processOpportunity(opp, { fetchPage: fetchOk('Deadline: 20 January 2027'), now: NOW });
  assert.equal(r.patch.review_reason, undefined);
  assert.equal(r.patch.health, 'needs_review');
  const t = await processOpportunity({ ...opp, review_reason: 'source error (3 attempts)' }, { fetchPage: fetchOk('Deadline: 20 January 2027'), now: NOW });
  assert.equal(t.patch.review_reason, null);
});

test('security: page-derived deadline text is normalised before storing', async () => {
  const evil = { 'Next Deadline': '<script>alert(1)</script>   20 January 2027 https://evil.example/x?a=b <img src=x onerror=1>' + 'z'.repeat(500), _isActualOpportunity: true };
  const r = await processOpportunity(baseOpp({ content_hash: 'old' }), { fetchPage: fetchOk('x'), now: NOW, extractFields: async () => evil });
  assert.equal(r.patch['Next Deadline'], '20 January 2027');
  assert.equal(r.patch.deadline_date, '2027-01-20');
});

test('sanitizeDeadlineText strips markup/URLs, collapses whitespace, caps length', () => {
  assert.equal(sanitizeDeadlineText('  Rolling <b>basis</b>\n see https://x.example/a  '), 'Rolling basis see');
  assert.equal(sanitizeDeadlineText('a'.repeat(500)).length, 80);
  assert.equal(sanitizeDeadlineText(null), '');
});

test('M6 closing-soon row gets weekly +7d recheck from processOpportunity', async () => {
  const opp = baseOpp({ deadline_date: plusDays(10), content_hash: null });
  const r = await processOpportunity(opp, { fetchPage: fetchOk('Deadline: 11 December 2026'), now: NOW });
  assert.equal(r.patch.deadline_date, undefined);
  assert.equal(daysFromNow(r.patch.next_check_at), 7);
});

test('M6 shifted deadline cadence follows the new deadline; rolling page with no date leaves row alone', async () => {
  const far = await processOpportunity(baseOpp({ content_hash: 'old' }), { fetchPage: fetchOk('Deadline: 20 June 2027'), now: NOW });
  assert.equal(far.outcome, 'changed');
  assert.equal(daysFromNow(far.patch.next_check_at), 30);
  const rolling = await processOpportunity(baseOpp({ content_hash: 'old', deadline_date: null, 'Next Deadline': 'Rolling' }), { fetchPage: fetchOk('Rolling applications'), now: NOW });
  assert.equal(rolling.outcome, 'unchanged');
  assert.equal(rolling.patch.status, undefined);
});

test('I4 summarizeRun: clean run is ok', () => {
  const clean = summarizeRun({ processed: 10, failed: 0, write_errors: 0, remaining: 0 });
  assert.equal(clean.ok, true);
  assert.deepEqual(clean.skippedSources, []);
  const some = summarizeRun({ processed: 10, failed: 1, write_errors: 0, remaining: 0 });
  assert.equal(some.ok, true);
  assert.match(some.skippedSources.join(' '), /1 of 10/);
});

test('I4 summarizeRun: >50% failures with >=5 processed is not ok and is reported', () => {
  const s = summarizeRun({ processed: 6, failed: 4, write_errors: 0, remaining: 0 });
  assert.equal(s.ok, false);
  assert.match(s.skippedSources.join(' '), /4 of 6/);
});

test('I4 summarizeRun: few rows or exactly 50% failing stays ok; write errors are not ok', () => {
  assert.equal(summarizeRun({ processed: 4, failed: 4, write_errors: 0, remaining: 0 }).ok, true);
  assert.equal(summarizeRun({ processed: 10, failed: 5, write_errors: 0, remaining: 0 }).ok, true);
  assert.equal(summarizeRun({ processed: 10, failed: 0, write_errors: 1, remaining: 0 }).ok, false);
});

test('I4 summarizeRun: budget expiry with remaining rows is reported (and not ok)', () => {
  const s = summarizeRun({ processed: 10, failed: 0, write_errors: 0, remaining: 7 }, { budgetExpired: true });
  assert.equal(s.ok, false);
  assert.match(s.skippedSources.join(' '), /budget expired.*7/);
});

test('I2 idle run (nothing due) records ok:true with processed 0 and the due count; never in dry-run or without registry', async () => {
  const calls = [];
  const record = async (_d, row) => { calls.push(row); };
  assert.equal(await finishIdleRun({ dryRun: true, registry: true, db: {}, record, startedAt: 's', dueCount: 0 }), false);
  assert.equal(await finishIdleRun({ dryRun: false, registry: false, db: {}, record, startedAt: 's', dueCount: 0 }), false);
  assert.equal(calls.length, 0);
  assert.equal(await finishIdleRun({ dryRun: false, registry: true, db: {}, record, startedAt: 's', dueCount: 0 }), true);
  assert.equal(calls[0].job, 'monitor');
  assert.equal(calls[0].ok, true);
  assert.equal(calls[0].counts.processed, 0);
  assert.equal(calls[0].counts.due, 0);
});

test('I3 planUncheckableFlags: monitored rows with empty/non-http Apply are flagged +30d; others ignored', () => {
  const rows = [
    baseOpp({ id: 1, 'Apply:': '' }),
    baseOpp({ id: 2, 'Apply:': 'mailto:a@b.org' }),
    baseOpp({ id: 3, 'Apply:': 'ftp://x.org' }),
    baseOpp({ id: 4 }),
    baseOpp({ id: 5, 'Apply:': '', status: 'rejected' }),
    baseOpp({ id: 6, 'Apply:': null, review_locked_at: '2026-11-01T00:00:00Z', check_fail_count: 2 }),
    baseOpp({ id: 7, 'Apply:': '', next_check_at: isoPlusDays(20) }),
    baseOpp({ id: 8, 'Apply:': '', next_check_at: isoPlusDays(-1), check_fail_count: 1 }),
  ];
  const plan = planUncheckableFlags(rows, NOW);
  assert.deepEqual(plan.map(p => p.id), [1, 2, 3, 6, 8]);
  for (const p of plan) {
    assert.equal(p.patch.review_reason, 'no checkable URL — fix the Apply link');
    assert.equal(p.patch.health, 'needs_review');
    assert.equal(daysFromNow(p.patch.next_check_at), 30);
    assert.deepEqual(Object.keys(p.patch).sort(), ['health', 'next_check_at', 'review_reason']);
  }
});

test('I3 isCheckableUrl is the shared test selectDue uses', () => {
  assert.equal(isCheckableUrl(' https://a.org/x '), true);
  assert.equal(isCheckableUrl('HTTP://a.org'), true);
  assert.equal(isCheckableUrl('mailto:a@b.org'), false);
  assert.equal(isCheckableUrl(''), false);
  assert.equal(isCheckableUrl(null), false);
});

test('I4 3rd consecutive failure on an unlocked row sets review_reason; 2nd does not', async () => {
  const third = await processOpportunity(baseOpp({ check_fail_count: 2 }), { fetchPage: fetchFail, now: NOW });
  assert.equal(third.patch.review_reason, 'source unreachable (3 attempts) — timeout (timed out)');
  assert.equal(third.patch.health, 'unreachable');
  const second = await processOpportunity(baseOpp({ check_fail_count: 1 }), { fetchPage: fetchFail, now: NOW });
  assert.equal(second.patch.review_reason, undefined);
  const fifth = await processOpportunity(baseOpp({ check_fail_count: 4, review_reason: 'source unreachable (4 attempts)' }), { fetchPage: fetchFail, now: NOW });
  assert.equal(fifth.patch.review_reason, 'source unreachable (5 attempts) — timeout (timed out)');
});

test('I4 failure never overwrites a different review_reason, and never touches a locked row', async () => {
  const other = await processOpportunity(baseOpp({ check_fail_count: 5, review_reason: 'cycle reopened — verify before publishing' }), { fetchPage: fetchFail, now: NOW });
  assert.equal(other.patch.review_reason, undefined);
  const locked = await processOpportunity(baseOpp({ check_fail_count: 5, review_locked_at: '2026-11-01T00:00:00Z' }), { fetchPage: fetchFail, now: NOW });
  assert.equal(locked.patch.review_reason, undefined);
  assert.equal(locked.patch.check_fail_count, 6);
  assert.equal(locked.patch.health, 'unreachable');
});

test('I4 an unreachable flag is cleared by a successful re-read', async () => {
  const r = await processOpportunity(baseOpp({ check_fail_count: 3, review_reason: 'source unreachable (3 attempts)' }), { fetchPage: fetchOk('Deadline: 15 December 2026'), now: NOW });
  assert.equal(r.patch.review_reason, null);
  assert.equal(r.patch.check_fail_count, 0);
});

test('monitor fetches the normalised URL for scheme-less / labelled Apply values and never rewrites the stored value', async () => {
  const seen = [];
  const opp = baseOpp({ 'Apply:': 'durbanfilmmart.co.za/talents-durban' });
  await processOpportunity(opp, { fetchPage: async (u) => { seen.push(u); return { text: 'x'.repeat(200) }; }, now: NOW });
  await processOpportunity(baseOpp({ 'Apply:': 'Projects in Development: https://su.org/p' }), { fetchPage: async (u) => { seen.push(u); return { text: 'x'.repeat(200) }; }, now: NOW });
  assert.deepEqual(seen, ['https://durbanfilmmart.co.za/talents-durban', 'https://su.org/p']);
  assert.equal(opp['Apply:'], 'durbanfilmmart.co.za/talents-durban');
  const pdf = await processOpportunity(baseOpp({ 'Apply:': 'x.org/call.pdf' }), { fetchPage: async () => { throw new Error('must not fetch'); }, now: NOW });
  assert.equal(pdf.outcome, 'flagged');
  assert.match(pdf.patch.review_reason, /PDF/);
});

test('planUncheckableFlags: scheme-less / labelled values are not flagged; truly uncheckable ones are', () => {
  const rows = [
    baseOpp({ id: 1, 'Apply:': 'afriff.com' }),
    baseOpp({ id: 2, 'Apply:': 'Projects in Development: https://su.org/p' }),
    baseOpp({ id: 3, 'Apply:': 'see website' }),
    baseOpp({ id: 4, 'Apply:': 'Email info@x.org' }),
    baseOpp({ id: 5, 'Apply:': 'TBC' }),
  ];
  assert.deepEqual(planUncheckableFlags(rows, NOW).map(p => p.id), [3, 4, 5]);
});

// ─── failure kinds ────────────────────────────────────────────────────────────────────────
const errFetch = (error, text) => async () => ({ error, ...(text !== undefined ? { text } : {}) });
const statusFetch = (status, text) => async () => ({ status, text });

test('failure kinds: thrown error and structured error are classified; kind is returned', async () => {
  const t = await processOpportunity(baseOpp(), { fetchPage: fetchFail, now: NOW });
  assert.equal(t.failure.kind, 'timeout');
  const b = await processOpportunity(baseOpp(), { fetchPage: errFetch({ status: 403 }), now: NOW });
  assert.equal(b.outcome, 'failed');
  assert.equal(b.failure.kind, 'blocked');
  assert.equal(b.failure.detail, 'HTTP 403');
  const th = await processOpportunity(baseOpp(), { fetchPage: async () => { const e = new Error('x'); e.status = 503; throw e; }, now: NOW });
  assert.equal(th.failure.kind, 'server_error');
  const dns = await processOpportunity(baseOpp(), { fetchPage: errFetch({ code: 'ENOTFOUND', message: 'getaddrinfo ENOTFOUND x' }), now: NOW });
  assert.equal(dns.failure.kind, 'gone');
});

test('HTTP 404/410 with a long not-found page is a gone failure, never an update', async () => {
  for (const st of [404, 410]) {
    const r = await processOpportunity(baseOpp({ content_hash: null }), { fetchPage: statusFetch(st, page('Sorry, this page was not found. Deadline: 20 January 2027').text), now: NOW });
    assert.equal(r.outcome, 'failed');
    assert.equal(r.failure.kind, 'gone');
    assert.equal(r.patch.content_hash, undefined);
    assert.equal(r.patch['Next Deadline'], undefined);
  }
});

test('HTTP 200 with good text is still read normally', async () => {
  const r = await processOpportunity(baseOpp(), { fetchPage: async () => ({ status: 200, text: page('Deadline: 20 January 2027').text }), now: NOW });
  assert.notEqual(r.outcome, 'failed');
});

test('blocked failure: count unchanged, fixed 7d recheck, no unreachable, no review_reason', async () => {
  for (const fetchPage of [errFetch({ status: 403 }), statusFetch(403, page('x').text), async () => ({ text: 'Just a moment... verifying you are human '.repeat(10) })]) {
    const r = await processOpportunity(baseOpp({ check_fail_count: 2, last_verified_at: isoPlusDays(-3) }), { fetchPage, now: NOW });
    assert.equal(r.outcome, 'failed');
    assert.equal(r.failure.kind, 'blocked');
    assert.equal('check_fail_count' in r.patch, false);
    assert.equal(daysFromNow(r.patch.next_check_at), 7);
    assert.equal(r.patch.health, 'ok');
    assert.equal(r.patch.review_reason, undefined);
  }
});

test('blocked failure on a never-verified row is stale, not unreachable', async () => {
  const r = await processOpportunity(baseOpp({ check_fail_count: 0, last_verified_at: null }), { fetchPage: errFetch({ status: 403 }), now: NOW });
  assert.equal(r.patch.health, 'stale');
});

test('blocked failure clears our own old unreachable flag but leaves other reasons and locked rows alone', async () => {
  const own = await processOpportunity(baseOpp({ check_fail_count: 2, review_reason: 'source unreachable (2 attempts)' }), { fetchPage: errFetch({ status: 403 }), now: NOW });
  assert.equal(own.patch.review_reason, null);
  assert.equal(own.patch.health, 'ok');
  const other = await processOpportunity(baseOpp({ check_fail_count: 1, review_reason: 'unverified source' }), { fetchPage: errFetch({ status: 403 }), now: NOW });
  assert.equal('review_reason' in other.patch, false);
  assert.equal(other.patch.health, 'needs_review');
  const locked = await processOpportunity(baseOpp({ check_fail_count: 1, review_locked_at: LOCK, review_reason: 'source unreachable (3 attempts)' }), { fetchPage: errFetch({ status: 403 }), now: NOW });
  assert.equal('review_reason' in locked.patch, false);
  assert.deepEqual(Object.keys(locked.patch).sort(), ['health', 'next_check_at']);
});

// Apply a patch the way the CLI would (columns only), to chain runs.
const apply = (opp, r) => ({ ...opp, ...r.patch });
const run = (opp, fetchPage) => processOpportunity(opp, { fetchPage, now: NOW });

test('mixed sequence: blocked, blocked, 404 -> count 1, no flag', async () => {
  let o = baseOpp();
  o = apply(o, await run(o, errFetch({ status: 403 })));
  o = apply(o, await run(o, errFetch({ status: 403 })));
  const r = await run(o, errFetch({ status: 404 }));
  assert.equal(r.patch.check_fail_count, 1);
  assert.equal(r.patch.review_reason, undefined);
});

test('mixed sequence: non-blocked failures continue across a blocked one and escalate at 3', async () => {
  let o = baseOpp();
  o = apply(o, await run(o, fetchFail));
  o = apply(o, await run(o, errFetch({ status: 403 })));
  assert.equal(o.check_fail_count, 1);
  o = apply(o, await run(o, errFetch({ status: 503 })));
  assert.equal(o.check_fail_count, 2);
  assert.equal(o.review_reason ?? null, null);
  const third = await run(o, fetchFail);
  assert.equal(third.patch.check_fail_count, 3);
  assert.match(third.patch.review_reason, /^source unreachable \(3 attempts\) — timeout/);
  assert.equal(third.patch.health, 'unreachable');
});

test('blocked-only forever never flags and is rechecked every 7 days', async () => {
  let o = baseOpp({ last_verified_at: isoPlusDays(-3) });
  for (let i = 0; i < 12; i++) {
    const r = await run(o, errFetch({ status: 403 }));
    assert.equal(daysFromNow(r.patch.next_check_at), 7);
    assert.equal(r.patch.review_reason, undefined);
    o = apply(o, r);
  }
  assert.equal(o.check_fail_count, 0);
  assert.notEqual(o.health, 'unreachable');
});

test('gone after 3 failures: unreachable health and kind in the review_reason', async () => {
  const r = await processOpportunity(baseOpp({ check_fail_count: 2 }), { fetchPage: statusFetch(404, page('not found').text), now: NOW });
  assert.equal(r.patch.health, 'unreachable');
  assert.equal(r.patch.review_reason, 'source unreachable (3 attempts) — gone (HTTP 404)');
  const early = await processOpportunity(baseOpp({ check_fail_count: 0 }), { fetchPage: statusFetch(404, page('not found').text), now: NOW });
  assert.equal(early.patch.review_reason, undefined);
  assert.equal(early.patch.health, 'ok');
});

test('other kinds keep the existing behaviour with the kind appended', async () => {
  const t = await processOpportunity(baseOpp({ check_fail_count: 2 }), { fetchPage: fetchFail, now: NOW });
  assert.equal(t.patch.health, 'unreachable');
  assert.equal(t.patch.review_reason, 'source unreachable (3 attempts) — timeout (timed out)');
  const s = await processOpportunity(baseOpp({ check_fail_count: 2 }), { fetchPage: errFetch({ status: 502 }), now: NOW });
  assert.equal(s.patch.review_reason, 'source unreachable (3 attempts) — server_error (HTTP 502)');
  const e = await processOpportunity(baseOpp({ check_fail_count: 2 }), { fetchPage: async () => ({ text: '' }), now: NOW });
  assert.match(e.patch.review_reason, /^source unreachable \(3 attempts\) — empty/);
});

test('locked row failure: health only, no review_reason, for every kind', async () => {
  for (const fetchPage of [errFetch({ status: 404 }), fetchFail]) {
    const r = await processOpportunity(baseOpp({ check_fail_count: 5, review_locked_at: LOCK }), { fetchPage, now: NOW });
    assert.deepEqual(Object.keys(r.patch).sort(), ['check_fail_count', 'health', 'next_check_at']);
  }
});

test('every reason we write is cleared by a later successful read', async () => {
  const reasons = ['source unreachable (3 attempts) — gone (HTTP 404)', 'source unreachable (4 attempts) — timeout (timed out)', 'source unreachable (3 attempts) — server_error (HTTP 502)'];
  for (const review_reason of reasons) {
    const fresh = await processOpportunity(baseOpp({ review_reason, check_fail_count: 3 }), { fetchPage: fetchOk('Deadline: 20 January 2027'), now: NOW });
    assert.equal(fresh.patch.review_reason, null);
    const h = (await processOpportunity(baseOpp(), { fetchPage: fetchOk('x'), now: NOW })).patch.content_hash;
    const same = await processOpportunity(baseOpp({ review_reason, content_hash: h, check_fail_count: 3 }), { fetchPage: fetchOk('x'), now: NOW });
    assert.equal(same.patch.review_reason, null);
  }
});

test('tallyFailure and topBlockedDomains keep hostnames only, capped', () => {
  const kinds = {}, hosts = {};
  tallyFailure({ kinds, hosts }, 'blocked', 'https://www.durbanfilmmart.com/apply?token=abc');
  tallyFailure({ kinds, hosts }, 'blocked', 'https://durbanfilmmart.com/other');
  tallyFailure({ kinds, hosts }, 'timeout', 'https://slow.example/x');
  assert.deepEqual(kinds, { blocked: 2, timeout: 1 });
  assert.deepEqual(hosts, { 'durbanfilmmart.com': 2 });
  const many = Object.fromEntries(Array.from({ length: 30 }, (_, i) => [`h${i}.example`, i + 1]));
  const top = topBlockedDomains(many, 15);
  assert.equal(Object.keys(top).length, 15);
  assert.equal(top['h29.example'], 30);
  assert.equal(top['h0.example'], undefined);
});

test('summarizeRun: mostly-blocked run is ok but surfaces a skipped-source line', () => {
  const s = summarizeRun({ processed: 180, failed: 46, write_errors: 0, remaining: 0, failure_kinds: { blocked: 40, timeout: 6 }, blocked_domains: { 'durbanfilmmart.com': 3, 'docubox.co.ke': 2 } });
  assert.equal(s.ok, true);
  const text = s.skippedSources.join('\n');
  assert.match(text, /monitor: 40 rows blocked by their site \(can't verify from this network\): durbanfilmmart\.com \(3\), docubox\.co\.ke \(2\)/);
  assert.match(text, /6 of 180 pages failed to load/);
  assert.doesNotMatch(text, /46 of 180/);
});

test('summarizeRun: mass non-blocked failure is still not ok; all-blocked run is ok', () => {
  assert.equal(summarizeRun({ processed: 10, failed: 8, write_errors: 0, remaining: 0, failure_kinds: { timeout: 4, blocked: 2, gone: 2 } }).ok, false);
  const allBlocked = summarizeRun({ processed: 10, failed: 10, write_errors: 0, remaining: 0, failure_kinds: { blocked: 10 } });
  assert.equal(allBlocked.ok, true);
  assert.equal(allBlocked.skippedSources.length, 1);
});

test('error text with a full URL and query never reaches review_reason or failure detail', async () => {
  const msg = 'page.goto: net::ERR_FOO at https://x.org/a?token=SECRET';
  const r = await processOpportunity(baseOpp({ check_fail_count: 2 }), { fetchPage: errFetch({ message: msg }), now: NOW });
  const all = JSON.stringify(r);
  assert.doesNotMatch(all, /token|SECRET|\/a\?/);
  assert.match(r.patch.review_reason, /x\.org/);
});

test('WAF-style connection resets are blocked, not unreachable', async () => {
  for (const message of ['page.goto: net::ERR_HTTP2_PROTOCOL_ERROR at https://x.org/', 'net::ERR_CONNECTION_RESET', 'net::ERR_EMPTY_RESPONSE']) {
    const r = await processOpportunity(baseOpp({ check_fail_count: 2 }), { fetchPage: errFetch({ message }), now: NOW });
    assert.equal(r.failure.kind, 'blocked');
    assert.equal(r.patch.review_reason, undefined);
  }
});

test('download navigation is flagged like a PDF: needs_review, +30d, no failure count', async () => {
  for (const fetchPage of [errFetch({ message: 'page.goto: Download is starting' }), async () => { throw new Error('page.goto: Download is starting'); }]) {
    const r = await processOpportunity(baseOpp({ check_fail_count: 2 }), { fetchPage, now: NOW });
    assert.equal(r.outcome, 'flagged');
    assert.equal(r.patch.health, 'needs_review');
    assert.equal(daysFromNow(r.patch.next_check_at), 30);
    assert.equal('check_fail_count' in r.patch, false);
    assert.doesNotMatch(r.patch.review_reason, /unreachable/);
  }
});

test('3xx status with a readable page is read normally', async () => {
  const r = await processOpportunity(baseOpp(), { fetchPage: async () => ({ status: 301, text: page('Deadline: 20 January 2027').text }), now: NOW });
  assert.notEqual(r.outcome, 'failed');
});

test('tallyFailure uses the normalized Apply value (labelled / scheme-less) and skips empty values', () => {
  const kinds = {}, hosts = {};
  tallyFailure({ kinds, hosts }, 'blocked', 'Apply here: https://www.docubox.co.ke/call?x=1');
  tallyFailure({ kinds, hosts }, 'blocked', 'carthage.example/jcc');
  tallyFailure({ kinds, hosts }, 'blocked', undefined);
  tallyFailure({ kinds, hosts }, 'blocked', '');
  assert.deepEqual(hosts, { 'docubox.co.ke': 1, 'carthage.example': 1 });
  assert.equal(kinds.blocked, 4);
});
