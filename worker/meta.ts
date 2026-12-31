// What search engines and link previews get. The site is a React app, so on its own every address would answer with the
// same empty page. Here each page gets its own title, description and canonical address, and its main content (prices,
// lists, links) as plain HTML inside the app's root. The app shows that content until its catalogue has loaded, then
// takes over. Addresses that don't exist answer 404.
import { discountPct, fmtDate, fmtIST, inr, priceLabel, usd } from '../shared/format';
import { GENRE_MIN_GAMES, GENRES, genreBySlug, inGenre } from '../shared/genres';
import { gameDesc, gameTitle, genreDesc, genreTitle, genreWord, NOT_FOUND, PAGES, priceSummary, SITE, STORE_NAME, isPreorder, xboxSummary, xboxTitle, xboxUrl } from '../shared/pages';
import type { Game, Offer } from '../shared/types';
import { gameBySlug, offerListed } from './api';
import type { Env } from './http';
import { getLists, type Listed, type Lists } from './lists';
import { xboxById, xboxTop } from './xbox';

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
/** JSON for a <script> block: "<" is escaped so no title can close the tag. */
const ld = (data: object) => `<script type="application/ld+json">${JSON.stringify({ '@context': 'https://schema.org', ...data }).replace(/</g, '\\u003c')}</script>`;

interface Page {
  path: string;
  title: string;
  desc: string;
  image?: string | null;
  noindex?: boolean;
  status?: number;
  /** The page's main content, as HTML. */
  body?: string;
  /** Structured data (schema.org) for the head. */
  data?: object[];
}

/** The site's frame, so the content sits where the app will put it. */
function frame(body: string) {
  const links = [
    ['/', 'Home'],
    ['/deals', 'Deals'],
    ['/xbox', 'Xbox games'],
    ['/hot-deals', 'Hot deals'],
    ['/free', 'Free games'],
    ['/genres', 'Genres'],
  ];
  return `<div class="shell"><aside class="sidebar"><a href="/" class="wordmark"><img src="/favicon.svg" width="26" height="26" alt=""><span translate="no"><b>INR</b>cade</span></a><nav class="nav">${links
    .map(([to, name]) => `<a href="${to}"><i class="nav-gap"></i>${name}</a>`)
    .join('')}</nav></aside><header class="topbar"></header><main class="main"><div class="page" id="server-page">${body}</div></main></div>`;
}

async function render(req: Request, env: Env, p: Page): Promise<Response> {
  // The built page, asked for without the visitor's If-None-Match: its ETag belongs to the empty file, which only changes
  // on a deploy, so honouring it would tell a returning crawler or browser that yesterday's prices are still current.
  const shell = await env.ASSETS.fetch(new Request(new URL('/', req.url), { method: req.method }));
  const headers = new Headers(shell.headers);
  headers.delete('ETag');
  headers.delete('Last-Modified');
  const url = new URL(p.path, env.APP_URL).toString();
  const tags = [
    `<meta property="og:type" content="website">`,
    `<meta property="og:site_name" content="${SITE}">`,
    `<meta property="og:title" content="${esc(p.title.replace(` · ${SITE}`, ''))}">`,
    `<meta property="og:description" content="${esc(p.desc)}">`,
    p.status === 404 ? '' : `<meta property="og:url" content="${esc(url)}"><link rel="canonical" href="${esc(url)}">`,
    p.image ? `<meta property="og:image" content="${esc(p.image)}">` : '',
    `<meta name="twitter:card" content="${p.image ? 'summary_large_image' : 'summary'}">`,
    p.noindex ? `<meta name="robots" content="noindex">` : '',
    ...(p.data ?? []).map(ld),
  ].join('');
  return new HTMLRewriter()
    .on('title', { element: (e) => void e.setInnerContent(p.title) })
    .on('meta[name="description"]', { element: (e) => void e.setAttribute('content', p.desc) })
    .on('meta[property^="og:"]', { element: (e) => void e.remove() }) // the built page's own tags
    .on('head', { element: (e) => void e.append(tags, { html: true }) })
    .on('#root', { element: (e) => void (p.body && e.setInnerContent(frame(p.body), { html: true })) })
    .transform(new Response(shell.body, { status: p.status ?? shell.status, headers }));
}

