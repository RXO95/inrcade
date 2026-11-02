// Google sign-in (OAuth 2.0 authorization code flow with PKCE) and cookie sessions stored in D1.
import { TERMS_VERSION } from '../shared/policy';
import type { User } from '../shared/types';
import { cookie, getCookie, HttpError, isSecure, randomToken, safeNext, sha256, sha256b64url, type Env } from './http';

const SESSION_COOKIE = 'sid';
const SESSION_DAYS = 30;
const OAUTH_COOKIE = 'oauth';

export type SessionUser = User & { termsVersion: number | null; sub: string | null };

export async function currentUser(req: Request, env: Env): Promise<SessionUser | null> {
  const token = getCookie(req, SESSION_COOKIE);
  if (!token) return null;
  const row = await env.DB.prepare(
    `SELECT u.id, u.name, u.avatar, u.terms_version AS termsVersion, u.google_sub AS sub FROM sessions s JOIN users u ON u.id = s.user_id
     WHERE s.token_hash = ? AND s.expires_at > datetime('now')`,
  )
    .bind(await sha256(token))
    .first<SessionUser>();
  return row ?? null;
}

/**
 * A signed-in player who has agreed to the current terms. Anything that saves data goes through here,
 * so nobody's data is processed under terms they haven't accepted.
 */
export async function requireUser(req: Request, env: Env) {
  const user = await currentUser(req, env);
  if (!user) throw new HttpError(401, 'Sign in to do that.');
  if ((user.termsVersion ?? 0) < TERMS_VERSION) {
    throw new HttpError(403, 'We updated our Terms of Service and Privacy Policy. Review and agree to them to keep saving.');
  }
  return user;
}

/** Records that the player agreed to the current terms. */
export async function recordConsent(env: Env, userId: number) {
  await env.DB.prepare(`UPDATE users SET terms_version = ?, consented_at = datetime('now') WHERE id = ?`).bind(TERMS_VERSION, userId).run();
}

async function startSession(env: Env, userId: number, next: string) {
  const token = randomToken();
  await env.DB.batch([
    env.DB.prepare(`INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (?, ?, datetime('now', ?))`).bind(
      await sha256(token),
      userId,
      `+${SESSION_DAYS} days`,
    ),
    // Housekeeping: expired sessions go when someone signs in.
    env.DB.prepare(`DELETE FROM sessions WHERE expires_at <= datetime('now')`),
  ]);
  const headers = new Headers({ Location: next });
  headers.append('Set-Cookie', cookie(SESSION_COOKIE, token, { maxAge: SESSION_DAYS * 86400, secure: isSecure(env) }));
  headers.append('Set-Cookie', cookie(OAUTH_COOKIE, '', { maxAge: 0, secure: isSecure(env) }));
  return new Response(null, { status: 302, headers });
}

export async function signOut(req: Request, env: Env) {
  const token = getCookie(req, SESSION_COOKIE);
  if (token) await env.DB.prepare('DELETE FROM sessions WHERE token_hash = ?').bind(await sha256(token)).run();
  return new Response(null, {
    status: 204,
    headers: { 'Set-Cookie': cookie(SESSION_COOKIE, '', { maxAge: 0, secure: isSecure(env) }) },
  });
}

const redirectUri = (env: Env) => new URL('/api/auth/google/callback', env.APP_URL).toString();

export async function googleStart(req: Request, env: Env) {
  const params = new URL(req.url).searchParams;
  const next = safeNext(params.get('next'));
  // Signing in means agreeing to the terms; the site sends `consent` only after the box is ticked.
  if (Number(params.get('consent')) !== TERMS_VERSION) {
    return Response.redirect(new URL(`/?signin=consent`, req.url).toString(), 302);
  }
  if (!env.GOOGLE_CLIENT_ID || !env.GOOGLE_CLIENT_SECRET) {
    // Local development without Google credentials signs in as a test player instead.
    if (env.DEV_LOGIN === '1') {
      return Response.redirect(new URL(`/api/auth/dev?name=Dev+player&consent=${TERMS_VERSION}&next=${encodeURIComponent(next)}`, req.url).toString(), 302);
    }
    return Response.redirect(new URL('/?signin=unavailable', req.url).toString(), 302);
  }
  const state = randomToken(16);
  const verifier = randomToken(32);
  const url = new URL('https://accounts.google.com/o/oauth2/v2/auth');
  url.search = new URLSearchParams({
    client_id: env.GOOGLE_CLIENT_ID,
    redirect_uri: redirectUri(env),
    response_type: 'code',
    // Name and picture only. We never email anyone, so we don't ask for an email address.
    scope: 'openid profile',
    state,
    code_challenge: await sha256b64url(verifier),
    code_challenge_method: 'S256',
    prompt: 'select_account',
  }).toString();
  return new Response(null, {
    status: 302,
    headers: {
      Location: url.toString(),
      // State, PKCE verifier and where to go afterwards, for ten minutes.
      'Set-Cookie': cookie(OAUTH_COOKIE, JSON.stringify({ state, verifier, next }), { maxAge: 600, secure: isSecure(env), path: '/api/auth' }),
    },
  });
}

