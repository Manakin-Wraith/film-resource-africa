// One-off: add two verified AI film calls to public.opportunities (30 Dec 2026).
// Checked on the organisers' own sites on 30 Dec 2026:
//   OMNI: https://www.omnitokyo.com/2027/
//   WAIFF Africa: https://worldaifilmfestival.com/abidjan/ and its rules PDF (Dec 2026)
// Dry run unless LIVE=1. Skips a row whose title already exists.
const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!url || !key) { console.error('Missing Supabase env'); process.exit(1); }
const LIVE = process.env.LIVE === '1';
const headers = { apikey: key, Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' };

async function get(path) {
  const r = await fetch(`${url}/rest/v1/${path}`, { headers });
  if (!r.ok) throw new Error(`GET ${path}: ${r.status} ${await r.text()}`);
  return r.json();
}

const rows = [
  {
    title: 'OMNI AI Film Festival Tokyo 2027',
    slug: 'omni-ai-film-festival-tokyo-2027',
    'What Is It?': "The first OMNI International AI Film Festival, run by the OMNI TOKYO association. It awards films made with generative AI in three categories, Short Film, Animation and Commercial, plus a set of sponsor awards. Selected films screen at Digital Hollywood University in Tokyo on 16 January 2027.",
    'For Films or Series?': 'Films. Short films and animation of 1 to 10 minutes, and 30-second commercials, made with generative AI in at least one stage of production. Hybrid work (live action or 3D plus AI) is welcome.',
    'What Do You Get If Selected?': 'A share of a prize pool of over ¥500,000: ¥100,000 for the best Short Film, ¥100,000 for the best Animation, ¥50,000 for the best Commercial, and ¥50,000 for each sponsor award (Kling, TapNow, AIstudio MiYAGi, Smoothie Studio, Designship and SivanS). Selections are announced in mid-January and screen in Tokyo on 16 January 2027.',
    Cost: 'Free',
    'Next Deadline': '1 January 2027, 16:59 Japan time (09:59 SAST on 1 January). FilmFreeway shows it as 31 December 2026, 23:59 Pacific time.',
    'Apply:': 'https://filmfreeway.com/omni-tokyo',
    'Who Can Apply / Eligibility': "Open worldwide: any nationality, individuals or teams, professionals or amateurs. No age limit; entrants under 18 need a parent's or guardian's consent. Films must be completed between 1 December 2025 and 1 January 2027. Films already shown at other festivals or online are accepted.",
    'What to Submit': "A finished film as .mp4 or .mov in Full HD or higher (4K recommended), entered in one category per film. Any language, with English subtitles if the film has dialogue or narration. You must say which AI tools you used and at which stages, and agree to the festival's entry terms and generative AI policy. For the Kling Award, at least half of the main footage must come from Kling, with your Kling UID.",
    'Strongest Submission Tips': "The window closes on New Year's morning in South Africa, so submit by 31 December to be safe. Entry is free and there is no limit on entries, so you can send several films, one category each. Keep a short note of the AI tools and stages you used, since the entry asks for it, and check your English subtitles before you upload.",
    'CALENDAR REMINDER:': 'Entries close 1 January 2027 at 09:59 SAST (31 December, 23:59 Pacific on FilmFreeway). Festival in Tokyo on 16 January 2027.',
    og_image_url: 'https://www.omnitokyo.com/2027/assets/img/ogp.jpg',
    deadline_date: '2027-01-01',
    application_status: 'closing_soon',
    directory_destination: 'directory_ai',
    focus: 'both',
    geo_scope: 'international',
    africa_relevance: 'Open worldwide, so African creators can enter.',
  },
  {
    title: 'WAIFF Africa, Abidjan 2027',
    slug: 'waiff-africa-abidjan-2027',
    'What Is It?': "The African edition of the World AI Film Festival (WAIFF), organised in Abidjan by DUX Côte d'Ivoire and Kaydan Technology with Studio Laffitte and the EuropIA Institute. It is a competition for AI-made and hybrid films by creators from West and Central Africa, with a closing ceremony in Abidjan on 19 February 2027. The best films are put forward to WAIFF Cannes 2027 as the Road to Cannes Selection.",
    'For Films or Series?': 'Both. Five competitions: AI Short Film (5 to 15 minutes), AI Vertical (single works or micro-series of 4 to 6 episodes, each under 3 minutes), AI Advertising / Branded Content, AI Music Video, and AI Documentary (15 to 90 minutes). Fully AI-generated or hybrid live action and AI work.',
    'What Do You Get If Selected?': 'The jury picks the best films from the five competitions for the Road to Cannes Selection at WAIFF Cannes 2027. The rules say this is a nomination, not a guarantee of selection, screening, a prize or travel support. Two special prizes, Social Impact and Best Female Creation, are presented in Abidjan. No cash prizes are stated.',
    Cost: 'Free',
    'Next Deadline': '15 January 2027, 23:59 Abidjan time (GMT), which is 01:59 SAST on 16 January',
    'Apply:': 'https://worldaifilmfestival.com/abidjan/',
    'Who Can Apply / Eligibility': "Creators from, or legally living in, Côte d'Ivoire, Senegal, Benin, Guinea, Mali, Mauritania, Niger, Togo, Burkina Faso and Chad, according to the official rules. The festival's web page lists Nigeria in place of Niger, so Nigerian creators should confirm with the organisers before entering. No minimum age; minors need a parent's consent. Not open to South Africa.",
    'What to Submit': 'Your film as .mp4 or .mov in HD, a still image (.jpeg), a short synopsis, a production journal describing the AI tools and the human creative input, and a director bio. Films in French or English, or with French or English subtitles; Road to Cannes entries also need an English-subtitled version. Music videos cannot be fully AI-generated and need an AI-detection report.',
    'Strongest Submission Tips': "Start the production journal early, because the jury wants to see where AI was used and what you did yourself. Get consent from anyone recognisable in the film, including AI likenesses and voices, as the rules require it. Read the rights terms: you keep ownership, but give WAIFF a free, non-exclusive licence for 36 months for screenings and promotion. Films entered in an earlier WAIFF edition are not eligible.",
    'CALENDAR REMINDER:': 'Entries close 15 January 2027, 23:59 GMT (01:59 SAST on 16 January). Closing ceremony in Abidjan on 19 February 2027.',
    og_image_url: 'https://worldaifilmfestival.com/wp-content/uploads/2026/04/vignette-teaser-2.webp',
    deadline_date: '2027-01-15',
    application_status: 'closing_soon',
    directory_destination: 'directory_ai',
    focus: 'both',
    geo_scope: 'pan_african',
    africa_relevance: 'For creators from or living in 10 West and Central African countries.',
  },
];

const ref = (await get('opportunities?select=*&id=eq.81'))[0] || {};
const columns = new Set(Object.keys(ref));
console.log('Reference row 81:', JSON.stringify({ title: ref.title, slug: ref.slug, category: ref.category, directory_destination: ref.directory_destination, focus: ref.focus, geo_scope: ref.geo_scope, status: ref.status, application_status: ref.application_status, logo: ref.logo ? 'set' : null, og_image_url: ref.og_image_url ? 'set' : null }));
const aiDest = await get('opportunities?select=category,directory_destination,focus&status=eq.approved&directory_destination=eq.directory_ai&limit=200');
const cats = {}; for (const r of aiDest) { const k = `${r.category}|${r.focus}`; cats[k] = (cats[k] || 0) + 1; }
console.log('Approved directory_ai rows by category|focus:', JSON.stringify(cats));
const topCat = Object.entries(cats).sort((a, b) => b[1] - a[1])[0]?.[0]?.split('|')[0];

for (const row of rows) {
  const out = { ...row, status: 'approved', votes: 0, last_verified_at: new Date().toISOString(), health: 'ok' };
  if (topCat && topCat !== 'null' && topCat !== 'undefined') out.category = topCat;
  for (const k of Object.keys(out)) if (columns.size && !columns.has(k)) { console.log(`  dropping unknown column ${k}`); delete out[k]; }
  // Dry run matched OMNI Sydney (id 89) and WAIFF Cannes 2026 (id 84): different events, so only an exact title or slug counts as a duplicate.
  const dup = await get(`opportunities?select=id,title,status,slug&or=(title.eq.${encodeURIComponent('"' + row.title + '"')},slug.eq.${row.slug})`);
  if (dup.length) { console.log(`EXISTS, skipping ${row.title}:`, JSON.stringify(dup)); continue; }
  if (!LIVE) { console.log(`DRY RUN would insert: ${row.title} (category ${out.category ?? 'none'})`); continue; }
  const r = await fetch(`${url}/rest/v1/opportunities`, { method: 'POST', headers: { ...headers, Prefer: 'return=representation' }, body: JSON.stringify(out) });
  const body = await r.text();
  if (!r.ok) { console.error(`INSERT failed ${row.title}: ${r.status} ${body}`); process.exitCode = 1; continue; }
  const [ins] = JSON.parse(body);
  console.log(`INSERTED id=${ins.id} slug=${ins.slug} status=${ins.status} dest=${ins.directory_destination} app=${ins.application_status} deadline=${ins.deadline_date}`);
}
