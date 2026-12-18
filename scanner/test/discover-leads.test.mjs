import test from 'node:test';
import assert from 'node:assert/strict';
import { collectFeedLeads, makeRelevanceFilter } from '../discover.mjs';

const isRelevant = makeRelevanceFilter({ relevance_keywords: { a: ['africa', 'film'] }, filters: { min_keyword_matches: 2 } });
const item = (t, u) => `<item><title>${t}</title><link>${u}</link></item>`;

test('feed leads: only call-like, relevant items; failed feeds are reported', async () => {
  const feeds = [
    { name: 'Good', url: 'https://good.example/feed', status: 'active' },
    { name: 'Blocked', url: 'https://blocked.example/feed', status: 'active' },
    { name: 'Off', url: 'https://off.example/feed', status: 'pending' },
  ];
  const asked = [];
  const fetchImpl = async (url) => {
    asked.push(url);
    if (url.includes('blocked')) return { ok: false, status: 403, text: async () => '' };
    return { ok: true, status: 200, text: async () => `<rss>${item('Africa film fund open call for applications', 'https://good.example/call')}${item('Film review: a quiet drama', 'https://good.example/review')}</rss>` };
  };
  const r = await collectFeedLeads(feeds, { isRelevant, fetchImpl, lookup: async () => [{ address: '93.184.216.34', family: 4 }] });
  assert.deepEqual(r.urls, ['https://good.example/call']);
  assert.deepEqual(r.skipped, ['rss:Blocked: HTTP 403']);
  assert.equal(asked.length, 2);
});
