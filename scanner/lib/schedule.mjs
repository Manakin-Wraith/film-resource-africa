// Pure scheduling and health logic for opportunity re-verification. No I/O: `now` is injected.
// Cadence mirrors verifyBucket() in scan_opportunities.mjs.

const DAY = 86400000;
const CLOSING_WINDOW_DAYS = 30;
const CLOSING_CADENCE_DAYS = 7;
const OPEN_CADENCE_DAYS = 30;
const ELIGIBLE_STATUSES = new Set(['approved', 'pending', 'closed', 'expired', 'unverified', 'needs_enrichment']);

const toMs = (v) => (v instanceof Date ? v.getTime() : new Date(v).getTime());

// Deadline is a YYYY-MM-DD string; interpret as UTC midnight (as verifyBucket does).
function deadlineMs(deadlineDate) {
  if (!deadlineDate) return null;
  const ms = new Date(deadlineDate + 'T00:00:00Z').getTime();
  return Number.isNaN(ms) ? null : ms;
}

// Closing soon: deadline is today or later (UTC date granularity) and within 30 days of now.
function isClosingSoon(deadlineDate, nowMs) {
  const dd = deadlineMs(deadlineDate);
  if (dd == null) return false;
  const startOfToday = Math.floor(nowMs / DAY) * DAY;
  return dd >= startOfToday && dd <= nowMs + CLOSING_WINDOW_DAYS * DAY;
}

function cadenceDays(opp, nowMs) {
  return isClosingSoon(opp.deadline_date, nowMs) ? CLOSING_CADENCE_DAYS : OPEN_CADENCE_DAYS;
}

// ISO timestamp of the next routine check: weekly when closing soon, otherwise monthly.
export function nextCheckAt(opp, now = new Date()) {
  const nowMs = toMs(now);
  return new Date(nowMs + cadenceDays(opp, nowMs) * DAY).toISOString();
}

// Exponential backoff after a failed check: 2^n days, capped at 14.
export function nextCheckAfterFailure(failCount, now = new Date()) {
  const n = Number.isFinite(failCount) && failCount > 0 ? failCount : 0;  // undefined/NaN/negative -> 0
  const days = Math.min(2 ** n, 14);
  return new Date(toMs(now) + days * DAY).toISOString();
}

// A URL is checkable when it is http(s). PDFs are included: the monitor flags them for manual review.
export function isPdfUrl(url) {
  return String(url || '').trim().split(/[?#]/)[0].toLowerCase().endsWith('.pdf');
}

export function isCheckableUrl(url) {
  const u = typeof url === 'string' ? url.trim() : '';
  if (!u || !/^https?:\/\//i.test(u)) return false;
  return true;
}

// Whether the monitor is expected to keep re-checking rows in this status.
export const isMonitoredStatus = (status) => ELIGIBLE_STATUSES.has(status);

// Rows due for re-verification: eligible status, checkable URL, and next_check_at null or <= now.
// Order: closing-soon first, then oldest last_verified_at (null counts as oldest).
export function selectDue(rows, now, limit) {
  const nowMs = toMs(now);
  const due = rows.filter((r) => {
    if (!isMonitoredStatus(r.status)) return false;
    if (!isCheckableUrl(r['Apply:'])) return false;
    if (r.next_check_at == null) return true;
    const t = toMs(r.next_check_at);
    return Number.isNaN(t) || t <= nowMs;   // unparseable timestamp = due, so the row can't get stuck
  });
  const lastV = (r) => (r.last_verified_at ? toMs(r.last_verified_at) : -Infinity);
  due.sort((a, b) => {
    const ca = isClosingSoon(a.deadline_date, nowMs) ? 0 : 1;
    const cb = isClosingSoon(b.deadline_date, nowMs) ? 0 : 1;
    if (ca !== cb) return ca - cb;
    return lastV(a) - lastV(b);
  });
  return due.slice(0, limit);
}

// Health: needs_review > unreachable > stale > ok.
export function computeHealth(opp, now = new Date()) {
  if (opp.review_reason) return 'needs_review';
  if ((opp.check_fail_count || 0) >= 3) return 'unreachable';
  if (!opp.last_verified_at) return 'stale';
  const nowMs = toMs(now);
  const ageDays = (nowMs - toMs(opp.last_verified_at)) / DAY;
  if (Number.isNaN(ageDays)) return 'stale';   // unparseable last_verified_at: never 'ok', needs a fresh check
  if (ageDays > 2 * cadenceDays(opp, nowMs)) return 'stale';
  return 'ok';
}
