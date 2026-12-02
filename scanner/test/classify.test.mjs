import test from 'node:test';
import assert from 'node:assert/strict';
import { classifyCandidate, buildClassifyPrompt, makeAnthropicCaller } from '../lib/classify.mjs';

const base = {
  description: 'A fund.', 'For Films or Series?': 'Documentary', 'What Do You Get If Selected?': 'USD 10,000',
  Cost: 'Free', 'Next Deadline': '30 June 2027', 'Who Can Apply / Eligibility': 'Filmmakers',
  'What to Submit': 'Treatment', 'Strongest Submission Tips': 'Be specific', 'CALENDAR REMINDER:': 'Set reminder',
  category: 'Funds & Grants', is_actual_opportunity: true, africa_relevance: 'For African filmmakers',
  africa: false, ai: false, film_media_creators: true,
};
const fake = (over) => async () => JSON.stringify({ ...base, ...over });
const cand = { title: 'T', snippet: 's', pageText: 'page', url: 'https://x.org/call' };

test('African film grant -> focus africa', async () => {
  const r = await classifyCandidate(cand, { callClaude: fake({ africa: true }) });
  assert.equal(r.isOpportunity, true);
  assert.equal(r.focus, 'africa');
  assert.equal(r.fields.category, 'Funds & Grants');
  assert.equal(r.fields['Next Deadline'], '30 June 2027');
});

test('AI film lab open globally -> focus ai', async () => {
  const r = await classifyCandidate(cand, { callClaude: fake({ ai: true }) });
  assert.equal(r.isOpportunity, true);
  assert.equal(r.focus, 'ai');
});

test('AI programme for African creators -> both', async () => {
  const r = await classifyCandidate(cand, { callClaude: fake({ africa: true, ai: true }) });
  assert.equal(r.focus, 'both');
  assert.equal(r.africa, true);
  assert.equal(r.ai, true);
});

test('generic AI startup grant (not film/media) is rejected', async () => {
  const r = await classifyCandidate(cand, { callClaude: fake({ ai: true, film_media_creators: false }) });
  assert.equal(r.isOpportunity, false);
  assert.equal(r.focus, null);
});

test('is_actual_opportunity:false is a real value -> rejected', async () => {
  const r = await classifyCandidate(cand, { callClaude: fake({ africa: true, is_actual_opportunity: false }) });
  assert.equal(r.isOpportunity, false);
  assert.equal(r.focus, null);
  assert.equal(r.fields._isActualOpportunity, false);
});

test('malformed JSON or a throwing client -> rejected, never thrown', async () => {
  const r = await classifyCandidate(cand, { callClaude: async () => 'not json {' });
  assert.equal(r.isOpportunity, false);
  assert.equal(r.focus, null);
  const r2 = await classifyCandidate(cand, { callClaude: async () => { throw new Error('boom'); } });
  assert.equal(r2.isOpportunity, false);
});

test('neither africa nor ai -> rejected', async () => {
  const r = await classifyCandidate(cand, { callClaude: fake({}) });
  assert.equal(r.isOpportunity, false);
  assert.equal(r.focus, null);
});

test('prompt carries url, page text and anti-invention rule', () => {
  const p = buildClassifyPrompt(cand);
  assert.match(p, /https:\/\/x\.org\/call/);
  assert.match(p, /never invent/i);
});

test('makeAnthropicCaller posts to the Messages API with claude-sonnet-4-6', async () => {
  let seen;
  const f = async (url, init) => { seen = { url, init }; return { ok: true, json: async () => ({ content: [{ text: 'hi' }] }) }; };
  const out = await makeAnthropicCaller('KEY', f)('prompt');
  assert.equal(out, 'hi');
  assert.match(seen.url, /api\.anthropic\.com\/v1\/messages/);
  assert.equal(JSON.parse(seen.init.body).model, 'claude-sonnet-4-6');
  assert.equal(seen.init.headers['x-api-key'], 'KEY');
});

test('I1 API failure and unparseable output are errors, distinct from a genuine rejection', async () => {
  const thrown = await classifyCandidate(cand, { callClaude: async () => { throw new Error('Anthropic API 529'); } });
  assert.equal(thrown.error, true);
  assert.equal(thrown.isOpportunity, false);
  const garbage = await classifyCandidate(cand, { callClaude: async () => 'sorry, no json here' });
  assert.equal(garbage.error, true);
  const badJson = await classifyCandidate(cand, { callClaude: async () => '{not: json}' });
  assert.equal(badJson.error, true);
  const real = await classifyCandidate(cand, { callClaude: fake({ is_actual_opportunity: false }) });
  assert.equal(real.error, undefined);
  const noFocus = await classifyCandidate(cand, { callClaude: fake({}) });
  assert.equal(noFocus.error, undefined);
});
