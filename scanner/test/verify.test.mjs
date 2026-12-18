import test from 'node:test';
import assert from 'node:assert/strict';
import { pageLines, eligibility, deadlineProof, ogImageUrl, copyImage, duplicateIds, verifyRow } from '../lib/proof.mjs';
import { readCapped } from '../lib/leads.mjs';
import { classifyCandidate } from '../lib/classify.mjs';
import { setExcludeDomains } from '../lib/extract.mjs';

setExcludeDomains({ exclude_domains: { list: [] } });
const NOW = new Date('2026-12-18T00:00:00Z');

test('pageLines splits blocks and sentences and drops scripts and site chrome', () => {
  const html = '<nav>Menu Africa</nav><script>var a="Africa"</script><h1>Film Fund</h1><p>Open to all. Apply now!</p><ul><li>Deadline: 1&nbsp;March 2027</li></ul>';
  assert.deepEqual(pageLines(html), ['Film Fund', 'Open to all.', 'Apply now!', 'Deadline: 1 March 2027']);
});

test('eligibility quotes the sentence that lets Africans apply', () => {
  const of = (...lines) => eligibility(lines);
  assert.deepEqual(of('About us.', 'Open to filmmakers from across Africa.'), { verdict: 'africa', quote: 'Open to filmmakers from across Africa.' });
  assert.equal(of('Applicants must be residents of Kenya or Uganda.').verdict, 'africa');
  for (const line of [
    'The call is open worldwide.', 'Open to filmmakers from all over the world.', 'Filmmakers of any nationality may apply.',
    'International applicants are welcome.', 'Submissions are accepted from all countries.', 'Appel ouvert aux cinéastes du monde entier.',
  ]) assert.equal(of(line).verdict, 'worldwide', line);
});

test('eligibility: restricted to elsewhere, or saying nothing, is never called worldwide', () => {
  for (const lines of [
    ['Applicants must be residents of the United States.'],
    ['Open to all nationalities.', 'Only EU citizens are eligible to apply.'],
    ['Open worldwide, except applicants based in Africa.'],
  ]) assert.equal(eligibility(lines).verdict, 'excluded', lines.join(' '));
  for (const line of ['Our films screen worldwide.', 'A festival celebrating African cinema.', 'Apply online.']) {
    assert.deepEqual(eligibility([line]), { verdict: 'unknown', quote: null }, line);
  }
});

test('deadline proof quotes the sentence and compares it with the stored date', () => {
  const lines = ['Early deadline: 1 December 2026.', 'The application deadline is 15 March 2027.'];
  assert.deepEqual(deadlineProof(lines, '2027-03-15', NOW), { quote: 'The application deadline is 15 March 2027.', date: '2027-03-15', matches: true });
  assert.equal(deadlineProof(lines, '2027-04-01', NOW).matches, false);
  assert.equal(deadlineProof(lines, null, NOW).matches, null);
  assert.deepEqual(deadlineProof(['Deadline: 1 March 2026.'], null, NOW), { quote: 'Deadline: 1 March 2026.', date: '2026-03-01', matches: null });
  assert.deepEqual(deadlineProof(['Apply soon.'], null, NOW), { quote: null, date: null, matches: null });
});

test('ogImageUrl resolves relative image links', () => {
  assert.equal(ogImageUrl('<meta property="og:image" content="/i/a.jpg?x=1&amp;y=2">', 'https://f.example/call'), 'https://f.example/i/a.jpg?x=1&y=2');
  assert.equal(ogImageUrl('<meta content="https://c.example/b.png" name="twitter:image">', 'https://f.example/'), 'https://c.example/b.png');
  assert.equal(ogImageUrl('<p>none</p>', 'https://f.example/'), null);
});

const image = (type, bytes) => new Response(new Uint8Array(bytes), { headers: { 'content-type': type } });

test('copyImage stores only real, reasonably sized raster images', async () => {
  const uploads = [];
  const upload = async (name, buf, type) => { uploads.push([name, buf.length, type]); return `https://store.example/${name}`; };
  const url = await copyImage('https://f.example/a.jpg', { fetchFile: async () => image('image/jpeg', 5000), upload });
  assert.match(url, /^https:\/\/store\.example\/opportunities\/[0-9a-f]{16}\.jpg$/);
  assert.equal(uploads.length, 1);
  for (const bad of [image('image/svg+xml', 5000), image('text/html', 5000), image('image/png', 100), image('image/png', 3_000_000)]) {
    assert.equal(await copyImage('https://f.example/a', { fetchFile: async () => bad, upload }), null);
  }
  assert.equal(await copyImage('https://f.example/a', { fetchFile: async () => { throw new Error('blocked address'); }, upload }), null);
  assert.equal(uploads.length, 1);
});

test('duplicateIds finds other rows with the same link or a near-identical title', () => {
  const rows = [
    { id: 1, title: 'Durban Film Fund 2027', 'Apply:': 'https://f.example/call' },
    { id: 2, title: 'Something else', 'Apply:': 'http://www.f.example/call/' },
    { id: 3, title: 'Durban Film Fund 2027!', 'Apply:': 'https://g.example' },
    { id: 4, title: 'Unrelated Lab', 'Apply:': 'https://h.example' },
  ];
  assert.deepEqual(duplicateIds(rows[0], rows), [2, 3]);
});

