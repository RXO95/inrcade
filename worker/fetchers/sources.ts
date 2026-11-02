// Calls to the stores' public endpoints. Each returns plain data; refresh.ts writes it to D1.
// Checked on 30 Oct 2026:
//  - Steam appdetails with cc=in returns INR, and accepts many app IDs when filtered to price_overview.
//  - Epic's catalogue search is behind a bot challenge; only its free-games feed is reachable from a server.
//  - GOG charges Indian buyers in USD, so its prices are converted with the day's rate and labelled.
// Checked on 2 Nov 2026:
//  - Steam's appreviews endpoint redirects to the store's home page; its review histogram answers, with monthly totals.
//  - Microsoft's product details run to 50 KB a product, too much to fetch for all ~500 Game Pass games, so Game Pass
//    is matched by product id against the ids found while pricing the game on Microsoft Store.

const UA = 'GamingINR price tracker (+https://github.com/)';

async function getJson<T>(url: string): Promise<T> {
  const res = await fetch(url, { headers: { 'User-Agent': UA, Accept: 'application/json' } });
  if (!res.ok) throw new Error(`${new URL(url).host} answered ${res.status}`);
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

export interface SteamRating {
  up: number;
  down: number;
}

/** Every Steam review's thumbs up or down, summed from Steam's monthly review histogram. Null when the game has none. */
export async function steamRating(appId: number): Promise<SteamRating | null> {
  type R = { success: number; results?: { rollups?: { recommendations_up: number; recommendations_down: number }[] } };
  const d = await getJson<R>(`https://store.steampowered.com/appreviewhistogram/${appId}?l=english&review_score_preference=0`);
  if (d.success !== 1 || !d.results?.rollups) return null;
  let up = 0;
  let down = 0;
  for (const r of d.results.rollups) {
    up += r.recommendations_up;
    down += r.recommendations_down;
  }
  return up + down > 0 ? { up, down } : null;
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

export const normalizeTitle = (t: string) =>
  t
    .toLowerCase()
    .replace(/[®™©]/g, '')
    .replace(/[’']/g, '')
    .replace(/&/g, 'and')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();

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

interface MsAvailability {
  Actions?: string[];
  Conditions?: { StartDate?: string; EndDate?: string };
  OrderManagementData?: { Price?: { CurrencyCode: string; ListPrice: number; MSRP: number } };
}
interface MsProduct {
  ProductId: string;
  ProductKind: string;
  LocalizedProperties: { ProductTitle: string }[];
  Properties?: { Attributes?: { Name: string }[] };
  DisplaySkuAvailabilities: { Sku: { Properties?: { Packages?: { PlatformDependencies?: { PlatformName: string }[] }[] } }; Availabilities: MsAvailability[] }[];
}

/** Sold for Windows PCs: a desktop package, or Xbox Play Anywhere (one purchase for Xbox and PC). */
function msOnPc(p: MsProduct) {
  if ((p.Properties?.Attributes ?? []).some((a) => a.Name === 'XPA')) return true;
  return p.DisplaySkuAvailabilities.some((s) => (s.Sku.Properties?.Packages ?? []).some((pk) => (pk.PlatformDependencies ?? []).some((d) => d.PlatformName === 'Windows.Desktop')));
}

/** The price you can buy at right now, the regular price, and when a sale ends. */
function msPrice(p: MsProduct, now = Date.now()) {
  let best: { price: number; base: number; endsAt: string | null } | null = null;
  for (const s of p.DisplaySkuAvailabilities) {
    for (const a of s.Availabilities) {
      const pr = a.OrderManagementData?.Price;
      if (!pr || pr.CurrencyCode !== 'INR' || !a.Actions?.includes('Purchase') || pr.ListPrice <= 0) continue;
      const start = a.Conditions?.StartDate ? Date.parse(a.Conditions.StartDate) : 0;
      const end = a.Conditions?.EndDate ? Date.parse(a.Conditions.EndDate) : Infinity;
      if (start > now || end < now) continue;
      if (!best || pr.ListPrice < best.price) {
        best = { price: pr.ListPrice, base: Math.max(pr.MSRP, pr.ListPrice), endsAt: pr.ListPrice < pr.MSRP && end < Date.parse('9000-01-01') ? new Date(end).toISOString() : null };
      }
    }
  }
  return best;
}

/**
 * Finds the PC game on Microsoft Store India by exact title (or its Standard Edition) and prices it.
 * `family` is every product id for the game and its editions, which is how PC Game Pass lists it.
 */
export async function msLookup(title: string): Promise<{ match: MsMatch | null; family: string[] }> {
  type Suggest = { Results?: { Products: { ProductId: string; Title: string; Type: string }[] }[] };
  const s = await getJson<Suggest>(
    `https://displaycatalog.mp.microsoft.com/v7.0/productFamilies/autosuggest?market=IN&languages=en-IN&query=${encodeURIComponent(title)}&productFamilyNames=Games`,
  );
  const want = normalizeTitle(title);
  const names = [want, `${want} standard edition`];
  // normalizeTitle leaves only letters, digits and spaces, so `want` is safe inside a pattern.
  const edition = new RegExp(`^${want}( [a-z0-9 ]*edition| for windows| windows| pc)?$`);
  const games = (s.Results ?? []).flatMap((r) => r.Products).filter((p) => p.Type === 'Game');
  const family = [...new Set(games.filter((p) => edition.test(normalizeTitle(p.Title))).map((p) => p.ProductId))];
  const ids = games
    .filter((p) => names.includes(normalizeTitle(p.Title)))
    .sort((a, b) => names.indexOf(normalizeTitle(a.Title)) - names.indexOf(normalizeTitle(b.Title)))
    .map((p) => p.ProductId)
    .slice(0, 4);
  if (ids.length === 0) return { match: null, family };
  const d = await getJson<{ Products: MsProduct[] }>(`https://displaycatalog.mp.microsoft.com/v7.0/products?bigIds=${ids.join(',')}&market=IN&languages=en-IN`);
  // The base product is often unpriced and its Standard Edition carries the price; PC status can sit on either.
  const products = ids.map((id) => d.Products.find((p) => p.ProductId === id)).filter((p): p is MsProduct => !!p);
  if (!products.some(msOnPc)) return { match: null, family };
  for (const p of products) {
    const price = msPrice(p);
    if (price && msOnPc(p)) return { match: { id: p.ProductId, ...price }, family };
  }
  return { match: null, family };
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
