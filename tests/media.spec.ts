// Trailers and screenshots: what is taken from each store, and the gallery on game pages.
import { expect, test, type Page } from '@playwright/test';
import { steamMedia, xboxMedia } from '../worker/fetchers/sources';

const realFetch = globalThis.fetch;
test.afterEach(() => {
  globalThis.fetch = realFetch;
});

test('Steam: trailers that can be streamed, and only what is for all ages', async () => {
  const hls = [{ encoding: 'dash_h264', cdn_path: 'a.mpd' }, { encoding: 'hls_h264', cdn_path: '1/2/master.m3u8' }];
  globalThis.fetch = async () =>
    Response.json({
      response: {
        store_items: [
          {
            trailers: {
              highlights: [
                { trailer_name: 'Adults only', all_ages: false, adaptive_trailers: hls },
                { trailer_name: 'Old format', all_ages: true },
                { trailer_name: 'Launch', all_ages: true, screenshot_medium: '9/x/movie_600x337.jpg', adaptive_trailers: hls },
              ],
            },
            screenshots: { all_ages_screenshots: [{ filename: 'steam/apps/1/ss_a.jpg?t=5' }], mature_content_screenshots: [{ filename: 'steam/apps/1/ss_m.jpg' }] },
          },
        ],
      },
    });
  const at = 'https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/';
  expect(await steamMedia(1)).toEqual({
    videos: [{ title: 'Launch', poster: `${at}9/x/movie_600x337.jpg`, src: 'https://video.akamai.steamstatic.com/store_trailers/1/2/master.m3u8' }],
    shots: [{ thumb: `${at}1/ss_a.600x338.jpg?t=5`, full: `${at}1/ss_a.1920x1080.jpg?t=5` }],
  });
  globalThis.fetch = async () => Response.json({ response: {} });
  expect(await steamMedia(1)).toEqual({ videos: [], shots: [] });
});

test('Xbox: screenshots, and only trailers on the server that still has them', async () => {
  const picture = '//store-images.s-microsoft.com/image/apps.1';
  globalThis.fetch = async () =>
    Response.json({
      Products: [
        {
          LocalizedProperties: [
            {
              ProductTitle: 'X',
              Images: [{ ImagePurpose: 'Poster', Uri: `${picture}.p` }, { ImagePurpose: 'Screenshot', Uri: `${picture}.s` }],
              CMSVideos: [
                { HLS: 'https://cdn-dynmedia-1.microsoft.com/is/content/gone.m3u8', Caption: 'Gone' },
                { HLS: 'https://cdn.trailers.xboxservices.com/t/manifest.m3u8', Caption: 'Launch Trailer', PreviewImage: { Uri: `${picture}.v` } },
              ],
            },
          ],
        },
      ],
    });
  expect(await xboxMedia('9NP019G7NZXT')).toEqual({
    videos: [{ title: 'Launch Trailer', poster: `https:${picture}.v?w=600`, src: 'https://cdn.trailers.xboxservices.com/t/manifest.m3u8' }],
    shots: [{ thumb: `https:${picture}.s?w=600`, full: `https:${picture}.s?w=1600` }],
  });
});

test('Xbox: a screenshot listed for several devices is shown once', async () => {
  const picture = '//store-images.s-microsoft.com/image/apps.';
  const sells = (...shots: [on: string | undefined, file: string][]) => {
    const Images = shots.map(([ImagePositionInfo, file]) => ({ ImagePurpose: 'Screenshot', ImagePositionInfo, Uri: picture + file }));
    globalThis.fetch = async () => Response.json({ Products: [{ LocalizedProperties: [{ ProductTitle: 'X', Images }] }] });
  };
  const files = async () => (await xboxMedia('9NP019G7NZXT')).shots.map((s) => s.full.match(/apps\.(\w+)/)![1]);

  sells(['Desktop/1', 'a'], ['Xbox/1', 'a'], ['Desktop/2', 'pc'], ['Xbox/2', 'b']);
  expect(await files()).toEqual(['a', 'b']);
  sells(['Desktop/1', 'a'], ['Mobile/1', 'a'], ['Desktop/2', 'b']); // none for Xbox: whatever there is
  expect(await files()).toEqual(['a', 'b']);
  sells([undefined, 'a'], [undefined, 'a']);
  expect(await files()).toEqual(['a']);
});

const PIXEL = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
async function withMedia(page: Page, videos: number, shots = 2) {
  const cdn = 'https://shared.akamai.steamstatic.com/test';
  await page.route(`${cdn}/**`, (r) => r.fulfill({ contentType: 'image/png', body: PIXEL }));
  await page.route('https://video.akamai.steamstatic.com/**', (r) => r.fulfill({ status: 404, headers: { 'Access-Control-Allow-Origin': '*' }, body: '' }));
  await page.route(/\/media\?v=\d+$/, (r) =>
    r.fulfill({
      json: {
        videos: Array.from({ length: videos }, (_, i) => ({ title: `Trailer ${i + 1}`, poster: `${cdn}/p${i}.png`, src: `https://video.akamai.steamstatic.com/${i}.m3u8` })),
        shots: Array.from({ length: shots }, (_, i) => ({ thumb: `${cdn}/t${i}.png`, full: `${cdn}/f${i}.png` })),
      },
    }),
  );
}

