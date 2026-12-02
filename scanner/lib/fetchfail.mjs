// Pure classification of page-fetch failures. No I/O.
//
// Why: a monitor run cannot tell a dead page from a page whose site simply blocks our network
// (GitHub's datacenter IPs get HTTP 403 from many film sites). Each failure is given a kind so the
// callers can treat "we cannot verify" (blocked) differently from "the listing is gone".
import { looksBlockedText } from './extract.mjs';

export const FAILURE_KINDS = ['blocked', 'gone', 'server_error', 'timeout', 'tls', 'empty', 'redirect_loop', 'download', 'other'];

const BLOCK_EXTRA = /access denied|request blocked|captcha|attention required|you have been blocked|forbidden/i;
const DNS_CODES = /ENOTFOUND|EAI_AGAIN|ERR_NAME_NOT_RESOLVED/i;
const TIMEOUT_RE = /timed? ?out|timeout|ETIMEDOUT|ECONNABORTED|ERR_TIMED_OUT|AbortError|TimeoutError/i;
const TLS_RE = /CERT_|ERR_CERT|ERR_SSL|SSL_|certificate|self[- ]signed|ERR_TLS|UNABLE_TO_VERIFY/i;
const REDIRECT_RE = /too many redirects|ERR_TOO_MANY_REDIRECTS|redirect (loop|count exceeded)/i;

// Error text can carry full URLs (query strings, tokens). Keep the hostname only and cap the length.
export function scrubUrls(text, max = 80) {
  return String(text ?? '').replace(/https?:\/\/[^\s"'<>)]+/gi, (u) => hostOf(u) || 'url').replace(/\s+/g, ' ').trim().slice(0, max);
}
const WAF_RESET_RE = /ERR_HTTP2_PROTOCOL_ERROR|ERR_CONNECTION_RESET|ERR_CONNECTION_CLOSED|ERR_EMPTY_RESPONSE|ERR_SSL_PROTOCOL_ERROR|ECONNRESET/i;
const DOWNLOAD_RE = /download is starting|ERR_ABORTED[\s\S]*download|download[\s\S]*ERR_ABORTED/i;

const result = (kind, retryable, detail) => ({ kind, retryable, detail: scrubUrls(detail) });

// Input: { status?, errorCode?, errorMessage?, text? }. Always returns { kind, retryable, detail }.
// retryable: worth trying again on a later pass (blocked and 4xx-gone are not worth hammering).
export function classifyFetchFailure({ status, errorCode, errorMessage, text } = {}) {
  const st = Number.isFinite(Number(status)) && Number(status) > 0 ? Number(status) : null;
  const code = String(errorCode || '');
  const msg = String(errorMessage || '');
  const body = String(text || '').replace(/\s+/g, ' ').trim();

  if (st === 401 || st === 403 || st === 429) return result('blocked', false, `HTTP ${st}`);
  if (st === 404 || st === 410) return result('gone', false, `HTTP ${st}`);
  if (st && st >= 500) return result('server_error', true, `HTTP ${st}`);
  if (st === 408) return result('timeout', true, 'HTTP 408');

  const err = `${code} ${msg}`;
  if (err.trim()) {
    if (DOWNLOAD_RE.test(err)) return result('download', false, 'link starts a file download');
    if (DNS_CODES.test(err)) return result('gone', true, `DNS lookup failed (${(err.match(DNS_CODES)[0]).toUpperCase()})`);
    if (REDIRECT_RE.test(err)) return result('redirect_loop', false, 'too many redirects');
    // WAF/CDN style resets (Akamai, Cloudflare) look like network errors but are access refusals.
    if (WAF_RESET_RE.test(err)) return result('blocked', false, `connection reset (${(err.match(WAF_RESET_RE)[0]).toUpperCase()})`);
    if (TLS_RE.test(err)) return result('tls', false, 'TLS/certificate error');
    if (TIMEOUT_RE.test(err)) return result('timeout', true, 'timed out');
    if (BLOCK_EXTRA.test(msg)) return result('blocked', false, 'access denied');
  }

  if (looksBlockedText(body) || BLOCK_EXTRA.test(body.slice(0, 300))) return result('blocked', false, 'bot challenge or access denied page');
  if (!err.trim() && body.length < 120) return result('empty', true, body ? 'page body too short' : 'empty page body');
  if (st && st >= 400) return result('other', false, `HTTP ${st}`);
  return result('other', true, msg || 'unknown failure');
}

// Hostname only (no scheme, path, query or credentials); null when the URL cannot be parsed.
export function hostOf(url) {
  if (url == null || !String(url).trim()) return null;
  try { return new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(String(url)) ? String(url) : `https://${url}`).hostname.replace(/^www\./, '').toLowerCase() || null; }
  catch { return null; }
}
