export interface Env {
  DB: D1Database;
  ASSETS: Fetcher;
  APP_URL: string;
  GOOGLE_CLIENT_ID?: string;
  GOOGLE_CLIENT_SECRET?: string;
  /** "1" only in .dev.vars: enables /api/auth/dev for local testing. Never set in production. */
  DEV_LOGIN?: string;
  /** "1" only in .dev.vars: enables POST /api/dev/refresh to run the fetcher on demand. */
  DEV_REFRESH?: string;
  /** "1" only in the test server: pages don't ask the stores for pictures and trailers. */
  OFFLINE?: string;
  /** Shared with the GitHub Action that posts Epic prices (wrangler secret put INGEST_SECRET). */
  INGEST_SECRET?: string;
  /** Comma-separated Google account IDs who can review reported posts (wrangler secret put MODERATORS). */
  MODERATORS?: string;
  /** Holds the catalogue JSON the fetcher builds (worker/api.ts saveCatalog). Optional: without it, each visit builds it. */
  CATALOG?: KVNamespace;
}

export class HttpError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

export function json(data: unknown, init: ResponseInit = {}) {
  const headers = new Headers(init.headers);
  headers.set('Content-Type', 'application/json; charset=utf-8');
  if (!headers.has('Cache-Control')) headers.set('Cache-Control', 'no-store');
  return new Response(JSON.stringify(data), { ...init, headers });
}

export async function readJson<T>(req: Request): Promise<T> {
  try {
    return (await req.json()) as T;
  } catch {
    throw new HttpError(400, 'The request body must be JSON.');
  }
}

/**
 * Cookie-authenticated writes must come from our own pages: same Origin and a JSON body,
 * which a cross-site form cannot send. SameSite=Lax on the cookie is the second line.
 */
export function assertSameOrigin(req: Request, env: Env) {
  const origin = req.headers.get('Origin');
  const self = new URL(req.url).origin;
  const app = new URL(env.APP_URL).origin;
  if (origin && origin !== self && origin !== app) throw new HttpError(403, 'Cross-site request refused.');
  // A cross-site <form> can only send POST, never with a JSON type; PUT and DELETE need a CORS preflight we never grant.
  if (req.method === 'POST' && !(req.headers.get('Content-Type') ?? '').includes('application/json')) {
    throw new HttpError(415, 'Send JSON with Content-Type: application/json.');
  }
}

export function getCookie(req: Request, name: string) {
  const raw = req.headers.get('Cookie') ?? '';
  for (const part of raw.split(/;\s*/)) {
    const i = part.indexOf('=');
    if (i > 0 && part.slice(0, i) === name) return decodeURIComponent(part.slice(i + 1));
  }
  return null;
}

export function cookie(name: string, value: string, opts: { maxAge?: number; secure: boolean; path?: string }) {
  const parts = [`${name}=${encodeURIComponent(value)}`, `Path=${opts.path ?? '/'}`, 'HttpOnly', 'SameSite=Lax'];
  if (opts.secure) parts.push('Secure');
  if (opts.maxAge !== undefined) parts.push(`Max-Age=${opts.maxAge}`);
  return parts.join('; ');
}

export const isSecure = (env: Env) => env.APP_URL.startsWith('https://');

export const nowIso = () => new Date().toISOString();
export const today = () => new Date().toISOString().slice(0, 10);

export function randomToken(bytes = 32) {
  const b = crypto.getRandomValues(new Uint8Array(bytes));
  return btoa(String.fromCharCode(...b)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export async function sha256(text: string) {
  const d = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(d)].map((x) => x.toString(16).padStart(2, '0')).join('');
}

export async function sha256b64url(text: string) {
  const d = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return btoa(String.fromCharCode(...new Uint8Array(d))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

/** Same-site path to return to after sign-in; anything else falls back to the home page. */
export function safeNext(next: string | null) {
  // Browsers read "/\evil.com" as "//evil.com", another site; refuse backslashes and control characters too.
  return next && next.startsWith('/') && !next.startsWith('//') && !/[\\\x00-\x1f]/.test(next) ? next : '/';
}
