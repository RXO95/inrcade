// The scheduled fetcher. The work is split across three cron schedules (wrangler.jsonc) so each run stays
// small for the Workers free plan: 50 outgoing requests and about 10 ms of CPU per run.
//   steam    every 30 min   Steam prices in batches; details, tags and ratings for 100 games
//   gog      every 30 min   a dozen GOG lookups (offset by 10 minutes)
//   microsoft every 30 min  a few Microsoft Store lookups (offset by 25 minutes), and the PC Game Pass list once a day
//   discover every 2 hours  exchange rate, new games from Steam's featured lists and India top sellers, Epic giveaways,
//                           and Steam lookups for games first seen on Epic
// Epic prices arrive separately from a GitHub Action (worker/ingest.ts).
import { TAG_NAMES } from '../shared/genres';
import { epicGiveaways, gamePassIds, gogLookup, msLookup, normalizeTitle, steamFeatured, steamItems, steamPrices, steamSearch, steamTopSellers, StoreError, usdToInr, type SteamItem } from './fetchers/sources';
import { nowIso, today, type Env } from './http';

const STEAM_BATCH = 50;
const STEAM_BATCHES_PER_RUN = 10; // up to 500 games a run
const GOG_PER_RUN = 12;
const MS_PER_RUN = 8; // two requests each
const STEAM_LINK_PER_RUN = 8;
const ITEMS_PER_RUN = 100; // one Steam store-browse request: details, tags and rating; each game is refreshed weekly
const GAME_PASS_MIN = 100; // a shorter list means the feed broke; keep yesterday's
const DISCOVER_MAX_GAMES = 4000; // stop adding new games past this many tracked games
const TOP_SELLER_PAGES = 4; // 100 games a page, each discover run
const TOP_SELLER_DEPTH = 3000; // how far down Steam's India top sellers to go before starting again from the top
const SKIP_MAX = 3000; // top sellers we looked at and won't track (free to play), remembered so they aren't fetched again

async function getMeta(env: Env, key: string) {
  return (await env.DB.prepare('SELECT value FROM meta WHERE key = ?').bind(key).first<{ value: string }>())?.value ?? null;
}
const setMeta = (env: Env, key: string, value: string) =>
  env.DB.prepare('INSERT INTO meta (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value').bind(key, value);

/** About how many games we track. The highest rowid reads one row; COUNT(*) reads every game, and D1 bills rows read. */
const trackedGames = async (env: Env) => (await env.DB.prepare('SELECT MAX(rowid) AS n FROM games').first<{ n: number | null }>())?.n ?? 0;

export const slugify = (t: string) =>
  normalizeTitle(t)
    .replace(/ /g, '-')
    .slice(0, 60) || 'game';

/** Writes an offer and, when the price moved, a history point for today. */
export function priceStatements(
  env: Env,
  slug: string,
  store: string,
  o: { price: number; base: number; currency: string; priceMinor: number; baseMinor: number; url: string; endsAt?: string | null },
) {
  const at = nowIso();
  return [
    env.DB.prepare(
      `INSERT INTO offers (game_slug, store, price, base, currency, price_minor, base_minor, url, ends_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT (game_slug, store) DO UPDATE SET price = excluded.price, base = excluded.base, currency = excluded.currency,
         price_minor = excluded.price_minor, base_minor = excluded.base_minor, url = excluded.url, ends_at = excluded.ends_at, updated_at = excluded.updated_at`,
    ).bind(slug, store, o.price, o.base, o.currency, o.priceMinor, o.baseMinor, o.url, o.endsAt ?? null, at),
    // Only record a point when the price differs from the last one recorded.
    env.DB.prepare(
      `INSERT INTO price_history (game_slug, store, date, price)
       SELECT ?1, ?2, ?3, ?4
       WHERE COALESCE((SELECT price FROM price_history WHERE game_slug = ?1 AND store = ?2 AND date < ?3 ORDER BY date DESC LIMIT 1), -1) != ?4
       ON CONFLICT (game_slug, store, date) DO UPDATE SET price = excluded.price`,
    ).bind(slug, store, today(), o.price),
    // A price that moved and moved back on the same day leaves no point for today.
    env.DB.prepare(
      `DELETE FROM price_history WHERE game_slug = ?1 AND store = ?2 AND date = ?3
       AND (SELECT price FROM price_history WHERE game_slug = ?1 AND store = ?2 AND date < ?3 ORDER BY date DESC LIMIT 1) = ?4`,
    ).bind(slug, store, today(), o.price),
    // The game's lowest home-store price in the last year and the first day at it, kept here so the catalogue never scans history.
    env.DB.prepare(
      `UPDATE games SET tracked_since = COALESCE(tracked_since, (SELECT MIN(date) FROM price_history WHERE game_slug = ?1 AND store = ?2)),
         low_price = l.price, low_date = l.date
       FROM (SELECT m.price, (SELECT MIN(date) FROM price_history WHERE game_slug = ?1 AND store = ?2 AND date >= date('now', '-365 days') AND price = m.price) AS date
             FROM (SELECT MIN(price) AS price FROM price_history WHERE game_slug = ?1 AND store = ?2 AND date >= date('now', '-365 days')) m) l
       WHERE games.slug = ?1 AND games.home_store = ?2
         AND (games.tracked_since IS NULL OR games.low_price IS NOT l.price OR games.low_date IS NOT l.date)`,
    ).bind(slug, store),
  ];
}

