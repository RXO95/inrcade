import { createContext, useContext, useState, type ReactNode } from 'react';
import { useCatalog, type CatalogData } from '../lib/catalog';
import { serverPage } from '../lib/serverPage';

const Entrance = createContext<'hidden' | false>('hidden');

/**
 * The `initial` for a page's entrance animation. After placeholder cards it is `false`: the real
 * cards take their place at once, instead of the page going blank and fading back in.
 */
export const useEntrance = () => useContext(Entrance);

/** Shows the page's frame while prices load, and a way back if they fail. */
export function CatalogGate({ title, children }: { title: string; children: (data: CatalogData) => ReactNode }) {
  const cat = useCatalog();
  const [showedPlaceholders] = useState(() => cat.status !== 'ready');
  if (cat.status === 'ready') return <Entrance.Provider value={showedPlaceholders ? false : 'hidden'}>{children(cat.data)}</Entrance.Provider>;
  const fromServer = cat.status === 'loading' ? serverPage(window.location.pathname) : null;
  // Our own Worker's HTML, with every title and address in it escaped there.
  if (fromServer) return <div aria-busy="true" dangerouslySetInnerHTML={{ __html: fromServer }} />;
  return (
    <>
      <div className="title-row">
        <div>
          <h1>{title}</h1>
        </div>
      </div>
      {cat.status === 'loading' ? (
        <div className="grid6" aria-busy="true" aria-label="Loading prices">
          <section className="card span4" aria-hidden>
            <span className="sk sk-title" />
            <div className="sk-tiles" style={{ marginTop: 18 }}>
              <span className="sk sk-tile" />
              <span className="sk sk-tile" />
              <span className="sk sk-tile" />
            </div>
          </section>
          <section className="card span2" aria-hidden>
            <span className="sk sk-title" style={{ width: '60%' }} />
            <span className="sk sk-line" style={{ marginTop: 22, width: '90%' }} />
            <span className="sk sk-line" style={{ marginTop: 12, width: '70%' }} />
            <span className="sk sk-line" style={{ marginTop: 12, width: '80%' }} />
          </section>
          <section className="card span6" aria-hidden>
            <span className="sk sk-title" style={{ width: '25%' }} />
            <SkeletonRows count={6} />
          </section>
        </div>
      ) : (
        <section className="card">
          <div className="empty" style={{ paddingTop: 0 }}>
            <h2>We couldn’t load prices</h2>
            <p>{cat.message}</p>
            <button type="button" className="btn btn-primary" onClick={cat.retry}>
              Try again
            </button>
          </div>
        </section>
      )}
    </>
  );
}

/** Grey rows shaped like a list of games, while it loads. */
export function SkeletonRows({ count }: { count: number }) {
  return (
    <div className="sk-rows" style={{ marginTop: 14 }} aria-hidden>
      {Array.from({ length: count }, (_, i) => (
        <div key={i} className="sk-row">
          <span className="sk sk-cover" />
          <div>
            <span className="sk sk-line" style={{ width: `${70 - (i % 3) * 12}%` }} />
            <span className="sk sk-line" style={{ width: '30%', marginTop: 8, height: 10 }} />
          </div>
          <span className="sk sk-line" style={{ height: 16 }} />
        </div>
      ))}
    </div>
  );
}
