import test from 'node:test';
import assert from 'node:assert/strict';
import { loadEnv, createDb, hasRegistryColumns, recordRun } from '../lib/db.mjs';

const env = { NEXT_PUBLIC_SUPABASE_URL: 'https://x.supabase.co', SUPABASE_SERVICE_ROLE_KEY: 'k' };
const resp = (status, body) => ({
  ok: status >= 200 && status < 300,
  status,
  text: async () => (typeof body === 'string' ? body : JSON.stringify(body)),
  json: async () => (typeof body === 'string' ? JSON.parse(body) : body),
});

test('loadEnv falls back to process.env when file missing', () => {
  process.env.TEST_DB_ENV_VAR = 'hello';
  const e = loadEnv('/nonexistent/.env.nope');
  assert.equal(e.TEST_DB_ENV_VAR, 'hello');
});

test('hasRegistryColumns: 200 -> true', async () => {
  let url;
  const db = createDb(env, async (u) => { url = u; return resp(200, []); });
  assert.equal(await hasRegistryColumns(db), true);
  assert.match(url, /opportunities\?select=focus&limit=1/);
});

test('hasRegistryColumns: 400 column missing -> false', async () => {
  const db = createDb(env, async () => resp(400, { message: 'column opportunities.focus does not exist' }));
  assert.equal(await hasRegistryColumns(db), false);
});

test('hasRegistryColumns: other errors throw', async () => {
  const db = createDb(env, async () => resp(500, 'boom'));
  await assert.rejects(() => hasRegistryColumns(db), /500/);
});

test('getAll pages until a short page', async () => {
  const calls = [];
  const db = createDb(env, async (u) => {
    calls.push(u);
    return resp(200, calls.length === 1 ? Array(1000).fill({ id: 1 }) : [{ id: 2 }]);
  });
  const rows = await db.getAll('opportunities', 'select=id');
  assert.equal(rows.length, 1001);
  assert.match(calls[1], /offset=1000/);
});

test('insert and update send right method/body; errors throw', async () => {
  const seen = [];
  const db = createDb(env, async (u, o) => { seen.push([u, o]); return resp(200, [{ id: 5 }]); });
  await db.insert('t', { a: 1 });
  await db.update('t', 5, { b: 2 });
  assert.equal(seen[0][1].method, 'POST');
  assert.equal(seen[1][1].method, 'PATCH');
  assert.match(seen[1][0], /t\?id=eq\.5/);
  const bad = createDb(env, async () => resp(409, 'dup'));
  await assert.rejects(() => bad.insert('t', {}), /INSERT t failed: 409/);
});

test('update accepts extra filters (e.g. review_locked_at=is.null) and stays backwards-compatible', async () => {
  const seen = [];
  const db = createDb(env, async (u) => { seen.push(u); return resp(200, []); });
  await db.update('t', 5, { b: 2 });
  await db.update('t', 5, { b: 2 }, 'review_locked_at=is.null');
  assert.match(seen[0], /t\?id=eq\.5$/);
  assert.match(seen[1], /t\?id=eq\.5&review_locked_at=is\.null$/);
});

test('recordRun inserts a scanner_runs row', async () => {
  let seen;
  const db = createDb(env, async (u, o) => { seen = [u, JSON.parse(o.body)]; return resp(201, [{}]); });
  await recordRun(db, { job: 'scan', startedAt: 's', finishedAt: 'f', ok: true, counts: { a: 1 }, skippedSources: ['x'] });
  assert.match(seen[0], /scanner_runs$/);
  assert.deepEqual(seen[1], { job: 'scan', started_at: 's', finished_at: 'f', ok: true, counts: { a: 1 }, skipped_sources: ['x'] });
});
