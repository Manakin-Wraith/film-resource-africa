import test from 'node:test';
import assert from 'node:assert/strict';
import {
  isDuplicate, isJunkTitle, hasOpportunitySignal, stripSiteSuffix, normalizeUrl, slugify,
} from '../lib/dedup.mjs';

test('stripSiteSuffix removes domain and short brand suffixes', () => {
  assert.equal(stripSiteSuffix('Realness Residency Call - realness.com'), 'Realness Residency Call');
  assert.equal(stripSiteSuffix('Docubox Grant 2027 | Docubox'), 'Docubox Grant 2027');
});

test('isDuplicate matches exact, substring and keyword-overlap titles', () => {
  const existing = new Set(['hubert bals fund open call for filmmakers', 'durban filmmart institute']);
  assert.equal(isDuplicate('Durban FilmMart Institute', existing), true);
  assert.equal(isDuplicate('Hubert Bals Fund Open Call for Filmmakers - iffr.com', existing), true);
  assert.equal(isDuplicate('Sundance Documentary Lab', existing), false);
});

test('isJunkTitle flags news/listicle/result titles but not open calls', () => {
  assert.equal(isJunkTitle('Best Film Grants for African Filmmakers'), true);
  assert.equal(isJunkTitle('Festival announces 2026 lineup'), true);
  assert.equal(isJunkTitle('How to apply for a film grant'), true);
  assert.equal(isJunkTitle('Realness Institute Call for Applications'), false);
});

test('hasOpportunitySignal: strong alone, weak needs two', () => {
  assert.equal(hasOpportunitySignal('Open call for shorts', ''), true);
  assert.equal(hasOpportunitySignal('Grant news', ''), false);
  assert.equal(hasOpportunitySignal('Fellowship', 'application deadline soon'), true);
});

test('normalizeUrl strips protocol, trailing slash and query', () => {
  assert.equal(normalizeUrl('HTTPS://Example.com/Path?a=1'), 'example.com/path');
  assert.equal(normalizeUrl(null), '');
});

test('slugify', () => {
  assert.equal(slugify('Hello, World! Film  Fund'), 'hello-world-film-fund');
});
