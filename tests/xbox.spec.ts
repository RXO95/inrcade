// Xbox games: the daily list's own logic, how the Worker takes it in, and the pages that show it.
import { expect, test } from '@playwright/test';
import { linkPc, plainTitle, withoutEditions, xboxGame } from '../scripts/xbox-list.mjs';

const XBOX = 'Windows.Xbox';
const product = (o: { price?: number; base?: number; kind?: string; platform?: string; consoles?: string[]; member?: boolean; title?: string } = {}) => ({
  ProductId: '9NP019G7NZXT',
  ProductKind: o.kind ?? 'Game',
  LocalizedProperties: [{ ProductTitle: o.title ?? 'Grand Theft Auto  VI', DeveloperName: 'Rockstar Games', Images: [{ ImagePurpose: 'SuperHeroArt', Uri: '//store-images.s-microsoft.com/image/apps.1.2' }] }],
  MarketProperties: [{ OriginalReleaseDate: '2026-11-19T18:30:00.0000000Z', UsageData: [{ AggregateTimeSpan: 'AllTime', AverageRating: 4.34, RatingCount: 2946 }] }],
  Properties: { Category: 'Action & adventure', Attributes: [], XboxConsoleGenCompatible: o.consoles ?? ['ConsoleGen9'] },
  DisplaySkuAvailabilities: [
    {
      Sku: {},
      Availabilities: [
        {
          Actions: ['Purchase'],
          RemediationRequired: o.member,
          Conditions: { StartDate: '2020-01-01T00:00:00Z', EndDate: '9998-12-30T00:00:00Z', ClientConditions: { AllowedPlatforms: [{ PlatformName: o.platform ?? XBOX }] } },
          OrderManagementData: { Price: { CurrencyCode: 'INR', ListPrice: o.price ?? 5999, MSRP: o.base ?? o.price ?? 5999 } },
        },
      ],
    },
  ],
});

test('a product becomes a game only when Xbox sells it for rupees', () => {
  expect(xboxGame(product())).toEqual({
    id: '9NP019G7NZXT', path: 'grand-theft-auto-vi-9np019g7nzxt', title: 'Grand Theft Auto VI', developer: 'Rockstar Games', image: 'apps.1.2', genre: 'Action & adventure',
    price: 5999, base: 5999, endsAt: null, pc: 0, released: '2026-11-19', ratings: 2946, stars: 4.3,
  });
  expect(xboxGame(product({ kind: 'Durable' }))).toBeNull(); // an add-on
  expect(xboxGame(product({ price: 0 }))).toBeNull();
  expect(xboxGame(product({ platform: 'Windows.Desktop' }))).toBeNull(); // sold for PC
  expect(xboxGame(product({ member: true }))).toBeNull(); // a Game Pass price
});

test('editions give way to the game itself, and one listing links to the PC page', () => {
  const g = (title: string, ratings = 0) => ({ id: title, title, ratings });
  const kept = withoutEditions([g('Grand Theft Auto VI'), g('Grand Theft Auto VI: Ultimate Edition'), g('Forza Standard Edition'), g('Halo'), g('Halo Wars'), g('The Quarry for Xbox Series X|S'), g('The Quarry - Deluxe Bundle')]);
  expect(kept.map((x) => x.title)).toEqual(['Grand Theft Auto VI', 'Forza Standard Edition', 'Halo', 'Halo Wars', 'The Quarry for Xbox Series X|S']);
  expect(plainTitle('The Quarry for Xbox Series X|S')).toBe('the quarry');
  expect(plainTitle('9 Clues (Xbox Version)')).toBe('9 clues');

  const linked = linkPc([g('Hades (Xbox One)', 900), g('Hades'), g('Forza Standard Edition'), g('Unknown')], [{ title: 'Hades', slug: 'hades' }, { title: 'Forza', slug: 'forza' }]);
  expect(linked.map((x) => x.slug)).toEqual([null, 'hades', 'forza', null]);
});

test('search finds a console game the PC stores don’t have', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('combobox', { name: 'Search games' }).fill('gta 6');
  const hit = page.getByRole('option', { name: /Grand Theft Auto VI/ });
  await expect(hit).toContainText('₹5,999');
  await hit.click();
  await expect(page).toHaveURL('/xbox/grand-theft-auto-vi-9testgta6000');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Grand Theft Auto VI');
  await expect(page.getByRole('link', { name: 'Buy on Xbox' })).toHaveAttribute('href', 'https://www.xbox.com/en-IN/games/store/-/9TESTGTA6000');
  await expect(page).toHaveTitle(/Grand Theft Auto VI Xbox price in India: ₹5,999/);
});

