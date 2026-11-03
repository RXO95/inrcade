// Genre pages (/genre/<slug>), built from Steam's player-voted tags.
// The fetcher keeps, for each game, the tags below that Steam gives it (TAG_NAMES), most-voted first.

/** Steam tag id → name, for every tag a genre page uses. Ids from Steam's IStoreService/GetTagList. */
export const TAG_NAMES: Record<number, string> = {
  19: 'Action', 21: 'Adventure', 122: 'RPG', 4434: 'JRPG', 4231: 'Action RPG', 1695: 'Open World',
  9: 'Strategy', 1741: 'Turn-Based Strategy', 4364: 'Grand Strategy', 1670: '4X', 1708: 'Tactical',
  599: 'Simulation', 10235: 'Life Sim', 12472: 'Management', 255534: 'Automation', 4328: 'City Builder', 220585: 'Colony Sim', 7332: 'Base Building',
  1667: 'Horror', 1721: 'Psychological Horror', 3978: 'Survival Horror', 1662: 'Survival', 1659: 'Zombies',
  1716: 'Roguelike', 3959: 'Roguelite', 29482: 'Souls-like', 1774: 'Shooter', 1663: 'FPS', 3814: 'Third-Person Shooter',
  699: 'Racing', 1644: 'Driving', 701: 'Sports', 1743: 'Fighting', 1646: 'Hack and Slash', 1687: 'Stealth',
  1664: 'Puzzle', 1625: 'Platformer', 1628: 'Metroidvania', 1742: 'Story Rich', 6426: 'Choices Matter',
  3810: 'Sandbox', 1702: 'Crafting', 97376: 'Cozy', 87918: 'Farming Sim', 1685: 'Co-op', 3843: 'Online Co-Op', 3841: 'Local Co-Op',
  1666: 'Card Game', 32322: 'Deckbuilding', 3799: 'Visual Novel', 4085: 'Anime', 1698: 'Point & Click', 5716: 'Mystery', 5613: 'Detective',
  3942: 'Sci-fi', 1755: 'Space', 1684: 'Fantasy', 492: 'Indie', 597: 'Casual',
};

export interface Genre {
  slug: string;
  name: string; // as in "Horror PC games"
  tags: string[]; // a game belongs when it has any of these (or the same word among its Steam genres)
}

export const GENRES: Genre[] = [
  { slug: 'action', name: 'Action', tags: ['Action'] },
  { slug: 'adventure', name: 'Adventure', tags: ['Adventure'] },
  { slug: 'rpg', name: 'RPG', tags: ['RPG', 'JRPG', 'Action RPG'] },
  { slug: 'open-world', name: 'Open world', tags: ['Open World'] },
  { slug: 'strategy', name: 'Strategy', tags: ['Strategy', 'Turn-Based Strategy', 'Grand Strategy', '4X'] },
  { slug: 'tactical', name: 'Tactical', tags: ['Tactical'] },
  { slug: 'simulation', name: 'Simulation', tags: ['Simulation', 'Life Sim'] },
  { slug: 'management', name: 'Management and automation', tags: ['Management', 'Automation'] },
  { slug: 'city-builder', name: 'City and colony builder', tags: ['City Builder', 'Colony Sim', 'Base Building'] },
  { slug: 'horror', name: 'Horror', tags: ['Horror', 'Psychological Horror', 'Survival Horror'] },
  { slug: 'survival', name: 'Survival', tags: ['Survival'] },
  { slug: 'zombies', name: 'Zombie', tags: ['Zombies'] },
  { slug: 'roguelike', name: 'Roguelike and roguelite', tags: ['Roguelike', 'Roguelite'] },
  { slug: 'souls-like', name: 'Souls-like', tags: ['Souls-like'] },
  { slug: 'shooter', name: 'Shooter', tags: ['Shooter', 'FPS', 'Third-Person Shooter'] },
  { slug: 'racing', name: 'Racing and driving', tags: ['Racing', 'Driving'] },
  { slug: 'sports', name: 'Sports', tags: ['Sports'] },
  { slug: 'fighting', name: 'Fighting', tags: ['Fighting'] },
  { slug: 'hack-and-slash', name: 'Hack and slash', tags: ['Hack and Slash'] },
  { slug: 'stealth', name: 'Stealth', tags: ['Stealth'] },
  { slug: 'puzzle', name: 'Puzzle', tags: ['Puzzle'] },
  { slug: 'platformer', name: 'Platformer', tags: ['Platformer'] },
  { slug: 'metroidvania', name: 'Metroidvania', tags: ['Metroidvania'] },
  { slug: 'story-rich', name: 'Story-rich', tags: ['Story Rich', 'Choices Matter'] },
  { slug: 'sandbox', name: 'Sandbox and crafting', tags: ['Sandbox', 'Crafting'] },
  { slug: 'cozy', name: 'Cozy and farming', tags: ['Cozy', 'Farming Sim'] },
  { slug: 'co-op', name: 'Co-op', tags: ['Co-op', 'Online Co-Op', 'Local Co-Op'] },
  { slug: 'card-games', name: 'Card and deckbuilding', tags: ['Card Game', 'Deckbuilding'] },
  { slug: 'visual-novel', name: 'Visual novel', tags: ['Visual Novel'] },
  { slug: 'anime', name: 'Anime', tags: ['Anime'] },
  { slug: 'point-and-click', name: 'Point-and-click', tags: ['Point & Click'] },
  { slug: 'mystery', name: 'Mystery and detective', tags: ['Mystery', 'Detective'] },
  { slug: 'sci-fi', name: 'Sci-fi and space', tags: ['Sci-fi', 'Space'] },
  { slug: 'fantasy', name: 'Fantasy', tags: ['Fantasy'] },
  { slug: 'indie', name: 'Indie', tags: ['Indie'] },
  { slug: 'casual', name: 'Casual', tags: ['Casual'] },
];

export const genreBySlug = new Map(GENRES.map((g) => [g.slug, g]));

/** Tags compared without case or punctuation, so Steam's "Souls-like" matches an older "Soulslike" genre. */
export const tagKey = (t: string) => t.toLowerCase().replace(/[^a-z0-9]/g, '');

/** A genre page lists a game when one of its tags or Steam genres matches. */
export function inGenre(game: { tags: string[]; genres: string[] }, genre: Genre) {
  const want = new Set(genre.tags.map(tagKey));
  return [...game.tags, ...game.genres].some((t) => want.has(tagKey(t)));
}

/** Genre pages with fewer games than this are left out of menus and the sitemap. */
export const GENRE_MIN_GAMES = 6;
