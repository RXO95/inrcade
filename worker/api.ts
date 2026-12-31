import { TAG_NAMES } from '../shared/genres';
import { parseSteamProfile, PROFILE_HELP } from '../shared/steam';
import { LIMITS, type Catalog, type Comment, type Game, type Me, type PricePoint, type Review, type SteamImport, type VoteState } from '../shared/types';
import { REPORTS_TO_HIDE } from '../shared/policy';
import { currentUser, recordConsent, requireUser } from './auth';
import { normalizeTitle, steamDetails, steamItems, steamPrices, steamSearch, steamVanityId, steamWishlist, type SteamItem } from './fetchers/sources';
import { assertSameOrigin, HttpError, json, readJson, type Env } from './http';
import { isModerator } from './moderation';
import { insertSteamItem, linkSteam, priceStatements, slugify, titlesWithoutSteam } from './refresh';

// ---------- catalogue (public) ----------

// The catalogue is written as JSON by D1 itself (its JSON functions), so the Worker's share of building it is joining
// a few strings: a catalogue of thousands of games costs D1 time, not the free plan's few milliseconds of Worker CPU.

/**
 * True when an offer's sale price can't be trusted any more, so its regular price is shown instead:
 * - the sale's end date has passed and the store hasn't confirmed a price since, or
 * - an Epic discount with no end date that Epic's feed hasn't listed for 36 hours. The feed lists only the games Epic
 *   is featuring, and a game usually drops out of it when its sale ends.
 * Times are compared with julianday() because stored times mix ISO ('…T…Z') and SQLite ('… …') formats.
 */
export const saleLapsed = (o: string) => `(${o}.price < ${o}.base AND (
    (${o}.ends_at IS NOT NULL AND julianday(${o}.ends_at) <= julianday('now') AND julianday(${o}.updated_at) < julianday(${o}.ends_at))
    OR (${o}.store = 'epic' AND ${o}.ends_at IS NULL AND julianday(${o}.updated_at) < julianday('now', '-36 hours'))))`;

/** The price to show for an offer: its sale price, or its regular price once the sale has lapsed. */
const priceNow = (o: string, col = 'price') => `CASE WHEN ${saleLapsed(o)} THEN ${o}.base${col === 'price' ? '' : '_minor'} ELSE ${o}.${col} END`;

/** The Xbox sale ended after we last saw it, so its regular price is shown until the next check. */
const XBOX_LAPSED = `(g.xbox_ends_at IS NOT NULL AND julianday(g.xbox_ends_at) <= julianday('now') AND julianday(g.xbox_checked_at) < julianday(g.xbox_ends_at))`;

/** Epic prices come from a rotating feed; one not seen for 10 days is left out. */
export const offerListed = (o: string) => `(${o}.store != 'epic' OR ${o}.updated_at > datetime('now', '-10 days'))`;

/** Offers as the catalogue shows them. */
export const LIVE_OFFERS = `SELECT offers.rowid AS rid, game_slug, store, ${priceNow('offers')} AS price, base, currency,
  ${priceNow('offers', 'price_minor')} AS price_minor, base_minor, url, ends_at, updated_at
  FROM offers WHERE ${offerListed('offers')}`;

/** One game, as the catalogue's Game type (shared/types.ts). Nested JSON is wrapped in json() so it isn't quoted. */
const GAME_JSON = `json_object(
  'slug', g.slug, 'appId', g.steam_app_id, 'title', g.title, 'developer', g.developer, 'year', g.year,
  'genres', json(g.genres), 'tags', json(COALESCE(g.tags, '[]')), 'image', g.image, 'homeStore', g.home_store,
  'base', COALESCE((SELECT base FROM o WHERE o.game_slug = g.slug AND o.store = g.home_store),
                   (SELECT base FROM o WHERE o.game_slug = g.slug ORDER BY o.price, o.rid LIMIT 1)),
  'offers', json((SELECT json_group_array(json(x)) FROM (
    SELECT json_object('store', o.store, 'price', o.price, 'base', o.base, 'currency', o.currency, 'priceMinor', o.price_minor, 'url', o.url,
      -- A discount that has already ended is not a discount any more.
      'endsAt', CASE WHEN o.ends_at > strftime('%Y-%m-%dT%H:%M:%fZ', 'now') THEN o.ends_at END, 'checkedAt', o.updated_at) AS x
    FROM o WHERE o.game_slug = g.slug ORDER BY o.price, o.rid))),
  'low', json(CASE WHEN g.low_price IS NOT NULL AND g.low_date IS NOT NULL THEN json_object('price', g.low_price, 'date', g.low_date) END),
  'trackedSince', g.tracked_since,
  'gogChecked', json(CASE WHEN g.gog_id IS NOT NULL THEN 'true' ELSE 'false' END),
  'msChecked', json(CASE WHEN g.ms_id IS NOT NULL THEN 'true' ELSE 'false' END),
  'xbox', json(CASE WHEN g.xbox_price IS NOT NULL THEN json_object('id', g.xbox_id, 'price', CASE WHEN ${XBOX_LAPSED} THEN g.xbox_base ELSE g.xbox_price END,
    'base', g.xbox_base, 'endsAt', CASE WHEN g.xbox_ends_at > strftime('%Y-%m-%dT%H:%M:%fZ', 'now') THEN g.xbox_ends_at END,
    'pc', json(CASE WHEN g.xbox_pc = 1 THEN 'true' ELSE 'false' END), 'checkedAt', strftime('%Y-%m-%dT%H:%M:%SZ', g.xbox_checked_at)) END),
  'xboxChecked', json(CASE WHEN g.xbox_id IS NOT NULL THEN 'true' ELSE 'false' END),
  'steamChecked', json(CASE WHEN g.steam_app_id IS NOT NULL OR g.steam_checked_at IS NOT NULL THEN 'true' ELSE 'false' END),
  'rating', json(CASE WHEN g.steam_up IS NOT NULL AND g.steam_down IS NOT NULL THEN json_object('up', g.steam_up, 'down', g.steam_down) END),
  'gamePass', json(CASE WHEN g.game_pass = 1 THEN 'true' ELSE 'false' END))`;

