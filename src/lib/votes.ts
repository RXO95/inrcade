// Paisa Vasool upvote counts from /api/votes, shared by every page. Which games the player upvoted comes with /api/me (store.ts).
import { useEffect, useSyncExternalStore } from 'react';
import type { VoteCounts } from '../../shared/types';
import type { CatalogData, Deal } from './catalog';
import { api } from './api';

let counts: Record<string, number> = {};
let ready = false;
let loadedAt = 0;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());

export function setCounts(next: Record<string, number>) {
  counts = next;
  ready = true;
  loadedAt = Date.now();
  emit();
}

export const getCounts = () => counts;

/** Loads the counts unless they are fresher than `maxAge` milliseconds. A failure leaves the old counts (or none). */
export function loadVotes(maxAge = 60_000) {
  if (Date.now() - loadedAt < maxAge) return;
  loadedAt = Date.now();
  api<VoteCounts>('/api/votes')
    .then((v) => setCounts(v.counts))
    .catch(() => {
      ready = true;
      emit();
    });
}

const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};

/** All counts, for pages that rank by them; `maxAge` reloads counts older than that when the page opens. */
export function useVotes(maxAge?: number) {
  useEffect(() => loadVotes(maxAge), [maxAge]);
  const c = useSyncExternalStore(subscribe, () => counts);
  const r = useSyncExternalStore(subscribe, () => ready);
  return { counts: c, ready: r };
}

export function useVoteCount(slug: string) {
  useEffect(() => loadVotes(), []);
  return useSyncExternalStore(subscribe, () => counts[slug] ?? 0);
}

/** The deals players upvoted in the last 24 hours, most upvotes first. Ties go to the bigger discount. */
export function vasoolDeals(data: CatalogData, counts: Record<string, number>, keep: Iterable<string> = []) {
  const slugs = new Set([...Object.keys(counts), ...keep]);
  return [...slugs]
    .map((slug) => data.bySlug.get(slug))
    .filter((d): d is Deal => !!d)
    .sort((a, b) => (counts[b.game.slug] ?? 0) - (counts[a.game.slug] ?? 0) || b.pct - a.pct || a.game.title.localeCompare(b.game.title));
}
