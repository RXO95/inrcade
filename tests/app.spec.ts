import { test, expect, request as playwrightRequest, type Page } from '@playwright/test';

// Fail any test that logs a page error or console error. The cookie notice is dismissed up front
// (one test below checks it) so it never sits over a button another test clicks.
test.beforeEach(async ({ page }, info) => {
  if (!info.title.startsWith('cookie notice')) {
    await page.addInitScript(() => localStorage.setItem('gaminginr:cookie-notice', '1'));
  }
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && !/\b(401|403)\b/.test(m.text()) && errors.push(m.text()));
  // Browsers log an error when the page itself answers 404, as addresses that don't exist should. Each such answer
  // excuses one message; a missing file still fails the test.
  const pages404: string[] = [];
  page.on('response', (r) => r.status() === 404 && r.request().isNavigationRequest() && pages404.push(r.url()));
  (page as Page & { pages404: string[] }).pages404 = pages404;
  (page as Page & { errors: string[] }).errors = errors;
});
test.afterEach(async ({ page }) => {
  const { errors, pages404 } = page as Page & { errors: string[]; pages404: string[] };
  let excused = pages404.length;
  expect(errors.filter((e) => !(/\b404\b/.test(e) && excused-- > 0))).toEqual([]);
});

/** Signs in as a test player (local dev login) and lands on `next`. Each test uses its own player. */
async function signIn(page: Page, name: string, next = '/') {
  await page.goto(`/api/auth/dev?name=${encodeURIComponent(name)}&next=${encodeURIComponent(next)}`);
  await expect(page.getByRole('button', { name: `Account: ${name}` })).toBeVisible();
}

const player = (testInfo: { title: string; project: { name: string } }) => `${testInfo.project.name} ${testInfo.title}`.slice(0, 50);

