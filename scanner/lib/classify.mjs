// Rules-only focus classifier (no LLM, no network): decides whether a candidate is a real, actionable
// opportunity for film/media creators and which editorial focus it belongs to (africa / ai / both).
//
// Every decision comes from title / url / snippet / page text. Fields come from regexExtractFields only
// and are never invented: what the page does not state stays empty. When evidence is weak the candidate is
// REJECTED with a reason code (a human reviews everything inserted, junk wastes their time); the reason is
// counted per run so yield can be tuned. Matching is accent-insensitive and covers English, French,
// Portuguese and basic Arabic vocabulary.
import { deriveFocus } from './focus.mjs';
import {
  detectCountry, detectGeoScope, isAfricaRelevant, isExcludedDomain, isNewsArticleUrl,
  parseDeadlineToDate, regexExtractFields,
} from './extract.mjs';
import { hasOpportunitySignal, isJunkTitle } from './dedup.mjs';

// Bump when the rules change: discover only trusts remembered rejections stamped with the current version.
export const RULES_VERSION = 3;

// Film / media-creator gate. Overridden by scanner_config.json -> film_media_gate. strong = unambiguous
// film/audiovisual vocabulary (at least one is REQUIRED); weak = supporting evidence only, never enough alone.
export const DEFAULT_FILM_MEDIA_GATE = {
  strong: [
    'film', 'filmmaker', 'filmmaking', 'documentary', 'screenplay', 'screenwriter', 'screenwriting',
    'animation', 'cinema', 'cinematography', 'motion picture', 'short film', 'feature film', 'tv series', 'web series',
    // derived forms the generic plural rule does not produce
    'animated', 'animator', 'cinematographer', 'cinematic', 'filmed', 'filmic', 'cineaste',
    // French
    'documentaire', 'realisateur', 'realisatrice', 'court metrage', 'long metrage', 'scenario', 'cinematographique',
    // Portuguese
    'documentario', 'curta metragem', 'curtas metragens', 'curta-metragem', 'curtas-metragens', 'realizador', 'realizadora', 'roteiro', 'argumento',
    // Arabic
    'فيلم', 'أفلام', 'وثائقي', 'سينما',
  ],
  weak: [
    'festival', 'producer', 'director', 'media', 'content creator', 'video', 'audiovisual', 'post-production',
    'immersive', 'vr', 'xr', 'virtual reality', 'storytelling', 'screening', 'pitch',
  ],
};
export const DEFAULT_AI_TERMS = [
  'ai filmmaking', 'ai film', 'ai in film', 'generative video', 'generative ai', 'ai-generated',
  'creative technology', 'machine learning', 'virtual production', 'synthetic media', 'ai festival',
];

export const DEFAULT_ROUNDUP = {
  title_patterns: [
    '\\b(?:round-?ups?|digests?|radar|newsletters?|weekly|monthly)\\b',
    '\\bvol(?:ume|\\.)?\\s*\\d+',
    '\\bissue\\s*(?:no\\.?\\s*)?\\d+',
    '^\\s*\\d+\\s+(?:[\\w-]+\\s+){0,3}opportunities\\b',
    '\\bbest\\b.{0,40}\\bto apply\\b',
    '\\blist of\\b',
    '\\bopportunities\\b.{0,15}\\bthis (?:week|month)\\b',
  ],
  hosts: ['substack.com', 'medium.com', 'beehiiv.com', 'mailchi.mp', 'list-manage.com', 'campaign-archive.com', 'linkedin.com/pulse'],
};

// ─── text normalisation ──────────────────────────────────────────────────────

