/**
 * FRA Weekly Newsletter — Automated Send Script
 *
 * Pulls opportunities from Supabase, generates a branded HTML newsletter,
 * and sends to all subscribers via Resend.
 *
 * Usage:
 *   node send_weekly_newsletter.mjs                 # generate + send
 *   node send_weekly_newsletter.mjs --dry-run       # generate only, no send
 *   node send_weekly_newsletter.mjs --preview        # write HTML to stdout
 *   node send_weekly_newsletter.mjs --resend-to-new  # resend latest edition to subscribers who missed it
 *
 * Requires .env.local with:
 *   NEXT_PUBLIC_SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY,
 *   RESEND_API_KEY, NEXT_PUBLIC_SITE_URL
 */

import { readFileSync, writeFileSync } from 'fs';

// ─── Config ──────────────────────────────────────────────────────────────────

const envFile = readFileSync('.env.local', 'utf-8');
const env = Object.fromEntries(
  envFile.split('\n').filter(l => l && !l.startsWith('#')).map(l => {
    const i = l.indexOf('=');
    return [l.slice(0, i).trim(), l.slice(i + 1).trim().replace(/^["']|["']$/g, '')];
  })
);

const supabaseUrl = env.NEXT_PUBLIC_SUPABASE_URL;
const supabaseKey = env.SUPABASE_SERVICE_ROLE_KEY || env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
const resendApiKey = env.RESEND_API_KEY;
const siteUrl = env.NEXT_PUBLIC_SITE_URL || 'https://film-resource-africa.com';

if (!supabaseUrl || !supabaseKey) { console.error('Missing Supabase env vars'); process.exit(1); }
if (!resendApiKey) { console.error('Missing RESEND_API_KEY'); process.exit(1); }

const args = process.argv.slice(2);
const DRY_RUN = args.includes('--dry-run');
const PREVIEW = args.includes('--preview');
const RESEND_TO_NEW = args.includes('--resend-to-new');
const TEST_SEND_EMAIL = (args.find(a => a.startsWith('--test-send=')) || '').split('=')[1] || null;
const FROM_EMAIL = 'Film Resource Africa <hello@film-resource-africa.com>';
const SEND_DELAY_MS = 600; // Resend free tier: ~2/sec

// ─── One-off featured content (manually curated per edition) ─────────────────

// Closed 5 October 2026.
const _WRITERS_SPOTLIGHT = {
  title: 'Writers Wanted — Paid Training Opportunity',
  description: 'Do you have a great Christmas story that could become an 11-minute animated short film? South African writers are invited to submit strong, original stories that scream “Christmas in Africa!”',
  training: 'Over an 8-week paid training programme, develop your story into an animated short screenplay while working with producers and artists and learning about the animated short film development process.',
  eligibility: 'Writers must be available for the full 8-week programme. Screenwriting or animation experience is a bonus, but not essential — the story is what matters most.',
  submissions: ['Your CV', 'Your story', 'One other writing sample', 'A motivation letter'],
  deadline: 'Monday 5 October 2026',
  interviews: '8 & 9 October 2026',
  startDate: '12 October 2026',
  contact: 'Charles',
  applyEmail: 'bittervrug@gmail.com',
  closing: 'If your story has heart, humour and a distinctly African Christmas flavour, this opportunity is for you.',
};

const ITC_OPPORTUNITY = null; // Expired 9 May 2026

// NFVF × Netherlands Film Fund — Thuthuka Co-Development Fund (2026 Cycle). Deadline 5 Oct 2026.
const _NFVF_OPPORTUNITY = {
  title: 'NFVF × Netherlands Film Fund — Thuthuka Co-Development Fund (2026 Cycle)',
  organisation: 'National Film and Video Foundation (NFVF) & Netherlands Film Fund',
  description: 'Joint co-development fund supporting South Africa–Netherlands feature documentary co-productions. Up to 4 projects selected per cycle (2 SA, 2 NL). Includes script coaching and mandatory workshops in Rotterdam, January 2027.',
  deadline: '5 October 2026',
  amount: '€40,000 per project',
  note: 'SA–Netherlands co-production teams only. Both a South African and a Dutch producer + director must be attached before applying.',
  applyUrl: 'https://www.nfvf.co.za/national-film-and-video-foundation-netherlands-film-fund-thuthuka-co-development-fund-call-5/',
  slug: 'nfvf-netherlands-thuthuka-co-development-fund-2026',
};

// Wall calendar feature: opens the issue above the headline (approved for #31, 1 January 2027).
// A month grid where the deadlines in this issue are circled and the try-it listing's day is
// filled in. Built in HTML (no image to host). Set to null to hide.
const CALENDAR_FEATURE = {
  month: '2027-01',                       // YYYY-MM shown on the calendar page
  eyebrow: 'NEW ON FRA',
  headline: 'Never miss a deadline',
  subline: 'Add any FRA deadline to your calendar in one tap.',
  body: [
    'Open listings on Film Resource Africa now have an "Add deadline to" row under the title. Pick Google Calendar, Apple Calendar or Outlook, and the closing date goes into your own calendar with a link back to the listing.',
    'Apple Calendar and Outlook also remind you a week before and the day before. Google Calendar uses your usual reminders. In this email, look for "Add deadline to Google Calendar" under listings with a set closing date.',
  ],
  tryIt: {
    slug: 'chroma-awards-elevenlabs',
    title: 'Chroma Awards Season 2',
    label: 'Chroma Awards, 7 January',
    date: '2027-01-07',                   // filled in red on the calendar
  },
  note: 'Dates can change, so always check the official page before you apply.',
};

const WRITERS_SPOTLIGHT = null;
const NFVF_OPPORTUNITY = null; // Closed 5 October 2026.

// Curated lead section: calls to plan for, in deadline order. Set to null to hide.
// FRA Weekly #31 (1 Jan 2027) lead cards, from the approved #31 samples (25-31 Dec).
// deadlineDate (one date or a list) only marks the wall calendar; the card shows `deadline`.
const FEATURED_CALLS = {
  heading: 'January deadlines',
  headline: 'New: AI in Film, plus Doha and NFVF close 6 January',
  subline: "Four January deadlines lead this week. Further down, our new AI in Film section: what changed for filmmakers worldwide, checked at source.",
  items: [
    {
      slug: 'doha-film-institute-dfi-grants-programme',
      title: 'Doha Film Institute Grants — Spring 2027',
      deadline: 'Open · Closes 6 January, 16:00 SAST',
      deadlineDate: '2027-01-06', // for the wall calendar
      summary: "Non-recoupable grants for development, production and post-production, in a short window that opened on 23 December. Open to MENA filmmakers, including North Africa, and to filmmakers from countries on DFI's non-MENA list, so check that list for your country first. Free to apply.",
      imageUrl: 'https://film-resource-africa.com/og-screenshots/38.jpg',
    },
    {
      slug: 'nfvf-international-bursary-for-film-and-tv-postgraduate-study-january-2027-intak',
      title: 'NFVF International Bursary 2027',
      deadline: 'Open · Closes 6 January, 17:00 SAST',
      deadlineDate: '2027-01-06', // for the wall calendar
      summary: "One bursary of up to R320,000 for a South African citizen or permanent resident accepted for full-time postgraduate film or TV study abroad from January 2027, in a programme no South African institution offers. Acting and live performance courses don't qualify, and travel isn't covered.",
      imageUrl: null,
    },
    {
      slug: 'durban-filmmart-pitch-and-finance-forum',
      title: 'Durban FilmMart Pitch and Finance Forum 2027',
      deadline: 'Open · Animation closes 10 January · Live action closes 31 January, 23:59 SAST',
      deadlineDate: ['2027-01-10', '2027-01-31'], // for the wall calendar
      summary: 'African projects in development pitch to co-producers, broadcasters and funds in Durban in July 2027. The producer, director or writer must hold African citizenship, and both a producer and a director must be attached. One representative per selected project gets a return economy flight and six nights\' accommodation. The application page still shows "closed" labels beside these open dates.',
      imageUrl: 'https://film-resource-africa.com/og-screenshots/17.jpg',
    },
    {
      slug: 'the-whickers-film-and-tv-funding-award-2027',
      title: 'The Whickers Film & TV Funding Award 2027',
      deadline: 'Open · Closes 22 January, 14:00 SAST',
      deadlineDate: '2027-01-22', // for the wall calendar
      summary: "£120,000 for a director's first feature documentary (50 minutes or more) at late development or early production, and £25,000 for the runner-up. Open worldwide, with a budget cap of £600,000 and an executive producer or mentor attached. The award is paid to a company or fiscal sponsor, not an individual. Free to enter.",
      imageUrl: 'https://www.whickerawards.com/wp-content/uploads/2018/02/film-and-tv-hero.jpg',
    },
  ],
};

// Curated short lists under the featured cards (#31). When set, they replace the automatic
// Closing Soon / Open / Just Added sections, as in the #30 send and the #31 samples. Rows with a
// deadlineDate get a "+ Add deadline to Google Calendar" link and a circle on the wall calendar.
// Set to null to go back to the automatic sections.
const LIST_SECTIONS = [
  // New on FRA this week and closing before #32 (added 31 Dec on Gerhard's "Add them"; dates from each
  // call's official page, checked 31 Dec, except DOCUBOX, whose portal didn't load: its dates rest on the
  // morning scan's check of DOCUBOX's own posts).
  { heading: 'New this week, closing soon', items: [
    { slug: 'hot-docs-2027', title: 'Hot Docs 2027 (late deadline)', note: 'Late deadline 4 January · Documentary festival in Toronto, 23 April to 2 May · Features need an Ontario premiere, shorts a Toronto premiere · Late fee CAD 70 to 165', deadlineDate: '2027-01-04' },
    { slug: 'docubox-2026-2027-open-call', title: 'DOCUBOX Open Call 2026/2027 (East Africa)', note: 'Closes 5 January, 22:59 SAST · Kenya, Tanzania, Uganda, Rwanda, Burundi, Ethiopia and DRC only · US$8,000 each for four shorts, US$20,000 each for three features', deadlineDate: '2027-01-05' },
    { slug: 'rapport-festival-of-film-2027', title: 'Rapport Festival of Film 2027 (late deadline)', note: 'Late deadline 5 January · Needs a Black or Sub-Saharan African diaspora member in a key role · London, 19–21 March · Late fee US$10 to 25', deadlineDate: '2027-01-05' },
  ]},
  { heading: 'Still open', items: [
    { slug: 'future-skills-film-project-2027-africa-future-skills-indaba', title: 'Future Skills Film Project 2027', note: 'Closes 15 January · Ages 18–28 in any African Union country · R3,000 and a mentor for a 3–5 minute documentary' , deadlineDate: '2027-01-15' },
    { slug: 'nfvf-ifas-south-african-delegation-to-series-mania-forum-2027', title: 'NFVF/IFAS South African delegation to Series Mania Forum 2027', note: 'Closes 15 January · NFVF Tier 1 producers with a TV series project · Lille, 23–25 March' , deadlineDate: '2027-01-15' },
    { slug: 'idfa-project-space-2027', title: 'IDFA Project Space 2027', note: 'Closes 1 February, 13:00 SAST · Paid mentorship (from €1,400) for a first or second feature documentary' , deadlineDate: '2027-02-01' },
    { slug: 'alternativa-film-festival-2027-open-call', title: 'Alternativa Film Festival 2027', note: 'Closes 1 March · Free · Shorts by African directors, features from Africa, Asia and Latin America · US$120,000 in prizes' , deadlineDate: '2027-03-01' },
    { slug: 'international-filmmaking-academy-13th-masterclass-bologna', title: 'International Filmmaking Academy Masterclass 2027, Bologna', note: 'Early fee of €5,000 until 31 March · Paid two-week course, 22 June to 5 July' },
    { slug: 'cinespace-short-film-competition-2027', title: 'CineSpace Short Film Competition 2027', note: 'Closes 1 August · Free · Shorts up to 10 minutes using NASA imagery · US$10,000 top prize' , deadlineDate: '2027-08-01' },
  ]},
  { heading: 'Also coming up', items: [
    { slug: 'sheffield-docfest-meetmarket', title: 'Sheffield DocFest MeetMarket 2027', note: 'Closes 25 January, 20:00 SAST' , deadlineDate: '2027-01-25' },
    { slug: 'torinofilmlab-co-production-fund', title: 'TorinoFilmLab Co-Production Fund 2027', note: 'Closes 8 February, 16:00 SAST' , deadlineDate: '2027-02-08' },
    { slug: 'idfa-bertha-fund-ibf', title: 'IDFA Bertha Fund Classic 2027', note: 'Entries open late December · Closes 10 February' , deadlineDate: '2027-02-10' },
    { slug: 'talents-durban', title: 'Talents Durban 2027', note: 'Closes 15 February · check the application page is open' , deadlineDate: '2027-02-15' },
  ]},
];

// AI in Film this week (#31): version 2 agreed for #31, every item checked at its original source on
// 28 Dec 2026 (sources: fra-weekly/fra-weekly-31-ai-in-film-v2.js in the project folder). FRA's own image
// cards are hosted on the site (public/news/ai31v2-*.jpg). Set to null to hide.
const AI_IN_FILM = {
  heading: 'AI in Film this week',
  subtitle: 'What changed for filmmakers, worldwide',
  stories: [
    {
      title: 'German voice actors get a new Netflix deal, and a split over AI training',
      body: "A new deal between Netflix and the actors' union BFFS starts on 1 January and runs to 2031. Netflix must get a voice actor's separate, explicit consent before it copies their voice with AI. Consent to AI training sits in each job's contract, with no agreed pay for it yet, and the union says refusing can cost you the job. The BBC reported on 26 December that actors are divided.",
      why: "Dubbing is how films travel across Africa's languages. Read every AI clause before you or your cast sign, for training as well as cloning.",
      // Link swapped 31 Dec to TNW's 26 Dec report (cites the BBC and BFFS), checked against every line above.
      url: 'https://thenextweb.com/news/german-voice-actors-netflix-ai-training-agreement',
      image: 'https://film-resource-africa.com/news/ai31v2-voice-consent.jpg',
      imageCredit: 'FRA Weekly',
    },
    {
      title: 'Michael used AI to change dialogue instead of reshooting',
      body: "Lionsgate used AI dubbing from Flawless on more than two dozen shots after the third act was reworked, Deadline and Variety reported on 22 December. Flawless itself collapsed in the autumn and its software was sold, Variety reported. Lionsgate declined to comment.",
      why: 'AI dubbing is now fixing problems on studio films, and the same tools could make dubbing African films into other languages cheaper.',
      url: 'https://au.variety.com/2026/film/news/lionsgate-used-flawless-ai-redub-michael-third-act-retooled-43963/',
      image: 'https://film-resource-africa.com/news/ai31v2-michael-dubbing.jpg',
      imageCredit: 'FRA Weekly',
    },
    {
      title: 'AI agents can now run cameras on set, with a person in charge',
      body: 'Osmo, a San Francisco production studio, has released free, open-source software that lets an AI agent check settings, log takes and roll ARRI, RED and Sony cameras together. It is read-only until a crew member switches it on, it can never erase or format a card, and its makers say someone who knows the camera must stay on set.',
      why: 'AI is moving from the edit suite onto the set, so decide now who on your crew signs off on what an agent can touch.',
      url: 'https://github.com/osmo-media/osmo-film-set-mcp',
      image: 'https://film-resource-africa.com/news/ai31v2-ai-on-set.jpg',
      imageCredit: 'FRA Weekly',
    },
  ],
  tool: {
    label: 'Tool note',
    text: 'Kling AI opened Kling 4.5 Preview to subscribers on 14 December. It makes up to 45 seconds of video in one go, with several shots, dialogue with lip sync, music and sound, and it adds 18 languages, including French and Arabic. A cheaper 480p draft mode lets you test an idea first.',
    url: 'https://kling.ai/blog/kling45preview-is-now-live-subscribers-get-early-access',
    image: 'https://film-resource-africa.com/news/ai31v2-kling-45.jpg',
    imageCredit: 'FRA Weekly',
  },
  call: {
    label: 'AI film call',
    text: 'Chroma Awards Season 2, run with ElevenLabs, takes AI films, music videos, ads and more made after 1 February 2026. Entries close 7 January at 11:45 PM Pacific time (09:45 SAST on 8 January), and the prizes add up to over US$450,000 in cash and travel.',
    url: 'https://chromaawards.com/',
    image: 'https://film-resource-africa.com/news/ai31v2-chroma-s2.jpg',
    imageCredit: 'FRA Weekly',
  },
};

// Parked for a future edition — no member spotlight this edition (AFX is the sole spotlight).
const _BEVERLY_MEMBER = {
  username: 'beverly-mitchell',
  name: 'Beverley Mitchell',
  avatarUrl: 'https://rcgynwcttgvqcnbyfhiz.supabase.co/storage/v1/object/public/member-images/d212a38d-553e-4893-92fd-a6a4c6cfdef3/avatar/1781089568866.jpg',
  disciplines: 'Story Development Specialist · Writer · Producer',
  location: 'Durban, South Africa',
  bio: 'A storyteller with 30+ years in film and television across Africa, Europe and the Caribbean — showrunner, writer, script editor, line producer and development executive, with a focus on scripted drama, international co-productions, and stories of identity and memory. She has led Writers&rsquo; Rooms in Kenya, Nigeria, Rwanda, South Africa and Ghana, as well as Guadeloupe and Martinique.',
  reelUrl: null,
  website: null,
};

const FEATURED_MEMBER = null; // No member spotlight this edition — AFX is the sole spotlight.

// Directory listing spotlight (overrides FEATURED_MEMBER when set).
// Parked for a future edition — no directory spotlight this edition (AFX is the lead).
const _COLSTAR_LISTING = {
  id: 76,
  name: 'Colstar Production Ltd',
  category: 'Commercial',
  description: 'Colstar Production Ltd is a leading media and event production company in Nairobi, Kenya, specializing in professional videography, photography, corporate event coverage, and livestreaming services. We help businesses and organizations elevate their brand visibility through creative storytelling, digital marketing strategies, and high-quality content creation. From corporate profiles and proposals to dynamic social media campaigns, Colstar delivers innovative solutions that inspire audiences and drive engagement.',
  country: 'Kenya',
  city: 'Nairobi',
  website: 'https://colstar.co.ke/',
  logoUrl: 'https://rcgynwcttgvqcnbyfhiz.supabase.co/storage/v1/object/public/directory-logos/logos/1776757693712-9dk52a.png',
  yearFounded: 2019,
  speciality: 'Documentaries, Promos, Film',
  notableProjects: null,
};

// Parked — featured in the 13 July edition.
const _SLATEONE_LISTING = {
  id: 2,
  name: 'SlateOne.Studio',
  category: 'Script Breakdown + Scheduling',
  description: 'SlateOne helps film productions turn scripts into production-ready intelligence: schedule-ready breakdowns plus story intelligence (character & emotional arcs, narrative beats, prop & VFX requirements) produced for both traditional shoots and AI-driven productions. We do the heavy parsing so producers can plan, schedule, budget, and automate work faster and with fewer surprises, while giving creatives clearer insight into story structure.',
  country: 'South Africa',
  city: 'Cape Town, Western Cape',
  website: 'https://www.slateone.studio',
  logoUrl: 'https://rcgynwcttgvqcnbyfhiz.supabase.co/storage/v1/object/public/directory-logos/logos/1773737758116-gkoxa9.jpeg',
  yearFounded: null,
  speciality: null,
  notableProjects: null,
};

// No directory listing spotlight this edition — NFVF opportunity is the lead featured card.
const FEATURED_LISTING = null;

// News story spotlight (lead card). Set to null to hide.
const NEWS_SPOTLIGHT = null; // Parked — Directory Spotlight (HereYouGo.co) is the lead this edition.

// AFX video spotlight (top featured card). Set enabled:false to hide.
// The GIF must be deployed to production at `${siteUrl}/afx-teaser.gif` (public/afx-teaser.gif).
const AFX_SPOTLIGHT = {
  enabled: false, // Parked — the Cannes Lions news story is the spotlight this edition.
  gifUrl: `${siteUrl}/afx-teaser.gif`,
  gifWidth: 600,
  gifHeight: 333,
  eyebrow: 'Spotlight · New',
  headline: 'Introducing AFX — the African Film Exchange',
  blurb: 'A marketplace where vetted producers and companies put their pipeline in front of film financiers.',
  ctaLine: "Now inviting producers to join. Tell us where you're at:",
  mailto: 'hello@film-resource-africa.com',
  tiers: [
    { label: 'Emerging', note: '0 films produced' },
    { label: 'Rising', note: '1–2 films produced' },
    { label: 'Established', note: '3+ films produced' },
  ],
};

// This edition carries opportunities only: no news, community stories, industry directory or pro tip.
const OPPORTUNITIES_ONLY = true;

// ─── Supabase REST helpers ───────────────────────────────────────────────────

const headers = { apikey: supabaseKey, Authorization: `Bearer ${supabaseKey}` };

async function supabaseGet(table, query) {
  const res = await fetch(`${supabaseUrl}/rest/v1/${table}?${query}`, { headers });
  if (!res.ok) throw new Error(`Supabase GET ${table} failed: ${res.status} ${await res.text()}`);
  return res.json();
}

async function supabasePost(table, body) {
  const res = await fetch(`${supabaseUrl}/rest/v1/${table}`, {
    method: 'POST',
    headers: { ...headers, 'Content-Type': 'application/json', Prefer: 'return=representation' },
    body: JSON.stringify(body),
  });
  if (!res.ok) throw new Error(`Supabase POST ${table} failed: ${res.status} ${await res.text()}`);
  return res.json();
}

async function supabasePatch(table, match, body) {
  const res = await fetch(`${supabaseUrl}/rest/v1/${table}?${match}`, {
    method: 'PATCH',
    headers: { ...headers, 'Content-Type': 'application/json', Prefer: 'return=minimal' },
    body: JSON.stringify(body),
  });
  if (!res.ok) throw new Error(`Supabase PATCH ${table} failed: ${res.status} ${await res.text()}`);
}

// ─── Resend helper ───────────────────────────────────────────────────────────

async function sendEmail(to, subject, html) {
  const res = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { Authorization: `Bearer ${resendApiKey}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ from: FROM_EMAIL, to: [to], subject, html }),
  });
  if (!res.ok) {
    const err = await res.text();
    throw new Error(`Resend failed (${res.status}): ${err}`);
  }
  return res.json();
}

// ─── Data fetching ───────────────────────────────────────────────────────────

async function fetchClosingSoon() {
  // Any open/closing_soon opportunity whose deadline falls within the next 14 days
  const today = new Date().toISOString().split('T')[0];
  const twoWeeksOut = new Date();
  twoWeeksOut.setDate(twoWeeksOut.getDate() + 14);
  const maxDate = twoWeeksOut.toISOString().split('T')[0];
  return supabaseGet(
    'opportunities',
    `status=eq.approved&application_status=in.(open,closing_soon)&deadline_date=gte.${today}&deadline_date=lte.${maxDate}&order=deadline_date.asc&limit=5`
  );
}

async function fetchNewlyOpen() {
  const today = new Date().toISOString().split('T')[0];
  return supabaseGet(
    'opportunities',
    `status=eq.approved&application_status=eq.open&or=(deadline_date.gte.${today},deadline_date.is.null)&order=id.desc&limit=5`
  );
}

async function fetchJustAdded() {
  const twoWeeksAgo = new Date();
  twoWeeksAgo.setDate(twoWeeksAgo.getDate() - 30);
  const dateStr = twoWeeksAgo.toISOString();
  const today = new Date().toISOString().split('T')[0];
  return supabaseGet(
    'opportunities',
    `status=eq.approved&created_at=gte.${dateStr}&or=(deadline_date.gte.${today},deadline_date.is.null)&order=created_at.desc&limit=5`
  );
}

async function fetchRecentNews() {
  // Fetch a larger pool, then prioritise Africa-focused stories
  let pool = await supabaseGet('news', 'status=eq.published&order=published_at.desc&limit=30');
  // Exclude the spotlighted story so it doesn't consume one of the news slots
  if (NEWS_SPOTLIGHT) pool = pool.filter(n => n.slug !== NEWS_SPOTLIGHT.slug);
  // Exclude articles with no image — broken/null images render poorly in the newsletter
  pool = pool.filter(n => n.image_url);
  const africaRe = /africa|nigeria|kenya|south.afric|ghana|ethiopi|senegal|morocco|egypt|congo|tanzania|rwanda|sudan|cameroon|uganda|mozambi|zimbabwe|namibia|botswana|burkina|mali[^c]|ivory.coast|côte.d.ivoire|algeri|tunis|zanzibar|nairobi|lagos|johannesburg|joburg|accra|addis|dakar|casablanca|luanda|nollywood|fespaco|showmax|multichoice|canal\+|dstv|nfvf|safta|amaa|durban|fame.week|cape.town|hubert.bals|idfa.bertha|realness|docubox|wunmi.mosaku|michaela.coel|haile.gerima/i;
  const africa = pool.filter(n => africaRe.test(`${n.title} ${n.summary || ''}`));
  const other = pool.filter(n => !africaRe.test(`${n.title} ${n.summary || ''}`));
  // Lead with up to 3 Africa stories, fill remaining slots with general news
  const MAX_NEWS = 5;
  const picked = africa.slice(0, MAX_NEWS);
  if (picked.length < MAX_NEWS) {
    picked.push(...other.slice(0, MAX_NEWS - picked.length));
  }
  return picked;
}

async function fetchProTip() {
  // Get the least-used pro tip
  const tips = await supabaseGet(
    'newsletter_pro_tips',
    'order=used_count.asc,last_used_at.asc.nullsfirst&limit=1'
  );
  if (tips.length > 0) {
    // Mark as used
    await supabasePatch(
      'newsletter_pro_tips',
      `id=eq.${tips[0].id}`,
      { used_count: (tips[0].used_count || 0) + 1, last_used_at: new Date().toISOString() }
    );
    return tips[0];
  }
  return null;
}

async function fetchCallSheetListings() {
  // Approved call sheet listings from the last 7 days
  const oneWeekAgo = new Date();
  oneWeekAgo.setDate(oneWeekAgo.getDate() - 7);
  const dateStr = oneWeekAgo.toISOString();
  return supabaseGet(
    'call_sheet_listings',
    `status=eq.approved&created_at=gte.${dateStr}&order=created_at.desc&limit=5`
  );
}

async function fetchCommunitySpotlights() {
  const oneWeekAgo = new Date();
  oneWeekAgo.setDate(oneWeekAgo.getDate() - 60); // widened: no new spotlights in last 7 days
  const dateStr = oneWeekAgo.toISOString();
  return supabaseGet(
    'news',
    `category=eq.community_spotlight&status=eq.published&published_at=gte.${dateStr}&order=published_at.desc&limit=3`
  );
}

async function fetchPartners() {
  return supabaseGet('partners', 'status=eq.approved&order=sort_order.asc&limit=10');
}

async function fetchIndustryListings() {
  return supabaseGet(
    'directory_listings',
    'status=eq.approved&order=created_at.desc&limit=5&select=id,name,category,description,country,city,website,logo_url'
  );
}

async function fetchSubscribers() {
  return supabaseGet('newsletter_subscriptions', 'select=id,email,unsubscribe_token&unsubscribed=eq.false&order=created_at.asc');
}

// ─── Date helpers ────────────────────────────────────────────────────────────

function formatDate(dateStr) {
  if (!dateStr) return '';
  const d = new Date(dateStr);
  if (isNaN(d.getTime())) return dateStr;
  return d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
}

function getWeekLabel() {
  const now = new Date();
  const day = now.getDate();
  const month = now.toLocaleDateString('en-GB', { month: 'long' });
  const year = now.getFullYear();
  return `${day} ${month} ${year}`;
}

function getISOWeek() {
  const now = new Date();
  const yearStart = new Date(now.getFullYear(), 0, 1);
  const weekNo = Math.ceil(((now - yearStart) / 86400000 + yearStart.getDay() + 1) / 7);
  return `${now.getFullYear()}-W${String(weekNo).padStart(2, '0')}`;
}

// ─── HTML Template ───────────────────────────────────────────────────────────

function escapeHtml(str) {
  if (!str) return '';
  return str.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function truncate(str, maxLen = 120) {
  if (!str || str.length <= maxLen) return str || '';
  return str.slice(0, maxLen).replace(/\s+\S*$/, '') + '…';
}

/**
 * Wrap a URL through the click-tracking redirect endpoint.
 * Uses {{NEWSLETTER_ID}} and {{SEND_ID}} placeholders that are replaced
 * per-subscriber at send time for individual attribution.
 * Tracks ALL links (internal + external) unlike the old UTM-only approach.
 *
 * @param {string} url - Destination URL (internal or external)
 * @param {string} label - Human-readable link label for analytics (e.g. 'closing_soon', 'news', 'partner_cta')
 * @returns {string} Tracking URL that redirects through /api/track/click
 */
function trackUrl(url, label = '') {
  const encoded = encodeURIComponent(url);
  let trackingUrl = `${siteUrl}/api/track/click?url=${encoded}&nid={{NEWSLETTER_ID}}&sid={{SEND_ID}}&c=weekly_digest`;
  if (label) trackingUrl += `&label=${encodeURIComponent(label)}`;
  return trackingUrl;
}

/**
 * Prefilled Google Calendar link for an opportunity's deadline (all-day event on
 * deadline_date). Mirrors src/lib/calendar.ts; returns '' when there is no usable
 * future date. Kept short: email clients and Google cap long URLs.
 */
function googleCalendarLink(opp) {
  const day = (opp.deadline_date || '').slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return '';
  const today = new Date().toISOString().split('T')[0];
  if (day < today) return '';
  const [y, m, d] = day.split('-').map(Number);
  const start = day.replace(/-/g, '');
  const end = new Date(Date.UTC(y, m - 1, d + 1)).toISOString().slice(0, 10).replace(/-/g, '');
  const pageUrl = opp.slug ? `${siteUrl}/opportunities/${opp.slug}` : `${siteUrl}/#directory`;
  const written = (opp['Next Deadline'] || '').replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();
  const details = [
    written ? `Deadline: ${truncate(written, 140)}` : null,
    `Full details and how to apply: ${pageUrl}`,
    'Always check the official page before applying, as dates can change.',
    'From Film Resource Africa',
  ].filter(Boolean).join('\n\n');
  const params = new URLSearchParams({
    action: 'TEMPLATE',
    text: `Deadline: ${(opp.title || '').trim()}`,
    dates: `${start}/${end}`,
    details,
  });
  return `https://calendar.google.com/calendar/render?${params.toString()}`;
}

function buildOpportunityRow(opp, tagColor, tagLabel) {
  const today = new Date().toISOString().split('T')[0];
  const isDueToday = opp.deadline_date === today;
  const title = escapeHtml(opp.title);
  const deadline = opp.deadline_date ? formatDate(opp.deadline_date) : (opp['Next Deadline'] ? escapeHtml(truncate(opp['Next Deadline'], 60)) : '');
  const deadlineHtml = isDueToday
    ? `<span style="color:#eb5757;font-size:12px;font-weight:700;">&#9200; Deadline TODAY</span>`
    : (deadline ? `<span style="color:#8c8c8c;font-size:12px;">${deadline}</span>` : '');
  const desc = escapeHtml(truncate(opp['What Is It?'], 100));
  const cost = escapeHtml(opp.Cost || '');
  const applyLink = opp['Apply:'] || '';
  const linkMatch = applyLink.match(/(https?:\/\/[^\s|]+|[\w.-]+\.[a-z]{2,}[^\s|]*)/i);
  const rawUrl = linkMatch ? (linkMatch[0].startsWith('http') ? linkMatch[0] : `https://${linkMatch[0]}`) : `${siteUrl}/#directory`;
  const url = trackUrl(rawUrl, tagLabel || 'opportunity');
  const calendarLink = googleCalendarLink(opp);
  const calendarUrl = calendarLink ? trackUrl(calendarLink, `add_to_calendar_${tagLabel || 'opportunity'}`) : '';
  const tag = tagLabel ? `<span style="display:inline-block;font-size:10px;font-weight:600;text-transform:uppercase;letter-spacing:0.5px;color:${tagColor};background:${tagColor}12;padding:2px 8px;border-radius:4px;margin-right:6px;">${tagLabel}</span>` : '';

  return `
    <tr>
      <td style="padding:12px 16px;border-bottom:1px solid #f0f0f0;">
        ${tag}${deadlineHtml}
        <br/><a href="${escapeHtml(url)}" style="color:#37352f;font-weight:600;font-size:15px;text-decoration:none;line-height:1.5;">${title}</a>
        ${desc ? `<br/><span style="color:#787774;font-size:13px;line-height:1.5;">${desc}</span>` : ''}
        ${cost && cost !== 'Free' ? `<br/><span style="color:#787774;font-size:12px;">${cost}</span>` : ''}
        ${calendarUrl ? `<br/><a href="${escapeHtml(calendarUrl)}" style="color:#9b6a1d;font-size:12px;font-weight:600;text-decoration:none;">+ Add deadline to Google Calendar</a>` : ''}
      </td>
    </tr>`;
}

function buildSectionHeading(title, subtitle) {
  return `
    <tr>
      <td style="padding:32px 16px 8px 16px;">
        <h2 style="margin:0;font-size:12px;font-weight:700;text-transform:uppercase;letter-spacing:1.2px;color:#37352f;">
          ${escapeHtml(title)}
        </h2>
        ${subtitle ? `<p style="margin:2px 0 0;font-size:12px;color:#9b9a97;">${escapeHtml(subtitle)}</p>` : ''}
      </td>
    </tr>`;
}

function buildITCFeaturedCard(itc, siteUrl) {
  const docUrl = trackUrl(itc.docUrl, 'itc_featured');
  const mailtoUrl = `mailto:${itc.applyEmail}?subject=Expression%20of%20Interest%20%E2%80%94%20ITC%20Film%20Mentorship`;
  return `
    <tr>
      <td style="padding:24px 16px 0;">
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0"
          style="background:#eef4ff;border:1px solid #b8d0f8;border-radius:10px;overflow:hidden;">
          <tr>
            <td style="padding:16px 20px 6px;">
              <span style="display:inline-block;font-size:10px;font-weight:700;text-transform:uppercase;letter-spacing:1px;color:#2f6be8;background:#d6e6ff;padding:3px 10px;border-radius:4px;">
                Featured Opportunity · ITC
              </span>
            </td>
          </tr>
          <tr>
            <td style="padding:4px 20px 0;">
              <a href="${escapeHtml(docUrl)}" style="color:#1a3a6e;font-weight:700;font-size:16px;text-decoration:none;line-height:1.4;">
                ${escapeHtml(itc.title)}
              </a>
            </td>
          </tr>
          <tr>
            <td style="padding:4px 20px 0;">
              <span style="font-size:12px;color:#5574a6;font-weight:600;">${escapeHtml(itc.organisation)}</span>
            </td>
          </tr>
          <tr>
            <td style="padding:8px 20px 0;">
              <p style="margin:0;font-size:13px;color:#2a3a5c;line-height:1.6;">${escapeHtml(itc.description)}</p>
            </td>
          </tr>
          <tr>
            <td style="padding:10px 20px 4px;">
              <span style="font-size:12px;color:#2f6be8;font-weight:600;">&#128197; Deadline: ${escapeHtml(itc.deadline)}</span>
              <span style="font-size:12px;color:#5574a6;margin-left:12px;">&#128181; ${escapeHtml(itc.rate)}</span>
            </td>
          </tr>
          <tr>
            <td style="padding:6px 20px 10px;">
              <p style="margin:0;padding:10px 14px;background:#fdf3f3;border-left:3px solid #eb5757;border-radius:0 6px 6px 0;font-size:12px;color:#5c2b2b;line-height:1.6;">
                <strong>&#9888;&#65039; Organisations only</strong> — individual applications are not accepted directly by ITC.
              </p>
            </td>
          </tr>
          <tr>
            <td style="padding:4px 20px 10px;">
              <p style="margin:0;padding:10px 14px;background:#f0f7ff;border-left:3px solid #2f6be8;border-radius:0 6px 6px 0;font-size:12px;color:#1a3a6e;line-height:1.6;">
                <strong>&#127775; Individual filmmaker?</strong> FRA can submit on your behalf as an organisational applicant — a benefit for FRA members.
                <a href="mailto:hello@film-resource-africa.com?subject=FRA%20Membership%20%E2%80%94%20ITC%20Application%20Support" style="color:#2f6be8;font-weight:600;text-decoration:none;white-space:nowrap;">Get in touch &rarr;</a>
              </p>
            </td>
          </tr>
          <tr>
            <td style="padding:4px 20px 18px;">
              <a href="${escapeHtml(docUrl)}"
                style="display:inline-block;background:#2f6be8;color:#ffffff;font-weight:600;font-size:13px;text-decoration:none;padding:8px 18px;border-radius:6px;margin-right:8px;">
                View all positions &rarr;
              </a>
              <a href="${escapeHtml(mailtoUrl)}"
                style="display:inline-block;color:#2f6be8;font-weight:600;font-size:13px;text-decoration:none;padding:8px 0;">
                Email to apply
              </a>
            </td>
          </tr>
        </table>
      </td>
    </tr>`;
}

function buildWritersSpotlightCard(spotlight) {
  if (!spotlight) return '';
  const applyUrl = `mailto:${spotlight.applyEmail}`;
  return `
    <tr>
      <td style="padding:24px 16px 0;">
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0"
          style="background:#f0faf4;border:1px solid #a3d9b8;border-radius:10px;overflow:hidden;">
          <tr><td style="padding:16px 20px 6px;">
            <span style="display:inline-block;font-size:10px;font-weight:700;text-transform:uppercase;letter-spacing:1px;color:#1a7a46;background:#c8efd8;padding:3px 10px;border-radius:4px;">Main Spotlight &middot; Paid Training</span>
          </td></tr>
          <tr><td style="padding:4px 20px 0;">
            <a href="${escapeHtml(applyUrl)}" style="color:#0f4a2b;font-weight:700;font-size:20px;text-decoration:none;line-height:1.4;">${escapeHtml(spotlight.title)}</a>
          </td></tr>
          <tr><td style="padding:8px 20px 0;">
            <p style="margin:0;font-size:13px;color:#1a3a28;line-height:1.6;">${escapeHtml(spotlight.description)}</p>
            <p style="margin:8px 0 0;font-size:13px;color:#1a3a28;line-height:1.6;">${escapeHtml(spotlight.training)}</p>
            <p style="margin:8px 0 0;font-size:13px;color:#1a3a28;line-height:1.6;">${escapeHtml(spotlight.eligibility)}</p>
          </td></tr>
          <tr><td style="padding:12px 20px 0;font-size:13px;color:#1a3a28;line-height:1.6;">
            <strong>To apply, send:</strong>
            <ul style="margin:4px 0 0;padding-left:20px;">${spotlight.submissions.map(item => `<li>${escapeHtml(item)}</li>`).join('')}</ul>
          </td></tr>
          <tr><td style="padding:12px 20px 0;">
            <p style="margin:0;font-size:13px;color:#eb5757;font-weight:700;line-height:1.6;">Deadline: ${escapeHtml(spotlight.deadline)}</p>
            <p style="margin:4px 0 0;font-size:13px;color:#1a3a28;line-height:1.6;">Interviews: ${escapeHtml(spotlight.interviews)}<br/>Course starts: ${escapeHtml(spotlight.startDate)}</p>
          </td></tr>
          <tr><td style="padding:12px 20px 0;">
            <p style="margin:0;font-size:13px;color:#1a3a28;line-height:1.6;">${escapeHtml(spotlight.closing)}</p>
            <p style="margin:8px 0 0;font-size:13px;color:#1a3a28;line-height:1.6;">Apply to ${escapeHtml(spotlight.contact)}: <a href="${escapeHtml(applyUrl)}" style="color:#1a7a46;font-weight:600;text-decoration:underline;">${escapeHtml(spotlight.applyEmail)}</a></p>
          </td></tr>
          <tr><td style="padding:14px 20px 18px;">
            <a href="${escapeHtml(applyUrl)}" style="display:inline-block;background:#1a7a46;color:#ffffff;font-weight:600;font-size:13px;text-decoration:none;padding:8px 18px;border-radius:6px;">Apply by email &rarr;</a>
          </td></tr>
        </table>
      </td>
    </tr>`;
}

function buildNfvfFeaturedCard(nfvf, siteUrl) {
  const applyUrl = trackUrl(nfvf.applyUrl, 'nfvf_featured');
  const oppUrl = trackUrl(`${siteUrl}/opportunities/${nfvf.slug}`, 'nfvf_featured_detail');
  return `
    <tr>
      <td style="padding:24px 16px 0;">
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0"
          style="background:#f0faf4;border:1px solid #a3d9b8;border-radius:10px;overflow:hidden;">
          <tr>
            <td style="padding:16px 20px 6px;">
              <span style="display:inline-block;font-size:10px;font-weight:700;text-transform:uppercase;letter-spacing:1px;color:#1a7a46;background:#c8efd8;padding:3px 10px;border-radius:4px;">
                Featured Opportunity &middot; NFVF
              </span>
            </td>
          </tr>
          <tr>
            <td style="padding:4px 20px 0;">
              <a href="${escapeHtml(oppUrl)}" style="color:#0f4a2b;font-weight:700;font-size:16px;text-decoration:none;line-height:1.4;">
                ${escapeHtml(nfvf.title)}
              </a>
            </td>
          </tr>
          <tr>
            <td style="padding:4px 20px 0;">
              <span style="font-size:12px;color:#2a7a52;font-weight:600;">${escapeHtml(nfvf.organisation)}</span>
            </td>
          </tr>
          <tr>
            <td style="padding:8px 20px 0;">
              <p style="margin:0;font-size:13px;color:#1a3a28;line-height:1.6;">${escapeHtml(nfvf.description)}</p>
            </td>
          </tr>
          <tr>
            <td style="padding:10px 20px 4px;">
              <span style="font-size:12px;color:#eb5757;font-weight:700;">&#128197; Closing: ${escapeHtml(nfvf.deadline)}</span>
              <span style="font-size:12px;color:#2a7a52;margin-left:12px;font-weight:600;">&#128181; ${escapeHtml(nfvf.amount)}</span>
            </td>
          </tr>
          <tr>
            <td style="padding:6px 20px 10px;">
              <p style="margin:0;padding:10px 14px;background:#fff8e1;border-left:3px solid #f5a623;border-radius:0 6px 6px 0;font-size:12px;color:#5c3d00;line-height:1.6;">
                <strong>&#9888;&#65039; Companies only</strong> &mdash; ${escapeHtml(nfvf.note)}
              </p>
            </td>
          </tr>
          <tr>
            <td style="padding:4px 20px 18px;">
              <a href="${escapeHtml(applyUrl)}"
                style="display:inline-block;background:#1a7a46;color:#ffffff;font-weight:600;font-size:13px;text-decoration:none;padding:8px 18px;border-radius:6px;margin-right:8px;">
                Apply on NFVF Portal &rarr;
              </a>
              <a href="${escapeHtml(oppUrl)}"
                style="display:inline-block;color:#1a7a46;font-weight:600;font-size:13px;text-decoration:none;padding:8px 0;">
                Full details
              </a>
            </td>
          </tr>
        </table>
      </td>
    </tr>`;
}

function buildMemberSpotlightCard(member) {
  if (!member) return '';
  const profileUrl = trackUrl(`${siteUrl}/m/${member.username}`, 'member_spotlight');
  const avatarHtml = member.avatarUrl
    ? `<td style="vertical-align:middle;padding-right:14px;">
        <img src="${escapeHtml(member.avatarUrl)}" alt="${escapeHtml(member.name)}" width="64" height="64" style="width:64px;height:64px;border-radius:8px;object-fit:contain;background:#ffffff;display:block;" />
       </td>`
    : '';
  let buttons = `<a href="${escapeHtml(profileUrl)}" style="display:inline-block;background:#37352f;color:#ffffff;font-weight:600;font-size:13px;text-decoration:none;padding:9px 22px;border-radius:6px;margin-right:8px;">View profile &rarr;</a>`;
  if (member.reelUrl) {
    buttons += `\n<a href="${escapeHtml(trackUrl(member.reelUrl, 'member_reel'))}" style="display:inline-block;background:#ffffff;color:#37352f;border:1px solid #d6d4cc;font-weight:600;font-size:13px;text-decoration:none;padding:8px 20px;border-radius:6px;">Watch reel</a>`;
  }
  if (member.website) {
    buttons += `\n<a href="${escapeHtml(trackUrl(member.website, 'member_website'))}" style="display:inline-block;color:#2f80ed;font-weight:600;font-size:13px;text-decoration:none;padding:8px 12px;">Website &rarr;</a>`;
  }
  return `
    <tr>
      <td style="padding:8px 24px 0;">
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border:1px solid #e8e8e8;border-radius:12px;overflow:hidden;background:#fafaf8;">
          <tr><td style="padding:20px 22px 6px;">
            <p style="margin:0;font-size:10px;font-weight:700;text-transform:uppercase;letter-spacing:1.5px;color:#9b9a97;">Founding Member Spotlight</p>
          </td></tr>
          <tr><td style="padding:8px 22px 4px;">
            <table role="presentation" cellpadding="0" cellspacing="0"><tr>
              ${avatarHtml}
              <td style="vertical-align:middle;">
                <a href="${escapeHtml(profileUrl)}" style="color:#37352f;text-decoration:none;font-size:20px;font-weight:700;">${escapeHtml(member.name)}</a>
                <p style="margin:4px 0 0;font-size:13px;color:#787774;">${escapeHtml(member.disciplines)} &middot; ${escapeHtml(member.location)}</p>
              </td>
            </tr></table>
          </td></tr>
          <tr><td style="padding:14px 22px 4px;">
            <p style="margin:0;font-size:14px;line-height:1.6;color:#37352f;">${member.bio}</p>
          </td></tr>
          <tr><td style="padding:14px 22px 20px;">
            ${buttons}
          </td></tr>
        </table>
      </td>
    </tr>`;
}

function buildAfxSpotlightCard(afx) {
  if (!afx || !afx.enabled) return '';
  const afxUrl = trackUrl(`${siteUrl}/afx`, 'afx_spotlight');
  const ochre = '#d98e2b';
  const ink = '#1f1813';

  // Three producer-tier mailto buttons — replies self-segment by subject line.
  const tierButtons = afx.tiers.map((t) => {
    const subject = encodeURIComponent(`AFX Producer — ${t.label} (${t.note})`);
    const body = encodeURIComponent(`Hi FRA team,\n\nI'd like to join AFX as a ${t.label.toLowerCase()} producer (${t.note}).\n\nName:\nCompany (if any):\nCountry:\nA line about my slate:\n`);
    const href = `mailto:${afx.mailto}?subject=${subject}&body=${body}`;
    return `
      <td style="padding:5px;" align="center">
        <a href="${href}" style="display:block;background:#fffdf8;border:1.5px solid ${ochre};border-radius:10px;padding:12px 10px;text-decoration:none;">
          <span style="display:block;font-size:15px;font-weight:700;color:${ink};">${escapeHtml(t.label)}</span>
          <span style="display:block;font-size:11px;color:#8a5a12;margin-top:3px;">${escapeHtml(t.note)}</span>
        </a>
      </td>`;
  }).join('');

  return `
    <tr>
      <td style="padding:8px 24px 0;">
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border:1px solid #ece4d4;border-radius:14px;overflow:hidden;background:#faf7f0;">
          <tr><td style="padding:20px 22px 10px;">
            <p style="margin:0;font-size:10px;font-weight:700;text-transform:uppercase;letter-spacing:1.5px;color:${ochre};">${escapeHtml(afx.eyebrow)}</p>
          </td></tr>
          <tr><td style="padding:0 22px;" align="center">
            <a href="${escapeHtml(afxUrl)}" style="text-decoration:none;">
              <img src="${escapeHtml(afx.gifUrl)}" alt="AFX — African Film Exchange" width="${afx.gifWidth}" height="${afx.gifHeight}" style="width:100%;max-width:${afx.gifWidth}px;height:auto;display:block;border-radius:12px;border:1px solid #ece4d4;" />
            </a>
          </td></tr>
          <tr><td style="padding:16px 22px 4px;">
            <a href="${escapeHtml(afxUrl)}" style="color:${ink};text-decoration:none;font-size:21px;font-weight:700;line-height:1.25;">${escapeHtml(afx.headline)}</a>
          </td></tr>
          <tr><td style="padding:10px 22px 4px;">
            <p style="margin:0;font-size:14px;line-height:1.6;color:#4a4038;">${escapeHtml(afx.blurb)}</p>
          </td></tr>
          <tr><td style="padding:16px 22px 6px;">
            <p style="margin:0;font-size:13px;font-weight:600;color:${ink};">${escapeHtml(afx.ctaLine)}</p>
          </td></tr>
          <tr><td style="padding:4px 17px 20px;">
            <table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr>${tierButtons}</tr></table>
          </td></tr>
        </table>
      </td>
    </tr>`;
}

function buildNewsSpotlightCard(story) {
  if (!story) return '';
  const storyUrl = trackUrl(story.slug ? `${siteUrl}/news/${story.slug}` : `${siteUrl}/news`, 'news_spotlight');
  const imageHtml = story.imageUrl
    ? `<tr><td style="padding:0 22px;" align="center">
        <a href="${escapeHtml(storyUrl)}" style="text-decoration:none;">
          <img src="${escapeHtml(story.imageUrl)}" alt="${escapeHtml(story.title)}" width="552" style="width:100%;max-width:552px;height:auto;display:block;border-radius:10px;border:1px solid #e8e8e8;" />
        </a>
      </td></tr>`
    : '';
  return `
    <tr>
      <td style="padding:8px 24px 0;">
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border:1px solid #e8e8e8;border-radius:12px;overflow:hidden;background:#fafaf8;">
          <tr><td style="padding:20px 22px 12px;">
            <p style="margin:0;font-size:10px;font-weight:700;text-transform:uppercase;letter-spacing:1.5px;color:#9b9a97;">Spotlight &middot; ${escapeHtml(story.category || 'Industry News')}</p>
          </td></tr>
          ${imageHtml}
          <tr><td style="padding:16px 22px 4px;">
            <a href="${escapeHtml(storyUrl)}" style="color:#37352f;text-decoration:none;font-size:20px;font-weight:700;line-height:1.3;">${escapeHtml(story.title)}</a>
          </td></tr>
          <tr><td style="padding:10px 22px 4px;">
            <p style="margin:0;font-size:14px;line-height:1.6;color:#37352f;">${escapeHtml(story.summary)}</p>
          </td></tr>
          <tr><td style="padding:16px 22px 20px;">
            <a href="${escapeHtml(storyUrl)}" style="display:inline-block;background:#37352f;color:#ffffff;font-weight:600;font-size:13px;text-decoration:none;padding:9px 22px;border-radius:6px;">Read the full story &rarr;</a>
          </td></tr>
        </table>
      </td>
    </tr>`;
}

function buildListingSpotlightCard(listing) {
  if (!listing) return '';
  const websiteUrl = listing.website ? trackUrl(listing.website, 'listing_spotlight_website') : null;
  const directoryUrl = trackUrl(`${siteUrl}/industry`, 'listing_spotlight_profile');
  const location = [listing.city, listing.country].filter(Boolean).map(escapeHtml).join(', ');
  const logoHtml = listing.logoUrl
    ? `<td style="vertical-align:middle;padding-right:14px;">
        <a href="${escapeHtml(directoryUrl)}" style="text-decoration:none;">
          <img src="${escapeHtml(listing.logoUrl)}" alt="${escapeHtml(listing.name)}" width="64" height="64" style="width:64px;height:64px;border-radius:8px;object-fit:contain;background:#ffffff;display:block;border:1px solid #e8e8e8;" />
        </a>
       </td>`
    : '';
  let buttons = `<a href="${escapeHtml(directoryUrl)}" style="display:inline-block;background:#37352f;color:#ffffff;font-weight:600;font-size:13px;text-decoration:none;padding:9px 22px;border-radius:6px;margin-right:8px;">View on FRA &rarr;</a>`;
  if (websiteUrl) {
    buttons += `\n<a href="${escapeHtml(websiteUrl)}" style="display:inline-block;background:#ffffff;color:#37352f;border:1px solid #d6d4cc;font-weight:600;font-size:13px;text-decoration:none;padding:8px 20px;border-radius:6px;">Visit website</a>`;
  }
  const meta = [escapeHtml(listing.category || ''), location, listing.yearFounded ? `Est. ${listing.yearFounded}` : '']
    .filter(Boolean).join(' · ');
  return `
    <tr>
      <td style="padding:8px 24px 0;">
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border:1px solid #e8e8e8;border-radius:12px;overflow:hidden;background:#fafaf8;">
          <tr><td style="padding:20px 22px 6px;">
            <p style="margin:0;font-size:10px;font-weight:700;text-transform:uppercase;letter-spacing:1.5px;color:#9b9a97;">Directory Spotlight</p>
          </td></tr>
          <tr><td style="padding:8px 22px 4px;">
            <table role="presentation" cellpadding="0" cellspacing="0"><tr>
              ${logoHtml}
              <td style="vertical-align:middle;">
                <a href="${escapeHtml(directoryUrl)}" style="color:#37352f;text-decoration:none;font-size:20px;font-weight:700;">${escapeHtml(listing.name)}</a>
                <p style="margin:4px 0 0;font-size:13px;color:#787774;">${meta}</p>
              </td>
            </tr></table>
          </td></tr>
          <tr><td style="padding:14px 22px 4px;">
            <p style="margin:0;font-size:14px;line-height:1.6;color:#37352f;">${escapeHtml(listing.description)}</p>
          </td></tr>
          ${listing.speciality ? `<tr><td style="padding:10px 22px 0;">
            <p style="margin:0;font-size:12px;color:#9b9a97;text-transform:uppercase;letter-spacing:0.6px;font-weight:600;">Specialities</p>
            <p style="margin:4px 0 0;font-size:13px;line-height:1.5;color:#37352f;">${escapeHtml(listing.speciality)}</p>
          </td></tr>` : ''}
          ${listing.notableProjects ? `<tr><td style="padding:10px 22px 0;">
            <p style="margin:0;font-size:12px;color:#9b9a97;text-transform:uppercase;letter-spacing:0.6px;font-weight:600;">Notable projects</p>
            <p style="margin:4px 0 0;font-size:13px;line-height:1.5;color:#37352f;">${escapeHtml(listing.notableProjects)}</p>
          </td></tr>` : ''}
          <tr><td style="padding:16px 22px 20px;">
            ${buttons}
          </td></tr>
        </table>
      </td>
    </tr>`;
}

function buildIndustryListingsSection(listings, siteUrl) {
  if (!listings || listings.length === 0) return '';
  let rows = '';
  for (const listing of listings) {
    const name = escapeHtml(listing.name || '');
    const firstSentence = ((listing.description || '').match(/^[^.!?]+[.!?]?/) || [''])[0].trim();
    const desc = escapeHtml(truncate(firstSentence, 110));
    const url = listing.website
      ? trackUrl(listing.website, 'industry_directory')
      : trackUrl(`${siteUrl}/directory`, 'industry_directory');
    const logoHtml = listing.logo_url
      ? `<td style="width:52px;vertical-align:middle;padding-right:14px;">
          <a href="${escapeHtml(url)}" style="text-decoration:none;">
            <img src="${escapeHtml(listing.logo_url)}" alt="${name}" width="48" height="48" style="width:48px;height:48px;border-radius:10px;object-fit:contain;display:block;background:#ffffff;" />
          </a>
        </td>`
      : '';
    rows += `
      <tr>
        <td style="padding:12px 16px;border-bottom:1px solid #f0f0f0;">
          <table role="presentation" width="100%" cellpadding="0" cellspacing="0">
            <tr>
              ${logoHtml}
              <td style="vertical-align:middle;">
                <a href="${escapeHtml(url)}" style="color:#787774;font-size:13px;line-height:1.5;text-decoration:none;">${desc}</a>
              </td>
            </tr>
          </table>
        </td>
      </tr>`;
  }
  return `
    ${buildSectionHeading('From the Industry Directory', 'New & notable companies, services & training on FRA')}
    <tr>
      <td style="padding:0 16px;">
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0"
          style="border:1px solid #e8e8e8;border-radius:8px;overflow:hidden;">
          ${rows}
        </table>
      </td>
    </tr>
    <tr>
      <td style="padding:8px 16px 0;" align="center">
        <a href="${trackUrl(`${siteUrl}/directory`, 'directory_cta')}"
          style="color:#2f80ed;font-size:13px;font-weight:600;text-decoration:none;">
          Browse the full Industry Directory &rarr;
        </a>
      </td>
    </tr>`;
}

function buildFeaturedCalls(calls) {
  if (!calls) return '';
  const cards = calls.items.map(c => {
    const url = escapeHtml(trackUrl(`${siteUrl}/opportunities/${c.slug}`, 'featured_call'));
    return `
    <tr>
      <td style="padding:8px 16px;">
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border:1px solid #e8e8e8;border-radius:10px;overflow:hidden;">
          ${c.imageUrl ? `<tr><td><a href="${url}"><img src="${escapeHtml(c.imageUrl)}" alt="${escapeHtml(c.title)}" width="606" style="width:100%;max-width:606px;height:auto;display:block;" /></a></td></tr>` : ''}
          <tr><td style="padding:14px 18px 16px;">
            <p style="margin:0 0 4px;font-size:12px;font-weight:700;color:#b8860b;">${escapeHtml(c.deadline)}</p>
            <a href="${url}" style="color:#37352f;font-weight:700;font-size:17px;text-decoration:none;line-height:1.35;">${escapeHtml(c.title)}</a>
            <p style="margin:6px 0 10px;font-size:13px;line-height:1.6;color:#787774;">${escapeHtml(c.summary)}</p>
            <a href="${url}" style="font-size:13px;font-weight:600;color:#2f80ed;text-decoration:none;">View listing &rarr;</a>
          </td></tr>
        </table>
      </td>
    </tr>`;
  }).join('');
  // No section heading: the edition headline above already introduces these cards.
  return '<tr><td style="height:12px;"></td></tr>' + cards;
}

function aiImageRow(item) {
  return `
    <tr><td style="padding:12px 16px 0;">
      <img src="${escapeHtml(item.image)}" alt="${escapeHtml(item.title || item.label)}" width="536" style="width:100%;max-width:536px;height:auto;display:block;border-radius:6px;border:1px solid #e8e8e8;background:#f7f6f3;" />
      ${item.imageCredit ? `<span style="color:#9b9a97;font-size:10px;">Image: ${escapeHtml(item.imageCredit)}</span>` : ''}
    </td></tr>`;
}

function buildAiInFilmSection(block) {
  if (!block) return '';
  // Every story, the tool note and the call must carry an image (Gerhard, 25 Dec).
  const missing = [...block.stories, block.tool, block.call].filter(x => x && !x.image).map(x => x.title || x.label);
  if (missing.length) throw new Error(`AI in Film: no image for ${missing.join('; ')}`);
  let html = buildSectionHeading(block.heading, block.subtitle);
  html += '<tr><td style="padding:0 16px;"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border:1px solid #e8e8e8;border-radius:8px;overflow:hidden;">';
  for (const s of block.stories) {
    const u = s.url ? escapeHtml(trackUrl(s.url, 'ai_in_film')) : null;
    const title = u
      ? `<a href="${u}" style="color:#37352f;font-weight:600;font-size:15px;text-decoration:none;line-height:1.5;">${escapeHtml(s.title)}</a>`
      : `<span style="color:#37352f;font-weight:600;font-size:15px;line-height:1.5;">${escapeHtml(s.title)}</span>`;
    html += aiImageRow(s);
    html += `
    <tr><td style="padding:8px 16px 12px;border-bottom:1px solid #f0f0f0;">
      ${title}
      <br/><span style="color:#787774;font-size:13px;line-height:1.5;">${escapeHtml(s.body)}</span>
      <br/><span style="color:#37352f;font-size:13px;line-height:1.5;"><strong>Why it matters:</strong> ${escapeHtml(s.why)}</span>
    </td></tr>`;
  }
  for (const extra of [block.tool, block.call]) {
    if (!extra) continue;
    const link = extra.url ? ` <a href="${escapeHtml(trackUrl(extra.url, 'ai_in_film'))}" style="color:#2f80ed;text-decoration:none;">Read more</a>` : '';
    html += aiImageRow(extra);
    html += `
    <tr><td style="padding:10px 16px;border-bottom:1px solid #f0f0f0;background:#f7f6f3;">
      <span style="font-size:10px;font-weight:700;text-transform:uppercase;letter-spacing:0.5px;color:#9b9a97;">${escapeHtml(extra.label)}</span>
      <br/><span style="color:#37352f;font-size:13px;line-height:1.5;">${escapeHtml(extra.text)}</span>${link}
    </td></tr>`;
  }
  html += '</table></td></tr>';
  return html;
}

function buildListSections(sections) {
  if (!sections) return '';
  let html = '';
  for (const sec of sections) {
    html += buildSectionHeading(sec.heading);
    html += '<tr><td style="padding:0 16px;"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border:1px solid #e8e8e8;border-radius:8px;overflow:hidden;">';
    for (const it of sec.items) {
      const u = escapeHtml(trackUrl(`${siteUrl}/opportunities/${it.slug}`, 'reminder_call'));
      const cal = it.deadlineDate
        ? googleCalendarLink({ title: it.title, slug: it.slug, deadline_date: it.deadlineDate, 'Next Deadline': it.note.split(' · ').find(part => /^closes/i.test(part)) || it.note.split(' · ')[0] })
        : '';
      const calUrl = cal ? escapeHtml(trackUrl(cal, 'add_to_calendar_list')) : '';
      html += `
    <tr><td style="padding:10px 16px;border-bottom:1px solid #f0f0f0;">
      <a href="${u}" style="color:#37352f;font-weight:600;font-size:14px;text-decoration:none;">${escapeHtml(it.title)}</a>
      <br/><span style="color:#8c8c8c;font-size:12px;">${escapeHtml(it.note)}</span>
      ${calUrl ? `<br/><a href="${calUrl}" style="color:#9b6a1d;font-size:12px;font-weight:600;text-decoration:none;">+ Add deadline to Google Calendar</a>` : ''}
    </td></tr>`;
    }
    html += '</table></td></tr>';
  }
  return html;
}

/**
 * Collect the deadline days (YYYY-MM-DD) of everything this issue lists, for the
 * wall calendar. Featured calls and list rows carry an optional deadlineDate (one date or a list).
 */
function issueDeadlineDates(lists) {
  const days = new Set();
  for (const list of lists) {
    for (const o of list || []) {
      for (const raw of [].concat(o?.deadline_date || o?.deadlineDate || [])) {
        const day = String(raw).slice(0, 10);
        if (/^\d{4}-\d{2}-\d{2}$/.test(day)) days.add(day);
      }
    }
  }
  return [...days];
}

function buildCalendarFeature(feature, deadlineDates = []) {
  if (!feature) return '';
  const RED = '#d94f30', NAVY = '#14213d', SLATE = '#e9eef2', INK = '#5b6675';
  const [year, month] = feature.month.split('-').map(Number);
  const monthName = new Date(Date.UTC(year, month - 1, 1)).toLocaleDateString('en-GB', { month: 'long', timeZone: 'UTC' });
  const prefix = feature.month + '-';
  const circled = new Set(deadlineDates.filter(d => d.startsWith(prefix)).map(d => Number(d.slice(8, 10))));
  const filled = feature.tryIt?.date?.startsWith(prefix) ? Number(feature.tryIt.date.slice(8, 10)) : null;

  // Monday-first weeks
  const daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const lead = (new Date(Date.UTC(year, month - 1, 1)).getUTCDay() + 6) % 7;
  const cells = [...Array(lead).fill(0), ...Array.from({ length: daysInMonth }, (_, i) => i + 1)];
  while (cells.length % 7) cells.push(0);
  const cell = d => {
    if (!d) return '<td></td>';
    let st;
    if (d === filled) st = `width:28px;line-height:28px;border:2px solid ${RED};border-radius:50%;background:${RED};color:#ffffff;font-weight:700;`;
    else if (circled.has(d)) st = `width:28px;line-height:28px;border:2px solid ${RED};border-radius:50%;color:${NAVY};font-weight:700;`;
    else st = `width:32px;line-height:32px;color:${INK};`;
    return `<td align="center" style="padding:3px 4px;"><span style="display:inline-block;font-size:14px;${st}">${d}</span></td>`;
  };
  let rows = '';
  for (let i = 0; i < cells.length; i += 7) rows += '<tr>' + cells.slice(i, i + 7).map(cell).join('') + '</tr>';
  const heads = 'MTWTFSS'.split('').map(h => `<td align="center" style="padding:0 0 4px;font-size:11px;font-weight:700;color:#9aa3ad;">${h}</td>`).join('');
  const ring = `<td align="center" style="padding:0 22px;"><span style="display:inline-block;width:10px;height:10px;border-radius:50%;background:${NAVY};"></span></td>`;

  const legend = [
    circled.size ? `<span style="color:${RED};font-weight:700;">&#9711;</span> Deadlines in this issue` : '',
    filled ? `<span style="color:${RED};font-weight:700;">&#9679;</span> ${escapeHtml(feature.tryIt.label)}` : '',
  ].filter(Boolean).join(' &nbsp;&nbsp;');
  const body = (feature.body || []).map((p, i) => `<p style="margin:${i ? '8px' : '0'} 0 0;font-size:14px;line-height:1.6;color:#37352f;">${escapeHtml(p)}</p>`).join('\n');
  const tryUrl = feature.tryIt?.slug ? escapeHtml(trackUrl(`${siteUrl}/opportunities/${feature.tryIt.slug}`, 'calendar_feature')) : '';

  return `
          <!-- Wall calendar feature -->
          <tr>
            <td style="padding:24px 16px 0;">
              <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${SLATE};border-radius:12px;">
                <tr><td style="padding:26px 24px 6px;">
                  <p style="margin:0;font-family:'Courier New',monospace;font-size:12px;font-weight:700;letter-spacing:2px;color:${RED};">${escapeHtml(feature.eyebrow)}</p>
                  <h2 style="margin:8px 0 0;font-size:30px;line-height:1.1;font-weight:800;color:${NAVY};letter-spacing:-0.5px;">${escapeHtml(feature.headline)}</h2>
                  <p style="margin:8px 0 0;font-size:15px;line-height:1.5;color:${INK};">${escapeHtml(feature.subline)}</p>
                </td></tr>
                <tr><td align="center" style="padding:18px 16px 4px;">
                  <table role="presentation" cellpadding="0" cellspacing="0" style="margin:0 auto;"><tr>${ring}${ring}${ring}</tr></table>
                  <table role="presentation" cellpadding="0" cellspacing="0" style="width:310px;max-width:100%;background:#ffffff;border-radius:10px;margin:-5px auto 0;box-shadow:0 2px 6px rgba(20,33,61,0.12);">
                    <tr><td align="center" style="background:${RED};border-radius:10px 10px 0 0;padding:12px 0;font-size:15px;font-weight:800;letter-spacing:2px;color:#ffffff;">${escapeHtml(monthName.toUpperCase())} ${year}</td></tr>
                    <tr><td align="center" style="padding:12px 8px 10px;">
                      <table role="presentation" cellpadding="0" cellspacing="0"><tr>${heads}</tr>${rows}</table>
                    </td></tr>
                  </table>
                  ${legend ? `<p style="margin:10px 0 0;font-size:12px;color:${INK};">${legend}</p>` : ''}
                </td></tr>
                <tr><td style="padding:14px 24px 24px;">
                  ${body}
                  ${tryUrl ? `<table role="presentation" cellpadding="0" cellspacing="0" style="margin:16px 0 0;"><tr><td style="background:${RED};border-radius:8px;">
                    <a href="${tryUrl}" style="display:inline-block;padding:12px 20px;font-size:14px;font-weight:700;color:#ffffff;text-decoration:none;">Try it on ${escapeHtml(feature.tryIt.title)} &rarr;</a>
                  </td></tr></table>` : ''}
                  ${feature.note ? `<p style="margin:10px 0 0;font-size:11px;line-height:1.5;color:#8a939d;">${escapeHtml(feature.note)}</p>` : ''}
                </td></tr>
              </table>
            </td>
          </tr>`;
}

function calendarFeatureText(feature) {
  if (!feature) return '';
  let text = `--- ${feature.eyebrow} ---\n\n${feature.headline}\n${feature.subline}\n\n`;
  for (const p of feature.body || []) text += `${p}\n\n`;
  if (feature.tryIt?.slug) text += `Try it on ${feature.tryIt.title}: ${siteUrl}/opportunities/${feature.tryIt.slug}\n\n`;
  if (feature.note) text += `${feature.note}\n\n`;
  return text;
}

function buildNewsletterHtml({ closingSoon, newlyOpen, justAdded, news, proTip, weekLabel, callSheetListings, communitySpotlights, partners, episodeNumber, itcOpportunity, nfvfOpportunity, industryListings, featuredMember, featuredListing }) {
  // Deduplicate: if an opp appears in closingSoon, don't show it again in newlyOpen or justAdded.
  // Also exclude any opp that has its own featured card (NFVF / ITC) from the list sections.
  const closingIds = new Set(closingSoon.map(o => o.id));
  const openIds = new Set(newlyOpen.map(o => o.id));
  const featuredOppSlugs = new Set([
    nfvfOpportunity?.slug,
    itcOpportunity?.slug,
    ...(FEATURED_CALLS?.items.map(c => c.slug) || []),
  ].filter(Boolean));
  let filteredOpen = newlyOpen.filter(o => !closingIds.has(o.id) && !featuredOppSlugs.has(o.slug));
  let filteredAdded = justAdded.filter(o => !closingIds.has(o.id) && !openIds.has(o.id) && !featuredOppSlugs.has(o.slug));
  // Curated lists (LIST_SECTIONS) replace the automatic opportunity sections when set.
  if (LIST_SECTIONS) { closingSoon = []; newlyOpen = []; justAdded = []; filteredOpen = []; filteredAdded = []; }
  const calendarFeature = buildCalendarFeature(CALENDAR_FEATURE, issueDeadlineDates([
    closingSoon, filteredOpen, filteredAdded, FEATURED_CALLS?.items, ...(LIST_SECTIONS || []).map(sec => sec.items),
  ]));

  let sections = buildWritersSpotlightCard(WRITERS_SPOTLIGHT);

  sections += buildFeaturedCalls(FEATURED_CALLS);
  sections += buildListSections(LIST_SECTIONS);
  sections += buildAiInFilmSection(AI_IN_FILM);

  // ── Featured: AFX video spotlight (lead) ──
  sections += buildAfxSpotlightCard(AFX_SPOTLIGHT);

  // ── Featured: Directory Listing Spotlight leads when set; otherwise News Spotlight leads ──
  if (featuredListing) {
    sections += buildListingSpotlightCard(featuredListing);
  } else if (featuredMember) {
    // ── Featured: Member Spotlight (fallback when no listing) ──
    sections += buildMemberSpotlightCard(featuredMember);
  }

  // ── Featured: News Story Spotlight (secondary when listing is set, lead otherwise) ──
  sections += buildNewsSpotlightCard(NEWS_SPOTLIGHT);

  // ── Featured: NFVF Opportunity ──
  if (nfvfOpportunity) {
    sections += buildNfvfFeaturedCard(nfvfOpportunity, siteUrl);
  }

  // ── Featured: ITC Opportunity ──
  if (itcOpportunity) {
    sections += buildITCFeaturedCard(itcOpportunity, siteUrl);
  }

  // ── Section 1: Closing Soon ──
  if (closingSoon.length > 0) {
    sections += buildSectionHeading('Closing Soon', `${closingSoon.length} deadline${closingSoon.length !== 1 ? 's' : ''} approaching`);
    sections += '<tr><td style="padding:0 16px;"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border:1px solid #e8e8e8;border-radius:8px;overflow:hidden;">';
    for (const opp of closingSoon) {
      sections += buildOpportunityRow(opp, '#eb5757', 'closing');
    }
    sections += '</table></td></tr>';
  }

  // ── Section 2: Open Now ──
  if (filteredOpen.length > 0) {
    sections += buildSectionHeading('Open for Applications');
    sections += '<tr><td style="padding:0 16px;"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border:1px solid #e8e8e8;border-radius:8px;overflow:hidden;">';
    for (const opp of filteredOpen) {
      sections += buildOpportunityRow(opp, '#0f7b6c', 'open');
    }
    sections += '</table></td></tr>';
  }

  // ── Section 3: Just Added ──
  if (filteredAdded.length > 0) {
    sections += buildSectionHeading('Just Added');
    sections += '<tr><td style="padding:0 16px;"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border:1px solid #e8e8e8;border-radius:8px;overflow:hidden;">';
    for (const opp of filteredAdded) {
      sections += buildOpportunityRow(opp, '#2f80ed', 'new');
    }
    sections += '</table></td></tr>';
  }

  // ── Section 4: Latest News (exclude the spotlighted story) ──
  const newsRest = NEWS_SPOTLIGHT ? news.filter(n => n.slug !== NEWS_SPOTLIGHT.slug) : news;
  if (newsRest.length > 0) {
    sections += buildSectionHeading('Latest News', 'This week in African film');

    // Image mosaic — clickable thumbnails from this week's stories
    const mosaicItems = newsRest
      .filter(n => n.image_url && !/\.mp4($|\?)/i.test(n.image_url))
      .slice(0, 3);
    if (mosaicItems.length > 0) {
      const thumbWidth = Math.floor(576 / mosaicItems.length) - 8;
      const thumbCells = mosaicItems.map(n => {
        const thumbUrl = trackUrl(n.slug ? `${siteUrl}/news/${n.slug}` : `${siteUrl}/news`, 'news_mosaic');
        return `
              <td style="padding:4px;" width="${Math.floor(100 / mosaicItems.length)}%">
                <a href="${escapeHtml(thumbUrl)}" style="text-decoration:none;">
                  <img src="${escapeHtml(n.image_url)}" alt="${escapeHtml(n.title)}" width="${thumbWidth}" height="110" style="width:100%;height:110px;object-fit:cover;display:block;border-radius:8px;border:1px solid #e8e8e8;background:#f7f6f3;" />
                </a>
              </td>`;
      }).join('');
      sections += `
      <tr>
        <td style="padding:0 12px 8px;">
          <table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr>${thumbCells}</tr></table>
        </td>
      </tr>`;
    }

    sections += '<tr><td style="padding:0 16px;"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border:1px solid #e8e8e8;border-radius:8px;overflow:hidden;">';
    for (const item of newsRest) {
      const slug = item.slug || '';
      const newsUrl = trackUrl(slug ? `${siteUrl}/news/${slug}` : `${siteUrl}/news`, 'news');
      const catLabel = (item.category || '').replace(/_/g, ' ');
      sections += `
        <tr>
          <td style="padding:12px 16px;border-bottom:1px solid #f0f0f0;">
            ${catLabel ? `<span style="display:inline-block;font-size:10px;font-weight:600;text-transform:uppercase;letter-spacing:0.5px;color:#9b9a97;background:#f7f6f3;padding:2px 8px;border-radius:4px;">${escapeHtml(catLabel)}</span><br/>` : ''}
            <a href="${escapeHtml(newsUrl)}" style="color:#37352f;font-weight:600;font-size:15px;text-decoration:none;line-height:1.5;">${escapeHtml(item.title)}</a>
            ${item.summary ? `<br/><span style="color:#787774;font-size:13px;line-height:1.5;">${escapeHtml(truncate(item.summary, 120))}</span>` : ''}
          </td>
        </tr>`;
    }
    sections += '</table></td></tr>';
  }

  // ── Section 4b: Industry Directory ──
  sections += buildIndustryListingsSection(industryListings, siteUrl);

  // ── Section 5: Pro Tip ──
  if (proTip) {
    sections += `
      <tr>
        <td style="padding:28px 16px 0;">
          <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#faf3dd;border-radius:8px;border-left:3px solid #f0c75e;">
            <tr>
              <td style="padding:16px 20px;">
                <p style="margin:0 0 6px;font-size:11px;font-weight:700;text-transform:uppercase;letter-spacing:1px;color:#b8860b;">Pro Tip</p>
                <p style="margin:0;font-size:14px;line-height:1.7;color:#37352f;">${escapeHtml(proTip.tip_text)}</p>
              </td>
            </tr>
          </table>
        </td>
      </tr>`;
  }

  // ── Section 6: Call Sheet ──
  if (callSheetListings && callSheetListings.length > 0) {
    sections += buildSectionHeading('The Call Sheet', 'Paid roles on African productions');
    sections += '<tr><td style="padding:0 16px;"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border:1px solid #e8e8e8;border-radius:8px;overflow:hidden;">';
    for (const listing of callSheetListings) {
      const mentorBadge = listing.mentorship_included
        ? ' <span style="display:inline-block;background:#e8deee;color:#6b3fa0;font-size:10px;font-weight:600;padding:2px 6px;border-radius:4px;">MENTORSHIP</span>'
        : '';
      sections += `
        <tr>
          <td style="padding:12px 16px;border-bottom:1px solid #f0f0f0;">
            <a href="${trackUrl(`${siteUrl}/call-sheet`, 'call_sheet')}" style="color:#37352f;font-weight:600;font-size:15px;text-decoration:none;">${escapeHtml(listing.title)}</a>${mentorBadge}
            <br/><span style="color:#787774;font-size:13px;">${escapeHtml(listing.production_title)} &middot; ${escapeHtml(listing.production_company)}</span>
            <br/><span style="color:#0f7b6c;font-size:13px;font-weight:600;">${escapeHtml(listing.compensation)}</span>
            <span style="color:#9b9a97;font-size:12px;"> &middot; ${escapeHtml(listing.location)}</span>
          </td>
        </tr>`;
    }
    sections += '</table></td></tr>';
    sections += `<tr><td style="padding:8px 16px 0;" align="center"><a href="${trackUrl(`${siteUrl}/call-sheet`, 'call_sheet_cta')}" style="color:#2f80ed;font-size:13px;font-weight:600;text-decoration:none;">View all crew calls &rarr;</a></td></tr>`;
  }

  // ── Section 7: Community Spotlight ──
  if (communitySpotlights && communitySpotlights.length > 0) {
    sections += buildSectionHeading('Community Spotlight', 'Stories from the FRA community');
    sections += '<tr><td style="padding:0 16px;"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border:1px solid #e8e8e8;border-radius:8px;overflow:hidden;">';
    for (const item of communitySpotlights) {
      const slug = item.slug || '';
      const spotlightUrl = trackUrl(slug ? `${siteUrl}/news/${slug}` : `${siteUrl}/news`, 'spotlight');
      sections += `
        <tr>
          <td style="padding:12px 16px;border-bottom:1px solid #f0f0f0;">
            <a href="${escapeHtml(spotlightUrl)}" style="color:#37352f;font-weight:600;font-size:15px;text-decoration:none;">${escapeHtml(item.title)}</a>
            ${item.submitted_by_name ? `<br/><span style="color:#9b9a97;font-size:12px;">by ${escapeHtml(item.submitted_by_name)}</span>` : ''}
            ${item.summary ? `<br/><span style="color:#787774;font-size:13px;">${escapeHtml(truncate(item.summary, 140))}</span>` : ''}
          </td>
        </tr>`;
    }
    sections += '</table></td></tr>';
    sections += `<tr><td style="padding:8px 16px 0;" align="center"><a href="${trackUrl(`${siteUrl}/community-spotlight`, 'spotlight_cta')}" style="color:#2f80ed;font-size:13px;font-weight:600;text-decoration:none;">Share your story &rarr;</a></td></tr>`;
  }

  // ── Empty state ──
  if (!FEATURED_CALLS && !LIST_SECTIONS && !closingSoon.length && !filteredOpen.length && !filteredAdded.length && !news.length) {
    sections += `
      <tr>
        <td style="padding:24px 16px;font-size:15px;color:#787774;line-height:1.6;">
          No major updates this week — but keep an eye on the directory. New opportunities land all the time.
        </td>
      </tr>`;
  }

  const totalOpps = closingSoon.length + filteredOpen.length + filteredAdded.length;

  // ── Build dynamic headline ──
  // Priority: NEWS_SPOTLIGHT → NFVF featured → top news story → default
  let headline = 'New doors opening for African filmmakers';
  let subline = `${totalOpps} curated opportunities inside — plus the news that matters this week.`;
  if (FEATURED_CALLS) {
    ({ headline, subline } = FEATURED_CALLS);
  } else if (NEWS_SPOTLIGHT) {
    const leadTitle = NEWS_SPOTLIGHT.title;
    headline = leadTitle.length > 70 ? leadTitle.slice(0, 67).replace(/\s+\S*$/, '') + '...' : leadTitle;
    const extras = [];
    if (totalOpps > 0) extras.push(`${totalOpps} opportunities`);
    if (closingSoon.length > 0) extras.push(`${closingSoon.length} deadline${closingSoon.length !== 1 ? 's' : ''} closing soon`);
    subline = extras.length > 0 ? `Plus ${extras.join(' and ')} inside.` : 'Read on for what matters this week.';
  } else if (nfvfOpportunity) {
    const leadTitle = nfvfOpportunity.title;
    headline = leadTitle.length > 70 ? leadTitle.slice(0, 67).replace(/\s+\S*$/, '') + '...' : leadTitle;
    const extras = [];
    if (totalOpps > 0) extras.push(`${totalOpps} opportunities`);
    if (closingSoon.length > 0) extras.push(`${closingSoon.length} deadline${closingSoon.length !== 1 ? 's' : ''} closing soon`);
    subline = `Closes ${nfvfOpportunity.deadline}. ${extras.length > 0 ? `Plus ${extras.join(' and ')} inside.` : 'Read on for what matters this week.'}`;
  } else if (news.length > 0) {
    // Use first news headline as the hook
    const leadTitle = news[0].title || '';
    if (leadTitle.length > 10) {
      headline = leadTitle.length > 70 ? leadTitle.slice(0, 67).replace(/\s+\S*$/, '') + '...' : leadTitle;
      const extras = [];
      if (totalOpps > 0) extras.push(`${totalOpps} opportunities`);
      if (closingSoon.length > 0) extras.push(`${closingSoon.length} deadline${closingSoon.length !== 1 ? 's' : ''} closing soon`);
      subline = extras.length > 0 ? `Plus ${extras.join(' and ')} inside.` : 'Read on for what matters this week.';
    }
  }

  // ── Partners / Sponsors section ──
  let partnersSection = '';
  if (partners && partners.length > 0) {
    const sponsors = partners.filter(p => p.tier === 'sponsor' || p.bundle === 'headline');
    const regularPartners = partners.filter(p => p.tier !== 'sponsor' && p.bundle !== 'headline');

    // Headline sponsor banners — logo + one-line description only
    for (const s of sponsors) {
      const sUrl = s.cta_url || s.website || siteUrl;
      const sName = escapeHtml(s.name);
      const firstLine = (s.about || '').split('\n').map(l => l.trim()).filter(Boolean)[0] || '';
      const sAbout = escapeHtml(truncate(firstLine.replace(/\*\*(.+?)\*\*/g, '$1'), 110));
      const sLogo = s.logo_url;

      partnersSection += `
          <tr><td style="padding:24px 24px 0;"><div style="border-top:1px solid #e8e8e8;"></div></td></tr>
          <tr>
            <td style="padding:16px 24px 4px;">
              <p style="margin:0;font-size:10px;font-weight:700;text-transform:uppercase;letter-spacing:1.5px;color:#9b9a97;">Sponsored by</p>
            </td>
          </tr>
          <tr>
            <td style="padding:8px 24px 0;">
              <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-radius:12px;overflow:hidden;border:1px solid #e8e8e8;">
                <tr>
                  <td style="padding:14px 20px;">
                    <table role="presentation" width="100%" cellpadding="0" cellspacing="0">
                      <tr>
                        ${sLogo ? `<td style="width:52px;vertical-align:middle;padding-right:14px;">
                          <a href="${escapeHtml(sUrl)}" style="text-decoration:none;">
                            <img src="${escapeHtml(sLogo)}" alt="${sName}" width="48" height="48" style="width:48px;height:48px;border-radius:10px;object-fit:contain;display:block;" />
                          </a>
                        </td>` : ''}
                        <td style="vertical-align:middle;">
                          <a href="${escapeHtml(sUrl)}" style="color:#787774;font-size:13px;line-height:1.5;text-decoration:none;">${sAbout}</a>
                        </td>
                      </tr>
                    </table>
                  </td>
                </tr>
              </table>
            </td>
          </tr>`;
    }

    // Regular partners (small cards)
    if (regularPartners.length > 0) {
      let partnerCards = '';
      for (const p of regularPartners) {
        const pUrl = p.website || siteUrl;
        const pLogo = p.logo_url;
        const pName = escapeHtml(p.name);
        partnerCards += `
                <tr>
                  <td style="padding:12px 20px;${regularPartners.indexOf(p) < regularPartners.length - 1 ? 'border-bottom:1px solid #f0f0f0;' : ''}">
                    <table role="presentation" width="100%" cellpadding="0" cellspacing="0">
                      <tr>
                        ${pLogo ? `<td style="width:48px;vertical-align:middle;"><a href="${escapeHtml(pUrl)}" style="text-decoration:none;"><img src="${escapeHtml(pLogo)}" alt="${pName}" width="44" height="44" style="width:44px;height:44px;border-radius:8px;object-fit:contain;display:block;" /></a></td>` : ''}
                        <td style="${pLogo ? 'padding-left:14px;' : ''}vertical-align:middle;">
                          <a href="${escapeHtml(pUrl)}" style="color:#37352f;font-weight:600;font-size:14px;text-decoration:none;">${pName}</a>
                          <br/><span style="color:#9b9a97;font-size:12px;">${escapeHtml(pUrl.replace('https://', '').replace(/\/$/, ''))}</span>
                        </td>
                        <td style="width:60px;vertical-align:middle;text-align:right;">
                          <a href="${escapeHtml(pUrl)}" style="display:inline-block;font-size:12px;font-weight:600;color:#2f80ed;text-decoration:none;border:1px solid #e8e8e8;padding:4px 10px;border-radius:6px;">Visit</a>
                        </td>
                      </tr>
                    </table>
                  </td>
                </tr>`;
      }
      partnersSection += `
          <tr><td style="padding:20px 24px 0;"><div style="border-top:1px solid #e8e8e8;"></div></td></tr>
          <tr>
            <td style="padding:20px 24px 8px;">
              <p style="margin:0 0 4px;font-size:12px;font-weight:700;text-transform:uppercase;letter-spacing:1.2px;color:#37352f;">Our Partners</p>
              <p style="margin:0;font-size:12px;color:#9b9a97;">Organisations supporting African filmmakers</p>
            </td>
          </tr>
          <tr>
            <td style="padding:0 24px;">
              <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border:1px solid #e8e8e8;border-radius:8px;overflow:hidden;">
                ${partnerCards}
              </table>
            </td>
          </tr>`;
    }
  }

  // ── Full email ──
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>FRA Weekly — ${weekLabel}</title>
</head>
<body style="margin:0;padding:0;background-color:#f7f6f3;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,'Noto Sans',Helvetica,Arial,sans-serif;color:#37352f;">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background-color:#f7f6f3;">
    <tr>
      <td align="center" style="padding:40px 16px;">
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:640px;background-color:#ffffff;border-radius:12px;border:1px solid #e8e8e8;">

          <!-- Header -->
          <tr>
            <td align="center" style="padding:32px 24px 0;">
              <img src="${siteUrl}/logo_FRA.png" alt="Film Resource Africa" width="80" style="width:80px;display:block;margin:0 auto;" />
            </td>
          </tr>
          <tr>
            <td align="center" style="padding:12px 24px 0;">
              <p style="margin:0;font-size:16px;font-weight:700;color:#37352f;">Film Resource Africa</p>
              <p style="margin:4px 0 0;font-size:12px;color:#9b9a97;">Weekly Digest #${episodeNumber} &middot; ${escapeHtml(weekLabel)}</p>
            </td>
          </tr>

          ${calendarFeature}

          <!-- Title -->
          <tr>
            <td style="padding:${calendarFeature ? '28px' : '24px'} 24px 4px;">
              <h1 style="margin:0;font-size:22px;font-weight:700;color:#37352f;line-height:1.3;">${escapeHtml(headline)}</h1>
            </td>
          </tr>
          <tr>
            <td style="padding:0 24px 20px;">
              <p style="margin:0;font-size:14px;color:#787774;line-height:1.5;">${escapeHtml(subline)}</p>
            </td>
          </tr>

          <!-- Divider -->
          <tr><td style="padding:0 24px;"><div style="border-top:1px solid #e8e8e8;"></div></td></tr>

          <!-- Dynamic sections -->
          ${sections}

          <!-- Sponsors / Partners -->
          ${partnersSection}

          <!-- CTA -->
          <tr>
            <td style="padding:28px 16px 12px;" align="center">
              <a href="${trackUrl(`${siteUrl}/#directory`, 'browse_cta')}" style="display:inline-block;background-color:#37352f;color:#ffffff;font-weight:600;font-size:14px;text-decoration:none;padding:12px 28px;border-radius:8px;">
                Browse all opportunities &rarr;
              </a>
            </td>
          </tr>

          <!-- Sign-off -->
          <tr>
            <td style="padding:20px 24px;font-size:14px;line-height:1.6;color:#787774;">
              Spotted an opportunity we're missing? Just reply to this email.<br/><br/>
              Until next week,<br/>
              <strong style="color:#37352f;">Film Resource Africa</strong>
            </td>
          </tr>

          <!-- Footer -->
          <tr>
            <td align="center" style="padding:20px 24px 28px;font-size:11px;color:#9b9a97;line-height:1.6;border-top:1px solid #e8e8e8;">
              Made with passion in Africa &#127757;<br/>
              You're receiving this because you subscribed at ${siteUrl.replace('https://', '')}<br/>
              <a href="${trackUrl(siteUrl, 'footer')}" style="color:#2f80ed;text-decoration:none;">${siteUrl.replace('https://', '')}</a><br/><br/>
              <a href="{{UNSUBSCRIBE_URL}}" style="color:#9b9a97;text-decoration:underline;font-size:11px;">Unsubscribe</a>
            </td>
          </tr>

        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;
}

// ─── Plain text fallback generator ───────────────────────────────────────────

function buildPlainText({ closingSoon, newlyOpen, justAdded, news, proTip, weekLabel, callSheetListings, itcOpportunity, nfvfOpportunity, industryListings, featuredListing }) {
  let text = `FILM RESOURCE AFRICA — Weekly Opportunities Digest\nWeek of ${weekLabel}\n\n`;
  text += calendarFeatureText(CALENDAR_FEATURE);

  if (FEATURED_CALLS) {
    text += `--- ${FEATURED_CALLS.heading.toUpperCase()} ---\n\n`;
    for (const c of FEATURED_CALLS.items) {
      text += `${c.title}\n${c.deadline}\n${c.summary}\n${siteUrl}/opportunities/${c.slug}\n\n`;
    }
  }

  if (LIST_SECTIONS) {
    for (const sec of LIST_SECTIONS) {
      text += `--- ${sec.heading.toUpperCase()} ---\n\n`;
      for (const it of sec.items) text += `* ${it.title}\n  ${it.note}\n  ${siteUrl}/opportunities/${it.slug}\n`;
      text += '\n';
    }
    closingSoon = []; newlyOpen = []; justAdded = [];
  }

  if (AI_IN_FILM) {
    text += `--- ${AI_IN_FILM.heading.toUpperCase()} ---\n${AI_IN_FILM.subtitle}\n\n`;
    for (const st of AI_IN_FILM.stories) text += `${st.title}\n${st.body}\nWhy it matters: ${st.why}\n${st.url || ''}\n\n`;
    for (const x of [AI_IN_FILM.tool, AI_IN_FILM.call].filter(Boolean)) text += `${x.label}: ${x.text}\n${x.url || ''}\n\n`;
  }

  if (WRITERS_SPOTLIGHT) {
    const spotlight = WRITERS_SPOTLIGHT;
    text += `--- MAIN SPOTLIGHT · PAID TRAINING ---\n\n${spotlight.title}\n\n`;
    text += `${spotlight.description}\n\n${spotlight.training}\n\n${spotlight.eligibility}\n\n`;
    text += `To apply, send:\n${spotlight.submissions.map(item => `- ${item}`).join('\n')}\n\n`;
    text += `Deadline: ${spotlight.deadline}\nInterviews: ${spotlight.interviews}\nCourse starts: ${spotlight.startDate}\n\n`;
    text += `${spotlight.closing}\nApply to ${spotlight.contact}: ${spotlight.applyEmail}\n\n`;
  }

  if (AFX_SPOTLIGHT && AFX_SPOTLIGHT.enabled) {
    text += `--- SPOTLIGHT · ${AFX_SPOTLIGHT.headline.toUpperCase()} ---\n\n`;
    text += `${AFX_SPOTLIGHT.blurb}\n\n`;
    text += `${AFX_SPOTLIGHT.ctaLine}\n`;
    for (const t of AFX_SPOTLIGHT.tiers) {
      text += `  • ${t.label} (${t.note}) — email ${AFX_SPOTLIGHT.mailto}, subject "AFX Producer — ${t.label}"\n`;
    }
    text += `\n`;
  }

  if (NEWS_SPOTLIGHT) {
    text += `--- SPOTLIGHT · ${(NEWS_SPOTLIGHT.category || 'Industry News').toUpperCase()} ---\n\n`;
    text += `${NEWS_SPOTLIGHT.title}\n`;
    text += `${NEWS_SPOTLIGHT.summary}\n`;
    text += `Read: ${siteUrl}/news/${NEWS_SPOTLIGHT.slug}\n\n`;
  }

  if (featuredListing) {
    text += `--- DIRECTORY SPOTLIGHT ---\n\n`;
    text += `${featuredListing.name} (${featuredListing.category})\n`;
    text += `${[featuredListing.city, featuredListing.country].filter(Boolean).join(', ')}\n`;
    text += `${featuredListing.description}\n`;
    if (featuredListing.speciality) text += `Specialities: ${featuredListing.speciality}\n`;
    if (featuredListing.notableProjects) text += `Notable projects: ${featuredListing.notableProjects}\n`;
    if (featuredListing.website) text += `Website: ${featuredListing.website}\n`;
    text += `Profile: ${siteUrl}/industry\n\n`;
  }

  if (nfvfOpportunity) {
    text += `--- FEATURED FUND · NFVF × NETHERLANDS FILM FUND ---\n\n`;
    text += `${nfvfOpportunity.title}\n`;
    text += `${nfvfOpportunity.organisation}\n`;
    text += `${nfvfOpportunity.description}\n`;
    text += `Amount: ${nfvfOpportunity.amount} | Deadline: ${nfvfOpportunity.deadline}\n`;
    text += `Apply: ${nfvfOpportunity.applyUrl}\n\n`;
  }

  if (itcOpportunity) {
    text += `--- FEATURED OPPORTUNITY · ITC ---\n\n`;
    text += `${itcOpportunity.title}\n`;
    text += `${itcOpportunity.organisation}\n`;
    text += `${itcOpportunity.description}\n`;
    text += `Rate: ${itcOpportunity.rate} | Deadline: ${itcOpportunity.deadline}\n`;
    text += `View positions: ${itcOpportunity.docUrl}\n`;
    text += `Apply: ${itcOpportunity.applyEmail}\n\n`;
  }

  if (closingSoon.length > 0) {
    text += '--- DEADLINES CLOSING SOON ---\n\n';
    for (const opp of closingSoon) {
      text += `* ${opp.title}`;
      if (opp.deadline_date) text += ` — Deadline: ${formatDate(opp.deadline_date)}`;
      if (opp.Cost) text += ` | ${opp.Cost}`;
      text += '\n';
    }
    text += '\n';
  }

  if (newlyOpen.length > 0) {
    text += '--- OPEN FOR APPLICATIONS ---\n\n';
    for (const opp of newlyOpen) {
      text += `* ${opp.title}`;
      if (opp.Cost) text += ` | ${opp.Cost}`;
      text += '\n';
    }
    text += '\n';
  }

  if (justAdded.length > 0) {
    text += '--- JUST ADDED ---\n\n';
    for (const opp of justAdded) {
      text += `* ${opp.title}\n`;
    }
    text += '\n';
  }

  if (news.length > 0) {
    text += '--- INDUSTRY NEWS ---\n\n';
    for (const item of news) {
      text += `* ${item.title}\n`;
    }
    text += '\n';
  }

  if (industryListings && industryListings.length > 0) {
    text += '--- FROM THE INDUSTRY DIRECTORY ---\n\n';
    for (const l of industryListings) {
      const location = [l.city, l.country].filter(Boolean).join(', ');
      text += `* ${l.name}${l.category ? ` (${l.category})` : ''}${location ? ` — ${location}` : ''}\n`;
      if (l.website) text += `  ${l.website}\n`;
    }
    text += `\nBrowse directory: ${siteUrl}/directory\n\n`;
  }

  if (proTip) {
    text += `--- PRO TIP OF THE WEEK ---\n\n${proTip.tip_text}\n\n`;
  }

  if (callSheetListings && callSheetListings.length > 0) {
    text += '--- THE CALL SHEET — CREW CALLS ---\n\n';
    for (const listing of callSheetListings) {
      text += `* ${listing.title} — ${listing.production_title}`;
      text += `\n  ${listing.compensation} | ${listing.location}`;
      if (listing.mentorship_included) text += ' | Mentorship Included';
      text += '\n';
    }
    text += `\nView all crew calls: ${siteUrl}/call-sheet\n\n`;
  }

  text += `Browse all opportunities: ${siteUrl}/#directory\n\n`;
  text += `Support the team: https://pay.yoco.com/celebration-house-entertainment\n\n`;
  text += `—\nFilm Resource Africa\n${siteUrl}\n`;

  return text;
}

// ─── Main ────────────────────────────────────────────────────────────────────

async function resendToNew() {
  console.log('=== FRA Newsletter — Resend to New Subscribers ===\n');

  // 1. Find the latest sent weekly newsletter (exclude midweek Hot News editions)
  const latest = await supabaseGet('newsletters', 'status=eq.sent&subject=ilike.FRA%20Weekly*&order=sent_at.desc&limit=1');
  if (latest.length === 0) {
    console.log('No sent newsletter found. Nothing to resend.');
    return;
  }
  const newsletter = latest[0];
  console.log(`Latest newsletter: ${newsletter.subject}`);
  console.log(`  Sent at: ${newsletter.sent_at}\n`);

  // 2. Get all subscribers
  const allSubs = await fetchSubscribers();

  // 3. Get emails that already received this edition
  const alreadySent = await supabaseGet(
    'newsletter_sends',
    `newsletter_id=eq.${newsletter.id}&status=in.(sent,opened,clicked)&select=subscriber_email`
  );
  const sentEmails = new Set(alreadySent.map(s => s.subscriber_email));

  // 4. Filter to only new subscribers who missed it
  const newSubs = allSubs.filter(s => !sentEmails.has(s.email));

  if (newSubs.length === 0) {
    console.log('All subscribers have already received this edition. Nothing to do.');
    return;
  }

  console.log(`Subscribers who missed this edition: ${newSubs.length}`);
  newSubs.forEach((s, i) => console.log(`  ${i + 1}. ${s.email}`));
  console.log('');

  // 5. Send
  let sent = 0;
  let failed = 0;

  for (const sub of newSubs) {
    try {
      const result = await sendEmail(sub.email, newsletter.subject, newsletter.body_html);

      await supabasePost('newsletter_sends', {
        newsletter_id: newsletter.id,
        subscriber_email: sub.email,
        status: 'sent',
        resend_message_id: result.id || null,
        sent_at: new Date().toISOString(),
      });

      sent++;
      console.log(`  ✅ ${sub.email}`);

      if (sent < newSubs.length) {
        await new Promise(r => setTimeout(r, SEND_DELAY_MS));
      }
    } catch (err) {
      failed++;
      console.error(`  ❌ ${sub.email}: ${err.message}`);

      try {
        await supabasePost('newsletter_sends', {
          newsletter_id: newsletter.id,
          subscriber_email: sub.email,
          status: 'failed',
          error_message: err.message,
        });
      } catch (_) { /* silent */ }
    }
  }

  // 6. Update recipient count
  await supabasePatch('newsletters', `id=eq.${newsletter.id}`, {
    recipient_count: (newsletter.recipient_count || 0) + sent,
  });

  console.log(`\n=== Done ===`);
  console.log(`  Sent: ${sent}`);
  console.log(`  Failed: ${failed}`);
  console.log(`  Newsletter: ${newsletter.subject}`);
}

async function main() {
  // Handle --resend-to-new flag
  if (RESEND_TO_NEW) {
    return resendToNew();
  }

  console.log('=== FRA Weekly Newsletter ===\n');

  // 1. Check if a newsletter was already sent this week
  const weekId = getISOWeek();
  const weekLabel = getWeekLabel();
  console.log(`Edition: ${weekLabel} (${weekId})`);

  const existing = await supabaseGet(
    'newsletters',
    `edition_date=gte.${new Date(new Date().setDate(new Date().getDate() - new Date().getDay())).toISOString().split('T')[0]}&status=eq.sent&limit=1`
  );
  if (existing.length > 0 && !DRY_RUN && !PREVIEW && !TEST_SEND_EMAIL) {
    console.log('\nNewsletter already sent this week. Skipping.');
    console.log(`  Sent: ${existing[0].sent_at}`);
    console.log(`  Subject: ${existing[0].subject}`);
    return;
  }

  // 2. Calculate episode number from previously sent WEEKLY newsletters only (exclude midweek Hot News)
  const sentWeeklies = await supabaseGet('newsletters', 'status=eq.sent&subject=ilike.FRA%20Weekly*&select=id');
  const episodeNumber = sentWeeklies.length + 1;
  console.log(`\nEpisode: #${episodeNumber}`);

  // 3. Fetch content from Supabase
  console.log('Fetching content...');
  const [closingSoon, newlyOpen, justAdded, news, proTip, callSheetListings, communitySpotlights, partners, industryListings] = await Promise.all([
    fetchClosingSoon(),
    fetchNewlyOpen(),
    fetchJustAdded(),
    OPPORTUNITIES_ONLY ? [] : fetchRecentNews(),
    OPPORTUNITIES_ONLY ? null : fetchProTip(),
    fetchCallSheetListings(),
    OPPORTUNITIES_ONLY ? [] : fetchCommunitySpotlights(),
    fetchPartners(),
    OPPORTUNITIES_ONLY ? [] : fetchIndustryListings(),
  ]);

  console.log(`  Closing soon: ${closingSoon.length}`);
  console.log(`  Open now: ${newlyOpen.length}`);
  console.log(`  Just added: ${justAdded.length}`);
  console.log(`  News items: ${news.length}`);
  console.log(`  Pro tip: ${proTip ? 'yes' : 'none'}`);
  console.log(`  Call sheet: ${callSheetListings.length}`);
  console.log(`  Community spotlights: ${communitySpotlights.length}`);
  console.log(`  Partners: ${partners.length}`);
  console.log(`  Industry listings: ${industryListings.length}`);
  console.log(`  ITC featured: ${ITC_OPPORTUNITY ? 'yes' : 'no'}`);
  console.log(`  Member spotlight: ${FEATURED_MEMBER ? FEATURED_MEMBER.name : 'none'}`);
  console.log(`  Listing spotlight: ${FEATURED_LISTING ? FEATURED_LISTING.name : 'none'}`);
  console.log(`  News spotlight: ${NEWS_SPOTLIGHT ? truncate(NEWS_SPOTLIGHT.title, 60) : 'none'}`);

  // Promote any "open" opportunity whose deadline is TODAY into Closing Soon (urgent, red) —
  // otherwise a same-day deadline hides in "Open for Applications". Dedup handles the rest.
  const todayStr = new Date().toISOString().split('T')[0];
  const dueToday = newlyOpen.filter(o => o.deadline_date === todayStr);
  const closingSoonAll = [...dueToday, ...closingSoon];
  if (dueToday.length > 0) console.log(`  Due TODAY (promoted to Closing Soon): ${dueToday.map(o => o.title).join(', ')}`);

  // 3. Generate newsletter HTML
  const data = { closingSoon: closingSoonAll, newlyOpen, justAdded, news, proTip, weekLabel, callSheetListings, communitySpotlights, partners, episodeNumber, itcOpportunity: ITC_OPPORTUNITY, nfvfOpportunity: NFVF_OPPORTUNITY, industryListings, featuredMember: FEATURED_MEMBER, featuredListing: FEATURED_LISTING };
  const html = buildNewsletterHtml(data);
  const plainText = buildPlainText(data);
  // Dynamic subject line — lead with the AFX spotlight, then NFVF, then news, then directory, then member
  let subject;
  if (FEATURED_CALLS) {
    subject = `FRA Weekly — ${weekLabel} · ${FEATURED_CALLS.headline}`;
  } else if (WRITERS_SPOTLIGHT) {
    subject = `FRA Weekly — ${weekLabel} · ${WRITERS_SPOTLIGHT.title}`;
  } else if (AFX_SPOTLIGHT && AFX_SPOTLIGHT.enabled) {
    subject = `FRA Weekly — ${weekLabel} · Introducing AFX, the African Film Exchange`;
  } else if (NFVF_OPPORTUNITY) {
    subject = `FRA Weekly — ${weekLabel} · Featured Fund: ${NFVF_OPPORTUNITY.title.length > 50 ? NFVF_OPPORTUNITY.title.slice(0, 47).replace(/\s+\S*$/, '') + '...' : NFVF_OPPORTUNITY.title}`;
  } else if (NEWS_SPOTLIGHT) {
    const shortTitle = NEWS_SPOTLIGHT.title.length > 60 ? NEWS_SPOTLIGHT.title.slice(0, 57).replace(/\s+\S*$/, '') + '...' : NEWS_SPOTLIGHT.title;
    subject = `FRA Weekly — ${weekLabel} · ${shortTitle}`;
  } else if (FEATURED_LISTING) {
    subject = `FRA Weekly — ${weekLabel} · Directory Spotlight: ${FEATURED_LISTING.name}`;
  } else if (FEATURED_MEMBER) {
    subject = `FRA Weekly — ${weekLabel} · Founding Member Spotlight: ${FEATURED_MEMBER.name}`;
  } else if (news.length > 0 && news[0].title) {
    const shortTitle = news[0].title.length > 50 ? news[0].title.slice(0, 47).replace(/\s+\S*$/, '') + '...' : news[0].title;
    subject = `FRA Weekly: ${shortTitle}`;
  } else if (closingSoon.length > 0) {
    subject = `FRA Weekly: ${closingSoon.length} deadline${closingSoon.length !== 1 ? 's' : ''} closing — don't miss out`;
  } else {
    subject = `FRA Weekly: What's new for African filmmakers — ${weekLabel}`;
  }

  if (PREVIEW) {
    process.stdout.write(html);
    return;
  }

  console.log(`\nSubject: ${subject}`);
  console.log(`HTML size: ${(html.length / 1024).toFixed(1)} KB`);

  // 4. Fetch subscribers (or use single test address)
  let subscribers;
  if (TEST_SEND_EMAIL) {
    console.log(`\n--- TEST SEND — sending only to ${TEST_SEND_EMAIL} ---`);
    subscribers = [{ email: TEST_SEND_EMAIL, unsubscribe_token: null, id: 'test' }];
  } else {
    subscribers = await fetchSubscribers();
    console.log(`Subscribers: ${subscribers.length}`);
    if (subscribers.length === 0) {
      console.log('No subscribers found. Exiting.');
      return;
    }
  }

  // 5. Store newsletter in Supabase (skip for test sends)
  let newsletter;
  if (TEST_SEND_EMAIL) {
    newsletter = { id: 'test-preview', subject, body_html: html, body_plain: plainText };
    console.log('\n--- TEST SEND — skipping DB storage ---');
  } else {
    [newsletter] = await supabasePost('newsletters', {
      subject,
      body_html: html,
      body_plain: plainText,
      edition_date: new Date().toISOString().split('T')[0],
      status: DRY_RUN ? 'draft' : 'sending',
      recipient_count: subscribers.length,
      metadata: {
        closing_soon_count: closingSoon.length,
        open_count: newlyOpen.length,
        just_added_count: justAdded.length,
        news_count: news.length,
        pro_tip_id: proTip?.id || null,
        week_id: weekId,
      },
    });
    console.log(`\nNewsletter stored: ${newsletter.id}`);
  }

  if (DRY_RUN) {
    console.log('\n--- DRY RUN — not sending emails ---');
    console.log(`Draft saved with id: ${newsletter.id}`);
    // Save preview file
    writeFileSync(`newsletter_preview_${weekId}.html`, html);
    console.log(`Preview written to: newsletter_preview_${weekId}.html`);
    return;
  }

  // 6. Send to subscribers (with per-subscriber click tracking)
  //    - Replace {{NEWSLETTER_ID}} once in the template
  //    - Pre-insert a newsletter_sends record to get the send_id
  //    - Replace {{SEND_ID}} per-subscriber so every link tracks back to them
  console.log('\nSending emails...\n');
  let sent = 0;
  let failed = 0;

  const htmlWithNid = html.replace(/\{\{NEWSLETTER_ID\}\}/g, newsletter.id);

  for (const sub of subscribers) {
    try {
      let personalHtml;
      let sendRecordId = null;

      if (TEST_SEND_EMAIL) {
        // Test send: no DB record, placeholder tracking IDs
        personalHtml = htmlWithNid
          .replace(/\{\{SEND_ID\}\}/g, 'test-send')
          .replace(/\{\{UNSUBSCRIBE_URL\}\}/g, `${siteUrl}/api/unsubscribe`);
      } else {
        // Pre-insert send record to get its ID for tracking links
        const [sendRecord] = await supabasePost('newsletter_sends', {
          newsletter_id: newsletter.id,
          subscriber_email: sub.email,
          status: 'pending',
        });
        sendRecordId = sendRecord.id;

        const unsubscribeUrl = sub.unsubscribe_token
          ? `${siteUrl}/api/unsubscribe?token=${sub.unsubscribe_token}`
          : `${siteUrl}`;
        personalHtml = htmlWithNid
          .replace(/\{\{SEND_ID\}\}/g, sendRecord.id)
          .replace(/\{\{UNSUBSCRIBE_URL\}\}/g, unsubscribeUrl);
      }

      const result = await sendEmail(sub.email, subject, personalHtml);

      if (!TEST_SEND_EMAIL && sendRecordId) {
        await supabasePatch('newsletter_sends', `id=eq.${sendRecordId}`, {
          status: 'sent',
          resend_message_id: result.id || null,
          sent_at: new Date().toISOString(),
        });
      }

      sent++;
      console.log(`  ✅ ${sub.email}`);

      if (sent < subscribers.length) {
        await new Promise(r => setTimeout(r, SEND_DELAY_MS));
      }
    } catch (err) {
      failed++;
      console.error(`  ❌ ${sub.email}: ${err.message}`);

      if (!TEST_SEND_EMAIL) {
        try {
          await supabasePost('newsletter_sends', {
            newsletter_id: newsletter.id,
            subscriber_email: sub.email,
            status: 'failed',
            error_message: err.message,
          });
        } catch (_) { /* silent */ }
      }
    }
  }

  // 7. Update newsletter status (skip for test sends)
  if (!TEST_SEND_EMAIL) {
    const finalStatus = failed === subscribers.length ? 'failed' : 'sent';
    await supabasePatch('newsletters', `id=eq.${newsletter.id}`, {
      status: finalStatus,
      sent_at: new Date().toISOString(),
      recipient_count: sent,
    });
    console.log(`\n=== Done ===`);
    console.log(`  Sent: ${sent}`);
    console.log(`  Failed: ${failed}`);
    console.log(`  Total subscribers: ${subscribers.length}`);
    console.log(`  Newsletter ID: ${newsletter.id}`);
    console.log(`  Status: ${finalStatus}`);
  } else {
    console.log(`\n=== Test Send Done ===`);
    console.log(`  Sent to: ${TEST_SEND_EMAIL}`);
    console.log(`  Result: ${sent === 1 ? 'SUCCESS ✅' : 'FAILED ❌'}`);
    console.log(`  Run without --test-send= to send to all subscribers.`);
  }
}

main().catch(err => {
  console.error('\nFATAL:', err);
  process.exit(1);
});
