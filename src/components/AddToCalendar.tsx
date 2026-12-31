'use client';

import { CalendarPlus, Download } from 'lucide-react';
import { trackAddToCalendar } from '@/lib/analytics';

/**
 * "Add to calendar" buttons for a listing's deadline: a prefilled Google
 * Calendar event (opens the Google Calendar app on phones) and an .ics file
 * for Apple Calendar and Outlook.
 */
export default function AddToCalendar({ googleUrl, icsUrl, slug }: { googleUrl: string; icsUrl: string; slug: string }) {
  const base =
    'inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg border border-line text-sm font-semibold text-foreground hover:border-line-mid transition-colors min-h-[44px]';

  return (
    <div className="flex flex-col sm:flex-row gap-2">
      <a
        href={googleUrl}
        target="_blank"
        rel="noopener noreferrer"
        onClick={() => trackAddToCalendar('google', slug)}
        className={base}
        style={{ background: 'var(--surface)' }}
      >
        <CalendarPlus size={15} aria-hidden /> Google Calendar
      </a>
      <a
        href={icsUrl}
        download
        onClick={() => trackAddToCalendar('ics', slug)}
        className={base}
        style={{ background: 'var(--surface)' }}
      >
        <Download size={15} aria-hidden /> Apple or Outlook (.ics)
      </a>
    </div>
  );
}
