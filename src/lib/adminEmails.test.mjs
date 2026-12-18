// node --test src/lib/adminEmails.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { isAdminEmail } from './adminEmails.ts';

test('only allowlisted emails are admins, ignoring case and spaces', () => {
  const list = ' Owner@Example.com , second@example.com ';
  assert.equal(isAdminEmail('owner@example.com', list), true);
  assert.equal(isAdminEmail('SECOND@example.com', list), true);
  assert.equal(isAdminEmail('other@example.com', list), false);
  assert.equal(isAdminEmail('owner@example.com.evil.com', list), false);
});

test('fails closed when the list or the email is missing', () => {
  for (const list of [undefined, '', ' , ']) assert.equal(isAdminEmail('owner@example.com', list), false);
  for (const email of [undefined, null, '']) assert.equal(isAdminEmail(email, 'owner@example.com,'), false);
});

// Server actions are public endpoints, so each admin one must check for itself.
const ADMIN_ACTIONS = [
  'getAllOpportunities', 'getAllNewsAdmin', 'getAllCallSheetListings', 'getAllDirectoryListings', 'getAllPartners',
  'addOpportunity', 'updateOpportunity', 'deleteOpportunity', 'updateNewsItem', 'deleteNewsItem',
  'updateCallSheetListing', 'deleteCallSheetListing', 'updateDirectoryListing', 'deleteDirectoryListing',
  'addPartner', 'updatePartner', 'deletePartner', 'uploadNewsImage',
  'approveOpportunity', 'rejectOpportunity',
];

test('every admin server action starts with requireAdmin()', () => {
  const src = readFileSync(new URL('../app/actions.ts', import.meta.url), 'utf8');
  for (const name of ADMIN_ACTIONS) {
    const start = new RegExp(`export async function ${name}\\b[^\\n]*\\{\\n\\s*await requireAdmin\\(\\);`);
    assert.match(src, start, `${name} is not guarded`);
  }
});

test('the old forgeable cookie and hardcoded password are gone', () => {
  for (const f of ['../app/actions.ts', '../app/admin/page.tsx', '../app/admin/login/page.tsx']) {
    assert.doesNotMatch(readFileSync(new URL(f, import.meta.url), 'utf8'), /admin_auth|admin123/, f);
  }
});
