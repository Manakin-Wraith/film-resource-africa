/**
 * Calendar helpers for opportunity deadlines.
 *
 * A deadline becomes an all-day event on `deadline_date` (the table stores a
 * date with no time), with the written deadline — which often carries the exact
 * closing time and time zone — in the event notes. Used for the "Add to
 * Google Calendar" link and the downloadable .ics file.
 *
 * Pure functions only: safe to import from server and client components.
 */

export const SITE_URL = 'https://film-resource-africa.com';

export interface DeadlineEvent {
  uid: string;
  title: string;
  /** YYYY-MM-DD, the deadline day */
  date: string;
  details: string;
  url: string;
}

interface DeadlineSource {
  id: number;
  slug: string;
  title: string;
  deadline_date?: string | null;
  'Next Deadline'?: string | null;
  'What Is It?'?: string | null;
}

const ENTITIES: Record<string, string> = {
  '&amp;': '&', '&lt;': '<', '&gt;': '>', '&quot;': '"', '&#39;': "'", '&apos;': "'", '&nbsp;': ' ',
};

/** Plain text for calendar notes: no HTML, entities, markdown marks or extra spaces. */
function plain(text: string | null | undefined): string {
  return (text || '')
    .replace(/<[^>]*>/g, ' ')
    .replace(/&(amp|lt|gt|quot|#39|apos|nbsp);/g, (m) => ENTITIES[m] ?? m)
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)))
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/[#*_`>]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function shorten(text: string, max: number): string {
  return text.length > max ? `${text.slice(0, max - 1).trimEnd()}…` : text;
}

/** The deadline day as YYYY-MM-DD, or null when the listing has no usable date. */
export function deadlineDay(deadlineDate: string | null | undefined): string | null {
  if (!deadlineDate) return null;
  const day = deadlineDate.slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return null;
  const d = new Date(`${day}T00:00:00Z`);
  if (isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== day) return null;
  return day;
}

/** Build the calendar event for a listing's deadline, or null when it has no date. */
export function buildDeadlineEvent(opp: DeadlineSource): DeadlineEvent | null {
  const date = deadlineDay(opp.deadline_date);
  if (!date) return null;

  const title = plain(opp.title);
  const url = `${SITE_URL}/opportunities/${opp.slug}`;
  const written = plain(opp['Next Deadline']);
  const about = shorten(plain(opp['What Is It?']), 280);

  const lines = [
    written ? `Deadline: ${written}` : null,
    about || null,
    `Full details and how to apply: ${url}`,
    'Always check the official page before applying, as dates can change.',
    'From Film Resource Africa',
  ].filter(Boolean);

  return {
    uid: `opportunity-${opp.id}-deadline@film-resource-africa.com`,
    title: `Deadline: ${title}`,
    date,
    details: lines.join('\n\n'),
    url,
  };
}

/** YYYYMMDD for a date, optionally shifted by whole days (UTC, no DST drift). */
function compact(date: string, addDays = 0): string {
  const [y, m, d] = date.split('-').map(Number);
  const shifted = new Date(Date.UTC(y, m - 1, d + addDays));
  return shifted.toISOString().slice(0, 10).replace(/-/g, '');
}

/** Google Calendar "create event" link, prefilled; all-day (the end date is exclusive). */
export function googleCalendarUrl(event: DeadlineEvent): string {
  const params = new URLSearchParams({
    action: 'TEMPLATE',
    text: event.title,
    dates: `${compact(event.date)}/${compact(event.date, 1)}`,
    details: event.details,
  });
  return `https://calendar.google.com/calendar/render?${params.toString()}`;
}

/** Escape a TEXT value per RFC 5545 §3.3.11. */
function icsText(value: string): string {
  return value
    .replace(/\\/g, '\\\\')
    .replace(/;/g, '\\;')
    .replace(/,/g, '\\,')
    .replace(/\r?\n/g, '\\n');
}

/** Fold a content line at 75 octets (RFC 5545 §3.1), never splitting a UTF-8 character. */
function fold(line: string): string {
  const encoder = new TextEncoder();
  const parts: string[] = [];
  let current = '';
  let size = 0;
  let limit = 75;
  for (const ch of line) {
    const bytes = encoder.encode(ch).length;
    if (size + bytes > limit) {
      parts.push(current);
      current = '';
      size = 0;
      limit = 74; // continuation lines start with a space
    }
    current += ch;
    size += bytes;
  }
  parts.push(current);
  return parts.join('\r\n ');
}

/**
 * A one-event .ics file. Alerts at 09:00 seven days before and the day
 * before (Apple Calendar and Outlook honour these; Google ignores them).
 */
export function buildIcs(event: DeadlineEvent, now: Date = new Date()): string {
  const stamp = now.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Film Resource Africa//Deadlines//EN',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    'BEGIN:VEVENT',
    `UID:${event.uid}`,
    `DTSTAMP:${stamp}`,
    `DTSTART;VALUE=DATE:${compact(event.date)}`,
    `DTEND;VALUE=DATE:${compact(event.date, 1)}`,
    `SUMMARY:${icsText(event.title)}`,
    `DESCRIPTION:${icsText(event.details)}`,
    `URL:${event.url}`,
    'TRANSP:TRANSPARENT',
    'BEGIN:VALARM',
    'ACTION:DISPLAY',
    `DESCRIPTION:${icsText(`One week left to apply: ${event.title.replace(/^Deadline: /, '')}`)}`,
    'TRIGGER:-P6DT15H',
    'END:VALARM',
    'BEGIN:VALARM',
    'ACTION:DISPLAY',
    `DESCRIPTION:${icsText(`Closes tomorrow: ${event.title.replace(/^Deadline: /, '')}`)}`,
    'TRIGGER:-PT15H',
    'END:VALARM',
    'END:VEVENT',
    'END:VCALENDAR',
  ];
  return lines.map(fold).join('\r\n') + '\r\n';
}