const heading = (h1: string, p: string) => `<div class="title-row"><div><h1>${esc(h1)}</h1><p>${esc(p)}</p></div></div>`;
const card = (h2: string, inner: string) => `<section class="card server-card"><div class="card-head"><h2>${esc(h2)}</h2></div>${inner}</section>`;

function gameList(list: Listed[]) {
  const items = list.map((g) => {
    const off = discountPct(g.price, g.base);
    return `<li><a href="/game/${g.slug}">${esc(g.title)}</a><span class="num">${priceLabel(g)} on ${STORE_NAME[g.store]}${off > 0 ? `, ${off}% off ${inr(g.base)}` : ''}</span></li>`;
  });
  return `<ul class="server-list">${items.join('')}</ul>`;
}

function genreList(lists: Lists, except?: string) {
  const shown = GENRES.filter((g) => g.slug !== except && (lists.genres[g.slug]?.games ?? 0) >= GENRE_MIN_GAMES);
  return `<ul class="server-list">${shown
    .map((g) => `<li><a href="/genre/${g.slug}">${esc(g.name)}</a><span class="num">${lists.genres[g.slug].games} games, ${lists.genres[g.slug].onSale} on sale</span></li>`)
    .join('')}</ul>`;
}

function giveawayList(lists: Lists, live: boolean) {
  const now = new Date().toISOString();
  const list = lists.giveaways.filter((g) => g.endsAt > now && g.startsAt <= now === live);
  if (list.length === 0) return '';
  return `<ul class="server-list">${list
    .map(
      (g) =>
        `<li><a href="${esc(g.slug ? `/game/${g.slug}` : g.url)}">${esc(g.title)}</a><span class="num">Free on ${STORE_NAME[g.store]} ${live ? `until ${fmtIST(g.endsAt)}` : `from ${fmtIST(g.startsAt)}`}${g.worth ? `, usually ${inr(g.worth)}` : ''}</span></li>`,
    )
    .join('')}</ul>`;
}

const crumbs = (env: Env, trail: [string, string][]) => ({
  '@type': 'BreadcrumbList',
  itemListElement: trail.map(([name, path], i) => ({ '@type': 'ListItem', position: i + 1, name, item: new URL(path, env.APP_URL).toString() })),
});

/** What the store really charges: rupees, or dollars at GOG (its rupee figure on the page is an estimate). */
const charged = (o: Offer) => (o.currency === 'INR' ? o.price : (o.priceMinor ?? 0) / 100);

function productData(env: Env, g: Game) {
  const inRupees = g.offers.filter((o) => o.currency === 'INR');
  const offers = inRupees.length > 0 ? inRupees : g.offers.filter((o) => o.priceMinor != null);
  if (offers.length === 0) return [];
  const prices = offers.map(charged);
  return [
    {
      '@type': 'Product',
      name: g.title,
      description: gameDesc(g),
      category: 'PC game',
      url: new URL(`/game/${g.slug}`, env.APP_URL).toString(),
      ...(g.image ? { image: g.image } : {}),
      ...(g.developer ? { brand: { '@type': 'Brand', name: g.developer } } : {}),
      offers: {
        '@type': 'AggregateOffer',
        priceCurrency: offers[0].currency,
        lowPrice: Math.min(...prices),
        highPrice: Math.max(...prices),
        offerCount: offers.length,
        offers: offers.map((o) => ({
          '@type': 'Offer',
          price: charged(o),
          priceCurrency: o.currency,
          availability: 'https://schema.org/InStock',
          url: o.url,
          seller: { '@type': 'Organization', name: STORE_NAME[o.store] },
        })),
      },
    },
  ];
}

