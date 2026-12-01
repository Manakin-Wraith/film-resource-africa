import test from 'node:test';
import assert from 'node:assert/strict';
import { writeFileSync, mkdtempSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import {
  parseDeadlineToDate, regexExtractFields, isNewsArticleUrl, isExcludedDomain,
  setExcludeDomains, isNonCanonicalSource, extractDomain, detectCountry, detectGeoScope, isAfricaRelevant,
} from '../lib/extract.mjs';
import { loadScannerConfig } from '../lib/config.mjs';

const NOW = new Date('2026-12-01T00:00:00Z');

test('parseDeadlineToDate formats with fixed now', () => {
  assert.equal(parseDeadlineToDate('15 March 2027', NOW), '2027-03-15');
  assert.equal(parseDeadlineToDate('April 10, 2027', NOW), '2027-04-10');
  assert.equal(parseDeadlineToDate('18th July 2025', NOW), '2025-07-18');
  assert.equal(parseDeadlineToDate('Rolling', NOW), null);
  assert.equal(parseDeadlineToDate('1 July', NOW), null);
  // earliest future wins over past
  assert.equal(parseDeadlineToDate('1 Jan 2026 or 5 Feb 2027 or 9 Mar 2027', NOW), '2027-02-05');
});

test('isNewsArticleUrl', () => {
  assert.equal(isNewsArticleUrl('https://x.com/2026/04/some-post'), true);
  assert.equal(isNewsArticleUrl('https://x.com/news/winners-announced'), true);
  assert.equal(isNewsArticleUrl('https://x.com/news/call.pdf'), false);
  assert.equal(isNewsArticleUrl('https://x.com/very-long-hyphenated-call-for-entries-slug-page'), false);
  assert.equal(isNewsArticleUrl(''), false);
});

test('isExcludedDomain uses configured list incl. parent domain', () => {
  setExcludeDomains({ exclude_domains: { list: ['Spam.com', 'www.bad.org'] } });
  assert.equal(isExcludedDomain('https://www.spam.com/x'), true);
  assert.equal(isExcludedDomain('https://sub.bad.org/x'), true);
  assert.equal(isExcludedDomain('https://good.org/x'), false);
  assert.equal(isNonCanonicalSource('https://lnkd.in/abc'), true);
  assert.equal(extractDomain('www.example.com/a'), 'example.com');
});

test('regexExtractFields extracts deadline, cost and category', () => {
  const r = regexExtractFields('Open call for the lab. Deadline: 15 March 2027. No entry fee. Apply now, eligibility: African filmmakers with a feature film project in development.');
  assert.equal(r['Next Deadline'], '15 March 2027');
  assert.equal(r.Cost, 'Free');
  assert.equal(r._isActualOpportunity, true);
});

test('geo helpers', () => {
  assert.equal(detectCountry('Lagos Nollywood summit'), 'nigeria');
  assert.equal(detectGeoScope('A pan-African fund'), 'pan_african');
  assert.equal(isAfricaRelevant('Some generic text', 'Docubox'), true);
  assert.equal(isAfricaRelevant('Some generic text', 'Other'), false);
});

test('loadScannerConfig reads path and throws when missing', () => {
  const dir = mkdtempSync(join(tmpdir(), 'cfg-'));
  const p = join(dir, 'c.json');
  writeFileSync(p, '{"a":1}');
  assert.deepEqual(loadScannerConfig(p), { a: 1 });
  assert.throws(() => loadScannerConfig(join(dir, 'nope.json')), /Missing scanner_config\.json/);
});