/** A game from Steam's store browse API, ready to insert; null for free-to-play games and anything that isn't a game. */
export function insertSteamItem(env: Env, i: SteamItem, extra: { addedBy?: number; slug?: string } = {}) {
  if (!i.isGame || i.free) return null;
  // Without a chosen slug, a taken one gets the app id on the end.
  return env.DB.prepare(
    `INSERT INTO games (slug, steam_app_id, title, developer, year, genres, tags, image, steam_up, steam_down, rating_at, details_at, added_by)
     VALUES (CASE WHEN ?12 IS NULL AND EXISTS (SELECT 1 FROM games WHERE slug = ?1) THEN ?1 || '-' || ?2 ELSE ?1 END, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10,
       datetime('now'), datetime('now'), ?11)
     ON CONFLICT DO NOTHING`,
  ).bind(
    extra.slug ?? slugify(i.title),
    i.appId,
    i.title,
    i.developer,
    i.year,
    JSON.stringify(i.tags.slice(0, 3)),
    JSON.stringify(i.tags),
    i.image,
    i.rating?.up ?? null,
    i.rating?.down ?? null,
    extra.addedBy ?? null,
    extra.slug ?? null,
  );
}

/** Games we track without a Steam app id (added from Epic's feed), by normalised title. */
export async function titlesWithoutSteam(env: Env) {
  const rows = (await env.DB.prepare('SELECT slug, title FROM games WHERE steam_app_id IS NULL').all<{ slug: string; title: string }>()).results;
  return new Map(rows.map((r) => [normalizeTitle(r.title), r.slug]));
}

/** The same game turned up on Steam: attach the app id, and Steam's richer history becomes the chart. */
export const linkSteam = (env: Env, slug: string, appId: number) =>
  env.DB.prepare(`UPDATE games SET steam_app_id = ?, home_store = 'steam', steam_checked_at = NULL WHERE slug = ? AND steam_app_id IS NULL`).bind(appId, slug);

/**
 * Looks up a run's games at one store and saves each answer. A game the store can't answer for goes to the back of the
 * queue (`skip`) instead of stopping this run and, by staying first, every run after it. When no lookup works, or the
 * store asks us to slow down, the store is the problem: nothing is skipped and the next run tries the same games again.
 */
export async function lookUpEach<R extends { slug: string; title: string }, T>(
  env: Env,
  rows: R[],
  lookup: (title: string) => Promise<T>,
  save: (row: R, found: T) => D1PreparedStatement[],
  skip: (row: R) => D1PreparedStatement,
) {
  const failed: { row: R; error: Error }[] = [];
  let worked = 0;
  for (const row of rows) {
    let found: T;
    try {
      found = await lookup(row.title);
    } catch (e) {
      failed.push({ row, error: e as Error });
      if (e instanceof StoreError && e.status === 429) throw e;
      continue;
    }
    worked++;
    await env.DB.batch(save(row, found));
  }
  if (failed.length === 0) return;
  if (worked > 0) await env.DB.batch(failed.map((f) => skip(f.row)));
  throw new Error(failed.map((f) => `${f.row.title}: ${f.error.message}`).join('; '));
}

