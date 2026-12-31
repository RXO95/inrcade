// Calls to the stores' public endpoints. Each returns plain data; refresh.ts writes it to D1.
// Checked on 30 Oct 2026:
//  - Steam appdetails with cc=in returns INR, and accepts many app IDs when filtered to price_overview.
//  - Epic's catalogue search is behind a bot challenge; only its free-games feed is reachable from a server.
//  - GOG charges Indian buyers in USD, so its prices are converted with the day's rate and labelled.
// Checked on 2 Nov 2026:
//  - Steam's appreviews endpoint redirects to the store's home page.
//  - Microsoft's product details run to 50 KB a product, too much to fetch for all ~500 Game Pass games, so Game Pass
//    is matched by product id against the ids found while pricing the game on Microsoft Store.
// Checked on 3 Nov 2026:
//  - Steam's store browse API (IStoreBrowseService/GetItems) answers without a key: name, developer, cover, tags and
//    review score for 100 apps a request. Its search results (filter=topsellers, json=1) rank 6,600 games for India.
//  - Steam's wishlist API (IWishlistService/GetWishlist) answers without a key for public profiles, and returns an
//    empty response for private ones.
import { msOnPc, msOnXbox, msPlayAnywhere, msPrice, normalizeTitle, type MsProduct } from '../../shared/microsoft';
import type { Media } from '../../shared/types';

export { normalizeTitle };

const UA = 'INRcade price tracker (+https://inrcade.in)';

/** A store answered with an error status. */
export class StoreError extends Error {
  constructor(host: string, readonly status: number) {
    super(`${host} answered ${status}`);
  }
}

async function getJson<T>(url: string): Promise<T> {
  const res = await fetch(url, { headers: { 'User-Agent': UA, Accept: 'application/json' } });
  if (!res.ok) throw new StoreError(new URL(url).host, res.status);
  return (await res.json()) as T;
}

// ---------- Steam ----------

export interface SteamPrice {
  appId: number;
  price: number; // paise
  base: number; // paise
}

/** Current INR prices for up to ~50 apps in one request. Free or unavailable apps are left out. */
export async function steamPrices(appIds: number[]): Promise<SteamPrice[]> {
  if (appIds.length === 0) return [];
  type R = Record<string, { success: boolean; data?: { price_overview?: { currency: string; initial: number; final: number } } | [] }>;
  const data = await getJson<R>(`https://store.steampowered.com/api/appdetails?appids=${appIds.join(',')}&cc=in&filters=price_overview`);
  const out: SteamPrice[] = [];
  for (const id of appIds) {
    const po = (data[id]?.data as { price_overview?: { currency: string; initial: number; final: number } } | undefined)?.price_overview;
    if (po && po.currency === 'INR') out.push({ appId: id, price: po.final, base: po.initial });
  }
  return out;
}

export interface SteamSpecial {
  appId: number;
  title: string;
  image: string | null;
}

/** Games Steam features for India right now (specials, top sellers, new releases); used to discover games to track. */
export async function steamFeatured(): Promise<SteamSpecial[]> {
  type Item = { id: number; type: number; name: string; header_image?: string; currency?: string };
  type R = Record<'specials' | 'top_sellers' | 'new_releases', { items?: Item[] } | undefined>;
  const d = await getJson<R>('https://store.steampowered.com/api/featuredcategories?cc=in&l=english');
  const seen = new Set<number>();
  const out: SteamSpecial[] = [];
  for (const i of [...(d.specials?.items ?? []), ...(d.top_sellers?.items ?? []), ...(d.new_releases?.items ?? [])]) {
    // type 0 is a game; free-to-play games have no currency and nothing to track.
    if (i.type !== 0 || i.currency !== 'INR' || seen.has(i.id)) continue;
    seen.add(i.id);
    out.push({ appId: i.id, title: i.name, image: i.header_image ?? null });
  }
  return out;
}

export interface SteamDetails {
  type: string; // game | dlc | music | demo ...
  title: string;
  developer: string | null;
  year: number | null;
  genres: string[];
  image: string | null;
  price: { final: number; initial: number } | null; // paise, INR; null when free or not sold in India
}

