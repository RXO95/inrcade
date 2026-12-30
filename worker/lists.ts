// Short lists of games for the pages search engines read: today's deals, each genre's best-known games, and giveaways.
// The fetcher builds them every two hours into one small KV entry, so a crawler's visit costs one KV read instead of a
// scan of every game (the whole catalogue is megabytes; this is a few percent of it).
import { discountPct } from '../shared/format';
import { GENRES, tagKey } from '../shared/genres';
import type { Giveaway, StoreId } from '../shared/types';
import { LIVE_OFFERS } from './api';
import type { Env } from './http';

export interface Listed {
  slug: string;
  title: string;
  price: number;
  base: number;
  store: StoreId;
  currency: 'INR' | 'USD';
}

export interface Lists {
  games: number;
  onSale: number;
  /** The biggest discounts, as on /deals. */
  deals: Listed[];
  genres: Record<string, { games: number; onSale: number; top: Listed[] }>;
  giveaways: Giveaway[]; // live and upcoming
}

const KEY = 'lists.json';
const DEALS = 60;
const PER_GENRE = 30;

type Row = Listed & { tags: string | null; genres: string; reviews: number | null };

async function buildLists(env: Env): Promise<Lists> {
  const [games, giveaways] = await env.DB.batch<unknown>([
    // With a single MIN(), SQLite takes the other columns from the cheapest offer's row.
    env.DB.prepare(
      `WITH o AS (${LIVE_OFFERS})
       SELECT g.slug, g.title, MIN(o.price) AS price, o.store, o.currency, g.tags, g.genres, g.steam_up + g.steam_down AS reviews,
         COALESCE((SELECT h.base FROM offers h WHERE h.game_slug = g.slug AND h.store = g.home_store), o.base) AS base
       FROM games g JOIN o ON o.game_slug = g.slug GROUP BY g.slug`,
    ),
    env.DB.prepare(
      `SELECT id, store, title, game_slug AS slug, image, url, worth, starts_at AS startsAt, ends_at AS endsAt
       FROM giveaways WHERE ends_at > ? ORDER BY starts_at`,
    ).bind(new Date().toISOString()),
  ]);

  // Each tag's genres, worked out once per distinct tag: there are under a hundred, against tens of thousands of uses.
  const byKey = new Map<string, string[]>();
  for (const g of GENRES) for (const t of g.tags) byKey.set(tagKey(t), [...(byKey.get(tagKey(t)) ?? []), g.slug]);
  const seen = new Map<string, string[]>();
  const genresOf = (tag: string) => {
    let hit = seen.get(tag);
    if (!hit) seen.set(tag, (hit = byKey.get(tagKey(tag)) ?? []));
    return hit;
  };

  const rows = games.results as Row[];
  const inGenre = new Map<string, Row[]>(GENRES.map((g) => [g.slug, []]));
  for (const r of rows) {
    const own = new Set<string>();
    for (const t of JSON.parse(r.tags ?? '[]') as string[]) for (const g of genresOf(t)) own.add(g);
    for (const t of JSON.parse(r.genres) as string[]) for (const g of genresOf(t)) own.add(g);
    for (const g of own) inGenre.get(g)!.push(r);
  }

  const off = (r: Row) => discountPct(r.price, r.base);
  const listed = ({ slug, title, price, base, store, currency }: Row): Listed => ({ slug, title, price, base, store, currency });
  const sale = rows.filter((r) => off(r) > 0);
  const genres: Lists['genres'] = {};
  for (const [slug, list] of inGenre) {
    if (list.length === 0) continue;
    genres[slug] = {
      games: list.length,
      onSale: list.filter((r) => off(r) > 0).length,
      top: list.sort((a, b) => (b.reviews ?? 0) - (a.reviews ?? 0)).slice(0, PER_GENRE).map(listed),
    };
  }
  return {
    games: rows.length,
    onSale: sale.length,
    deals: sale.sort((a, b) => off(b) - off(a) || a.price - b.price).slice(0, DEALS).map(listed),
    genres,
    giveaways: giveaways.results as Giveaway[],
  };
}

export async function saveLists(env: Env): Promise<Lists> {
  const lists = await buildLists(env);
  if (env.CATALOG) await env.CATALOG.put(KEY, JSON.stringify(lists));
  return lists;
}

/** The saved lists; the first visit after they are introduced builds them. */
export async function getLists(env: Env): Promise<Lists> {
  return (env.CATALOG && (await env.CATALOG.get<Lists>(KEY, { type: 'json' }))) || saveLists(env);
}
