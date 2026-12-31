import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';

const source = readFileSync(new URL('./send_weekly_newsletter.mjs', import.meta.url), 'utf8')
  .replace("import { readFileSync, writeFileSync } from 'fs';", '')
  .replace('main().catch(err => {', 'globalThis.completion = main().catch(err => {');

async function renderNewsletter(flag) {
  const drafts = [];
  const files = [];
  const output = [];
  const context = vm.createContext({
    console: { log() {}, error() {} },
    URLSearchParams,
    process: {
      argv: ['node', 'send_weekly_newsletter.mjs', flag],
      stdout: { write: html => output.push(html) },
      exit: code => { throw new Error(`Unexpected exit: ${code}`); },
    },
    readFileSync: () => 'NEXT_PUBLIC_SUPABASE_URL=https://database.invalid\nSUPABASE_SERVICE_ROLE_KEY=test-only\nRESEND_API_KEY=test-only\nNEXT_PUBLIC_SITE_URL=https://site.invalid',
    writeFileSync: (path, html) => files.push({ path, html }),
    fetch: async (url, options = {}) => {
      const { hostname, pathname } = new URL(url);
      assert.equal(hostname, 'database.invalid', 'No email service or real database may be contacted');
      const table = pathname.split('/').at(-1);
      if (options.method === 'POST') {
        assert.equal(flag, '--dry-run');
        assert.equal(table, 'newsletters');
        const draft = JSON.parse(options.body);
        drafts.push(draft);
        return { ok: true, json: async () => [{ id: 'offline-draft', ...draft }] };
      }
      assert.ok(!options.method || options.method === 'GET');
      const rows = table === 'newsletter_subscriptions'
        ? [{ id: 'offline-subscriber', email: 'reader@example.invalid' }]
        : [];
      return { ok: true, json: async () => rows };
    },
  });
  vm.runInContext(source, context);
  await context.completion;
  return { drafts, files, output, context };
}

function assertFeaturedCalls(content) {
  const titles = ['Doha Film Institute Grants — Spring 2027', 'NFVF International Bursary 2027', 'Durban FilmMart Pitch and Finance Forum 2027', 'The Whickers Film &amp; TV Funding Award 2027'];
  let last = -1;
  for (const title of titles) {
    const at = Math.max(content.indexOf(title), content.indexOf(title.replace('&amp;', '&')));
    assert.ok(at > last, `Missing or out of deadline order: ${title}`);
    last = at;
  }
  assert.ok(!content.includes('Writers Wanted'), 'Expired training call must not appear');
  assert.ok(!content.includes('Thuthuka'), 'Expired NFVF call must not appear');
}

test('weekly digest leads with the January deadlines in HTML, subject, and plain text', async () => {
  const { drafts, files } = await renderNewsletter('--dry-run');
  assert.equal(drafts.length, 1);
  const draft = drafts[0];
  assert.equal(draft.status, 'draft');
  assert.match(draft.subject, /^FRA Weekly — .*New: AI in Film, plus Doha and NFVF close 6 January$/);
  assert.match(draft.body_html, /<h1[^>]*>New: AI in Film, plus Doha and NFVF close 6 January<\/h1>/);
  assertFeaturedCalls(draft.body_html);
  assertFeaturedCalls(draft.body_plain);
  assert.equal(files.length, 1);
  assert.equal(files[0].html, draft.body_html);
});

test('preview renders the featured calls without saving or sending a newsletter', async () => {
  const { drafts, files, output, context } = await renderNewsletter('--preview');
  assert.equal(drafts.length, 0);
  assert.equal(files.length, 0);
  assert.equal(output.length, 1);
  assertFeaturedCalls(output[0]);
  const escaped = vm.runInContext('buildFeaturedCalls({ ...FEATURED_CALLS, items: [{ ...FEATURED_CALLS.items[0], title: "<script> & test" }] })', context);
  assert.ok(escaped.includes('&lt;script&gt; &amp; test'));
  assert.ok(!escaped.includes('<script>'));
  assert.equal(vm.runInContext('buildFeaturedCalls(null)', context), '');
});