export async function gamePage(req: Request, env: Env, slug: string): Promise<Response> {
  const g = await gameBySlug(env, slug);
  if (!g) return notFoundPage(req, env);
  const genres = GENRES.filter((x) => inGenre(g, x)).slice(0, 4);
  const about = [g.developer, g.year].filter(Boolean).map((x) => esc(String(x)));
  if (genres.length) about.push(genres.map((x) => `<a class="genre-link" href="/genre/${x.slug}">${esc(x.name)}</a>`).join(', '));
  const offers = g.offers.map((o) => {
    const off = discountPct(o.price, g.base ?? o.base);
    return `<li><a href="${esc(o.url)}" rel="noopener noreferrer">${STORE_NAME[o.store]}</a><span class="num">${priceLabel(o)}${o.currency === 'USD' && o.priceMinor != null ? ` (${usd(o.priceMinor)})` : ''}${off > 0 ? `, ${off}% off` : ''}${o.endsAt ? `, until ${fmtIST(o.endsAt)}` : ''}</span></li>`;
  });
  // Listed apart from the PC stores, and left out of the structured data, whose price is for the PC game.
  const x = g.xbox;
  const xboxOff = x ? discountPct(x.price, x.base) : 0;
  const xbox = x
    ? card('On Xbox', `<p class="muted">${esc(g.title)} costs ${inr(x.price)} on Xbox in India${xboxOff > 0 ? `, ${xboxOff}% off the regular ${inr(x.base)}` : ''}. ${x.pc ? 'The same purchase also plays on PC.' : 'This is the console version.'}</p><ul class="server-list"><li><a href="${xboxUrl(x.id)}" rel="noopener noreferrer">Xbox</a><span class="num">${inr(x.price)}${xboxOff > 0 ? `, ${xboxOff}% off` : ''}${x.endsAt ? `, until ${fmtIST(x.endsAt)}` : ''}</span></li></ul>`)
    : '';
  return render(req, env, {
    path: `/game/${slug}`,
    title: gameTitle(g),
    desc: gameDesc(g),
    image: g.image,
    body:
      `<section class="card object"><div class="cover">${g.image ? `<img src="${esc(g.image)}" alt="">` : ''}</div><div><h1>${esc(g.title)}</h1><p class="meta">${about.join(' · ')}</p></div></section>` +
      card('Where to buy', `<p class="muted">${esc(priceSummary(g))}${g.gamePass ? ' It is included with PC Game Pass.' : ''}</p><ul class="server-list">${offers.join('')}</ul>${g.trackedSince ? `<p class="note">Tracking its price since ${fmtDate(g.trackedSince)}.</p>` : ''}`) +
      xbox,
    data: [...productData(env, g), crumbs(env, [['Home', '/'], ...(genres[0] ? [[genres[0].name, `/genre/${genres[0].slug}`] as [string, string]] : []), [g.title, `/game/${slug}`]])],
  });
}

/** A game's page on the Xbox side. One that we also price for PC has its own page there, which search engines should prefer. */
export async function xboxPage(req: Request, env: Env, path: string): Promise<Response> {
  const g = await xboxById(env, path.slice(-12));
  if (!g) return notFoundPage(req, env);
  const off = discountPct(g.price, g.base);
  const url = new URL(`/xbox/${g.path}`, env.APP_URL).toString();
  return render(req, env, {
    path: g.slug ? `/game/${g.slug}` : `/xbox/${g.path}`,
    title: xboxTitle(g),
    desc: `${xboxSummary(g)} See the price in rupees and when the sale ends.`,
    image: g.image,
    body:
      `<section class="card object"><div class="cover">${g.image ? `<img src="${esc(g.image)}?w=640" alt="">` : ''}</div><div><h1>${esc(g.title)}</h1><p class="meta">${[g.developer, g.genre, g.released && fmtDate(g.released)].filter(Boolean).map((x) => esc(x!)).join(' · ')}</p></div></section>` +
      card('Where to buy', `<p class="muted">${esc(xboxSummary(g))}</p><ul class="server-list"><li><a href="${xboxUrl(g.id)}" rel="noopener noreferrer">Xbox</a><span class="num">${inr(g.price)}${off > 0 ? `, ${off}% off` : ''}${g.endsAt ? `, until ${fmtIST(g.endsAt)}` : ''}</span></li></ul>`),
    data: [
      {
        '@type': 'Product',
        name: g.title,
        description: xboxSummary(g),
        category: 'Xbox game',
        url,
        ...(g.image ? { image: g.image } : {}),
        ...(g.developer ? { brand: { '@type': 'Brand', name: g.developer } } : {}),
        offers: {
          '@type': 'Offer',
          price: g.price,
          priceCurrency: 'INR',
          availability: `https://schema.org/${isPreorder(g) ? 'PreOrder' : 'InStock'}`,
          url: xboxUrl(g.id),
          seller: { '@type': 'Organization', name: 'Xbox' },
        },
      },
      crumbs(env, [['Home', '/'], ['Xbox games', '/xbox'], [g.title, `/xbox/${g.path}`]]),
    ],
  });
}