test('the Xbox page lists, filters and links games', async ({ page }) => {
  await page.goto('/xbox');
  const row = (name: string) => page.locator('.rows .row').filter({ hasText: name });
  await expect(page.locator('.rows .row').first()).toContainText('Hades'); // most rated first
  // One with a PC page opens it; the others have a page here.
  await expect(row('Hades').getByRole('link')).toHaveAttribute('href', '/game/hades');
  await expect(row('Horizon Racer')).toContainText('−75%');
  await expect(row('Horizon Racer')).toContainText('Sale ends in');
  // The sale ended after the list was made.
  await expect(row('Lapsed Console Sale')).toContainText('₹1,300');
  await expect(row('Lapsed Console Sale')).not.toContainText('₹325');
  await expect(row('Tomorrow’s Game')).toContainText('Pre-order, out 1 Jan 2090');

  await page.getByRole('button', { name: /On sale/ }).click();
  await expect(row('Horizon Racer')).toBeVisible();
  await expect(row('Lapsed Console Sale')).toHaveCount(0);
  await page.getByRole('button', { name: /All games/ }).click();
  await page.getByLabel('Genre').selectOption('Racing & flying');
  await expect(page.locator('.rows .row')).toHaveCount(1);
  // Nothing runs off the side of the screen.
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
});

test('search engines get Xbox pages with prices', async ({ request }) => {
  const list = await (await request.get('/xbox')).text();
  expect(list).toContain('<title>Xbox game prices in India, in rupees · INRcade</title>');
  expect(list).toContain('href="/xbox/grand-theft-auto-vi-9testgta6000"');
  const game = await (await request.get('/xbox/grand-theft-auto-vi-9testgta6000')).text();
  expect(game).toContain('Grand Theft Auto VI costs ₹5,999 on Xbox in India today.');
  expect(game).toContain('<link rel="canonical" href="http://localhost:8788/xbox/grand-theft-auto-vi-9testgta6000">');
  expect(game).toContain('"category":"Xbox game"');
  // The PC page is the main one for a game that has both.
  expect(await (await request.get('/xbox/hades-9xhades00000')).text()).toContain('<link rel="canonical" href="http://localhost:8788/game/hades">');
  expect((await request.get('/xbox/nothing-9nothere0000')).status()).toBe(404);
  const map = await (await request.get('/sitemap.xml')).text();
  expect(map).toContain('/xbox/grand-theft-auto-vi-9testgta6000</loc>');
  expect(map).not.toContain('/xbox/hades-');
});

test('the daily list needs the secret, skips bad rows and won’t empty the site', async ({ request }) => {
  const headers = { Authorization: 'Bearer test-ingest-secret', 'Content-Type': 'application/json' };
  const row = { id: '9TESTPOSTED0', path: 'posted-game-9testposted0', title: 'Posted Game', developer: null, image: null, genre: 'Other', price: 499, base: 999, endsAt: null, pc: 0, released: null, ratings: 1, stars: 5, slug: null };
  expect((await request.post('/api/ingest/xbox', { data: [row] })).status()).toBe(401);
  expect((await request.post('/api/ingest/xbox/finish', { data: [] })).status()).toBe(401);

  const bad = [{ ...row, id: '9TESTBADONE0', price: 2000 }, { ...row, id: '9TESTBADTWO0', price: '1; DROP' }, { ...row, id: 'short' }];
  expect((await request.post('/api/ingest/xbox', { headers, data: [row, ...bad] })).ok()).toBe(true);
  expect(await (await request.get('/api/xbox/9TESTPOSTED0')).json()).toMatchObject({ title: 'Posted Game', price: 499, base: 999 });
  for (const b of bad.slice(0, 2)) expect((await request.get(`/api/xbox/${b.id}`)).status()).toBe(404);
  // The same row again is not a write.
  expect(await (await request.post('/api/ingest/xbox', { headers, data: [row] })).json()).toEqual({ changed: 0 });

  expect((await request.post('/api/ingest/xbox/finish', { headers, data: ['9TESTPOSTED0'] })).status()).toBe(409);
  const all = ['9TESTGTA6000', '9TESTFORZA00', '9TESTLAPSED0', '9TESTPREORD0', '9XHADES00000', '9TESTPOSTED0'];
  expect(await (await request.post('/api/ingest/xbox/finish', { headers, data: all })).json()).toMatchObject({ games: 6, removed: 0 });
  const list = (await (await request.get('/api/xbox')).json()) as { games: unknown[][] };
  expect(list.games.map((g) => g[0]).sort()).toEqual([...all].sort());
});
