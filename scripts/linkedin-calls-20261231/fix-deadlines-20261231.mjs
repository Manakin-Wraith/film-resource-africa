// One-off fix (31 Dec 2026, Gerhard: "verify the true deadline from external sources then keep those dates").
// Rechecked on 31 Dec 2026:
//  Paralelo 34: paralelo34filmfestival.com/paralelo-2027/ and filmfreeway.com/PARALELO34FILMFESTIVAL both list
//    early bird 30 Nov 2026, regular 31 Jan 2027, late 28 Feb 2027, final/extended 31 Mar 2027, notification 15 May 2027.
//    FilmFreeway says the 2027 edition is online; the festival site says a festival event in Argentina, venue to be announced.
//  Yorkshire Film Festival: filmfreeway.com/yorkshireFilmFestival lists early bird 31 Dec 2026, regular 28 Feb 2027,
//    late 30 Apr 2027, final 31 May 2027, all 11:59 PM UK time; notification 30 Jun 2027. No separate organiser site is linked.
// deadline_date now holds the next deadline that applies; later deadlines are in the text. Dry run unless LIVE=1.
const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!url || !key) { console.error('Missing Supabase env'); process.exit(1); }
const LIVE = process.env.LIVE === '1';
const headers = { apikey: key, Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' };
const fixes = [
  { id: 816, slug: 'paralelo-34-film-festival-2027', set: {
    title: 'Paralelo 34 Film Festival 2027',
    'What Is It?': "Paralelo 34 Film Festival is a new international festival founded in Argentina. Its first edition runs from 29 June to 3 July 2027. Its FilmFreeway rules say the 2027 edition takes place online; the festival's own website says a festival event in Argentina is planned, with the venue still to be announced.",
    'What Do You Get If Selected?': 'Selection for the festival, with awards for best feature, best short and best micro short, chosen by an independent jury. Awards carry no cash prize. Selected filmmakers are told by 15 May 2027.',
    'Next Deadline': 'Regular deadline 31 January 2027 (no time zone given). Later deadlines: late 28 February 2027, final 31 March 2027. The early bird deadline was 30 November 2026.',
    'CALENDAR REMINDER:': 'Regular deadline 31 January 2027; late 28 February; final 31 March 2027. Notification 15 May 2027. Festival 29 June to 3 July 2027.',
    deadline_date: '2027-01-31',
    application_status: 'open',
    africa_relevance: 'International festival open to filmmakers from any country, including Africa.',
  } },
  { id: 818, slug: 'yorkshire-film-festival-2027', set: {
    'Next Deadline': 'Regular deadline 28 February 2027, 11:59 PM UK time. The early bird deadline (lowest fee) is 31 December 2026 at 11:59 PM UK time. Later deadlines: late 30 April 2027, final 31 May 2027.',
    'CALENDAR REMINDER:': 'Early bird ends 31 December 2026; regular deadline 28 February 2027; late 30 April; final 31 May 2027 (all 11:59 PM UK time). Notification by 30 June 2027. Festival 31 July to 1 August 2027, Bradford.',
    deadline_date: '2027-02-28',
    application_status: 'open',
  } },
];
for (const f of fixes) {
  const r = await fetch(`${url}/rest/v1/opportunities?select=id,slug,title,deadline_date,application_status,"Next Deadline"&id=eq.${f.id}`, { headers });
  const [cur] = await r.json();
  if (!cur || cur.slug !== f.slug) { console.error(`Row ${f.id} is not ${f.slug}; stopping`); process.exit(1); }
  console.log(`BEFORE ${f.id}: ${JSON.stringify(cur)}`);
  if (!LIVE) { console.log(`DRY RUN: would set ${JSON.stringify(f.set)}`); continue; }
  const p = await fetch(`${url}/rest/v1/opportunities?id=eq.${f.id}`, { method: 'PATCH', headers: { ...headers, Prefer: 'return=representation' }, body: JSON.stringify({ ...f.set, last_verified_at: new Date().toISOString() }) });
  const body = await p.text();
  if (!p.ok) { console.error(`PATCH ${f.id} failed: ${p.status} ${body}`); process.exit(1); }
  const [u] = JSON.parse(body);
  console.log(`AFTER ${f.id}: title=${u.title} deadline=${u.deadline_date} app=${u.application_status} next="${u['Next Deadline']}"`);
}
