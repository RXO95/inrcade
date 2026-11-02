import type { ReactNode } from 'react';
import { useCatalog, type CatalogData } from '../lib/catalog';

/** Shows the page's frame while prices load, and a way back if they fail. */
export function CatalogGate({ title, children }: { title: string; children: (data: CatalogData) => ReactNode }) {
  const cat = useCatalog();
  if (cat.status === 'ready') return <>{children(cat.data)}</>;
  return (
    <>
      <div className="title-row">
        <div>
          <h1>{title}</h1>
          <p>{cat.status === 'loading' ? 'Loading today’s prices…' : 'Prices did not load.'}</p>
        </div>
      </div>
      {cat.status === 'loading' ? (
        <div className="grid6" aria-busy="true" aria-label="Loading">
          <div className="skeleton span4" style={{ height: 320 }} />
          <div className="skeleton span2" style={{ height: 320 }} />
          <div className="skeleton span6" style={{ height: 420 }} />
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
