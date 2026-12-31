// public/recover.js: pages whose app didn't load. Apart from app.spec.ts, which fails a test on any browser error.
import { expect, test } from '@playwright/test';

test('a page whose script did not arrive, as during a deploy, recovers by itself', async ({ page }) => {
  let refused = 0;
  await page.route('**/assets/*.js', (r) => (refused++ < 2 ? r.fulfill({ status: 404, contentType: 'text/plain', body: 'Not found' }) : r.continue()));
  await page.goto('/game/hades');
  await expect(page.locator('html')).toHaveAttribute('data-app', 'started', { timeout: 15_000 });
  await expect(page.getByRole('heading', { name: 'Where to buy' })).toBeVisible();
  expect(refused).toBeGreaterThan(2);
});

test('a page from before a deploy, whose script is gone for good, gets the new page', async ({ page }) => {
  let old = 2;
  await page.route('**/game/hades', async (r) => {
    if (!r.request().isNavigationRequest() || old-- <= 0) return r.continue();
    const res = await r.fetch();
    await r.fulfill({ response: res, body: (await res.text()).replace(/\/assets\/index-[^"]+\.js/, '/assets/index-0ldVersion.js') });
  });
  await page.goto('/game/hades');
  await expect(page.locator('html')).toHaveAttribute('data-app', 'started', { timeout: 10_000 });
});

test('a page whose script never works is not reloaded forever', async ({ page }) => {
  let loads = 0;
  page.on('request', (r) => r.isNavigationRequest() && loads++);
  await page.route('**/assets/*.js', (r) => r.fulfill({ contentType: 'text/javascript', body: 'throw new Error("broken")' }));
  await page.goto('/deals');
  await expect.poll(() => loads).toBe(3);
  await page.waitForTimeout(1500);
  expect(loads).toBe(3);
});

test('a page whose stylesheet did not arrive recovers too', async ({ page }) => {
  let refused = 0;
  await page.route('**/assets/*.css', (r) => (refused++ < 1 ? r.fulfill({ contentType: 'text/html', headers: { 'X-Content-Type-Options': 'nosniff' }, body: '<p>the app page' }) : r.continue()));
  await page.goto('/deals');
  await expect.poll(() => page.evaluate(() => getComputedStyle(document.querySelector('.topbar') ?? document.body).position).catch(() => ''), { timeout: 15_000 }).toBe('sticky');
});
