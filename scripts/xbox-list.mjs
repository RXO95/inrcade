// Builds the list of every Xbox game Microsoft sells in India for a rupee price, and posts it to the INRcade Worker.
// Run daily by .github/workflows/xbox-prices.yml. The games come from Xbox's own sitemap for India, which its
// robots.txt offers to crawlers; their prices from the catalogue the Worker already uses.
//   INRCADE_URL=https://… INGEST_SECRET=… node scripts/xbox-list.mjs
//   XBOX_OUT=list.json node scripts/xbox-list.mjs       writes the list to a file instead of posting it
//   XBOX_STATE=seen.json                                 remembers what isn't a priced game, so most runs ask for less
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { pathToFileURL } from 'node:url';
import { msOnXbox, msPlayAnywhere, msPrice, normalizeTitle, xboxPath } from '../shared/microsoft.ts';

const SITEMAP = 'https://www.xbox.com/sitemap.xml';
const PRODUCTS = 'https://displaycatalog.mp.microsoft.com/v7.0/products?market=IN&languages=en-IN&bigIds=';
const BATCH = 20; // products per request, the most the catalogue answers
const AT_ONCE = 4;
const POST = 400; // games per post

const pause = (ms) => new Promise((r) => setTimeout(r, ms));

/** Fetches with a time limit, trying again twice when the store is busy. */
async function get(url) {
  for (let attempt = 1; ; attempt++) {
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(30_000) });
      if (res.ok) return res;
      throw new Error(`${new URL(url).host} answered ${res.status}`);
    } catch (e) {
      if (attempt === 3) throw e;
      await pause(attempt * 2000);
    }
  }
}

async function inParallel(items, fn) {
  const queue = [...items];
  await Promise.all(Array.from({ length: AT_ONCE }, async () => {
    while (queue.length) await fn(queue.shift());
  }));
}

/** Every product id in Xbox's sitemap for India: games, and also their add-ons, which are told apart later. */
async function sitemapIds() {
  const index = await (await get(SITEMAP)).text();
  const files = [...index.matchAll(/<loc>([^<]*\/pdp-en-IN-sitemap-[^<]*)/g)].map((m) => m[1]);
  if (files.length === 0) throw new Error('Xbox’s sitemap lists no pages for India.');
  const ids = new Set();
  for (const file of files) {
    let body = Buffer.from(await (await get(file)).arrayBuffer());
    if (body[0] === 0x1f && body[1] === 0x8b) body = gunzipSync(body);
    for (const m of body.toString().matchAll(/<loc>[^<]*\/games\/store\/[^/<]+\/([a-z0-9]{12})/gi)) ids.add(m[1].toUpperCase());
  }
  return ids;
}

const IMAGES = 'store-images.s-microsoft.com/image/';
const image = (images) => {
  const found = ['TitledHeroArt', 'SuperHeroArt', 'Hero', 'BoxArt', 'Poster'].map((k) => images?.find((i) => i.ImagePurpose === k)?.Uri).find((u) => u?.includes(IMAGES));
  return found ? found.slice(found.indexOf(IMAGES) + IMAGES.length) : null;
};

const text = (t) => t?.replace(/[\s\u200b\ufeff]+/g, ' ').trim() || null;

/** One product as the site stores it, or null when it isn't a game sold on Xbox for rupees. */
export function xboxGame(p, now = Date.now()) {
  if (p.ProductKind !== 'Game' || !msOnXbox(p)) return null;
  const price = msPrice(p, 'Windows.Xbox', now);
  const about = p.LocalizedProperties?.[0];
  const title = text(about?.ProductTitle);
  if (!price || !title || title.length > 200) return null;
  const market = p.MarketProperties?.[0];
  const use = market?.UsageData?.find((u) => u.AggregateTimeSpan === 'AllTime');
  const released = market?.OriginalReleaseDate?.slice(0, 10) ?? '';
  return {
    id: p.ProductId,
    path: xboxPath(title, p.ProductId),
    title,
    developer: text(about.DeveloperName) ?? text(about.PublisherName),
    image: image(about.Images),
    genre: text(p.Properties?.Category),
    price: Math.round(price.price),
    base: Math.round(price.base),
    endsAt: price.endsAt,
    pc: msPlayAnywhere(p) ? 1 : 0,
    released: released > '1990' && released < '2100' ? released : null,
    ratings: use?.RatingCount ?? 0,
    stars: use?.RatingCount ? Math.round(use.AverageRating * 10) / 10 : null,
  };
}

/** The title without the console: "The Quarry for Xbox Series X|S" is The Quarry. */
export const plainTitle = (t) => normalizeTitle(t).replace(/( for)?( xbox)( (one|series x s|series x|series s|version|edition|and|xbox))*$/, '');

