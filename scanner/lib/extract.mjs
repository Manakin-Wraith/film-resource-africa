// URL, geo and page-field extraction helpers (moved verbatim from scan_opportunities.mjs).

export function extractDomain(url) {
  try {
    let u = url.trim();
    if (!u.startsWith('http')) u = 'https://' + u;
    return new URL(u).hostname.replace(/^www\./, '');
  } catch { return null; }
}

// Domains that are never real film opportunities (false-positive sources).
// Source of truth: scanner_config.json → exclude_domains.list. Call setExcludeDomains(config)
// once after loading the config. Matches the domain and its parent domain.
let EXCLUDE_DOMAINS = null;
export function setExcludeDomains(scannerConfig) {
  EXCLUDE_DOMAINS = new Set(
    (scannerConfig?.exclude_domains?.list || []).map(d => d.toLowerCase().replace(/^www\./, ''))
  );
}
export function isExcludedDomain(url) {
  if (EXCLUDE_DOMAINS === null) {
    throw new Error('isExcludedDomain called before setExcludeDomains(config) — load scanner_config.json first');
  }
  const d = extractDomain(url);
  if (!d) return false;
  return EXCLUDE_DOMAINS.has(d) || EXCLUDE_DOMAINS.has(d.replace(/^[^.]+\./, ''));
}

// A1 — non-canonical sources: URL shorteners and social platforms are never a canonical
// apply/source page. An opportunity whose only URL is one of these cannot be page-corroborated,
// so it is quarantined as 'unverified' (never public) for a human to resolve. This is the exact
// vector that produced the lnkd.in phantom listings (#294/#296).
const NON_CANONICAL_SOURCES = new Set([
  'lnkd.in', 'bit.ly', 't.co', 'tinyurl.com', 'ow.ly', 'buff.ly', 'rebrand.ly', 'cutt.ly', 'shorturl.at',
  'linkedin.com', 'facebook.com', 'fb.com', 'instagram.com', 'x.com', 'twitter.com', 'threads.net', 'tiktok.com',
]);
export function isNonCanonicalSource(url) {
  const d = extractDomain(url);
  if (!d) return false;
  return NON_CANONICAL_SOURCES.has(d) || NON_CANONICAL_SOURCES.has(d.replace(/^[^.]+\./, ''));
}

