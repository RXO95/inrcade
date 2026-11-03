import { useEffect } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { AnimatePresence, LayoutGroup, motion } from 'motion/react';
import { GENRE_MIN_GAMES, GENRES, genreBySlug, tagKey, type Genre } from '../../shared/genres';
import type { CatalogData, Deal } from '../lib/catalog';
import { DealRow } from '../components/DealRow';
import { CatalogGate } from '../components/Gate';
import { ShowMore, usePaged } from '../components/ShowMore';
import NotFound from './NotFound';
import { SORTS } from './Deals';
import { UpdatedNote } from './Home';

/** Each genre's games, worked out once per catalogue. */
const index = new WeakMap<CatalogData, Map<string, Deal[]>>();
function genreDeals(data: CatalogData) {
  let byGenre = index.get(data);
  if (!byGenre) {
    byGenre = new Map(GENRES.map((g) => [g.slug, []]));
    const wanted = GENRES.map((g) => ({ slug: g.slug, tags: new Set(g.tags.map(tagKey)) }));
    for (const d of data.deals) {
      const own = [...d.game.tags, ...d.game.genres].map(tagKey);
      for (const g of wanted) if (own.some((t) => g.tags.has(t))) byGenre.get(g.slug)!.push(d);
    }
    index.set(data, byGenre);
  }
  return byGenre;
}

/** Steam reviews as a stand-in for popularity. */
const reviews = (d: Deal) => (d.game.rating ? d.game.rating.up + d.game.rating.down : 0);

function GenreTiles({ data, except }: { data: CatalogData; except?: string }) {
  const byGenre = genreDeals(data);
  const listed = GENRES.filter((g) => g.slug !== except && byGenre.get(g.slug)!.length >= GENRE_MIN_GAMES);
  return (
    <ul className="genre-tiles">
      {listed.map((g) => {
        const deals = byGenre.get(g.slug)!;
        const onSale = deals.filter((d) => d.pct > 0).length;
        return (
          <li key={g.slug}>
            <Link to={`/genre/${g.slug}`} className="genre-tile">
              <span className="n">{g.name}</span>
              <span className="small faint num">
                {deals.length} games{onSale > 0 && <span className="drop"> · {onSale} on sale</span>}
              </span>
            </Link>
          </li>
        );
      })}
    </ul>
  );
}

export default function Genres() {
  return (
    <CatalogGate title="Genres">
      {(data) => (
        <>
          <div className="title-row">
            <div>
              <h1>Genres</h1>
              <p>PC game prices in India, grouped by what players on Steam call them.</p>
            </div>
          </div>
          <GenreTiles data={data} />
          <UpdatedNote data={data} />
        </>
      )}
    </CatalogGate>
  );
}

type Show = 'all' | 'sale' | 'lows';
type Sort = 'popular' | keyof typeof SORTS;

const SHOWS: { id: Show; label: string; test: (d: Deal) => boolean }[] = [
  { id: 'all', label: 'All games', test: () => true },
  { id: 'sale', label: 'On sale', test: (d) => d.pct > 0 },
  { id: 'lows', label: 'Lowest recorded', test: (d) => d.atLow },
];

const GENRE_SORTS: Record<Sort, { label: string; fn: (a: Deal, b: Deal) => number }> = {
  popular: { label: 'Most popular', fn: (a, b) => reviews(b) - reviews(a) || a.game.title.localeCompare(b.game.title) },
  ...SORTS,
};

export function GenrePage() {
  const { slug = '' } = useParams();
  const genre = genreBySlug.get(slug);
  if (!genre) return <NotFound />;
  return <CatalogGate title={`${genre.name} PC games`}>{(data) => <GenreBody data={data} genre={genre} />}</CatalogGate>;
}

