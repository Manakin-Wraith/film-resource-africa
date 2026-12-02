// Pure health-report logic: summarise the registry + scanner_runs, render the admin email. No I/O.

const HOUR = 3600000;
const DAY = 86400000;
export const JOBS = ['discover', 'monitor'];
export const MISSING_AFTER_HOURS = 48;
// SLA: an entry is overdue once next_check_at is more than this many days in the past
// (the monitor runs every 6h, so 2 days means several missed passes). A null next_check_at on a live row counts too.
export const OVERDUE_DAYS = 2;
const WEEK_DAYS = 7;
import { isCheckableUrl, isMonitoredStatus } from './schedule.mjs';

const ms = (v) => (v instanceof Date ? v.getTime() : new Date(v).getTime());
const tally = (rows, key) => rows.reduce((acc, r) => { const k = r[key] || 'unknown'; acc[k] = (acc[k] || 0) + 1; return acc; }, {});
const cycleSince = (row, source, sinceMs) =>
  (Array.isArray(row.cycle_history) ? row.cycle_history : []).some(c => c && c.source === source && ms(c.recorded_at) >= sinceMs);

export function buildHealthSummary({ opportunities = [], runs = [], now = new Date() }) {
  const nowMs = ms(now);
  const weekAgo = nowMs - WEEK_DAYS * DAY;
  const opps = opportunities || [];

  const overdue = opps.filter(o => isMonitoredStatus(o.status)
    && isCheckableUrl(o['Apply:'])   // uncheckable rows are never selected by selectDue; the monitor flags them for a human instead
    && (o.next_check_at == null || ms(o.next_check_at) < nowMs - OVERDUE_DAYS * DAY));
  const newThisWeek = opps.filter(o => o.created_at && ms(o.created_at) >= weekAgo);
  const reopened = opps.filter(o => cycleSince(o, 'reopen', weekAgo));
  const closedThisWeek = opps.filter(o => cycleSince(o, 'closed', weekAgo));

  const allRuns = runs || [];
  const startedMs = (r) => ms(r.started_at);
  const lastRunByJob = {};
  const latestRunByJob = {};
  const jobsMissing = [];
  for (const job of JOBS) {
    const jobRuns = allRuns.filter(r => r.job === job).sort((a, b) => startedMs(b) - startedMs(a));
    latestRunByJob[job] = jobRuns[0] || null;
    // Only ok=true counts as successful.
    const lastOk = jobRuns.find(r => r.ok === true) || null;
    lastRunByJob[job] = lastOk;
    if (!lastOk || startedMs(lastOk) < nowMs - MISSING_AFTER_HOURS * HOUR) jobsMissing.push(job);
  }

  const recent = allRuns.filter(r => startedMs(r) >= weekAgo);
  const failedRuns = recent.filter(r => r.ok === false);
  const skipMap = new Map();
  for (const r of recent) {
    for (const s of Array.isArray(r.skipped_sources) ? r.skipped_sources : []) {
      const source = typeof s === 'string' ? s : JSON.stringify(s);
      const e = skipMap.get(source) || { source, runs: 0, jobs: new Set() };
      e.runs++; e.jobs.add(r.job);
      skipMap.set(source, e);
    }
  }
  // Parked sources (deliberately off, e.g. Gmail via config) are informational: they never count as degraded.
  const parkedSources = [...new Set(recent.flatMap(r => Array.isArray(r.counts?.parked_sources) ? r.counts.parked_sources.map(String) : []))].sort();
  // Latest recorded Brave quota (discover runs stamp counts.web_search_quota_remaining when Brave sends the headers).
  const quotaRun = allRuns.filter(r => r.job === 'discover' && Number.isFinite(r.counts?.web_search_quota_remaining)).sort((a, b) => startedMs(b) - startedMs(a))[0];
  const webSearchQuota = quotaRun ? { remaining: quotaRun.counts.web_search_quota_remaining, at: quotaRun.started_at } : null;
  // Latest monitor run's fetch-failure picture (kinds and blocked hostnames), for the 'Fetch failures' section.
  const fk = latestRunByJob.monitor?.counts?.failure_kinds;
  const fetchFailures = fk && Object.values(fk).some(n => n > 0)
    ? { kinds: fk, blockedDomains: latestRunByJob.monitor.counts.blocked_domains || {}, at: latestRunByJob.monitor.started_at }
    : null;
  const skippedSources = [...skipMap.values()].map(e => ({ source: e.source, runs: e.runs, jobs: [...e.jobs].sort() }));

  return {
    now: new Date(nowMs).toISOString(),
    total: opps.length,
    byHealth: tally(opps, 'health'),
    byFocus: tally(opps, 'focus'),
    overdue, newThisWeek, reopened, closedThisWeek,
    lastRunByJob, latestRunByJob, jobsMissing, failedRuns, skippedSources, parkedSources, webSearchQuota, fetchFailures,
  };
}

export const isDegraded = (s) =>
  s.jobsMissing.length > 0 || s.failedRuns.length > 0 || s.skippedSources.length > 0 || s.overdue.length > 0;

const esc = (v) => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const LIST_CAP = 25;

function countsTable(title, counts) {
  const rows = Object.entries(counts).sort((a, b) => b[1] - a[1])
    .map(([k, n]) => `<tr><td style="padding:2px 14px 2px 0;">${esc(k)}</td><td><b>${n}</b></td></tr>`).join('');
  return `<h3 style="margin:18px 0 6px;">${esc(title)}</h3><table>${rows || '<tr><td>none</td></tr>'}</table>`;
}