const deaccent = (s) => String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const B = '(?<![\\p{L}\\p{N}])';
const E = '(?![\\p{L}\\p{N}])';
// Word-bounded term with plural/derivation tolerance: x, xs, xes; words ending in y also -ies.
function termRegex(t) {
  const w = deaccent(t);
  const plural = /[^aeiou]y$/.test(w) ? `(?:${esc(w)}|${esc(w.slice(0, -1))}ies)` : `${esc(w)}(?:s|es|x)?`;
  return new RegExp(`${B}${plural}${E}`, 'u');
}
const termRegexCache = new Map();
const cachedRegex = (t) => { let r = termRegexCache.get(t); if (!r) { r = termRegex(t); termRegexCache.set(t, r); } return r; };
function hits(terms, text) {
  const d = deaccent(text);
  return terms.filter(t => cachedRegex(t).test(d));
}

// The org-page scraper writes "Found on <org> website" as a snippet; that names the source, not the page.
const cleanSnippet = (s) => String(s || '').replace(/^\s*Found on .{1,80} website\s*$/i, '').trim();

export function resolveRules(config) {
  const gate = config?.film_media_gate || DEFAULT_FILM_MEDIA_GATE;
  return {
    strong: gate.strong || [],
    weak: gate.weak || [],
    ai: config?.relevance_keywords?.ai || DEFAULT_AI_TERMS,
    roundup: config?.roundup_rejection || DEFAULT_ROUNDUP,
    orgNames: new Set((config?.sources?.org_pages || []).map(p => p.name)),
  };
}

// ─── film / media gate ───────────────────────────────────────────────────────

// At least one STRONG term is required. Strong in the title/snippet/url passes; otherwise strong evidence
// in the page head plus enough weak support (score >= 3). Weak terms never pass alone; "social media" is nav noise.
export function passesFilmMediaGate({ title, snippet, url, pageText }, rules = resolveRules()) {
  const front = `${title || ''} ${cleanSnippet(snippet)} ${url || ''}`;
  if (hits(rules.strong, front).length > 0) return true;
  const head = `${front} ${String(pageText || '').slice(0, 2500)}`.replace(/social media/gi, ' ');
  const strong = hits(rules.strong, head).length;
  if (strong === 0) return false;
  return 2 * strong + hits(rules.weak, head).length >= 3;
}

// ─── Africa evidence ─────────────────────────────────────────────────────────

