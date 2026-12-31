// Finds games the way people type them: "gta", "rdr2", "witcher 3", "cod mw3", "cyberpnk". Every word typed must match
// something in the title, and better kinds of match come first.

export interface Searchable {
  title: string;
  developer: string | null;
  rating: { up: number; down: number } | null;
}

/** Nicknames that aren't the title's initials, or whose initials would lose to other titles ("Code Vein" for "cod"). */
const NICKNAMES: Record<string, string> = {
  ac: 'assassins creed',
  bf: 'battlefield',
  cod: 'call of duty',
  cp: 'cyberpunk',
  cp77: 'cyberpunk 2077',
  cs: 'counter strike',
  cs2: 'counter strike',
  csgo: 'counter strike',
  er: 'elden ring',
  fifa: 'ea sports fc',
  fm: 'football manager',
  gta: 'grand theft auto',
  pubg: 'pubg battlegrounds',
  r6: 'rainbow six',
  r6s: 'rainbow six siege',
  tlou: 'the last of us',
  tlou1: 'the last of us part 1',
  tlou2: 'the last of us part 2',
};

const ROMAN = ['', 'i', 'ii', 'iii', 'iv', 'v', 'vi', 'vii', 'viii', 'ix', 'x', 'xi', 'xii', 'xiii', 'xiv', 'xv', 'xvi'];
const NUMBER = new Map(ROMAN.map((r, n) => [r, String(n)]));
NUMBER.delete('');

