import { useRef } from 'react';
import { Link } from 'react-router-dom';
import { AnimatePresence } from 'motion/react';
import { ArrowBigUp } from 'lucide-react';
import type { CatalogData } from '../lib/catalog';
import { useVotes, vasoolDeals } from '../lib/votes';
import { DealRow } from '../components/DealRow';
import { CatalogGate, SkeletonRows } from '../components/Gate';
import { ShowMore, usePaged } from '../components/ShowMore';
import { UpdatedNote } from './Home';

export default function PaisaVasool() {
  return <CatalogGate title="Paisa Vasool">{(data) => <VasoolBody data={data} />}</CatalogGate>;
}

function VasoolBody({ data }: { data: CatalogData }) {
  // Fresh counts each time the page opens (they are at most 30 seconds old at the edge).
  const { counts, ready } = useVotes(15_000);
  // A game whose last upvote is taken back here stays in the list until the page is left, so it can be upvoted again.
  const shown = useRef(new Set<string>());
  const list = vasoolDeals(data, counts, shown.current);
  for (const d of list) shown.current.add(d.game.slug);
  const { n, more } = usePaged('vasool');

  return (
    <>
      <div className="title-row">
        <div>
          <h1>Paisa Vasool</h1>
          <p>
            Deals players say are worth the money, ranked by upvotes from the last 24 hours. Tap <ArrowBigUp size={15} aria-label="the upvote arrow" style={{ verticalAlign: '-2px' }} /> on
            any game to add yours. An upvote stops counting after a day, or sooner if the sale ends.
          </p>
        </div>
        <Link to="/deals" className="btn">
          Find a deal
        </Link>
      </div>

      <section className="card" aria-labelledby="vasool-h">
        <div className="toolbar">
          <h2 id="vasool-h" aria-live="polite">
            {!ready ? 'Counting upvotes…' : list.length === 0 ? 'No upvotes yet today' : `${list.length} ${list.length === 1 ? 'deal' : 'deals'} upvoted today`}
          </h2>
        </div>
        {!ready ? (
          <SkeletonRows count={4} />
        ) : list.length === 0 ? (
          <div className="empty">
            <h3>Be the first today</h3>
            <p>Found a price that’s worth it? Upvote it from the deals list or the game’s page, and it shows up here for everyone.</p>
            <Link to="/deals?show=sale" className="btn btn-primary">
              Browse games on sale
            </Link>
          </div>
        ) : (
          <ol className="rows">
            <AnimatePresence mode="popLayout" initial={false}>
              {list.slice(0, n).map((d) => (
                <DealRow key={d.game.slug} deal={d} layout="position" transition={{ layout: { type: 'spring', stiffness: 420, damping: 40 } }} />
              ))}
            </AnimatePresence>
          </ol>
        )}
        <ShowMore shown={Math.min(n, list.length)} total={list.length} onMore={more} />
      </section>
      <UpdatedNote data={data} />
    </>
  );
}
