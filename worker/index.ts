import * as api from './api';
import { devLogin, googleCallback, googleStart, signOut } from './auth';
import { assertSameOrigin, HttpError, json, type Env } from './http';
import { ingestEpic } from './ingest';
import { saveLists } from './lists';
import { gameMedia, xboxGameMedia } from './media';
import { page, robots, sitemap } from './meta';
import { moderate, reportQueue } from './moderation';
import { refresh, tasksFor } from './refresh';
import { secure } from './secure';
import { finishXbox, ingestXbox, xboxCovers, xboxGame, xboxList } from './xbox';

type Handler = (req: Request, env: Env, params: string[]) => Promise<Response>;

// [method, path pattern, handler]. Patterns capture one path segment per group.
const routes: [string, RegExp, Handler][] = [
  ['GET', /^\/api\/catalog$/, (_r, env) => api.catalog(env)],
  ['GET', /^\/api\/xbox$/, (_r, env) => xboxList(env)],
  ['GET', /^\/api\/xbox\/covers$/, (r, env) => xboxCovers(r, env)],
  ['GET', /^\/api\/xbox\/([a-zA-Z0-9]{12})$/, (_r, env, [id]) => xboxGame(env, id)],
  ['GET', /^\/api\/xbox\/([a-zA-Z0-9]{12})\/media$/, (_r, env, [id]) => xboxGameMedia(env, id)],
  ['GET', /^\/api\/games\/([a-z0-9-]+)\/media$/, (_r, env, [slug]) => gameMedia(env, slug)],
  ['POST', /^\/api\/ingest\/xbox$/, (r, env) => ingestXbox(r, env)],
  ['POST', /^\/api\/ingest\/xbox\/finish$/, (r, env) => finishXbox(r, env)],
  ['GET', /^\/api\/games\/([a-z0-9-]+)\/history$/, (_r, env, [slug]) => api.history(env, slug)],
  ['GET', /^\/api\/games\/([a-z0-9-]+)\/reviews$/, (_r, env, [slug]) => api.listReviews(env, slug)],
  ['POST', /^\/api\/games\/([a-z0-9-]+)\/reviews$/, (r, env, [slug]) => api.postReview(r, env, slug)],
  ['DELETE', /^\/api\/games\/([a-z0-9-]+)\/reviews$/, (r, env, [slug]) => api.deleteReview(r, env, slug)],
  ['DELETE', /^\/api\/comments\/(\d+)$/, (r, env, [id]) => api.deleteComment(r, env, Number(id))],
  ['GET', /^\/api\/games\/([a-z0-9-]+)\/comments$/, (_r, env, [slug]) => api.listComments(env, slug)],
  ['POST', /^\/api\/games\/([a-z0-9-]+)\/comments$/, (r, env, [slug]) => api.postComment(r, env, slug)],
  ['GET', /^\/api\/votes$/, (_r, env) => api.votes(env)],
  ['POST', /^\/api\/votes\/([a-z0-9-]+)$/, (r, env, [slug]) => api.upvote(r, env, slug)],
  ['DELETE', /^\/api\/votes\/([a-z0-9-]+)$/, (r, env, [slug]) => api.unvote(r, env, slug)],
  ['GET', /^\/api\/steam\/search$/, (r, env) => api.searchSteam(r, env)],
  ['POST', /^\/api\/games\/track$/, (r, env) => api.trackGame(r, env)],
  ['GET', /^\/api\/me$/, (r, env) => api.me(r, env)],
  ['DELETE', /^\/api\/me$/, (r, env) => api.deleteAccount(r, env)],
  ['GET', /^\/api\/me\/export$/, (r, env) => api.exportMine(r, env)],
  ['POST', /^\/api\/consent$/, (r, env) => api.consent(r, env)],
  ['POST', /^\/api\/reports$/, (r, env) => api.report(r, env)],
  ['GET', /^\/api\/mod\/reports$/, (r, env) => reportQueue(r, env)],
  ['POST', /^\/api\/mod\/(review|comment)\/(\d+)$/, (r, env, [kind, id]) => moderate(r, env, kind, Number(id))],
  ['POST', /^\/api\/wishlist\/import$/, (r, env) => api.importSteamWishlist(r, env)],
  ['PUT', /^\/api\/wishlist\/([a-z0-9-]+)$/, (r, env, [slug]) => api.putWish(r, env, slug)],
  ['DELETE', /^\/api\/wishlist\/([a-z0-9-]+)$/, (r, env, [slug]) => api.deleteWish(r, env, slug)],
  ['PUT', /^\/api\/prefs$/, (r, env) => api.putPrefs(r, env)],
  ['POST', /^\/api\/alerts\/read$/, (r, env) => api.readAlerts(r, env)],
  ['POST', /^\/api\/ingest\/epic$/, (r, env) => ingestEpic(r, env)],
  ['GET', /^\/api\/auth\/google$/, (r, env) => googleStart(r, env)],
  ['GET', /^\/api\/auth\/google\/callback$/, (r, env) => googleCallback(r, env)],
  ['GET', /^\/api\/auth\/dev$/, (r, env) => devLogin(r, env)],
  [
    'POST',
    /^\/api\/auth\/logout$/,
    async (r, env) => {
      assertSameOrigin(r, env);
      return signOut(r, env);
    },
  ],
  [
    'POST',
    /^\/api\/dev\/refresh$/,
    async (_r, env) => {
      if (env.DEV_REFRESH !== '1') throw new HttpError(404, 'Not found.');
      const report = await refresh(env);
      await api.saveCatalog(env);
      await saveLists(env);
      return json(report);
    },
  ],
];