const AFRICA_COUNTRIES = [
  'algeria', 'angola', 'benin', 'botswana', 'burkina faso', 'burundi', 'cabo verde', 'cape verde', 'cameroon', 'central african republic',
  'tchad', 'comoros', 'congo', 'democratic republic of the congo', 'cote d\'ivoire', 'ivory coast', 'djibouti', 'egypt', 'equatorial guinea',
  'eritrea', 'eswatini', 'swaziland', 'ethiopia', 'gabon', 'gambia', 'ghana', 'guinea-bissau', 'guinea bissau', 'republic of guinea', 'kenya', 'lesotho',
  'liberia', 'libya', 'madagascar', 'malawi', 'mali', 'mauritania', 'mauritius', 'morocco', 'mozambique', 'namibia', 'niger',
  'nigeria', 'rwanda', 'sao tome', 'senegal', 'seychelles', 'sierra leone', 'somalia', 'somaliland', 'south africa', 'south sudan', 'sudan', 'tanzania',
  'togo', 'tunisia', 'uganda', 'zambia', 'zimbabwe', 'western sahara',
  // French / Portuguese names
  'algerie', 'maroc', 'tunisie', 'senegal', 'cameroun', 'republique democratique du congo', 'rdc', 'afrique du sud', 'moçambique', 'mocambique', 'guine', 'cabo verde',
];
const AFRICA_DEMONYMS = [
  'algerian', 'angolan', 'beninese', 'motswana', 'batswana', 'burkinabe', 'burundian', 'cameroonian', 'chadian', 'comorian', 'congolese', 'ivorian',
  'djiboutian', 'egyptian', 'equatorial guinean', 'eritrean', 'ethiopian', 'gabonese', 'gambian', 'ghanaian', 'guinean', 'kenyan', 'basotho',
  'liberian', 'libyan', 'malagasy', 'malawian', 'malian', 'mauritanian', 'mauritian', 'moroccan', 'mozambican', 'namibian', 'nigerien', 'nigerian',
  'rwandan', 'senegalese', 'seychellois', 'sierra leonean', 'somali', 'south african', 'south sudanese', 'sudanese', 'swazi', 'tanzanian',
  'togolese', 'tunisian', 'ugandan', 'zambian', 'zimbabwean', 'sahrawi',
  'senegalais', 'ivoirien', 'camerounais', 'marocain', 'tunisien', 'algerien', 'congolais', 'malien', 'burkinabè', 'angolano', 'mocambicano', 'cabo-verdiano',
];
const AFRICA_PLACES = [
  'addis ababa', 'nairobi', 'mombasa', 'lagos', 'abuja', 'dakar', 'johannesburg', 'joburg', 'cape town', 'durban', 'pretoria', 'soweto', 'kigali',
  'kampala', 'accra', 'kumasi', 'cairo', 'marrakech', 'marrakesh', 'casablanca', 'rabat', 'tunis', 'algiers', 'alger', 'khartoum', 'dar es salaam',
  'zanzibar', 'lusaka', 'harare', 'bulawayo', 'maputo', 'luanda', 'windhoek', 'gaborone', 'lilongwe', 'antananarivo', 'abidjan', 'ouagadougou',
  'bamako', 'niamey', 'ndjamena', 'kinshasa', 'brazzaville', 'libreville', 'douala', 'yaounde', 'lome', 'cotonou', 'freetown', 'monrovia',
  'mogadishu', 'asmara', 'port louis', 'maseru', 'mbabane', 'bujumbura', 'juba', 'nouakchott', 'banjul', 'conakry', 'bissau', 'praia', 'malabo',
  'ouarzazate', 'carthage', 'sahel', 'maghreb', 'sub-saharan', 'nollywood', 'jollywood', 'fespaco',
  // continent words (English / French / Portuguese)
  'africa', 'african', 'africain', 'africaine', 'afrique', 'africano', 'africana', 'pan-african', 'panafricain',
];
const AFRICA_TERMS = [...new Set([...AFRICA_COUNTRIES, ...AFRICA_DEMONYMS, ...AFRICA_PLACES].map(deaccent))];
const AFRICA_REGEX = new RegExp(`${B}(${[...AFRICA_TERMS].sort((a, b) => b.length - a.length).map(t => `${esc(t)}(?:s|es)?`).join('|')})${E}`, 'gu');
// Ambiguous English words matched on the ORIGINAL text only when used as proper nouns.
const CHAD_RE = /(?<![\p{L}\p{N}])Chad(?![\p{L}\p{N}])(?!\s+[A-Z][a-z])/u;
const DRC_RE = /(?<![\p{L}\p{N}])D\.?R\.?C\.?(?![\p{L}\p{N}])/u;

export function africaHits(text) {
  const out = new Set();
  const d = deaccent(text);
  for (const m of d.matchAll(AFRICA_REGEX)) out.add(m[1].replace(/(?:s|es)$/, ''));
  if (CHAD_RE.test(text)) out.add('chad');
  if (DRC_RE.test(text)) out.add('drc');
  return out;
}

// Evidence: any hit in title/url/snippet, or >= 2 distinct hits in the page head. A trusted Africa-specific
// source (by name) counts as evidence. A single mention in a footer/nav of an unrelated fund does not.
export function hasAfricaEvidence({ title, snippet, url, pageText, source }) {
  if (source && isAfricaRelevant('', source)) return true;
  if (africaHits(`${title || ''} ${cleanSnippet(snippet)} ${urlWords(url)}`).size > 0) return true;
  return africaHits(String(pageText || '').slice(0, 2500)).size >= 2;
}
const urlWords = (url) => String(url || '').replace(/[^\p{L}\p{N}]+/gu, ' ');

// ─── multilingual call-language, closed calls, deadlines ─────────────────────