export async function genrePage(req: Request, env: Env, slug: string): Promise<Response> {
  const g = genreBySlug.get(slug);
  if (!g) return notFoundPage(req, env);
  const lists = await getLists(env);
  const own = lists.genres[slug];
  return render(req, env, {
    path: `/genre/${slug}`,
    title: genreTitle(g),
    desc: genreDesc(g),
    // A page with hardly any games has nothing to offer a searcher; the sitemap leaves these out too.
    noindex: (own?.games ?? 0) < GENRE_MIN_GAMES,
    body:
      heading(`${g.name} PC games`, `Prices in India for ${genreWord(g)} games across Steam, Epic Games, GOG and Microsoft Store.`) +
      card(`${own?.games ?? 0} games, ${own?.onSale ?? 0} on sale`, gameList(own?.top ?? [])) +
      card('More genres', genreList(lists, slug)),
    data: [crumbs(env, [['Home', '/'], ['Genres', '/genres'], [g.name, `/genre/${slug}`]])],
  });
}

/** The app's fixed pages (shared/pages.ts). */
export async function fixedPage(req: Request, env: Env, path: string): Promise<Response> {
  const page = { path, ...PAGES[path] };
  if (path === '/xbox') {
    const x = await xboxTop(env);
    const items = x.top.map((g) => {
      const off = discountPct(g.price, g.base);
      return `<li><a href="${g.slug ? `/game/${g.slug}` : `/xbox/${g.path}`}">${esc(g.title)}</a><span class="num">${inr(g.price)}${off > 0 ? `, ${off}% off ${inr(g.base)}` : ''}</span></li>`;
    });
    return render(req, env, { ...page, body: heading('Xbox games', PAGES[path].desc) + card(`${x.games} games, ${x.onSale} on sale`, `<ul class="server-list">${items.join('')}</ul>`) });
  }
  if (!['/', '/deals', '/free', '/genres', '/hot-deals'].includes(path)) return render(req, env, page);
  const lists = await getLists(env);
  const live = giveawayList(lists, true);
  const next = giveawayList(lists, false);
  if (path === '/') {
    return render(req, env, {
      ...page,
      body:
        heading('PC game prices in rupees, today', `${lists.onSale} of ${lists.games} games are on sale across Steam, Epic, GOG and Microsoft Store.`) +
        (live ? card('Free to keep right now', live) : '') +
        card('Biggest drops right now', gameList(lists.deals.slice(0, 20))) +
        card('Browse by genre', genreList(lists)),
      data: [
        { '@type': 'WebSite', name: SITE, alternateName: 'INRcade.in', url: new URL('/', env.APP_URL).toString() },
        { '@type': 'Organization', name: SITE, url: new URL('/', env.APP_URL).toString(), logo: new URL('/icon-512.png', env.APP_URL).toString() },
      ],
    });
  }
  if (path === '/deals') return render(req, env, { ...page, body: heading('Deals', PAGES[path].desc) + card(`${lists.onSale} games on sale`, gameList(lists.deals)) });
  if (path === '/genres') return render(req, env, { ...page, body: heading('Genres', 'PC game prices in India, grouped by what players on Steam call them.') + card('All genres', genreList(lists)) });
  if (path === '/free') {
    return render(req, env, {
      ...page,
      body:
        heading('Free games', live ? 'Claim these before the offer ends and they are yours to keep.' : 'Nothing free to keep at the moment.') +
        (live ? card('Free to keep now', live) : '') +
        (next ? card('Coming next', next) : ''),
    });
  }
  return render(req, env, { ...page, body: heading('Hot deals', 'Deals players say are worth the money, ranked by upvotes from the last 24 hours.') + card('Biggest drops right now', gameList(lists.deals.slice(0, 20))) });
}