test('screenshots open full size, move with the arrows and close', async ({ page }) => {
  await withMedia(page, 1);
  const asked: string[] = [];
  page.on('request', (r) => r.url().includes('.m3u8') && asked.push(r.url()));
  await page.goto('/game/hades');
  const gallery = page.getByRole('region', { name: 'Trailers and screenshots' });
  await expect(gallery.getByRole('button')).toHaveCount(3);
  await gallery.getByRole('button', { name: /screenshot 1 of 2/ }).click();
  const viewer = page.getByRole('dialog');
  await expect(viewer.getByRole('img', { name: 'Hades, screenshot 1 of 2' })).toBeVisible();
  await page.keyboard.press('ArrowRight');
  await expect(viewer.getByRole('img', { name: 'Hades, screenshot 2 of 2' })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(viewer).toBeHidden();
  expect(asked).toEqual([]); // no video until someone presses play
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
});

test('a trailer that won’t play says so and offers YouTube', async ({ page }) => {
  await withMedia(page, 1);
  await page.goto('/game/hades');
  await page.getByRole('button', { name: 'Play trailer: Trailer 1' }).click();
  const viewer = page.getByRole('dialog');
  await expect(viewer.getByText('This trailer won’t play here.')).toBeVisible({ timeout: 20_000 });
  await expect(viewer.getByRole('link', { name: /Find the trailer on YouTube/ })).toHaveAttribute('href', 'https://www.youtube.com/results?search_query=Hades%20trailer');
});

test('a trailer starts sharp, and the quality menu holds for the next one', async ({ page }, info) => {
  await withMedia(page, 2);
  const at = (bitrate: number, size: string, name: string) => `#EXT-X-STREAM-INF:BANDWIDTH=${bitrate},RESOLUTION=${size}\n${name}.m3u8\n`;
  const master = '#EXTM3U\n' + at(250_000, '320x180', 'q180') + at(3_300_000, '1280x720', 'q720') + at(4_600_000, '1920x1080', 'low1080') + at(5_900_000, '1920x1080', 'q1080');
  const asked: string[] = [];
  await page.route('https://video.akamai.steamstatic.com/**', (r) => {
    const name = r.request().url().split('/').pop()!;
    if (/^\d/.test(name)) return r.fulfill({ contentType: 'application/vnd.apple.mpegurl', headers: { 'Access-Control-Allow-Origin': '*' }, body: master });
    asked.push(name); // left unanswered: which quality is asked for is what matters here
  });
  await page.goto('/game/hades');
  await page.getByRole('button', { name: 'Play trailer: Trailer 1' }).click();
  const menu = page.getByRole('combobox', { name: 'Video quality' });
  await expect(menu).toHaveValue('auto');
  await expect(menu.getByRole('option')).toHaveText(['Auto', '1080p', '720p', '180p']);
  await expect.poll(() => asked[0]).toBe(info.project.name === 'phone' ? 'q720.m3u8' : 'q1080.m3u8');

  await menu.selectOption('180p');
  await expect(menu).toHaveValue('180');
  asked.length = 0;
  await page.getByRole('button', { name: 'Next', exact: true }).click();
  await expect(menu).toHaveValue('180');
  await expect.poll(() => asked[0]).toBe('q180.m3u8');
});

test('an Xbox game has them too, with a YouTube link when there is no trailer', async ({ page }) => {
  await withMedia(page, 0);
  await page.goto('/xbox/grand-theft-auto-vi-9testgta6000');
  const gallery = page.getByRole('region', { name: 'Screenshots' });
  await expect(gallery.getByRole('button')).toHaveCount(2);
  await expect(gallery.getByRole('link', { name: /Find the trailer on YouTube/ })).toHaveAttribute('href', /search_query=Grand%20Theft%20Auto%20VI%20trailer/);
});

test('a game without pictures shows no gallery, and unknown games answer 404', async ({ page, request }) => {
  await page.goto('/game/hades'); // the test server asks no store
  await expect(page.getByRole('heading', { name: 'Price history' })).toBeVisible();
  await expect(page.locator('.gallery')).toHaveCount(0);
  expect(await (await request.get('/api/games/hades/media')).json()).toEqual({ videos: [], shots: [] });
  expect((await request.get('/api/games/not-a-game/media')).status()).toBe(404);
  expect((await request.get('/api/xbox/9NOTHERE0000/media')).status()).toBe(404);
});
