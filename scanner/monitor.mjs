/**
 * FRA opportunity monitor job: queue-driven re-verification.
 *
 * Picks rows whose next_check_at is due (selectDue), re-reads the Apply page, and rolls the
 * registry forward: deadline shifts, closures, reopened cycles, health and next_check_at.
 * No fixed cap: runs until the time budget is spent.
 *
 * Usage:
 *   node scanner/monitor.mjs                          # live: updates Supabase, records scanner_runs
 *   node scanner/monitor.mjs --dry-run                # decisions are printed; nothing is written
 *   node scanner/monitor.mjs --ids=1,2,3              # only these rows (ignores next_check_at)
 *   node scanner/monitor.mjs --budget-minutes=20      # time budget (default 20)
 *
 * Needs .env.local (or process.env): NEXT_PUBLIC_SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY;
 * optional ANTHROPIC_API_KEY (falls back to regex extraction). Playwright is used for page reads.
 */
import { createHash } from 'node:crypto';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadScannerConfig } from './lib/config.mjs';
import { createDb, hasRegistryColumns, loadEnv, recordRun } from './lib/db.mjs';
import { addCycle, formatDeadlineDate, isExcludedDomain, looksBlocked, parseDeadlineToDate, regexExtractFields, sanitizeDeadlineText, setExcludeDomains } from './lib/extract.mjs';
import { computeHealth, isCheckableUrl, isMonitoredStatus, isPdfUrl, nextCheckAfterFailure, nextCheckAt, selectDue } from './lib/schedule.mjs';
import { classifyCandidate, makeAnthropicCaller } from './lib/classify.mjs';

const BROWSER_UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36';
const DAY = 86400000;
const REGISTRY_ONLY_COLUMNS = ['next_check_at', 'check_fail_count', 'health'];
const TRANSIENT_REASON = /(unreachable|source error)/i;   // the scanner's own connectivity flags
const isRealDl = (v) => v && v !== 'TBC' && v !== 'To be confirmed';

export function parseArgs(argv) {
  const idsArg = argv.find(a => a.startsWith('--ids='));
  const ids = idsArg ? idsArg.split('=')[1].split(',').map(s => parseInt(s, 10)).filter(Number.isFinite) : null;
  const bArg = argv.find(a => a.startsWith('--budget-minutes='));
  const b = bArg ? parseFloat(bArg.split('=')[1]) : NaN;
  return { dryRun: argv.includes('--dry-run'), ids, budgetMinutes: Number.isFinite(b) && b > 0 ? b : 20 };
}

function failure(opp, now) {
  const count = (Number.isFinite(opp.check_fail_count) ? opp.check_fail_count : 0) + 1;
  const patch = { check_fail_count: count, next_check_at: nextCheckAfterFailure(count, now) };
  // Health reflects connectivity only: our own transient flag must not mask 'unreachable' as 'needs_review'.
  const ownFlag = opp.review_reason && TRANSIENT_REASON.test(opp.review_reason);
  patch.health = computeHealth({ ...opp, ...patch, ...(ownFlag ? { review_reason: null } : {}) }, now);
  // Persistent failure: put the row in front of a human (never a locked row, never over a different reason).
  if (count >= 3 && opp.review_locked_at == null && (!opp.review_reason || ownFlag)) {
    patch.review_reason = `source unreachable (${count} attempts)`;
  }
  return { patch, outcome: 'failed' };
}

// Decide what a freshly read page means for the row. Mirrors the monolith's reverify branches.
function decide(opp, fields, now) {
  const todayStr = now.toISOString().slice(0, 10);
  const rawText = fields['Next Deadline'];
  const freshDate = parseDeadlineToDate(rawText, now);
  // Page-derived text goes to published rows: store a value built from the parsed date when we have one.
  const freshText = (freshDate && formatDeadlineDate(freshDate)) || sanitizeDeadlineText(rawText);
  const freshFuture = !!freshDate && freshDate >= todayStr;
  const isClosedState = opp.status === 'closed' || opp.status === 'expired';
  // Published (approved) and human-locked rows are not demoted on the noisy not-an-opp signal.
  const keep = opp.status === 'approved' || opp.review_locked_at != null;

  if (fields._isActualOpportunity === false && !keep) {
    return { kind: 'notopp', outcome: 'flagged', fields: { review_reason: 'page no longer looks like an opportunity' } };
  }
  if (isClosedState && freshFuture) {
    return {
      kind: 'reopen', outcome: 'reopened',
      fields: {
        'Next Deadline': freshText, deadline_date: freshDate, status: 'pending',
        cycle_history: addCycle(opp.cycle_history, freshDate, 'reopen', now),
        review_reason: 'cycle reopened — verify before publishing',
      },
    };
  }
  if (!isClosedState && isRealDl(freshText) && freshDate && !freshFuture) {
    return {
      kind: 'close', outcome: 'closed',
      fields: { 'Next Deadline': freshText, deadline_date: freshDate, status: 'closed', cycle_history: addCycle(opp.cycle_history, freshDate, 'closed', now) },
    };
  }
  if (!isClosedState && freshFuture && freshDate !== (opp.deadline_date || null)) {
    return {
      kind: 'shift', outcome: 'changed',
      fields: { 'Next Deadline': freshText, deadline_date: freshDate, cycle_history: addCycle(opp.cycle_history, freshDate, 'shift', now) },
    };
  }
  return { kind: 'none', outcome: 'unchanged', fields: {} };
}

