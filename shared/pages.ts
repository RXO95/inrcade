// Page titles and descriptions, used by the Worker (what crawlers and link previews get) and by the app (the tab's title),
// so the two never disagree.
import { discountPct, fmtDate, inr } from './format';
import type { Genre } from './genres';
import type { Game, StoreId, XboxGame } from './types';

export const SITE = 'INRcade';

export const STORE_NAME: Record<StoreId, string> = {
  steam: 'Steam',
  epic: 'Epic Games Store',
  gog: 'GOG',
  microsoft: 'Microsoft Store',
};

interface PageInfo {
  title: string;
  desc: string;
  /** Pages about the visitor (their wishlist, alerts) are no use in search results. */
  noindex?: boolean;
}

/** Every fixed page of the app. A path that isn't here, a known game or a genre is a 404. */
export const PAGES: Record<string, PageInfo> = {
  '/': {
    title: 'INRcade · PC game prices in India, in rupees',
    desc: 'Compare PC game prices in India, in rupees, across Steam, Epic Games, GOG and Microsoft Store. Price history, Steam ratings, free games and price-drop alerts.',
  },
  '/deals': {
    title: 'PC game deals in India today · INRcade',
    desc: 'PC games on sale in India today, biggest discounts first. Compare rupee prices on Steam, Epic Games, GOG and Microsoft Store, and filter by price, genre and store.',
  },
  '/hot-deals': {
    title: 'Hot deals: the PC game deals players upvoted today · INRcade',
    desc: 'The PC game deals in India that players say are worth the money, ranked by upvotes from the last 24 hours. Prices in rupees across Steam, Epic Games, GOG and Microsoft Store.',
  },
  '/free': {
    title: 'Free PC games to claim now in India · INRcade',
    desc: 'PC games you can claim free and keep right now, what they usually cost in rupees, when each offer ends in Indian time, and which free games come next.',
  },
  '/genres': {
    title: 'PC games by genre: prices in India · INRcade',
    desc: 'Browse PC game prices in rupees by genre, from roguelikes and horror to RPGs and city builders, across Steam, Epic Games, GOG and Microsoft Store.',
  },
  '/xbox': {
    title: 'Xbox game prices in India, in rupees · INRcade',
    desc: 'Xbox game prices in India, in rupees: new releases, pre-orders and today’s biggest discounts from the Xbox store. Filter by genre and price.',
  },
  '/privacy': { title: 'Privacy Policy · INRcade', desc: 'What INRcade stores about you, why, and how to download or delete it.' },
  '/terms': { title: 'Terms of Service · INRcade', desc: 'The terms for using INRcade, a free PC game price comparison site for India.' },
  '/cookies': { title: 'Cookie Policy · INRcade', desc: 'The few essential cookies INRcade uses, and what each one is for.' },
  '/wishlist': { title: 'Wishlist · INRcade', desc: 'The games you are tracking on INRcade.', noindex: true },
  '/alerts': { title: 'Alerts · INRcade', desc: 'Your price alerts on INRcade.', noindex: true },
  '/moderation': { title: 'Moderation · INRcade', desc: 'Reported posts on INRcade.', noindex: true },
};

export const NOT_FOUND: PageInfo = { title: 'Page not found · INRcade', desc: 'This page does not exist.', noindex: true };

/** "RPG" keeps its capitals mid-sentence; other genre names don't. */
export const genreWord = (g: Genre) => (g.name === 'RPG' ? g.name : g.name.toLowerCase());
export const genreTitle = (g: Genre) => `${g.name} PC games: prices in India · ${SITE}`;
export const genreDesc = (g: Genre) =>
  `Compare prices for ${genreWord(g)} PC games in rupees across Steam, Epic Games, GOG and Microsoft Store. See what's on sale, price history, and get alerts when prices drop.`;

/** An Xbox version's page on the Xbox store for India. */
export const xboxUrl = (id: string) => `https://www.xbox.com/en-IN/games/store/-/${id}`;

/** Where Microsoft keeps store pictures; stored addresses leave this out. */
export const XBOX_IMAGES = 'https://store-images.s-microsoft.com/image/';

type XboxPriced = Pick<XboxGame, 'title' | 'price' | 'base' | 'released' | 'pc'>;
/** Not out yet: sold as a pre-order. */
export const isPreorder = (g: Pick<XboxGame, 'released'>, today = new Date().toISOString().slice(0, 10)) => !!g.released && g.released > today;
export const xboxTitle = (g: XboxPriced) => {
  const off = discountPct(g.price, g.base);
  return `${g.title} Xbox price in India: ${inr(g.price)}${off > 0 ? ` (${off}% off)` : ''} · ${SITE}`;
};
export const xboxSummary = (g: XboxPriced) => {
  const off = discountPct(g.price, g.base);
  return `${g.title} costs ${inr(g.price)} on Xbox in India today${off > 0 ? `, ${off}% off the regular ${inr(g.base)}` : ''}.${isPreorder(g) ? ` It is a pre-order, out on ${fmtDate(g.released!)}.` : ''}${g.pc ? ' The same purchase also plays on PC.' : ''}`;
};

type Priced = Pick<Game, 'title' | 'offers' | 'base' | 'homeStore' | 'low'>;

/** "Hades price in India: ₹549 (50% off) · INRcade" */
export function gameTitle(g: Priced) {
  const best = g.offers[0];
  const off = discountPct(best.price, g.base ?? best.base);
  return `${g.title} price in India: ${inr(best.price)}${off > 0 ? ` (${off}% off)` : ''} · ${SITE}`;
}

/** Today's best price and the recorded low, in sentences. */
export function priceSummary(g: Priced) {
  const best = g.offers[0];
  const base = g.base ?? best.base;
  const off = discountPct(best.price, base);
  const about = best.currency === 'INR' ? '' : 'about ';
  const today = `${g.title} costs ${about}${inr(best.price)} on ${STORE_NAME[best.store]} in India today${off > 0 ? `, ${off}% off the regular ${inr(base)}` : ''}.`;
  const low = g.low && g.low.price < base ? ` The lowest ${STORE_NAME[g.homeStore]} price we’ve recorded is ${inr(g.low.price)}.` : '';
  return today + low;
}

export const gameDesc = (g: Priced) => `${priceSummary(g)} Compare Steam, Epic, GOG and Microsoft Store, and see its price history.`;
