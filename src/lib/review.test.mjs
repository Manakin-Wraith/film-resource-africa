// node --test src/lib/review.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { reviewTab, approvalProblems, approvalPatch, rejectionPatch, publicFields, suggestedDate } from './review.ts';

const NOW = new Date('2026-12-18T10:00:00Z');
const row = (o = {}) => ({
  title: 'Film Fund', 'Apply:': 'https://fund.example/apply', 'Next Deadline': '15 March 2027, 5pm CET',
  deadline_date: '2027-03-15', ...o,
});
const choice = (o = {}) => ({ directory_destination: 'directory_funds', deadline_date: '2027-03-15', ...o });

test('every unpublished status is reachable from a tab', () => {
  assert.equal(reviewTab('approved'), 'live');
  for (const s of ['pending', 'unverified', 'needs_enrichment']) assert.equal(reviewTab(s), 'review', s);
  for (const s of ['rejected', 'closed', 'expired', 'something_new']) assert.equal(reviewTab(s), 'archive', s);
});

test('a complete row can be approved', () => {
  assert.deepEqual(approvalProblems(row(), choice(), NOW), []);
  assert.deepEqual(approvalProblems(row({ 'Apply:': 'fund.example/call' }), choice(), NOW), []);
  assert.deepEqual(approvalProblems(row(), choice({ deadline_date: today() }), NOW), []);
  assert.deepEqual(approvalProblems(row({ 'Next Deadline': 'Rolling' }), choice({ deadline_date: '' }), NOW), []);
});
function today() { return '2026-12-18'; }

test('approval is blocked without a title, link, category or deadline, or with a past one', () => {
  const problem = (r, c) => approvalProblems(r, c, NOW).join(' | ');
  assert.match(problem(row({ title: ' ' }), choice()), /title/i);
  for (const bad of ['', 'TBC', 'info@fund.example', 'javascript:alert(1)']) {
    assert.match(problem(row({ 'Apply:': bad }), choice()), /link/i, bad);
  }
  assert.match(problem(row(), choice({ directory_destination: '' })), /category/i);
  assert.match(problem(row(), choice({ directory_destination: 'nonsense' })), /category/i);
  assert.match(problem(row(), choice({ deadline_date: '2026-12-17' })), /passed/i);
  assert.match(problem(row(), choice({ deadline_date: '2027-02-30' })), /valid date/i);
  assert.match(problem(row({ 'Next Deadline': '' }), choice({ deadline_date: '' })), /deadline/i);
});

test('approving publishes, clears the flag, locks the row and resets the checks', () => {
  const p = approvalPatch(row(), choice(), NOW);
  assert.equal(p.status, 'approved');
  assert.equal(p.review_reason, null);
  assert.equal(p.review_locked_at, NOW.toISOString());
  assert.equal(p.last_verified_at, NOW.toISOString());
  assert.equal(p.health, 'ok');
  assert.equal(p.check_fail_count, 0);
  assert.equal(p.next_check_at, '2027-01-17T10:00:00.000Z');
  assert.equal(p.directory_destination, 'directory_funds');
  assert.equal(p.application_status, 'open');
  assert.equal(p.deadline_date, '2027-03-15');
  assert.equal('Next Deadline' in p, false, 'an unchanged date keeps the written deadline');
});

test('approving near the deadline marks it closing soon', () => {
  const p = approvalPatch(row(), choice({ deadline_date: '2027-01-02' }), NOW);
  assert.equal(p.application_status, 'closing_soon');
  assert.equal(p.next_check_at, '2026-12-25T10:00:00.000Z');
});

test('a corrected date rewrites the written deadline; no date stores null', () => {
  assert.equal(approvalPatch(row(), choice({ deadline_date: '2027-04-01' }), NOW)['Next Deadline'], '1 April 2027');
  const rolling = approvalPatch(row({ 'Next Deadline': 'Rolling' }), choice({ deadline_date: '' }), NOW);
  assert.equal(rolling.deadline_date, null);
  assert.equal(rolling.application_status, 'open');
});

test('rejecting keeps the row, records why, and takes it off the site', () => {
  const p = rejectionPatch('  not a film call ', NOW);
  assert.equal(p.status, 'rejected');
  assert.equal(p.review_reason, 'rejected 2026-12-18: not a film call');
  assert.equal(p.review_locked_at, NOW.toISOString());
  assert.equal(rejectionPatch('', NOW).review_reason, 'rejected 2026-12-18');
  assert.ok(rejectionPatch('x'.repeat(500), NOW).review_reason.length <= 160);
});

test('public submissions keep only the fields the submit form sends', () => {
  const form = { title: 'x', 'Apply:': 'https://x.example', 'Next Deadline': '1 May', logo: 'https://x.example/l.png' };
  const extra = { id: 3, status: 'approved', verification: {}, review_locked_at: 'now', health: 'ok', og_image_url: 'u',
    member_id: 'm', votes: 999, slug: 's', deadline_date: '2027-01-01', directory_destination: 'directory_funds',
    last_verified_at: 'now', application_status: 'open', some_future_column: 1 };
  assert.deepEqual(publicFields({ ...form, ...extra }), form);
});

test('a proven future deadline fills an empty date, and nothing else', () => {
  const proof = (date) => ({ deadline: { date, quote: 'q', matches: null } });
  assert.equal(suggestedDate({ deadline_date: null, verification: proof('2027-03-15') }, NOW), '2027-03-15');
  assert.equal(suggestedDate({ deadline_date: '2027-01-01', verification: proof('2027-03-15') }, NOW), '2027-01-01');
  assert.equal(suggestedDate({ deadline_date: null, verification: proof('2026-03-01') }, NOW), '');
  assert.equal(suggestedDate({}, NOW), '');
});
