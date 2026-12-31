// Trailers and screenshots for one game's page, asked of its store when the page is opened and kept at Cloudflare's edge
// for a day. Nothing is stored: only the addresses pass through here, and the files stream from the store's servers.
import type { Media } from '../shared/types';
import { steamMedia, xboxMedia } from './fetchers/sources';
import { HttpError, json, type Env } from './http';

// Raise this, and the one in src/components/Gallery.tsx, when the answer changes, so kept copies of the old one aren't used.
const VERSION = 2;

const EMPTY: Media = { videos: [], shots: [] };

async function cached(env: Env, path: string, load: () => Promise<Media>) {
  const cache = (caches as unknown as { default: Cache }).default;
  const key = new Request(new URL(`${path}?v=${VERSION}`, env.APP_URL));
  const hit = await cache.match(key);
  if (hit) return json(await hit.json(), { headers: { 'Cache-Control': 'public, max-age=3600' } });
  let media: Media;
  try {
    media = env.OFFLINE === '1' ? EMPTY : await load();
  } catch (e) {
    // The page is complete without pictures; the next visit asks again.
    console.error('media', path, e);
    return json(EMPTY);
  }
  await cache.put(key, json(media, { headers: { 'Cache-Control': 'public, max-age=86400' } }));
  return json(media, { headers: { 'Cache-Control': 'public, max-age=3600' } });
}

/** A PC game's, from Steam; from Xbox for one Steam doesn't sell or has no screenshots of for all ages. */
export async function gameMedia(env: Env, slug: string) {
  const g = await env.DB.prepare(`SELECT steam_app_id AS app, xbox_id AS xbox FROM games WHERE slug = ?`).bind(slug).first<{ app: number | null; xbox: string | null }>();
  if (!g) throw new HttpError(404, 'We don’t have that game.');
  return cached(env, `/api/games/${slug}/media`, async () => {
    const steam = g.app ? await steamMedia(g.app) : EMPTY;
    if (steam.shots.length || !g.xbox) return steam;
    const xbox = await xboxMedia(g.xbox);
    return { videos: steam.videos.length ? steam.videos : xbox.videos, shots: xbox.shots };
  });
}

export async function xboxGameMedia(env: Env, id: string) {
  const known = await env.DB.prepare('SELECT 1 FROM xbox_games WHERE id = ?').bind(id.toUpperCase()).first();
  if (!known) throw new HttpError(404, 'We don’t have that Xbox game.');
  return cached(env, `/api/xbox/${id.toUpperCase()}/media`, () => xboxMedia(id.toUpperCase()));
}
