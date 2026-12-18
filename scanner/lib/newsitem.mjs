// A scanned news story is only a lead: headline, image and source link. The article
// is written by hand in our own words (120-250 words) before it is published, so no
// source text is copied into the row.
export function decodeEntities(str) {
  if (!str) return str;
  return str
    // Pass 1: decode &amp; first so double-encoded entities (&amp;#8217;) become &#8217;
    .replace(/&amp;/g, '&')
    // Pass 2: numeric entities (decimal + hex)
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(parseInt(n, 10)))
    .replace(/&#x([0-9a-fA-F]+);/g, (_, n) => String.fromCharCode(parseInt(n, 16)))
    // Pass 3: named entities
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&rsquo;/g, "\u2019")
    .replace(/&lsquo;/g, "\u2018")
    .replace(/&rdquo;/g, "\u201D")
    .replace(/&ldquo;/g, "\u201C")
    .replace(/&mdash;/g, "\u2014")
    .replace(/&ndash;/g, "\u2013")
    .replace(/&hellip;/g, "\u2026")
    .replace(/&nbsp;/g, ' ')
    .replace(/&trade;/g, "\u2122")
    .replace(/&copy;/g, "\u00A9")
    .replace(/&reg;/g, "\u00AE")
    .replace(/&eacute;/g, "\u00E9")
    .replace(/&egrave;/g, "\u00E8");
}

const TRAILER_RE = /\btrailer\b|\bteaser\b|\bfirst look\b|\bexclusive clip\b|\bsneak peek\b/i;

export function buildPendingNewsItem(item, { slug, imageUrl = null }) {
  return {
    title: decodeEntities(item.title),
    summary: '',
    content: '',
    category: TRAILER_RE.test(item.title) ? 'trailer' : 'industry_news',
    url: item.link || null,
    slug,
    image_url: imageUrl,
    published_at: item.pubDate ? new Date(item.pubDate).toISOString() : new Date().toISOString(),
    status: 'pending',
    is_truncated: true, // keeps a row without a write-up out of public lists
  };
}
