'use client';

import Image from 'next/image';
import { CalendarDays, Mail } from 'lucide-react';
import { trackAddToCalendar } from '@/lib/analytics';

/**
 * "Add to calendar" buttons for a listing's deadline, shown under the headline:
 * a prefilled Google Calendar event (opens the Google Calendar app on phones)
 * and an .ics file for Apple Calendar and Outlook.
 *
 * The Google Calendar icon is Google's own artwork, used unaltered from the
 * Google Workspace logo pack. Apple does not license its Calendar app icon for
 * third-party buttons, so the Apple button uses its name with a generic icon.
 */
export default function AddToCalendar({ googleUrl, icsUrl, slug }: { googleUrl: string; icsUrl: string; slug: string }) {
  const base =
    'inline-flex items-center gap-2 px-3 py-2 rounded-lg border border-line text-[13px] font-semibold text-foreground hover:border-line-mid transition-colors min-h-[40px]';

  return (
    <div className="flex flex-wrap items-center gap-2">
      <span className="text-[11px] font-bold uppercase tracking-widest mr-1" style={{ color: 'var(--foreground-tertiary)' }}>
        Add deadline to
      </span>
      <a
        href={googleUrl}
        target="_blank"
        rel="noopener noreferrer"
        onClick={() => trackAddToCalendar('google', slug)}
        className={base}
        style={{ background: 'var(--surface)' }}
      >
        <Image src="/brand/google-calendar.png" alt="" width={18} height={18} aria-hidden /> Google Calendar
      </a>
      <a
        href={icsUrl}
        download
        onClick={() => trackAddToCalendar('apple', slug)}
        className={base}
        style={{ background: 'var(--surface)' }}
      >
        <CalendarDays size={16} aria-hidden /> Apple Calendar
      </a>
      <a
        href={icsUrl}
        download
        onClick={() => trackAddToCalendar('outlook', slug)}
        className={base}
        style={{ background: 'var(--surface)' }}
      >
        <Mail size={16} aria-hidden /> Outlook
      </a>
    </div>
  );
}