/** Games per query: D1 returns at most 2 MB in one value, and a game is under 1 KB. */
const CHUNK = 1000;

/** The catalogue as JSON text: every priced game, or only those in `slugs` (then with no giveaways). */
export async function catalogJson(env: Env, slugs?: string[]): Promise<string> {
  const range = (await env.DB.prepare('SELECT (SELECT MIN(rowid) FROM games) AS lo, (SELECT MAX(rowid) FROM games) AS hi').first<{ lo: number | null; hi: number | null }>())!;
  const lo = range.lo ?? 0;
  const hi = range.hi ?? -1;
  const chunks: D1PreparedStatement[] = [];
  for (let from = lo; from <= hi; from += CHUNK) {
    chunks.push(
      env.DB.prepare(
        `WITH o AS (${LIVE_OFFERS})
         SELECT group_concat(j, ',') AS games FROM (
           SELECT ${GAME_JSON} AS j FROM games g
           WHERE g.rowid >= ?1 AND g.rowid < ?2 AND EXISTS (SELECT 1 FROM o WHERE o.game_slug = g.slug)
             AND (?3 IS NULL OR g.slug IN (SELECT value FROM json_each(?3)))
           ORDER BY g.rowid)`,
      ).bind(from, from + CHUNK, slugs ? JSON.stringify(slugs) : null),
    );
  }
  const [head, giveaways, ...games] = await env.DB.batch<{ v?: string; games?: string | null }>([
    env.DB.prepare(
      `SELECT json_object('updatedAt', (SELECT value FROM meta WHERE key = 'refreshed_at'),
         'usdInr', (SELECT CAST(value AS REAL) FROM meta WHERE key = 'usd_inr')) AS v`,
    ),
    // Live and upcoming giveaways, plus the last 30 days of ended ones.
    env.DB.prepare(
      `SELECT COALESCE(json_group_array(json(x)), '[]') AS v FROM (
         SELECT json_object('id', id, 'store', store, 'title', title, 'slug', game_slug, 'image', image, 'url', url, 'worth', worth,
           'startsAt', starts_at, 'endsAt', ends_at) AS x
         FROM giveaways WHERE ends_at > ?1 AND ?2 ORDER BY starts_at)`,
    ).bind(new Date(Date.now() - 30 * 86400000).toISOString(), slugs ? 0 : 1),
    ...chunks,
  ]);
  const parts = games.map((r) => r.results[0]?.games).filter(Boolean);
  return `${head.results[0].v!.slice(0, -1)},"games":[${parts.join(',')}],"giveaways":${giveaways.results[0].v}}`;
}

/** One game as the catalogue would show it, or null if we don't have it or no store lists a price for it now. */
export async function gameBySlug(env: Env, slug: string): Promise<Game | null> {
  const row = await env.DB.prepare(`WITH o AS (${LIVE_OFFERS}) SELECT ${GAME_JSON} AS j FROM games g WHERE g.slug = ?`).bind(slug).first<{ j: string }>();
  const game = row && (JSON.parse(row.j) as Game);
  return game && game.offers.length > 0 ? game : null;
}

/** The catalogue's games for `slugs`, as objects: for answers that add games to the page. */
export async function buildCatalog(env: Env, slugs: string[]): Promise<Catalog> {
  return JSON.parse(await catalogJson(env, slugs)) as Catalog;
}

const SNAPSHOT = 'catalog.json';

/**
 * Builds the catalogue and stores it in KV, so a visit costs one KV read instead of a database query.
 * Cloudflare compresses it on the way to the browser. The fetcher calls this once an hour and after Epic prices
 * arrive; adding games calls it too. A build reads about 6 rows a game, so it is the fetcher's biggest cost in D1.
 */
export async function saveCatalog(env: Env) {
  const text = await catalogJson(env);
  if (env.CATALOG) {
    await env.CATALOG.put(SNAPSHOT, text);
    await env.DB.prepare(`INSERT INTO meta (key, value) VALUES ('catalog_saved_at', ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value`)
      .bind(new Date().toISOString())
      .run();
  }
  return text;
}

/**
 * After a player adds games: save the catalogue unless it was saved in the last two minutes (KV allows 1,000 writes
 * a day on the free plan). The player's own page shows the new games straight away from the API's answer, and the
 * fetcher's next run saves whatever was skipped.
 */
export async function saveCatalogSoon(env: Env) {
  const last = (await env.DB.prepare(`SELECT value FROM meta WHERE key = 'catalog_saved_at'`).first<{ value: string }>())?.value;
  if (last && Date.now() - Date.parse(last) < 120_000) return;
  await saveCatalog(env);
}

