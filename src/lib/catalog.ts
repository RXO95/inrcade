// The price catalogue from /api/catalog, loaded once per visit and shared by every page.
import { useEffect, useSyncExternalStore } from 'react';
import type { Catalog, Game, Giveaway, Offer, StoreId } from '../../shared/types';
import { api } from './api';
import { STORE_NAME } from '../../shared/pages';
import { discountPct } from './format';

export type { Game, Giveaway, Offer, StoreId };

export const STORES: Record<StoreId, { id: StoreId; name: string; kind: string }> = {
  steam: { id: 'steam', name: STORE_NAME.steam, kind: 'Official store' },
  epic: { id: 'epic', name: STORE_NAME.epic, kind: 'Official store' },
  gog: { id: 'gog', name: STORE_NAME.gog, kind: 'Official store · charges in USD' },
  microsoft: { id: 'microsoft', name: STORE_NAME.microsoft, kind: 'Official store · PC version' },
};

export interface Deal {
  game: Game;
  best: Offer;
  /** The home store's offer: Steam, or Epic for games we only know from Epic. Its history drives the chart. */
  home: Offer | null;
  /** Best price today against the home store's regular price. */
  pct: number;
  /** Lowest home-store price we have recorded in the last 12 months. */
  low: { price: number; date: string } | null;
  /** The home store is at that low right now, the low is a discount, and we have a month of history to say so. */
  atLow: boolean;
}

export function dealFor(game: Game): Deal {
  const best = game.offers[0];
  const home = game.offers.find((o) => o.store === game.homeStore) ?? null;
  return {
    game,
    best,
    home,
    pct: discountPct(best.price, game.base ?? best.base),
    low: game.low,
    atLow:
      !!home &&
      !!game.low &&
      home.price === game.low.price &&
      home.price < home.base &&
      !!game.trackedSince &&
      Date.now() - new Date(game.trackedSince).getTime() >= 30 * 86400000,
  };
}

export interface CatalogData {
  updatedAt: string | null;
  usdInr: number | null;
  games: Game[];
  deals: Deal[];
  bySlug: Map<string, Deal>;
  giveaways: Giveaway[];
}

type State = { status: 'loading' } | { status: 'error'; message: string } | { status: 'ready'; data: CatalogData };

let state: State = { status: 'loading' };
let started = false;
const listeners = new Set<() => void>();
const set = (s: State) => {
  state = s;
  listeners.forEach((l) => l());
};

/** Loads the catalogue; `fresh` skips the browser's one-minute cache (after adding a game). */
export function loadCatalog(fresh = false) {
  started = true;
  if (state.status !== 'ready') set({ status: 'loading' });
  return api<Catalog>(fresh ? `/api/catalog?fresh=${Date.now()}` : '/api/catalog')
    .then((c) => {
      const deals = c.games.map(dealFor);
      set({ status: 'ready', data: { ...c, deals, bySlug: new Map(deals.map((d) => [d.game.slug, d])) } });
    })
    .catch((e: Error) => set({ status: 'error', message: e.message }));
}

/** Games the API just started tracking (added from search or a Steam wishlist), shown at once without a reload. */
export function addGames(games: Game[]) {
  if (state.status !== 'ready' || games.length === 0) return;
  const fresh = new Map(games.filter((g) => g.offers.length).map((g) => [g.slug, g]));
  const kept = state.data.games.filter((g) => !fresh.has(g.slug));
  const all = [...kept, ...fresh.values()];
  const deals = all.map(dealFor);
  set({ status: 'ready', data: { ...state.data, games: all, deals, bySlug: new Map(deals.map((d) => [d.game.slug, d])) } });
}

export function useCatalog(): State & { retry: () => void } {
  useEffect(() => {
    if (!started) loadCatalog();
  }, []);
  const s = useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => state,
  );
  return { ...s, retry: () => void loadCatalog() };
}

export type GiveawayState = 'live' | 'upcoming' | 'ended';

export function giveawayState(g: Giveaway, now = Date.now()): GiveawayState {
  if (now < new Date(g.startsAt).getTime()) return 'upcoming';
  if (now < new Date(g.endsAt).getTime()) return 'live';
  return 'ended';
}

export function splitGiveaways(list: Giveaway[], now = Date.now()) {
  const withState = list.map((g) => ({ ...g, state: giveawayState(g, now) }));
  return {
    live: withState.filter((g) => g.state === 'live').sort((a, b) => a.endsAt.localeCompare(b.endsAt)),
    upcoming: withState.filter((g) => g.state === 'upcoming').sort((a, b) => a.startsAt.localeCompare(b.startsAt)),
    ended: withState.filter((g) => g.state === 'ended').sort((a, b) => b.endsAt.localeCompare(a.endsAt)),
  };
}

export type GiveawayWithState = ReturnType<typeof splitGiveaways>['live'][number];