// Returns true for URLs that are clearly news articles rather than application pages.
// Date-based paths (/2026/04/) and /blog/ /news/ /article/ segments are strong indicators.
// PDFs are excluded — they can be legitimate call-for-entries documents.
export function isNewsArticleUrl(url) {
  if (!url) return false;
  try {
    const path = new URL(url).pathname.toLowerCase();
    if (path.endsWith('.pdf')) return false;
    if (/\/\d{4}\/\d{1,2}\//.test(path)) return true;        // /2026/04/ date paths
    if (/\/(blog|news|article|articles|post|posts|story|stories|press-release|media-release)\//i.test(path)) return true;
    // NB: deliberately NO slug-density heuristic here — it false-rejected real call-for-entries
    // pages (long hyphenated slugs). The actual news/non-opportunity safety net is the
    // _isActualOpportunity gate in the insert pipeline (works post-scrape via Claude).
    return false;
  } catch { return false; }
}

// ─── Pre-insert QC helpers ───────────────────────────────────────────────────

const COUNTRY_KEYWORDS = {
  nigeria: ['nigeria', 'nigerian', 'lagos', 'nollywood', 'abuja'],
  'south-africa': ['south africa', 'south african', 'cape town', 'johannesburg', 'durban', 'joburg'],
  kenya: ['kenya', 'kenyan', 'nairobi', 'mombasa'],
  ghana: ['ghana', 'ghanaian', 'accra', 'ghallywood', 'kumasi'],
  egypt: ['egypt', 'egyptian', 'cairo', 'alexandria'],
  morocco: ['morocco', 'moroccan', 'marrakech', 'casablanca', 'ouarzazate', 'rabat'],
  tanzania: ['tanzania', 'tanzanian', 'dar es salaam', 'zanzibar', 'dodoma'],
  ethiopia: ['ethiopia', 'ethiopian', 'addis ababa', 'addis'],
  uganda: ['uganda', 'ugandan', 'kampala'],
  rwanda: ['rwanda', 'rwandan', 'kigali'],
  senegal: ['senegal', 'senegalese', 'dakar'],
  cameroon: ['cameroon', 'cameroonian', 'yaoundé', 'douala'],
  tunisia: ['tunisia', 'tunisian', 'tunis', 'carthage'],
  zimbabwe: ['zimbabwe', 'zimbabwean', 'harare'],
  'burkina-faso': ['burkina faso', 'burkinabè', 'ouagadougou', 'fespaco'],
};
const PAN_AFRICAN_KW = ['africa', 'african', 'pan-african', 'continent', 'sub-saharan', 'global south'];

export function detectCountry(text) {
  const lower = text.toLowerCase();
  let best = null, bestCount = 0;
  for (const [slug, kws] of Object.entries(COUNTRY_KEYWORDS)) {
    const c = kws.filter(kw => lower.includes(kw)).length;
    if (c > bestCount) { best = slug; bestCount = c; }
  }
  return bestCount > 0 ? best : null;
}

export function detectGeoScope(text) {
  const lower = text.toLowerCase();
  const countryHits = Object.values(COUNTRY_KEYWORDS).flat().filter(kw => lower.includes(kw)).length;
  const panHits = PAN_AFRICAN_KW.filter(kw => lower.includes(kw)).length;
  if (panHits >= 2 || (panHits >= 1 && countryHits === 0)) return 'pan_african';
  if (countryHits > 0) return 'country_specific';
  if (/international|global|worldwide|open to all/i.test(text)) return 'international';
  return null;
}

// ─── Africa relevance gate ───────────────────────────────────────────────────
//
// An opportunity must pass at least ONE of these checks to be inserted:
//   1. Geo signal: text contains African country names or pan-African terms
//   2. Known Africa-specific source org
//   3. Title/content references a known Africa-adjacent funder or programme
//
// "international" scope alone is not enough — we skip those unless they
// come from a trusted Africa-specific source.

const AFRICA_SPECIFIC_SOURCES = new Set([
  'Realness Institute', 'Docubox', 'Durban FilmMart', 'FESPACO',
  'Maisha Film Lab', 'Big World Cinema', 'Gauteng Film Commission',
  'Western Cape Film Commission', 'KwaZulu-Natal Film Commission',
  'Uganda Communications Commission', 'Uganda Film Festival',
  'African Film Press', 'Sinema Focus', 'Africa is a Country',
  'Nollywood Reinvented', 'The British Blacklist',
  // African news outlets — trusted on source so their coverage is never relevance-filtered.
  'Premium Times Arts', 'Screen Africa', 'OkayAfrica', 'The Continent', 'Mail & Guardian Arts',
]);

const AFRICA_ADJACENT_TERMS = [
  'hubert bals', 'world cinema fund', 'bertha fund',
  'idfa bertha', 'hot docs crosscurrents', 'crosscurrents fund',
  'realness', 'docubox', 'maisha', 'fespaco', 'durban film mart',
  'durban filmmart', 'nfvf', 'safta', 'catapult film fund',
  'multichoice', 'showmax', 'canal+', 'mnet films',
  'africa is a country', 'african producers accelerator',
  'big world cinema', 'open cities', 'afriff', 'amaa',
  'zanzibar film', 'marrakech film', 'carthage film',
  'cape town film', 'nairobi film', 'lagos film',
];

export function isAfricaRelevant(combinedText, source) {
  const lower = combinedText.toLowerCase();

  // Check 1: Africa-specific source
  if (source && AFRICA_SPECIFIC_SOURCES.has(source)) return true;

  // Check 2: African country or pan-African geo signal
  const geoScope = detectGeoScope(combinedText);
  if (geoScope === 'pan_african' || geoScope === 'country_specific') return true;

  // Check 3: Known Africa-adjacent funder/programme term in content
  if (AFRICA_ADJACENT_TERMS.some(t => lower.includes(t))) return true;

  return false;
}

// ─── Regex-based opportunity field extraction (no AI required) ───────────────
//
// Extracts structured fields from page text using pattern matching.
// Rules only (no LLM): the scanner's extractor, and the legacy monolith's fallback/supplement.

export function regexExtractFields(pageText) {
  const text = pageText || '';
  const lower = text.toLowerCase();
  const result = {};

  // ── Deadline extraction ──
  // Look for date patterns near deadline-related keywords
  const deadlineSection = text.match(/(?:deadline|closing date|due date|submit by|apply by|applications? close|closes?)[:\s—–-]*([^\n.]{5,80})/i);
  if (deadlineSection) {
    const dateStr = deadlineSection[1].trim();
    // Validate it looks like a date (has a month name or date-like pattern)
    if (/(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec|\d{1,2}[\s/.-]\d{1,2}[\s/.-]\d{2,4}|\d{4}[-/]\d{2})/i.test(dateStr)) {
      result['Next Deadline'] = dateStr.replace(/[.;,]+$/, '').slice(0, 60);
    }
  }
  // Fallback: standalone date near "deadline" word (within 200 chars)
  if (!result['Next Deadline']) {
    const deadlineBlock = text.match(/deadline[\s\S]{0,200}/i);
    if (deadlineBlock) {
      const dateMatch = deadlineBlock[0].match(/(\d{1,2}\s+(?:January|February|March|April|May|June|July|August|September|October|November|December)\s+\d{4})/i)
        || deadlineBlock[0].match(/((?:January|February|March|April|May|June|July|August|September|October|November|December)\s+\d{1,2},?\s+\d{4})/i)
        || deadlineBlock[0].match(/(\d{4}[-/]\d{2}[-/]\d{2})/);
      if (dateMatch) result['Next Deadline'] = dateMatch[1];
    }
  }
  // Rolling deadline detection
  if (!result['Next Deadline'] && /\b(rolling|ongoing|no deadline|open[-\s]?ended|year[-\s]?round)\b/i.test(text)) {
    result['Next Deadline'] = 'Rolling';
  }

  // ── Eligibility extraction ──
  const eligPatterns = [
    /(?:who can apply|eligibility|eligible|requirements?|open to)[:\s—–-]*((?:[^\n]{10,200}\n?){1,3})/i,
    /(?:applicants? (?:must|should|need to))[:\s]*((?:[^\n]{10,200}\n?){1,2})/i,
    /(?:this (?:call|fund|grant|programme|program|fellowship|residency) is (?:open )?(?:to|for))[:\s]*((?:[^\n]{10,150}\n?){1,2})/i,
  ];
  for (const pat of eligPatterns) {
    const m = text.match(pat);
    if (m && m[1].trim().length > 15) {
      result['Who Can Apply / Eligibility'] = m[1].trim().replace(/\s{2,}/g, ' ').slice(0, 300);
      break;
    }
  }

  // ── Benefits / what you get extraction ──
  const benefitPatterns = [
    /(?:what (?:you|participants?|fellows?|grantees?) (?:will )?(?:get|receive)|benefits?|prize|award|funding amount|grant (?:amount|value)|support includes?)[:\s—–-]*((?:[^\n]{10,200}\n?){1,3})/i,
    /(?:selected (?:projects?|filmmakers?|participants?) (?:will )?receive)[:\s]*((?:[^\n]{10,200}\n?){1,2})/i,
    /(?:up to|total of|worth|valued at)\s*([€$£¥₦R]?\s*[\d,.]+\s*(?:k|m|million|thousand|USD|EUR|GBP|ZAR|NGN)?)/i,
  ];
  for (const pat of benefitPatterns) {
    const m = text.match(pat);
    if (m && m[1].trim().length > 5) {
      result['What Do You Get If Selected?'] = m[1].trim().replace(/\s{2,}/g, ' ').slice(0, 300);
      break;
    }
  }
  // Supplement: find currency amounts as benefits hint
  if (!result['What Do You Get If Selected?']) {
    const amountMatch = text.match(/([€$£¥₦R]\s*[\d,.]+(?:\s*(?:k|m|million|thousand|USD|EUR|GBP|ZAR|NGN))?)/i);
    if (amountMatch && /fund|grant|prize|award|support|fellowship/i.test(lower)) {
      result['What Do You Get If Selected?'] = `Funding: ${amountMatch[1]}`;
    }
  }

  // ── Cost extraction ──
  if (/\b(no (?:entry |submission |application )?fee|free (?:to apply|of charge|submission)|fee[\s:-]*free|no cost)\b/i.test(text)) {
    result['Cost'] = 'Free';
  } else {
    const feeMatch = text.match(/(?:(?:entry|submission|application|registration)\s*fee)[:\s—–-]*((?:[€$£¥₦R]?\s*[\d,.]+[^\n]{0,50})|free)/i);
    if (feeMatch) {
      result['Cost'] = feeMatch[1].trim().slice(0, 80);
    }
  }

  // ── Format / type of work ──
  const formatKeywords = {
    'Feature Films': /\b(feature[- ]?film|feature[- ]?length|full[- ]?length film)\b/i,
    'Short Films': /\b(short film|short[- ]form)\b/i,
    'Documentary': /\b(documentary|docu(?:mentary|series|drama)?)\b/i,
    'Animation': /\b(animat(?:ion|ed))\b/i,
    'Series': /\b(tv series|web series|television|episodic)\b/i,
    'All Formats': /\b(all (?:genres?|formats?|types?)|any format|any genre)\b/i,
  };
  const detectedFormats = [];
  for (const [label, regex] of Object.entries(formatKeywords)) {
    if (regex.test(text)) detectedFormats.push(label);
  }
  if (detectedFormats.length > 0) {
    result['For Films or Series?'] = detectedFormats.length > 2 ? 'All Formats' : detectedFormats.join(' / ');
  }

  // ── What to submit ──
  const submitPatterns = [
    /(?:required (?:materials?|documents?)|submission (?:requirements?|materials?|guidelines?))[:\s—–-]*((?:[^\n]{10,200}\n?){1,4})/i,
    /(?:please (?:submit|send|provide|include))[:\s]*((?:[^\n]{10,150}\n?){1,3})/i,
    /(?:application (?:must|should) include)[:\s]*((?:[^\n]{10,200}\n?){1,3})/i,
    /(?:what to submit)[:\s—–-]*((?:[^\n]{10,200}\n?){1,4})/i,
  ];
  for (const pat of submitPatterns) {
    const m = text.match(pat);
    if (m && m[1].trim().length > 15) {
      const candidate = m[1].trim().replace(/\s{2,}/g, ' ').slice(0, 400);
      // Quality check: reject nav-like text (too many capitalized words in sequence)
      const words = candidate.split(/\s+/);
      const capWords = words.filter(w => /^[A-Z]/.test(w)).length;
      if (capWords / words.length > 0.7 && words.length > 10) continue; // Likely nav
      result['What to Submit'] = candidate;
      break;
    }
  }

  // ── Description (first substantial paragraph about the programme) ──
  const descPatterns = [
    /(?:about (?:the )?(?:programme|program|fund|grant|fellowship|residency|lab|call))[:\s—–-]*((?:[^\n]{30,300}\n?){1,3})/i,
    /(?:(?:this|the) (?:programme|program|fund|grant|fellowship|residency|lab|initiative|scheme))\s+((?:is|supports?|provides?|offers?|aims?|seeks?)[^\n]{20,250})/i,
  ];
  for (const pat of descPatterns) {
    const m = text.match(pat);
    if (m && m[1].trim().length > 30) {
      result.description = m[1].trim().replace(/\s{2,}/g, ' ').slice(0, 400);
      break;
    }
  }

  // ── Category inference ──
  if (/\b(festival|film festival|submit your film|call for entries|screening)\b/i.test(text)) {
    result.category = 'Festivals';
  } else if (/\b(lab|fellowship|residency|incubator|talent|mentorship)\b/i.test(text)) {
    result.category = 'Labs & Fellowships';
  } else if (/\b(market|pitch|pitching forum|co-?production|slate)\b/i.test(text)) {
    result.category = 'Markets & Pitching';
  } else if (/\b(training|workshop|masterclass|course|skill)\b/i.test(text)) {
    result.category = 'Training';
  } else if (/\b(distribution|sales agent|acquisition|theatrical release)\b/i.test(text)) {
    result.category = 'Distribution';
  } else if (/\b(grant|fund|financing|bursary|subsidy|rebate|incentive)\b/i.test(text)) {
    result.category = 'Funds & Grants';
  }

  // ── Determine if this is an actual opportunity page ──
  const oppSignals = ['apply', 'submit', 'deadline', 'eligib', 'open call', 'call for',
    'application', 'grant', 'fund', 'fellowship', 'residency', 'lab', 'programme', 'program'];
  const signalCount = oppSignals.filter(s => lower.includes(s)).length;
  if (signalCount >= 3) {
    result._isActualOpportunity = true;
  } else if (signalCount <= 1 && text.length > 500) {
    // Long page with almost no opportunity language — likely not actionable
    result._isActualOpportunity = false;
  }

  return result;
}

// ─── Deadline text → date parsing ─────────────────────────────────────────────
// Parse a free-text "Next Deadline" into a YYYY-MM-DD string for cadence math. Strategy:
// collect every date mention that carries a 4-digit year, then pick the next actionable one —
// the earliest FUTURE date, or if all are past, the latest PAST date. Returns null for
// rolling/TBC/prose with no year-qualified date (year-less "1 July" is intentionally skipped
// to avoid guessing). `now` is injected for testability. Reused by the Phase-C re-verify pass.
const _MONTHS = { jan:1, feb:2, mar:3, apr:4, may:5, jun:6, jul:7, aug:8, sep:9, oct:10, nov:11, dec:12 };
export function monthNum(s) { return _MONTHS[s.slice(0, 3).toLowerCase()] || null; }

export function parseDeadlineToDate(text, now = new Date()) {
  if (!text) return null;
  const t = String(text).toLowerCase();
  // Pure rolling/ongoing/TBC with no concrete date → no cadence date.
  if (/\b(rolling|ongoing|tbc|to be confirmed)\b/.test(t) && !/\d{4}/.test(t)) return null;

  const monthAlt = 'jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?';
  const dates = [];
  let m;
  // "19 April 2026" / "09 march 2026" / "18th July 2025"
  const reA = new RegExp(`\\b(\\d{1,2})(?:st|nd|rd|th)?\\s+(${monthAlt})\\.?\\s+(\\d{4})\\b`, 'gi');
  while ((m = reA.exec(t))) {
    const day = +m[1], mon = monthNum(m[2]), yr = +m[3];
    if (mon && day >= 1 && day <= 31) dates.push(Date.UTC(yr, mon - 1, day));
  }
  // "April 10, 2026" / "Jan 07 2026" / "April 4th, 2026" / "OCTOBER 2, 2024"
  const reB = new RegExp(`\\b(${monthAlt})\\.?\\s+(\\d{1,2})(?:st|nd|rd|th)?,?\\s+(\\d{4})\\b`, 'gi');
  while ((m = reB.exec(t))) {
    const mon = monthNum(m[1]), day = +m[2], yr = +m[3];
    if (mon && day >= 1 && day <= 31) dates.push(Date.UTC(yr, mon - 1, day));
  }

  if (!dates.length) return null;
  const today = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
  const future = dates.filter(d => d >= today).sort((a, b) => a - b);
  const chosen = future.length ? future[0] : dates.sort((a, b) => b - a)[0];
  return new Date(chosen).toISOString().slice(0, 10);
}

// ─── Re-verification helpers (ported from scan_opportunities.mjs for the monitor job) ───────

// Append a cycle's deadline to cycle_history (dedup by date). `now` is injected for tests.
export function addCycle(history, deadlineDate, source, now = new Date()) {
  const list = Array.isArray(history) ? history : [];
  if (!deadlineDate) return list;
  if (list.some(c => c && c.deadline === deadlineDate)) return list;
  return [...list, { deadline: deadlineDate, recorded_at: now.toISOString(), source }];
}

// True when fetched page text is empty/too short or is a bot-challenge page.
// Challenge / bot-wall wording in the first 300 characters (pattern only, no length rule).
export const looksBlockedText = (pageText) =>
  /verif(y|ying) you are|cloudflare|just a moment|enable javascript|are you a robot/i.test(String(pageText || '').slice(0, 300));
export function looksBlocked(pageText) {
  return !pageText || pageText.length < 120 || looksBlockedText(pageText);
}

// Normalise page-derived deadline text before it is written to a published row: strip markup and
// URLs, collapse whitespace, cap at 80 chars.
export function sanitizeDeadlineText(text) {
  return String(text ?? '').replace(/<[^>]*>/g, ' ').replace(/https?:\/\/\S+|www\.\S+/gi, ' ').replace(/\s+/g, ' ').trim().slice(0, 80);
}

const _MONTH_NAMES = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
// 'YYYY-MM-DD' -> 'D Month YYYY' (null when not a valid date).
export function formatDeadlineDate(dateStr) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateStr || '');
  if (!m || +m[2] < 1 || +m[2] > 12) return null;
  return `${+m[3]} ${_MONTH_NAMES[+m[2] - 1]} ${m[1]}`;
}
