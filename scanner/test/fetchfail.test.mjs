import test from 'node:test';
import assert from 'node:assert/strict';
import { classifyFetchFailure, hostOf, scrubUrls } from '../lib/fetchfail.mjs';

const LONG = 'Welcome to the Film Fund. Applications, eligibility and guidelines are described below for producers across Africa. '.repeat(3);

const cases = [
  ['HTTP 403', { status: 403 }, 'blocked', false],
  ['HTTP 401', { status: 401 }, 'blocked', false],
  ['HTTP 429', { status: 429 }, 'blocked', false],
  ['HTTP 404 with long not-found text', { status: 404, text: LONG }, 'gone', false],
  ['HTTP 410', { status: 410 }, 'gone', false],
  ['HTTP 500', { status: 500 }, 'server_error', true],
  ['HTTP 503', { status: 503, text: LONG }, 'server_error', true],
  ['HTTP 408', { status: 408 }, 'timeout', true],
  ['node DNS ENOTFOUND', { errorCode: 'ENOTFOUND', errorMessage: 'getaddrinfo ENOTFOUND old-fund.example' }, 'gone', true],
  ['node EAI_AGAIN', { errorCode: 'EAI_AGAIN', errorMessage: 'getaddrinfo EAI_AGAIN x.org' }, 'gone', true],
  ['playwright DNS', { errorMessage: 'page.goto: net::ERR_NAME_NOT_RESOLVED at https://x.org/' }, 'gone', true],
  ['playwright timeout', { errorMessage: 'page.goto: Timeout 15000ms exceeded.' }, 'timeout', true],
  ['plain timeout', { errorMessage: 'timeout' }, 'timeout', true],
  ['undici abort', { errorMessage: 'The operation was aborted due to timeout' }, 'timeout', true],
  ['expired cert', { errorMessage: 'page.goto: net::ERR_CERT_DATE_INVALID at https://x.org' }, 'tls', false],
  ['node self signed', { errorCode: 'DEPTH_ZERO_SELF_SIGNED_CERT', errorMessage: 'self-signed certificate' }, 'tls', false],
  ['redirect loop', { errorMessage: 'page.goto: net::ERR_TOO_MANY_REDIRECTS at https://x.org' }, 'redirect_loop', false],
  ['empty body', { text: '' }, 'empty', true],
  ['short body', { text: 'Loading...' }, 'empty', true],
  ['cloudflare challenge text', { text: 'Just a moment... Checking your browser before accessing the site. '.repeat(4) }, 'blocked', false],
  ['verify human text', { text: 'Please verify you are human to continue. ' + LONG }, 'blocked', false],
  ['access denied (short) text', { text: 'Access Denied. You do not have permission.' }, 'blocked', false],
  ['captcha text', { text: 'Attention Required! | Cloudflare ' + LONG }, 'blocked', false],
  ['http2 protocol error (WAF)', { errorMessage: 'page.goto: net::ERR_HTTP2_PROTOCOL_ERROR at https://x.org/' }, 'blocked', false],
  ['connection reset (WAF)', { errorMessage: 'page.goto: net::ERR_CONNECTION_RESET at https://x.org/' }, 'blocked', false],
  ['connection closed', { errorMessage: 'net::ERR_CONNECTION_CLOSED' }, 'blocked', false],
  ['empty response', { errorMessage: 'net::ERR_EMPTY_RESPONSE' }, 'blocked', false],
  ['ssl protocol error reset', { errorMessage: 'net::ERR_SSL_PROTOCOL_ERROR' }, 'blocked', false],
  ['node ECONNRESET', { errorCode: 'ECONNRESET', errorMessage: 'read ECONNRESET' }, 'blocked', false],
  ['download starting', { errorMessage: 'page.goto: Download is starting' }, 'download', false],
  ['HTTP 301', { status: 301, text: LONG }, 'other', true],
  ['connection refused', { errorMessage: 'page.goto: net::ERR_CONNECTION_REFUSED at https://x.org' }, 'other', true],
  ['nothing at all but long text', { text: LONG }, 'other', true],
];
for (const [name, input, kind, retryable] of cases) {
  test(`classifyFetchFailure: ${name} -> ${kind}`, () => {
    const r = classifyFetchFailure(input);
    assert.equal(r.kind, kind);
    assert.equal(r.retryable, retryable);
    assert.equal(typeof r.detail, 'string');
  });
}

test('classifyFetchFailure: status wins over text; no argument is safe', () => {
  assert.equal(classifyFetchFailure({ status: 404, text: 'Just a moment cloudflare '.repeat(10) }).kind, 'gone');
  assert.equal(classifyFetchFailure({ status: 403, text: LONG }).detail, 'HTTP 403');
  assert.equal(classifyFetchFailure().kind, 'empty');
});

test('hostOf returns the hostname only', () => {
  assert.equal(hostOf('https://www.durbanfilmmart.com/apply?x=secret#a'), 'durbanfilmmart.com');
  assert.equal(hostOf('docubox.co.ke/call'), 'docubox.co.ke');
  assert.equal(hostOf('::::'), null);
  assert.equal(hostOf(undefined), null);
  assert.equal(hostOf(''), null);
});

import { browserContextOptions, browserHeaders, BROWSER_UA } from '../lib/browser.mjs';
test('browser identity is a plain desktop Chrome profile', () => {
  const o = browserContextOptions();
  assert.equal(o.userAgent, BROWSER_UA);
  assert.doesNotMatch(o.userAgent, /Headless|bot|Playwright/i);
  assert.match(o.userAgent, /Chrome\/\d+/);
  assert.equal(o.locale, 'en-US');
  assert.match(o.extraHTTPHeaders['Accept-Language'], /^en/);
  assert.deepEqual(o.viewport, { width: 1920, height: 1080 });
  assert.deepEqual(Object.keys(browserHeaders()).sort(), ['Accept-Language', 'User-Agent']);
  assert.equal(Object.keys(o).sort().join(), 'extraHTTPHeaders,locale,userAgent,viewport');
});

test('detail never carries URLs, queries or unbounded text', () => {
  const r = classifyFetchFailure({ errorMessage: 'page.goto: net::ERR_FOO at https://x.org/a?token=SECRET' });
  assert.doesNotMatch(r.detail, /token|SECRET|https?:/);
  assert.match(r.detail, /x\.org/);
  assert.ok(classifyFetchFailure({ errorMessage: 'z'.repeat(500) }).detail.length <= 80);
  assert.equal(scrubUrls('see http://a.example/p?q=1 and https://b.example/'), 'see a.example and b.example');
});
