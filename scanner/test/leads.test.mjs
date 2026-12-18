import test from 'node:test';
import http from 'node:http';
import assert from 'node:assert/strict';
import { expandQuery, parseFeed, extractOfficialLinks, pageTitle, isPublicHttpUrl, followLeads, safeFetch } from '../lib/leads.mjs';
import { classifyCandidate } from '../lib/classify.mjs';
import { setExcludeDomains } from '../lib/extract.mjs';

setExcludeDomains({ exclude_domains: { list: ['tamassociati.org'] } });

test('{year} is the cycle people are applying for: this year, and next year from September', () => {
  const q = 'African film grants {year} deadline {year}';
  assert.equal(expandQuery(q, new Date('2026-08-31T00:00:00Z')), 'African film grants 2026 deadline 2026');
  assert.equal(expandQuery(q, new Date('2026-09-01T00:00:00Z')), 'African film grants 2027 deadline 2027');
  assert.equal(expandQuery(q, new Date('2027-01-10T00:00:00Z')), 'African film grants 2027 deadline 2027');
  assert.equal(expandQuery('film lab Africa', new Date('2026-12-01T00:00:00Z')), 'film lab Africa');
});

test('parseFeed reads RSS and Atom items', () => {
  const rss = `<rss><channel><item><title><![CDATA[Fund opens call &amp; more]]></title><link>https://news.example/a</link><description><![CDATA[<p>Apply by March</p>]]></description></item><item><title>No link</title></item></channel></rss>`;
  assert.deepEqual(parseFeed(rss), [{ title: 'Fund opens call & more', url: 'https://news.example/a', snippet: 'Apply by March' }]);
  const atom = `<feed><entry><title>Lab</title><link rel="alternate" href="https://news.example/b"/><summary>Open now</summary></entry></feed>`;
  assert.deepEqual(parseFeed(atom), [{ title: 'Lab', url: 'https://news.example/b', snippet: 'Open now' }]);
  assert.deepEqual(parseFeed('not a feed'), []);
});

test('only public http(s) hosts are ever fetched', () => {
  assert.equal(isPublicHttpUrl('https://fund.example/apply'), true);
  for (const bad of ['http://localhost/x', 'http://127.0.0.1/', 'http://169.254.169.254/latest', 'http://[::1]/', 'http://intranet/', 'ftp://fund.example/', 'javascript:alert(1)']) {
    assert.equal(isPublicHttpUrl(bad), false, bad);
  }
});

test('official links: off-site call links only, never nav, social, same site or repeats', () => {
  const html = `
    <nav><a href="https://other.example/apply">Apply</a></nav>
    <article>
      <a href="/subscribe">Apply to our newsletter</a>
      <a href="https://www.news.example/apply">Apply here</a>
      <a href="https://facebook.com/fund/apply">Apply on Facebook</a>
      <a href="https://sponsor.example/shoes">Buy shoes</a>
      <a href="https://fund.example/2027">Apply here</a>
      <a href="https://fund.example/2027#form">Application form</a>
      <a href="https://lab.example/open-call">the lab</a>
      <a href="https://x.example/privacy">Application privacy policy</a>
      <a href="https://somebody.substack.com/open-call">Open call</a>
    </article>
    <footer><a href="https://footer.example/apply">Apply</a></footer>`;
  assert.deepEqual(extractOfficialLinks(html, 'https://news.example/story'), [
    { url: 'https://fund.example/2027', anchor: 'Apply here' },
    { url: 'https://lab.example/open-call', anchor: 'the lab' },
  ]);
  assert.equal(extractOfficialLinks(html, 'https://news.example/story', 1).length, 1);
});

test('pageTitle prefers og:title, then <title>', () => {
  assert.equal(pageTitle('<meta property="og:title" content="Film Fund &amp; Lab"><title>x</title>'), 'Film Fund & Lab');
  assert.equal(pageTitle('<title>\n  Open Call 2027 </title>'), 'Open Call 2027');
  assert.equal(pageTitle('<p>none</p>'), '');
});