export const notFoundPage = (req: Request, env: Env) => render(req, env, { path: '/', ...NOT_FOUND, status: 404 });

/** Serves a page, falling back to the plain app if the database or KV is having trouble: the visitor still gets the site. */
export async function page(req: Request, env: Env, path: string): Promise<Response> {
  try {
    const game = path.match(/^\/game\/([a-z0-9-]+)$/);
    if (game) return await gamePage(req, env, game[1]);
    const xbox = path.match(/^\/xbox\/([a-z0-9-]+)$/);
    if (xbox) return await xboxPage(req, env, xbox[1]);
    const genre = path.match(/^\/genre\/([a-z0-9-]+)$/);
    if (genre) return await genrePage(req, env, genre[1]);
    if (Object.hasOwn(PAGES, path)) return await fixedPage(req, env, path);
    return await notFoundPage(req, env);
  } catch (e) {
    console.error('page', path, e);
    return env.ASSETS.fetch(new Request(new URL('/', req.url), { method: req.method }));
  }
}

/** Every page search engines should know about, including each game with a live price. */
export async function sitemap(env: Env): Promise<Response> {
  // Building it reads every game and offer, and crawlers ask often, so each Cloudflare location keeps a copy for 6 hours.
  const cache = (caches as unknown as { default: Cache }).default;
  const key = new Request(new URL('/sitemap.xml', env.APP_URL));
  const hit = await cache.match(key);
  if (hit) return hit;
  // lastmod is the day a price last changed, not the day we last checked it: crawlers stop trusting dates that always move.
  const games = await env.DB.prepare(
    `SELECT g.slug, (SELECT MAX(date) FROM price_history h WHERE h.game_slug = g.slug) AS changed
     FROM games g WHERE EXISTS (SELECT 1 FROM offers o WHERE o.game_slug = g.slug AND ${offerListed('o')}) ORDER BY g.slug`,
  ).all<{ slug: string; changed: string | null }>();
  // Xbox games with a page of their own that enough people have rated: thousands of others are barely known, and
  // crawlers have limited patience for a site this size. D1 joins the text to spare the Worker's CPU.
  const xbox = await env.DB.prepare(`SELECT group_concat('<url><loc>' || ?1 || path || '</loc></url>', char(10)) AS v FROM xbox_games WHERE game_slug IS NULL AND ratings >= 50`)
    .bind(esc(new URL('/xbox/', env.APP_URL).toString()))
    .first<{ v: string | null }>();
  const { genres } = await getLists(env);
  const url = (path: string) => esc(new URL(path, env.APP_URL).toString());
  const entries = [
    ...Object.keys(PAGES).filter((p) => !PAGES[p].noindex).map((p) => `<url><loc>${url(p)}</loc></url>`),
    ...GENRES.filter((g) => (genres[g.slug]?.games ?? 0) >= GENRE_MIN_GAMES).map((g) => `<url><loc>${url(`/genre/${g.slug}`)}</loc></url>`),
    ...games.results.map((g) => `<url><loc>${url(`/game/${g.slug}`)}</loc>${g.changed ? `<lastmod>${g.changed}</lastmod>` : ''}</url>`),
    ...(xbox?.v ? [xbox.v] : []),
  ];
  const xml = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${entries.join('\n')}\n</urlset>\n`;
  const res = new Response(xml, { headers: { 'Content-Type': 'application/xml; charset=utf-8', 'Cache-Control': 'public, max-age=21600' } });
  await cache.put(key, res.clone());
  return res;
}

/** Points crawlers at the sitemap. Pages need the catalogue and game APIs to render, so crawlers may read those. */
export function robots(env: Env): Response {
  const body = `User-agent: *\nAllow: /api/catalog\nAllow: /api/games/\nAllow: /api/xbox\nDisallow: /api/\nDisallow: /moderation\n\nSitemap: ${new URL('/sitemap.xml', env.APP_URL)}\n`;
  return new Response(body, { headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'public, max-age=86400' } });
}
