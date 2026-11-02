// Game pages get their own title, description and preview image, so a link shared on WhatsApp,
// X or Discord shows the game and its rupee price. The page itself is still the React app.
import type { Env } from './http';

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const rupees = (n: number) => `₹${n.toLocaleString('en-IN')}`;

export async function gamePage(req: Request, env: Env, slug: string): Promise<Response> {
  const shell = await env.ASSETS.fetch(new Request(new URL('/', req.url), req));
  try {
    const g = await env.DB.prepare(
      `SELECT g.title, g.image,
         (SELECT MIN(price) FROM offers WHERE game_slug = g.slug) AS best,
         (SELECT base FROM offers WHERE game_slug = g.slug AND store = g.home_store) AS base
       FROM games g WHERE g.slug = ?`,
    )
      .bind(slug)
      .first<{ title: string; image: string | null; best: number | null; base: number | null }>();
    if (!g || g.best == null) return shell;

    const pct = g.base && g.best < g.base ? Math.round((1 - g.best / g.base) * 100) : 0;
    const title = `${g.title} price in India: ${rupees(g.best)}${pct ? ` (${pct}% off)` : ''}`;
    const desc = `Compare ${g.title} prices on Steam, Epic, GOG and Microsoft Store in rupees, see its price history, and get an alert when it drops.`;
    const url = new URL(`/game/${slug}`, env.APP_URL).toString();
    const tags = [
      `<meta property="og:type" content="website">`,
      `<meta property="og:site_name" content="GamingINR">`,
      `<meta property="og:title" content="${esc(title)}">`,
      `<meta property="og:description" content="${esc(desc)}">`,
      `<meta property="og:url" content="${esc(url)}">`,
      g.image ? `<meta property="og:image" content="${esc(g.image)}">` : '',
      `<meta name="twitter:card" content="summary_large_image">`,
      `<link rel="canonical" href="${esc(url)}">`,
    ].join('');

    return new HTMLRewriter()
      .on('title', { element: (e) => void e.setInnerContent(`${title} · GamingINR`) })
      .on('meta[name="description"]', { element: (e) => void e.setAttribute('content', desc) })
      .on('meta[property^="og:"]', { element: (e) => void e.remove() }) // the home page's own tags
      .on('head', { element: (e) => void e.append(tags, { html: true }) })
      .transform(shell);
  } catch (e) {
    console.error('game meta', e);
    return shell;
  }
}