export async function steamDetails(appId: number): Promise<SteamDetails | null> {
  type R = Record<
    string,
    {
      success: boolean;
      data?: {
        type: string;
        name: string;
        developers?: string[];
        release_date?: { date?: string };
        genres?: { description: string }[];
        header_image?: string;
        price_overview?: { currency: string; final: number; initial: number };
      };
    }
  >;
  const d = (await getJson<R>(`https://store.steampowered.com/api/appdetails?appids=${appId}&cc=in&l=english`))[appId];
  if (!d?.success || !d.data) return null;
  const year = Number((d.data.release_date?.date ?? '').match(/(19|20)\d\d/)?.[0]) || null;
  const po = d.data.price_overview;
  return {
    type: d.data.type,
    title: d.data.name,
    developer: d.data.developers?.[0] ?? null,
    year,
    genres: (d.data.genres ?? []).map((g) => g.description).slice(0, 3),
    image: d.data.header_image ?? null,
    price: po && po.currency === 'INR' ? { final: po.final, initial: po.initial } : null,
  };
}

/** Games ranked by Steam's India top sellers, 100 from position `start` (0-based). Games only, no DLC. */
export async function steamTopSellers(start: number): Promise<number[]> {
  type R = { items?: { logo?: string }[] };
  const d = await getJson<R>(`https://store.steampowered.com/search/results/?filter=topsellers&cc=in&category1=998&json=1&start=${start}&count=100`);
  // The list only carries name and capsule picture; the app id is in the picture's path.
  return (d.items ?? []).map((i) => Number(i.logo?.match(/\/apps\/(\d+)\//)?.[1])).filter((n) => n > 0);
}

export interface SteamItem {
  appId: number;
  title: string;
  isGame: boolean;
  free: boolean;
  developer: string | null;
  year: number | null;
  image: string | null;
  tags: string[]; // names from TAG_NAMES, most-voted first
  rating: { up: number; down: number } | null;
}

/**
 * Name, developer, cover, tags and review score for up to 100 apps in one request (Steam's store browse API).
 * Apps Steam doesn't know are left out.
 */
export async function steamItems(appIds: number[], tagNames: Record<number, string>): Promise<SteamItem[]> {
  if (appIds.length === 0) return [];
  type Item = {
    appid?: number;
    success?: number;
    name?: string;
    type?: number;
    is_free?: boolean;
    basic_info?: { developers?: { name: string }[] };
    release?: { steam_release_date?: number };
    assets?: { asset_url_format?: string; header?: string };
    tagids?: number[];
    reviews?: { summary_filtered?: { review_count?: number; percent_positive?: number } };
  };
  const input = {
    ids: appIds.map((appid) => ({ appid })),
    context: { language: 'english', country_code: 'IN' },
    data_request: { include_basic_info: true, include_assets: true, include_tag_count: 20, include_reviews: true, include_release: true },
  };
  const d = await getJson<{ response?: { store_items?: Item[] } }>(
    `https://api.steampowered.com/IStoreBrowseService/GetItems/v1/?input_json=${encodeURIComponent(JSON.stringify(input))}`,
  );
  const out: SteamItem[] = [];
  for (const i of d.response?.store_items ?? []) {
    if (i.success !== 1 || !i.appid || !i.name) continue;
    const a = i.assets;
    const reviews = i.reviews?.summary_filtered;
    const count = reviews?.review_count ?? 0;
    const up = Math.round((count * (reviews?.percent_positive ?? 0)) / 100);
    const released = i.release?.steam_release_date;
    out.push({
      appId: i.appid,
      title: i.name,
      isGame: i.type === 0,
      free: !!i.is_free,
      developer: i.basic_info?.developers?.[0]?.name ?? null,
      year: released ? new Date(released * 1000).getUTCFullYear() : null,
      // Newer games keep their pictures under a hashed folder, so the path must come from Steam.
      image: a?.asset_url_format && a.header ? `https://shared.akamai.steamstatic.com/store_item_assets/${a.asset_url_format.replace('${FILENAME}', a.header)}` : null,
      tags: (i.tagids ?? []).map((t) => tagNames[t]).filter(Boolean),
      rating: count > 0 ? { up, down: count - up } : null,
    });
  }
  return out;
}

const MAX_VIDEOS = 3;
const MAX_SHOTS = 12;

/** A game's trailers and screenshots, leaving out what Steam marks as not for all ages. */
export async function steamMedia(appId: number): Promise<Media> {
  type Trailer = { trailer_name?: string; all_ages?: boolean; screenshot_medium?: string; adaptive_trailers?: { cdn_path: string; encoding: string }[] };
  type Item = { trailers?: { highlights?: Trailer[]; other_trailers?: Trailer[] }; screenshots?: { all_ages_screenshots?: { filename: string }[] } };
  const input = { ids: [{ appid: appId }], context: { language: 'english', country_code: 'IN' }, data_request: { include_trailers: true, include_screenshots: true } };
  const d = await getJson<{ response?: { store_items?: Item[] } }>(`https://api.steampowered.com/IStoreBrowseService/GetItems/v1/?input_json=${encodeURIComponent(JSON.stringify(input))}`);
  const item = d.response?.store_items?.[0];
  const pictures = 'https://shared.akamai.steamstatic.com/store_item_assets/';
  const videos = [...(item?.trailers?.highlights ?? []), ...(item?.trailers?.other_trailers ?? [])].flatMap((t) => {
    const hls = t.adaptive_trailers?.find((a) => a.encoding === 'hls_h264');
    if (!hls || t.all_ages === false) return [];
    return [{ title: t.trailer_name || 'Trailer', poster: t.screenshot_medium ? `${pictures}steam/apps/${t.screenshot_medium}` : null, src: `https://video.akamai.steamstatic.com/store_trailers/${hls.cdn_path}` }];
  });
  const shots = (item?.screenshots?.all_ages_screenshots ?? []).map(({ filename }) => ({
    // Steam keeps smaller copies beside the original, whose files run to a megabyte.
    thumb: pictures + filename.replace(/\.jpg/, '.600x338.jpg'),
    full: pictures + filename.replace(/\.jpg/, '.1920x1080.jpg'),
  }));
  return { videos: videos.slice(0, MAX_VIDEOS), shots: shots.slice(0, MAX_SHOTS) };
}

/** The 64-bit Steam id behind a custom profile name (steamcommunity.com/id/<name>), or null if there's no such profile. */
export async function steamVanityId(name: string): Promise<string | null> {
  const res = await fetch(`https://steamcommunity.com/id/${encodeURIComponent(name)}/?xml=1`, { headers: { 'User-Agent': UA } });
  if (!res.ok) throw new Error(`steamcommunity.com answered ${res.status}`);
  return (await res.text()).match(/<steamID64>(\d{17})<\/steamID64>/)?.[1] ?? null;
}

/** App ids on a public Steam wishlist, highest priority first. Empty when the wishlist is private or empty. */
export async function steamWishlist(steamId: string): Promise<number[]> {
  type R = { response?: { items?: { appid: number; priority?: number }[] } };
  const d = await getJson<R>(`https://api.steampowered.com/IWishlistService/GetWishlist/v1/?steamid=${steamId}`);
  // Priority 0 means "not ranked"; those go after the ranked ones.
  const rank = (p?: number) => (p ? p : Number.MAX_SAFE_INTEGER);
  return (d.response?.items ?? []).sort((a, b) => rank(a.priority) - rank(b.priority)).map((i) => i.appid);
}

export interface SteamSearchHit {
  appId: number;
  title: string;
  image: string | null;
  price: number | null; // whole rupees
}

/** Steam's own store search, priced for India. Soundtracks and artbooks are left out. */
export async function steamSearch(term: string): Promise<SteamSearchHit[]> {
  type R = { items?: { type: string; id: number; name: string; tiny_image?: string; price?: { currency: string; final: number } }[] };
  const d = await getJson<R>(`https://store.steampowered.com/api/storesearch/?term=${encodeURIComponent(term)}&cc=in&l=english`);
  return (d.items ?? [])
    .filter((i) => i.type === 'app' && !/soundtrack|\bost\b|artbook|wallpaper/i.test(i.name))
    .map((i) => ({
      appId: i.id,
      title: i.name,
      image: i.tiny_image ?? null,
      price: i.price?.currency === 'INR' ? Math.round(i.price.final / 100) : null,
    }));
}

// ---------- Epic ----------

export interface EpicGiveaway {
  id: string;
  title: string;
  image: string | null;
  url: string;
  worth: number; // paise
  startsAt: string;
  endsAt: string;
}

/** Games Epic is giving away to keep, now and next, priced for India. */
export async function epicGiveaways(): Promise<EpicGiveaway[]> {
  interface Offer { startDate: string; endDate: string; discountSetting?: { discountPercentage?: number } }
  interface El {
    id: string;
    title: string;
    productSlug?: string | null;
    offerMappings?: { pageSlug: string; pageType: string }[] | null;
    catalogNs?: { mappings?: { pageSlug: string; pageType: string }[] | null };
    keyImages?: { type: string; url: string }[];
    price?: { totalPrice?: { currencyCode: string; originalPrice: number } };
    promotions?: { promotionalOffers?: { promotionalOffers: Offer[] }[]; upcomingPromotionalOffers?: { promotionalOffers: Offer[] }[] } | null;
  }
  const d = await getJson<{ data: { Catalog: { searchStore: { elements: El[] } } } }>(
    'https://store-site-backend-static-ipv4.ak.epicgames.com/freeGamesPromotions?locale=en-US&country=IN&allowCountries=IN',
  );
  const out: EpicGiveaway[] = [];
  for (const e of d.data.Catalog.searchStore.elements) {
    const offers = [
      ...(e.promotions?.promotionalOffers ?? []).flatMap((p) => p.promotionalOffers),
      ...(e.promotions?.upcomingPromotionalOffers ?? []).flatMap((p) => p.promotionalOffers),
    ];
    // Free to keep means a 100% discount (discountPercentage is the share you pay: 0).
    const free = offers.filter((o) => o.discountSetting?.discountPercentage === 0);
    const slug = e.catalogNs?.mappings?.find((m) => m.pageType === 'productHome')?.pageSlug ?? e.offerMappings?.[0]?.pageSlug ?? e.productSlug?.replace(/\/home$/, '');
    const raw = e.keyImages?.find((k) => k.type === 'OfferImageWide')?.url ?? e.keyImages?.find((k) => k.type === 'DieselStoreFrontWide')?.url ?? e.keyImages?.[0]?.url ?? null;
    // Epic's originals can be 4 MB; its CDN serves a 640×360 JPEG of about 40 KB instead.
    const image = raw && !raw.includes('?') ? `${raw}?resize=1&w=640&h=360&quality=medium` : raw;
    for (const o of free) {
      out.push({
        id: `epic:${e.id}:${o.startDate.slice(0, 10)}`,
        title: e.title,
        image,
        url: slug ? `https://store.epicgames.com/en-US/p/${slug}` : 'https://store.epicgames.com/en-US/free-games',
        worth: e.price?.totalPrice?.currencyCode === 'INR' ? e.price.totalPrice.originalPrice : 0,
        startsAt: new Date(o.startDate).toISOString(),
        endsAt: new Date(o.endDate).toISOString(),
      });
    }
  }
  return out;
}

// ---------- GOG ----------

export interface GogMatch {
  id: number;
  slug: string;
  price: number; // cents, USD
  base: number; // cents, USD
}

/** Finds the game on GOG by exact (normalised) title and returns its USD price for India. */
export async function gogLookup(title: string): Promise<GogMatch | null> {
  type R = { products?: { id: string; title: string; slug: string; price?: { finalMoney?: { amount: string; currency: string }; baseMoney?: { amount: string } } }[] };
  const q = encodeURIComponent(`like:${title}`);
  const d = await getJson<R>(`https://catalog.gog.com/v1/catalog?limit=8&query=${q}&productType=in%3Agame%2Cpack&countryCode=IN&currencyCode=USD&locale=en-US`);
  const want = normalizeTitle(title);
  const hit = (d.products ?? []).find((p) => normalizeTitle(p.title) === want);
  if (!hit?.price?.finalMoney || hit.price.finalMoney.currency !== 'USD') return null;
  return {
    id: Number(hit.id),
    slug: hit.slug,
    price: Math.round(Number(hit.price.finalMoney.amount) * 100),
    base: Math.round(Number(hit.price.baseMoney?.amount ?? hit.price.finalMoney.amount) * 100),
  };
}

// ---------- Microsoft Store ----------

export interface MsMatch {
  id: string;
  price: number; // rupees, may have paise
  base: number;
  endsAt: string | null;
}

/** The game's Xbox console version. */
export interface XboxMatch extends MsMatch {
  pc: boolean; // Xbox Play Anywhere: the same purchase also plays on PC
}

/**
 * Finds the game on Microsoft Store India by exact title (or its Standard Edition) and prices its PC and Xbox versions,
 * which are often separate products with their own prices.
 * `family` is every product id for the game and its editions, which is how PC Game Pass lists it.
 */
export async function msLookup(title: string): Promise<{ match: MsMatch | null; xbox: XboxMatch | null; family: string[] }> {
  type Suggest = { Results?: { Products: { ProductId: string; Title: string; Type: string }[] }[] };
  const s = await getJson<Suggest>(
    `https://displaycatalog.mp.microsoft.com/v7.0/productFamilies/autosuggest?market=IN&languages=en-IN&query=${encodeURIComponent(title)}&productFamilyNames=Games`,
  );
  const want = normalizeTitle(title);
  // normalizeTitle leaves only letters, digits and spaces, so `want` is safe inside a pattern.
  const edition = new RegExp(`^${want}( [a-z0-9 ]*edition| for windows| windows| pc)?$`);
  // The names the game itself goes by, best first: some publishers put the console in the title ("… for Xbox Series X|S").
  const names = [new RegExp(`^${want}$`), new RegExp(`^${want} standard edition$`), new RegExp(`^${want}( standard edition)?( for)? xbox( one| series x s| one and xbox series x s| one xbox series x s)?$`)];
  const rank = (t: string) => names.findIndex((n) => n.test(normalizeTitle(t)));
  const games = (s.Results ?? []).flatMap((r) => r.Products).filter((p) => p.Type === 'Game');
  const family = [...new Set(games.filter((p) => edition.test(normalizeTitle(p.Title))).map((p) => p.ProductId))];
  const ids = games
    .filter((p) => rank(p.Title) >= 0)
    .sort((a, b) => rank(a.Title) - rank(b.Title))
    .map((p) => p.ProductId)
    .slice(0, 4);
  if (ids.length === 0) return { match: null, xbox: null, family };
  const d = await getJson<{ Products: MsProduct[] }>(`https://displaycatalog.mp.microsoft.com/v7.0/products?bigIds=${ids.join(',')}&market=IN&languages=en-IN`);
  // The base product is often unpriced and its Standard Edition carries the price; what it plays on can sit on either.
  const products = ids.map((id) => d.Products.find((p) => p.ProductId === id)).filter((p): p is MsProduct => !!p);
  let match: MsMatch | null = null;
  let xbox: XboxMatch | null = null;
  for (const p of products) {
    const pcPrice = msOnPc(p) ? msPrice(p) : null;
    if (pcPrice) match ??= { id: p.ProductId, ...pcPrice };
    const xboxPrice = msOnXbox(p) ? msPrice(p, 'Windows.Xbox') : null;
    if (xboxPrice) xbox ??= { id: p.ProductId, ...xboxPrice, pc: msPlayAnywhere(p) };
  }
  return { match, xbox, family };
}

/**
 * An Xbox game's trailers and screenshots. Most trailers the catalogue lists are on a server that no longer has them
 * (cdn-dynmedia-1.microsoft.com answered 404 for all of 196 tried on 31 Dec 2026), so only the newer server's count.
 */
export async function xboxMedia(id: string): Promise<Media> {
  const d = await getJson<{ Products: MsProduct[] }>(`https://displaycatalog.mp.microsoft.com/v7.0/products?bigIds=${encodeURIComponent(id)}&market=IN&languages=en-IN`);
  const about = d.Products[0]?.LocalizedProperties[0];
  const picture = (uri: string | undefined, width: number) => (uri?.startsWith('//store-images.s-microsoft.com/') ? `https:${uri}?w=${width}` : null);
  const videos = (about?.CMSVideos ?? []).flatMap((v) =>
    v.HLS?.startsWith('https://cdn.trailers.xboxservices.com/') ? [{ title: v.Caption || 'Trailer', poster: picture(v.PreviewImage?.Uri, 600), src: v.HLS }] : [],
  );
  // A game sold for several devices lists its screenshots once for each ("Desktop/1", "Xbox/1"), often the same files.
  const all = (about?.Images ?? []).filter((i) => i.ImagePurpose === 'Screenshot');
  const forXbox = all.filter((i) => i.ImagePositionInfo?.startsWith('Xbox/'));
  const shots = [...new Set((forXbox.length ? forXbox : all).map((i) => i.Uri))].flatMap((uri) => {
    const [thumb, full] = [picture(uri, 600), picture(uri, 1600)];
    return thumb && full ? [{ thumb, full }] : [];
  });
  return { videos: videos.slice(0, MAX_VIDEOS), shots: shots.slice(0, MAX_SHOTS) };
}

/** Microsoft Store product ids of every PC game in PC Game Pass for India (about 500). */
export async function gamePassIds(): Promise<string[]> {
  // "All PC Games", the list xbox.com/play shows for PC Game Pass.
  const d = await getJson<{ id?: string }[]>('https://catalog.gamepass.com/sigls/v2?id=fdd9e2a7-0fee-49f6-ad69-4354098401ff&language=en-us&market=IN');
  return d.flatMap((x) => (x.id ? [x.id] : []));
}

// ---------- Exchange rate ----------

/** USD to INR, from a free daily feed. */
export async function usdToInr(): Promise<number | null> {
  const d = await getJson<{ result: string; rates?: Record<string, number> }>('https://open.er-api.com/v6/latest/USD');
  const r = d.rates?.INR;
  return d.result === 'success' && r && r > 10 && r < 1000 ? r : null;
}