test('home shows prices from the API and the live giveaway', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('PC game prices in rupees, today');
  await expect(page.getByRole('heading', { name: 'Free to keep right now' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Dead Cells' }).first()).toBeVisible();
  await expect(page.getByRole('link', { name: 'Hades' }).first()).toBeVisible();
  await expect(page.getByText('₹549').first()).toBeVisible();
});

test('search finds a game and opens its price page with history', async ({ page }) => {
  await page.goto('/');
  const box = page.getByRole('combobox', { name: 'Search games' });
  await box.fill('hades');
  await expect(page.getByRole('option', { name: /Hades/ })).toBeVisible();
  await box.press('Enter');
  await expect(page).toHaveURL(/\/game\/hades$/);
  await expect(page.getByRole('heading', { level: 1, name: 'Hades' })).toBeVisible();
  // Tracked for 100 days, so the chart starts there and says so.
  await expect(page.getByRole('img', { name: /^Steam price since .*: lowest ₹549, now ₹549, regular price ₹1,100/ })).toBeVisible();
  await expect(page.getByText(/Tracking since/)).toBeVisible();
  // On the deals list, a month or more of history earns the lowest-price flag.
  await page.goto('/deals?show=lows');
  await expect(page.getByRole('link', { name: 'Hades' })).toBeVisible();
});

test('GOG prices are converted and labelled', async ({ page }) => {
  await page.goto('/game/cyberpunk-2077');
  await expect(page.getByText('Charged as $10.55')).toBeVisible();
  await expect(page.getByText('≈ ₹1,005').first()).toBeVisible();
});

test('deal filters change the list and stay in the URL', async ({ page }) => {
  await page.goto('/deals');
  await page.getByLabel('Price', { exact: true }).selectOption('500');
  await expect(page).toHaveURL(/max=500/);
  await expect.poll(async () => (await page.locator('.rows .row .price').allInnerTexts()).every((p) => Number(p.replace(/[₹,≈\s]/g, '')) <= 500)).toBe(true);
  await expect(page.getByRole('link', { name: 'Hollow Knight' })).toBeVisible();
  await page.reload();
  await expect(page.getByLabel('Price', { exact: true })).toHaveValue('500');

  // Genres come from the games' Steam genres, with how many games have each.
  await page.goto('/deals');
  await page.getByLabel('Genre', { exact: true }).selectOption('Metroidvania');
  await expect(page).toHaveURL(/genre=Metroidvania/);
  await expect(page.locator('.rows .row')).toHaveCount(2);
  await expect(page.getByRole('link', { name: 'Dead Cells' })).toBeVisible();
  await page.getByLabel('Price', { exact: true }).selectOption('250');
  await expect(page.locator('.rows .row')).toHaveCount(1);
  await expect(page.getByRole('link', { name: 'Hollow Knight' })).toBeVisible();
});

test('PC Game Pass games are marked and can be listed alone', async ({ page }) => {
  await page.goto('/deals');
  const hades = page.locator('.rows .row').filter({ hasText: 'Hades' });
  await expect(hades.locator('.tag-gp')).toHaveText('Game Pass');
  await page.getByRole('button', { name: /PC Game Pass/ }).click();
  await expect(page).toHaveURL(/show=gamepass/);
  await expect(page.locator('.rows .row')).toHaveCount(1);
  await expect(page.getByRole('link', { name: 'Hades' })).toBeVisible();

  await page.goto('/game/hades');
  await expect(page.getByText('Included with PC Game Pass')).toBeVisible();
  const offer = page.locator('.offer.gp');
  await expect(offer).toContainText('Play it with a subscription instead of buying');
  await expect(offer.getByRole('link', { name: /See PC Game Pass on Xbox/ })).toHaveAttribute('href', 'https://www.xbox.com/en-IN/xbox-game-pass/pc');

  await page.goto('/game/hollow-knight');
  await expect(page.getByText('Included with PC Game Pass')).toHaveCount(0);
  await expect(page.locator('.offer.gp')).toHaveCount(0);
});

test('Steam ratings show in Steam\'s words and sort the list', async ({ page }) => {
  await page.goto('/game/hades');
  await expect(page.getByText('Overwhelmingly Positive')).toBeVisible();
  await expect(page.getByText('97% of 3,02,826 Steam reviews')).toBeVisible();
  await page.goto('/game/dead-cells');
  await expect(page.locator('.facts .pill-warn')).toHaveText('Mixed');
  // Too few reviews for a verdict, so nothing is shown.
  await page.goto('/game/elden-ring');
  await expect(page.locator('.facts')).toHaveCount(0);

  await page.goto('/deals');
  await expect(page.locator('.rows .row').filter({ hasText: 'Hades' }).locator('.score')).toContainText('97%');
  await page.getByLabel('Sort by', { exact: true }).selectOption('rating');
  await expect(page.locator('.rows .row .t').first()).toHaveText('Hades');
  await expect(page.locator('.rows .row .t').nth(1)).toHaveText('Hollow Knight');
});

test('signed out: saving asks to sign in', async ({ page }) => {
  await page.goto('/game/elden-ring');
  await page.getByRole('button', { name: 'Add to wishlist' }).click();
  const dialog = page.getByRole('dialog', { name: 'Sign in to INRcade' });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByText('Not your email')).toBeVisible();
  await expect(dialog.getByRole('button', { name: 'Continue with Google' })).toBeDisabled();
  await dialog.getByRole('button', { name: 'Not now' }).click();
  await expect(dialog).toBeHidden();
});

test('wishlist, target price and alert are saved to the account', async ({ page }, info) => {
  await signIn(page, player(info), '/game/cyberpunk-2077');
  await page.getByRole('button', { name: 'Add to wishlist' }).click();
  await expect(page.getByRole('button', { name: 'On your wishlist' })).toBeVisible();

  // A target above today's best price triggers an alert straight away.
  await page.getByLabel('Tell me when it costs').fill('1200');
  await page.getByRole('button', { name: 'Set alert' }).click();
  await expect(page.getByText("It's there now")).toBeVisible();

  // Saved on the server: a fresh page load still has it.
  await page.goto('/alerts');
  await expect(page.getByText(/Cyberpunk 2077 is ₹962/)).toBeVisible();
  await page.getByRole('button', { name: 'Mark all as read' }).click();
  await expect(page.getByRole('button', { name: 'Mark all as read' })).toBeDisabled();
  await page.reload();
  await expect(page.getByRole('button', { name: 'Mark all as read' })).toBeDisabled();

  await page.goto('/wishlist');
  await expect(page.getByRole('button', { name: /At your price/ })).toContainText('1');
  await page.getByRole('button', { name: 'Remove Cyberpunk 2077 from wishlist' }).click();
  await page.getByRole('button', { name: 'Undo' }).click();
  await expect(page.getByRole('link', { name: 'Cyberpunk 2077' })).toBeVisible();
  await page.reload();
  await expect(page.getByRole('link', { name: 'Cyberpunk 2077' })).toBeVisible();
});

test('a bad target price shows how to fix it', async ({ page }, info) => {
  await signIn(page, player(info), '/game/hades');
  await page.getByLabel('Tell me when it costs').fill('cheap');
  await page.getByRole('button', { name: 'Set alert' }).click();
  await expect(page.getByRole('alert').filter({ hasText: 'Enter a whole number' })).toBeVisible();
});

test('post a review, then edit it', async ({ page }, info) => {
  const name = player(info);
  await signIn(page, name, '/game/hollow-knight?tab=reviews');
  await page.getByRole('button', { name: 'Post review' }).click();
  await expect(page.getByText('Choose whether you recommend it.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Yes' })).toBeFocused();

  await page.getByRole('button', { name: 'Yes' }).click();
  await page.getByRole('textbox', { name: 'Your review' }).fill('Worth every rupee at the sale price. Tight combat and a great soundtrack.');
  await page.getByLabel('Hours played').fill('42');
  await page.getByRole('button', { name: 'Post review' }).click();
  await expect(page.getByText('Confirm that you played it')).toBeVisible();
  await page.getByLabel(/my own honest opinion/).check();
  await page.getByRole('button', { name: 'Post review' }).click();
  // Other browsers run this test at the same time on the same game, so look only at this player's review.
  const mine = page.locator('.review').filter({ hasText: name });
  await expect(mine.locator('p').filter({ hasText: 'Worth every rupee at the sale price.' })).toBeVisible();

  await page.reload();
  await expect(page.getByRole('heading', { name: 'Edit your review' })).toBeVisible();
  await page.getByRole('textbox', { name: 'Your review' }).fill('Even better on a second run. Still worth every rupee.');
  await page.getByLabel(/my own honest opinion/).check();
  await page.getByRole('button', { name: 'Update review' }).click();
  await expect(mine.locator('p').filter({ hasText: 'Even better on a second run.' })).toBeVisible();
  await expect(mine.locator('p').filter({ hasText: 'Tight combat' })).toHaveCount(0);
});

test('comment and reply', async ({ page }, info) => {
  await signIn(page, player(info), '/game/elden-ring?tab=comments');
  const text = `Is the Steam price the same with an Indian card? (${info.project.name})`;
  await page.getByLabel('Add a comment').fill(text);
  await page.getByRole('button', { name: 'Post comment' }).click();
  // The posted comment, not the box it was typed in (which may still hold the text for a moment).
  await expect(page.getByRole('paragraph').filter({ hasText: text })).toBeVisible();

  const thread = page.locator('li').filter({ hasText: text }).first();
  await thread.getByRole('button', { name: 'Reply' }).click();
  await page.getByLabel('Your reply').fill(`Yes, it charged the same. (${info.project.name})`);
  await page.getByRole('button', { name: 'Post reply' }).click();
  await expect(page.getByRole('paragraph').filter({ hasText: `Yes, it charged the same. (${info.project.name})` })).toBeVisible();
});