test('followLeads turns articles into candidates for the pages they link to', async () => {
  const pages = {
    'https://news.example/story': '<article><a href="https://fund.example/2027">Apply here</a></article>',
    'https://news.example/other': '<article><a href="https://fund.example/2027">Apply here</a></article>',
    'https://fund.example/2027': '<title>Film Fund open call 2027</title>',
  };
  const fetched = [];
  const fetchHtml = async (url) => { fetched.push(url); return pages[url] || ''; };
  const r = await followLeads(['https://news.example/story', 'https://news.example/other', 'https://gone.example/a', 'http://localhost/x'], { fetchHtml });
  assert.deepEqual(r.items, [{ title: 'Film Fund open call 2027', url: 'https://fund.example/2027', snippet: '', source: 'Followed link', type: 'opportunity' }]);
  assert.deepEqual(r.followed, ['https://news.example/story', 'https://news.example/other']);
  assert.equal(fetched.filter(u => u === 'https://fund.example/2027').length, 1);
  assert.ok(!fetched.includes('http://localhost/x'));
  assert.equal((await followLeads(['https://news.example/story'], { fetchHtml, maxPages: 0 })).items.length, 0);
  const known = await followLeads(['https://news.example/story'], { fetchHtml, isKnown: () => true });
  assert.equal(known.items.length, 0);
});

test('a followed news article is never accepted as the opportunity itself', () => {
  const r = classifyCandidate({ title: 'Film fund open call', snippet: '', url: 'https://x.example/news/film-fund', source: 'Followed link',
    pageText: 'Film fund open call. Apply now. Deadline 1 March 2027. African filmmakers eligible.' }, {});
  assert.equal(r.reason, 'news_article_url');
});

const dns = (table) => async (host) => { if (!table[host]) throw new Error('ENOTFOUND'); return table[host].map(address => ({ address, family: address.includes(':') ? 6 : 4 })); };
const reply = (status, location) => ({ status, ok: status < 300, headers: new Headers(location ? { location } : {}) });

test('safeFetch refuses hosts that resolve to a private, loopback or link-local address', async () => {
  const bad = ['127.0.0.1', '10.1.2.3', '172.20.0.1', '192.168.1.1', '169.254.169.254', '100.64.0.1', '0.0.0.0', '::1', '::', 'fe80::1', 'fd00::1', '::ffff:127.0.0.1', '64:ff9b::a9fe:a9fe'];
  for (const address of bad) {
    let called = false;
    await assert.rejects(safeFetch('https://evil.example/x', {}, { lookup: dns({ 'evil.example': ['93.184.216.34', address] }), fetchImpl: async () => { called = true; return reply(200); } }), /blocked address/, address);
    assert.equal(called, false, address);
  }
  const ok = await safeFetch('https://fund.example/x', {}, { lookup: dns({ 'fund.example': ['93.184.216.34', '2606:2800:220:1::1'] }), fetchImpl: async () => reply(200) });
  assert.equal(ok.status, 200);
});

test('safeFetch follows redirects itself and checks every hop', async () => {
  const lookup = dns({ 'a.example': ['93.184.216.34'], 'b.example': ['93.184.216.35'], 'inside.example': ['10.0.0.5'] });
  const via = (routes) => { const seen = []; return { seen, fetchImpl: async (url, init) => { seen.push(url); assert.equal(init.redirect, 'manual'); return routes[url]; } }; };
  const good = via({ 'https://a.example/1': reply(301, '/2'), 'https://a.example/2': reply(302, 'https://b.example/3'), 'https://b.example/3': reply(200) });
  assert.equal((await safeFetch('https://a.example/1', {}, { lookup, fetchImpl: good.fetchImpl })).status, 200);
  for (const target of ['http://inside.example/', 'http://169.254.169.254/latest', 'http://localhost/', 'file:///etc/passwd']) {
    const r = via({ 'https://a.example/1': reply(302, target) });
    await assert.rejects(safeFetch('https://a.example/1', {}, { lookup, fetchImpl: r.fetchImpl }), /blocked address/, target);
    assert.deepEqual(r.seen, ['https://a.example/1'], target);
  }
  const loop = via({ 'https://a.example/1': reply(302, '/1') });
  await assert.rejects(safeFetch('https://a.example/1', {}, { lookup, fetchImpl: loop.fetchImpl }), /too many redirects/);
});

test('safeFetch checks the address it connects to, so a changing DNS answer cannot slip through', async () => {
  let hits = 0;
  const server = http.createServer((req, res) => { hits++; res.end('secret'); });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  // Public on the first answer, private afterwards: what a rebinding attack does.
  let answers = 0;
  const lookup = async () => [{ address: answers++ === 0 ? '93.184.216.34' : '127.0.0.1', family: 4 }];
  try {
    await assert.rejects(safeFetch(`http://rebind.example:${server.address().port}/`, { signal: AbortSignal.timeout(3000) }, { lookup }),
      (err) => /blocked address/.test(`${err.message} ${err.cause?.message}`));
    assert.equal(hits, 0);
  } finally { server.close(); }
});
