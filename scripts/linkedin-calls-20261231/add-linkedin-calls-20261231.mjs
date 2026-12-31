// One-off: add six verified calls found via LinkedIn on 31 Dec 2026 to public.opportunities.
// Each was checked on the organiser's own page on 31 Dec 2026 (see 'Apply:' links). LinkedIn posts were only leads.
// Images (Gerhard's rule, 31 Dec 2026): official share image first; else FRA card with the organiser's logo; else plain FRA card.
// Every image is stored in Storage: directory-logos/opportunities/<slug>.<ext>
// Dry run unless LIVE=1. A row whose title or slug already exists is skipped, never changed.
// The general fund listings for Docubox (id 42) and Hot Docs-Blue Ice (ids 13, 338) are separate, undated profiles and are left alone;
// these are the dated 2026/2027 calls.
import { readFile } from 'node:fs/promises';
const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!url || !key) { console.error('Missing Supabase env'); process.exit(1); }
const LIVE = process.env.LIVE === '1';
const headers = { apikey: key, Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' };
const BUCKET = 'directory-logos';
const UA = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124 Safari/537.36';

async function get(path) {
  const r = await fetch(`${url}/rest/v1/${path}`, { headers });
  if (!r.ok) throw new Error(`GET ${path}: ${r.status} ${await r.text()}`);
  return r.json();
}

const rows = [
  {
    dup: ['slug.eq.hot-docs-2027', 'title.ilike.*Hot Docs 2027*', 'title.ilike.*Hot Docs Festival*'],
    image: { remote: 'https://apos-aka-hotdocs-prod.s3.ca-central-1.amazonaws.com/apos-frontend/releases/002471981165641135/default/modules/theme-default/images/social_share.jpg' },
    row: {
      title: 'Hot Docs 2027 Film Submissions (late deadline)',
      slug: 'hot-docs-2027',
      'What Is It?': "Hot Docs Canadian International Documentary Festival in Toronto is North America's largest documentary festival. The 2027 festival runs from 23 April to 2 May 2027. Submissions for 2027 are open until the late deadline on 4 January 2027; the early and regular deadlines have passed.",
      'For Films or Series?': 'Both: documentary shorts, mid-length films, features and series.',
      'What Do You Get If Selected?': "A screening at Hot Docs in Toronto, one of the world's leading documentary festivals and markets. See the official submission page for awards and selection details.",
      Cost: 'Late fees: CAD 70 for a short, CAD 165 for a mid-length film, feature or series.',
      'Next Deadline': '4 January 2027 (late deadline, no time given)',
      'Apply:': 'https://hotdocs.ca/industry/submit-a-film',
      'Who Can Apply / Eligibility': 'Open to filmmakers from any country; the page lists no country limits. Films must be completed after 1 January 2026. Features need at least an Ontario premiere and shorts at least a Toronto premiere. Films must be in English or have English subtitles.',
      'What to Submit': 'Your completed documentary and the submission details asked for on the Hot Docs submission page.',
      'Strongest Submission Tips': 'Check the premiere rules before you enter: a film that has already screened in Ontario (features) or Toronto (shorts) is not eligible. Submit well before 4 January, as no time is given for the late deadline.',
      'CALENDAR REMINDER:': 'Late deadline 4 January 2027. Festival 23 April to 2 May 2027, Toronto.',
      deadline_date: '2027-01-04',
      application_status: 'closing_soon',
      category: 'Festivals',
      geo_scope: 'international',
      africa_relevance: 'Major international documentary festival open to African filmmakers; no country limits.',
    },
  },
  {
    dup: ['slug.eq.docubox-2026-2027-open-call', 'title.ilike.*Docubox 2026*', 'title.ilike.*Docubox*2027*'],
    image: { local: 'out/docubox-2026-2027-open-call.jpg' },
    row: {
      title: 'DOCUBOX 2026/2027 Open Call: Documentary Grants (East Africa only)',
      slug: 'docubox-2026-2027-open-call',
      'What Is It?': 'DOCUBOX, the East African Documentary Film Fund, has two open calls for 2026/2027: one for short documentaries and one for feature-length documentaries. It is for filmmakers from seven East African countries only.',
      'For Films or Series?': 'Films: short documentaries (5 to 15 minutes) and feature-length documentaries.',
      'What Do You Get If Selected?': 'Four short documentaries get USD 8,000 each. Three feature documentaries get USD 20,000 each.',
      Cost: 'Free. You apply through the Docubox submission portal with a free account.',
      'Next Deadline': '5 January 2027, 11:59 PM East Africa Time (10:59 PM SAST), for both calls',
      'Apply:': 'https://submission.mydocubox.org/',
      'Who Can Apply / Eligibility': 'EAST AFRICA ONLY: filmmakers from Kenya, Tanzania, Uganda, Rwanda, Burundi, Ethiopia and the Democratic Republic of Congo. Filmmakers from other countries, including South Africa, cannot apply. Short documentary call: open to emerging and first-time filmmakers, with a producer attached. Feature call: the director must have made at least two short films or one feature.',
      'What to Submit': 'Your application through the Docubox submission portal for the short or the feature call, as set out on the portal.',
      'Strongest Submission Tips': 'Check that you are from one of the seven listed countries before you start. For the short call, attach your producer. For the feature call, have your two shorts or one earlier feature ready to show. Submit well before 11:59 PM EAT on 5 January.',
      'CALENDAR REMINDER:': 'Both Docubox calls close 5 January 2027 at 11:59 PM EAT (10:59 PM SAST).',
      deadline_date: '2027-01-05',
      application_status: 'closing_soon',
      category: 'Funds & Grants',
      geo_scope: 'pan_african',
      africa_relevance: 'Documentary fund for filmmakers from Kenya, Tanzania, Uganda, Rwanda, Burundi, Ethiopia and DRC only.',
    },
  },
  {
    dup: ['slug.eq.rapport-festival-of-film-2027', 'title.ilike.*Rapport*'],
    image: { remote: 'https://filmfreeway-production-storage-01-connector.filmfreeway.com/festivals/logos/000/038/585/large/logo.jpg?1779675415' },
    row: {
      title: 'Rapport Festival of Film 2027 (late deadline)',
      slug: 'rapport-festival-of-film-2027',
      'What Is It?': "Rapport Festival of Film celebrates Black and African diaspora cinema. Its 10th edition runs from 19 to 21 March 2027 at the Ritzy Cinema in Brixton, London. It is the festival's last annual edition before it becomes biennial.",
      'For Films or Series?': 'Films about the African diaspora experience, in several categories.',
      'What Do You Get If Selected?': 'A screening at the festival in London. The listing shows no cash prizes.',
      Cost: 'Late fees USD 10 to 25, depending on the category.',
      'Next Deadline': '5 January 2027 (late deadline, no time given); notification 22 January 2027',
      'Apply:': 'https://filmfreeway.com/Rapportfestival',
      'Who Can Apply / Eligibility': 'Submissions are accepted from anywhere. At least one Black or Sub-Saharan African diaspora member must hold a key role on the film, and the film should speak to the African diaspora experience.',
      'What to Submit': 'Your film and entry details through the festival\'s FilmFreeway page.',
      'Strongest Submission Tips': 'Say clearly in your entry who in a key role meets the diaspora rule. Enter before 5 January, as no time is given for the late deadline.',
      'CALENDAR REMINDER:': 'Late deadline 5 January 2027; notification 22 January; festival 19 to 21 March 2027, London.',
      deadline_date: '2027-01-05',
      application_status: 'closing_soon',
      category: 'Festivals',
      geo_scope: 'international',
      africa_relevance: 'Festival of Black and African diaspora cinema; needs a Black or Sub-Saharan African diaspora member in a key role.',
    },
  },
  {
    dup: ['slug.eq.paralelo-34-film-festival-2027', 'title.ilike.*Paralelo*'],
    image: { remote: 'https://paralelo34filmfestival.com/wp-content/themes/paralelo34/brand/og-image.jpg' },
    row: {
      title: 'Paralelo 34 Film Festival 2027 (online)',
      slug: 'paralelo-34-film-festival-2027',
      'What Is It?': 'Paralelo 34 Film Festival is a new, fully online festival based in Buenos Aires. Its first edition runs from 29 June to 3 July 2027.',
      'For Films or Series?': 'Films: fiction, documentary, animation and experimental work.',
      'What Do You Get If Selected?': 'An online screening at the festival. Awards carry no cash prize.',
      Cost: 'Regular fees USD 8 to 20, depending on the category; later deadlines cost more.',
      'Next Deadline': 'Regular deadline 31 January 2027; late 28 February; extended 31 March 2027 (no time zone given)',
      'Apply:': 'https://paralelo34filmfestival.com/',
      'Who Can Apply / Eligibility': 'Filmmakers from any country. Films completed from 1 January 2024. No premiere needed. Films need English or Spanish subtitles.',
      'What to Submit': 'Your film and entry details through the festival\'s FilmFreeway page, linked from its website.',
      'Strongest Submission Tips': 'Enter by 31 January for the lowest fee. Make sure your film has English or Spanish subtitles.',
      'CALENDAR REMINDER:': 'Regular deadline 31 January 2027; final deadline 31 March 2027; festival online 29 June to 3 July 2027.',
      deadline_date: '2027-03-31',
      application_status: 'open',
      category: 'Festivals',
      geo_scope: 'international',
      africa_relevance: 'Online festival open to filmmakers from any country, including Africa.',
    },
  },
  {
    dup: ['slug.eq.aep-culture-audiovisual-upskilling-grants', 'title.ilike.*Upskilling*', 'title.ilike.*AEP Culture*Audio*'],
    image: { local: 'out/aep-culture-audiovisual-upskilling-grants.jpg' },
    row: {
      title: 'AEP Culture Audiovisual Career-Ready Upskilling Grants (for organisations)',
      slug: 'aep-culture-audiovisual-upskilling-grants',
      'What Is It?': 'An EU-funded call from Expertise France, working with GIZ, under the Africa-Europe Partnerships for Culture: Audiovisual programme. It funds training programmes that make audiovisual talent career-ready. These are grants for organisations, not for individual filmmakers.',
      'For Films or Series?': 'Training programmes across audiovisual work, such as film, series, animation, games and immersive media.',
      'What Do You Get If Selected?': 'A grant to run your training programme. A newsletter reports EUR 600,000 in total, with EUR 20,000 to 80,000 per project; the official call page does not show these amounts, so check the call documents.',
      Cost: 'Free to apply.',
      'Next Deadline': '8 February 2027, 08:00 Paris time (09:00 SAST); questions by 17 January 2027',
      'Apply:': 'https://pops.expertisefrance.fr/sdm/ent2/gen/ficheCsl.action?PCSLID=CSL_2026_yvGEoEb7PJ',
      'Who Can Apply / Eligibility': 'ORGANISATIONS ONLY, not individuals: partnerships of Sub-Saharan African and European organisations that deliver audiovisual training, such as training institutions, incubators and studios. A newsletter says the lead must be African; confirm this in the call documents.',
      'What to Submit': 'The application set out in the call documents on the Expertise France call page (reference 26-26_24EDI0C413-APR-01).',
      'Strongest Submission Tips': 'Build your partnership with a European organisation early. Send any questions before 17 January 2027. Read the full call documents for the grant amounts and lead-applicant rules before you write.',
      'CALENDAR REMINDER:': 'Questions by 17 January 2027. Applications close 8 February 2027 at 08:00 Paris time (09:00 SAST).',
      deadline_date: '2027-02-08',
      application_status: 'open',
      category: 'Funds & Grants',
      geo_scope: 'pan_african',
      africa_relevance: 'Grants for Sub-Saharan African and European organisations that train audiovisual talent.',
    },
  },
  {
    dup: ['slug.eq.yorkshire-film-festival-2027', 'title.ilike.*Yorkshire*'],
    image: { remote: 'https://filmfreeway-production-storage-01-connector.filmfreeway.com/festivals/logos/000/073/253/large/logo.jpg?1786984062' },
    row: {
      title: 'Yorkshire Film Festival 2027',
      slug: 'yorkshire-film-festival-2027',
      'What Is It?': 'Yorkshire Film Festival, run with BAFA (Bradford African Festival of Arts), holds its second edition from 31 July to 1 August 2027 in Bradford, England.',
      'For Films or Series?': 'Films: shorts, features, student films, screenplays and an Indigenous language category.',
      'What Do You Get If Selected?': 'A screening at the festival in Bradford. Winners get trophies; there are no cash prizes.',
      Cost: 'About GBP 5 to 20, depending on category and deadline. The listing shows two fee tables that do not match, so check the fee at checkout.',
      'Next Deadline': 'Regular deadline 28 February 2027; late 30 April; final 31 May 2027 (11:59 PM UK time). The early bird deadline was 31 December 2026.',
      'Apply:': 'https://filmfreeway.com/yorkshireFilmFestival',
      'Who Can Apply / Eligibility': 'All ages and nationalities. Films completed after 1 January 2025. No premiere needed. Films must be in English or have English subtitles.',
      'What to Submit': 'Your film or screenplay and entry details through the festival\'s FilmFreeway page.',
      'Strongest Submission Tips': 'Enter by 28 February for the lower fee, and check the fee shown at checkout. This is a young festival, so read recent reviews on its FilmFreeway page.',
      'CALENDAR REMINDER:': 'Regular deadline 28 February 2027; final deadline 31 May 2027; festival 31 July to 1 August 2027, Bradford.',
      deadline_date: '2027-05-31',
      application_status: 'open',
      category: 'Festivals',
      geo_scope: 'international',
      africa_relevance: 'UK festival run with the Bradford African Festival of Arts, open to all nationalities.',
    },
  },
];

const ref = (await get('opportunities?select=*&id=eq.811'))[0] || {};
const columns = new Set(Object.keys(ref));
console.log('Reference row 811 columns:', [...columns].join(', '));
const approved = await get('opportunities?select=category,geo_scope,directory_destination&status=eq.approved&limit=1000');
const count = (k) => approved.reduce((m, r) => ((m[r[k]] = (m[r[k]] || 0) + 1), m), {});
const catCounts = count('category'); const geoCounts = count('geo_scope');
console.log('Approved rows by category:', JSON.stringify(catCounts));
console.log('Approved rows by geo_scope:', JSON.stringify(geoCounts));
const callCats = approved.filter((r) => r.directory_destination === 'directory_calls').reduce((m, r) => ((m[r.category] = (m[r.category] || 0) + 1), m), {});
console.log('Approved directory_calls rows by category:', JSON.stringify(callCats));

let problems = 0;
for (const { row } of rows) {
  if (!catCounts[row.category]) { console.log(`PROBLEM: category "${row.category}" for ${row.slug} is not used by any approved row`); problems++; }
  if (!geoCounts[row.geo_scope]) { console.log(`PROBLEM: geo_scope "${row.geo_scope}" for ${row.slug} is not used by any approved row`); problems++; }
}

async function loadImage(image) {
  if (image.local) {
    const buf = await readFile(new URL(`./${image.local}`, import.meta.url));
    return { buf, type: 'image/jpeg', ext: 'jpg', from: `FRA card ${image.local}` };
  }
  const r = await fetch(image.remote, { headers: { 'User-Agent': UA } });
  const type = (r.headers.get('content-type') || '').split(';')[0];
  if (!r.ok || !type.startsWith('image/')) throw new Error(`image download ${r.status} ${type}`);
  const buf = Buffer.from(await r.arrayBuffer());
  const ext = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'image/gif': 'gif' }[type] || 'jpg';
  return { buf, type, ext, from: `official image ${image.remote.split('?')[0]}` };
}