const EDITION = /^ .*\b(edition|bundle|pack|upgrade)$/;

/** Leaves out "Game: Deluxe Edition" when "Game" itself is on the list, as the site does for PC. */
export function withoutEditions(games) {
  const titles = new Set(games.map((g) => plainTitle(g.title)));
  return games.filter((g) => {
    const words = normalizeTitle(g.title).split(' ');
    for (let n = words.length - 1; n > 0; n--) {
      const start = words.slice(0, n).join(' ');
      if (titles.has(start) && EDITION.test(normalizeTitle(g.title).slice(start.length))) return false;
    }
    return true;
  });
}

/** Points each game at the site's page for its PC version. When Xbox sells it twice, the plainest title gets the link. */
export function linkPc(games, tracked) {
  const pages = new Map(tracked.map((g) => [normalizeTitle(g.title), g.slug]));
  const taken = new Set();
  const exact = (g) => (pages.has(normalizeTitle(g.title)) ? 0 : 1);
  const linked = new Map();
  for (const g of [...games].sort((a, b) => exact(a) - exact(b) || b.ratings - a.ratings)) {
    const slug = pages.get(normalizeTitle(g.title)) ?? pages.get(plainTitle(g.title)) ?? pages.get(plainTitle(g.title).replace(/ standard edition$/, ''));
    if (!slug || taken.has(slug)) continue;
    taken.add(slug);
    linked.set(g.id, slug);
  }
  return games.map((g) => ({ ...g, slug: linked.get(g.id) ?? null }));
}

async function main() {
  const { INRCADE_URL: site, INGEST_SECRET: secret, XBOX_OUT: out, XBOX_STATE: stateFile } = process.env;
  if (!out && (!site || !secret)) throw new Error('Set INRCADE_URL and INGEST_SECRET, or XBOX_OUT.');
  const home = site ?? 'https://inrcade.in';

  const listed = await sitemapIds();
  const list = await fetch(new URL('/api/xbox', home), { signal: AbortSignal.timeout(30_000) });
  if (!list.ok && list.status !== 404) throw new Error(`The site’s own list answered ${list.status}.`);
  const known = new Set(list.ok ? (await list.json()).games.map((g) => g[0]) : []);
  // Most of the sitemap is add-ons. Those are asked about again only once a week, a seventh of them each day.
  const others = new Set(stateFile && existsSync(stateFile) ? JSON.parse(readFileSync(stateFile, 'utf8')) : []);
  const today = Math.floor(Date.now() / 86400_000) % 7;
  const due = (id) => [...id].reduce((n, c) => n + c.charCodeAt(0), 0) % 7 === today;
  const ask = [...new Set([...listed, ...known])].filter((id) => !others.has(id) || due(id));

  const found = [];
  const unanswered = new Set();
  const batches = Array.from({ length: Math.ceil(ask.length / BATCH) }, (_, i) => ask.slice(i * BATCH, (i + 1) * BATCH));
  await inParallel(batches, async (ids) => {
    try {
      const { Products } = await (await get(PRODUCTS + ids.join(','))).json();
      const games = new Map(Products.map((p) => [p.ProductId, xboxGame(p)]));
      for (const id of ids) {
        const g = games.get(id);
        if (g) {
          found.push(g);
          others.delete(id);
        } else others.add(id);
      }
    } catch {
      for (const id of ids) unanswered.add(id);
    }
  });
  console.log(`Sitemap: ${listed.size} products. Asked about ${ask.length}: ${found.length} priced Xbox games, ${unanswered.size} unanswered.`);
  if (unanswered.size > ask.length / 10) throw new Error('Too many products went unanswered; keeping yesterday’s list.');

  const { games: tracked } = await (await get(new URL('/api/catalog', home))).json();
  const games = linkPc(withoutEditions(found), tracked);
  console.log(`${games.length} games after leaving out editions, ${games.filter((g) => g.slug).length} of them also on the site for PC.`);
  if (stateFile) writeFileSync(stateFile, JSON.stringify([...others]));
  if (out) return writeFileSync(out, JSON.stringify(games));

  const post = async (path, body) => {
    const res = await fetch(new URL(path, site), { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${secret}` }, body: JSON.stringify(body) });
    if (!res.ok) throw new Error(`${path} answered ${res.status}: ${(await res.text()).slice(0, 300)}`);
    return res.text();
  };
  for (let i = 0; i < games.length; i += POST) await post('/api/ingest/xbox', games.slice(i, i + POST));
  // Games missing from this list have left the store; ones Microsoft didn't answer for keep yesterday's price.
  console.log(await post('/api/ingest/xbox/finish', [...games.map((g) => g.id), ...[...known].filter((id) => unanswered.has(id))]));
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) await main();
