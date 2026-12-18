import { readFileSync } from 'node:fs';

// Parse a .env file; fall back to process.env when absent (e.g. GitHub Actions).
export function loadEnv(path = '.env.local') {
  let text;
  try {
    text = readFileSync(path, 'utf8');
  } catch {
    return { ...process.env };
  }
  const out = {};
  for (const line of text.split('\n')) {
    const m = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)\s*$/);
    if (!m) continue;
    out[m[1]] = m[2].replace(/^(['"])(.*)\1$/, '$2');
  }
  return out;
}

// Supabase REST helpers (moved from scan_opportunities.mjs), factory-built with injectable fetch.
export function createDb(env, fetchImpl = fetch) {
  const url = env.NEXT_PUBLIC_SUPABASE_URL;
  const key = env.SUPABASE_SERVICE_ROLE_KEY || env.SUPABASE_SERVICE_KEY;
  const headers = { apikey: key, Authorization: `Bearer ${key}` };
  const jsonHeaders = { ...headers, 'Content-Type': 'application/json', Prefer: 'return=representation' };

  async function get(table, query) {
    const res = await fetchImpl(`${url}/rest/v1/${table}?${query}`, { headers });
    if (!res.ok) throw new Error(`Supabase GET ${table} failed: ${res.status} ${await res.text()}`);
    return res.json();
  }

  // Page past PostgREST's per-response row cap (default 1000).
  async function getAll(table, select) {
    const PAGE = 1000;
    const all = [];
    let offset = 0;
    while (true) {
      const rows = await get(table, `${select}&order=id.asc&limit=${PAGE}&offset=${offset}`);
      all.push(...rows);
      if (rows.length < PAGE) break;
      offset += PAGE;
    }
    return all;
  }

  async function insert(table, row) {
    const res = await fetchImpl(`${url}/rest/v1/${table}`, {
      method: 'POST', headers: jsonHeaders, body: JSON.stringify(row),
    });
    if (!res.ok) throw new Error(`Supabase INSERT ${table} failed: ${res.status} ${await res.text()}`);
    return res.json();
  }

  // `extraFilter` is an optional PostgREST filter, e.g. 'review_locked_at=is.null', to guard races.
  async function update(table, id, patch, extraFilter = '') {
    const res = await fetchImpl(`${url}/rest/v1/${table}?id=eq.${id}${extraFilter ? `&${extraFilter}` : ''}`, {
      method: 'PATCH', headers: jsonHeaders, body: JSON.stringify(patch),
    });
    if (!res.ok) throw new Error(`Supabase UPDATE ${table} failed: ${res.status} ${await res.text()}`);
    return res.json();
  }

  return { get, getAll, insert, update };
}

// True once the registry migration has been applied (opportunities.focus exists).
export async function hasRegistryColumns(db) {
  try {
    await db.get('opportunities', 'select=focus&limit=1');
    return true;
  } catch (err) {
    if (/ 400 /.test(err.message) && /focus/.test(err.message)) return false;
    throw err;
  }
}

// True once the verification migration has been applied.
export async function hasVerificationColumn(db) {
  try {
    await db.get('opportunities', 'select=verification&limit=1');
    return true;
  } catch (err) {
    if (/ 400 /.test(err.message) && /verification/.test(err.message)) return false;
    throw err;
  }
}

export async function recordRun(db, { job, startedAt, finishedAt, ok, counts, skippedSources }) {
  await db.insert('scanner_runs', {
    job,
    started_at: startedAt,
    finished_at: finishedAt,
    ok,
    counts,
    skipped_sources: skippedSources,
  });
}