export async function catalog(env: Env) {
  // The catalogue changes about once an hour; browsers may reuse this for a minute.
  const headers = { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'public, max-age=60' };
  // Streamed straight from KV; the first visit after a deploy to a fresh namespace builds it.
  const stored = env.CATALOG ? await env.CATALOG.get(SNAPSHOT, { type: 'stream' }) : null;
  return new Response(stored ?? (await saveCatalog(env)), { headers });
}

export async function history(env: Env, slug: string) {
  const rows = await env.DB.prepare(
    `SELECT store, date, price FROM price_history WHERE game_slug = ? AND date >= date('now', '-400 days') ORDER BY store, date`,
  )
    .bind(slug)
    .all<PricePoint>();
  return json(rows.results, { headers: { 'Cache-Control': 'public, max-age=300' } });
}

// ---------- the signed-in person ----------

export async function me(req: Request, env: Env) {
  return json(await meBody(req, env));
}

async function meBody(req: Request, env: Env): Promise<Me> {
  const session = await currentUser(req, env);
  const user = session ? { id: session.id, name: session.name, avatar: session.avatar } : null;
  const body: Me = { user, termsVersion: session?.termsVersion ?? null, wishlist: {}, freeAlerts: false, readAlerts: [], moderator: isModerator(env, session?.sub), votes: [] };
  if (!user) return body;
  const [wish, prefs, reads, votes] = await env.DB.batch([
    env.DB.prepare('SELECT game_slug, target, alerts, added_at FROM wishlist WHERE user_id = ?').bind(user.id),
    env.DB.prepare('SELECT free_alerts FROM users WHERE id = ?').bind(user.id),
    env.DB.prepare('SELECT alert_id FROM alert_reads WHERE user_id = ? ORDER BY rowid DESC LIMIT 500').bind(user.id),
    myVotes(env, user.id),
  ]);
  for (const w of wish.results as { game_slug: string; target: number | null; alerts: number; added_at: string }[]) {
    body.wishlist[w.game_slug] = { target: w.target, alerts: !!w.alerts, addedAt: w.added_at.replace(' ', 'T') + 'Z' };
  }
  body.freeAlerts = !!(prefs.results[0] as { free_alerts: number } | undefined)?.free_alerts;
  body.readAlerts = (reads.results as { alert_id: string }[]).map((r) => r.alert_id);
  body.votes = (votes.results as { slug: string }[]).map((r) => r.slug);
  return body;
}

async function assertGame(env: Env, slug: string) {
  const g = await env.DB.prepare('SELECT 1 AS ok FROM games WHERE slug = ?').bind(slug).first();
  if (!g) throw new HttpError(404, 'We do not track that game.');
}

export async function putWish(req: Request, env: Env, slug: string) {
  assertSameOrigin(req, env);
  const user = await requireUser(req, env);
  await assertGame(env, slug);
  const body = await readJson<{ target?: number | null; alerts?: boolean }>(req);
  if (body.target != null && (!Number.isInteger(body.target) || body.target <= 0 || body.target > LIMITS.targetMax)) {
    throw new HttpError(400, `Target price must be a whole number of rupees between 1 and ${LIMITS.targetMax}.`);
  }
  await env.DB.prepare(
    `INSERT INTO wishlist (user_id, game_slug, target, alerts) VALUES (?1, ?2, ?3, ?4)
     ON CONFLICT (user_id, game_slug) DO UPDATE SET
       target = CASE WHEN ?5 THEN excluded.target ELSE wishlist.target END,
       alerts = CASE WHEN ?6 THEN excluded.alerts ELSE wishlist.alerts END`,
  )
    .bind(user.id, slug, body.target ?? null, body.alerts === false ? 0 : 1, 'target' in body ? 1 : 0, 'alerts' in body ? 1 : 0)
    .run();
  return me(req, env);
}

export async function deleteWish(req: Request, env: Env, slug: string) {
  assertSameOrigin(req, env);
  const user = await requireUser(req, env);
  await env.DB.prepare('DELETE FROM wishlist WHERE user_id = ? AND game_slug = ?').bind(user.id, slug).run();
  return me(req, env);
}

export async function putPrefs(req: Request, env: Env) {
  assertSameOrigin(req, env);
  const user = await requireUser(req, env);
  const { freeAlerts } = await readJson<{ freeAlerts?: boolean }>(req);
  if (typeof freeAlerts !== 'boolean') throw new HttpError(400, 'freeAlerts must be true or false.');
  await env.DB.prepare('UPDATE users SET free_alerts = ? WHERE id = ?').bind(freeAlerts ? 1 : 0, user.id).run();
  return me(req, env);
}

export async function readAlerts(req: Request, env: Env) {
  assertSameOrigin(req, env);
  const user = await requireUser(req, env);
  const { ids } = await readJson<{ ids?: string[] }>(req);
  if (!Array.isArray(ids) || ids.length > 100 || ids.some((i) => typeof i !== 'string' || i.length > 200)) {
    throw new HttpError(400, 'Send up to 100 alert ids.');
  }
  if (ids.length) {
    await env.DB.batch(ids.map((id) => env.DB.prepare('INSERT OR IGNORE INTO alert_reads (user_id, alert_id) VALUES (?, ?)').bind(user.id, id)));
  }
  return me(req, env);
}

// ---------- reviews and comments ----------

const userOf = (r: Record<string, unknown>) => ({ id: r.user_id as number, name: r.name as string, avatar: (r.avatar as string) ?? null });
const at = (s: string) => s.replace(' ', 'T') + 'Z';

