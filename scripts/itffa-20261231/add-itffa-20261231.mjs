// One-off: add ITFFA 2027 to public.opportunities with its FRA-made image card (31 Dec 2026).
// Checked on the organiser's own site on 31 Dec 2026: https://itff.africa/enter, https://itff.africa,
// https://itff.africa/terms-conditions, https://itff.africa/how-it-works-2
// The official page has no share image, so the listing uses an FRA card (Gerhard's rule, 31 Dec 2026).
// Card is uploaded to Storage: directory-logos/opportunities/itffa-2027.jpg
// Dry run unless LIVE=1. Skips the insert if an ITFFA row already exists (then sets its image only if it has none and LIVE=1).
import { readFile } from 'node:fs/promises';
const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!url || !key) { console.error('Missing Supabase env'); process.exit(1); }
const LIVE = process.env.LIVE === '1';
const headers = { apikey: key, Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' };
const BUCKET = 'directory-logos';
const OBJ = 'opportunities/itffa-2027.jpg';
const IMG_URL = `${url}/storage/v1/object/public/${BUCKET}/${OBJ}`;

async function get(path) {
  const r = await fetch(`${url}/rest/v1/${path}`, { headers });
  if (!r.ok) throw new Error(`GET ${path}: ${r.status} ${await r.text()}`);
  return r.json();
}

const row = {
  title: 'International Tourism Film Festival Africa (ITFFA) 2027',
  slug: 'itffa-2027',
  'What Is It?': "The International Tourism Film Festival Africa (ITFFA) is Africa's festival for tourism and travel films, founded in 2019 by Caroline Ungersbock and James Byrne. It honours video made for the tourism and travel industry, from every continent and platform. The 2027 edition, its 9th, runs from 28 May to 4 June 2027. The 2026 edition was held in Johannesburg; the 2027 venue is not yet announced.",
  'For Films or Series?': 'Both. Four competition sections: Tourism Videos (ads, commercials, brand and destination promos, social media travel content and independent travel videos), Documentaries and TV Programmes (up to 60 or up to 90 minutes, including reportages), Short Films with a travel theme, and Series or Campaigns (more than three episodes of 1 to 30 minutes, for social media, web or TV). There is also an AI category for tourism promotions where AI-generated content is a substantial part of the film.',
  'What Do You Get If Selected?': 'The jury awards 1st and 2nd place in the Tourism Films section, prizes in the other sections, and three Pinnacle Prizes (ITFFA 2027, Tourism Film, and Documentary & TV), and may add special prizes. The terms mention no cash prizes. Only winners are notified, by email; a winner who cannot attend can order a trophy for R1,250 plus shipping.',
  Cost: 'Free through the festival\'s own entry form. Entering through FilmFreeway costs a $15 admin fee. Attending the festival and awards ceremony costs R1,250 per person.',
  'Next Deadline': '15 February 2027 (no time given)',
  'Apply:': 'https://itff.africa/enter',
  'Who Can Apply / Eligibility': 'Open to entrants from any country; the terms set no country limits. Films must be produced or released since 1 January 2025. Entries must be in English or have English subtitles or voice-over, with an English synopsis.',
  'What to Submit': 'One registration form per film, with contact details, title, synopsis, locations, duration, format, year of production and the sections you are entering. Upload the film through the entry portal, or share a YouTube, Vimeo or Google link that can be downloaded. Full HD (1920 x 1080) is recommended and 4K or higher is preferred. For the AI category, say which AI tools you used and which parts are AI-generated.',
  'Strongest Submission Tips': "Enter through the festival's own form, which is free, rather than FilmFreeway. A film can go into more than one category, so check the Sections and Thematic Categories page. The jury scores impact, creativity, sound, style, subject matter, storytelling and how well the film meets its goals, so make the brief and audience clear in your synopsis. Read the rights terms: the festival may screen your film and use up to 30 seconds of it for promotion.",
  'CALENDAR REMINDER:': 'Entries close 15 February 2027. Festival runs 28 May to 4 June 2027, with the programme published by 15 April 2027.',
  og_image_url: IMG_URL,
  deadline_date: '2027-02-15',
  application_status: 'open',
  directory_destination: 'directory_calls',
  focus: 'africa',
  geo_scope: 'international',
  africa_relevance: "Africa's tourism and travel film festival, open to entrants worldwide.",
};

const ref = (await get('opportunities?select=*&id=eq.811'))[0] || {};
const columns = new Set(Object.keys(ref));
console.log('Reference row 811 columns:', [...columns].join(', '));
const calls = await get('opportunities?select=category,directory_destination,geo_scope&status=eq.approved&directory_destination=eq.directory_calls&limit=300');
const cats = {}; for (const r of calls) { const k = `${r.category}|${r.geo_scope}`; cats[k] = (cats[k] || 0) + 1; }
console.log('Approved directory_calls rows by category|geo_scope:', JSON.stringify(cats));
const catCount = {}; for (const r of calls) catCount[r.category] = (catCount[r.category] || 0) + 1;
const topCat = Object.entries(catCount).sort((a, b) => b[1] - a[1])[0]?.[0];

const dup = await get(`opportunities?select=id,title,status,slug,og_image_url,deadline_date&or=(title.ilike.*ITFF*,title.ilike.*Tourism*Film*,slug.ilike.*itff*)`);
console.log('Existing ITFFA-like rows:', JSON.stringify(dup));

async function upload() {
  const buf = await readFile(new URL('./itffa-2027.jpg', import.meta.url));
  const r = await fetch(`${url}/storage/v1/object/${BUCKET}/${OBJ}`, { method: 'POST', headers: { apikey: key, Authorization: `Bearer ${key}`, 'Content-Type': 'image/jpeg', 'x-upsert': 'true', 'cache-control': '3600' }, body: buf });
  const t = await r.text();
  if (!r.ok) throw new Error(`UPLOAD failed: ${r.status} ${t}`);
  const chk = await fetch(IMG_URL);
  console.log(`UPLOADED ${IMG_URL} -> public GET ${chk.status} ${chk.headers.get('content-type')} ${chk.headers.get('content-length')} bytes`);
  if (!chk.ok) throw new Error('Public image URL not reachable');
}

if (!LIVE) {
  console.log(`DRY RUN: would upload card to ${BUCKET}/${OBJ} (${IMG_URL})`);
  if (dup.length) console.log('DRY RUN: ITFFA row exists; would set og_image_url only where empty.');
  else console.log(`DRY RUN: would insert ${row.title} (category ${topCat ?? 'none'})`);
  process.exit(0);
}

await upload();
if (dup.length) {
  for (const d of dup) {
    if (d.og_image_url) { console.log(`Row ${d.id} already has an image, left alone: ${d.og_image_url}`); continue; }
    const r = await fetch(`${url}/rest/v1/opportunities?id=eq.${d.id}`, { method: 'PATCH', headers: { ...headers, Prefer: 'return=representation' }, body: JSON.stringify({ og_image_url: IMG_URL }) });
    console.log(`PATCH row ${d.id}: ${r.status} ${await r.text()}`);
  }
} else {
  const out = { ...row, status: 'approved', votes: 0, last_verified_at: new Date().toISOString(), health: 'ok', review_locked_at: new Date().toISOString() };
  if (topCat && topCat !== 'null' && topCat !== 'undefined') out.category = topCat;
  for (const k of Object.keys(out)) if (columns.size && !columns.has(k)) { console.log(`  dropping unknown column ${k}`); delete out[k]; }
  const r = await fetch(`${url}/rest/v1/opportunities`, { method: 'POST', headers: { ...headers, Prefer: 'return=representation' }, body: JSON.stringify(out) });
  const body = await r.text();
  if (!r.ok) { console.error(`INSERT failed: ${r.status} ${body}`); process.exit(1); }
  const [ins] = JSON.parse(body);
  console.log(`INSERTED id=${ins.id} slug=${ins.slug} status=${ins.status} dest=${ins.directory_destination} app=${ins.application_status} deadline=${ins.deadline_date} image=${ins.og_image_url}`);
}
