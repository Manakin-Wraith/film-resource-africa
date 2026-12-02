// Weekly registry health report, emailed to the admin address.
//
//   node scanner/report.mjs --dry-run     # prints the report; sends nothing, writes nothing
//   node scanner/report.mjs               # sends via Resend (needs RESEND_API_KEY)
//
// Read-only on Supabase. No scanner_runs row is written for the report itself.

import { fileURLToPath } from 'node:url';
import { createDb, loadEnv } from './lib/db.mjs';
import { buildHealthSummary, renderHealthEmail } from './lib/health.mjs';

// Same sender and admin address as the scanner's admin email (scan_opportunities.mjs).
export const FROM = 'Film Resource Africa <hello@film-resource-africa.com>';
export const TO = ['hello@film-resource-africa.com'];

export async function sendEmail(env, { subject, html }, fetchImpl = fetch) {
  if (!env.RESEND_API_KEY) throw new Error('RESEND_API_KEY is not set');
  const res = await fetchImpl('https://api.resend.com/emails', {
    method: 'POST',
    headers: { Authorization: `Bearer ${env.RESEND_API_KEY}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ from: FROM, to: TO, subject, html }),
  });
  if (!res.ok) throw new Error(`Resend failed: ${res.status} ${await res.text()}`);
}

async function main() {
  const dryRun = process.argv.slice(2).includes('--dry-run');
  const env = loadEnv();
  if (!env.NEXT_PUBLIC_SUPABASE_URL || !(env.SUPABASE_SERVICE_ROLE_KEY || env.SUPABASE_SERVICE_KEY)) throw new Error('Missing Supabase env vars');
  const db = createDb(env);
  const now = new Date();

  // Failures to read are fatal: a report built from partial data would look healthier than it is.
  const opportunities = await db.getAll('opportunities', 'select=id,title,status,"Apply:",health,focus,next_check_at,created_at,cycle_history');
  const since = new Date(now.getTime() - 30 * 86400000).toISOString();
  const runs = await db.get('scanner_runs', `select=job,started_at,finished_at,ok,counts,skipped_sources&started_at=gte.${since}&order=started_at.desc&limit=1000`);

  const summary = buildHealthSummary({ opportunities, runs, now });
  const email = renderHealthEmail(summary);
  console.log(`\nFRA registry health — ${summary.now.slice(0, 10)}  [${dryRun ? 'DRY RUN' : 'LIVE'}]`);
  console.log(`Subject: ${email.subject}`);
  console.log(`Entries: ${summary.total}  byHealth=${JSON.stringify(summary.byHealth)}  byFocus=${JSON.stringify(summary.byFocus)}`);
  console.log(`Overdue: ${summary.overdue.length}  New: ${summary.newThisWeek.length}  Reopened: ${summary.reopened.length}  Closed: ${summary.closedThisWeek.length}`);
  console.log(`jobsMissing: ${JSON.stringify(summary.jobsMissing)}  failedRuns: ${summary.failedRuns.length}  skippedSources: ${JSON.stringify(summary.skippedSources)}  parkedSources: ${JSON.stringify(summary.parkedSources)}`);
  if (summary.fetchFailures) console.log(`Fetch failures (latest monitor run): ${JSON.stringify(summary.fetchFailures.kinds)}  blockedDomains: ${Object.keys(summary.fetchFailures.blockedDomains).length}`);
  for (const j of Object.keys(summary.lastRunByJob)) console.log(`Last successful ${j}: ${summary.lastRunByJob[j]?.started_at ?? 'none'}`);

  if (dryRun) { console.log('\nDry run: no email sent.'); return; }
  await sendEmail(env, email);
  console.log('\nHealth report email sent.');
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  main().catch(err => { console.error('Fatal error:', err); process.exit(1); });
}
