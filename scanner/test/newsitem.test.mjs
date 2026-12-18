import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildPendingNewsItem } from '../lib/newsitem.mjs';

const feedItem = {
  title: 'Senegal &amp; Ghana sign film pact',
  link: 'https://example.com/story',
  description: '<p>The full text of the source article, which we must not copy.</p>',
  pubDate: 'Thu, 17 Dec 2026 10:00:00 GMT',
};

test('keeps headline, image and source link, and copies none of the source text', () => {
  const row = buildPendingNewsItem(feedItem, { slug: 'pact', imageUrl: 'https://example.com/a.jpg' });
  assert.equal(row.title, 'Senegal & Ghana sign film pact');
  assert.equal(row.url, 'https://example.com/story');
  assert.equal(row.image_url, 'https://example.com/a.jpg');
  assert.equal(row.slug, 'pact');
  assert.equal(row.published_at, '2026-12-17T10:00:00.000Z');
  assert.equal(row.content, '');
  assert.equal(row.summary, '');
});

test('is pending and hidden until someone writes it up', () => {
  const row = buildPendingNewsItem(feedItem, { slug: 'pact' });
  assert.equal(row.status, 'pending');
  assert.equal(row.is_truncated, true);
  assert.equal(row.image_url, null);
});

test('marks trailers', () => {
  assert.equal(buildPendingNewsItem({ title: 'Official Trailer: Banel' }, { slug: 'b' }).category, 'trailer');
  assert.equal(buildPendingNewsItem(feedItem, { slug: 'p' }).category, 'industry_news');
});
