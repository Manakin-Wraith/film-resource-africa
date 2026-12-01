// Deduplication, junk-title and opportunity-signal helpers (moved verbatim from scan_opportunities.mjs).

// Normalize URLs for comparison (strip trailing slash, query params, protocol)
export const normalizeUrl = (u) => u ? u.toLowerCase().replace(/^https?:\/\//, '').replace(/\/+$/, '').replace(/\?.*$/, '') : '';

// Extract significant keywords (3+ chars, no stopwords)
const STOPWORDS = new Set(['the','and','for','from','with','this','that','are','was','were','been','have','has',
  'its','not','but','what','all','can','had','her','one','our','out','you','his','how','into','who',
  'will','each','make','like','long','look','many','some','them','than','then','these','would',
  'about','could','other','after','more','also','back','been','being','both','came','come','does',
  'done','down','even','find','give','going','good','here','just','know','most','much','must','need',
  'only','over','said','should','show','side','such','take','tell','very','want','well','went',
  'when','where','which','while','your','open','new','now','film','films','2026','2025','call',
  'award','awards','edition','announces','announced','applications']);

export function stripSiteSuffix(title) {
  // Remove trailing " - sitename.com" / " | Site Name" patterns added by page <title> tags
  return title
    .replace(/\s*[-–—|]\s*[a-z0-9-]+\.(com|org|net|co|io|tv|africa|ng|za|ke|uk)\b.*$/i, '')
    .replace(/\s*[-–—|]\s*[A-Z][\w\s&]+$/, m => m.length < 30 ? '' : m)
    .trim();
}

export function extractKeywords(text) {
  return stripSiteSuffix(text).toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter(w => w.length >= 3 && !STOPWORDS.has(w));
}

export function keywordOverlap(titleA, titleB) {
  const kwA = new Set(extractKeywords(titleA));
  const kwB = new Set(extractKeywords(titleB));
  if (kwA.size === 0 || kwB.size === 0) return 0;
  let overlap = 0;
  for (const w of kwA) { if (kwB.has(w)) overlap++; }
  const minSize = Math.min(kwA.size, kwB.size);
  return overlap / minSize;
}

export function isDuplicate(title, existingSet) {
  const normalized = title.toLowerCase().trim();
  for (const existing of existingSet) {
    // Exact match
    if (normalized === existing) return true;
    // Substring containment
    if (normalized.length > 20 && existing.length > 20) {
      if (normalized.includes(existing) || existing.includes(normalized)) return true;
    }
    // Keyword overlap: >40% of the shorter title's keywords match
    if (keywordOverlap(normalized, existing) >= 0.4) return true;
  }
  return false;
}

// Filter out directory/aggregation/news pages that aren't actual opportunities
const JUNK_TITLE_PATTERNS = [
  // Existing list/directory patterns
  /\bdirectory\b/i,
  /\bgrants? list\b/i,
  /^home\s*[-–—]?/i,
  /^home\b/i,
  /\bfunding opportunities\b.*closing/i,
  /\btop \d+ (?:grants?|funds?)\b/i,
  /\bavailable right now\b/i,
  /\bclosing in (?:january|february|march|april|may|june|july|august|september|october|november|december)/i,
  /\bbest film grants\b/i,
  /\bgrants? (?:&|and) funding opportunities\b/i,
  /\bcurrently open to\b/i,
  /\b(?:grants?|funds?) for african filmmakers\s*[-–—]?\s*film/i,

  // Film/TV news articles masquerading as opportunities
  /\bline.?up\b/i,                                          // "announces 2026 lineup"
  /\bfilms? turning \d+\b/i,                                // "25 films turning 10"
  /\b\d+ (?:african |best |must.see )?films?\b/i,           // "10 African films to watch"
  /\bfilms? (?:and|&) (?:tv shows?|series|television)\b/i,  // "Films and TV Shows Releasing"
  /\bfilms? (?:to watch|you (?:must|should)|worth)\b/i,
  /\breleasing in \d{4}\b/i,                                // "releasing in 2026"
  /\b(?:\d{4} )?(?:tv|ramadan|schedule)\b.*\bseries\b/i,   // TV/Ramadan schedules
  /\bschedule\b.*\b(?:tv|series|show|season)\b/i,

  // Film reviews
  /\breview\s*[–—:]/i,                                      // "Title review –"
  /[–—:]\s*review\b/i,                                      // "Review: Title"

  // Oscar/festival race (news) vs open call (opportunity)
  /\b(?:oscar|academy award)s?\s+(?:submission|entry|race|contender|campaign)\b/i,
  /\b(?:race|compete|competing|shortlist) (?:for|at) the (?:oscar|academy|cannes|berlinale)\b/i,
  /\b\d+ (?:arab|african|asian) films? (?:join|in) the race\b/i,

  // Pure news/analysis that isn't actionable
  /\bwho is (?:the |a )\b/i,                               // "Who is the Real Power"
  /\bpower (?:ranking|list|index)\b/i,
  /\bstrategic roadmap\b/i,
  /\bbox office\b/i,
  /\bopening weekend\b/i,
  /\bwikipedia\b/i,
  /^msn\b/i,
  /^(?:login|sign in|gms login)\b/i,                        // Login pages

  // Grant/award result announcements — past tense, not open calls
  /\b(?:wins?|won|bags?|bagged|lands?|secures?|secured|scoops?|clinch(?:es?)?)\b.{0,50}\b(?:grant|fund|award|fellowship|prize|bursary)\b/i,
  /\b(?:awarded|receives?|received)\b.{0,50}\b(?:grant|fund|fellowship|prize|bursary)\b/i,
  /\b(?:grant|fund|award|fellowship|prize)\b.{0,50}\b(?:goes? to|awarded to|received by|presented to|claimed by|won by)\b/i,
  /\b(?:winner|recipient|awardee)s?\b.{0,30}\b(?:announced|revealed|named|selected)\b/i,

  // Shortlist / selection result announcements
  /\b(?:shortlist|longlist)(?:ed|s)?\b/i,                  // "shortlisted for HBF", "HBF longlist"
  /\b\d+\s+(?:african\s+)?(?:films?|projects?|filmmakers?)\s+(?:selected|chosen|shortlisted|awarded)\b/i,
  /\bannounces?\s+(?:its\s+|the\s+)?\d{4}\s+(?:grant|fund|fellow|lab|winner|selection|recipient)s?\b/i,

  // Editorial, guide, listicle content
  /\bhow\s+to\s+(?:apply|get|win|write|access|secure)\b/i, // advice articles
  /\b(?:complete|ultimate|beginner|practical)\s+guide\b/i,
  /\b\d+\s+(?:tips?|ways?|steps?)\s+(?:to|for)\s+(?:apply|get|win|write)\b/i,

  // Interview / profile / opinion content
  /^(?:interview|in\s+conversation|q\s*[&+]\s*a|profile|opinion|essay|analysis)\s*:/i,
  /[–—:]\s*(?:an?\s+)?(?:interview|profile|conversation)\s+with\b/i,
];

// Strong signals: present in actionable open-call language; one is sufficient.
const OPPORTUNITY_SIGNALS_STRONG = [
  'call for', 'open call', 'call for entries', 'call for submissions',
  'apply now', 'apply by', 'applications open', 'applications now open',
  'submit your', 'submit your film', 'open for submissions',
  'pitch forum', 'co-production fund',
  'development programme', 'development program',
  'commission fund', 'award fund', 'prize fund', 'bursary', 'stipend',
  'rebate', 'incentive',
];

// Weak signals: common in both news and open calls; require a strong signal alongside them.
const OPPORTUNITY_SIGNALS_WEAK = [
  'grant', 'fund', 'fellowship', 'residency', 'lab', 'accelerator',
  'financing', 'application', 'apply', 'deadline',
  'training', 'workshop', 'masterclass',
];

export function hasOpportunitySignal(title, snippet) {
  const text = `${title} ${snippet || ''}`.toLowerCase();
  if (OPPORTUNITY_SIGNALS_STRONG.some(w => text.includes(w))) return true;
  // Weak signals only count when paired with at least one other weak signal
  // (e.g. "fellowship application" or "grant deadline" → likely actionable)
  const weakHits = OPPORTUNITY_SIGNALS_WEAK.filter(w => text.includes(w));
  return weakHits.length >= 2;
}

export function isJunkTitle(title) {
  return JUNK_TITLE_PATTERNS.some(p => p.test(title));
}

export function slugify(text) {
  return text.toLowerCase()
    .replace(/[^a-z0-9\s-]/g, '')
    .replace(/\s+/g, '-')
    .replace(/-+/g, '-')
    .slice(0, 80)
    .replace(/-$/, '');
}
