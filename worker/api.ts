import { LIMITS, type Catalog, type Comment, type Game, type Giveaway, type Me, type Offer, type PricePoint, type Review, type StoreId } from '../shared/types';
import { REPORTS_TO_HIDE } from '../shared/policy';
import { currentUser, recordConsent, requireUser } from './auth';
import { normalizeTitle, steamDetails, steamSearch } from './fetchers/sources';
import { assertSameOrigin, HttpError, json, readJson, type Env } from './http';
import { isModerator } from './moderation';
import { linkSteam, priceStatements, slugify, titlesWithoutSteam } from './refresh';

// ---------- catalogue (public) ----------

interface GameRow { slug: string; steam_app_id: number | null; title: string; developer: string | null; year: number | null; genres: string; image: string | null; gog_checked_at: string | null; ms_checked_at: string | null; steam_checked_at: string | null; home_store: StoreId; steam_up: number | null; steam_down: number | null; game_pass: number }
interface OfferRow { game_slug: string; store: StoreId; price: number; base: number; currency: 'INR' | 'USD'; price_minor: number | null; url: string; ends_at: string | null; updated_at: string }

export async function catalog(env: Env) {
  const [games, offers, lows, firsts, giveaways, meta] = await env.DB.batch([
    env.DB.prepare('SELECT slug, steam_app_id, title, developer, year, genres, image, gog_checked_at, ms_checked_at, steam_checked_at, home_store, steam_up, steam_down, game_pass FROM games'),
    // Epic prices come from a rotating feed; one not seen for 10 days may have changed, so it is left out.
    env.DB.prepare(
      `SELECT game_slug, store, price, base, currency, price_minor, url, ends_at, updated_at FROM offers
       WHERE store != 'epic' OR updated_at > datetime('now', '-10 days')`,
    ),
    // Lowest home-store price in the last year, and the first day it was seen at that price.
    env.DB.prepare(
      `WITH home AS (
         SELECT h.game_slug, h.date, h.price FROM price_history h JOIN games g ON g.slug = h.game_slug AND h.store = g.home_store
         WHERE h.date >= date('now', '-365 days'))
       SELECT home.game_slug, home.price, MIN(home.date) AS date FROM home
       JOIN (SELECT game_slug, MIN(price) AS p FROM home GROUP BY game_slug) m ON m.game_slug = home.game_slug AND m.p = home.price
       GROUP BY home.game_slug`,
    ),
    env.DB.prepare(
      `SELECT h.game_slug, MIN(h.date) AS first FROM price_history h JOIN games g ON g.slug = h.game_slug AND h.store = g.home_store GROUP BY h.game_slug`,
    ),
    env.DB.prepare(`SELECT id, store, title, game_slug, image, url, worth, starts_at, ends_at FROM giveaways WHERE ends_at > ? ORDER BY starts_at`).bind(
      new Date(Date.now() - 30 * 86400000).toISOString(),
    ),
    env.DB.prepare(`SELECT key, value FROM meta WHERE key IN ('refreshed_at', 'usd_inr')`),
  ]);

  const offersBy = new Map<string, Offer[]>();
  for (const o of offers.results as unknown as OfferRow[]) {
    const list = offersBy.get(o.game_slug) ?? [];
    list.push({
      store: o.store,
      price: o.price,
      base: o.base,
      currency: o.currency,
      priceMinor: o.price_minor,
      url: o.url,
      // A discount that has already ended is not a discount any more.
      endsAt: o.ends_at && o.ends_at > new Date().toISOString() ? o.ends_at : null,
      checkedAt: o.updated_at,
    });
    offersBy.set(o.game_slug, list);
  }
  const lowBy = new Map((lows.results as { game_slug: string; price: number; date: string }[]).map((l) => [l.game_slug, { price: l.price, date: l.date }]));
  const firstBy = new Map((firsts.results as { game_slug: string; first: string }[]).map((f) => [f.game_slug, f.first]));
  const m = new Map((meta.results as { key: string; value: string }[]).map((r) => [r.key, r.value]));

  const list: Game[] = [];
  for (const g of games.results as unknown as GameRow[]) {
    const gameOffers = (offersBy.get(g.slug) ?? []).sort((a, b) => a.price - b.price);
    if (gameOffers.length === 0) continue; // not priced yet
    const home = gameOffers.find((o) => o.store === g.home_store);
    list.push({
      slug: g.slug,
      appId: g.steam_app_id,
      title: g.title,
      developer: g.developer,
      year: g.year,
      genres: JSON.parse(g.genres) as string[],
      image: g.image,
      homeStore: g.home_store,
      base: home?.base ?? gameOffers[0].base,
      offers: gameOffers,
      low: lowBy.get(g.slug) ?? null,
      trackedSince: firstBy.get(g.slug) ?? null,
      gogChecked: g.gog_checked_at != null,
      msChecked: g.ms_checked_at != null,
      steamChecked: g.steam_app_id != null || g.steam_checked_at != null,
      rating: g.steam_up != null && g.steam_down != null ? { up: g.steam_up, down: g.steam_down } : null,
      gamePass: g.game_pass === 1,
    });
  }

  const body: Catalog = {
    updatedAt: m.get('refreshed_at') ?? null,
    usdInr: m.has('usd_inr') ? Number(m.get('usd_inr')) : null,
    games: list,
    giveaways: (giveaways.results as Record<string, string | number | null>[]).map(
      (r): Giveaway => ({
        id: r.id as string,
        store: r.store as StoreId,
        title: r.title as string,
        slug: (r.game_slug as string) ?? null,
        image: (r.image as string) ?? null,
        url: r.url as string,
        worth: (r.worth as number) ?? null,
        startsAt: r.starts_at as string,
        endsAt: r.ends_at as string,
      }),
    ),
  };
  // Prices change at most every 30 minutes; let browsers and Cloudflare's edge reuse this briefly.
  return json(body, { headers: { 'Cache-Control': 'public, max-age=60, s-maxage=120' } });
}

