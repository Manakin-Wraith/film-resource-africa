/**
 * FRA verification job: records the evidence a reviewer needs on listings waiting for review.
 * Writes only `verification` and (a stored copy of) `og_image_url`; it never publishes or edits fields.
 *
 * Usage:
 *   node scanner/verify.mjs                 # to-review rows without proof
 *   node scanner/verify.mjs --dry-run       # print the proof; writes and uploads nothing
 *   node scanner/verify.mjs --ids=1,2,3     # these rows, re-checked
 *
 * Needs NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY.
 */
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { browserHeaders } from './lib/browser.mjs';
import { loadScannerConfig } from './lib/config.mjs';
import { createDb, hasVerificationColumn, loadEnv } from './lib/db.mjs';
import { setExcludeDomains } from './lib/extract.mjs';
import { readCapped, safeFetch } from './lib/leads.mjs';
import { copyImage, verifyRow } from './lib/proof.mjs';

const TO_REVIEW = new Set(['pending', 'unverified', 'needs_enrichment']);
const MAX_PER_RUN = 40;

export const selectForVerification = (rows, ids) => ids
  ? rows.filter(r => ids.includes(r.id))
  : rows.filter(r => TO_REVIEW.has(r.status) && !r.verification && !r.review_locked_at).slice(0, MAX_PER_RUN);

async function readPage(url) {
  try {
    const res = await safeFetch(url, { headers: browserHeaders(), signal: AbortSignal.timeout(15000) });
    const isHtml = /html/i.test(res.headers.get('content-type') || '');
    return { status: res.status, url: res.url || url, html: res.ok && isHtml ? (await readCapped(res, 1_000_000)).buf.toString('utf8') : '' };
  } catch {
    return { status: null, url, html: '' };
  }
}

const fetchFile = (url) => safeFetch(url, { headers: browserHeaders(), signal: AbortSignal.timeout(15000) });

function uploader(env) {
  const base = env.NEXT_PUBLIC_SUPABASE_URL;
  const key = env.SUPABASE_SERVICE_ROLE_KEY || env.SUPABASE_SERVICE_KEY;
  return async (name, buf, type) => {
    const res = await fetch(`${base}/storage/v1/object/directory-logos/${name}`, {
      method: 'POST', headers: { apikey: key, Authorization: `Bearer ${key}`, 'Content-Type': type, 'x-upsert': 'true' }, body: buf,
    });
    if (!res.ok) throw new Error(`upload failed: ${res.status}`);
    return `${base}/storage/v1/object/public/directory-logos/${name}`;
  };
}

async function main() {
  const dryRun = process.argv.includes('--dry-run');
  const idsArg = process.argv.find(a => a.startsWith('--ids='));
  const ids = idsArg ? idsArg.slice(6).split(',').map(Number).filter(Number.isFinite) : null;
  const env = loadEnv();
  if (!env.NEXT_PUBLIC_SUPABASE_URL || !(env.SUPABASE_SERVICE_ROLE_KEY || env.SUPABASE_SERVICE_KEY)) throw new Error('Missing Supabase env vars');
  setExcludeDomains(loadScannerConfig(join(process.cwd(), 'scanner_config.json')));
  const db = createDb(env);
  const hasColumn = await hasVerificationColumn(db);
  if (!hasColumn && !dryRun) {
    console.log('⚠ opportunities.verification is missing: apply supabase/migrations/20261219_opportunity_verification.sql. Nothing done.');
    return;
  }

  const select = `select=id,title,status,"Apply:",deadline_date,og_image_url,review_locked_at${hasColumn ? ',verification' : ''}`;
  const rows = await db.getAll('opportunities', select);
  const queue = selectForVerification(rows, ids);
  console.log(`\n🔎 Verifying ${queue.length} listing(s)${dryRun ? ' (DRY RUN)' : ''}`);
  const upload = uploader(env);
  const copy = (url) => dryRun ? Promise.resolve(null) : copyImage(url, { fetchFile, upload });

  let failed = 0;
  for (const row of queue) {
    try {
      const patch = await verifyRow(row, { rows, readPage, copyImage: copy, storageBase: env.NEXT_PUBLIC_SUPABASE_URL });
      const v = patch.verification;
      console.log(`  [${row.id}] ${String(row.title).slice(0, 50)} → page ${v.page.status ?? 'unreadable'}, ${v.eligibility.verdict}, deadline ${v.deadline.date ?? 'not found'}${v.duplicates.length ? `, duplicate? ${v.duplicates}` : ''}${patch.og_image_url ? ', image stored' : ''}`);
      if (dryRun) for (const q of [v.eligibility.quote, v.deadline.quote]) console.log(`        “${q ?? '—'}”`);
      // --ids may name a locked row; its proof is refreshed, its image is left as the human set it.
      if (row.review_locked_at) delete patch.og_image_url;
      if (!dryRun) await db.update('opportunities', row.id, patch);
    } catch (err) {
      failed++;
      console.log(`  ✗ [${row.id}] ${err.message.slice(0, 160)}`);
    }
  }
  if (failed) process.exitCode = 1;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  main().catch(err => { console.error('Fatal error:', err); process.exit(1); });
}
