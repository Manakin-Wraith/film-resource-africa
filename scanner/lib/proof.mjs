// Evidence a reviewer needs before publishing: the official page, who may apply and when (quoted from the
// page, never invented), a stored copy of the preview image and possible duplicates. Rules only.
import { createHash } from 'node:crypto';
import { deadlineDates, eligibility } from './classify.mjs';
import { isDuplicate, normalizeUrl } from './dedup.mjs';
import { isNewsArticleUrl, isNonCanonicalSource } from './extract.mjs';
import { decode, isPublicHttpUrl } from './leads.mjs';
import { normalizeApplyUrl } from './schedule.mjs';

export { eligibility };

export function pageLines(html) {
  return decode(String(html)
    .replace(/<(script|style|nav|header|footer|aside|noscript)\b[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<\/?(?:p|div|li|ul|ol|h[1-6]|br|tr|table|section|article)\b[^>]*>/gi, '\n')
    .replace(/<[^>]+>/g, ' '))
    .split(/\n|(?<=[.!?])(?<!\b[A-Z]\.)\s+/)
    .map(line => line.replace(/\s+/g, ' ').trim())
    .filter(Boolean);
}

export function deadlineProof(lines, storedDate, now = new Date()) {
  const today = now.toISOString().slice(0, 10);
  const found = lines.flatMap(line => deadlineDates(line).map(date => ({ date, quote: line.slice(0, 300) })));
  const best = found.find(f => f.date === storedDate)
    || found.filter(f => f.date >= today).sort((a, b) => a.date.localeCompare(b.date))[0]
    || found[0];
  if (!best) return { quote: null, date: null, matches: null };
  return { quote: best.quote, date: best.date, matches: storedDate ? best.date === storedDate : null };
}

export function ogImageUrl(html, pageUrl) {
  for (const name of ['og:image', 'twitter:image']) {
    const tag = String(html).match(new RegExp(`<meta[^>]+(?:property|name)=["']${name}["'][^>]*>`, 'i'))?.[0];
    const content = tag?.match(/content=["']([^"']+)["']/i)?.[1];
    if (!content) continue;
    try {
      const url = new URL(decode(content), pageUrl).href;
      if (isPublicHttpUrl(url)) return url;
    } catch { /* unusable image link */ }
  }
  return null;
}

// SVG is left out on purpose: it can carry scripts.
const IMAGE_TYPES = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' };
const MAX_IMAGE_BYTES = 2_000_000;

export async function copyImage(url, { fetchFile, upload }) {
  try {
    const res = await fetchFile(url);
    const type = (res.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
    if (!res.ok || !IMAGE_TYPES[type] || Number(res.headers.get('content-length')) > MAX_IMAGE_BYTES) return null;
    const buf = Buffer.from(await res.arrayBuffer());
    if (buf.length < 1000 || buf.length > MAX_IMAGE_BYTES) return null;
    const name = `opportunities/${createHash('sha1').update(url).digest('hex').slice(0, 16)}.${IMAGE_TYPES[type]}`;
    return await upload(name, buf, type);
  } catch { return null; }
}

const linkKey = (raw) => { const url = normalizeApplyUrl(raw); return url ? normalizeUrl(url).replace(/^www\./, '') : null; };

export function duplicateIds(row, rows) {
  const key = linkKey(row['Apply:']);
  return rows
    .filter(other => other.id !== row.id && (
      (key && linkKey(other['Apply:']) === key)
      || isDuplicate(row.title, new Set([String(other.title || '').toLowerCase().trim()]))))
    .map(other => other.id);
}

// readPage(url) -> { status, url, html }; copyImage(url) -> stored URL or null.
export async function verifyRow(row, { rows, now = new Date(), readPage, copyImage: copy }) {
  const url = normalizeApplyUrl(row['Apply:']);
  const page = url ? await readPage(url) : { status: null, url: null, html: '' };
  const readable = page.status >= 200 && page.status < 300 && !!page.html;
  const lines = readable ? pageLines(page.html) : [];
  const verification = {
    checked_at: now.toISOString(),
    page: { url: page.url || url, status: page.status, official: readable && !isNewsArticleUrl(page.url) && !isNonCanonicalSource(page.url) },
    eligibility: eligibility(lines),
    deadline: deadlineProof(lines, row.deadline_date || null, now),
    duplicates: duplicateIds(row, rows),
  };
  // The image is copied to our own storage so it cannot disappear or change under us.
  const source = readable && !row.og_image_url?.includes('/storage/v1/object/public/')
    ? ogImageUrl(page.html, page.url) || row.og_image_url : null;
  const stored = source ? await copy(source) : null;
  return { verification, ...(stored ? { og_image_url: stored } : {}) };
}
