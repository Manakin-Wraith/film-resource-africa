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
  const titles = ['Sheffield DocFest MeetMarket 2027', 'TorinoFilmLab Co-Production Fund 2027', 'IDFA Bertha Fund Classic 2027', 'Talents Durban 2027'];
  let last = -1;
  for (const title of titles) {
    const at = content.indexOf(title);
    assert.ok(at > last, `Missing or out of deadline order: ${title}`);
    last = at;
  }
  assert.ok(!content.includes('Writers Wanted'), 'Expired training call must not appear');
  assert.ok(!content.includes('Thuthuka'), 'Expired NFVF call must not appear');
}

test('weekly digest leads with the 2027 deadlines in HTML, subject, and plain text', async () => {
  const { drafts, files } = await renderNewsletter('--dry-run');
  assert.equal(drafts.length, 1);
  const draft = drafts[0];
  assert.equal(draft.status, 'draft');
  assert.match(draft.subject, /^FRA Weekly — .*Four 2027 deadlines to plan for now$/);
  assert.match(draft.body_html, /<h1[^>]*>Four 2027 deadlines to plan for now<\/h1>/);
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
