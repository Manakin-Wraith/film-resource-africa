import test from 'node:test';
import assert from 'node:assert/strict';
import { classifyCandidate, passesFilmMediaGate, resolveRules, DEFAULT_FILM_MEDIA_GATE } from '../lib/classify.mjs';
import { setExcludeDomains } from '../lib/extract.mjs';
import { loadScannerConfig } from '../lib/config.mjs';

const NOW = new Date('2026-12-02T00:00:00Z');
const config = loadScannerConfig(new URL('../../scanner_config.json', import.meta.url).pathname);
setExcludeDomains({ exclude_domains: { list: ['tamassociati.org'] } });
const run = (c) => classifyCandidate(c, { config, now: NOW });

// Realistic page bodies: enough opportunity vocabulary (apply, deadline, eligib, fund, programme) to be a call page.
const AFRICAN_FILM_FUND = `About the fund. The Sahel Documentary Fund supports African filmmakers developing feature documentary projects.
Eligibility: open to filmmakers who are citizens or residents of an African country. Applicants must have a completed short film.
What participants receive: grants of up to USD 15,000 for development. Deadline: 30 June 2027.
Please submit a treatment, director's statement and budget. Apply through our online form. No entry fee.`;

const AI_FILM_PRIZE = `Arca Gidan Prize is an open source AI film festival. Submissions are open to creators worldwide making short films with generative AI models.
Apply by 15 March 2027. Eligibility: anyone, any country. Prize: a total of USD 20,000 across the awards. Please submit your film as a video file with a short description of the models used.
Applications open now. The programme supports AI filmmaking and creative technology.`;

const AFRICAN_AI_LAB = `Joburg AI Film Lab: a programme for African filmmakers and animators exploring generative AI and virtual production.
Who can apply: filmmakers based in Africa. Fellowship includes mentorship and a production grant of ZAR 100,000. Deadline: 1 September 2027.
Submit a short film sample and a project synopsis. Applications are open to emerging African creators.`;

const GENERIC_AI_GRANT = `AI Startup Accelerator Grant. We fund machine learning startups building enterprise software. Apply for up to USD 250,000 in cloud credits.
Eligibility: registered companies with a technical founder. Deadline: 20 May 2027. The programme supports generative AI research teams and developer tools. Submit your pitch deck.`;

const GENERIC_AFRICAN_GRANT = `Rural Water Fund for Africa. The programme provides grants to community organisations in Kenya, Uganda and Tanzania for borehole projects.
Eligibility: registered NGOs. Deadline: 10 August 2027. Apply online with a budget and project plan. Funding of up to USD 30,000.`;

const mk = (over) => ({ title: 'Sahel Documentary Fund open call', snippet: 'Grants for African filmmakers', url: 'https://sahelfund.org/open-call', pageText: AFRICAN_FILM_FUND, source: 'Web Search', ...over });

test('African film fund call -> accepted, focus africa, fields only from the page', () => {
  const r = run(mk());
  assert.equal(r.isOpportunity, true);
  assert.equal(r.focus, 'africa');
  assert.equal(r.reason, 'accepted');
  assert.equal(r.fields['Next Deadline'], '30 June 2027');
  assert.equal(r.fields.Cost, 'Free');
  assert.equal(r.fields._isActualOpportunity, true);
  assert.equal(r.fields['Strongest Submission Tips'], undefined); // never invented
  assert.equal(r.fields['CALENDAR REMINDER:'], undefined);
});

test("'Arca Gidan Prize' style AI film call (global) -> focus ai", () => {
  const r = run({ title: 'Arca Gidan Prize 2027: submissions open', snippet: 'Found on Arca Gidan Prize (AI film) website', url: 'https://arcagidan.com/submit', pageText: AI_FILM_PRIZE, source: 'Arca Gidan Prize (AI film)' });
  assert.equal(r.isOpportunity, true);
  assert.equal(r.focus, 'ai');
  assert.equal(r.africa, false);
});

