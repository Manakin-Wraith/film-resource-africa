import test from 'node:test';
import assert from 'node:assert/strict';
import { deriveFocus } from '../lib/focus.mjs';

test('deriveFocus truth table', () => {
  assert.equal(deriveFocus({ africa: true, ai: true }), 'both');
  assert.equal(deriveFocus({ africa: true, ai: false }), 'africa');
  assert.equal(deriveFocus({ africa: false, ai: true }), 'ai');
  assert.equal(deriveFocus({ africa: false, ai: false }), null);
});