// French/Portuguese call vocabulary (the shared English signal list would otherwise reject every such page).
const NON_EN_CALL = /\b(?:appel (?:a|aux?) (?:films?|candidatures?|projets?|propositions?|soumissions?|manifestations?)|candidatures?|date limite|soumissions?|depot des|inscriptions?|prazo|convocatoria|edital|chamada (?:aberta|de)|inscricoes|candidaturas?)\b/gi;
const nonEnglishSignalCount = (text) => new Set((deaccent(text).match(NON_EN_CALL) || [])).size;

const CLOSED_PATTERNS = [
  // English
  /\b(?:applications?|submissions?|entries|call|registration|enrol?lment)\b[^.\n]{0,40}\b(?:is |are |has |have )?(?:now |already |been )?closed\b/i,
  /\bclosed for (?:applications|submissions|entries)\b/i,
  /\b(?:deadline|call) (?:has |have )?(?:now )?(?:passed|expired|ended)\b/i,
  /\bno longer (?:accepting|open)\b/i,
  // French (accent-stripped: cloture, termine, ferme, expire)
  /\b(?:appel|candidatures?|inscriptions?|soumissions?|depot)\b[^.\n]{0,40}\b(?:clotur\w*|clos(?:es?)?|termin\w*|ferm\w*|expir\w*)\b/i,
  /\b(?:clotur\w*|termin\w*|ferm\w*|expir\w*)\b[^.\n]{0,12}\b(?:appel|candidatures?|inscriptions?)\b/i,
  // Portuguese
  /\b(?:inscricoes|inscricao|candidaturas?|submissoes|prazo|convocatoria|chamada|edital)\b[^.\n]{0,40}\b(?:encerrad\w*|terminad\w*|fechad\w*|expirad\w*|esgotad\w*)\b/i,
  /\b(?:encerrad\w*|fechad\w*)\b[^.\n]{0,12}\b(?:inscricoes|candidaturas?|chamada|edital)\b/i,
];

const MONTHS = {
  january: 1, jan: 1, janvier: 1, janeiro: 1, february: 2, feb: 2, fevrier: 2, fevereiro: 2, march: 3, mar: 3, mars: 3, marco: 3, april: 4, apr: 4, avril: 4, abril: 4,
  may: 5, mai: 5, maio: 5, june: 6, jun: 6, juin: 6, junho: 6, july: 7, jul: 7, juillet: 7, julho: 7, august: 8, aug: 8, aout: 8, agosto: 8,
  september: 9, sep: 9, sept: 9, septembre: 9, setembro: 9, october: 10, oct: 10, octobre: 10, outubro: 10, november: 11, nov: 11, novembre: 11, novembro: 11,
  december: 12, dec: 12, decembre: 12, dezembro: 12,
};
const MONTH_ALT = Object.keys(MONTHS).sort((a, b) => b.length - a.length).join('|');
const DEADLINE_KW = '(?:deadline|closing date|due date|submit by|apply by|applications? close|date limite|data limite|fecha limite|avant le|prazo)';
const DATE_AFTER_KW = new RegExp(`${DEADLINE_KW}[^0-9]{0,40}?((\\d{1,2})(?:st|nd|rd|th|er)?\\s+(?:de\\s+)?(${MONTH_ALT})\\.?\\s+(?:de\\s+)?(\\d{4})|(${MONTH_ALT})\\.?\\s+(\\d{1,2})(?:st|nd|rd|th)?,?\\s+(\\d{4}))`, 'g');

// ISO dates that sit right after a deadline keyword, in English, French or Portuguese.
export function deadlineDates(text) {
  const out = [];
  for (const m of deaccent(text).matchAll(DATE_AFTER_KW)) {
    const day = +(m[2] || m[6]); const mon = MONTHS[m[3] || m[5]]; const yr = +(m[4] || m[7]);
    if (day >= 1 && day <= 31 && mon) out.push(new Date(Date.UTC(yr, mon - 1, day)).toISOString().slice(0, 10));
  }
  return out;
}

