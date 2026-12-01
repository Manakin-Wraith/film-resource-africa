import test from 'node:test';
import assert from 'node:assert/strict';
import { isExcludedDomain, setExcludeDomains } from '../lib/extract.mjs';

// Separate file = fresh module state (node --test isolates files in their own process).
test('isExcludedDomain throws until setExcludeDomains has been called', () => {
  assert.throws(() => isExcludedDomain('https://spam.com/x'), /setExcludeDomains/);
});

test('after setExcludeDomains the configured domains are excluded', () => {
  setExcludeDomains({ exclude_domains: { list: ['spam.com'] } });
  assert.equal(isExcludedDomain('https://spam.com/x'), true);
  assert.equal(isExcludedDomain('https://fine.org/x'), false);
});