/**
 * Re-verify one opportunity. Pure given the injected `fetchPage(url) -> { text }` (may throw).
 * Optional deps: `extractFields(text, url) -> fields` (default: regex), `isExcluded(url)`.
 * Returns { patch, outcome } where patch holds only columns to write.
 */
export async function processOpportunity(opp, { fetchPage, now = new Date(), extractFields, isExcluded } = {}) {
  const url = String(opp['Apply:'] || '').trim();
  const locked = opp.review_locked_at != null;

  if (isPdfUrl(url)) {
    return {
      outcome: 'flagged',
      patch: { review_reason: 'PDF source — cannot be checked automatically; verify by hand', health: 'needs_review', next_check_at: new Date(now.getTime() + 30 * DAY).toISOString() },
    };
  }
  if (!locked && isExcluded?.(url)) {
    return { outcome: 'flagged', patch: { status: 'rejected', review_reason: 'auto-rejected: excluded domain (false-positive source)' } };
  }

  let pageText;
  try {
    pageText = ((await fetchPage(url))?.text || '').replace(/\s+/g, ' ').trim().slice(0, 6000);
  } catch {
    return failure(opp, now);
  }
  if (looksBlocked(pageText)) return failure(opp, now);

  const hash = createHash('sha1').update(pageText.toLowerCase()).digest('hex');
  const base = { last_verified_at: now.toISOString(), check_fail_count: 0 };
  const finish = (fields, outcome, extra = {}) => {
    const patch = { ...base, ...extra, ...fields };
    const merged = { ...opp, ...patch };
    patch.next_check_at = nextCheckAt(merged, now);
    patch.health = computeHealth(merged, now);
    return { patch, outcome };
  };

  // A locked row is never overwritten: flag it for a human, keep it on a 30-day recheck.
  const lockedFlag = (kind) => ({
    outcome: 'flagged',
    patch: {
      review_reason: `page changed on a locked row — review manually (${kind})`,
      health: 'needs_review',
      next_check_at: new Date(now.getTime() + 30 * DAY).toISOString(),
    },
  });

  // Unchanged page: cheap freshness bump. A connectivity flag is now stale; other flags stay.
  // The stored deadline may still have passed since the last read: close the row (flag if locked).
  if (opp.content_hash && hash === opp.content_hash) {
    const isClosedState = opp.status === 'closed' || opp.status === 'expired';
    const passed = !isClosedState && isRealDl(opp['Next Deadline']) && opp.deadline_date && opp.deadline_date < now.toISOString().slice(0, 10);
    if (passed) {
      if (locked) return lockedFlag('close');
      return finish({ status: 'closed', cycle_history: addCycle(opp.cycle_history, opp.deadline_date, 'closed', now), ...(opp.review_reason && TRANSIENT_REASON.test(opp.review_reason) ? { review_reason: null } : {}) }, 'closed', { content_hash: hash });
    }
    const clear = !locked && opp.review_reason && TRANSIENT_REASON.test(opp.review_reason);
    return finish(clear ? { review_reason: null } : {}, 'unchanged', { content_hash: hash });
  }

  // Page changed (or first verification): re-extract the live state.
  let fields;
  try {
    fields = await (extractFields ? extractFields(pageText, url) : regexExtractFields(pageText));
  } catch {
    return failure(opp, now);   // no hash stored, so the page is re-extracted next time
  }
  const d = decide(opp, fields || {}, now);

  if (locked) {
    // Human-keep lock: never overwrite fields. A material change only raises a flag.
    if (d.kind === 'none') return finish({}, 'unchanged', { content_hash: hash });
    return lockedFlag(d.kind);
  }

  // A successful re-read heals the scanner's own connectivity flags only; other reasons stay.
  const heal = opp.review_reason && TRANSIENT_REASON.test(opp.review_reason);
  const out = { content_hash: hash, ...(heal ? { review_reason: null } : {}), ...d.fields };
  return finish(out, d.outcome);
}