// Closed-call decision. A FUTURE deadline wins over "closed" wording that sits in the page body (a page can
// say "our 2025 call closed in March ... apply by 30 June 2027"); closed wording in the title/snippet always
// rejects. With no future deadline, body closed wording or an all-past deadline rejects.
function isClosedCall({ title, snippet, pageText, fieldsDeadline }, now) {
  const today = now.toISOString().slice(0, 10);
  if (CLOSED_PATTERNS.some(p => p.test(deaccent(`${title} ${snippet}`)))) return true;
  const head = String(pageText || '').slice(0, 2500);
  const dates = deadlineDates(head);
  const fd = fieldsDeadline ? parseDeadlineToDate(fieldsDeadline, now) : null;
  if (fd) dates.push(fd);
  if (dates.some(d => d >= today)) return false;
  if (dates.length > 0) return true; // every stated deadline has passed
  return CLOSED_PATTERNS.some(p => p.test(deaccent(head.slice(0, 1500))));
}

// ─── roundup / aggregator ────────────────────────────────────────────────────

function isRoundup({ title, url }, roundup) {
  if ((roundup.title_patterns || []).some(p => new RegExp(p, 'i').test(title || ''))) return true;
  let host = '', flat = '';
  try { const u = new URL(url); host = u.hostname.replace(/^www\./, ''); flat = `${host}${u.pathname}`.toLowerCase(); } catch { return false; }
  return (roundup.hosts || []).some(h => h.includes('/') ? flat.includes(h) : (host === h || host.endsWith(`.${h}`)));
}

// Calls run by film organisations that are not for film creators.
const NON_FILM_TITLE = /\b(?:visuel|logo|affiche|poster design|b[ée]n[ée]voles?|volunteers?|recrutement|vacanc(?:y|ies)|job openings?|r[èe]glement)\b/i;

const rejected = (reason, fields = {}) => ({ isOpportunity: false, africa: false, ai: false, focus: null, reason, fields });

// ─── who may apply ───────────────────────────────────────────────────────────
// Matched on accent-stripped lines. Owner rule: a call that is open worldwide is open to Africans.
const APPLY_CONTEXT = /\b(?:open|eligib\w+|apply|applies|applications?|applicants?|submi\w+|welcome\w*|accept\w+|enter|residents?|nationals?|citizens?|filmmakers? from|ouvert\w*|candidat\w+|inscri\w+|abert[oa]s?)\b/;
const WORLDWIDE = /\b(?:worldwide|globally|internationally|(?:all over|around|anywhere in) the world|(?:any|all) (?:nationalit|countr)\w+|international (?:applicants|filmmakers|applications|submissions|entries)|monde entier|toutes (?:les )?nationalites|tous (?:les )?pays|todo o mundo|qualquer nacionalidade)\b/;
// Words that say who a call is for. A bare "call" or "submissions" next to a place name (a festival's
// name, a heading) does not.
const WHO_MAY = /\b(?:open to|eligib\w+|applicants?|residents?|nationals?|citizens?|invited|may apply|can apply|(?:filmmakers?|film-makers?|producers?|directors?|writers?|creators?|artists?|projects?|companies) (?:from|based|living)|for (?:\w+ ){0,2}(?:filmmakers?|producers?|directors?|writers?|creators?|artists?)|(?:filmmakers?|producers?|directors?|writers?|creators?) (?:may|can|are)|ouvert\w* aux?|reserve\w* aux?|destine\w* aux?|candidats? (?:doivent|ressortissants)|abert[oa]s? a)\b/;
const RESTRICTION = /\b(?:only|must be|restricted to|limited to|exclusively)\b/;
const WHO = /\b(?:residents?|citizens?|nationals?)\b|(?<![\w-])based (?:in|outside)\b/;
const SHUT_OUT = /\b(?:except|excluding|not open|not eligible)\b/;

