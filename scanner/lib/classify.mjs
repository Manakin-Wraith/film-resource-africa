// Rules-only focus classifier (no LLM, no network): decides whether a candidate is a real, actionable
// opportunity for film/media creators and which editorial focus it belongs to (africa / ai / both).
//
// Every decision comes from title / url / snippet / page text. Fields come from regexExtractFields only
// and are never invented: what the page does not state stays empty. When evidence is weak the candidate is
// REJECTED with a reason code (a human reviews everything inserted, junk wastes their time); the reason is
// counted per run so yield can be tuned.
import { deriveFocus } from './focus.mjs';
import {
  detectCountry, detectGeoScope, isAfricaRelevant, isExcludedDomain, isNewsArticleUrl,
  parseDeadlineToDate, regexExtractFields,
} from './extract.mjs';
import { hasOpportunitySignal, isJunkTitle } from './dedup.mjs';

// Film / media-creator gate. Overridden by scanner_config.json -> film_media_gate; these defaults keep the
// classifier usable without a config (tests, scripts). strong = unambiguous film/audiovisual vocabulary,
// weak = common in film calls but also in generic grants/tech pages.
export const DEFAULT_FILM_MEDIA_GATE = {
  strong: [
    'film', 'filmmaker', 'filmmaking', 'documentary', 'screenplay', 'screenwriter', 'screenwriting',
    'animation', 'cinema', 'cinematography', 'motion picture', 'short film', 'feature film', 'tv series', 'web series',
  ],
  weak: [
    'festival', 'producer', 'director', 'media', 'content creator', 'video', 'audiovisual', 'post-production',
    'immersive', 'vr', 'xr', 'virtual reality', 'storytelling', 'screening', 'pitch',
  ],
};

// Default AI keyword group (mirrors scanner_config.json -> relevance_keywords.ai).
export const DEFAULT_AI_TERMS = [
  'ai filmmaking', 'ai film', 'ai in film', 'generative video', 'generative ai', 'ai-generated',
  'creative technology', 'machine learning', 'virtual production', 'synthetic media', 'ai festival',
];

const CLOSED_PATTERNS = [
  /\b(?:applications?|submissions?|entries|call|registration|enrol?lment)\b[^.\n]{0,40}\b(?:is |are |has |have )?(?:now |already |been )?closed\b/i,
  /\bclosed for (?:applications|submissions|entries)\b/i,
  /\b(?:deadline|call) (?:has |have )?(?:now )?(?:passed|expired|ended)\b/i,
  /\bno longer (?:accepting|open)\b/i,
];

// French call vocabulary (FESPACO, Maghreb, Francophone funds): the shared English signal list in
// extract/dedup would otherwise reject every French call page for lack of evidence.
const FRENCH_CALL = /appel (?:à|a) (?:films?|candidatures?|projets?|propositions?|soumissions?|manifestations?)|candidatures?|date limite|soumissions?|dépôt des|inscriptions?/gi;
const frenchSignalCount = (text) => new Set((text.match(FRENCH_CALL) || []).map(m => m.toLowerCase())).size;

// Calls run by film organisations that are not for film creators (design contests, volunteers, jobs, rules documents).
const NON_FILM_TITLE = /\b(?:visuel|logo|affiche|poster design|b[ée]n[ée]voles?|volunteers?|recrutement|vacanc(?:y|ies)|job openings?|r[èe]glement)\b/i;

const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const termRegex = (t) => new RegExp(`(?<![\\p{L}\\p{N}])${esc(t.toLowerCase())}(?:s|es)?(?![\\p{L}\\p{N}])`, 'u');

// The org-page scraper writes "Found on <org> website" as a snippet; that names the source, not the page.
const cleanSnippet = (s) => String(s || '').replace(/^\s*Found on .{1,80} website\s*$/i, '').trim();

function hits(terms, text) {
  const lower = text.toLowerCase();
  return terms.filter(t => termRegex(t).test(lower));
}

export function resolveRules(config) {
  const gate = config?.film_media_gate || DEFAULT_FILM_MEDIA_GATE;
  const ai = config?.relevance_keywords?.ai || DEFAULT_AI_TERMS;
  return { strong: gate.strong || [], weak: gate.weak || [], ai };
}

// Film/media gate: a strong term in the title/snippet/url, or enough distinct evidence in the page head.
export function passesFilmMediaGate({ title, snippet, url, pageText }, rules = resolveRules()) {
  const front = `${title || ''} ${cleanSnippet(snippet)} ${url || ''}`;
  if (hits(rules.strong, front).length > 0) return true;
  const head = `${front} ${String(pageText || '').slice(0, 2500)}`;
  const score = 2 * hits(rules.strong, head).length + hits(rules.weak, head).length;
  return score >= 3;
}

const rejected = (reason, fields = {}) => ({ isOpportunity: false, africa: false, ai: false, focus: null, reason, fields });

export function classifyCandidate(candidate, { config, now = new Date() } = {}) {
  const { title = '', url = '', source } = candidate || {};
  const snippet = cleanSnippet(candidate?.snippet);
  const pageText = String(candidate?.pageText || '');
  const rules = resolveRules(config);

  // Cheap URL/title rejects first.
  let excluded = false;
  try { excluded = isExcludedDomain(url); } catch { /* exclude list not loaded */ }
  if (excluded) return rejected('excluded_domain');
  if (isNewsArticleUrl(url)) return rejected('news_article_url');
  if (isJunkTitle(title)) return rejected('junk_title');
  if (NON_FILM_TITLE.test(title)) return rejected('non_film_call');

  const fields = regexExtractFields(pageText);
  fields._detectedCountry = detectCountry(pageText);
  fields._geoScope = detectGeoScope(pageText);
  // false is a real value: an explicit not-an-opportunity read rejects.
  if (fields._isActualOpportunity === false) return rejected('not_opportunity_page', fields);
  const french = frenchSignalCount(`${title} ${snippet} ${pageText.slice(0, 2500)}`) >= 2;
  if (fields._isActualOpportunity !== true && !french) return rejected('weak_opportunity_evidence', fields);
  fields._isActualOpportunity = true;

  const head = `${title} ${snippet} ${pageText.slice(0, 2500)}`;
  if (!french && !hasOpportunitySignal(title, `${snippet} ${pageText.slice(0, 1500)}`)) return rejected('no_opportunity_signal', fields);

  const dl = fields['Next Deadline'];
  const dlDate = dl ? parseDeadlineToDate(dl, now) : null;
  if (dlDate && dlDate < now.toISOString().slice(0, 10)) return rejected('closed_call', fields);
  const closedText = `${title} ${snippet} ${pageText.slice(0, 1500)}`;
  if (CLOSED_PATTERNS.some(p => p.test(closedText))) return rejected('closed_call', fields);

  const film = passesFilmMediaGate({ title, snippet, url, pageText }, rules);
  const africa = isAfricaRelevant(`${title} ${snippet} ${url} ${pageText.slice(0, 2500)}`, source);
  const aiTerm = hits(rules.ai, head).length > 0;
  const aiWord = /\bAI\b|\bA\.I\.|artificial intelligence|generative/.test(head);
  const ai = aiTerm || (aiWord && film);

  if (!africa && !ai) return rejected('no_africa_or_ai', fields);
  // Both Africa-only and AI-only entries must be for film/media creators.
  if (!film) return rejected(ai && !africa ? 'ai_without_film_media' : 'africa_without_film_media', fields);

  const focus = deriveFocus({ africa, ai });
  return { isOpportunity: true, africa, ai, focus, reason: 'accepted', fields };
}
