// Headers every response gets, and the visit counter added to pages.
import type { Env } from './http';

// Cloudflare Web Analytics: counts page views without cookies. Its site token is public (it sits in the page).
const BEACON_HOST = 'https://static.cloudflareinsights.com';
const BEACON_REPORT = 'https://cloudflareinsights.com';

function policy(secure: boolean) {
  return [
    "default-src 'self'",
    `script-src 'self' ${BEACON_HOST}`,
    // Inline styles: the page's first-paint <style> and motion's animated style attributes.
    "style-src 'self' 'unsafe-inline'",
    // Game covers and avatars come from the stores and Google; all over HTTPS.
    "img-src 'self' data: https:",
    "font-src 'self'",
    `connect-src 'self' ${BEACON_REPORT}`,
    "manifest-src 'self'",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
    ...(secure ? ['upgrade-insecure-requests'] : []),
  ].join('; ');
}

/** Security headers on every response, and the analytics script on every page when a token is set. */
export function secure(res: Response, env: Env): Response {
  const out = new Response(res.body, res);
  const h = out.headers;
  const https = env.APP_URL.startsWith('https://');
  h.set('Content-Security-Policy', policy(https));
  h.set('X-Content-Type-Options', 'nosniff');
  h.set('X-Frame-Options', 'DENY');
  h.set('Referrer-Policy', 'strict-origin-when-cross-origin');
  h.set('Permissions-Policy', 'camera=(), microphone=(), geolocation=(), payment=(), usb=()');
  h.set('Cross-Origin-Opener-Policy', 'same-origin-allow-popups');
  if (https) h.set('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');

  const token = env.ANALYTICS_TOKEN ?? '';
  if (!/^[0-9a-f]{32}$/.test(token) || !(h.get('Content-Type') ?? '').startsWith('text/html')) return out;
  const beacon = `<script defer src="${BEACON_HOST}/beacon.min.js" data-cf-beacon='{"token":"${token}","spa":true}'></script>`;
  return new HTMLRewriter().on('body', { element: (e) => void e.append(beacon, { html: true }) }).transform(out);
}