function rowList(title, rows) {
  const items = rows.slice(0, LIST_CAP).map(r =>
    `<li>${esc(r.title || `#${r.id}`)} <span style="color:#888;">(id ${esc(r.id)}${r.next_check_at ? `, due ${esc(String(r.next_check_at).slice(0, 10))}` : ''})</span></li>`).join('');
  const more = rows.length > LIST_CAP ? `<li>...and ${rows.length - LIST_CAP} more</li>` : '';
  return `<h3 style="margin:18px 0 6px;">${esc(title)} (${rows.length})</h3>${rows.length ? `<ul>${items}${more}</ul>` : '<p style="color:#888;">none</p>'}`;
}

export function renderHealthEmail(s) {
  const date = s.now.slice(0, 10);
  const status = s.jobsMissing.length ? 'ALERT' : isDegraded(s) ? 'DEGRADED' : null;
  const subject = `FRA Registry Health${status ? ` ${status}` : ''} — ${date}`;

  const alerts = [];
  for (const j of s.jobsMissing) alerts.push(`No successful <b>${esc(j)}</b> run in the last ${MISSING_AFTER_HOURS}h.`);
  if (s.failedRuns.length) alerts.push(`${s.failedRuns.length} run(s) in the last 7 days finished not ok (${esc([...new Set(s.failedRuns.map(r => r.job))].join(', '))}).`);
  if (s.overdue.length) alerts.push(`${s.overdue.length} entr${s.overdue.length === 1 ? 'y is' : 'ies are'} overdue (next check more than ${OVERDUE_DAYS} days past).`);
  if (s.skippedSources.length) alerts.push(`${s.skippedSources.length} source(s) were skipped, so coverage is incomplete.`);
  const banner = alerts.length
    ? `<div style="background:#fdecea;border-left:4px solid #c0392b;padding:10px 14px;margin:12px 0;"><b>Pipeline needs attention</b><ul style="margin:6px 0 0;">${alerts.map(a => `<li>${a}</li>`).join('')}</ul></div>`
    : `<div style="background:#eaf6ec;border-left:4px solid #2e8b57;padding:10px 14px;margin:12px 0;">Both jobs ran successfully within ${MISSING_AFTER_HOURS}h; no skipped sources or overdue entries.</div>`;

  const runs = JOBS.map(j => {
    const ok = s.lastRunByJob[j]; const latest = s.latestRunByJob[j];
    const okTxt = ok ? esc(ok.started_at) : '<b>never (no successful run on record)</b>';
    const latestTxt = latest && latest.ok !== true ? ` — latest run ${esc(latest.started_at)} was <b>not ok</b>` : '';
    return `<li><b>${esc(j)}</b>: last successful ${okTxt}${latestTxt}</li>`;
  }).join('');

  const skipped = s.skippedSources.length
    ? `<ul>${s.skippedSources.map(x => `<li>${esc(x.source)} <span style="color:#888;">(${x.runs} run${x.runs === 1 ? '' : 's'}: ${esc(x.jobs.join(', '))})</span></li>`).join('')}</ul>`
    : '<p style="color:#888;">none in the last 7 days</p>';

  const parked = (s.parkedSources || []).length
    ? `<h3 style="margin:18px 0 6px;">Parked sources</h3><p style="color:#555;">${esc(s.parkedSources.join(', '))}: deliberately switched off in scanner_config.json (informational, not a failure).</p>`
    : '';

  let fetchFail = '';
  if (s.fetchFailures) {
    const kinds = Object.entries(s.fetchFailures.kinds).filter(([, n]) => n > 0).sort((a, b) => b[1] - a[1]);
    const domains = Object.entries(s.fetchFailures.blockedDomains || {}).sort((a, b) => b[1] - a[1]).slice(0, 15);
    const blocked = s.fetchFailures.kinds.blocked || 0;
    fetchFail = `<h3 style="margin:18px 0 6px;">Fetch failures (latest monitor run)</h3><table>${kinds.map(([k, n]) => `<tr><td style="padding:2px 14px 2px 0;">${esc(k)}</td><td><b>${esc(n)}</b></td></tr>`).join('')}</table>`
      + (blocked ? `<p style="color:#555;">${esc(blocked)} row(s) were blocked by their site: we can't verify them from this network, so each one needs a different fetch route. They are not marked unreachable.</p>` : '')
      + (domains.length ? `<ul>${domains.map(([h, n]) => `<li>${esc(h)} <span style="color:#888;">(${esc(n)})</span></li>`).join('')}</ul>` : '');
  }

  const quota = s.webSearchQuota
    ? `<h3 style="margin:18px 0 6px;">Web search quota</h3><p style="color:#555;">Brave Search requests remaining: <b>${esc(s.webSearchQuota.remaining)}</b> (as of the run at ${esc(s.webSearchQuota.at)}).</p>`
    : '';

  const html = `<div style="font-family:sans-serif;max-width:640px;margin:auto;padding:20px;">
<h2 style="margin:0;">Opportunity registry health</h2><p style="color:#888;margin:4px 0;">${esc(date)} · ${s.total} entries</p>
${banner}
<h3 style="margin:18px 0 6px;">Last successful run per job</h3><ul>${runs}</ul>
<h3 style="margin:18px 0 6px;">Skipped sources (last 7 days)</h3>${skipped}
${parked}
${fetchFail}
${quota}
${countsTable('By health', s.byHealth)}${countsTable('By focus', s.byFocus)}
${rowList(`Overdue (next check > ${OVERDUE_DAYS} days past)`, s.overdue)}
${rowList('New this week', s.newThisWeek)}${rowList('Reopened this week', s.reopened)}${rowList('Closed this week', s.closedThisWeek)}
</div>`;
  return { subject, html };
}
