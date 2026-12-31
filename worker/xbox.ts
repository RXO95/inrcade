// Xbox games: the daily list posted by .github/workflows/xbox-prices.yml, and what the Xbox pages read.
// There are three times as many as PC games, so they have their own table and their own list, loaded only by the Xbox
// page and by search. As with the PC catalogue, D1 reads and writes the JSON itself: parsing thousands of games would
// overrun the free plan's Worker CPU.
import { XBOX_IMAGES } from '../shared/pages';
import type { XboxGame } from '../shared/types';
import { HttpError, json, type Env } from './http';
import { requireIngestSecret } from './ingest';

const LIST = 'xbox.json';
const TOP = 'xbox-top.json';

const NOW = `strftime('%Y-%m-%dT%H:%M:%fZ', 'now')`;
/** The price today: the regular one once the sale has ended. */
const PRICE = `CASE WHEN ends_at <= ${NOW} THEN base ELSE price END`;
const ENDS = `CASE WHEN ends_at > ${NOW} THEN ends_at END`;

/** Adds or updates up to a few hundred games. A row that hasn't changed isn't written, which is what D1 charges for. */
export async function ingestXbox(req: Request, env: Env) {
  requireIngestSecret(req, env);
  const res = await env.DB.prepare(
    `INSERT INTO xbox_games (id, path, title, developer, image, genre, price, base, ends_at, pc, released, ratings, stars, game_slug)
     SELECT value->>'id', value->>'path', value->>'title', value->>'developer', value->>'image', value->>'genre', value->>'price', value->>'base',
       value->>'endsAt', value->>'pc', value->>'released', value->>'ratings', value->>'stars', value->>'slug'
     FROM json_each(?1)
     WHERE length(value->>'id') = 12 AND length(value->>'title') BETWEEN 1 AND 200 AND length(value->>'path') > 0
       AND typeof(value->>'price') = 'integer' AND typeof(value->>'base') = 'integer' AND value->>'price' BETWEEN 1 AND value->>'base' AND value->>'base' < 100000
     ON CONFLICT (id) DO UPDATE SET path = excluded.path, title = excluded.title, developer = excluded.developer, image = excluded.image, genre = excluded.genre,
       price = excluded.price, base = excluded.base, ends_at = excluded.ends_at, pc = excluded.pc, released = excluded.released, ratings = excluded.ratings,
       stars = excluded.stars, game_slug = excluded.game_slug
     WHERE (path, title, developer, image, genre, price, base, ends_at, pc, released, game_slug)
       IS NOT (excluded.path, excluded.title, excluded.developer, excluded.image, excluded.genre, excluded.price, excluded.base, excluded.ends_at, excluded.pc, excluded.released, excluded.game_slug)
       -- Ratings only order the list, so small changes to them can wait.
       OR abs(excluded.ratings - ratings) * 20 > ratings`,
  )
    .bind(await req.text())
    .run();
  return json({ changed: res.meta.changes });
}

/** Ends a run. The body is the id of every game still sold: the rest are removed, and the site's list is saved. */
export async function finishXbox(req: Request, env: Env) {
  requireIngestSecret(req, env);
  const ids = await req.text();
  const n = (await env.DB.prepare('SELECT (SELECT COUNT(*) FROM json_each(?1)) AS sent, (SELECT COUNT(*) FROM xbox_games) AS have').bind(ids).first<{ sent: number; have: number }>())!;
  // A list that suddenly lost a fifth of its games is a fault at the source, not a clear-out.
  if (n.sent < n.have * 0.8) throw new HttpError(409, `Only ${n.sent} of ${n.have} games sent; nothing removed.`);
  const [removed, linked] = await env.DB.batch([
    env.DB.prepare('DELETE FROM xbox_games WHERE id NOT IN (SELECT value FROM json_each(?1))').bind(ids),
    // The Xbox price on PC games' pages: filled in where the title lookup hasn't found one, and kept current where it
    // found the same product.
    env.DB.prepare(
      `UPDATE games SET xbox_id = x.id, xbox_price = x.price, xbox_base = x.base, xbox_ends_at = x.ends_at, xbox_pc = x.pc, xbox_checked_at = datetime('now')
       FROM xbox_games x WHERE x.game_slug = games.slug AND (games.xbox_price IS NULL OR games.xbox_id = x.id)`,
    ),
    env.DB.prepare(`INSERT INTO meta (key, value) VALUES ('xbox_ingested_at', ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value`).bind(new Date().toISOString()),
  ]);
  await saveXbox(env);
  return json({ games: n.sent, removed: removed.meta.changes, linked: linked.meta.changes });
}