const row = { id: 7, title: 'Film Fund', 'Apply:': 'https://fund.example/call', deadline_date: '2027-03-15', og_image_url: null };
const html = '<meta property="og:image" content="/a.jpg"><p>Open to filmmakers worldwide.</p><p>Deadline: 15 March 2027.</p>';
const deps = { rows: [row], now: NOW, readPage: async () => ({ status: 200, url: 'https://fund.example/call/2027', html }), copyImage: async () => 'https://store.example/opportunities/x.jpg' };

test('verifyRow records the proof and replaces the image with the stored copy', async () => {
  const r = await verifyRow(row, deps);
  assert.deepEqual(r.verification, {
    checked_at: NOW.toISOString(),
    page: { url: 'https://fund.example/call/2027', status: 200, official: true },
    eligibility: { verdict: 'worldwide', quote: 'Open to filmmakers worldwide.' },
    deadline: { quote: 'Deadline: 15 March 2027.', date: '2027-03-15', matches: true },
    duplicates: [],
  });
  assert.equal(r.og_image_url, 'https://store.example/opportunities/x.jpg');
});

test('verifyRow: a page that cannot be read proves nothing and changes no image', async () => {
  const r = await verifyRow(row, { ...deps, readPage: async () => ({ status: 403, url: 'https://fund.example/call', html: '' }) });
  assert.equal(r.verification.page.status, 403);
  assert.equal(r.verification.eligibility.verdict, 'unknown');
  assert.equal(r.verification.deadline.date, null);
  assert.equal('og_image_url' in r, false);
  const noLink = await verifyRow({ ...row, 'Apply:': 'info@fund.example' }, deps);
  assert.equal(noLink.verification.page.status, null);
  const article = await verifyRow({ ...row, 'Apply:': 'https://x.example/news/fund' }, { ...deps, readPage: async (u) => ({ status: 200, url: u, html }) });
  assert.equal(article.verification.page.official, false);
});

test('a film call that is open worldwide passes the Africa gate', () => {
  const page = (who) => ({ title: 'Short film fund open call', snippet: '', url: 'https://f.example/call', source: 'Web Search',
    pageText: `Short film fund open call for filmmakers. ${who} Apply now. Submission guidelines and application form. Deadline 15 March 2027.` });
  const accepted = classifyCandidate(page('The call is open worldwide.'), { now: NOW });
  assert.equal(accepted.isOpportunity, true, accepted.reason);
  assert.equal(accepted.africa, true);
  assert.equal(classifyCandidate(page('Only US citizens are eligible.'), { now: NOW }).reason, 'no_africa_or_ai');
});

test('a call name or heading that mentions Africa is not proof of who may apply (seen on real pages)', () => {
  for (const line of ['Durban International Film Festival 2027 (48th): Call for Film Submissions', 'Appel À Inscriptions Au Mica - Fespaco 2027', 'Africa Film Fund applications']) {
    assert.equal(eligibility([line]).verdict, 'unknown', line);
  }
  for (const line of [
    'Filmmakers from Nigeria, Africa, and across the world are invited to submit works.',
    'Eligible applicants must be based in one of the countries: Kenya, Nigeria, Senegal.',
    'The fund is for African filmmakers.', 'African producers may apply.',
    'A certified copy of the South African identity document or proof of permanent resident status.',
    'Ouvert aux cinéastes africains.',
  ]) assert.equal(eligibility([line]).verdict, 'africa', line);
  assert.deepEqual(pageLines('<p>&middot; Deadline: 20 Dec 2026</p>'), ['· Deadline: 20 Dec 2026']);
});

test('"research-based" work is not a residency restriction (seen on a real page)', () => {
  assert.equal(eligibility(['Work can be research-based; the exhibition is limited to the garage.']).verdict, 'unknown');
  assert.equal(eligibility(['Only artists based in Europe.']).verdict, 'excluded');
});

// A body with no Content-Length that would run to 100 MB; `sent` records how much was pulled.
function endless(type) {
  const state = { sent: 0, cancelled: false };
  const body = new ReadableStream({
    pull(c) { state.sent += 100_000; c.enqueue(new Uint8Array(100_000).fill(97)); if (state.sent >= 100_000_000) c.close(); },
    cancel() { state.cancelled = true; },
  });
  return { res: new Response(body, { headers: { 'content-type': type } }), state };
}

test('copyImage stops downloading once an image passes the size limit', async () => {
  const { res, state } = endless('image/jpeg');
  assert.equal(await copyImage('https://f.example/a.jpg', { fetchFile: async () => res, upload: async () => 'x' }), null);
  assert.ok(state.sent < 3_000_000, `pulled ${state.sent}`);
  assert.ok(state.cancelled);
});

test('readCapped keeps only the first bytes of an oversized page', async () => {
  const { res, state } = endless('text/html');
  const { buf, truncated } = await readCapped(res, 1_000_000);
  assert.equal(buf.length, 1_000_000);
  assert.equal(truncated, true);
  assert.ok(state.sent < 2_000_000 && state.cancelled, `pulled ${state.sent}`);
  assert.deepEqual(await readCapped(new Response('short'), 100), { buf: Buffer.from('short'), truncated: false });
});

test('only an image in our own storage counts as already stored', async () => {
  const run = async (og_image_url) => {
    const copied = [];
    await verifyRow({ ...row, og_image_url }, { ...deps, storageBase: 'https://db.example', copyImage: async (u) => { copied.push(u); return null; } });
    return copied.length;
  };
  assert.equal(await run('https://db.example/storage/v1/object/public/directory-logos/a.jpg'), 0);
  assert.equal(await run('https://evil.example/storage/v1/object/public/a.jpg'), 1);
});