// Run summary for scanner_runs. ok=false when any write failed, when the time budget expired with
// rows left, or when more than 50% of at least 5 processed pages failed (a likely outage or block).
export function summarizeRun(counts, { budgetExpired = false } = {}) {
  const skippedSources = [];
  let ok = true;
  if (counts.write_errors > 0) { ok = false; skippedSources.push(`${counts.write_errors} database write(s) failed`); }
  if (budgetExpired && counts.remaining > 0) { ok = false; skippedSources.push(`time budget expired: ${counts.remaining} row(s) left unchecked`); }
  if (counts.processed >= 5 && counts.failed / counts.processed > 0.5) {
    ok = false;
    skippedSources.push(`${counts.failed} of ${counts.processed} pages failed to load`);
  } else if (counts.failed > 0) {
    skippedSources.push(`${counts.failed} of ${counts.processed} pages failed to load`);
  }
  return { ok, skippedSources };
}

const NO_URL_REASON = 'no checkable URL — fix the Apply link';

// Monitored rows whose Apply URL is empty or not http(s) can never be selected by selectDue.
// Flag them for a human and push them out 30 days so they are not re-flagged every run.
// Locked and unlocked rows get the same minimal patch (health, review_reason, next_check_at).
export function planUncheckableFlags(rows, now = new Date()) {
  const nowMs = now.getTime();
  const plan = [];
  for (const r of rows) {
    if (!isMonitoredStatus(r.status) || isCheckableUrl(r['Apply:'])) continue;
    if (r.next_check_at != null) {
      const t = new Date(r.next_check_at).getTime();
      if (!Number.isNaN(t) && t > nowMs) continue;   // already flagged and parked
    }
    plan.push({ id: r.id, locked: r.review_locked_at != null, patch: {
      review_reason: NO_URL_REASON, health: 'needs_review', next_check_at: new Date(nowMs + 30 * DAY).toISOString(),
    } });
  }
  return plan;
}

// An idle pass (nothing due) is still a successful run: record it so report.mjs does not raise a false ALERT.
export async function finishIdleRun({ dryRun, registry, db, record = recordRun, startedAt, dueCount, extra = {} }) {
  if (dryRun || !registry) return false;
  const counts = { processed: 0, due: dueCount, unchanged: 0, changed: 0, reopened: 0, closed: 0, failed: 0, flagged: 0, write_errors: 0, remaining: 0, ...extra };
  await record(db, { job: 'monitor', startedAt, finishedAt: new Date().toISOString(), ok: true, counts, skippedSources: [] });
  return true;
}

// ─── CLI (only this part touches Supabase / Playwright) ───────────────────────────────────

function makePlaywrightFetch(context) {
  return async function fetchPage(url) {
    let page;
    try {
      page = await context.newPage();
      await page.goto(url, { waitUntil: 'commit', timeout: 15000 });
      await page.waitForTimeout(2500);
      const text = await page.evaluate(() => (document.body?.innerText || '').replace(/\s+/g, ' ').trim().slice(0, 6000));
      return { text };
    } finally {
      if (page) await page.close().catch(() => {});
    }
  };
}

function makeExtractor(apiKey) {
  if (!apiKey) return async (text) => regexExtractFields(text);
  const callClaude = makeAnthropicCaller(apiKey);
  return async (text, url) => {
    const { fields } = await classifyCandidate({ title: '', snippet: '', pageText: text, url }, { callClaude });
    // Model unavailable or unparseable: fall back to regex rather than recording an empty read.
    return fields && fields.description ? fields : regexExtractFields(text);
  };
}

