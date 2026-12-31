// How search matches what people type (shared/search.ts). No browser, no network.
import { test, expect } from '@playwright/test';
import { buildIndex, search, spellOut } from '../shared/search';

const TITLES: [string, number][] = [
  ['Grand Theft Auto V Enhanced', 900],
  ['Grand Theft Auto IV: The Complete Edition', 500],
  ['Grand Theft Auto: San Andreas – The Definitive Edition', 100],
  ["IGTAP: an Incremental Game That's Also a Platformer", 50],
  ['Red Dead Redemption 2', 800],
  ['Red Dead Redemption', 90],
  ['City Car Driving', 40],
  ['Call of Duty®: Modern Warfare® III', 60],
  ['Call of Duty®: Black Ops 6', 70],
  ['CODE VEIN', 300],
  ['The Witcher 3: Wild Hunt', 950],
  ['The Last of Us™ Part II Remastered', 80],
  ["Marvel's Spider-Man 2", 85],
  ['God of War Ragnarök', 88],
  ['Cyberpunk 2077', 890],
  ['ELDEN RING', 880],
  ['Battlefield™ 6', 400],
  ['Minecraft Dungeons', 30],
];
const index = buildIndex(TITLES, ([title, reviews]) => ({ title, developer: title === 'ELDEN RING' ? 'FromSoftware' : null, rating: { up: reviews, down: 0 } }));
const find = (q: string) => search(index, q, 6).map(([t]) => t);

test('initials find the series, most reviewed first, and nothing that only shares the letters', () => {
  expect(find('gta')).toEqual(TITLES.slice(0, 3).map(([t]) => t));
  expect(find('rdr')).toEqual(['Red Dead Redemption 2', 'Red Dead Redemption']);
  expect(find('gta san andreas')).toEqual([TITLES[2][0]]);
});

test('numbers match as digits or Roman numerals, joined or not', () => {
  for (const q of ['gta 5', 'gta5', 'GTA V', 'gtav', 'grand theft auto 5']) expect(find(q), q).toEqual([TITLES[0][0]]);
  expect(find('rdr2')).toEqual(['Red Dead Redemption 2']);
  expect(find('witcher3')).toEqual(['The Witcher 3: Wild Hunt']);
  expect(find('tlou2')).toEqual(['The Last of Us™ Part II Remastered']);
});

test('nicknames beat titles that merely start with the same letters', () => {
  expect(find('cod')).toEqual(['Call of Duty®: Black Ops 6', 'Call of Duty®: Modern Warfare® III', 'CODE VEIN']);
  expect(find('cod mw3')).toEqual(['Call of Duty®: Modern Warfare® III']);
  expect(find('bf6')).toEqual(['Battlefield™ 6']);
  expect(spellOut('BF6')).toBe('battlefield 6');
  expect(spellOut('constructor')).toBe('constructor');
});

test('punctuation, accents and small typos do not matter', () => {
  expect(find('spiderman')).toEqual(["Marvel's Spider-Man 2"]);
  expect(find('ragnarok')).toEqual(['God of War Ragnarök']);
  for (const q of ['cyberpnk', 'cyebrpunk', 'cyberpunk 2077']) expect(find(q), q).toEqual(['Cyberpunk 2077']);
  expect(find('elden rng')).toEqual(['ELDEN RING']);
  expect(find('craft')).toEqual(['Minecraft Dungeons']);
  expect(find('fromsoft')).toEqual(['ELDEN RING']);
  expect(find('xyzzy')).toEqual([]);
  expect(find('™')).toEqual([]);
});

test('a second list shows only strong matches', () => {
  const index = buildIndex([{ title: 'Outbreak: Shades of Horror', developer: null, rating: null }, { title: 'Hades II', developer: null, rating: null }], (g) => g);
  expect(search(index, 'hades', 4).map((g) => g.title)).toEqual(['Hades II', 'Outbreak: Shades of Horror']);
  expect(search(index, 'hades', 4, true).map((g) => g.title)).toEqual(['Hades II']);
  expect(search(index, 'hadse', 4, true)).toEqual([]);
});