test('African AI film lab -> both', () => {
  const r = run(mk({ title: 'Joburg AI Film Lab call for African filmmakers', pageText: AFRICAN_AI_LAB, url: 'https://aifilmlab.org/apply' }));
  assert.equal(r.focus, 'both');
  assert.equal(r.africa, true);
  assert.equal(r.ai, true);
});

test('generic AI startup grant (not film/media) is rejected', () => {
  const r = run({ title: 'AI Startup Accelerator Grant open call', snippet: 'Cloud credits for ML startups', url: 'https://aistartups.org/grant', pageText: GENERIC_AI_GRANT });
  assert.equal(r.isOpportunity, false);
  assert.equal(r.focus, null);
  assert.equal(r.reason, 'ai_without_film_media');
});

test('generic African non-film grant is rejected (Africa-only needs the film/media gate)', () => {
  const r = run({ title: 'Rural Water Fund for Africa open call', snippet: 'Grants for NGOs in Africa', url: 'https://waterfund.org/apply', pageText: GENERIC_AFRICAN_GRANT });
  assert.equal(r.isOpportunity, false);
  assert.equal(r.reason, 'africa_without_film_media');
});

test('explicit not-an-opportunity read (false) rejects', () => {
  const r = run(mk({ pageText: 'Our team and our history. '.repeat(40) + 'African film is great.' }));
  assert.equal(r.isOpportunity, false);
  assert.equal(r.reason, 'not_opportunity_page');
  assert.equal(r.fields._isActualOpportunity, false);
});

test('page with only borderline opportunity language is rejected as weak evidence', () => {
  const r = run(mk({ pageText: 'African film festival lineup. Submit your film. Short page.' }));
  assert.equal(r.isOpportunity, false);
  assert.equal(r.reason, 'weak_opportunity_evidence');
});

test('neither Africa nor AI -> rejected', () => {
  const page = 'The Nordic Film Fund supports feature film production in Norway. Apply for a grant; eligibility: Norwegian producers. Deadline: 5 May 2027. Programme details below.';
  const r = run({ title: 'Nordic Film Fund open call', snippet: 'Production grants', url: 'https://nff.example/apply', pageText: page });
  assert.equal(r.isOpportunity, false);
  assert.equal(r.reason, 'no_africa_or_ai');
  assert.equal(r.focus, null);
});

test('rejects excluded domains, news-article URLs and junk titles with reason codes', () => {
  assert.equal(run(mk({ url: 'https://www.tamassociati.org/call' })).reason, 'excluded_domain');
  assert.equal(run(mk({ url: 'https://news.example/2026/11/fund-opens' })).reason, 'news_article_url');
  assert.equal(run(mk({ url: 'https://news.example/blog/fund-opens' })).reason, 'news_article_url');
  assert.equal(run(mk({ title: 'Top 10 grants for African filmmakers' })).reason, 'junk_title');
  assert.equal(run(mk({ title: 'Kenyan filmmaker wins grant for new documentary' })).reason, 'junk_title');
});

test('closed calls are rejected: past deadline and closed wording', () => {
  const past = run(mk({ pageText: AFRICAN_FILM_FUND.replace('30 June 2027', '30 June 2025') }));
  assert.equal(past.reason, 'closed_call');
  const closedText = run(mk({ pageText: AFRICAN_FILM_FUND.replace('Deadline: 30 June 2027.', 'Applications are now closed. Rolling updates.') }));
  assert.equal(closedText.reason, 'closed_call');
  assert.equal(run(mk({ snippet: 'Submissions closed for 2026' })).reason, 'closed_call');
});

test('unknown fields stay empty; a rolling call is not invented a date', () => {
  const page = 'The Lagos Film Lab accepts applications from Nigerian filmmakers. Eligibility: Nigerian residents. Funding for short film development. Apply any time, applications are rolling. Programme grant support.';
  const r = run({ title: 'Lagos Film Lab open call', snippet: '', url: 'https://lagoslab.org/apply', pageText: page });
  assert.equal(r.isOpportunity, true);
  assert.equal(r.fields['Next Deadline'], 'Rolling');
  assert.equal(r.fields['What to Submit'], undefined);
});