export async function listReviews(env: Env, slug: string) {
  const rows = await env.DB.prepare(
    `SELECT r.id, r.user_id, u.name, u.avatar, r.recommended, r.hours, r.text, r.created_at
     FROM reviews r JOIN users u ON u.id = r.user_id
     WHERE r.game_slug = ? AND (r.approved = 1 OR (SELECT COUNT(*) FROM reports p WHERE p.kind = 'review' AND p.target_id = r.id) < ?)
     ORDER BY r.created_at DESC LIMIT 200`,
  )
    .bind(slug, REPORTS_TO_HIDE)
    .all<Record<string, unknown>>();
  const list: Review[] = rows.results.map((r) => ({
    id: r.id as number,
    user: userOf(r),
    recommended: !!r.recommended,
    hours: (r.hours as number) ?? null,
    text: r.text as string,
    at: at(r.created_at as string),
  }));
  return json(list);
}

export async function postReview(req: Request, env: Env, slug: string) {
  assertSameOrigin(req, env);
  const user = await requireUser(req, env);
  await assertGame(env, slug);
  const b = await readJson<{ recommended?: boolean; hours?: number | null; text?: string; honest?: boolean }>(req);
  const text = (b.text ?? '').trim();
  if (b.honest !== true) throw new HttpError(400, 'Confirm that you played the game and this is your own honest opinion.');
  if (typeof b.recommended !== 'boolean') throw new HttpError(400, 'Choose whether you recommend it.');
  if (text.length < LIMITS.reviewMin || text.length > LIMITS.reviewMax) {
    throw new HttpError(400, `Reviews are ${LIMITS.reviewMin} to ${LIMITS.reviewMax} characters.`);
  }
  const hours = b.hours == null ? null : Number(b.hours);
  if (hours !== null && (!Number.isFinite(hours) || hours < 0 || hours > 100000)) throw new HttpError(400, 'Hours played must be a number from 0 to 100,000.');
  // One review per person per game: posting again replaces it.
  await env.DB.prepare(
    `INSERT INTO reviews (game_slug, user_id, recommended, hours, text) VALUES (?, ?, ?, ?, ?)
     ON CONFLICT (game_slug, user_id) DO UPDATE SET recommended = excluded.recommended, hours = excluded.hours, text = excluded.text, created_at = datetime('now'), approved = 0`,
  )
    .bind(slug, user.id, b.recommended ? 1 : 0, hours, text)
    .run();
  return listReviews(env, slug);
}

export async function listComments(env: Env, slug: string) {
  const rows = await env.DB.prepare(
    `SELECT c.id, c.parent_id, c.user_id, u.name, u.avatar, c.text, c.created_at
     FROM comments c JOIN users u ON u.id = c.user_id
     WHERE c.game_slug = ? AND (c.approved = 1 OR (SELECT COUNT(*) FROM reports p WHERE p.kind = 'comment' AND p.target_id = c.id) < ?)
     ORDER BY c.created_at LIMIT 1000`,
  )
    .bind(slug, REPORTS_TO_HIDE)
    .all<Record<string, unknown>>();
  const top: Comment[] = [];
  const byId = new Map<number, Comment>();
  for (const r of rows.results) {
    const deleted = r.text === '';
    const c: Comment = { id: r.id as number, user: deleted ? null : userOf(r), deleted, text: r.text as string, at: at(r.created_at as string), replies: [] };
    byId.set(c.id, c);
    if (r.parent_id == null) top.unshift(c); // newest thread first
    else byId.get(r.parent_id as number)?.replies.push(c); // replies oldest first
  }
  return json(top);
}

export async function postComment(req: Request, env: Env, slug: string) {
  assertSameOrigin(req, env);
  const user = await requireUser(req, env);
  await assertGame(env, slug);
  const b = await readJson<{ text?: string; parentId?: number | null }>(req);
  const text = (b.text ?? '').trim();
  if (!text || text.length > LIMITS.commentMax) throw new HttpError(400, `Comments are 1 to ${LIMITS.commentMax} characters.`);
  if (b.parentId != null) {
    const parent = await env.DB.prepare('SELECT parent_id FROM comments WHERE id = ? AND game_slug = ?').bind(b.parentId, slug).first<{ parent_id: number | null }>();
    if (!parent) throw new HttpError(400, 'That comment no longer exists.');
    if (parent.parent_id != null) throw new HttpError(400, 'Reply to the first comment in the thread.');
  }
  const recent = await env.DB.prepare(`SELECT COUNT(*) AS n FROM comments WHERE user_id = ? AND created_at > datetime('now', '-10 minutes')`).bind(user.id).first<{ n: number }>();
  if ((recent?.n ?? 0) >= 10) throw new HttpError(429, 'You are commenting very fast. Wait a few minutes and try again.');
  await env.DB.prepare('INSERT INTO comments (game_slug, user_id, parent_id, text) VALUES (?, ?, ?, ?)').bind(slug, user.id, b.parentId ?? null, text).run();
  return listComments(env, slug);
}

// ---------- upvotes (Hot deals) ----------

const VOTES_PER_HOUR = 60;

/** The best live price (as the catalogue shows it) for the game in `col`. */
const bestPrice = (col: string) =>
  `(SELECT MIN(${priceNow('o')}) FROM offers o WHERE o.game_slug = ${col} AND ${offerListed('o')})`;