test('wall calendar feature opens the issue above the headline, in HTML and plain text', async () => {
  const { drafts, context } = await renderNewsletter('--dry-run');
  const { body_html: html, body_plain: plain } = drafts[0];
  const feature = html.indexOf('Never miss a deadline');
  assert.ok(feature > 0, 'Calendar feature missing');
  assert.ok(feature < html.indexOf('<h1'), 'Calendar feature must sit above the headline');
  assert.ok(html.includes('JANUARY 2027'));
  assert.ok(html.includes('Try it on Chroma Awards Season 2'));
  assert.ok(plain.indexOf('Never miss a deadline') < plain.indexOf('JANUARY DEADLINES'));

  const block = vm.runInContext(`buildCalendarFeature(CALENDAR_FEATURE, ['2027-01-06', '2027-01-15', '2027-02-08', 'bad'])`, context);
  const circledDays = [...block.matchAll(/border:2px solid #d94f30;border-radius:50%;color:#14213d;font-weight:700;">(\d+)</g)].map(m => Number(m[1]));
  assert.deepEqual(circledDays, [6, 15], 'Only this month\'s deadlines are circled');
  assert.match(block, /background:#d94f30;color:#ffffff;font-weight:700;">7</, 'Try-it day is filled');
  // January 2027 starts on a Friday: four empty cells before day 1 in a Monday-first week.
  assert.match(block, /<tr><td><\/td><td><\/td><td><\/td><td><\/td><td align="center"[^>]*><span[^>]*>1</);
  assert.equal(vm.runInContext('buildCalendarFeature(null)', context), '');
  assert.deepEqual(JSON.parse(vm.runInContext(`JSON.stringify(issueDeadlineDates([[{ deadline_date: '2027-01-06T00:00:00' }], [{ deadlineDate: '2027-01-06' }, {}], null]))`, context)), ['2027-01-06']);
});

test('#31 carries the curated lists with calendar links and the AI in Film block, in order', async () => {
  const { drafts } = await renderNewsletter('--dry-run');
  const { body_html: html, body_plain: plain } = drafts[0];
  const order = ['Never miss a deadline', 'Doha Film Institute Grants', 'New this week, closing soon', 'DOCUBOX Open Call', 'Still open', 'Also coming up', 'AI in Film this week'];
  let last = -1;
  for (const marker of order) {
    const at = html.indexOf(marker);
    assert.ok(at > last, `Missing or out of order in HTML: ${marker}`);
    last = at;
  }
  last = -1;
  for (const marker of ['Never miss a deadline', 'JANUARY DEADLINES', 'NEW THIS WEEK, CLOSING SOON', 'STILL OPEN', 'ALSO COMING UP', 'AI IN FILM THIS WEEK']) {
    const at = plain.indexOf(marker);
    assert.ok(at > last, `Missing or out of order in plain text: ${marker}`);
    last = at;
  }
  // Twelve curated rows have a set closing date; the Bologna course only has an early-fee date.
  assert.equal((html.match(/\+ Add deadline to Google Calendar/g) || []).length, 12);
  assert.ok(html.includes('Deadline%253A%2BLate%2Bdeadline%2B4%2BJanuary'), 'Hot Docs calendar details quote its late deadline');
  assert.ok(html.includes('add_to_calendar_list'));
  assert.ok(html.includes('Deadline%253A%2BCloses%2B10%2BFebruary'), 'Calendar details quote the closing date, not the first note part');
  assert.ok(!html.includes('Closing Soon') && !html.includes('Open for Applications'), 'Curated lists replace the automatic sections');
  // AI in Film: three stories, a tool note and a call, each with an FRA image card.
  assert.equal((html.match(/film-resource-africa\.com\/news\/ai31v2-[a-z0-9-]+\.jpg/g) || []).length, 5);
  assert.ok(plain.includes('Why it matters:'));
  // Wall calendar circles this issue's January deadlines and fills Chroma's day.
  const circled = [...html.matchAll(/border:2px solid #d94f30;border-radius:50%;color:#14213d;font-weight:700;">(\d+)</g)].map(m => Number(m[1]));
  assert.deepEqual(circled, [4, 5, 6, 10, 15, 22, 25, 31]);
  assert.match(html, /background:#d94f30;color:#ffffff;font-weight:700;">7</);
});