interface GoogleClaims {
  iss: string;
  aud: string;
  sub: string;
  exp: number;
  name?: string;
  given_name?: string;
  picture?: string;
}

export async function googleCallback(req: Request, env: Env) {
  const params = new URL(req.url).searchParams;
  const saved = (() => {
    try {
      return JSON.parse(getCookie(req, OAUTH_COOKIE) ?? '') as { state: string; verifier: string; next: string };
    } catch {
      return null;
    }
  })();
  if (params.get('error')) return Response.redirect(new URL('/?signin=cancelled', req.url).toString(), 302);
  if (!saved || !params.get('code') || params.get('state') !== saved.state) {
    throw new HttpError(400, 'Sign-in expired or was started in another tab. Try again.');
  }

  const res = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      code: params.get('code')!,
      client_id: env.GOOGLE_CLIENT_ID!,
      client_secret: env.GOOGLE_CLIENT_SECRET!,
      redirect_uri: redirectUri(env),
      grant_type: 'authorization_code',
      code_verifier: saved.verifier,
    }),
  });
  if (!res.ok) throw new HttpError(502, 'Google did not accept the sign-in. Try again.');
  const { id_token } = (await res.json()) as { id_token?: string };
  if (!id_token) throw new HttpError(502, 'Google sent no identity token.');

  // The token came straight from Google's token endpoint over TLS, so its claims can be read
  // without re-verifying the signature (Google's OpenID Connect guide allows this). Still check them.
  const claims = JSON.parse(atob(id_token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/'))) as GoogleClaims;
  const okIssuer = claims.iss === 'https://accounts.google.com' || claims.iss === 'accounts.google.com';
  if (!okIssuer || claims.aud !== env.GOOGLE_CLIENT_ID || claims.exp * 1000 < Date.now()) {
    throw new HttpError(401, 'The Google sign-in could not be verified.');
  }

  const name = (claims.given_name || claims.name || 'Player').slice(0, 60);
  const user = await env.DB.prepare(
    `INSERT INTO users (google_sub, name, avatar, terms_version, consented_at) VALUES (?, ?, ?, ?, datetime('now'))
     ON CONFLICT (google_sub) DO UPDATE SET name = excluded.name, avatar = excluded.avatar, terms_version = excluded.terms_version, consented_at = excluded.consented_at
     RETURNING id`,
  )
    .bind(claims.sub, name, claims.picture ?? null, TERMS_VERSION)
    .first<{ id: number }>();
  return startSession(env, user!.id, safeNext(saved.next));
}

/** Local development and tests only: sign in as a named test user without Google. */
export async function devLogin(req: Request, env: Env) {
  if (env.DEV_LOGIN !== '1') throw new HttpError(404, 'Not found.');
  const params = new URL(req.url).searchParams;
  const name = (params.get('name') || 'Test player').slice(0, 60);
  // Like the real flow: agreeing is part of signing in. Tests can pass consent=0 to act as an older account.
  const consent = Number(params.get('consent') ?? TERMS_VERSION);
  const user = await env.DB.prepare(
    `INSERT INTO users (google_sub, name, terms_version, consented_at) VALUES (?, ?, ?, datetime('now'))
     ON CONFLICT (google_sub) DO UPDATE SET name = excluded.name, terms_version = excluded.terms_version RETURNING id`,
  )
    .bind(`dev:${name.toLowerCase()}`, name, consent || null)
    .first<{ id: number }>();
  return startSession(env, user!.id, safeNext(params.get('next')));
}
