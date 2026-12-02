// Shared browser identity for discover and monitor. We only present an ordinary desktop Chrome
// profile (user agent, language, viewport, locale). No stealth plugins, no CAPTCHA solving, no proxy.
// This does NOT help against IP-based blocking: sites that refuse GitHub's datacenter ranges stay
// blocked and need a different network route.
export const BROWSER_UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
export const ACCEPT_LANGUAGE = 'en-US,en;q=0.9';

export const browserHeaders = () => ({ 'User-Agent': BROWSER_UA, 'Accept-Language': ACCEPT_LANGUAGE });

export function browserContextOptions() {
  return {
    userAgent: BROWSER_UA,
    viewport: { width: 1920, height: 1080 },
    locale: 'en-US',
    extraHTTPHeaders: { 'Accept-Language': ACCEPT_LANGUAGE },
  };
}
