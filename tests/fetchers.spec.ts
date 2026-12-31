// The price fetchers, run directly against made-up store answers: no browser, no network.
import { test, expect } from '@playwright/test';
import { gogLookup, msLookup, StoreError } from '../worker/fetchers/sources';
import { lookUpEach } from '../worker/refresh';
import type { Env } from '../worker/http';

const realFetch = globalThis.fetch;
test.afterEach(() => {
  globalThis.fetch = realFetch;
});

/** Runs a queue of titles; returns what was saved and skipped, and the error the run reported. */
async function run(titles: string[], lookup: (title: string) => Promise<string>) {
  const done: string[] = [];
  const env = { DB: { batch: async (list: unknown[]) => void done.push(...(list as string[])) } } as unknown as Env;
  const rows = titles.map((title) => ({ slug: title, title }));
  const note = (s: string) => s as unknown as D1PreparedStatement;
  const error = await lookUpEach(env, rows, lookup, (r) => [note(`saved ${r.slug}`)], (r) => note(`skipped ${r.slug}`)).then(
    () => null,
    (e: Error) => e.message,
  );
  return { done, error };
}

test('a game the store cannot answer for is skipped, and the rest are still priced', async () => {
  const r = await run(['bad', 'a', 'b'], async (t) => {
    if (t === 'bad') throw new StoreError('store.test', 400);
    return t;
  });
  expect(r.done).toEqual(['saved a', 'saved b', 'skipped bad']);
  expect(r.error).toBe('bad: store.test answered 400');
});

test('when the whole store is down or asks us to slow down, nothing is skipped', async () => {
  const down = await run(['a', 'b'], async () => {
    throw new StoreError('store.test', 503);
  });
  expect(down.done).toEqual([]);
  expect(down.error).toContain('503');

  const asked: string[] = [];
  const busy = await run(['a', 'b', 'c'], async (t) => {
    asked.push(t);
    if (t === 'b') throw new StoreError('store.test', 429);
    return t;
  });
  expect(asked).toEqual(['a', 'b']);
  expect(busy.done).toEqual(['saved a']);
});

test('GOG answering with an error is reported as one', async () => {
  globalThis.fetch = async () => new Response('["Something went wrong"]', { status: 400 });
  await expect(gogLookup('Any Game')).rejects.toThrow('catalog.gog.com answered 400');
});

interface Fake {
  id: string;
  title: string;
  consoles?: string[];
  playAnywhere?: boolean;
  packages?: string[];
  prices: { price: number; base: number; on: string[]; members?: boolean; end?: string }[];
}

function microsoftSells(products: Fake[]) {
  globalThis.fetch = async (input) => {
    const url = String(input);
    if (url.includes('autosuggest')) return Response.json({ Results: [{ Products: products.map((p) => ({ ProductId: p.id, Title: p.title, Type: 'Game' })) }] });
    const ids = new URL(url).searchParams.get('bigIds')!.split(',');
    return Response.json({
      Products: products
        .filter((p) => ids.includes(p.id))
        .map((p) => ({
          ProductId: p.id,
          LocalizedProperties: [{ ProductTitle: p.title }],
          Properties: { Attributes: p.playAnywhere ? [{ Name: 'XPA' }] : [], XboxConsoleGenCompatible: p.consoles ?? null },
          DisplaySkuAvailabilities: [
            {
              Sku: { Properties: { Packages: [{ PlatformDependencies: (p.packages ?? []).map((PlatformName) => ({ PlatformName })) }] } },
              Availabilities: p.prices.map((x) => ({
                Actions: ['Details', 'Purchase'],
                RemediationRequired: x.members,
                Conditions: { StartDate: '2020-01-01T00:00:00Z', EndDate: x.end ?? '9998-12-30T00:00:00Z', ClientConditions: { AllowedPlatforms: x.on.map((PlatformName) => ({ PlatformName })) } },
                OrderManagementData: { Price: { CurrencyCode: 'INR', ListPrice: x.price, MSRP: x.base } },
              })),
            },
          ],
        })),
    });
  };
}
const XBOX = 'Windows.Xbox';
const PC = 'Windows.Desktop';

test('PC and Xbox versions sold separately get their own prices', async () => {
  const end = new Date(Date.now() + 5 * 86400000).toISOString();
  microsoftSells([
    { id: 'CONSOLE', title: 'Dead Cells', consoles: ['ConsoleGen8'], packages: [XBOX], prices: [{ price: 539.6, base: 1349, on: [XBOX], end }] },
    { id: 'DLC', title: 'Dead Cells: DLC Bundle', consoles: ['ConsoleGen8'], prices: [{ price: 99, base: 99, on: [XBOX] }] },
    { id: 'DESKTOP', title: 'Dead Cells', packages: [PC], prices: [{ price: 1349, base: 1349, on: [PC] }] },
  ]);
  const r = await msLookup('Dead Cells');
  expect(r.match).toEqual({ id: 'DESKTOP', price: 1349, base: 1349, endsAt: null });
  expect(r.xbox).toEqual({ id: 'CONSOLE', price: 539.6, base: 1349, endsAt: end, pc: false });
});

test('a console-only game has no PC price, and Play Anywhere counts for both', async () => {
  microsoftSells([{ id: 'X', title: 'NBA 2K26 for Xbox Series X|S', consoles: ['ConsoleGen9'], prices: [{ price: 4999, base: 4999, on: [XBOX] }] }]);
  expect(await msLookup('NBA 2K26')).toMatchObject({ match: null, xbox: { id: 'X', price: 4999, pc: false } });

  microsoftSells([{ id: 'XPA', title: 'Hades', consoles: ['ConsoleGen9'], playAnywhere: true, prices: [{ price: 1592, base: 1592, on: [PC, XBOX] }] }]);
  expect(await msLookup('Hades')).toMatchObject({ match: { id: 'XPA', price: 1592 }, xbox: { id: 'XPA', price: 1592, pc: true } });

  microsoftSells([{ id: 'P', title: 'Terraria', packages: ['Windows.WindowsPhone8x'], prices: [{ price: 269, base: 269, on: ['Windows.Mobile'] }] }]);
  expect(await msLookup('Terraria')).toMatchObject({ match: null, xbox: null });
});

test('a price only Game Pass members get is not the price', async () => {
  microsoftSells([
    { id: 'G', title: 'Forza', consoles: ['ConsoleGen9'], playAnywhere: true, prices: [{ price: 2000, base: 2500, on: [PC, XBOX], members: true }, { price: 2500, base: 2500, on: [PC, XBOX] }] },
  ]);
  expect(await msLookup('Forza')).toMatchObject({ match: { price: 2500 }, xbox: { price: 2500 } });
});
