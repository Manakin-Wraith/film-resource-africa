import test from 'node:test';
import assert from 'node:assert/strict';
import { classifyCandidate, passesFilmMediaGate, resolveRules, DEFAULT_FILM_MEDIA_GATE, africaHits, hasAfricaEvidence, deadlineDates, RULES_VERSION } from '../lib/classify.mjs';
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
    [{ title: 'Open call', pageText: 'A video platform and a media company, with a producer on board.' }, false], // weak terms never pass alone
    [{ title: 'Open call', pageText: 'Our film school runs a video and media programme.' }, true],               // strong + weak support
    [{ title: 'Open call', pageText: 'Follow us on social media. Film updates. ' }, false],                     // social media is nav noise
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

// ─── review wave: multilingual, Africa evidence, film gate, roundup, closed calls ───

const FR_PAGE = (deadline) => `Appel à candidatures : Fonds de soutien aux réalisateurs de documentaires africains. Le fonds soutient le développement de films documentaires.
Éligibilité : réalisateurs et réalisatrices résidant en Afrique francophone. Les candidatures sont ouvertes. Date limite de soumission : ${deadline}. Veuillez soumettre un synopsis, une note d'intention et un budget. Programme d'accompagnement et subvention de 10 000 euros.`;

test('I2 French closed call is rejected (clôturé snippet, closes, terminée, past French date)', () => {
  const r = run({ title: 'Appel à films FESPACO 2025', snippet: 'Appel clôturé', url: 'https://fespaco.bf/appel-2025', source: 'FESPACO',
    pageText: 'Appel à films FESPACO. Les candidatures sont closes. Date limite de soumission : 30 juin 2025. Inscription terminée. Éligibilité : réalisateurs africains de longs métrages et films documentaires. Programme.' });
  assert.equal(r.isOpportunity, false);
  assert.equal(r.reason, 'closed_call');
  // body-only closed wording + past French date (no snippet hint)
  assert.equal(run({ title: 'Appel à films FESPACO 2025', snippet: '', url: 'https://fespaco.bf/appel-2025', source: 'FESPACO',
    pageText: 'Appel à films. Date limite de soumission : 30 juin 2025. Éligibilité : réalisateurs africains, films documentaires, programme de candidatures.' }).reason, 'closed_call');
});

test('I2 Portuguese closed call is rejected; open Portuguese call is accepted', () => {
  const closed = run({ title: 'Chamada para curtas-metragens africanos', snippet: 'Inscrições encerradas', url: 'https://fundo.example/chamada', pageText: 'Chamada de candidaturas para realizadores africanos de curtas-metragens. Prazo: 30 de junho de 2025. Programa de apoio.' });
  assert.equal(closed.reason, 'closed_call');
  const open = run({ title: 'Chamada para curtas-metragens africanos', snippet: '', url: 'https://fundo.example/chamada', pageText: 'Chamada de candidaturas para realizadores africanos de documentários e curtas-metragens em Angola e Moçambique. Prazo: 30 de junho de 2099. Inscrições abertas. Programa de apoio.' });
  assert.equal(open.isOpportunity, true);
  assert.equal(open.focus, 'africa');
});

test('multilingual deadline parsing helper (English unchanged, French, Portuguese)', () => {
  assert.deepEqual(deadlineDates('Deadline: 30 June 2027'), ['2027-06-30']);
  assert.deepEqual(deadlineDates('Date limite : 1er septembre 2026'), ['2026-09-01']);
  assert.deepEqual(deadlineDates('Prazo: 15 de março de 2027'), ['2027-03-15']);
  assert.deepEqual(deadlineDates('Nothing here 12 March 2019'), []);
});