// -> { verdict: 'africa' | 'worldwide' | 'excluded' | 'unknown', quote }. Quotes are never invented.
export function eligibility(lines) {
  const found = {};
  for (const line of lines) {
    const d = deaccent(line);
    const africa = africaHits(line).size > 0;
    const world = WORLDWIDE.test(d) && APPLY_CONTEXT.test(d);
    let kind = null;
    if (SHUT_OUT.test(d) && africa) kind = 'shutOut';
    else if (africa && WHO_MAY.test(d)) kind = 'africa';
    else if (!world && RESTRICTION.test(d) && WHO.test(d)) kind = 'elsewhere';
    else if (world) kind = 'worldwide';
    if (kind) found[kind] ??= line.slice(0, 300);
  }
  for (const [kind, verdict] of [['shutOut', 'excluded'], ['africa', 'africa'], ['elsewhere', 'excluded'], ['worldwide', 'worldwide']]) {
    if (found[kind]) return { verdict, quote: found[kind] };
  }
  return { verdict: 'unknown', quote: null };
}

export function classifyCandidate(candidate, { config, now = new Date() } = {}) {
  const { title = '', url = '', source } = candidate || {};
  const snippet = cleanSnippet(candidate?.snippet);
  const pageText = String(candidate?.pageText || '');
  const rules = resolveRules(config);
  const isOrgPage = rules.orgNames.has(source);

  let excluded = false;
  try { excluded = isExcludedDomain(url); } catch { /* exclude list not loaded */ }
  if (excluded) return rejected('excluded_domain');
  // News-article URL shapes are only a signal for web-search leads; org pages are judged on content.
  if ((source === 'Web Search' || source === 'Followed link') && isNewsArticleUrl(url)) return rejected('news_article_url');
  if (isJunkTitle(title)) return rejected('junk_title');
  if (NON_FILM_TITLE.test(title)) return rejected('non_film_call');
  if (!isOrgPage && isRoundup({ title, url }, rules.roundup)) return rejected('roundup_page');

  const fields = regexExtractFields(pageText);
  fields._detectedCountry = detectCountry(pageText);
  fields._geoScope = detectGeoScope(pageText);
  if (fields._isActualOpportunity === false) return rejected('not_opportunity_page', fields);
  const nonEn = nonEnglishSignalCount(`${title} ${snippet} ${pageText.slice(0, 2500)}`) >= 2;
  if (fields._isActualOpportunity !== true && !nonEn) return rejected('weak_opportunity_evidence', fields);
  fields._isActualOpportunity = true;

  const head = `${title} ${snippet} ${pageText.slice(0, 2500)}`;
  if (!nonEn && !hasOpportunitySignal(title, `${snippet} ${pageText.slice(0, 1500)}`)) return rejected('no_opportunity_signal', fields);

  if (isClosedCall({ title, snippet, pageText, fieldsDeadline: fields['Next Deadline'] }, now)) return rejected('closed_call', fields);

  const film = passesFilmMediaGate({ title, snippet, url, pageText }, rules);
  const mentionsAfrica = hasAfricaEvidence({ title, snippet, url, pageText, source });
  const aiTerm = hits(rules.ai, head).length > 0;
  const aiWord = aiWordStrict(head);
  const ai = aiTerm || (aiWord && film);
  // A worldwide call counts as open to Africans. An AI call keeps the 'ai' focus unless it names Africa.
  const africa = mentionsAfrica || (!ai && eligibility(pageText.split(/(?<=[.!?])\s+/)).verdict === 'worldwide');

  if (!africa && !ai) return rejected('no_africa_or_ai', fields);
  if (!film) return rejected(ai && !africa ? 'ai_without_film_media' : 'africa_without_film_media', fields);

  const focus = deriveFocus({ africa, ai });
  return { isOpportunity: true, africa, ai, focus, reason: 'accepted', fields };
}

// Standalone 'AI' must be upper-case (lower-case "ai" is a French verb / a syllable); the long forms are case-insensitive.
function aiWordStrict(text) {
  return /(?<![\p{L}\p{N}])AI(?![\p{L}\p{N}])/u.test(text) || /\bA\.I\./.test(text)
    || /\bartificial intelligence\b/i.test(text) || /\bgenerative[\s-]+(?:ai|video|film|media|art)\b/i.test(text);
}