export interface RefreshReport {
  steamUpdated: number;
  discovered: number;
  steamLinked: number;
  msChecked: number;
  msFound: number;
  xboxFound: number;
  gamePass: number | null;
  details: number;
  gogChecked: number;
  gogFound: number;
  giveaways: number;
  usdInr: number | null;
  errors: string[];
}

export type Task = 'steam' | 'gog' | 'microsoft' | 'discover';
export const ALL_TASKS: Task[] = ['discover', 'steam', 'gog', 'microsoft'];

/** Which tasks a cron expression runs; must match the "crons" list in wrangler.jsonc. */
export function tasksFor(cron: string): Task[] {
  if (cron === '*/30 * * * *') return ['steam'];
  if (cron === '10,40 * * * *') return ['gog'];
  if (cron === '20 */2 * * *') return ['discover'];
  if (cron === '25,55 * * * *') return ['microsoft'];
  return ALL_TASKS;
}

export async function refresh(env: Env, tasks: Task[] = ALL_TASKS): Promise<RefreshReport> {
  const report: RefreshReport = { steamUpdated: 0, discovered: 0, steamLinked: 0, msChecked: 0, msFound: 0, xboxFound: 0, gamePass: null, details: 0, gogChecked: 0, gogFound: 0, giveaways: 0, usdInr: null, errors: [] };
  /** Runs one step when its task is due (`null`: every run), recording failures instead of stopping. */
  const attempt = async (task: Task | null, what: string, fn: () => Promise<void>) => {
    if (task && !tasks.includes(task)) return;
    try {
      await fn();
    } catch (e) {
      report.errors.push(`${what}: ${(e as Error).message}`);
    }
  };

  // 1. Exchange rate, once a day (the GOG task reads it; only the discover task fetches it).
  await attempt(null, 'exchange rate', async () => {
    const rateDay = await getMeta(env, 'usd_inr_day');
    if (rateDay !== today() && tasks.includes('discover')) {
      const r = await usdToInr();
      if (r) await env.DB.batch([setMeta(env, 'usd_inr', String(r)), setMeta(env, 'usd_inr_day', today())]);
    }
    report.usdInr = Number(await getMeta(env, 'usd_inr')) || null;
  });

  // 2. Discover games Steam features for India: specials, top sellers, new releases.
  await attempt('discover', 'steam featured', async () => {
    if ((await trackedGames(env)) >= DISCOVER_MAX_GAMES) return;
    const specials = await steamFeatured();
    const known = new Set(
      (await env.DB.prepare(`SELECT steam_app_id AS id FROM games WHERE steam_app_id IN (${specials.map(() => '?').join(',') || 'NULL'})`).bind(...specials.map((s) => s.appId)).all<{ id: number }>()).results.map((r) => r.id),
    );
    const fresh = specials.filter((s) => !known.has(s.appId));
    if (fresh.length) {
      const unlinked = await titlesWithoutSteam(env);
      await env.DB.batch(
        fresh.map((s) =>
          unlinked.has(normalizeTitle(s.title))
            ? linkSteam(env, unlinked.get(normalizeTitle(s.title))!, s.appId)
            : env.DB.prepare(
            `INSERT INTO games (slug, steam_app_id, title, image) VALUES
             (CASE WHEN EXISTS (SELECT 1 FROM games WHERE slug = ?1) THEN ?1 || '-' || ?2 ELSE ?1 END, ?2, ?3, ?4)
             ON CONFLICT DO NOTHING`,
          ).bind(slugify(s.title), s.appId, s.title, s.image),
        ),
      );
      report.discovered = fresh.length;
    }
  });

  // 2b. Steam's India top sellers, a few hundred places a run, so the catalogue covers what people buy.
  await attempt('discover', 'steam top sellers', async () => {
    if ((await trackedGames(env)) >= DISCOVER_MAX_GAMES) return;
    const start = Number(await getMeta(env, 'top_sellers_at')) || 0;
    const ranked: number[] = [];
    for (let p = 0; p < TOP_SELLER_PAGES; p++) ranked.push(...(await steamTopSellers(start + p * 100)));
    const next = ranked.length === 0 || start + TOP_SELLER_PAGES * 100 >= TOP_SELLER_DEPTH ? 0 : start + TOP_SELLER_PAGES * 100;

    const skip: number[] = JSON.parse((await getMeta(env, 'top_sellers_skip')) ?? '[]');
    const unknown = (
      await env.DB.prepare(
        `SELECT value AS id FROM json_each(?1) WHERE value NOT IN (SELECT steam_app_id FROM games WHERE steam_app_id IS NOT NULL)
           AND value NOT IN (SELECT value FROM json_each(?2))`,
      )
        .bind(JSON.stringify(ranked), JSON.stringify(skip))
        .all<{ id: number }>()
    ).results.map((r) => r.id);

    const stmts: D1PreparedStatement[] = [setMeta(env, 'top_sellers_at', String(next))];
    const unlinked = await titlesWithoutSteam(env);
    for (let i = 0; i < unknown.length; i += 100) {
      for (const item of await steamItems(unknown.slice(i, i + 100), TAG_NAMES)) {
        const epicOnly = unlinked.get(normalizeTitle(item.title));
        const insert = epicOnly ? linkSteam(env, epicOnly, item.appId) : insertSteamItem(env, item);
        if (insert) {
          stmts.push(insert);
          report.discovered++;
        } else skip.push(item.appId);
      }
    }
    stmts.push(setMeta(env, 'top_sellers_skip', JSON.stringify(skip.slice(-SKIP_MAX))));
    await env.DB.batch(stmts);
  });

  // 3. Steam prices, in batches, oldest-updated first.
  await attempt('steam', 'steam prices', async () => {
    const rows = (
      await env.DB.prepare(
        `SELECT slug, steam_app_id AS appId FROM games WHERE steam_app_id IS NOT NULL
         ORDER BY steam_checked_at IS NOT NULL, steam_checked_at LIMIT ?`,
      )
        .bind(STEAM_BATCH * STEAM_BATCHES_PER_RUN)
        .all<{ slug: string; appId: number }>()
    ).results;
    const bySlug = new Map(rows.map((r) => [r.appId, r.slug]));
    for (let i = 0; i < rows.length; i += STEAM_BATCH) {
      const ids = rows.slice(i, i + STEAM_BATCH).map((r) => r.appId);
      const prices = await steamPrices(ids);
      const stmts = prices.flatMap((p) =>
        priceStatements(env, bySlug.get(p.appId)!, 'steam', {
          price: Math.round(p.price / 100),
          base: Math.round(p.base / 100),
          currency: 'INR',
          priceMinor: p.price,
          baseMinor: p.base,
          url: `https://store.steampowered.com/app/${p.appId}/`,
        }),
      );
      // Games with no Steam price (free to play or delisted) lose their Steam offer; every game in the batch is marked checked.
      const missing = ids.filter((id) => !prices.some((p) => p.appId === id));
      for (const id of missing) stmts.push(env.DB.prepare(`DELETE FROM offers WHERE game_slug = ? AND store = 'steam'`).bind(bySlug.get(id)!));
      stmts.push(
        env.DB.prepare(`UPDATE games SET steam_checked_at = datetime('now') WHERE steam_app_id IN (${ids.map(() => '?').join(',')})`).bind(...ids),
      );
      if (stmts.length) await env.DB.batch(stmts);
      report.steamUpdated += prices.length;
    }
  });

  // 4. Details, tags and Steam rating, 100 games in one request: new games first, then any not refreshed for a week.
  await attempt('steam', 'steam details', async () => {
    const rows = (
      await env.DB.prepare(
        `SELECT slug, steam_app_id AS appId FROM games WHERE steam_app_id IS NOT NULL
           AND (details_at IS NULL OR tags IS NULL OR rating_at IS NULL OR rating_at < datetime('now', '-7 days'))
         ORDER BY details_at IS NOT NULL, tags IS NOT NULL, rating_at LIMIT ?`,
      )
        .bind(ITEMS_PER_RUN)
        .all<{ slug: string; appId: number }>()
    ).results;
    if (!rows.length) return;
    const items = new Map((await steamItems(rows.map((r) => r.appId), TAG_NAMES)).map((i) => [i.appId, i]));
    await env.DB.batch(
      rows.map((r) => {
        const i = items.get(r.appId);
        // Steam's own genres (from older details) stay; games without any take their top tags.
        return env.DB.prepare(
          `UPDATE games SET developer = COALESCE(developer, ?1), year = COALESCE(year, ?2), image = COALESCE(?3, image), tags = ?4,
             genres = CASE WHEN genres = '[]' THEN ?5 ELSE genres END, steam_up = ?6, steam_down = ?7,
             rating_at = datetime('now'), details_at = COALESCE(details_at, datetime('now'))
           WHERE slug = ?8`,
        ).bind(
          i?.developer ?? null,
          i?.year ?? null,
          i?.image ?? null,
          JSON.stringify(i?.tags ?? []),
          JSON.stringify(i?.tags.slice(0, 3) ?? []),
          i?.rating?.up ?? null,
          i?.rating?.down ?? null,
          r.slug,
        );
      }),
    );
    report.details = rows.length;
  });

  // 5. GOG: look up a few games a run, never-checked first, then the stalest.
  await attempt('gog', 'gog', async () => {
    const rate = report.usdInr;
    if (!rate) return;
    const rows = (
      await env.DB.prepare(
        `SELECT slug, title FROM games WHERE gog_checked_at IS NULL OR gog_checked_at < datetime('now', '-1 day')
         ORDER BY gog_checked_at IS NOT NULL, gog_checked_at LIMIT ?`,
      )
        .bind(GOG_PER_RUN)
        .all<{ slug: string; title: string }>()
    ).results;
    await lookUpEach(
      env,
      rows,
      (title) => {
        report.gogChecked++;
        return gogLookup(title);
      },
      (r, m) => {
        const checked = env.DB.prepare(`UPDATE games SET gog_id = ?, gog_checked_at = datetime('now') WHERE slug = ?`).bind(m?.id ?? 0, r.slug);
        if (!m) return [checked, env.DB.prepare(`DELETE FROM offers WHERE game_slug = ? AND store = 'gog'`).bind(r.slug)];
        report.gogFound++;
        return [
          checked,
          ...priceStatements(env, r.slug, 'gog', {
            price: Math.round((m.price / 100) * rate),
            base: Math.round((m.base / 100) * rate),
            currency: 'USD',
            priceMinor: m.price,
            baseMinor: m.base,
            url: `https://www.gog.com/en/game/${m.slug}`,
          }),
        ];
      },
      (r) => env.DB.prepare(`UPDATE games SET gog_checked_at = datetime('now') WHERE slug = ?`).bind(r.slug),
    );
  });

  // 5b. Games first seen on Epic: find them on Steam by exact title, so they get Steam prices too.
  await attempt('discover', 'steam link', async () => {
    const rows = (
      await env.DB.prepare(
        `SELECT slug, title FROM games WHERE steam_app_id IS NULL AND (steam_checked_at IS NULL OR steam_checked_at < datetime('now', '-7 days'))
         ORDER BY steam_checked_at IS NOT NULL, steam_checked_at LIMIT ?`,
      )
        .bind(STEAM_LINK_PER_RUN)
        .all<{ slug: string; title: string }>()
    ).results;
    for (const r of rows) {
      const want = normalizeTitle(r.title);
      const hit = (await steamSearch(r.title)).find((h) => normalizeTitle(h.title) === want && h.price != null);
      const taken = hit && (await env.DB.prepare('SELECT 1 FROM games WHERE steam_app_id = ?').bind(hit.appId).first());
      if (hit && !taken) {
        await linkSteam(env, r.slug, hit.appId).run();
        report.steamLinked++;
      } else {
        await env.DB.prepare(`UPDATE games SET steam_checked_at = datetime('now') WHERE slug = ?`).bind(r.slug).run();
      }
    }
  });

  // 5c. Microsoft Store, for PC and Xbox: a few lookups a run, never-checked first, then the stalest.
  await attempt('microsoft', 'microsoft', async () => {
    const onGamePass = new Set<string>(JSON.parse((await getMeta(env, 'game_pass_ids')) ?? '[]'));
    const rows = (
      await env.DB.prepare(
        `SELECT slug, title FROM games WHERE ms_checked_at IS NULL OR ms_checked_at < datetime('now', '-1 day')
         ORDER BY ms_checked_at IS NOT NULL, ms_checked_at LIMIT ?`,
      )
        .bind(MS_PER_RUN)
        .all<{ slug: string; title: string }>()
    ).results;
    await lookUpEach(
      env,
      rows,
      (title) => {
        report.msChecked++;
        return msLookup(title);
      },
      (r, { match: m, xbox: x, family }) => {
        const checked = env.DB.prepare(`UPDATE games SET ms_id = ?, ms_family = ?, ms_checked_at = datetime('now'), game_pass = ? WHERE slug = ?`).bind(
          m?.id ?? '',
          JSON.stringify(family),
          family.some((id) => onGamePass.has(id)) ? 1 : 0,
          r.slug,
        );
        // Finding nothing here doesn't clear a price that the daily Xbox list (worker/xbox.ts) has for this game.
        const onXbox = env.DB.prepare(
          `UPDATE games SET xbox_id = ?2, xbox_price = ?3, xbox_base = ?4, xbox_ends_at = ?5, xbox_pc = ?6, xbox_checked_at = datetime('now')
           WHERE slug = ?1 AND (?3 IS NOT NULL OR NOT EXISTS (SELECT 1 FROM xbox_games WHERE game_slug = ?1))`,
        ).bind(r.slug, x?.id ?? '', x ? Math.round(x.price) : null, x ? Math.round(x.base) : null, x?.endsAt ?? null, x?.pc ? 1 : 0);
        if (x) report.xboxFound++;
        if (!m) return [checked, onXbox, env.DB.prepare(`DELETE FROM offers WHERE game_slug = ? AND store = 'microsoft'`).bind(r.slug)];
        report.msFound++;
        return [
          checked,
          onXbox,
          ...priceStatements(env, r.slug, 'microsoft', {
            price: Math.round(m.price),
            base: Math.round(m.base),
            currency: 'INR',
            priceMinor: Math.round(m.price * 100),
            baseMinor: Math.round(m.base * 100),
            url: `https://apps.microsoft.com/detail/${m.id}?gl=IN`,
            endsAt: m.endsAt,
          }),
        ];
      },
      (r) => env.DB.prepare(`UPDATE games SET ms_checked_at = datetime('now') WHERE slug = ?`).bind(r.slug),
    );
  });

  // 5d. PC Game Pass, once a day: the list of included games, then which of ours are on it.
  await attempt('microsoft', 'game pass', async () => {
    if ((await getMeta(env, 'game_pass_day')) === today()) return;
    const ids = await gamePassIds();
    if (ids.length < GAME_PASS_MIN) throw new Error(`only ${ids.length} games listed`);
    await env.DB.batch([
      setMeta(env, 'game_pass_ids', JSON.stringify(ids)),
      setMeta(env, 'game_pass_day', today()),
      // Flips only the games that changed. The inner query runs once; checking each game against the whole list read
      // every game times every listed id, about 2 million rows a day.
      env.DB.prepare(
        `UPDATE games SET game_pass = 1 - game_pass
         WHERE game_pass != (slug IN (
           SELECT g.slug FROM games g, json_each(COALESCE(g.ms_family, json_array(g.ms_id))) f
           WHERE f.value IN (SELECT value FROM json_each(?))))`,
      ).bind(JSON.stringify(ids)),
    ]);
    report.gamePass = ids.length;
  });

  // 6. Epic giveaways.
  await attempt('discover', 'epic giveaways', async () => {
    const list = await epicGiveaways();
    const titles = (await env.DB.prepare('SELECT slug, title FROM games').all<{ slug: string; title: string }>()).results;
    const byTitle = new Map(titles.map((t) => [normalizeTitle(t.title), t.slug]));
    if (list.length) {
      await env.DB.batch(
        list.map((g) =>
          env.DB.prepare(
            `INSERT INTO giveaways (id, store, title, game_slug, image, url, worth, starts_at, ends_at) VALUES (?, 'epic', ?, ?, ?, ?, ?, ?, ?)
             ON CONFLICT (id) DO UPDATE SET title = excluded.title, game_slug = excluded.game_slug, image = excluded.image, url = excluded.url,
               worth = excluded.worth, ends_at = excluded.ends_at`,
          ).bind(g.id, g.title, byTitle.get(normalizeTitle(g.title)) ?? null, g.image, g.url, Math.round(g.worth / 100) || null, g.startsAt, g.endsAt),
        ),
      );
    }
    report.giveaways = list.length;
  });

  await setMeta(env, 'refreshed_at', nowIso()).run();
  return report;
}