async function handleApi(req: Request, env: Env) {
  const { pathname } = new URL(req.url);
  let pathMatched = false;
  for (const [method, pattern, handler] of routes) {
    const m = pathname.match(pattern);
    if (!m) continue;
    pathMatched = true;
    if (method === req.method || (method === 'GET' && req.method === 'HEAD')) return handler(req, env, m.slice(1));
  }
  throw new HttpError(pathMatched ? 405 : 404, pathMatched ? 'Method not allowed.' : 'No such API route.');
}

async function route(req: Request, env: Env): Promise<Response> {
  const { pathname, search, hostname, protocol } = new URL(req.url);
  // One address over HTTPS: http://, www and the old workers.dev address send visitors (and search engines) to APP_URL.
  // Only page loads move; local development (an http APP_URL) never redirects.
  const app = new URL(env.APP_URL);
  if (app.protocol === 'https:' && (hostname !== app.hostname || protocol !== 'https:') && (req.method === 'GET' || req.method === 'HEAD')) {
    return Response.redirect(new URL(pathname + search, app).toString(), 301);
  }
  if (pathname === '/sitemap.xml') return sitemap(env);
  if (pathname === '/robots.txt') return robots(env);
  if (!pathname.startsWith('/api/')) {
    // A path with no file extension is a page of the app; the rest are files.
    if ((req.method === 'GET' || req.method === 'HEAD') && !/\.[a-z0-9]+$/i.test(pathname)) {
      return page(req, env, pathname.toLowerCase().replace(/\/+$/, '') || '/');
    }
    const res = await env.ASSETS.fetch(req);
    // A missing file (a path with an extension) is a real 404, not the app's page: crawlers asking for /favicon.ico
    // or an old image would otherwise get a web page back.
    // Never kept: during a deploy the file may be there a moment later.
    if (res.status === 404 || (/\.[a-z0-9]+$/i.test(pathname) && pathname !== '/index.html' && res.headers.get('Content-Type')?.startsWith('text/html'))) {
      return new Response('Not found', { status: 404, headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' } });
    }
    return res;
  }
  try {
    return await handleApi(req, env);
  } catch (e) {
    if (e instanceof HttpError) return json({ error: e.message }, { status: e.status });
    console.error(e);
    return json({ error: 'Something went wrong on our side. Try again in a minute.' }, { status: 500 });
  }
}

export default {
  async fetch(req, env) {
    return secure(await route(req, env), env);
  },

  async scheduled(event, env, ctx) {
    const tasks = tasksFor(event.cron);
    ctx.waitUntil(
      refresh(env, tasks)
        .then(async (r) => {
          if (r.errors.length) console.warn('refresh finished with errors', tasks, r);
          else console.log('refresh', tasks, r);
          // The Steam run on the hour saves the catalogue, picking up what the other runs found in between. Hourly is
          // plenty: a run reprices about an eighth of the games, and each save reads about 6 rows a game from D1.
          if (tasks.includes('steam') && new Date(event.scheduledTime).getUTCMinutes() === 0) await api.saveCatalog(env);
          // The other Steam run saves the lists search engines read, every second hour (worker/lists.ts).
          if (tasks.includes('steam') && new Date(event.scheduledTime).getUTCMinutes() === 30 && new Date(event.scheduledTime).getUTCHours() % 2 === 0) await saveLists(env);
          if (tasks.includes('discover')) await api.pruneVotes(env);
        })
        .catch((e) => console.error('saving the catalogue failed', e)),
    );
  },
} satisfies ExportedHandler<Env>;
