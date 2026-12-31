# Add to calendar

**Shipped:** 31 December 2026 (commits 20f1fe2, 7bd5d6d, c89d2dd on `main`).
**Plan and later ideas:** Claude Doc "FRA deadlines in Google Calendar: options" (Phase 1 is what shipped).

Filmmakers can put an opportunity's deadline in their own calendar from the listing page and from FRA Weekly.

## What it does

- **Listing pages** (`/opportunities/[slug]`): three buttons right under the headline, "Add deadline to" Google Calendar, Apple Calendar and Outlook. They only show while the listing is open and its `deadline_date` is today or later.
  - Phones (below the `sm` breakpoint): the label sits on its own line and the buttons share one even row, icon above a short name (Google, Apple, Outlook), 56px tall.
  - Larger screens: label and buttons inline with full names.
- **Google Calendar** opens a prefilled event (`calendar.google.com/calendar/render?action=TEMPLATE...`), which opens the Google Calendar app on phones.
- **Apple Calendar and Outlook** both download the same `.ics` file from `/api/calendar/<slug>.ics`.
- **FRA Weekly:** each opportunity row with a valid future `deadline_date` gets a "+ Add deadline to Google Calendar" link, tracked like the other newsletter links (`add_to_calendar_<tag>`). First issue with it: #31 (1 January 2027).
- **Launch feature in FRA Weekly #31:** `CALENDAR_FEATURE` in `send_weekly_newsletter.mjs` puts a "Never miss a deadline" wall calendar above the headline: an HTML month grid (no image) with this issue's deadlines circled and the try-it listing's day filled, plus a short write-up and a button to that listing. Approved by the owner on 31 December 2026. Set it to `null` to drop it from later issues.

## The event

- All-day event on `deadline_date` (DTSTART is that day, DTEND the next day, as calendars expect).
- Title: `Deadline: <listing title>`.
- Notes: the written "Next Deadline" text (which carries the exact time and time zone when known), a short "What Is It?" summary (280 characters max), the FRA listing link, "Always check the official page before applying, as dates can change." and "From Film Resource Africa".
- The `.ics` adds two reminders: 09:00 seven days before ("One week left to apply") and 09:00 the day before ("Closes tomorrow"). Google links can't carry reminders; Google uses the user's own default.
- UID `opportunity-<id>-deadline@film-resource-africa.com`, so re-importing updates rather than duplicates in most calendar apps.

## Files

- `src/lib/calendar.ts`: `buildDeadlineEvent`, `googleCalendarUrl`, `buildIcs` (RFC 5545 escaping, 75-octet line folding, UTF-8 safe).
- `src/app/api/calendar/[slug]/route.ts`: the `.ics` route. 404 for a missing, closed or undated listing. Cached 5 minutes (`revalidate = 300`, `s-maxage=300`).
- `src/components/AddToCalendar.tsx`: the buttons (client component, fires the analytics event).
- `src/app/opportunities/[slug]/page.tsx`: renders the buttons under the `<h1>`. The "Calendar Reminder" box lower down still shows the listing's own reminder text.
- `src/lib/analytics.ts`: `trackAddToCalendar(kind, slug)` sends Vercel Analytics event `add_to_calendar` with `kind` = `google` | `apple` | `outlook`.
- `send_weekly_newsletter.mjs`: `googleCalendarLink(opp)` and the extra line in `buildOpportunityRow`. Test with `node --test send_weekly_newsletter.test.mjs` (the `--dry-run` flag is not read-only).
- `public/brand/google-calendar.png`: Google's Calendar icon.

## Logos

- **Google Calendar:** Google's official icon, unaltered, from the Google Workspace logo pack linked on Google's own brand-assets help page. Google's co-branding guidance allows product icons in UI that indicates an action, unaltered, without suggesting Google made the feature. Don't recolour, crop or redraw it.
- **Apple Calendar:** plain calendar icon (lucide `CalendarDays`). Apple's trademark guidelines say third parties may not use "any other Apple-owned graphic symbol, logo, or icon on or in connection with web sites" without a written license.
- **Outlook:** plain envelope icon (lucide `Mail`). Microsoft's trademark guidelines say app and product icons "can never be used without an express license", and the Microsoft 365 icon set is only licensed for diagrams, training and documentation.

Naming the products in text is fine; only their icons need a license.

## Not built yet

From the options doc, still ideas only:

- A subscribable `deadlines.ics` feed (all open deadlines, or by category) that calendars refresh on their own. Note: Google Calendar's phone app can't subscribe by URL, and Google refreshes subscribed calendars only every 12 to 24 hours.
- Member saved listings with email reminders before each deadline.