/**
 * A vote counts for 24 hours, and only while the deal lasts: once the best price is more than 5% above what it was
 * when the player voted (the sale ended), it stops counting. The 5% lets GOG's dollar prices move with the exchange rate.
 */
const COUNTS = `v.voted_at > datetime('now', '-1 day') AND ${bestPrice('v.game_slug')} * 100 <= v.price * 105`;

const countsQuery = (env: Env) =>
  env.DB.prepare(`SELECT v.game_slug AS slug, COUNT(*) AS n FROM votes v WHERE ${COUNTS} GROUP BY v.game_slug ORDER BY n DESC LIMIT 500`);
const myVotes = (env: Env, userId: number) => env.DB.prepare(`SELECT v.game_slug AS slug FROM votes v WHERE v.user_id = ? AND ${COUNTS}`).bind(userId);
const countsOf = (rows: { slug: string; n: number }[]) => Object.fromEntries(rows.map((r) => [r.slug, r.n]));

/** Every visitor asks for the counts, so Cloudflare's edge keeps them for 30 seconds; a vote clears its own location's copy. */
const votesCache = (env: Env) => ({ cache: (caches as unknown as { default: Cache }).default, key: new Request(new URL('/api/votes', env.APP_URL)) });

export async function votes(env: Env) {
  const { cache, key } = votesCache(env);
  const hit = await cache.match(key);
  if (hit) return json(await hit.json()); // browsers don't keep it, so a voter's reload shows their own vote
  const body = { counts: countsOf((await countsQuery(env).all<{ slug: string; n: number }>()).results) };
  await cache.put(key, json(body, { headers: { 'Cache-Control': 'public, max-age=30' } }));
  return json(body);
}

async function voteState(env: Env, userId: number) {
  const [counts, mine] = await env.DB.batch<{ slug: string; n: number }>([countsQuery(env), myVotes(env, userId)]);
  await votesCache(env).cache.delete(votesCache(env).key);
  const body: VoteState = { counts: countsOf(counts.results), mine: mine.results.map((r) => r.slug) };
  return json(body);
}

/** Upvote a game's deal. Voting again (after the old vote stopped counting) starts its 24 hours over at today's price. */
export async function upvote(req: Request, env: Env, slug: string) {
  assertSameOrigin(req, env);
  const user = await requireUser(req, env);
  const [best, recent] = await env.DB.batch<{ v: number | null }>([
    env.DB.prepare(`SELECT ${bestPrice('?1')} AS v`).bind(slug),
    env.DB.prepare(`SELECT COUNT(*) AS v FROM votes WHERE user_id = ? AND voted_at > datetime('now', '-1 hour')`).bind(user.id),
  ]);
  const price = best.results[0]?.v;
  if (price == null) throw new HttpError(404, 'We have no price for that game to vote on.');
  if ((recent.results[0]?.v ?? 0) >= VOTES_PER_HOUR) throw new HttpError(429, 'You’ve upvoted a lot in the last hour. Try again a bit later.');
  await env.DB.prepare(
    `INSERT INTO votes (user_id, game_slug, price) VALUES (?, ?, ?)
     ON CONFLICT (user_id, game_slug) DO UPDATE SET price = excluded.price, voted_at = datetime('now')`,
  )
    .bind(user.id, slug, price)
    .run();
  return voteState(env, user.id);
}

export async function unvote(req: Request, env: Env, slug: string) {
  assertSameOrigin(req, env);
  const user = await requireUser(req, env);
  await env.DB.prepare('DELETE FROM votes WHERE user_id = ? AND game_slug = ?').bind(user.id, slug).run();
  return voteState(env, user.id);
}

/** Votes older than 30 days count for nothing; the fetcher's discovery run clears them out. */
export async function pruneVotes(env: Env) {
  await env.DB.prepare(`DELETE FROM votes WHERE voted_at < datetime('now', '-30 days')`).run();
}

// ---------- tracking any Steam game ----------

const TRACKS_PER_DAY = 20;

/** Steam's India store search, with the games we already track marked by their slug. */
export async function searchSteam(req: Request, env: Env) {
  const q = (new URL(req.url).searchParams.get('q') ?? '').trim().toLowerCase();
  if (q.length < 3 || q.length > 80) throw new HttpError(400, 'Search for 3 to 80 characters.');
  // Cache Steam's answer at Cloudflare's edge for an hour, so popular searches don't all reach Steam.
  const cacheKey = new Request(`https://steam-search.cache/${encodeURIComponent(q)}`);
  const cache = (caches as unknown as { default: Cache }).default;
  let hits: Awaited<ReturnType<typeof steamSearch>>;
  const cached = await cache.match(cacheKey);
  if (cached) hits = await cached.json();
  else {
    try {
      hits = await steamSearch(q);
    } catch {
      throw new HttpError(502, 'Steam search isn’t answering right now. Try again in a minute.');
    }
    await cache.put(cacheKey, new Response(JSON.stringify(hits), { headers: { 'Cache-Control': 'public, max-age=3600' } }));
  }
  const ids = hits.map((h) => h.appId);
  const tracked = ids.length
    ? (await env.DB.prepare(`SELECT slug, steam_app_id AS id FROM games WHERE steam_app_id IN (${ids.map(() => '?').join(',')})`).bind(...ids).all<{ slug: string; id: number }>()).results
    : [];
  const slugBy = new Map(tracked.map((t) => [t.id, t.slug]));
  return json(
    hits.map((h) => ({ ...h, slug: slugBy.get(h.appId) ?? null })),
    { headers: { 'Cache-Control': 'public, max-age=3600' } },
  );
}