test('I1/I5 French documentary fund (open) is accepted; open call for documentaries accepted', () => {
  const fr = run({ title: 'Appel à candidatures : Fonds de soutien aux réalisateurs de documentaires africains', snippet: '', url: 'https://fonds.example/appel', pageText: FR_PAGE('30 juin 2099') });
  assert.equal(fr.isOpportunity, true);
  assert.equal(fr.focus, 'africa');
  assert.equal(run({ title: 'Appel à candidatures : Fonds de soutien aux réalisateurs de documentaires africains', snippet: '', url: 'https://fonds.example/appel', pageText: FR_PAGE('30 juin 2025') }).reason, 'closed_call');
  const en = run({ title: 'Open call for documentaries from Kenya', snippet: 'Apply now', url: 'https://x.example/apply', pageText: AFRICAN_FILM_FUND });
  assert.equal(en.isOpportunity, true);
});

test('I1/I5 plural and derivation coverage plus FR/PT/AR strong terms', () => {
  const rules = resolveRules(config);
  for (const title of ['Documentaries fund', 'Cinematographers lab', 'Animated shorts call', 'Animators residency', 'Filmmakers wanted', 'Filmmaking grant', 'Films in progress',
    'Court métrage appel', 'Aide au cinéma', 'Scénario et réalisatrices', 'Documentário e cinema', 'Curtas-metragens', 'مهرجان فيلم', 'منحة وثائقي', 'سينما']) {
    assert.equal(passesFilmMediaGate({ title, pageText: '' }, rules), true, title);
  }
  assert.equal(passesFilmMediaGate({ title: 'Grant for farmers', pageText: '' }, rules), false);
});

test('I3 Africa evidence is word-bounded and scored', () => {
  // Nordic fund with a single passing Africa mention in the body: rejected
  const nordic = 'The Nordic Film Fund supports feature film production. Apply for a grant; eligibility: Nordic producers. Deadline: 5 May 2099. We also attend festivals in Africa. Programme details.';
  assert.equal(run({ title: 'Nordic Film Fund open call', snippet: '', url: 'https://nff.example/apply', pageText: nordic }).reason, 'no_africa_or_ai');
  // two distinct body mentions are evidence
  assert.equal(run({ title: 'Nordic Film Fund open call', snippet: '', url: 'https://nff.example/apply', pageText: nordic.replace('festivals in Africa', 'festivals in Africa and Kenya') }).isOpportunity, true);
  // title evidence counts alone
  assert.equal(run({ title: 'Sudan film grant', snippet: '', url: 'https://f.example/apply', pageText: AFRICAN_FILM_FUND.replace(/Africa\w*/g, 'the region') }).focus, 'africa');
  for (const w of ['Mali', 'Chad', 'Niger', 'DRC', 'Ethiopian', 'Addis Ababa', 'Marrakech', 'Zimbabwean', 'Côte d\'Ivoire', 'Sénégal']) assert.ok(africaHits(`films from ${w}`).size > 0, w);
  assert.equal(africaHits('intercontinental film fund').size, 0);
  assert.equal(africaHits('The Addison film fund').size, 0);
  assert.equal(africaHits('Open Cities of Europe film fund').size, 0);
  assert.equal(africaHits('Global South film fund').size, 0);
  assert.equal(africaHits('Chad Smith directs').size, 0);
  assert.equal(hasAfricaEvidence({ title: 'Film fund', pageText: 'We back the Global South.' }), false);
  assert.equal(hasAfricaEvidence({ title: 'Film fund', source: 'FESPACO', pageText: '' }), true);
  assert.equal(africaHits('Nigerian filmmakers in Lagos').size, 2);
});

test('I4 weak media terms alone cannot pass the film gate (investigative media fund probe)', () => {
  const page = 'Investigative Media Fund for Kenyan newsrooms. Apply for a grant for investigative journalism. Eligibility: Kenyan media houses. Deadline: 30 June 2099. Our director leads the video desk; follow us on social media. Funding up to USD 20,000. Programme.';
  const r = run({ title: 'Investigative Media Fund open call', snippet: 'Grants for Kenyan newsrooms', url: 'https://newsfund.example/apply', pageText: page });
  assert.equal(r.isOpportunity, false);
  assert.equal(r.reason, 'africa_without_film_media');
});

