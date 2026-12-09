// Game pages get their own title, description and preview image, so a link shared on WhatsApp,
// X or Discord shows the game and its rupee price. The page itself is still the React app.
import { GENRE_MIN_GAMES, GENRES, genreBySlug, inGenre } from '../shared/genres';
import { bestPrice } from './api';
import type { Env } from './http';

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const rupees = (n: number) => `₹${n.toLocaleString('en-IN')}`;

export async function gamePage(req: Request, env: Env, slug: string): Promise<Response> {
  const shell = await env.ASSETS.fetch(new Request(new URL('/', req.url), req));
  try {
    const g = await env.DB.prepare(
      `SELECT g.title, g.image,
         ${bestPrice('g.slug')} AS best,
         (SELECT base FROM offers WHERE game_slug = g.slug AND store = g.home_store) AS base
       FROM games g WHERE g.slug = ?`,
    )
      .bind(slug)
      .first<{ title: string; image: string | null; best: number | null; base: number | null }>();
    if (!g || g.best == null) return shell;

    const pct = g.base && g.best < g.base ? Math.round((1 - g.best / g.base) * 100) : 0;
    return withMeta(shell, env, {
      title: `${g.title} price in India: ${rupees(g.best)}${pct ? ` (${pct}% off)` : ''}`,
      desc: `Compare ${g.title} prices on Steam, Epic, GOG and Microsoft Store in rupees, see its price history, and get an alert when it drops.`,
      path: `/game/${slug}`,
      image: g.image,
    });
  } catch (e) {
    console.error('game meta', e);
    return shell;
  }
}

/** The site's page with this page's own title, description, canonical address and share preview. */
function withMeta(shell: Response, env: Env, m: { title: string; desc: string; path: string; image?: string | null }) {
  const url = new URL(m.path, env.APP_URL).toString();
  const tags = [
    `<meta property="og:type" content="website">`,
    `<meta property="og:site_name" content="INRcade">`,
    `<meta property="og:title" content="${esc(m.title)}">`,
    `<meta property="og:description" content="${esc(m.desc)}">`,
    `<meta property="og:url" content="${esc(url)}">`,
    m.image ? `<meta property="og:image" content="${esc(m.image)}">` : '',
    `<meta name="twitter:card" content="${m.image ? 'summary_large_image' : 'summary'}">`,
    `<link rel="canonical" href="${esc(url)}">`,
  ].join('');
  return new HTMLRewriter()
    .on('title', { element: (e) => void e.setInnerContent(`${m.title} · INRcade`) })
    .on('meta[name="description"]', { element: (e) => void e.setAttribute('content', m.desc) })
    .on('meta[property^="og:"]', { element: (e) => void e.remove() }) // the home page's own tags
    .on('head', { element: (e) => void e.append(tags, { html: true }) })
    .transform(shell);
}

/** /genres and /genre/<slug>: their own titles and descriptions for search results; the page itself is the React app. */
export async function genrePage(req: Request, env: Env, slug: string | null): Promise<Response> {
  const shell = await env.ASSETS.fetch(new Request(new URL('/', req.url), req));
  if (slug == null) {
    return withMeta(shell, env, {
      title: 'PC games by genre: prices in India',
      desc: 'Browse PC game prices in rupees by genre, from roguelikes and horror to RPGs and city builders, across Steam, Epic Games, GOG and Microsoft Store.',
      path: '/genres',
    });
  }
  const g = genreBySlug.get(slug);
  if (!g) return shell; // the app shows its not-found page
  const lower = g.name.toLowerCase();
  const word = g.name === 'RPG' ? g.name : lower;
  return withMeta(shell, env, {
    title: `${g.name} PC games: prices in India`,
    desc: `Compare prices for ${word} PC games in rupees across Steam, Epic Games, GOG and Microsoft Store. See what's on sale, price history, and get alerts when prices drop.`,
    path: `/genre/${slug}`,
  });
}

/** /hot-deals: its own title and description for search results and shared links. */
export async function hotDealsPage(req: Request, env: Env): Promise<Response> {
  const shell = await env.ASSETS.fetch(new Request(new URL('/', req.url), req));
  return withMeta(shell, env, {
    title: 'Hot deals: the PC game deals players upvoted today',
    desc: 'The PC game deals in India that players say are worth the money, ranked by upvotes from the last 24 hours. Prices in rupees across Steam, Epic Games, GOG and Microsoft Store.',
    path: '/hot-deals',
  });
}

/** Genres with enough priced games to be worth a page, for the sitemap. */
async function listedGenres(env: Env) {
  const rows = (
    await env.DB.prepare(`SELECT tags, genres FROM games g WHERE EXISTS (SELECT 1 FROM offers o WHERE o.game_slug = g.slug)`).all<{ tags: string | null; genres: string }>()
  ).results.map((r) => ({ tags: r.tags ? (JSON.parse(r.tags) as string[]) : [], genres: JSON.parse(r.genres) as string[] }));
  return GENRES.filter((g) => rows.filter((r) => inGenre(r, g)).length >= GENRE_MIN_GAMES);
}

const PAGES = ['/', '/deals', '/hot-deals', '/free', '/genres', '/privacy', '/terms', '/cookies'];

/** Every page search engines should know about, including each priced game. */
export async function sitemap(env: Env): Promise<Response> {
  // Building it reads every game and offer, and crawlers ask often, so each Cloudflare location keeps a copy for 6 hours.
  const cache = (caches as unknown as { default: Cache }).default;
  const key = new Request(new URL('/sitemap.xml', env.APP_URL));
  const hit = await cache.match(key);
  if (hit) return hit;
  const games = await env.DB.prepare(
    `SELECT g.slug, MAX(o.updated_at) AS updated FROM games g JOIN offers o ON o.game_slug = g.slug GROUP BY g.slug ORDER BY g.slug`,
  ).all<{ slug: string; updated: string }>();
  const url = (path: string) => esc(new URL(path, env.APP_URL).toString());
  const entries = [
    ...PAGES.map((p) => `<url><loc>${url(p)}</loc></url>`),
    ...(await listedGenres(env)).map((g) => `<url><loc>${url(`/genre/${g.slug}`)}</loc></url>`),
    ...games.results.map((g) => `<url><loc>${url(`/game/${g.slug}`)}</loc><lastmod>${g.updated.slice(0, 10)}</lastmod></url>`),
  ];
  const xml = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${entries.join('\n')}\n</urlset>\n`;
  const res = new Response(xml, { headers: { 'Content-Type': 'application/xml; charset=utf-8', 'Cache-Control': 'public, max-age=21600' } });
  await cache.put(key, res.clone());
  return res;
}

/** Points crawlers at the sitemap. Pages need the catalogue and game APIs to render, so crawlers may read those. */
export function robots(env: Env): Response {
  const body = `User-agent: *\nAllow: /api/catalog\nAllow: /api/games/\nDisallow: /api/\nDisallow: /moderation\n\nSitemap: ${new URL('/sitemap.xml', env.APP_URL)}\n`;
  return new Response(body, { headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'public, max-age=86400' } });
}
