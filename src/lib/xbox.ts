// The list of Xbox games from /api/xbox. It is as big as the PC catalogue, so only the Xbox page and search load it.
import { useEffect, useSyncExternalStore } from 'react';
import type { XboxGame, XboxRow } from '../../shared/types';
import { xboxPath } from '../../shared/microsoft';
import { XBOX_IMAGES } from '../../shared/pages';
import { api } from './api';
import { discountPct } from './format';

export type XboxListed = Omit<XboxGame, 'image' | 'path' | 'checkedAt'> & { pct: number; rating: { up: number; down: number } };

/** Where a game's page is: with its PC prices when we have them. */
export const xboxLink = (g: { slug: string | null; title: string; id: string }) => (g.slug ? `/game/${g.slug}` : `/xbox/${xboxPath(g.title, g.id)}`);

type State = { status: 'idle' | 'loading' } | { status: 'error'; message: string } | { status: 'ready'; games: XboxListed[]; updatedAt: string | null };

let state: State = { status: 'idle' };
const listeners = new Set<() => void>();
const set = (s: State) => {
  state = s;
  listeners.forEach((l) => l());
};

function listed([id, title, developer, genre, price, base, endsAt, pc, ratings, stars, released, slug]: XboxRow, now: number): XboxListed {
  // The list is made once a day; a sale that has ended since is back at the regular price.
  const over = endsAt != null && Date.parse(endsAt) <= now;
  const today = over ? base : price;
  // `rating` is how search ranks equal matches: by how many people rated the game.
  return { id, title, developer, genre, price: today, base, endsAt: over ? null : endsAt, pc, ratings, stars, released, slug, pct: discountPct(today, base), rating: { up: ratings, down: 0 } };
}

export function loadXbox() {
  if (state.status === 'loading' || state.status === 'ready') return;
  set({ status: 'loading' });
  api<{ updatedAt: string | null; games: XboxRow[] }>('/api/xbox')
    .then((d) => {
      const now = Date.now();
      set({ status: 'ready', updatedAt: d.updatedAt, games: d.games.map((r) => listed(r, now)) });
    })
    .catch((e: Error) => set({ status: 'error', message: e.message }));
}

/** The list, asked for once `wanted` is true. */
export function useXbox(wanted = true) {
  useEffect(() => {
    if (wanted) loadXbox();
  }, [wanted]);
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => state,
  );
}

const covers = new Map<string, string | null>();
const coverListeners = new Set<() => void>();
let coverVersion = 0;

/** Cover pictures for the games on screen, fetched together and kept for the visit. */
export function useCovers(ids: string[]) {
  const key = ids.join(',');
  useEffect(() => {
    const missing = key.split(',').filter((id) => id && !covers.has(id));
    for (let i = 0; i < missing.length; i += 50) {
      const batch = missing.slice(i, i + 50);
      for (const id of batch) covers.set(id, null); // asked for
      api<Record<string, string>>(`/api/xbox/covers?ids=${batch.join(',')}`)
        .then((found) => {
          for (const [id, image] of Object.entries(found)) covers.set(id, image);
          coverVersion++;
          coverListeners.forEach((l) => l());
        })
        .catch(() => batch.forEach((id) => covers.delete(id))); // pictures are decoration; try again next time
    }
  }, [key]);
  useSyncExternalStore(
    (l) => {
      coverListeners.add(l);
      return () => coverListeners.delete(l);
    },
    () => coverVersion,
  );
  return (id: string) => {
    const image = covers.get(id);
    return image ? `${XBOX_IMAGES}${image}?w=240` : null;
  };
}