/** Lower case, no accents or punctuation: "God of War™ Ragnarök" → ["god", "of", "war", "ragnarok"]. */
const words = (t: string) =>
  t
    .normalize('NFD')
    .toLowerCase()
    .replace(/[\u0300-\u036f®™©'’]/g, '')
    .replace(/&/g, ' and ')
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean);

/** Numbers as digits, so "V" and "5" are the same. */
const digits = (w: string) => NUMBER.get(w) ?? w;

interface Entry<T> {
  item: T;
  words: string[];
  nums: string[]; // `words` with Roman numerals as digits
  plain: string; // the title with spaces, for matching from its start
  joined: string; // no spaces, so "spiderman" finds "Spider-Man"
  joinedNums: string;
  dev: string;
  reviews: number;
}

export type SearchIndex<T> = Entry<T>[];

export function buildIndex<T>(items: T[], of: (item: T) => Searchable): SearchIndex<T> {
  return items.map((item) => {
    const g = of(item);
    const w = words(g.title);
    // "Witcher" is the start of "The Witcher 3".
    const named = w[0] === 'the' && w.length > 1 ? w.slice(1) : w;
    const nums = w.map(digits);
    return { item, words: w, nums, plain: named.map(digits).join(' '), joined: w.join(''), joinedNums: nums.join(''), dev: words(g.developer ?? '').join(' '), reviews: g.rating ? g.rating.up + g.rating.down : 0 };
  });
}

/** `s` spells the initials of the words from `i` on, numbers in full: "gta5" and "gtav" for "Grand Theft Auto V". */
function initials(e: Entry<unknown>, s: string, i: number, used = 0): boolean {
  if (s === '') return used > 1;
  if (i >= e.words.length) return false;
  const [w, n] = [e.words[i], e.nums[i]];
  if (/^\d/.test(n)) return (s.startsWith(n) && initials(e, s.slice(n.length), i + 1, used + 1)) || (s.startsWith(w) && initials(e, s.slice(w.length), i + 1, used + 1));
  return s[0] === w[0] && initials(e, s.slice(1), i + 1, used + 1);
}

/** At most `max` letters added, missing, wrong or swapped, against the start of `w` as far as has been typed. */
function nearly(s: string, w: string, max: number) {
  let before: number[] = [];
  let prev = Array.from({ length: w.length + 1 }, (_, j) => j);
  for (let i = 1; i <= s.length; i++) {
    const row = [i];
    for (let j = 1; j <= w.length; j++) {
      row[j] = Math.min(prev[j] + 1, row[j - 1] + 1, prev[j - 1] + (s[i - 1] === w[j - 1] ? 0 : 1));
      if (i > 1 && j > 1 && s[i - 1] === w[j - 2] && s[i - 2] === w[j - 1]) row[j] = Math.min(row[j], before[j - 2] + 1);
    }
    before = prev;
    prev = row;
  }
  return Math.min(...prev.slice(Math.max(0, s.length - max))) <= max;
}

/** How well one typed word matches a title: 0 a word or its start, 1 initials, 2 letters inside, 3 a typo; null not at all. */
function matchWord(e: Entry<unknown>, s: string, typos: boolean, alone: boolean): number | null {
  const n = digits(s);
  // One digit must be the whole number: "2" isn't the start of "2077".
  if (/^\d$/.test(s) ? e.nums.includes(s) : e.words.some((w) => w.startsWith(s)) || (n !== s && e.nums.includes(n))) return 0;
  if (s.length > 1 && !/^\d+$/.test(s)) {
    for (let i = 0; i < e.words.length; i++) if (initials(e, s, i)) return i === 0 || (i === 1 && e.words[0] === 'the') ? 1 : 1.5;
    // Three letters running from one word into the next is a coincidence: "rdr" in "City Car Driving".
    if (s.length > 3 ? e.joined.includes(s) || e.joinedNums.includes(s) : e.words.some((w) => w.includes(s))) return 2;
    // Short words are close to too many others to guess at, unless the rest of the search narrows it down.
    const max = s.length >= 8 ? 2 : s.length >= (alone ? 5 : 3) ? 1 : 0;
    if (typos && max && e.words.some((w) => w[0] === s[0] && w.length > 3 && nearly(s, w, max))) return 3;
  }
  return null;
}

/** The words typed, with nicknames written out: "cod mw3" → "call of duty mw3", "bf6" → "battlefield 6". */
export function spellOut(query: string) {
  return words(query)
    .map((w) => {
      if (Object.hasOwn(NICKNAMES, w)) return NICKNAMES[w];
      const numbered = /^([a-z]+?)(\d+|[ivx]+)$/.exec(w);
      return numbered && Object.hasOwn(NICKNAMES, numbered[1]) ? `${NICKNAMES[numbered[1]]} ${numbered[2]}` : w;
    })
    .join(' ');
}

/** Whether `spellOut` changes anything. */
export const hasNickname = (query: string) => spellOut(query) !== words(query).join(' ');

/** A score this good or better is a word of the title, its start, or the title's own initials. */
const INITIALS = 4;

function score(e: Entry<unknown>, typed: string[], typos: boolean): number | null {
  const whole = typed.map(digits).join(' ');
  if (e.plain === whole || e.nums.join(' ') === whole) return 0;
  if (e.plain.startsWith(`${whole} `)) return 2;
  let worst = 0;
  for (const s of typed) {
    const m = matchWord(e, s, typos, typed.length === 1);
    if (m === null) return e.dev && e.dev.includes(typed.join(' ')) ? 8 : null;
    worst = Math.max(worst, m);
  }
  return worst === 0 && e.plain.startsWith(typed.join(' ')) ? 2 : 3 + worst;
}

/**
 * The games matching `query`, best match first and then most reviewed. `strong` leaves out letters found inside other
 * words and guesses at typos, for a second list shown under one that already has the answer.
 */
export function search<T>(index: SearchIndex<T>, query: string, limit: number, strong = false): T[] {
  const typed = words(query);
  if (typed.length === 0) return [];
  const spelled = spellOut(query).split(' ');
  const nickname = hasNickname(query);
  const run = (typos: boolean) => {
    const found = index
      .flatMap((e) => {
        const asTyped = score(e, typed, typos);
        const meant = nickname ? score(e, spelled, false) : null;
        if (asTyped === null && meant === null) return [];
        // What a nickname stands for comes just ahead of titles that happen to start with it.
        return [{ e, s: Math.min(asTyped ?? Infinity, meant === null ? Infinity : meant - 0.5) }];
      })
      .sort((a, b) => a.s - b.s || b.e.reviews - a.e.reviews);
    // "gta" means the games it stands for, not also every title with those letters somewhere inside.
    const short = typed.length === 1 && typed[0].length <= 4 && found.length > 0 && found[0].s <= INITIALS;
    return (short || strong ? found.filter((x) => x.s <= INITIALS) : found).slice(0, limit).map((x) => x.e.item);
  };
  const exact = run(false);
  // Guess at typos only when nothing matches as typed.
  return exact.length || strong ? exact : run(true);
}