/** Adds a Steam game to the catalogue and prices it now. Signed-in players only, 20 a day each. */
export async function trackGame(req: Request, env: Env) {
  assertSameOrigin(req, env);
  const user = await requireUser(req, env);
  const { appId } = await readJson<{ appId?: number }>(req);
  if (!Number.isInteger(appId) || appId! <= 0) throw new HttpError(400, 'Send the Steam app id as a number.');

  const existing = await env.DB.prepare('SELECT slug FROM games WHERE steam_app_id = ?').bind(appId).first<{ slug: string }>();
  if (existing) return json({ slug: existing.slug });

  const added = await env.DB.prepare(`SELECT COUNT(*) AS n FROM games WHERE added_by = ? AND added_at > datetime('now', '-1 day')`).bind(user.id).first<{ n: number }>();
  if ((added?.n ?? 0) >= TRACKS_PER_DAY) throw new HttpError(429, `You can add ${TRACKS_PER_DAY} games a day. Try again tomorrow.`);

  const d = await steamDetails(appId!);
  if (!d) throw new HttpError(404, 'Steam has no game with that id.');
  if (d.type !== 'game') {
    const kind = ({ music: 'a soundtrack', dlc: 'DLC', demo: 'a demo', video: 'a video', mod: 'a mod' } as Record<string, string>)[d.type] ?? `a ${d.type}`;
    throw new HttpError(400, `That's ${kind} on Steam, not a game. Search for the game itself.`);
  }
  if (!d.price) throw new HttpError(400, "It's free to play or not sold in India, so there's no price to track.");

  const steamPrice = {
    price: Math.round(d.price.final / 100),
    base: Math.round(d.price.initial / 100),
    currency: 'INR',
    priceMinor: d.price.final,
    baseMinor: d.price.initial,
    url: `https://store.steampowered.com/app/${appId}/`,
  };
  // Already tracked from Epic under the same title: link it rather than add a second copy.
  const sameTitle = (await titlesWithoutSteam(env)).get(normalizeTitle(d.title));
  if (sameTitle) {
    await env.DB.batch([linkSteam(env, sameTitle, appId!), ...priceStatements(env, sameTitle, 'steam', steamPrice)]);
    return tracked(env, sameTitle);
  }

  let slug = slugify(d.title);
  if (await env.DB.prepare('SELECT 1 FROM games WHERE slug = ?').bind(slug).first()) slug = `${slug}-${appId}`;
  await env.DB.batch([
    env.DB.prepare(
      `INSERT INTO games (slug, steam_app_id, title, developer, year, genres, image, details_at, steam_checked_at, added_by)
       VALUES (?, ?, ?, ?, ?, ?, ?, datetime('now'), datetime('now'), ?)`,
    ).bind(slug, appId, d.title, d.developer, d.year, JSON.stringify(d.genres), d.image, user.id),
    ...priceStatements(env, slug, 'steam', steamPrice),
  ]);
  return tracked(env, slug, 201);
}

/** The game as the catalogue shows it, so the page can add it without reloading the whole catalogue. */
async function tracked(env: Env, slug: string, status = 200) {
  await saveCatalogSoon(env);
  const game = (await buildCatalog(env, [slug])).games[0] ?? null;
  return json({ slug, game }, { status });
}

// ---------- importing a Steam wishlist ----------

const IMPORT_EVERY_MINUTES = 10;
const IMPORT_NEW_MAX = 200; // games we don't track yet, added per import (two store-browse requests, four price requests)
const IMPORT_CONSIDER = 1000; // the top of the player's own ranking; some wishlists run to tens of thousands