test('film/media gate: table of title/snippet/page evidence', () => {
  const rules = resolveRules(config);
  const table = [
    [{ title: 'Short film fund', pageText: '' }, true],
    [{ title: 'Open call', snippet: 'for filmmakers', pageText: '' }, true],
    [{ title: 'Open call', pageText: 'We back documentary makers and the festival circuit.' }, true], // strong + weak = 3
    [{ title: 'Open call', pageText: 'Our media partners include...' }, false],                         // one weak
    [{ title: 'Open call', pageText: 'A video platform and a media company, with a producer on board.' }, true], // three weak
    [{ title: 'Grant', pageText: 'The film industry in general.' }, false],                              // one strong in body only
    [{ title: 'Open call', snippet: 'Found on British Council Film website', pageText: '' }, false],     // org boilerplate is not evidence
    [{ title: 'Open call', url: 'https://x.org/film-lab', pageText: '' }, true],
    [{ title: 'Open call', pageText: 'Screenwriters wanted.' }, false],                                    // one strong in body only
    [{ title: 'Screenwriters open call', pageText: '' }, true],
  ];
  for (const [c, want] of table) assert.equal(passesFilmMediaGate(c, rules), want, JSON.stringify(c));
});

test('film gate list lives in scanner_config.json and the default mirrors the required vocabulary', () => {
  for (const t of ['film', 'filmmaker', 'documentary', 'screenplay', 'screenwriter', 'animation', 'cinema']) {
    assert.ok(config.film_media_gate.strong.includes(t), `config strong: ${t}`);
  }
  for (const t of ['festival', 'producer', 'media', 'content creator', 'vr', 'xr']) {
    assert.ok(config.film_media_gate.weak.includes(t), `config weak: ${t}`);
  }
  assert.deepEqual({ strong: config.film_media_gate.strong, weak: config.film_media_gate.weak }, DEFAULT_FILM_MEDIA_GATE);
});

test('focus uses the config ai keyword group', () => {
  assert.ok(config.relevance_keywords.ai.includes('generative video'));
  const page = 'Generative video residency for filmmakers. Open to creators in Kenya and Uganda. Fellowship grant, apply by 12 October 2027. Eligibility: filmmakers. Programme details.';
  const r = run({ title: 'Generative video residency open call', snippet: '', url: 'https://gv.example/apply', pageText: page });
  assert.equal(r.focus, 'both');
});

test('French call page (FESPACO style) is recognised via French call vocabulary', () => {
  const page = 'APPEL A FILMS FESPACO 2027. Les candidatures sont ouvertes aux réalisateurs africains de longs métrages et de films documentaires. Date limite de soumission : 30 juin 2027. Inscription gratuite.';
  const r = run({ title: 'Appel à films FESPACO 2027', snippet: 'Found on FESPACO website', url: 'https://fespaco.bf/appel-a-films', pageText: page, source: 'FESPACO' });
  assert.equal(r.isOpportunity, true);
  assert.equal(r.focus, 'africa');
  // a French page without call vocabulary stays rejected
  const none = run({ title: 'Appel à visuel FESPACO 2027', snippet: '', url: 'https://fespaco.bf/visuel', pageText: 'Le festival du film africain. Une longue histoire du cinéma. '.repeat(15), source: 'FESPACO' });
  assert.equal(none.isOpportunity, false);
});

test('non-film calls from film organisations (design contest, volunteers, rules document) are rejected by title', () => {
  for (const title of ['Appel à visuel FESPACO 2027', 'Règlement de la sélection officielle', 'Call for volunteers 2027', 'Logo design competition']) {
    assert.equal(run(mk({ title })).reason, 'non_film_call', title);
  }
});