function GenreBody({ data, genre }: { data: CatalogData; genre: Genre }) {
  const [params, setParams] = useSearchParams();
  const show = (params.get('show') as Show) || 'all';
  const sort = (params.get('sort') as Sort) || 'popular';
  const set = (k: string, v: string, dflt: string) => {
    const next = new URLSearchParams(params);
    if (v === dflt) next.delete(k);
    else next.set(k, v);
    setParams(next, { replace: true });
  };
  const { n, more } = usePaged(genre.slug + params.toString());

  const all = genreDeals(data).get(genre.slug)!;
  const current = SHOWS.find((s) => s.id === show) ?? SHOWS[0];
  const list = all.filter(current.test).sort((GENRE_SORTS[sort] ?? GENRE_SORTS.popular).fn);
  const word = genre.name === 'RPG' ? genre.name : genre.name.toLowerCase();
  useEffect(() => {
    document.title = `${genre.name} PC games: prices in India · INRcade`;
  }, [genre.name]);

  return (
    <>
      <div className="title-row">
        <div>
          <h1>{genre.name} PC games</h1>
          <p>Prices in India for {word} games across Steam, Epic Games, GOG and Microsoft Store.</p>
        </div>
        <Link to="/genres" className="btn">
          All genres
        </Link>
      </div>

      <LayoutGroup id="genre">
        <div className="counts" role="group" aria-label="Show" style={{ gridTemplateColumns: 'repeat(3, minmax(0, 1fr))' }}>
          {SHOWS.map((s) => (
            <button key={s.id} type="button" className="count-card" aria-pressed={show === s.id} onClick={() => set('show', s.id, 'all')}>
              {show === s.id && <motion.span layoutId="genre-sel" className="sel" transition={{ type: 'spring', stiffness: 500, damping: 38 }} />}
              <span className="l">{s.label}</span>
              <span className="v">{all.filter(s.test).length}</span>
            </button>
          ))}
        </div>
      </LayoutGroup>

      <section className="card" aria-labelledby="genre-list-h">
        <div className="toolbar">
          <h2 id="genre-list-h" aria-live="polite">
            {list.length} {list.length === 1 ? 'game' : 'games'}
          </h2>
          <div className="filters">
            <label className="visually-hidden" htmlFor="genre-sort">
              Sort by
            </label>
            <select id="genre-sort" className="select" value={sort} onChange={(e) => set('sort', e.target.value, 'popular')}>
              {Object.entries(GENRE_SORTS).map(([k, s]) => (
                <option key={k} value={k}>
                  {s.label}
                </option>
              ))}
            </select>
          </div>
        </div>
        {list.length === 0 ? (
          <div className="empty">
            <h3>Nothing here today</h3>
            <p>No {word} games are {show === 'sale' ? 'on sale' : 'at their lowest recorded price'} right now.</p>
            <button type="button" className="btn" onClick={() => set('show', 'all', 'all')}>
              Show all {word} games
            </button>
          </div>
        ) : (
          <ul className="rows">
            <AnimatePresence mode="popLayout" initial={false}>
              {list.slice(0, n).map((d, i) => (
                <DealRow
                  key={d.game.slug}
                  deal={d}
                  layout="position"
                  initial={{ opacity: 0, y: 16 }}
                  animate={{ opacity: 1, y: 0, transition: { delay: Math.min(i, 12) * 0.025, duration: 0.4, ease: [0.16, 1, 0.3, 1] } }}
                  exit={{ opacity: 0, scale: 0.98, transition: { duration: 0.15 } }}
                  transition={{ layout: { type: 'spring', stiffness: 420, damping: 40 } }}
                />
              ))}
            </AnimatePresence>
          </ul>
        )}
        <ShowMore shown={Math.min(n, list.length)} total={list.length} onMore={more} />
      </section>

      <section aria-labelledby="more-genres-h" style={{ marginTop: 'var(--gap)' }}>
        <h2 id="more-genres-h" className="section-h">
          More genres
        </h2>
        <GenreTiles data={data} except={genre.slug} />
      </section>
      <UpdatedNote data={data} />
    </>
  );
}
