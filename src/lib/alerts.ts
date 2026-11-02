import { useMemo } from 'react';
import { splitGiveaways, STORES, useCatalog } from './catalog';
import { inr } from './format';
import { useSaved } from './store';
import { useNow } from './useNow';

export interface Alert {
  id: string;
  kind: 'price' | 'free';
  slug: string | null; // our game page, when we track the game
  url: string; // where the action goes when there is no game page
  image: string | null;
  title: string;
  detail: string;
}

/** Alerts come from today's prices and the visitor's saved targets; only "read" is stored. */
export function useAlerts() {
  const cat = useCatalog();
  const wishlist = useSaved((s) => s.wishlist);
  const freeAlerts = useSaved((s) => s.freeAlerts);
  const read = useSaved((s) => s.readAlerts);
  const now = useNow(60_000);

  return useMemo(() => {
    const list: Alert[] = [];
    if (cat.status !== 'ready') return { list, unread: list };
    const { bySlug, giveaways } = cat.data;
    for (const [slug, item] of Object.entries(wishlist)) {
      const deal = bySlug.get(slug);
      if (!deal || !item.alerts || item.target == null) continue;
      if (deal.best.price <= item.target) {
        list.push({
          id: `price:${slug}:${item.target}:${deal.best.price}`,
          kind: 'price',
          slug,
          url: deal.best.url,
          image: deal.game.image,
          title: `${deal.game.title} is ${inr(deal.best.price)}`,
          detail: `At or below your ${inr(item.target)} on ${STORES[deal.best.store].name}`,
        });
      }
    }
    for (const g of splitGiveaways(giveaways, now).live) {
      if (!freeAlerts && !(g.slug && wishlist[g.slug])) continue;
      list.push({
        id: `free:${g.id}`,
        kind: 'free',
        slug: g.slug,
        url: g.url,
        image: g.image,
        title: `${g.title} is free to keep`,
        detail: `On ${STORES[g.store].name}${g.worth ? `, usually ${inr(g.worth)}` : ''}`,
      });
    }
    const unread = list.filter((a) => !read.includes(a.id));
    return { list, unread };
  }, [cat, wishlist, freeAlerts, read, now]);
}
