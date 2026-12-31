// Security headers every response gets.
import type { Env } from './http';

// Cloudflare Web Analytics (automatic setup) adds its cookieless beacon to our pages at the edge; it loads from here and reports there.
const BEACON_HOST = 'https://static.cloudflareinsights.com';
const BEACON_REPORT = 'https://cloudflareinsights.com';

// Trailers stream from the stores (worker/fetchers/sources.ts), and only when someone presses play. Browsers that can't
// play a stream by themselves get it through hls.js, which fetches the pieces and feeds them to the video as a blob.
const TRAILERS = 'https://video.akamai.steamstatic.com https://cdn.trailers.xboxservices.com';

function policy(secure: boolean) {
  return [
    "default-src 'self'",
    `script-src 'self' ${BEACON_HOST}`,
    // Inline styles: the page's first-paint <style> and motion's animated style attributes.
    "style-src 'self' 'unsafe-inline'",
    // Game covers and avatars come from the stores and Google; all over HTTPS.
    "img-src 'self' data: https:",
    "font-src 'self'",
    `connect-src 'self' ${BEACON_REPORT} ${TRAILERS}`,
    `media-src 'self' blob: ${TRAILERS}`,
    "manifest-src 'self'",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
    ...(secure ? ['upgrade-insecure-requests'] : []),
  ].join('; ');
}

/** Security headers on every response. */
export function secure(res: Response, env: Env): Response {
  // Our own responses can be changed in place (copying would lose a pre-compressed body's encoding);
  // fetched ones, like static files and redirects, have read-only headers and are copied.
  let out = res;
  try {
    res.headers.set('X-Content-Type-Options', 'nosniff');
  } catch {
    out = new Response(res.body, res);
  }
  const h = out.headers;
  const https = env.APP_URL.startsWith('https://');
  h.set('Content-Security-Policy', policy(https));
  h.set('X-Content-Type-Options', 'nosniff');
  h.set('X-Frame-Options', 'DENY');
  h.set('Referrer-Policy', 'strict-origin-when-cross-origin');
  h.set('Permissions-Policy', 'camera=(), microphone=(), geolocation=(), payment=(), usb=()');
  h.set('Cross-Origin-Opener-Policy', 'same-origin-allow-popups');
  if (https) h.set('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
  return out;
}