async function main() {
  const { dryRun, ids, budgetMinutes } = parseArgs(process.argv.slice(2));
  const startedAt = new Date().toISOString();
  const env = loadEnv();
  if (!env.NEXT_PUBLIC_SUPABASE_URL || !(env.SUPABASE_SERVICE_ROLE_KEY || env.SUPABASE_SERVICE_KEY)) throw new Error('Missing Supabase env vars');
  setExcludeDomains(loadScannerConfig(join(process.cwd(), 'scanner_config.json')));
  const db = createDb(env);
  const registry = await hasRegistryColumns(db);

  console.log(`\n🔭 FRA Opportunity Monitor — ${startedAt.slice(0, 10)}`);
  console.log(`   Mode: ${dryRun ? 'DRY RUN (no writes)' : 'LIVE'}; budget ${budgetMinutes} min${ids ? `; ids ${ids.join(',')}` : ''}; registry columns: ${registry ? 'yes' : 'no'}; extractor: ${env.ANTHROPIC_API_KEY ? 'Claude' : 'regex only'}`);

  const select = 'select=id,title,status,"Apply:","Next Deadline",deadline_date,content_hash,last_verified_at,review_reason,review_locked_at,cycle_history'
    + (registry ? ',next_check_at,check_fail_count,health' : '');
  const rows = await db.getAll('opportunities', select);
  const now = new Date();
  let queue;
  if (ids) {
    queue = rows.filter(r => ids.includes(r.id));
  } else {
    queue = selectDue(rows, now, Infinity);
  }
  console.log(`   ${queue.length} row(s) to check of ${rows.length}.`);

  // Rows with no checkable URL never reach the queue: flag them for a human (registry only, not --ids).
  const flagCounts = { flagged_uncheckable: 0, write_errors: 0 };
  if (!ids && registry) {
    for (const { id, locked, patch } of planUncheckableFlags(rows, now)) {
      flagCounts.flagged_uncheckable++;
      console.log(`  [${id}] no checkable URL → ${JSON.stringify(patch)}`);
      if (dryRun) continue;
      try { await db.update('opportunities', id, patch, locked ? '' : 'review_locked_at=is.null'); }
      catch (err) { flagCounts.write_errors++; console.log(`    ✗ write failed: ${err.message.slice(0, 120)}`); }
    }
  }

  if (!queue.length) {
    try { await finishIdleRun({ dryRun, registry, db, startedAt, dueCount: 0, extra: { flagged_uncheckable: flagCounts.flagged_uncheckable, write_errors: flagCounts.write_errors } }); }
    catch (err) { console.log(`   ⚠ could not record scanner_runs: ${err.message.slice(0, 120)}`); }
    return;
  }

  let chromium;
  try { ({ chromium } = await import('playwright')); } catch { throw new Error('Playwright is not installed; cannot read pages'); }
  const browser = await chromium.launch({ headless: true });
  const context = await browser.newContext({ userAgent: BROWSER_UA, viewport: { width: 1920, height: 1080 } });
  const deps = { fetchPage: makePlaywrightFetch(context), extractFields: makeExtractor(env.ANTHROPIC_API_KEY), isExcluded: isExcludedDomain };

  const counts = { processed: 0, unchanged: 0, changed: 0, reopened: 0, closed: 0, failed: 0, flagged: 0, write_errors: flagCounts.write_errors, flagged_uncheckable: flagCounts.flagged_uncheckable };
  const deadline = Date.now() + budgetMinutes * 60000;
  let done = 0, budgetExpired = false;
  try {
    for (const opp of queue) {
      if (Date.now() >= deadline) { budgetExpired = true; console.log('   ⏱ Time budget spent; remaining rows stay queued.'); break; }
      done++;
      const { patch, outcome } = await processOpportunity(opp, { ...deps, now: new Date() });
      counts.processed++; counts[outcome]++;
      const shown = Object.fromEntries(Object.entries(patch).filter(([k]) => k !== 'cycle_history' && k !== 'content_hash'));
      console.log(`  [${opp.id}] ${String(opp.title).slice(0, 45)} → ${outcome} ${JSON.stringify(shown)}`);
      if (dryRun) continue;
      const toWrite = { ...patch };
      if (!registry) for (const c of REGISTRY_ONLY_COLUMNS) delete toWrite[c];
      // Unlocked rows are written only while still unlocked (a human may lock one mid-run).
      try { await db.update('opportunities', opp.id, toWrite, opp.review_locked_at == null ? 'review_locked_at=is.null' : ''); }
      catch (err) { counts.write_errors++; console.log(`    ✗ write failed: ${err.message.slice(0, 120)}`); }
    }
  } finally {
    await browser.close().catch(() => {});
  }
  counts.remaining = queue.length - done;
  console.log(`\n   Done: ${JSON.stringify(counts)}`);

  if (!dryRun && registry) {
    const { ok, skippedSources } = summarizeRun(counts, { budgetExpired });
    try { await recordRun(db, { job: 'monitor', startedAt, finishedAt: new Date().toISOString(), ok, counts, skippedSources }); }
    catch (err) { console.log(`   ⚠ could not record scanner_runs: ${err.message.slice(0, 120)}`); }
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  main().catch(err => { console.error('Fatal error:', err); process.exit(1); });
}
