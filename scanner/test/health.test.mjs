import test from 'node:test';
import assert from 'node:assert/strict';
import { buildHealthSummary, renderHealthEmail, OVERDUE_DAYS } from '../lib/health.mjs';

const DAY = 86400000;
const HOUR = 3600000;
const NOW = new Date('2026-12-08T12:00:00Z');
const ago = (ms) => new Date(NOW.getTime() - ms).toISOString();
const opp = (o = {}) => ({
  id: 1, title: 'Fund', status: 'approved', health: 'ok', focus: 'africa', 'Apply:': 'https://fund.example/apply',
  next_check_at: ago(-DAY), created_at: ago(30 * DAY), cycle_history: [], ...o,
});
const run = (o = {}) => ({ job: 'discover', started_at: ago(HOUR), finished_at: ago(HOUR), ok: true, counts: {}, skipped_sources: [], ...o });

test('no run in 48h lists the job in jobsMissing; both missing when no runs', () => {
  const s = buildHealthSummary({ opportunities: [], runs: [run({ job: 'discover', started_at: ago(HOUR) }), run({ job: 'monitor', started_at: ago(49 * HOUR) })], now: NOW });
  assert.deepEqual(s.jobsMissing, ['monitor']);
  assert.deepEqual(buildHealthSummary({ opportunities: [], runs: [], now: NOW }).jobsMissing, ['discover', 'monitor']);
});

test('a run with ok=false does not count as successful', () => {
  const s = buildHealthSummary({ opportunities: [], runs: [run({ job: 'discover', ok: false }), run({ job: 'monitor' })], now: NOW });
  assert.deepEqual(s.jobsMissing, ['discover']);
  assert.equal(s.lastRunByJob.discover, null);
  assert.equal(s.failedRuns.length, 1);
});

test('unreachable entries appear in counts', () => {
  const s = buildHealthSummary({ opportunities: [opp({ id: 1, health: 'unreachable', focus: 'ai' }), opp({ id: 2 }), opp({ id: 3, health: null, focus: null })], runs: [], now: NOW });
  assert.equal(s.byHealth.unreachable, 1);
  assert.equal(s.byHealth.ok, 1);
  assert.equal(s.byHealth.unknown, 1);
  assert.equal(s.byFocus.ai, 1);
  assert.equal(s.byFocus.unknown, 1);
});

test('empty tables give a valid summary and renderable email', () => {
  const s = buildHealthSummary({ opportunities: [], runs: [], now: NOW });
  assert.deepEqual(s.byHealth, {});
  assert.deepEqual(s.overdue, []);
  assert.deepEqual(s.reopened, []);
  const { subject, html } = renderHealthEmail(s);
  assert.match(subject, /ALERT/);
  assert.match(html, /discover/);
});

test('overdue: next_check_at more than the SLA past; rejected and future rows excluded', () => {
  assert.equal(OVERDUE_DAYS, 2);
  const s = buildHealthSummary({ opportunities: [
    opp({ id: 1, next_check_at: ago(3 * DAY) }),
    opp({ id: 2, next_check_at: ago(1 * DAY) }),
    opp({ id: 3, next_check_at: ago(10 * DAY), status: 'rejected' }),
    opp({ id: 4, next_check_at: null }),
  ], runs: [], now: NOW });
  assert.deepEqual(s.overdue.map(r => r.id), [1, 4]);
});

test('new / reopened / closed this week come from created_at and cycle_history', () => {
  const s = buildHealthSummary({ opportunities: [
    opp({ id: 1, created_at: ago(2 * DAY) }),
    opp({ id: 2, cycle_history: [{ source: 'reopen', recorded_at: ago(3 * DAY) }] }),
    opp({ id: 3, cycle_history: [{ source: 'reopen', recorded_at: ago(20 * DAY) }] }),
    opp({ id: 4, status: 'closed', cycle_history: [{ source: 'closed', recorded_at: ago(1 * DAY) }] }),
  ], runs: [], now: NOW });
  assert.deepEqual(s.newThisWeek.map(r => r.id), [1]);
  assert.deepEqual(s.reopened.map(r => r.id), [2]);
  assert.deepEqual(s.closedThisWeek.map(r => r.id), [4]);
});

test('skipped sources from the last 7 days are collected; old ones ignored', () => {
  const s = buildHealthSummary({ opportunities: [], runs: [
    run({ skipped_sources: ['Gmail auth failed'] }),
    run({ job: 'monitor', skipped_sources: ['Gmail auth failed', 'budget'] }),
    run({ started_at: ago(10 * DAY), skipped_sources: ['ancient'] }),
  ], now: NOW });
  const names = s.skippedSources.map(x => x.source).sort();
  assert.deepEqual(names, ['Gmail auth failed', 'budget']);
  assert.equal(s.skippedSources.find(x => x.source === 'Gmail auth failed').runs, 2);
});

test('email escapes scraped titles, and a degraded pipeline is not shown as healthy', () => {
  const s = buildHealthSummary({ opportunities: [opp({ id: 1, title: '<script>alert(1)</script>', next_check_at: ago(5 * DAY) })], runs: [
    run({ job: 'discover', ok: false, skipped_sources: ['Gmail <b>'] }), run({ job: 'monitor' }),
  ], now: NOW });
  const { subject, html } = renderHealthEmail(s);
  assert.ok(!html.includes('<script>'));
  assert.ok(html.includes('&lt;script&gt;'));
  assert.ok(html.includes('Gmail &lt;b&gt;'));
  assert.match(subject, /ALERT|DEGRADED/);
  assert.match(html, /not ok|failed/i);
});