export async function history(env: Env, slug: string) {
  const rows = await env.DB.prepare(
    `SELECT h.date, h.price FROM price_history h JOIN games g ON g.slug = h.game_slug AND h.store = g.home_store
     WHERE h.game_slug = ? AND h.date >= date('now', '-400 days') ORDER BY h.date`,
  )
    .bind(slug)
    .all<PricePoint>();
  return json(rows.results, { headers: { 'Cache-Control': 'public, max-age=300' } });
}

// ---------- the signed-in person ----------

export async function me(req: Request, env: Env) {
  const session = await currentUser(req, env);
  const user = session ? { id: session.id, name: session.name, avatar: session.avatar } : null;
  const body: Me = { user, termsVersion: session?.termsVersion ?? null, wishlist: {}, freeAlerts: false, readAlerts: [], moderator: isModerator(env, session?.sub) };
  if (!user) return json(body);
  const [wish, prefs, reads] = await env.DB.batch([
    env.DB.prepare('SELECT game_slug, target, alerts, added_at FROM wishlist WHERE user_id = ?').bind(user.id),
    env.DB.prepare('SELECT free_alerts FROM users WHERE id = ?').bind(user.id),
    env.DB.prepare('SELECT alert_id FROM alert_reads WHERE user_id = ? ORDER BY rowid DESC LIMIT 500').bind(user.id),
  ]);
  for (const w of wish.results as { game_slug: string; target: number | null; alerts: number; added_at: string }[]) {
    body.wishlist[w.game_slug] = { target: w.target, alerts: !!w.alerts, addedAt: w.added_at.replace(' ', 'T') + 'Z' };
  }
  body.freeAlerts = !!(prefs.results[0] as { free_alerts: number } | undefined)?.free_alerts;
  body.readAlerts = (reads.results as { alert_id: string }[]).map((r) => r.alert_id);
  return json(body);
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
    return json({ slug: sameTitle });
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
  return json({ slug }, { status: 201 });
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
  const [profile, wishlist, reviews, comments, reports, reads, added] = await env.DB.batch([
    env.DB.prepare('SELECT name, avatar, google_sub AS googleAccountId, free_alerts, terms_version, consented_at, created_at FROM users WHERE id = ?').bind(user.id),
    env.DB.prepare('SELECT game_slug, target, alerts, added_at FROM wishlist WHERE user_id = ?').bind(user.id),
    env.DB.prepare('SELECT game_slug, recommended, hours, text, created_at FROM reviews WHERE user_id = ?').bind(user.id),
    env.DB.prepare(`SELECT game_slug, parent_id, text, created_at FROM comments WHERE user_id = ? AND text != ''`).bind(user.id),
    env.DB.prepare('SELECT kind, target_id, reason, created_at FROM reports WHERE user_id = ?').bind(user.id),
    env.DB.prepare('SELECT alert_id FROM alert_reads WHERE user_id = ?').bind(user.id),
    env.DB.prepare('SELECT slug, title, added_at FROM games WHERE added_by = ?').bind(user.id),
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
  };
  return new Response(JSON.stringify(body, null, 2), {
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Content-Disposition': 'attachment; filename="gaminginr-my-data.json"',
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
