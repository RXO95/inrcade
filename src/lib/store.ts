// The signed-in person and what they save, from /api/me. Changes show at once and roll back
// if the server refuses them.
import { useEffect, useSyncExternalStore } from 'react';
import type { Me, VoteState, WishItem } from '../../shared/types';
import { TERMS_VERSION } from '../../shared/policy';
import { api, ApiError } from './api';
import { toast } from '../components/Toasts';
import { getCounts, setCounts } from './votes';

export type { WishItem };

export interface Saved extends Me {
  status: 'loading' | 'ready';
  /** Why we are asking the visitor to sign in, while the sign-in dialog is open. */
  signInReason: string | null;
}

let state: Saved = { status: 'loading', user: null, termsVersion: null, wishlist: {}, freeAlerts: false, readAlerts: [], moderator: false, votes: [], signInReason: null };
let started = false;
const listeners = new Set<() => void>();
const set = (patch: Partial<Saved>) => {
  state = { ...state, ...patch };
  listeners.forEach((l) => l());
};

export function useSaved<T>(select: (s: Saved) => T): T {
  useEffect(() => {
    if (!started) {
      started = true;
      api<Me>('/api/me')
        .then((me) => set({ ...me, status: 'ready' }))
        .catch(() => set({ status: 'ready' }));
    }
  }, []);
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => select(state),
  );
}

export const getSaved = () => state;

/** The server's latest copy of the player's saved data (after a change made elsewhere, like a Steam import). */
export const applyMe = (me: Me) => set({ ...me });

/** A stable empty list for selectors, so useSyncExternalStore sees the same value between renders. */
export const NONE: never[] = [];

/** Signed in, but the terms changed since this player agreed: they must agree again before saving. */
export const needsConsent = (s: Saved) => !!s.user && (s.termsVersion ?? 0) < TERMS_VERSION;

/** True when signed in and up to date with the terms; otherwise opens the sign-in dialog and returns false. */
export function requireSignIn(reason: string) {
  if (state.user) {
    if (needsConsent(state)) {
      toast('Agree to the updated terms (top of the page) to keep saving.');
      return false;
    }
    return true;
  }
  set({ signInReason: reason });
  return false;
}

export const closeSignIn = () => set({ signInReason: null });

/** Google sign-in, carrying the terms version the visitor just agreed to by ticking the box. */
export function signInUrl(next = location.pathname + location.search) {
  return `/api/auth/google?consent=${TERMS_VERSION}&next=${encodeURIComponent(next)}`;
}

/** Apply `optimistic` now, send the request, and keep the server's answer or roll back. */
async function mutate(optimistic: Partial<Saved>, request: () => Promise<Me>) {
  const before = state;
  set(optimistic);
  try {
    const me = await request();
    set({ ...me });
    return true;
  } catch (e) {
    set({ wishlist: before.wishlist, freeAlerts: before.freeAlerts, readAlerts: before.readAlerts });
    if (e instanceof ApiError && e.status === 401) set({ user: null, signInReason: 'Your session ended. Sign in again to keep saving.' });
    else toast((e as Error).message);
    return false;
  }
}

export const actions = {
  /** Adds or removes the game, or asks the visitor to sign in first. */
  toggleWish(slug: string): 'added' | 'removed' | 'signin' {
    if (!requireSignIn('Sign in to keep a wishlist and get price alerts.')) return 'signin';
    const wishlist = { ...state.wishlist };
    if (wishlist[slug]) {
      delete wishlist[slug];
      mutate({ wishlist }, () => api<Me>(`/api/wishlist/${slug}`, { method: 'DELETE' }));
      return 'removed';
    }
    wishlist[slug] = { addedAt: new Date().toISOString(), target: null, alerts: true };
    mutate({ wishlist }, () => api<Me>(`/api/wishlist/${slug}`, { method: 'PUT', body: {} }));
    return 'added';
  },
  /** Upvotes the game's deal, or takes the upvote back. Counts change at once and roll back if the server refuses. */
  toggleVote(slug: string): 'up' | 'down' | 'signin' {
    if (!requireSignIn('Sign in to upvote deals that are worth the money.')) return 'signin';
    const on = state.votes.includes(slug);
    const before = { votes: state.votes, counts: getCounts() };
    set({ votes: on ? state.votes.filter((s) => s !== slug) : [...state.votes, slug] });
    setCounts({ ...before.counts, [slug]: Math.max(0, (before.counts[slug] ?? 0) + (on ? -1 : 1)) });
    api<VoteState>(`/api/votes/${slug}`, { method: on ? 'DELETE' : 'POST', body: {} })
      .then((r) => {
        set({ votes: r.mine });
        setCounts(r.counts);
      })
      .catch((e: Error) => {
        set({ votes: before.votes });
        setCounts(before.counts);
        if (e instanceof ApiError && e.status === 401) set({ user: null, signInReason: 'Your session ended. Sign in again to keep voting.' });
        else toast(e.message);
      });
    return on ? 'down' : 'up';
  },
  restoreWish(slug: string, item: WishItem) {
    mutate({ wishlist: { ...state.wishlist, [slug]: item } }, () =>
      api<Me>(`/api/wishlist/${slug}`, { method: 'PUT', body: { target: item.target, alerts: item.alerts } }),
    );
  },
  setTarget(slug: string, target: number | null) {
    if (!requireSignIn('Sign in to set a price alert.')) return Promise.resolve(false);
    const item = state.wishlist[slug] ?? { addedAt: new Date().toISOString(), target: null, alerts: true };
    return mutate({ wishlist: { ...state.wishlist, [slug]: { ...item, target, alerts: true } } }, () =>
      api<Me>(`/api/wishlist/${slug}`, { method: 'PUT', body: { target, alerts: true } }),
    );
  },
  setFreeAlerts(on: boolean) {
    if (!requireSignIn('Sign in to get free-game alerts.')) return false;
    mutate({ freeAlerts: on }, () => api<Me>('/api/prefs', { method: 'PUT', body: { freeAlerts: on } }));
    return true;
  },
  markAlertsRead(ids: string[]) {
    if (!state.user || ids.length === 0) return;
    mutate({ readAlerts: Array.from(new Set([...state.readAlerts, ...ids])) }, () =>
      api<Me>('/api/alerts/read', { method: 'POST', body: { ids: ids.slice(0, 100) } }),
    );
  },
  async acceptTerms() {
    const me = await api<Me>('/api/consent', { method: 'POST', body: {} });
    set({ ...me });
  },
  async deleteAccount() {
    await api('/api/me', { method: 'DELETE' });
    set({ user: null, termsVersion: null, wishlist: {}, freeAlerts: false, readAlerts: [], moderator: false, votes: [] });
  },
  async signOut() {
    await api('/api/auth/logout', { method: 'POST', body: {} }).catch(() => {});
    set({ user: null, termsVersion: null, wishlist: {}, freeAlerts: false, readAlerts: [], moderator: false, votes: [] });
    toast('Signed out');
  },
};