/** Rows per query: D1 returns at most 2 MB in one value, and a row is about 130 bytes. */
const CHUNK = 5000;

/** Saves the list the site loads, and the short one crawlers get. */
async function saveXbox(env: Env) {
  const { n } = (await env.DB.prepare('SELECT COUNT(*) AS n FROM xbox_games').first<{ n: number }>())!;
  const chunks = Array.from({ length: Math.ceil(n / CHUNK) }, (_, i) =>
    env.DB.prepare(
      `SELECT group_concat(j, ',') AS v FROM (
         SELECT json_array(id, title, developer, genre, price, base, ends_at, pc, ratings, stars, released, game_slug) AS j FROM xbox_games ORDER BY id LIMIT ?1 OFFSET ?2)`,
    ).bind(CHUNK, i * CHUNK),
  );
  const [updated, top, ...parts] = await env.DB.batch<{ v: string | null }>([
    env.DB.prepare(`SELECT value AS v FROM meta WHERE key = 'xbox_ingested_at'`),
    env.DB.prepare(
      `SELECT json_object('games', (SELECT COUNT(*) FROM xbox_games), 'onSale', (SELECT COUNT(*) FROM xbox_games WHERE ${PRICE} < base),
         'top', (SELECT json_group_array(json(j)) FROM (
           SELECT json_object('path', path, 'slug', game_slug, 'title', title, 'price', ${PRICE}, 'base', base) AS j FROM xbox_games ORDER BY ratings DESC, id LIMIT 60))) AS v`,
    ),
    ...chunks,
  ]);
  const text = `{"updatedAt":${JSON.stringify(updated.results[0]?.v ?? null)},"games":[${parts.map((p) => p.results[0].v).join(',')}]}`;
  if (env.CATALOG) await Promise.all([env.CATALOG.put(LIST, text), env.CATALOG.put(TOP, top.results[0].v!)]);
  return { text, top: top.results[0].v! };
}

export async function xboxList(env: Env) {
  const stored = env.CATALOG ? await env.CATALOG.get(LIST, { type: 'stream' }) : null;
  return new Response(stored ?? (await saveXbox(env)).text, { headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'public, max-age=600' } });
}

export interface XboxTop {
  games: number;
  onSale: number;
  top: { path: string; slug: string | null; title: string; price: number; base: number }[];
}

export async function xboxTop(env: Env): Promise<XboxTop> {
  return JSON.parse((env.CATALOG && (await env.CATALOG.get(TOP))) ?? (await saveXbox(env)).top) as XboxTop;
}

export async function xboxById(env: Env, id: string) {
  return env.DB.prepare(
    `SELECT id, path, title, developer, '${XBOX_IMAGES}' || image AS image, genre, ${PRICE} AS price, base, ${ENDS} AS endsAt, pc, ratings, stars, released, game_slug AS slug,
       (SELECT value FROM meta WHERE key = 'xbox_ingested_at') AS checkedAt
     FROM xbox_games WHERE id = ?`,
  )
    .bind(id.toUpperCase())
    .first<XboxGame>();
}

export async function xboxGame(env: Env, id: string) {
  const g = await xboxById(env, id);
  if (!g) throw new HttpError(404, 'We don’t have that Xbox game.');
  return json(g, { headers: { 'Cache-Control': 'public, max-age=300' } });
}

/** Cover pictures for the rows on screen: their addresses would more than double the list. */
export async function xboxCovers(req: Request, env: Env) {
  const ids = (new URL(req.url).searchParams.get('ids') ?? '').split(',').filter((id) => /^[A-Z0-9]{12}$/.test(id)).slice(0, 50);
  const { results } = await env.DB.prepare('SELECT id, image FROM xbox_games WHERE id IN (SELECT value FROM json_each(?)) AND image IS NOT NULL').bind(JSON.stringify(ids)).all<{ id: string; image: string }>();
  return json(Object.fromEntries(results.map((r) => [r.id, r.image])), { headers: { 'Cache-Control': 'public, max-age=86400' } });
}
