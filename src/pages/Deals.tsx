import { useSearchParams } from 'react-router-dom';
import { AnimatePresence, LayoutGroup, motion } from 'motion/react';
import { STORES, type CatalogData, type Deal, type StoreId } from '../lib/catalog';
import { DealRow } from '../components/DealRow';
import { CatalogGate } from '../components/Gate';
import { discountPct } from '../lib/format';
import { UpdatedNote } from './Home';

type Filter = 'all' | 'sale' | 'lows' | 'under500';
type Sort = 'pct' | 'price' | 'title';

const FILTERS: { id: Filter; label: string; test: (d: Deal) => boolean }[] = [
  { id: 'all', label: 'All games', test: () => true },
  { id: 'sale', label: 'On sale', test: (d) => d.pct > 0 },
  { id: 'lows', label: 'Lowest recorded', test: (d) => d.atLow },
  { id: 'under500', label: 'Under ₹500', test: (d) => d.best.price < 500 },
];

const SORTS: Record<Sort, { label: string; fn: (a: Deal, b: Deal) => number }> = {
  pct: { label: 'Biggest discount', fn: (a, b) => b.pct - a.pct || a.best.price - b.best.price },
  price: { label: 'Lowest price', fn: (a, b) => a.best.price - b.best.price },
  title: { label: 'Name, A to Z', fn: (a, b) => a.game.title.localeCompare(b.game.title) },
};

export default function Deals() {
  return <CatalogGate title="Deals">{(data) => <DealsBody data={data} />}</CatalogGate>;
}

function DealsBody({ data }: { data: CatalogData }) {
  const [params, setParams] = useSearchParams();
  const filter = (params.get('show') as Filter) || 'all';
  const sort = (params.get('sort') as Sort) || 'pct';
  const store = (params.get('store') as StoreId | 'any') || 'any';

  const set = (k: string, v: string, dflt: string) => {
    const next = new URLSearchParams(params);
    if (v === dflt) next.delete(k);
    else next.set(k, v);
    setParams(next, { replace: true });
  };

  const counts = FILTERS.map((f) => data.deals.filter((d) => f.test(d)).length);
  const current = FILTERS.find((f) => f.id === filter) ?? FILTERS[0];

  const list = data.deals
    .filter((d) => store === 'any' || d.game.offers.some((o) => o.store === store))
    .map((d) => {
      if (store === 'any') return d;
      const best = d.game.offers.find((o) => o.store === store)!;
      return { ...d, best, pct: discountPct(best.price, d.game.base ?? best.base) };
    })
    .filter((d) => current.test(d))
    .sort(SORTS[sort].fn);

  return (
    <>
      <div className="title-row">
        <div>
          <h1>Deals</h1>
          <p>The best price for each game across Steam, Epic, GOG and Microsoft Store, in rupees. Discounts are against the game’s regular price.</p>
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
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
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
            <p>Nothing in “{current.label}” {store === 'any' ? '' : `on ${STORES[store as StoreId].name} `}today.</p>
            <button type="button" className="btn" onClick={() => setParams(new URLSearchParams(), { replace: true })}>
              Clear filters
            </button>
          </div>
        ) : (
          <ul className="rows">
            <AnimatePresence mode="popLayout" initial={false}>
              {list.map((d, i) => (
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
      </section>
      <UpdatedNote data={data} />
    </>
  );
}
