import { Link, useSearchParams } from 'react-router-dom';
import { AnimatePresence, LayoutGroup, motion } from 'motion/react';
import { STORES, type CatalogData, type Deal, type StoreId } from '../lib/catalog';
import { DealRow } from '../components/DealRow';
import { CatalogGate } from '../components/Gate';
import { ShowMore, usePaged } from '../components/ShowMore';
import { discountPct, inr, steamVerdict } from '../lib/format';
import { UpdatedNote } from './Home';

type Filter = 'all' | 'sale' | 'lows' | 'gamepass';
type Sort = 'pct' | 'ends' | 'price' | 'rating' | 'title';

const FILTERS: { id: Filter; label: string; test: (d: Deal) => boolean }[] = [
  { id: 'all', label: 'All games', test: () => true },
  { id: 'sale', label: 'On sale', test: (d) => d.pct > 0 },
  { id: 'lows', label: 'Lowest recorded', test: (d) => d.atLow },
  { id: 'gamepass', label: 'PC Game Pass', test: (d) => d.game.gamePass },
];

export const SORTS: Record<Sort, { label: string; fn: (a: Deal, b: Deal) => number }> = {
  pct: { label: 'Biggest discount', fn: (a, b) => b.pct - a.pct || a.best.price - b.best.price },
  ends: { label: 'Sale ending soonest', fn: (a, b) => endsAt(a) - endsAt(b) || b.pct - a.pct },
  price: { label: 'Lowest price', fn: (a, b) => a.best.price - b.best.price },
  rating: { label: 'Best rated', fn: (a, b) => score(b) - score(a) || b.pct - a.pct },
  title: { label: 'Name, A to Z', fn: (a, b) => a.game.title.localeCompare(b.game.title) },
};

/** When the best offer's discount ends; games with no end date (or no discount) sort last. */
const endsAt = (d: Deal) => (d.pct > 0 && d.best.endsAt ? new Date(d.best.endsAt).getTime() : Infinity);

/** Steam's share of positive reviews, for sorting; games with few reviews sort last. */
const score = (d: Deal) => (d.game.rating && d.game.rating.up + d.game.rating.down >= 50 ? (steamVerdict(d.game.rating)?.pct ?? -1) : -1);

const PRICE_CAPS = [250, 500, 1000, 2000];

export default function Deals() {
  return <CatalogGate title="Deals">{(data) => <DealsBody data={data} />}</CatalogGate>;
}

function DealsBody({ data }: { data: CatalogData }) {
  const [params, setParams] = useSearchParams();
  const filter = (params.get('show') as Filter) || 'all';
  const sort = (params.get('sort') as Sort) || 'pct';
  const store = (params.get('store') as StoreId | 'any') || 'any';
  const genre = params.get('genre') || 'any';
  const cap = Number(params.get('max')) || 0;

  const set = (k: string, v: string, dflt: string) => {
    const next = new URLSearchParams(params);
    if (v === dflt) next.delete(k);
    else next.set(k, v);
    setParams(next, { replace: true });
  };

  const counts = FILTERS.map((f) => data.deals.filter((d) => f.test(d)).length);
  const current = FILTERS.find((f) => f.id === filter) ?? FILTERS[0];

  // Genres Steam lists for the games we price, most common first.
  const genreCounts = new Map<string, number>();
  for (const d of data.deals) for (const g of d.game.genres) genreCounts.set(g, (genreCounts.get(g) ?? 0) + 1);
  const genres = [...genreCounts].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));

  const list = data.deals
    .filter((d) => store === 'any' || d.game.offers.some((o) => o.store === store))
    .map((d) => {
      if (store === 'any') return d;
      const best = d.game.offers.find((o) => o.store === store)!;
      return { ...d, best, pct: discountPct(best.price, d.game.base ?? best.base) };
    })
    .filter((d) => current.test(d))
    .filter((d) => genre === 'any' || d.game.genres.includes(genre))
    .filter((d) => !cap || d.best.price <= cap)
    .sort(SORTS[sort].fn);

  const { n, more } = usePaged(params.toString());

  const narrowed = [store !== 'any' && `on ${STORES[store as StoreId].name}`, genre !== 'any' && `in ${genre}`, cap > 0 && `at ${inr(cap)} or less`].filter(Boolean).join(' ');

  return (
    <>
      <div className="title-row">
        <div>
          <h1>Deals</h1>
        </div>
        <div className="title-links">
          <Link to="/xbox" className="btn">
            Xbox games
          </Link>
          <Link to="/genres" className="btn">
            Browse by genre
          </Link>
        </div>
      </div>

      <LayoutGroup>
        <div className="counts" role="group" aria-label="Show">
          {FILTERS.map((f, i) => (
            <button key={f.id} type="button" className="count-card" aria-pressed={filter === f.id} onClick={() => set('show', f.id, 'all')}>
              {filter === f.id && <motion.span layoutId="count-sel" className="sel" transition={{ type: 'spring', stiffness: 500, damping: 38 }} />}
              <span className="l">{f.label}</span>
              <span className="v">{counts[i]}</span>
            </button>
          ))}
        </div>
      </LayoutGroup>

      <section className="card" aria-labelledby="list-h">
        <div className="toolbar">
          <h2 id="list-h" aria-live="polite">
            {list.length} {list.length === 1 ? 'game' : 'games'}
          </h2>
          <div className="filters">
            <label className="visually-hidden" htmlFor="store">
              Store
            </label>
            <select id="store" className="select" value={store} onChange={(e) => set('store', e.target.value, 'any')}>
              <option value="any">Every store</option>
              {Object.values(STORES)
                .map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
            <label className="visually-hidden" htmlFor="genre">
              Genre
            </label>
            <select id="genre" className="select" value={genre} onChange={(e) => set('genre', e.target.value, 'any')}>
              <option value="any">Every genre</option>
              {genres.map(([g, n]) => (
                <option key={g} value={g}>
                  {g} ({n})
                </option>
              ))}
            </select>
            <label className="visually-hidden" htmlFor="max">
              Price
            </label>
            <select id="max" className="select" value={cap} onChange={(e) => set('max', e.target.value, '0')}>
              <option value={0}>Any price</option>
              {PRICE_CAPS.map((p) => (
                <option key={p} value={p}>
                  Up to {inr(p)}
                </option>
              ))}
            </select>
            <label className="visually-hidden" htmlFor="sort">
              Sort by
            </label>
            <select id="sort" className="select" value={sort} onChange={(e) => set('sort', e.target.value, 'pct')}>
              {Object.entries(SORTS).map(([k, s]) => (
                <option key={k} value={k}>
                  {s.label}
                </option>
              ))}
            </select>
          </div>
        </div>

        {list.length === 0 ? (
          <div className="empty">
            <h3>No games match</h3>
            <p>Nothing in “{current.label}” {narrowed ? `${narrowed} ` : ''}today.</p>
            <button type="button" className="btn" onClick={() => setParams(new URLSearchParams(), { replace: true })}>
              Clear filters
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
      <UpdatedNote data={data} />
    </>
  );
}