test('I6 news-article URL shapes only reject web-search leads, org pages are judged on content', () => {
  const page = AFRICAN_FILM_FUND.replace('Sahel Documentary Fund', 'Docubox');
  const org = run({ title: 'Docubox open call 2027', snippet: 'Found on Docubox website', url: 'https://docubox.org/news/open-call-2027', pageText: page, source: 'Docubox' });
  assert.equal(org.isOpportunity, true);
  assert.equal(run({ title: 'Docubox open call 2027', snippet: '', url: 'https://docubox.org/news/open-call-2027', pageText: page, source: 'Web Search' }).reason, 'news_article_url');
});

test('roundup pages are rejected for web search / email, not for org pages (exact review case)', () => {
  const page = AFRICAN_FILM_FUND;
  const radar = run(mk({ title: 'The Opportunities Radar: Vol. 3', url: 'https://africanliteratureandcomics.substack.com/p/the-opportunities-radar-vol-3', source: 'Web Search', pageText: page }));
  assert.equal(radar.reason, 'roundup_page');
  for (const title of ['Weekly digest of film grants', 'Film Newsletter Issue 12', '12 opportunities for African creators', 'Best opportunities for filmmakers to apply for this year', 'List of film funds in Africa']) {
    assert.equal(run(mk({ title, source: 'Web Search' })).reason, 'roundup_page', title);
  }
  // host list: a clean title on a newsletter platform is still a roundup
  assert.equal(run(mk({ title: 'Sahel Documentary Fund open call', url: 'https://someone.substack.com/p/fund', source: 'Web Search' })).reason, 'roundup_page');
  assert.equal(run(mk({ title: 'Sahel Documentary Fund open call', url: 'https://www.linkedin.com/pulse/fund-abc', source: 'Cineuropa' })).reason, 'roundup_page');
  assert.equal(run(mk({ title: 'Sahel Documentary Fund open call', url: 'https://medium.com/@x/fund', source: 'Web Search' })).reason, 'roundup_page');
  // an org page titled like a newsletter is judged on content
  assert.equal(run(mk({ title: 'Docubox weekly open call', url: 'https://docubox.org/open-call', source: 'Docubox' })).isOpportunity, true);
  assert.ok(config.roundup_rejection.hosts.includes('substack.com'));
});

test('M3 AI word check is bounded: regenerative farming and lower-case ai do not match', () => {
  const page = 'Regenerative farming film grant for Kenyan filmmakers. Apply by 30 June 2099. Eligibility: Kenyan filmmakers; programme funding; submit a treatment. J\'ai un projet de film. Africa.';
  const r = run({ title: 'Regenerative farming documentary grant', snippet: '', url: 'https://g.example/apply', pageText: page });
  assert.equal(r.ai, false);
  assert.equal(r.focus, 'africa');
  const aiPage = 'Open call: films made with artificial intelligence. Apply by 30 June 2099. Eligibility: filmmakers worldwide. Programme prize; submit your film.';
  assert.equal(run({ title: 'Prize for films made with generative film tools', snippet: '', url: 'https://g.example/ai', pageText: aiPage }).focus, 'ai');
});

test('M5 a page that mentions an old closed call but has a future deadline is open', () => {
  const page = AFRICAN_FILM_FUND.replace('Deadline: 30 June 2027.', 'Our 2025 call closed in March and the call was oversubscribed. Apply by 30 June 2099.');
  assert.equal(run(mk({ pageText: page })).isOpportunity, true);
  // but closed wording in the title/snippet always rejects
  assert.equal(run(mk({ pageText: page, snippet: 'Applications closed' })).reason, 'closed_call');
});

test('M6 rules version is exported for rejection-memory stamping', () => {
  assert.equal(RULES_VERSION, 2);
});
