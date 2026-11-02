// Fetches Epic's public storefront feed for India, keeps the base games with a rupee price,
// and posts them to the GamingINR Worker. Run by .github/workflows/epic-prices.yml every 3 hours.
//   GAMINGINR_URL=https://… INGEST_SECRET=… node scripts/epic-feed.mjs
const url = process.env.GAMINGINR_URL;
const secret = process.env.INGEST_SECRET;
if (!url || !secret) {
  console.error('Set GAMINGINR_URL and INGEST_SECRET.');
  process.exit(1);
}

const FEED = 'https://store-site-backend-static-ipv4.ak.epicgames.com/storefrontLayout?locale=en-US&country=IN';
const res = await fetch(FEED, { headers: { Accept: 'application/json' } });
if (!res.ok) throw new Error(`Epic feed answered ${res.status}`);
const feed = await res.json();

const offers = new Map();
(function walk(o) {
  if (Array.isArray(o)) return o.forEach(walk);
  if (!o || typeof o !== 'object') return;
  const total = o.price?.totalPrice;
  if (o.offerType === 'BASE_GAME' && total?.currencyCode === 'INR' && total.discountPrice > 0 && !offers.has(o.id)) {
    const slug =
      o.catalogNs?.mappings?.find((m) => m.pageType === 'productHome')?.pageSlug ??
      o.offerMappings?.find((m) => m.pageType === 'productHome')?.pageSlug ??
      o.productSlug?.replace(/\/home$/, '') ??
      null;
    const raw = o.keyImages?.find((k) => k.type === 'OfferImageWide')?.url ?? o.keyImages?.find((k) => k.type === 'DieselStoreFrontWide')?.url ?? null;
    const ends = (o.price.lineOffers ?? []).flatMap((l) => l.appliedRules ?? []).map((r) => r.endDate).filter(Boolean).sort()[0] ?? null;
    offers.set(o.id, {
      id: o.id,
      title: o.title.trim(),
      slug,
      image: raw && !raw.includes('?') ? `${raw}?resize=1&w=640&h=360&quality=medium` : raw,
      developer: o.developerDisplayName ?? o.seller?.name ?? null,
      price: total.discountPrice,
      base: total.originalPrice,
      endsAt: total.discountPrice < total.originalPrice ? ends : null,
    });
  }
  Object.values(o).forEach(walk);
})(feed);

const body = JSON.stringify({ offers: [...offers.values()] });
const post = await fetch(new URL('/api/ingest/epic', url), {
  method: 'POST',
  headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${secret}` },
  body,
});
const text = await post.text();
console.log(`Epic feed: ${offers.size} priced base games → ${post.status} ${text}`);
if (!post.ok) process.exit(1);