/** Adds the games on a public Steam wishlist to the player's wishlist, tracking and pricing any we don't have yet. */
export async function importSteamWishlist(req: Request, env: Env) {
  assertSameOrigin(req, env);
  const user = await requireUser(req, env);
  const { profile } = await readJson<{ profile?: string }>(req);
  const who = typeof profile === 'string' ? parseSteamProfile(profile) : null;
  if (!who) throw new HttpError(400, PROFILE_HELP);

  const last = (await env.DB.prepare('SELECT steam_import_at AS at FROM users WHERE id = ?').bind(user.id).first<{ at: string | null }>())?.at;
  const wait = last ? IMPORT_EVERY_MINUTES - Math.floor((Date.now() - Date.parse(last.replace(' ', 'T') + 'Z')) / 60000) : 0;
  if (wait > 0) throw new HttpError(429, `You imported a few minutes ago. Try again in ${wait} ${wait === 1 ? 'minute' : 'minutes'}.`);
  await env.DB.prepare(`UPDATE users SET steam_import_at = datetime('now') WHERE id = ?`).bind(user.id).run();

  let appIds: number[];
  try {
    const steamId = 'id' in who ? who.id : await steamVanityId(who.name);
    if (!steamId) throw new HttpError(404, `There's no Steam profile at steamcommunity.com/id/${'name' in who ? who.name : ''}. Check the link.`);
    appIds = await steamWishlist(steamId);
  } catch (e) {
    if (e instanceof HttpError) throw e;
    throw new HttpError(502, 'Steam isn’t answering right now. Try again in a minute.');
  }
  if (appIds.length === 0) {
    throw new HttpError(400, 'That wishlist is empty or private. In Steam, open your profile’s Privacy Settings, set “Game details” to Public, then try again.');
  }
  const onSteam = appIds.length;
  appIds = appIds.slice(0, IMPORT_CONSIDER);

  const known = new Map(
    (
      await env.DB.prepare('SELECT slug, steam_app_id AS id FROM games WHERE steam_app_id IN (SELECT value FROM json_each(?))')
        .bind(JSON.stringify(appIds))
        .all<{ slug: string; id: number }>()
    ).results.map((r) => [r.id, r.slug]),
  );
  const unknown = appIds.filter((id) => !known.has(id));
  const tryNow = unknown.slice(0, IMPORT_NEW_MAX);

  // New games: details from Steam, then a price; only games Steam sells in India are added.
  let items: SteamItem[] = [];
  try {
    for (let i = 0; i < tryNow.length; i += 100) items.push(...(await steamItems(tryNow.slice(i, i + 100), TAG_NAMES)));
  } catch {
    throw new HttpError(502, 'Steam isn’t answering right now. Try again in a minute.');
  }
  const notGames = tryNow.length - items.filter((i) => i.isGame && !i.free).length;
  items = items.filter((i) => i.isGame && !i.free);
  const prices = new Map<number, { price: number; base: number }>();
  for (let i = 0; i < items.length; i += 50) {
    for (const p of await steamPrices(items.slice(i, i + 50).map((x) => x.appId))) prices.set(p.appId, p);
  }
  const sold = items.filter((i) => prices.has(i.appId));

  // Slugs: same as the fetcher's, with the app id added when the title's slug is taken.
  const wanted = sold.map((i) => slugify(i.title));
  const taken = new Set(
    (await env.DB.prepare('SELECT slug FROM games WHERE slug IN (SELECT value FROM json_each(?))').bind(JSON.stringify(wanted)).all<{ slug: string }>()).results.map(
      (r) => r.slug,
    ),
  );
  const unlinked = await titlesWithoutSteam(env);
  const stmts: D1PreparedStatement[] = [];
  const added: string[] = [];
  for (const [n, i] of sold.entries()) {
    const p = prices.get(i.appId)!;
    const epicOnly = unlinked.get(normalizeTitle(i.title));
    const slug = epicOnly ?? (taken.has(wanted[n]) || added.includes(wanted[n]) ? `${wanted[n]}-${i.appId}` : wanted[n]);
    stmts.push(epicOnly ? linkSteam(env, slug, i.appId) : insertSteamItem(env, i, { addedBy: user.id, slug })!);
    stmts.push(
      ...priceStatements(env, slug, 'steam', {
        price: Math.round(p.price / 100),
        base: Math.round(p.base / 100),
        currency: 'INR',
        priceMinor: p.price,
        baseMinor: p.base,
        url: `https://store.steampowered.com/app/${i.appId}/`,
      }),
    );
    stmts.push(env.DB.prepare(`UPDATE games SET steam_checked_at = datetime('now') WHERE slug = ?`).bind(slug));
    added.push(slug);
  }

  // Everything goes on the wishlist with alerts on and no target; games already there are left as they are.
  const onList = [...known.values(), ...added];
  const wishStart = stmts.length;
  for (const slug of onList) {
    stmts.push(env.DB.prepare('INSERT INTO wishlist (user_id, game_slug, target, alerts) VALUES (?, ?, NULL, 1) ON CONFLICT DO NOTHING').bind(user.id, slug));
  }
  let newOnWishlist = 0;
  for (let i = 0; i < stmts.length; i += 90) {
    const results = await env.DB.batch(stmts.slice(i, i + 90));
    results.forEach((r, j) => {
      if (i + j >= wishStart) newOnWishlist += r.meta.changes ?? 0;
    });
  }

  if (added.length) await saveCatalogSoon(env);
  const body: SteamImport = {
    onSteam,
    considered: appIds.length,
    added: newOnWishlist,
    alreadyThere: onList.length - newOnWishlist,
    newGames: added.length,
    notSold: items.length - sold.length,
    notGames,
    later: unknown.length - tryNow.length,
    games: added.length ? (await buildCatalog(env, added)).games : [],
    me: await meBody(req, env),
  };
  return json(body);
}

// ---------- deleting what you posted, and your account ----------

export async function deleteReview(req: Request, env: Env, slug: string) {
  assertSameOrigin(req, env);
  const user = await requireUser(req, env);
  await env.DB.prepare('DELETE FROM reviews WHERE game_slug = ? AND user_id = ?').bind(slug, user.id).run();
  return listReviews(env, slug);
}

export async function deleteComment(req: Request, env: Env, id: number) {
  assertSameOrigin(req, env);
  const user = await requireUser(req, env);
  const c = await env.DB.prepare('SELECT game_slug, user_id, (SELECT COUNT(*) FROM comments r WHERE r.parent_id = c.id) AS replies FROM comments c WHERE id = ?')
    .bind(id)
    .first<{ game_slug: string; user_id: number; replies: number }>();
  if (!c || c.user_id !== user.id) throw new HttpError(404, 'That comment is not yours or no longer exists.');
  // A comment with replies is blanked so the replies keep their thread; otherwise it goes entirely.
  if (c.replies > 0) await env.DB.prepare(`UPDATE comments SET text = '' WHERE id = ?`).bind(id).run();
  else await env.DB.prepare('DELETE FROM comments WHERE id = ?').bind(id).run();
  return listComments(env, c.game_slug);
}

