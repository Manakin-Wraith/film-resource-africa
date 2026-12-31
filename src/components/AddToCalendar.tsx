'use client';

import Image from 'next/image';
import { CalendarDays, Mail } from 'lucide-react';
import type { ReactNode } from 'react';
import { trackAddToCalendar } from '@/lib/analytics';

/**
 * "Add to calendar" buttons for a listing's deadline, shown under the headline:
 * a prefilled Google Calendar event (opens the Google Calendar app on phones)
 * and an .ics file for Apple Calendar and Outlook.
 *
 * Phones: the label sits on its own line and the three buttons share one even
 * row, each with its icon above a short name. From the sm breakpoint up they
 * sit inline after the label with full names.
 *
 * The Google Calendar icon is Google's own artwork, used unaltered from the
 * Google Workspace logo pack. Apple does not license its Calendar app icon for
 * third-party buttons, so the Apple button uses its name with a generic icon.
 */
export default function AddToCalendar({ googleUrl, icsUrl, slug }: { googleUrl: string; icsUrl: string; slug: string }) {
  // Lift on hover: the button rises 2px with a soft warm shadow. Tailwind 4 only
  // applies hover: on devices that can hover, so phones get the same lift from
  // active: while the button is pressed. The rise is skipped for people who ask
  // for reduced motion; the shadow and border still change.
  const lift =
    'transition-[translate,box-shadow,border-color] duration-150 ease-out ' +
    'hover:border-line-mid hover:shadow-[0_6px_14px_-6px_rgba(31,24,19,0.28)] motion-safe:hover:-translate-y-0.5 ' +
    'active:border-line-mid active:shadow-[0_6px_14px_-6px_rgba(31,24,19,0.28)] motion-safe:active:-translate-y-0.5';

  const base =
    'flex flex-col sm:flex-row items-center justify-center gap-1 sm:gap-2 px-2 sm:px-3 py-2 min-h-[56px] sm:min-h-[44px] rounded-lg border border-line text-[13px] font-semibold text-foreground leading-tight text-center ' +
    lift;

  const label = (short: string, full: string): ReactNode => (
    <>
      <span className="sm:hidden">{short}</span>
      <span className="hidden sm:inline">{full}</span>
    </>
  );

  return (
    <div className="grid grid-cols-3 gap-2 sm:flex sm:flex-wrap sm:items-center">
      <span
        className="col-span-3 sm:mr-1 text-[11px] font-bold uppercase tracking-widest"
        style={{ color: 'var(--foreground-tertiary)' }}
      >
        Add deadline to
      </span>
      <a
        href={googleUrl}
        target="_blank"
        rel="noopener noreferrer"
        aria-label="Add deadline to Google Calendar"
        onClick={() => trackAddToCalendar('google', slug)}
        className={base}
        style={{ background: 'var(--surface)' }}
      >
        <Image src="/brand/google-calendar.png" alt="" width={20} height={20} aria-hidden />
        {label('Google', 'Google Calendar')}
      </a>
      <a
        href={icsUrl}
        download
        aria-label="Add deadline to Apple Calendar"
        onClick={() => trackAddToCalendar('apple', slug)}
        className={base}
        style={{ background: 'var(--surface)' }}
      >
        <CalendarDays size={18} aria-hidden />
        {label('Apple', 'Apple Calendar')}
      </a>
      <a
        href={icsUrl}
        download
        aria-label="Add deadline to Outlook"
        onClick={() => trackAddToCalendar('outlook', slug)}
        className={base}
        style={{ background: 'var(--surface)' }}
      >
        <Mail size={18} aria-hidden />
        {label('Outlook', 'Outlook')}
      </a>
    </div>
  );
}