test('healthy pipeline gets a plain subject', () => {
  const s = buildHealthSummary({ opportunities: [opp()], runs: [run(), run({ job: 'monitor' })], now: NOW });
  const { subject } = renderHealthEmail(s);
  assert.ok(!/ALERT|DEGRADED/.test(subject));
});

import { sendEmail, FROM, TO } from '../report.mjs';

test('sendEmail posts to Resend with the scanner admin sender and address; throws on failure or missing key', async () => {
  let call;
  await sendEmail({ RESEND_API_KEY: 'k' }, { subject: 's', html: 'h' }, async (url, init) => { call = { url, init }; return { ok: true }; });
  const body = JSON.parse(call.init.body);
  assert.equal(call.url, 'https://api.resend.com/emails');
  assert.equal(body.from, FROM);
  assert.deepEqual(body.to, TO);
  await assert.rejects(sendEmail({}, { subject: 's', html: 'h' }, async () => ({ ok: true })), /RESEND_API_KEY/);
  await assert.rejects(sendEmail({ RESEND_API_KEY: 'k' }, { subject: 's', html: 'h' }, async () => ({ ok: false, status: 500, text: async () => 'x' })), /500/);
});

test('I3 rows with an uncheckable Apply URL are not counted overdue (the monitor can never select them)', () => {
  const s = buildHealthSummary({ opportunities: [
    opp({ id: 1, next_check_at: ago(5 * DAY), 'Apply:': 'https://a.org/x' }),
    opp({ id: 2, next_check_at: ago(5 * DAY), 'Apply:': '' }),
    opp({ id: 3, next_check_at: null, 'Apply:': 'mailto:a@b.org' }),
    opp({ id: 4, next_check_at: ago(5 * DAY), 'Apply:': null }),
  ], runs: [], now: NOW });
  assert.deepEqual(s.overdue.map(r => r.id), [1]);
});

test('parked sources are informational: listed in the email, never degraded or alert', () => {
  const runs = [run({ job: 'discover', counts: { parked_sources: ['gmail'] } }), run({ job: 'monitor' })];
  const s = buildHealthSummary({ opportunities: [], runs, now: NOW });
  assert.deepEqual(s.parkedSources, ['gmail']);
  assert.equal(s.skippedSources.length, 0);
  const { subject, html } = renderHealthEmail(s);
  assert.doesNotMatch(subject, /ALERT|DEGRADED/);
  assert.match(html, /Parked sources/);
  assert.match(html, /gmail/);
  const none = renderHealthEmail(buildHealthSummary({ opportunities: [], runs: [run(), run({ job: 'monitor' })], now: NOW }));
  assert.doesNotMatch(none.html, /Parked sources/);
});

test('health summary and email show the latest Brave quota remaining', () => {
  const now = new Date('2026-12-02T12:00:00Z');
  const runs = [
    { job: 'discover', started_at: '2026-12-02T06:00:00Z', ok: true, counts: { web_search_quota_remaining: 640 }, skipped_sources: [] },
    { job: 'discover', started_at: '2026-12-01T18:00:00Z', ok: true, counts: { web_search_quota_remaining: 652 }, skipped_sources: [] },
  ];
  const s = buildHealthSummary({ opportunities: [], runs, now });
  assert.deepEqual(s.webSearchQuota, { remaining: 640, at: '2026-12-02T06:00:00Z' });
  assert.match(renderHealthEmail(s).html, /Brave Search requests remaining: <b>640<\/b>/);
  assert.equal(buildHealthSummary({ opportunities: [], runs: [], now }).webSearchQuota, null);
});

test('fetch failures section lists the latest monitor run kinds and blocked domains, escaped', () => {
  const runs = [
    run({ job: 'monitor', started_at: ago(HOUR), counts: { failure_kinds: { blocked: 31, timeout: 8, gone: 4 }, blocked_domains: { 'durbanfilmmart.com': 3, '<b>evil</b>.example': 2 } } }),
    run({ job: 'monitor', started_at: ago(30 * HOUR), counts: { failure_kinds: { blocked: 99 }, blocked_domains: { 'old.example': 99 } } }),
    run({ job: 'discover' }),
  ];
  const s = buildHealthSummary({ opportunities: [], runs, now: NOW });
  assert.deepEqual(s.fetchFailures.kinds, { blocked: 31, timeout: 8, gone: 4 });
  const { html, subject } = renderHealthEmail(s);
  assert.match(html, /Fetch failures/);
  assert.match(html, /needs? a different fetch route/);
  assert.match(html, /durbanfilmmart\.com/);
  assert.doesNotMatch(html, /old\.example/);
  assert.doesNotMatch(html, /<b>evil<\/b>/);
  assert.match(html, /&lt;b&gt;evil/);
  assert.doesNotMatch(subject, /ALERT|DEGRADED/);
});

test('no fetch failures section when the latest monitor run has none', () => {
  const s = buildHealthSummary({ opportunities: [], runs: [run({ job: 'monitor', counts: { failure_kinds: {} } }), run()], now: NOW });
  assert.equal(s.fetchFailures, null);
  assert.doesNotMatch(renderHealthEmail(s).html, /Fetch failures/);
  assert.equal(buildHealthSummary({ opportunities: [], runs: [], now: NOW }).fetchFailures, null);
});
