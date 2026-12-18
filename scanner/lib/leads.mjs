// Leads that are not themselves the opportunity: news articles, roundups and feed items. We follow their
// links one hop to the official page, which then goes through the normal screening.
import { lookup as dnsLookup } from 'node:dns/promises';
import { BlockList } from 'node:net';
import { Agent, fetch as undiciFetch } from 'undici';
import { extractDomain, isExcludedDomain, isNonCanonicalSource } from './extract.mjs';

// ─── Search query templates ──────────────────────────────────────────────────

// Calls opening from September mostly close the following year, so the cycle rolls over then.
export function expandQuery(q, now = new Date()) {
  const year = now.getUTCFullYear() + (now.getUTCMonth() >= 8 ? 1 : 0);
  return q.replace(/\{year\}/g, String(year));
}

// ─── HTML / feed text ────────────────────────────────────────────────────────

const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', rsquo: '’', lsquo: '‘', rdquo: '”', ldquo: '“', mdash: '—', middot: '·', ndash: '–', hellip: '…' };
export const decode = (s) => String(s ?? '').replace(/&(#x[0-9a-f]+|#\d+|\w+);/gi, (m, e) => {
  if (e[0] !== '#') return ENTITIES[e.toLowerCase()] ?? m;
  const n = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : Number(e.slice(1));
  return n <= 0x10ffff ? String.fromCodePoint(n) : m;
});
// CDATA unwrapped and entities decoded first, so escaped markup cannot survive as a literal tag.
const plain = (s) => decode(String(s ?? '').replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')).replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();

export function pageTitle(html) {
  const og = html.match(/<meta[^>]+property=["']og:title["'][^>]+content="([^"]+)"/i)
    || html.match(/<meta[^>]+content="([^"]+)"[^>]+property=["']og:title["']/i);
  return plain(og?.[1] ?? html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1] ?? '').slice(0, 200);
}

// RSS <item> or Atom <entry> -> { title, url, snippet }.
export function parseFeed(xml) {
  const items = [];
  for (const [, , body] of String(xml).matchAll(/<(item|entry)[\s>]([\s\S]*?)<\/\1>/gi)) {
    const tag = (name) => plain(body.match(new RegExp(`<${name}[^>]*>([\\s\\S]*?)</${name}>`, 'i'))?.[1]);
    const title = tag('title');
    const url = tag('link') || decode(body.match(/<link[^>]+href=["']([^"']+)["']/i)?.[1] ?? '');
    if (title && isPublicHttpUrl(url)) items.push({ title, url, snippet: (tag('description') || tag('summary')).slice(0, 300) });
  }
  return items;
}

// ─── Links ───────────────────────────────────────────────────────────────────

// Links come from third-party pages, so never fetch a bare IP, localhost or a dotless host.
export function isPublicHttpUrl(url) {
  try {
    const { protocol, hostname } = new URL(url);
    return (protocol === 'http:' || protocol === 'https:')
      && hostname.includes('.') && !hostname.startsWith('[') && !/^[\d.]+$/.test(hostname)
      && !/\.(?:local|internal|localhost)$/i.test(hostname);
  } catch { return false; }
}

