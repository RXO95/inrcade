// The shapes the API returns. Shared by the Worker and the React app.

export type StoreId = 'steam' | 'epic' | 'gog' | 'microsoft';

export interface Offer {
  store: StoreId;
  price: number; // whole rupees the buyer pays; for GOG an estimate converted from USD
  base: number; // whole rupees, the store's regular price
  currency: 'INR' | 'USD'; // what the store actually charges in
  priceMinor: number | null; // in `currency` minor units (cents for USD)
  url: string;
  endsAt: string | null; // when the current discount ends, if the store says
  checkedAt: string; // when we last saw this price
}

/** The Xbox console version. Never one of a game's `offers`, which are all prices for playing on a PC. */
export interface XboxPrice {
  id: string; // Microsoft Store product id
  price: number; // whole rupees
  base: number;
  endsAt: string | null;
  pc: boolean; // Xbox Play Anywhere: the same purchase also plays on PC
  checkedAt: string;
}

export interface Game {
  slug: string;
  appId: number | null;
  title: string;
  developer: string | null;
  year: number | null;
  genres: string[];
  tags: string[]; // Steam tags that genre pages use (shared/genres.ts), most-voted first
  image: string | null;
  homeStore: StoreId; // the store whose price history the chart shows: Steam, or Epic for Epic-only games
  base: number | null; // home store's regular price, whole rupees
  offers: Offer[]; // cheapest first
  low: { price: number; date: string } | null; // lowest home-store price we have recorded, last 12 months
  trackedSince: string | null; // first day we recorded a home-store price
  gogChecked: boolean; // false until the fetcher has looked the game up on GOG
  msChecked: boolean; // same, for Microsoft Store
  xbox: XboxPrice | null; // null also when Xbox doesn't sell it
  xboxChecked: boolean; // false until the fetcher has looked for an Xbox version
  steamChecked: boolean; // false for a game first seen on Epic until we have searched Steam for it
  rating: { up: number; down: number } | null; // Steam reviews recommending it or not, all languages
  gamePass: boolean; // included with PC Game Pass in India
}

export interface Giveaway {
  id: string;
  store: StoreId;
  title: string;
  slug: string | null; // a game in our catalogue, when we track it
  image: string | null;
  url: string;
  worth: number | null;
  startsAt: string;
  endsAt: string;
}

export interface Catalog {
  updatedAt: string | null; // when prices were last fetched
  usdInr: number | null; // exchange rate used for GOG estimates
  games: Game[];
  giveaways: Giveaway[]; // live and upcoming, plus the last 30 days of ended ones
}

export interface PricePoint {
  store: StoreId;
  date: string; // YYYY-MM-DD the store's price changed to `price`
  price: number;
}

export interface User {
  id: number;
  name: string;
  avatar: string | null;
}

export interface WishItem {
  addedAt: string;
  target: number | null;
  alerts: boolean;
}

export interface Me {
  user: User | null;
  termsVersion: number | null; // the terms version this player agreed to; null when signed out
  wishlist: Record<string, WishItem>;
  freeAlerts: boolean;
  readAlerts: string[];
  moderator: boolean; // can review reported posts at /moderation
  votes: string[]; // games this player upvoted whose vote still counts (Hot deals)
}

export interface Review {
  id: number;
  user: User;
  recommended: boolean;
  hours: number | null;
  text: string;
  at: string;
}

export interface Comment {
  id: number;
  user: User | null; // null once deleted; the comment stays only to hold its replies
  deleted: boolean;
  text: string;
  at: string;
  replies: Comment[];
}

/** A review or comment with open reports, as the moderation page sees it. */
export interface ReportedPost {
  kind: 'review' | 'comment';
  id: number;
  game: { slug: string; title: string };
  author: string;
  text: string;
  recommended: boolean | null; // reviews only
  at: string;
  reports: number;
  reasons: { fake: number; spam: number; abuse: number; other: number };
  lastReport: string;
  hidden: boolean; // reported enough to be hidden from everyone else
}

export interface SteamHit {
  appId: number;
  title: string;
  image: string | null;
  price: number | null; // whole rupees on Steam India
  slug: string | null; // set when we already track it
}

/** What importing a Steam wishlist did. */
export interface SteamImport {
  onSteam: number; // games on the Steam wishlist
  considered: number; // the top of it we looked at (the first 1,000 by the player's ranking)
  added: number; // newly on the INRcade wishlist
  alreadyThere: number;
  newGames: number; // of those, games INRcade didn't track before
  notSold: number; // not on sale in India yet (unreleased, or not sold here)
  notGames: number; // free to play, not a game, or no longer on Steam
  later: number; // past this import's limit; importing again adds them
  games: Game[]; // the newly tracked games, for the catalogue
  me: Me;
}

/** Hot deals: upvotes per game over the last 24 hours, counting only deals that are still on. */
export interface VoteCounts {
  counts: Record<string, number>;
}

/** The answer to an upvote: fresh counts, and the games this player's votes count for. */
export interface VoteState extends VoteCounts {
  mine: string[];
}

export const LIMITS = {
  reviewMin: 20,
  reviewMax: 4000,
  commentMax: 2000,
  targetMax: 100000,
} as const;

/** A game sold on Xbox in India, from the daily list (worker/xbox.ts). `slug` is our page for its PC version, if any. */
export interface XboxGame {
  id: string;
  path: string;
  title: string;
  developer: string | null;
  image: string | null;
  genre: string | null;
  price: number;
  base: number;
  endsAt: string | null;
  pc: 0 | 1; // Xbox Play Anywhere: the same purchase also plays on PC
  ratings: number;
  stars: number | null; // out of 5
  released: string | null; // YYYY-MM-DD
  slug: string | null;
  checkedAt: string | null;
}

/** The same game in /api/xbox, which lists thousands: values only, in this order, without the picture. */
export type XboxRow = [
  id: string,
  title: string,
  developer: string | null,
  genre: string | null,
  price: number,
  base: number,
  endsAt: string | null,
  pc: 0 | 1,
  ratings: number,
  stars: number | null,
  released: string | null,
  slug: string | null,
];

/** What a game looks like: addresses on the store's own servers. */
export interface Media {
  videos: { title: string; poster: string | null; src: string }[]; // src is an HLS playlist
  shots: { thumb: string; full: string }[];
}
