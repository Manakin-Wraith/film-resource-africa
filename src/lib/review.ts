// Rules for the admin review queue. Pure (no I/O, `now` is injected), shared by the server actions and the UI.
import { nextCheckAt, normalizeApplyUrl } from '../../scanner/lib/schedule.mjs';

export const DESTINATIONS = [
  ['directory_funds', 'Funds'],
  ['directory_grants', 'Grants'],
  ['directory_festivals', 'Festivals'],
  ['directory_labs_fellowships', 'Labs & Fellowships'],
  ['directory_markets_pitching', 'Markets & Pitching'],
  ['directory_ai', 'AI'],
  ['directory_calls', 'Calls'],
  ['review_festival_prize', 'Festival prize (held back from the directory)'],
  ['members_opportunities', 'Members only'],
  ['omit', 'Publish, but not in the directory'],
] as const;

export type Destination = (typeof DESTINATIONS)[number][0];
export type ReviewChoice = { directory_destination: string; deadline_date: string };
type Row = { title?: string; 'Apply:'?: string; 'Next Deadline'?: string; deadline_date?: string | null };

const DAY = 86400000;
const CLOSING_SOON_DAYS = 30;

export function reviewTab(status?: string): 'live' | 'review' | 'archive' {
  if (status === 'approved') return 'live';
  return status === 'pending' || status === 'unverified' || status === 'needs_enrichment' ? 'review' : 'archive';
}

// The link a reviewer can open: http(s) only, because scraped values must never become javascript: links.
export function applyHref(raw?: string): string | null {
  const url = normalizeApplyUrl(raw ?? '');
  return url && URL.canParse(url) ? url : null;
}

const isValidDate = (d: string) =>
  /^\d{4}-\d{2}-\d{2}$/.test(d) && !Number.isNaN(Date.parse(d)) && new Date(d).toISOString().startsWith(d);

export function approvalProblems(row: Row, choice: ReviewChoice, now: Date): string[] {
  const problems: string[] = [];
  const date = choice.deadline_date;
  if (!row.title?.trim()) problems.push('Add a title.');
  if (!applyHref(row['Apply:'])) problems.push('Add a working apply link.');
  if (!DESTINATIONS.some(([key]) => key === choice.directory_destination)) problems.push('Choose a category.');
  if (date && !isValidDate(date)) problems.push('The deadline is not a valid date.');
  else if (date && date < now.toISOString().slice(0, 10)) problems.push('The deadline has passed.');
  else if (!date && !row['Next Deadline']?.trim()) problems.push('Set a deadline date, or write one (for example "Rolling").');
  return problems;
}

export function approvalPatch(row: Row, choice: ReviewChoice, now: Date) {
  const date = choice.deadline_date || null;
  const closingSoon = !!date && Date.parse(date) <= now.getTime() + CLOSING_SOON_DAYS * DAY;
  const written = date && date !== row.deadline_date
    ? new Date(date).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' })
    : null;
  return {
    status: 'approved' as const,
    directory_destination: choice.directory_destination as Destination,
    deadline_date: date,
    ...(written ? { 'Next Deadline': written } : {}),
    application_status: closingSoon ? ('closing_soon' as const) : ('open' as const),
    review_reason: null,
    review_locked_at: now.toISOString(),
    last_verified_at: now.toISOString(),
    check_fail_count: 0,
    health: 'ok',
    next_check_at: nextCheckAt({ deadline_date: date }, now),
  };
}

export function rejectionPatch(reason: string, now: Date) {
  const why = reason.trim();
  return {
    status: 'rejected' as const,
    review_reason: `rejected ${now.toISOString().slice(0, 10)}${why ? `: ${why}` : ''}`.slice(0, 160),
    review_locked_at: now.toISOString(),
  };
}

export type Verification = {
  checked_at: string;
  page: { url: string | null; status: number | null; official: boolean };
  eligibility: { verdict: 'africa' | 'worldwide' | 'excluded' | 'unknown'; quote: string | null };
  deadline: { quote: string | null; date: string | null; matches: boolean | null };
  duplicates: number[];
};

export const VERDICTS: Record<Verification['eligibility']['verdict'], string> = {
  africa: 'Africans can apply',
  worldwide: 'Open worldwide',
  excluded: 'Looks closed to Africans',
  unknown: 'Eligibility: needs your check',
};

export function suggestedDate(row: { deadline_date?: string | null; verification?: { deadline: { date: string | null } } | null }, now: Date): string {
  if (row.deadline_date) return row.deadline_date;
  const found = row.verification?.deadline.date;
  return found && found >= now.toISOString().slice(0, 10) ? found : '';
}

// Submit forms are public endpoints, so only the fields the form sends are kept. Anything else is set by us.
const SUBMITTABLE = [
  'title', 'For Films or Series?', 'What Is It?', 'Who Can Apply / Eligibility', 'What Do You Get If Selected?',
  'What to Submit', 'Cost', 'Next Deadline', 'Apply:', 'Strongest Submission Tips', 'CALENDAR REMINDER:', 'logo',
];

export function publicFields<T extends object>(form: T): T {
  return Object.fromEntries(Object.entries(form).filter(([key]) => SUBMITTABLE.includes(key))) as T;
}