const plan = [];
for (const item of rows) {
  const dup = await get(`opportunities?select=id,title,status,slug,deadline_date&or=(${item.dup.join(',')})`);
  let img = null, imgErr = null;
  try { img = await loadImage(item.image); } catch (e) { imgErr = e.message; problems++; }
  console.log(`\n${item.row.slug}: existing matches ${JSON.stringify(dup)}`);
  console.log(`  image: ${img ? `${img.from} (${img.type}, ${img.buf.length} bytes)` : `FAILED ${imgErr}`}`);
  plan.push({ ...item, existing: dup, img });
}

if (!LIVE) {
  for (const p of plan) console.log(`DRY RUN: ${p.existing.length ? 'would SKIP (already exists)' : 'would insert'} ${p.row.title} [${p.row.category}, ${p.row.geo_scope}, ${p.row.application_status}, deadline ${p.row.deadline_date}]`);
  console.log(`DRY RUN done, problems: ${problems}`);
  process.exit(0);
}
if (problems) { console.error(`Stopping: ${problems} problem(s) found, nothing written.`); process.exit(1); }

for (const p of plan) {
  if (p.existing.length) { console.log(`SKIP ${p.row.slug}: already exists`); continue; }
  const obj = `opportunities/${p.row.slug}.${p.img.ext}`;
  const imgUrl = `${url}/storage/v1/object/public/${BUCKET}/${obj}`;
  const up = await fetch(`${url}/storage/v1/object/${BUCKET}/${obj}`, { method: 'POST', headers: { apikey: key, Authorization: `Bearer ${key}`, 'Content-Type': p.img.type, 'x-upsert': 'true', 'cache-control': '3600' }, body: p.img.buf });
  if (!up.ok) { console.error(`UPLOAD failed for ${obj}: ${up.status} ${await up.text()}`); process.exit(1); }
  const chk = await fetch(imgUrl);
  console.log(`UPLOADED ${imgUrl} -> public GET ${chk.status} ${chk.headers.get('content-type')}`);
  if (!chk.ok) { console.error('Public image URL not reachable'); process.exit(1); }
  const out = { ...p.row, og_image_url: imgUrl, directory_destination: 'directory_calls', focus: 'africa', status: 'approved', votes: 0, last_verified_at: new Date().toISOString(), health: 'ok', review_locked_at: new Date().toISOString() };
  for (const k of Object.keys(out)) if (columns.size && !columns.has(k)) { console.log(`  dropping unknown column ${k}`); delete out[k]; }
  const r = await fetch(`${url}/rest/v1/opportunities`, { method: 'POST', headers: { ...headers, Prefer: 'return=representation' }, body: JSON.stringify(out) });
  const body = await r.text();
  if (!r.ok) { console.error(`INSERT failed for ${p.row.slug}: ${r.status} ${body}`); process.exit(1); }
  const [ins] = JSON.parse(body);
  console.log(`INSERTED id=${ins.id} slug=${ins.slug} status=${ins.status} dest=${ins.directory_destination} app=${ins.application_status} deadline=${ins.deadline_date} image=${ins.og_image_url}`);
}