/**
 * Deletes the account: wishlist, alerts, reviews, sessions and comments go. Comments other people
 * replied to are blanked instead, and the account row keeps no name, email, picture or Google id.
 */
export async function deleteAccount(req: Request, env: Env) {
  assertSameOrigin(req, env);
  // Withdrawing consent must never require giving it first.
  const user = await currentUser(req, env);
  if (!user) throw new HttpError(401, 'Sign in to do that.');
  await env.DB.batch([
    env.DB.prepare(`UPDATE comments SET text = '' WHERE user_id = ?1 AND id IN (SELECT parent_id FROM comments WHERE parent_id IS NOT NULL)`).bind(user.id),
    env.DB.prepare(`DELETE FROM comments WHERE user_id = ? AND text != ''`).bind(user.id),
    env.DB.prepare('DELETE FROM reviews WHERE user_id = ?').bind(user.id),
    env.DB.prepare('DELETE FROM wishlist WHERE user_id = ?').bind(user.id),
    env.DB.prepare('DELETE FROM votes WHERE user_id = ?').bind(user.id),
    env.DB.prepare('DELETE FROM alert_reads WHERE user_id = ?').bind(user.id),
    env.DB.prepare('DELETE FROM reports WHERE user_id = ?').bind(user.id),
    env.DB.prepare('DELETE FROM sessions WHERE user_id = ?').bind(user.id),
    env.DB.prepare('UPDATE games SET added_by = NULL WHERE added_by = ?').bind(user.id),
    env.DB.prepare(
      `UPDATE users SET name = 'Deleted player', email = NULL, avatar = NULL, google_sub = NULL, free_alerts = 0, terms_version = NULL, consented_at = NULL WHERE id = ?`,
    ).bind(user.id),
  ]);
  return new Response(null, { status: 204, headers: { 'Set-Cookie': `sid=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0${env.APP_URL.startsWith('https') ? '; Secure' : ''}` } });
}

// ---------- consent, your data, reports ----------

/** The player agrees to the current Terms of Service and Privacy Policy. */
export async function consent(req: Request, env: Env) {
  assertSameOrigin(req, env);
  const user = await currentUser(req, env);
  if (!user) throw new HttpError(401, 'Sign in to do that.');
  await recordConsent(env, user.id);
  return me(req, env);
}

/** Everything we hold about the signed-in player, as a JSON download (DPDP Act right to access). */
export async function exportMine(req: Request, env: Env) {
  const user = await currentUser(req, env);
  if (!user) throw new HttpError(401, 'Sign in to do that.');
  const [profile, wishlist, reviews, comments, reports, reads, added, upvotes] = await env.DB.batch([
    env.DB.prepare('SELECT name, avatar, google_sub AS googleAccountId, free_alerts, terms_version, consented_at, created_at FROM users WHERE id = ?').bind(user.id),
    env.DB.prepare('SELECT game_slug, target, alerts, added_at FROM wishlist WHERE user_id = ?').bind(user.id),
    env.DB.prepare('SELECT game_slug, recommended, hours, text, created_at FROM reviews WHERE user_id = ?').bind(user.id),
    env.DB.prepare(`SELECT game_slug, parent_id, text, created_at FROM comments WHERE user_id = ? AND text != ''`).bind(user.id),
    env.DB.prepare('SELECT kind, target_id, reason, created_at FROM reports WHERE user_id = ?').bind(user.id),
    env.DB.prepare('SELECT alert_id FROM alert_reads WHERE user_id = ?').bind(user.id),
    env.DB.prepare('SELECT slug, title, added_at FROM games WHERE added_by = ?').bind(user.id),
    env.DB.prepare('SELECT game_slug, price, voted_at FROM votes WHERE user_id = ?').bind(user.id),
  ]);
  const body = {
    exportedAt: new Date().toISOString(),
    profile: profile.results[0],
    wishlist: wishlist.results,
    reviews: reviews.results,
    comments: comments.results,
    reports: reports.results,
    readAlerts: reads.results,
    gamesYouAdded: added.results,
    upvotes: upvotes.results,
  };
  return new Response(JSON.stringify(body, null, 2), {
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Content-Disposition': 'attachment; filename="inrcade-my-data.json"',
      'Cache-Control': 'no-store',
    },
  });
}

/** Flag a review or comment as fake, spam or abusive. Enough reports from different players hide it. */
export async function report(req: Request, env: Env) {
  assertSameOrigin(req, env);
  const user = await requireUser(req, env);
  const b = await readJson<{ kind?: string; id?: number; reason?: string }>(req);
  if (b.kind !== 'review' && b.kind !== 'comment') throw new HttpError(400, 'Report a review or a comment.');
  if (!Number.isInteger(b.id)) throw new HttpError(400, 'Which one?');
  if (!['fake', 'spam', 'abuse', 'other'].includes(b.reason ?? '')) throw new HttpError(400, 'Choose a reason.');
  const table = b.kind === 'review' ? 'reviews' : 'comments';
  const target = await env.DB.prepare(`SELECT user_id FROM ${table} WHERE id = ?`).bind(b.id).first<{ user_id: number }>();
  if (!target) throw new HttpError(404, 'That no longer exists.');
  if (target.user_id === user.id) throw new HttpError(400, 'You can delete your own post instead of reporting it.');
  await env.DB.prepare('INSERT OR IGNORE INTO reports (kind, target_id, user_id, reason) VALUES (?, ?, ?, ?)').bind(b.kind, b.id, user.id, b.reason).run();
  return json({ ok: true });
}