test('free-game alerts put live giveaways in Alerts', async ({ page }, info) => {
  await signIn(page, player(info), '/free');
  await expect(page.getByRole('heading', { name: 'Free to keep now' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Coming next' })).toBeVisible();
  await expect(page.getByText('A Game We Do Not Track')).toBeVisible();
  const toggle = page.getByRole('switch', { name: 'Alert me to every free game' });
  await toggle.click();
  await expect(toggle).toHaveAttribute('aria-checked', 'true');
  await page.goto('/alerts');
  await expect(page.getByText('Dead Cells is free to keep')).toBeVisible();
});

test('sign out ends the session', async ({ page }, info) => {
  const name = player(info);
  await signIn(page, name);
  await page.getByRole('button', { name: `Account: ${name}` }).click();
  await page.getByRole('menuitem', { name: 'Sign out' }).click();
  await expect(page.getByRole('button', { name: 'Sign in', exact: true })).toBeVisible();
  await page.reload();
  await expect(page.getByRole('button', { name: 'Sign in', exact: true })).toBeVisible();
});

test('the API refuses writes without a session or from another site', async ({ request }) => {
  const anon = await request.put('/api/wishlist/hades', { data: {} });
  expect(anon.status()).toBe(401);
  const cross = await request.put('/api/wishlist/hades', { data: {}, headers: { Origin: 'https://evil.example' } });
  expect(cross.status()).toBe(403);
  const refresh = await request.post('/api/dev/refresh');
  expect(refresh.status()).toBe(404);
});

test('pages and API answers carry security headers', async ({ request }) => {
  for (const path of ['/', '/deals', '/game/hades', '/api/catalog']) {
    const h = (await request.get(path)).headers();
    expect(h['content-security-policy'], path).toContain("frame-ancestors 'none'");
    expect(h['content-security-policy'], path).toContain("script-src 'self'");
    expect(h['x-content-type-options'], path).toBe('nosniff');
    expect(h['x-frame-options'], path).toBe('DENY');
  }
});

test('sign-in only ever returns to a page on this site', async ({ request }) => {
  for (const next of ['/\\evil.example', '//evil.example', 'https://evil.example', '/\r\nevil']) {
    const res = await request.get(`/api/auth/dev?name=Redirect&next=${encodeURIComponent(next)}`, { maxRedirects: 0 });
    expect(res.headers().location, next).toBe('/');
  }
  const ok = await request.get(`/api/auth/dev?name=Redirect&next=${encodeURIComponent('/deals?sort=price')}`, { maxRedirects: 0 });
  expect(ok.headers().location).toBe('/deals?sort=price');
});

test('unknown pages explain what to do', async ({ page }) => {
  await page.goto('/game/not-a-game');
  await expect(page.getByRole('heading', { name: "We couldn't find that page" })).toBeVisible();
  await page.getByRole('link', { name: "See today's deals" }).click();
  await expect(page).toHaveURL(/\/deals$/);
});

test('game links carry their own share preview', async ({ request }) => {
  const html = await (await request.get('/game/hades')).text();
  expect(html).toContain('<meta property="og:title" content="Hades price in India: ₹549 (50% off)">');
  expect(html).toContain('og:image');
  expect(html.match(/property="og:title"/g)).toHaveLength(1);
  expect(await (await request.get('/manifest.webmanifest')).json()).toMatchObject({ name: 'INRcade', display: 'standalone' });
});

test('search offers Steam games we do not track yet', async ({ page }, info) => {
  // Steam itself is mocked here so the test does not depend on the live store.
  await page.route('**/api/steam/search?**', (r) =>
    r.fulfill({ json: [{ appId: 1030300, title: 'Hollow Knight: Silksong', image: null, price: 880, slug: null }] }),
  );
  await page.route('**/api/games/track', (r) => r.fulfill({ status: 201, json: { slug: 'hollow-knight' } }));
  await page.goto('/');
  const box = page.getByRole('combobox', { name: 'Search games' });
  await box.fill('silk');
  const option = page.getByRole('option', { name: /Hollow Knight: Silksong/ });
  await expect(option).toContainText('Track');
  await option.click();
  await expect(page.getByRole('dialog', { name: 'Sign in to INRcade' })).toBeVisible();

  await signIn(page, player(info), '/');
  await page.getByRole('combobox', { name: 'Search games' }).fill('silk');
  await page.getByRole('option', { name: /Hollow Knight: Silksong/ }).click();
  await expect(page).toHaveURL(/\/game\/hollow-knight$/);
});

test('delete your own review and comment', async ({ page }, info) => {
  await signIn(page, player(info), '/game/dead-cells?tab=reviews');
  await page.getByRole('button', { name: 'Yes' }).click();
  await page.getByRole('textbox', { name: 'Your review' }).fill('A review I am about to delete, long enough.');
  await page.getByLabel(/my own honest opinion/).check();
  await page.getByRole('button', { name: 'Post review' }).click();
  await page.getByRole('button', { name: 'Delete review' }).click();
  await page.getByRole('group', { name: 'Delete your review?' }).getByRole('button', { name: 'Delete' }).click();
  await expect(page.getByText('No reviews of Dead Cells yet')).toBeVisible();

  await page.getByRole('tab', { name: /Comments/ }).click();
  const text = `Deleting this soon (${info.project.name})`;
  await page.getByLabel('Add a comment').fill(text);
  await page.getByRole('button', { name: 'Post comment' }).click();
  const item = page.locator('li').filter({ hasText: text }).first();
  await item.getByRole('button', { name: 'Delete' }).click();
  await item.getByRole('group', { name: 'Delete this comment?' }).getByRole('button', { name: 'Delete' }).click();
  await expect(page.getByText(text)).toHaveCount(0);
});

test('delete account removes the session and saved data', async ({ page }, info) => {
  const name = player(info);
  await signIn(page, name, '/game/elden-ring');
  await page.getByRole('button', { name: 'Add to wishlist' }).click();
  await expect(page.getByRole('button', { name: 'On your wishlist' })).toBeVisible();
  await page.getByRole('button', { name: `Account: ${name}` }).click();
  await page.getByRole('menuitem', { name: 'Delete account' }).click();
  const dialog = page.getByRole('dialog', { name: 'Delete your account?' });
  await dialog.getByRole('button', { name: 'Delete my account' }).click();
  await expect(page.getByText('Your account is deleted')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Sign in', exact: true })).toBeVisible();
  // Signing in again with the same name makes a new, empty account.
  await signIn(page, name, '/wishlist');
  await expect(page.getByRole('heading', { name: 'Your wishlist is empty' })).toBeVisible();
});

test('privacy page explains data and deletion', async ({ page }) => {
  await page.goto('/');
  await page.locator('.site-foot').getByRole('link', { name: 'Privacy' }).click();
  await expect(page.getByRole('heading', { name: 'Privacy Policy', level: 1 })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Your rights' })).toBeVisible();
});

test('an Epic exclusive has its own page, chart and price', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('combobox', { name: 'Search games' }).fill('alan wake');
  await page.getByRole('option', { name: /Alan Wake 2/ }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Alan Wake 2' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Price history' })).toBeVisible();
  await expect(page.getByRole('img', { name: /^Epic Games Store price since .*: lowest ₹824/ })).toBeVisible();
  await expect(page.locator('.offer').filter({ hasText: 'Steam' })).toContainText('Not sold here');
  await expect(page.locator('.offer.best')).toContainText('sale ends in');
});

test('every store is compared on one page', async ({ page }) => {
  await page.goto('/game/cyberpunk-2077');
  const offers = page.locator('.offer:not(.missing)');
  await expect(offers).toHaveCount(3);
  await expect(offers.first()).toContainText('Epic Games Store');
  await expect(page.getByText('Buying on Epic Games Store instead of Steam saves about ₹2,037 today.')).toBeVisible();
  await page.goto('/game/elden-ring');
  await expect(page.locator('.offer').filter({ hasText: 'Microsoft Store' })).toContainText('PC version');
  await page.goto('/deals?store=microsoft');
  await expect(page.getByRole('link', { name: 'Elden Ring' })).toBeVisible();
});

test('Epic prices are accepted only with the ingest secret', async ({ request }, info) => {
  // Terraria is seeded but unpriced in the fixtures, so no other test depends on its prices.
  const offer = { id: 'x', title: 'Terraria', slug: 'terraria', image: null, developer: null, price: 19900, base: 39900, endsAt: null };
  const newTitle = `A Brand New Epic Game ${info.project.name}`;
  expect((await request.post('/api/ingest/epic', { data: { offers: [offer] } })).status()).toBe(401);
  expect((await request.post('/api/ingest/epic', { data: { offers: [offer] }, headers: { Authorization: 'Bearer wrong' } })).status()).toBe(401);

  const ok = await request.post('/api/ingest/epic', {
    data: { offers: [offer, { ...offer, id: 'y', title: newTitle, slug: 'brand-new' }] },
    headers: { Authorization: 'Bearer test-ingest-secret' },
  });
  expect(await ok.json()).toEqual({ received: 2, priced: 2, matched: 1, created: 1 });
  const catalog = await (await request.get('/api/catalog?fresh=1')).json();
  const terraria = catalog.games.find((g: { slug: string }) => g.slug === 'terraria');
  expect(terraria.offers.map((o: { store: string }) => o.store)).toEqual(['epic']);
  expect(catalog.games.find((g: { title: string }) => g.title === newTitle)).toMatchObject({ homeStore: 'epic' });
});

test('signing in needs the consent box ticked', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Sign in to INRcade' });
  const go = dialog.getByRole('button', { name: 'Continue with Google' });
  await expect(go).toBeDisabled();
  await expect(dialog.getByRole('link', { name: 'Terms of Service' })).toHaveAttribute('href', '/terms');
  await dialog.getByLabel(/18 or older and I agree/).check();
  await expect(go).toBeEnabled();
  await go.click();
  // Locally there are no Google credentials, so this lands as the test player.
  await expect(page.getByRole('button', { name: 'Account: Dev player' })).toBeVisible();

  // Skipping the box by going to the sign-in address directly is refused.
  await page.goto('/api/auth/google?next=/');
  await expect(page).toHaveURL(/signin=consent/);
});

test('updated terms must be agreed before saving', async ({ page }, info) => {
  const name = player(info);
  await page.goto(`/api/auth/dev?name=${encodeURIComponent(name)}&consent=0&next=/game/hades`);
  const banner = page.getByRole('region', { name: 'Updated terms' });
  await expect(banner).toBeVisible();
  await page.getByRole('button', { name: 'Add to wishlist' }).click();
  await expect(page.getByText('Agree to the updated terms')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Add to wishlist' })).toBeVisible();

  await banner.getByRole('button', { name: 'I agree' }).click();
  await expect(banner).toBeHidden();
  await page.getByRole('button', { name: 'Add to wishlist' }).click();
  await expect(page.getByRole('button', { name: 'On your wishlist' })).toBeVisible();
});

test('cookie notice appears once and links to the policy', async ({ page }) => {
  await page.goto('/');
  const notice = page.getByRole('region', { name: 'Cookie notice' });
  await expect(notice).toContainText('only essential cookies');
  await notice.getByRole('link', { name: 'Cookie policy' }).click();
  await expect(page.getByRole('heading', { name: 'Cookie Policy', level: 1 })).toBeVisible();
  await expect(page.getByRole('cell', { name: 'sid', exact: true })).toBeVisible();
  await notice.getByRole('button', { name: 'Got it' }).click();
  await page.reload();
  await expect(page.getByRole('region', { name: 'Cookie notice' })).toHaveCount(0);
});

test('policies are reachable and name a contact', async ({ page }) => {
  for (const [path, title] of [['/terms', 'Terms of Service'], ['/privacy', 'Privacy Policy'], ['/cookies', 'Cookie Policy']]) {
    await page.goto(path);
    await expect(page.getByRole('heading', { name: title, level: 1 })).toBeVisible();
    await expect(page.locator('main a[href^="mailto:"]').first()).toHaveAttribute('href', 'mailto:rakshitkumar.dev@gmail.com');
  }
  await page.goto('/terms');
  await expect(page.getByText('INRcade is free. There is no subscription')).toBeVisible();
  await expect(page.locator('.site-foot')).toContainText('No fees, no commissions');
});

test('download my data has no email and the right profile', async ({ page }, info) => {
  const name = player(info);
  await signIn(page, name);
  const res = await page.request.get('/api/me/export');
  expect(res.headers()['content-disposition']).toContain('inrcade-my-data.json');
  const data = await res.json();
  expect(data.profile.name).toBe(name);
  expect(data.profile.terms_version).toBe(1);
  expect(JSON.stringify(data)).not.toContain('@');
});

test('three reports hide a fake review', async ({ baseURL }, info) => {
  const as = async (name: string) => {
    const ctx = await playwrightRequest.newContext({ baseURL });
    await ctx.get(`/api/auth/dev?name=${encodeURIComponent(`${name} ${info.project.name}`)}&next=/`);
    return ctx;
  };
  const author = await as('Shill');
  const posted = await author.post('/api/games/terraria/reviews', {
    data: { recommended: true, hours: 1, text: `Best game ever, buy it now!!! (${info.project.name})`, honest: true },
  });
  expect(posted.ok()).toBe(true);
  const id = (await posted.json()).find((r: { text: string }) => r.text.includes(info.project.name)).id;

  expect((await author.post('/api/reports', { data: { kind: 'review', id, reason: 'fake' } })).status()).toBe(400); // not your own
  for (const n of ['Reporter A', 'Reporter B', 'Reporter C']) {
    const ctx = await as(n);
    expect((await ctx.post('/api/reports', { data: { kind: 'review', id, reason: 'fake' } })).ok()).toBe(true);
  }
  const list = await (await author.get('/api/games/terraria/reviews')).json();
  expect(list.find((r: { id: number }) => r.id === id)).toBeUndefined();
});

test('the API refuses an unconfirmed review', async ({ baseURL }, info) => {
  const ctx = await playwrightRequest.newContext({ baseURL });
  await ctx.get(`/api/auth/dev?name=${encodeURIComponent(player(info))}&next=/`);
  const res = await ctx.post('/api/games/celeste/reviews', { data: { recommended: true, text: 'Long enough review text here.' } });
  expect(res.status()).toBe(400);
  expect((await res.json()).error).toContain('honest opinion');
});

test('moderators keep or remove reported posts', async ({ page, baseURL }, info) => {
  const as = async (name: string) => {
    const ctx = await playwrightRequest.newContext({ baseURL });
    await ctx.get(`/api/auth/dev?name=${encodeURIComponent(name)}&next=/`);
    return ctx;
  };
  const tag = `(${info.project.name} moderation)`;
  const author = await as(`Spammer ${info.project.name}`);
  const review = (await (await author.post('/api/games/terraria/reviews', { data: { recommended: true, hours: 2, text: `Honest review that got reported ${tag}`, honest: true } })).json())
    .find((r: { text: string }) => r.text.includes(tag)).id;
  const comment = (await (await author.post('/api/games/terraria/comments', { data: { text: `Buy cheap keys at my site ${tag}` } })).json())
    .find((c: { text: string }) => c.text.includes(tag)).id;
  for (const n of ['A', 'B', 'C']) {
    const ctx = await as(`Mod reporter ${n} ${info.project.name}`);
    expect((await ctx.post('/api/reports', { data: { kind: 'review', id: review, reason: 'fake' } })).ok()).toBe(true);
    expect((await ctx.post('/api/reports', { data: { kind: 'comment', id: comment, reason: 'spam' } })).ok()).toBe(true);
  }

  // Nobody else can see the queue, or that it exists.
  expect((await author.get('/api/mod/reports')).status()).toBe(404);
  expect((await author.post(`/api/mod/review/${review}`, { data: { action: 'remove' } })).status()).toBe(404);

  await signIn(page, 'Mod');
  await page.getByRole('button', { name: 'Account: Mod' }).click();
  await page.getByRole('menuitem', { name: 'Moderation' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Moderation' })).toBeVisible();
  const reviewItem = page.getByRole('listitem').filter({ hasText: `Honest review that got reported ${tag}` });
  const commentItem = page.getByRole('listitem').filter({ hasText: `Buy cheap keys at my site ${tag}` });
  await expect(reviewItem.getByText('Hidden')).toBeVisible();
  await expect(reviewItem.getByText('3 reports: 3 fake.', { exact: false })).toBeVisible();
  await expect(commentItem.getByText('3 reports: 3 spam.', { exact: false })).toBeVisible();

  await reviewItem.getByRole('button', { name: 'Keep' }).click();
  await expect(reviewItem).toHaveCount(0);
  await commentItem.getByRole('button', { name: 'Remove' }).click();
  await expect(commentItem).toHaveCount(0);

  // The kept review shows again and new reports no longer hide it; the removed comment is gone.
  const reviews = async () => (await (await author.get('/api/games/terraria/reviews')).json()) as { id: number }[];
  expect((await reviews()).some((r) => r.id === review)).toBe(true);
  for (const n of ['D', 'E', 'F']) {
    const ctx = await as(`Mod reporter ${n} ${info.project.name}`);
    await ctx.post('/api/reports', { data: { kind: 'review', id: review, reason: 'fake' } });
  }
  expect((await reviews()).some((r) => r.id === review)).toBe(true);
  const comments = (await (await author.get('/api/games/terraria/comments')).json()) as { id: number }[];
  expect(comments.some((c) => c.id === comment)).toBe(false);
});

test('the moderation page is a 404 for everyone else', async ({ page }, info) => {
  await signIn(page, player(info), '/moderation');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText("We couldn't find that page");
  await expect(page.getByRole('button', { name: `Account: ${player(info)}` })).toBeVisible();
  await page.getByRole('button', { name: `Account: ${player(info)}` }).click();
  await expect(page.getByRole('menuitem', { name: 'Moderation' })).toHaveCount(0);
});

test('search engines get a sitemap of every priced game', async ({ request }) => {
  const robots = await request.get('/robots.txt');
  expect(await robots.text()).toContain('Sitemap: http://localhost:8788/sitemap.xml');
  // Pages render from the catalogue API, so crawlers must be able to read it.
  expect(await robots.text()).toMatch(/Allow: \/api\/catalog\n[\s\S]*Disallow: \/api\//);
  const map = await request.get('/sitemap.xml');
  expect(map.headers()['content-type']).toContain('application/xml');
  // Crawlers ask often and building it reads every game, so it is served from the cache for hours.
  expect(map.headers()['cache-control']).toContain('max-age=21600');
  const xml = await map.text();
  expect(xml).toContain('<loc>http://localhost:8788/game/hades</loc>');
  expect(xml).toContain('<loc>http://localhost:8788/privacy</loc>');
});

test('short lists keep covers clear of titles', async ({ page }) => {
  await page.goto('/');
  const rows = page.locator('.row-mini');
  await expect(rows.first()).toBeVisible();
  // Measured in one go: other tests' upvotes can reorder the Hot deals card meanwhile.
  const overlaps = await rows.evaluateAll((els) =>
    els.filter((el) => el.querySelector('.cover')!.getBoundingClientRect().right > el.querySelector('.t')!.getBoundingClientRect().left).length,
  );
  expect(overlaps).toBe(0);
});

test('loading shows placeholder cards, then fades the covers in', async ({ page }) => {
  let release!: () => void;
  const held = new Promise<void>((r) => (release = r));
  await page.route('**/api/catalog', async (route) => {
    await held;
    await route.continue();
  });
  // The page a visit starts on arrives with its content (worker/meta.ts); moving to another one before prices load
  // shows placeholders.
  await page.goto('/privacy');
  await page.getByRole('link', { name: 'Home', exact: true }).filter({ visible: true }).click();
  await expect(page.getByLabel('Loading prices')).toBeVisible();
  await expect(page.locator('.sk-row')).toHaveCount(6);
  release();
  await expect(page.getByLabel('Loading prices')).toHaveCount(0);
  await expect(page.locator('.row .cover img[data-loaded="true"]').first()).toBeVisible();
});

test('genre pages group games by their Steam tags', async ({ page }) => {
  await page.goto('/genres');
  await expect(page.getByRole('heading', { level: 1, name: 'Genres' })).toBeVisible();
  // Only genres with enough games get a tile: six games are Action, one is Horror.
  await expect(page.getByRole('link', { name: /^Action 6 games/ })).toBeVisible();
  await expect(page.getByRole('link', { name: /^Horror/ })).toHaveCount(0);

  await page.goto('/genre/roguelike');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Roguelike and roguelite PC games');
  await expect(page).toHaveTitle('Roguelike and roguelite PC games: prices in India · INRcade');
  // Most popular first: Hades has far more Steam reviews than Dead Cells.
  const rows = page.locator('.rows .row');
  await expect(rows).toHaveCount(2);
  await expect(rows.first()).toContainText('Hades');
  await page.getByRole('button', { name: /On sale/ }).click();
  await expect(rows).toHaveCount(1);
  await expect(page).toHaveURL(/show=sale/);

  // Unknown genres are a not-found page.
  await page.goto('/genre/not-a-genre');
  await expect(page.getByRole('heading', { name: "We couldn't find that page" })).toBeVisible();
});

test('game pages link to their genres, and genre pages have their own search previews', async ({ page, request }) => {
  await page.goto('/game/hollow-knight');
  // Older Steam genres and newer tags both count: "Souls-like" links though the tag is spelt differently elsewhere.
  await page.getByRole('link', { name: 'Metroidvania' }).click();
  await expect(page).toHaveURL(/\/genre\/metroidvania$/);
  await expect(page.locator('.rows .row')).toHaveCount(2);

  const html = await (await request.get('/genre/horror')).text();
  expect(html).toContain('<title>Horror PC games: prices in India · INRcade</title>');
  expect(html).toContain('<link rel="canonical" href="http://localhost:8788/genre/horror">');
  const index = await (await request.get('/genres')).text();
  expect(index).toContain('<title>PC games by genre: prices in India · INRcade</title>');

  // The sitemap lists genres with enough games, and leaves thin ones out.
  const xml = await (await request.get('/sitemap.xml')).text();
  expect(xml).toContain('<loc>http://localhost:8788/genres</loc>');
  expect(xml).toContain('<loc>http://localhost:8788/genre/action</loc>');
  expect(xml).not.toContain('/genre/horror<');
});

test('a Steam wishlist import explains links it cannot use', async ({ page }, info) => {
  await signIn(page, player(info), '/wishlist');
  await expect(page.getByRole('heading', { name: 'Import your Steam wishlist' })).toBeVisible();
  await page.getByLabel('Steam profile link').fill('https://example.com/not steam');
  await page.getByRole('button', { name: 'Import', exact: true }).click();
  await expect(page.getByText(/Paste your Steam profile link, like steamcommunity\.com\/id\/yourname/).first()).toBeVisible();

  // Signed out, the API refuses outright.
  const anon = await playwrightRequest.newContext({ baseURL: 'http://localhost:8788' });
  const res = await anon.post('/api/wishlist/import', { data: { profile: 'gabelogannewell' } });
  expect(res.status()).toBe(401);
  await anon.dispose();
});

test('Hot deals counts upvotes from the last day while the deal lasts', async ({ page, request }) => {
  const { counts } = await (await request.get('/api/votes')).json();
  // Fixtures: two recent upvotes count; one from two days ago doesn't, nor one at a sale price that has ended.
  expect(counts['hollow-knight']).toBe(2);
  expect(counts['dead-cells']).toBeUndefined();
  await page.goto('/hot-deals');
  await expect(page.getByRole('heading', { level: 1, name: 'Hot deals' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Upvote Hollow Knight: 2 upvotes today' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Dead Cells' })).toHaveCount(0);
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Hot deals today' })).toBeVisible();
  await expect(page.getByLabel('2 upvotes', { exact: true })).toBeVisible();
});

test('upvote a deal, find it on Hot deals, take it back', async ({ page }, info) => {
  await signIn(page, player(info), '/game/hades');
  await page.getByRole('button', { name: /^Upvote Hades/ }).click();
  const mine = page.getByRole('button', { name: /^Take back your upvote for Hades: \d+ upvotes? today$/ });
  await expect(mine).toHaveAttribute('aria-pressed', 'true');
  await expect(mine).toContainText('Upvoted');

  // Saved on the server: another page load still has it, and it is ranked.
  await page.goto('/hot-deals');
  await page.getByRole('button', { name: /^Take back your upvote for Hades/ }).click();
  // Still listed until the page is left, so it can be upvoted again.
  await expect(page.getByRole('button', { name: /^Upvote Hades/ })).toBeVisible();
  await expect.poll(async () => (await (await page.request.get('/api/me')).json()).votes).toEqual([]);
});

test('signed out: upvoting asks to sign in, and the API refuses it', async ({ page, request }) => {
  await page.goto('/deals');
  await page.getByRole('button', { name: /^Upvote Elden Ring/ }).click();
  await expect(page.getByRole('dialog', { name: 'Sign in to INRcade' })).toBeVisible();
  expect((await request.post('/api/votes/hades', { data: {} })).status()).toBe(401);
  expect((await request.post('/api/votes/hades', { data: {}, headers: { Origin: 'https://evil.example' } })).status()).toBe(403);
});

test('sales ending soon say so, and sort first', async ({ page }) => {
  await page.goto('/deals?sort=ends');
  await expect(page.getByLabel('Sort by')).toHaveValue('ends');
  const first = page.locator('.row').first();
  await expect(first).toContainText(/ale ends in 2d/);
});

test('icons Google can use, and missing files are real 404s', async ({ request }) => {
  const ico = await request.get('/favicon.ico');
  expect(ico.status()).toBe(200);
  expect(ico.headers()['content-type']).toMatch(/icon/);
  expect((await request.get('/favicon-96.png')).headers()['content-type']).toBe('image/png');
  const home = await (await request.get('/')).text();
  expect(home).toContain('<link rel="icon" href="/favicon.ico" sizes="48x48"');
  expect((await request.get('/no-such-icon.png')).status()).toBe(404);
  // A script from another version, asked for during a deploy: "not found", and never kept in its place.
  const old = await request.get('/assets/index-0ldVersion.js');
  expect(old.status()).toBe(404);
  expect(old.headers()['cache-control']).toBe('no-store');
  expect((await request.get('/game/hades')).status()).toBe(200);
});

test('a sale price the store has not confirmed since the sale ended shows the regular price', async ({ request }) => {
  const { games } = await (await request.get('/api/catalog')).json();
  const epic = (slug: string) => games.find((g: { slug: string }) => g.slug === slug)?.offers.find((o: { store: string }) => o.store === 'epic');
  // The sale ended and Epic hasn't listed the game since.
  expect(epic('lapsed-sale')).toMatchObject({ price: 1899, base: 1899, priceMinor: 189900, endsAt: null });
  // An Epic discount with no end date, missing from the feed for two days.
  expect(epic('undated-sale')).toMatchObject({ price: 999, base: 999 });
  // Not seen for three days, but the sale is still running.
  expect(epic('running-sale')).toMatchObject({ price: 900, base: 1000 });
  // Seen today: unchanged.
  expect(epic('alan-wake-2')).toMatchObject({ price: 824, base: 2748 });
  // The page title (what Google and link previews show) uses the same price.
  const html = await (await request.get('/game/lapsed-sale')).text();
  expect(html).toContain('<title>Lapsed Sale Test price in India: ₹1,899 · INRcade</title>');
});

test('the price chart draws every store, and a lapsed sale ends at the regular price', async ({ page }) => {
  await page.goto('/game/elden-ring');
  await expect(page.getByRole('img', { name: /^Steam price since .*\. Microsoft Store: lowest ₹3,299, now ₹3,299\.$/ })).toBeVisible();
  await expect(page.locator('.chart-legend')).toContainText('Microsoft Store');
  // Tracked for 40 days, so the chart opens on three months rather than a mostly empty year.
  await expect(page.getByRole('button', { name: '3M' })).toHaveAttribute('aria-pressed', 'true');

  await page.goto('/game/lapsed-sale');
  await expect(page.getByRole('img', { name: /^Epic Games Store price since .*: lowest ₹380, now ₹1,899, regular price ₹1,899\.$/ })).toBeVisible();
});

test('search engines get each page’s content, prices and links without running the app', async ({ request }) => {
  const get = async (path: string) => (await request.get(path)).text();
  const game = await get('/game/elden-ring');
  expect(game).toContain('<title>Elden Ring price in India: ₹3,299 (8% off) · INRcade</title>');
  expect(game).toContain('<h1>Elden Ring</h1>');
  expect(game).toContain('Elden Ring costs ₹3,299 on Microsoft Store in India today, 8% off the regular ₹3,599.');
  const blocks = [...game.matchAll(/<script type="application\/ld\+json">(.*?)<\/script>/g)].map((m) => JSON.parse(m[1]));
  const product = blocks.find((b) => b['@type'] === 'Product');
  expect(product.offers).toMatchObject({ '@type': 'AggregateOffer', priceCurrency: 'INR', lowPrice: 3299, highPrice: 3599, offerCount: 2 });
  expect(blocks.some((b) => b['@type'] === 'BreadcrumbList')).toBe(true);

  // A rupee estimate of a dollar price is for people; structured data has only what stores charge in rupees.
  const cyberpunk = await get('/game/cyberpunk-2077');
  expect(cyberpunk).toContain('≈ ₹1,005 ($10.55)');
  expect(cyberpunk).toContain('"lowPrice":962,"highPrice":2999,"offerCount":2');

  const home = await get('/');
  expect(home).toContain('<link rel="canonical" href="http://localhost:8788/">');
  expect(home).toContain('<a href="/genre/action">Action</a>');
  const deals = await get('/deals?sort=price');
  expect(deals).toContain('<title>PC game deals in India today · INRcade</title>');
  expect(deals).toContain('<link rel="canonical" href="http://localhost:8788/deals">');
  expect(deals).toContain('<a href="/game/alan-wake-2">Alan Wake 2</a>');
  expect(await get('/free')).toMatch(/Dead Cells<\/a><span class="num">Free on Epic Games Store until .* IST, usually ₹699/);
  expect(await get('/genre/roguelike')).toContain('<a href="/game/hades">Hades</a>');
  expect(await get('/wishlist')).toContain('<meta name="robots" content="noindex">');
});

test('a returning crawler or browser never gets yesterday’s page as "not modified"', async ({ request }) => {
  // The built file's ETag is the same for every page and only changes on a deploy.
  const built = await request.get('/game/hades');
  expect(built.headers()['etag']).toBeUndefined();
  const file = (await request.get('/favicon.svg')).headers()['etag'];
  for (const etag of [file, '*']) expect((await request.get('/game/hades', { headers: { 'If-None-Match': etag } })).status()).toBe(200);
});

test('addresses that don’t exist are real 404s, and still show the site', async ({ page, request }) => {
  for (const path of ['/no-such-page', '/game/not-a-game', '/genre/not-a-genre']) {
    const res = await request.get(path);
    expect(res.status(), path).toBe(404);
    expect(await res.text()).not.toContain('rel="canonical"');
  }
  for (const path of ['/', '/deals/', '/Deals', '/game/hades', '/genre/action', '/alerts']) expect((await request.get(path)).status(), path).toBe(200);
  expect((await request.head('/game/hades')).status()).toBe(200);
  await page.goto('/no-such-page');
  await expect(page.getByRole('heading', { name: "We couldn't find that page" })).toBeVisible();
});

test('prices are readable before the catalogue loads, and stay put when it does', async ({ page }) => {
  let release!: () => void;
  const held = new Promise<void>((r) => (release = r));
  await page.route('**/api/catalog', async (route) => {
    await held;
    await route.continue();
  });
  await page.goto('/game/elden-ring');
  await expect(page.getByRole('button', { name: 'Sign in' })).toBeVisible(); // the app is running
  await expect(page.getByText(/Elden Ring costs ₹3,299 on Microsoft Store/)).toBeVisible();
  await expect(page.locator('.sk-row')).toHaveCount(0);
  release();
  await expect(page.getByRole('heading', { name: 'Price history' })).toBeVisible();
  await expect(page.getByRole('heading', { level: 1 })).toHaveCount(1);
  await expect(page).toHaveTitle('Elden Ring price in India: ₹3,299 (8% off) · INRcade');
});

test('the Xbox price is shown apart from the PC stores and never becomes the best price', async ({ page, request }) => {
  const shelf = () => page.getByRole('region', { name: 'On a console' });
  await page.goto('/game/elden-ring');
  await expect(shelf()).toContainText('₹2,274');
  await expect(shelf()).toContainText('Console version · sale ends in');
  await expect(shelf().getByRole('link', { name: 'Buy on Xbox' })).toHaveAttribute('href', 'https://www.xbox.com/en-IN/games/store/-/9XELDEN');
  // Cheaper on Xbox, but the best PC price stays ₹3,299.
  await expect(page.locator('.kpi').filter({ hasText: 'Best price today' })).toContainText('₹3,299');
  await expect(page).toHaveTitle('Elden Ring price in India: ₹3,299 (8% off) · INRcade');

  await page.goto('/game/hades');
  await expect(shelf()).toContainText('Also plays on PC with the same purchase');
  // Its sale ended after we last looked, so the regular price shows.
  await page.goto('/game/dead-cells');
  await expect(shelf()).toContainText('₹1,349');
  await expect(shelf()).not.toContainText('₹540');
  await page.goto('/game/hollow-knight');
  await expect(shelf()).toContainText('Not found on Xbox');
  await page.goto('/game/cyberpunk-2077');
  await expect(shelf()).toContainText('Checking soon');

  const html = await (await request.get('/game/elden-ring')).text();
  expect(html).toContain('Elden Ring costs ₹2,274 on Xbox in India, 35% off the regular ₹3,499.');
  expect(html).toContain('"lowPrice":3299,"highPrice":3599,"offerCount":2');
});

test('stores are shown with their logos', async ({ page }, info) => {
  await page.goto('/game/elden-ring');
  // Every store row has one: four PC stores and Xbox.
  await expect(page.locator('.offer .store-logo')).toHaveCount(5);
  await page.goto('/deals');
  const row = page.locator('.row').filter({ hasText: 'Alan Wake 2' });
  // Phones have no store column, so the logo beside the price names the store.
  const logo = row.getByRole('img', { name: 'Epic Games Store' });
  if (info.project.name === 'phone') await expect(logo).toBeVisible();
  else {
    await expect(logo).toBeHidden();
    await expect(row.locator('.store .store-logo')).toBeVisible();
  }
});

test('search understands short names, and asks Steam for the full one', async ({ page }) => {
  const asked: string[] = [];
  await page.route('**/api/steam/search?**', (r) => {
    asked.push(new URL(r.request().url()).searchParams.get('q')!);
    // Steam knows a name we don't, for a game we already track.
    return r.fulfill({ json: asked.at(-1) === 'zagreus' ? [{ appId: 1145360, title: 'Hades', image: null, price: 549, slug: 'hades' }] : [] });
  });
  await page.goto('/');
  const box = page.getByRole('combobox', { name: 'Search games' });
  const options = page.getByRole('option');
  await box.fill('aw2');
  await expect(options).toHaveText([/Alan Wake 2/]);
  await box.fill('cp77');
  await expect(options).toHaveText([/Cyberpunk 2077/]);
  await expect.poll(() => asked).toContain('cyberpunk 2077');
  // The name has room to be read, on phones too.
  const title = options.locator('.r-title');
  expect(await title.evaluate((e) => e.scrollWidth <= e.clientWidth && e.scrollHeight <= e.clientHeight + 1)).toBe(true);
  await box.fill('zagreus');
  await expect(options).toHaveText([/Hades/]);
  await box.press('Enter');
  await expect(page).toHaveURL(/\/game\/hades$/);
});
