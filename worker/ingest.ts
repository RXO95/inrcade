// Epic prices, posted by the GitHub Action in .github/workflows/epic-prices.yml.
// Epic's storefront feed is 1.7 MB: too much to parse inside the free plan's CPU budget, so the
// Action fetches and trims it (scripts/epic-feed.mjs) and sends only the prices here.
import { normalizeTitle } from './fetchers/sources';
import { saveCatalog } from './api';
import { HttpError, json, readJson, type Env } from './http';
import { priceStatements, slugify } from './refresh';

export interface EpicOffer {
  id: string;
  title: string;
  slug: string | null; // Epic product page slug
  image: string | null;
  developer: string | null;
  price: number; // paise
  base: number; // paise
  endsAt: string | null;
}

/** Constant-time comparison, so the secret can't be guessed one character at a time. */
function sameSecret(a: string, b: string) {
  const x = new TextEncoder().encode(a);
  const y = new TextEncoder().encode(b);
  let diff = x.length ^ y.length;
  for (let i = 0; i < Math.max(x.length, y.length); i++) diff |= (x[i] ?? 0) ^ (y[i] ?? 0);
  return diff === 0;
}

/** For the GitHub Actions that post prices. */
export function requireIngestSecret(req: Request, env: Env) {
  const auth = req.headers.get('Authorization') ?? '';
  if (!env.INGEST_SECRET || !sameSecret(auth, `Bearer ${env.INGEST_SECRET}`)) throw new HttpError(401, 'Bad ingest secret.');
}

const MAX_OFFERS = 1000;

export async function ingestEpic(req: Request, env: Env) {
  requireIngestSecret(req, env);
  const { offers } = await readJson<{ offers?: EpicOffer[] }>(req);
  if (!Array.isArray(offers) || offers.length > MAX_OFFERS) throw new HttpError(400, `Send up to ${MAX_OFFERS} offers.`);

  const valid = offers.filter(
    (o) =>
      typeof o.title === 'string' &&
      o.title.length > 0 &&
      o.title.length <= 200 &&
      Number.isInteger(o.price) &&
      Number.isInteger(o.base) &&
      o.price > 0 &&
      o.price <= o.base &&
      o.base < 100_000_00,
  );

  const games = (await env.DB.prepare('SELECT slug, title FROM games').all<{ slug: string; title: string }>()).results;
  const byTitle = new Map(games.map((g) => [normalizeTitle(g.title), g.slug]));
  const slugs = new Set(games.map((g) => g.slug));

  let matched = 0;
  let created = 0;
  const stmts: D1PreparedStatement[] = [];
  for (const o of valid) {
    let slug = byTitle.get(normalizeTitle(o.title));
    if (slug) {
      matched++;
      stmts.push(env.DB.prepare('UPDATE games SET epic_slug = COALESCE(?, epic_slug) WHERE slug = ?').bind(o.slug, slug));
    } else {
      // A game we don't track yet (often an Epic exclusive): add it with Epic as its home store.
      slug = slugify(o.title);
      if (slugs.has(slug)) slug = `${slug}-epic`;
      if (slugs.has(slug)) continue;
      slugs.add(slug);
      byTitle.set(normalizeTitle(o.title), slug);
      created++;
      stmts.push(
        env.DB.prepare(
          `INSERT INTO games (slug, title, developer, image, home_store, epic_slug, details_at) VALUES (?, ?, ?, ?, 'epic', ?, datetime('now'))
           ON CONFLICT DO NOTHING`,
        ).bind(slug, o.title, o.developer, o.image, o.slug),
      );
    }
    stmts.push(
      ...priceStatements(env, slug, 'epic', {
        price: Math.round(o.price / 100),
        base: Math.round(o.base / 100),
        currency: 'INR',
        priceMinor: o.price,
        baseMinor: o.base,
        url: o.slug ? `https://store.epicgames.com/en-US/p/${o.slug}` : 'https://store.epicgames.com/en-US/',
        endsAt: o.endsAt,
      }),
    );
  }
  // D1 runs a batch as one transaction; keep each one modest.
  for (let i = 0; i < stmts.length; i += 90) await env.DB.batch(stmts.slice(i, i + 90));
  await env.DB.prepare(`INSERT INTO meta (key, value) VALUES ('epic_ingested_at', ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value`)
    .bind(new Date().toISOString())
    .run();
  await saveCatalog(env);
  return json({ received: offers.length, priced: valid.length, matched, created });
}