// Addresses that are never a public website. IPv4 rules also cover IPv4-mapped IPv6.
const BLOCKED = new BlockList();
for (const [net, bits] of [['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16], ['172.16.0.0', 12], ['192.168.0.0', 16], ['198.18.0.0', 15], ['224.0.0.0', 3]]) BLOCKED.addSubnet(net, bits, 'ipv4');
for (const [net, bits] of [['::', 127], ['64:ff9b::', 96], ['fc00::', 7], ['fe80::', 10], ['ff00::', 8]]) BLOCKED.addSubnet(net, bits, 'ipv6');

const isBlocked = (a) => BLOCKED.check(a.address, a.family === 6 ? 'ipv6' : 'ipv4');

// The connection's own DNS lookup: the address that is checked is the address that is used.
const guardedAgent = (lookup) => new Agent({
  connect: {
    lookup(hostname, options, done) {
      lookup(hostname, { all: true }).then((addresses) => {
        if (addresses.some(isBlocked)) return done(new Error('blocked address'));
        if (options.all) return done(null, addresses);
        done(null, addresses[0].address, addresses[0].family);
      }, done);
    },
  },
});
let defaultAgent;

// fetch() for URLs that came from third-party pages: every hop, including redirects, must be a public host
// that resolves only to public addresses.
export async function safeFetch(url, init = {}, { fetchImpl, lookup = dnsLookup, maxHops = 4 } = {}) {
  const dispatcher = fetchImpl ? undefined : lookup === dnsLookup ? (defaultAgent ??= guardedAgent(dnsLookup)) : guardedAgent(lookup);
  let next = url;
  for (let hop = 0; hop <= maxHops; hop++) {
    if (!isPublicHttpUrl(next)) throw new Error('blocked address');
    if ((await lookup(new URL(next).hostname, { all: true })).some(isBlocked)) throw new Error('blocked address');
    const res = await (fetchImpl || undiciFetch)(next, { ...init, redirect: 'manual', ...(dispatcher ? { dispatcher } : {}) });
    const location = res.status >= 300 && res.status < 400 && res.headers.get('location');
    if (!location) return res;
    next = new URL(location, next).href;
  }
  throw new Error('too many redirects');
}

// Reads at most `max` bytes of a body and drops the rest. Content-Length can be absent or wrong, so count.
export async function readCapped(res, max) {
  const chunks = [];
  let size = 0;
  for await (const chunk of res.body ?? []) {
    chunks.push(chunk);
    size += chunk.length;
    if (size > max) break; // leaving the loop cancels the download
  }
  return { buf: Buffer.concat(chunks).subarray(0, max), truncated: size > max };
}

const CALL_TEXT = /\b(?:apply|applications?|submit|submissions?|call for|open call|guidelines|how to enter|official (?:site|website)|appel|candidatures?|inscri\w+|candidaturas?)\b/i;
const CALL_PATH = /(?:apply|open-?call|call-for|submissions?|grants?|fellowship|funding|appel)/i;
const NOT_A_CALL = /subscri|newsletter|advertis|privacy|terms|cookie|careers?|jobs?\b|donat|log-?in|sign-?up/i;
const SKIP_HOSTS = /(?:^|\.)(?:youtube\.com|youtu\.be|whatsapp\.com|t\.me|google\.com|apple\.com|amazon\.com|substack\.com|medium\.com|beehiiv\.com|mailchi\.mp|wikipedia\.org)$/;
const host = (url) => new URL(url).hostname.replace(/^www\./, '');

// Off-site links on a page whose text or path reads like a call. Site chrome is ignored.
export function extractOfficialLinks(html, pageUrl, max = 3) {
  const body = String(html).replace(/<(script|style|nav|header|footer|aside)\b[\s\S]*?<\/\1>/gi, ' ');
  const out = new Map();
  for (const [, href, inner] of body.matchAll(/<a\b[^>]*?\shref=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi)) {
    let url;
    try { url = new URL(decode(href), pageUrl); } catch { continue; }
    url.hash = '';
    const link = url.href;
    const anchor = plain(inner);
    if (!isPublicHttpUrl(link) || host(link) === host(pageUrl) || SKIP_HOSTS.test(host(link))) continue;
    if (isNonCanonicalSource(link) || isExcludedDomain(link) || !extractDomain(link)) continue;
    if (NOT_A_CALL.test(`${anchor} ${url.pathname}`)) continue;
    if (!CALL_TEXT.test(anchor) && !CALL_PATH.test(url.pathname)) continue;
    if (!out.has(link)) out.set(link, { url: link, anchor });
    if (out.size >= max) break;
  }
  return [...out.values()];
}

// Reads each lead page and returns the official pages it links to as candidates. `followed` lists the lead
// pages that were read, so the caller can remember them and not read them again next run.
export async function followLeads(urls, { fetchHtml, isKnown = () => false, maxPages = 20, maxItems = 10 }) {
  const items = [];
  const followed = [];
  const seen = new Set();
  for (const pageUrl of urls.filter(isPublicHttpUrl).slice(0, maxPages)) {
    if (items.length >= maxItems) break;
    const html = await fetchHtml(pageUrl);
    if (!html) continue;
    followed.push(pageUrl);
    for (const { url, anchor } of extractOfficialLinks(html, pageUrl)) {
      if (items.length >= maxItems) break;
      if (seen.has(url) || isKnown(url)) continue;
      seen.add(url);
      const target = await fetchHtml(url);
      if (!target) continue;
      items.push({ title: pageTitle(target) || anchor, url, snippet: '', source: 'Followed link', type: 'opportunity' });
    }
  }
  return { items, followed };
}
