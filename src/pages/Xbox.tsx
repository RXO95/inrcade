import { useEffect, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { ExternalLink, Star } from 'lucide-react';
import type { XboxGame } from '../../shared/types';
import { isPreorder, xboxTitle, xboxUrl } from '../../shared/pages';
import { Cover } from '../components/bits';
import { Gallery } from '../components/Gallery';
import { SkeletonRows } from '../components/Gate';
import { ShowMore, usePaged } from '../components/ShowMore';
import { StoreLogo } from '../components/StoreLogo';
import { api } from '../lib/api';
import { discountPct, fmtDate, fmtShort, inr, timeLeft } from '../lib/format';
import { serverPage } from '../lib/serverPage';
import { loadXbox, useCovers, useXbox, xboxLink, type XboxListed } from '../lib/xbox';
import NotFound from './NotFound';

const count = new Intl.NumberFormat('en-IN');

/** Xbox players' rating, out of 5. */
function Stars({ g }: { g: Pick<XboxGame, 'stars' | 'ratings'> }) {
  if (!g.stars) return null;
  return (
    <span className="score score-pos">
      <Star size={12} aria-hidden />
      {g.stars.toFixed(1)}
      <span className="visually-hidden"> out of 5 from Xbox players</span>
    </span>
  );
}

type Filter = 'all' | 'sale' | 'pc' | 'soon';
const FILTERS: { id: Filter; label: string; test: (g: XboxListed) => boolean }[] = [
  { id: 'all', label: 'All games', test: () => true },
  { id: 'sale', label: 'On sale', test: (g) => g.pct > 0 },
  { id: 'pc', label: 'Also plays on PC', test: (g) => g.pc === 1 },
  { id: 'soon', label: 'Pre-orders', test: (g) => isPreorder(g) },
];

const enough = (g: XboxListed) => (g.ratings >= 50 ? (g.stars ?? 0) : -1);
const SORTS: Record<string, { label: string; fn: (a: XboxListed, b: XboxListed) => number }> = {
  popular: { label: 'Most popular', fn: (a, b) => b.ratings - a.ratings },
  pct: { label: 'Biggest discount', fn: (a, b) => b.pct - a.pct || b.ratings - a.ratings },
  price: { label: 'Lowest price', fn: (a, b) => a.price - b.price || b.ratings - a.ratings },
  rating: { label: 'Best rated', fn: (a, b) => enough(b) - enough(a) || b.ratings - a.ratings },
  // Pre-orders have their own filter; "newest" is what can be played today.
  new: { label: 'Newest', fn: (a, b) => Number(isPreorder(a)) - Number(isPreorder(b)) || (b.released ?? '').localeCompare(a.released ?? '') || b.ratings - a.ratings },
  title: { label: 'Name, A to Z', fn: (a, b) => a.title.localeCompare(b.title) },
};
const PRICE_CAPS = [250, 500, 1000, 2000];

const Title = () => (
  <div className="title-row">
    <div>
      <h1>Xbox games</h1>
      <p>Console prices in rupees from the Xbox store for India. Games we also price for PC open their full comparison.</p>
    </div>
  </div>
);

export default function Xbox() {
  const list = useXbox();
  if (list.status === 'ready') return <XboxBody games={list.games} updatedAt={list.updatedAt} />;
  if (list.status === 'error')
    return (
      <>
        <Title />
        <section className="card">
          <div className="empty" style={{ paddingTop: 0 }}>
            <h2>We couldn’t load Xbox games</h2>
            <p>{list.message}</p>
            <button type="button" className="btn btn-primary" onClick={loadXbox}>
              Try again
            </button>
          </div>
        </section>
      </>
    );
  const html = serverPage('/xbox');
  // Our own Worker's HTML, with every title and address in it escaped there.
  if (html) return <div aria-busy="true" dangerouslySetInnerHTML={{ __html: html }} />;
  return (
    <>
      <Title />
      <section className="card" aria-busy="true" aria-label="Loading Xbox games">
        <SkeletonRows count={8} />
      </section>
    </>
  );
}

function XboxBody({ games, updatedAt }: { games: XboxListed[]; updatedAt: string | null }) {
  const [params, setParams] = useSearchParams();
  const filter = FILTERS.find((f) => f.id === params.get('show')) ?? FILTERS[0];
  const sort = SORTS[params.get('sort') ?? ''] ? params.get('sort')! : 'popular';
  const genre = params.get('genre') || 'any';
  const cap = Number(params.get('max')) || 0;

  const set = (k: string, v: string, dflt: string) => {
    const next = new URLSearchParams(params);
    if (v === dflt) next.delete(k);
    else next.set(k, v);
    setParams(next, { replace: true });
  };

  const genreCounts = new Map<string, number>();
  for (const g of games) if (g.genre) genreCounts.set(g.genre, (genreCounts.get(g.genre) ?? 0) + 1);
  const genres = [...genreCounts].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));

  const list = games.filter((g) => filter.test(g) && (genre === 'any' || g.genre === genre) && (!cap || g.price <= cap)).sort(SORTS[sort].fn);
  const { n, more } = usePaged(params.toString());
  const shown = list.slice(0, n);
  const cover = useCovers(shown.map((g) => g.id));

  return (
    <>
      <Title />
      <div className="counts" role="group" aria-label="Show">
        {FILTERS.map((f) => (
          <button key={f.id} type="button" className="count-card" aria-pressed={filter === f} onClick={() => set('show', f.id, 'all')}>
            {filter === f && <span className="sel" />}
            <span className="l">{f.label}</span>
            <span className="v">{count.format(games.filter(f.test).length)}</span>
          </button>
        ))}
      </div>

      <section className="card" aria-labelledby="xlist-h">
        <div className="toolbar">
          <h2 id="xlist-h" aria-live="polite">
            {count.format(list.length)} {list.length === 1 ? 'game' : 'games'}
          </h2>
          <div className="filters">
            <select aria-label="Genre" className="select" value={genre} onChange={(e) => set('genre', e.target.value, 'any')}>
              <option value="any">Every genre</option>
              {genres.map(([g, c]) => (
                <option key={g} value={g}>
                  {g} ({c})
                </option>
              ))}
            </select>
            <select aria-label="Price" className="select" value={cap} onChange={(e) => set('max', e.target.value, '0')}>
              <option value={0}>Any price</option>
              {PRICE_CAPS.map((p) => (
                <option key={p} value={p}>
                  Up to {inr(p)}
                </option>
              ))}
            </select>
            <select aria-label="Sort by" className="select" value={sort} onChange={(e) => set('sort', e.target.value, 'popular')}>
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
            <p>{games.length === 0 ? 'The Xbox list hasn’t been fetched yet. Try again later.' : 'Try another genre or a higher price.'}</p>
            {games.length > 0 && (
              <button type="button" className="btn" onClick={() => setParams(new URLSearchParams(), { replace: true })}>
                Clear filters
              </button>
            )}
          </div>
        ) : (
          <ul className="rows">
            {shown.map((g) => {
              const left = g.pct > 0 && g.endsAt && Date.parse(g.endsAt) - Date.now() < 3 * 86400_000 ? timeLeft(g.endsAt) : null;
              return (
                <li key={g.id} className="row row-xbox">
                  <Cover src={cover(g.id)} />
                  <div className="info">
                    <Link to={xboxLink(g)} className="row-link t">
                      {g.title}
                    </Link>
                    <div className="sub">
                      <Stars g={g} />
                      {isPreorder(g) ? `Pre-order, out ${fmtDate(g.released!)}` : left ? <span className="ends">Sale ends in {left}</span> : [g.genre, g.pc === 1 && 'also on PC'].filter(Boolean).join(' · ')}
                    </div>
                  </div>
                  <div className="prices">
                    <span className="price">{inr(g.price)}</span>
                    {g.pct > 0 && <span className="was">{inr(g.base)}</span>}
                  </div>
                  <div className="pct">{g.pct > 0 ? <span className="pill pill-pos num">−{g.pct}%</span> : <span className="faint">—</span>}</div>
                </li>
              );
            })}
          </ul>
        )}
        <ShowMore shown={shown.length} total={list.length} onMore={more} />
      </section>
      {updatedAt && <p className="note">Xbox prices checked {new Date(updatedAt).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })}. They are checked daily.</p>}
    </>
  );
}

/** An Xbox game without a PC page of its own. */
export function XboxGamePage() {
  const { path = '' } = useParams();
  const id = /(?:^|-)([a-z0-9]{12})$/i.exec(path)?.[1];
  const [game, setGame] = useState<XboxGame | 'missing' | { error: string } | null>(null);
  const [tries, setTries] = useState(0);

  useEffect(() => {
    setGame(null);
    if (!id) return setGame('missing');
    let live = true;
    api<XboxGame>(`/api/xbox/${id}`)
      .then((g) => {
        if (!live) return;
        setGame(g);
        document.title = xboxTitle(g);
      })
      .catch((e: Error & { status?: number }) => live && setGame(e.status === 404 ? 'missing' : { error: e.message }));
    return () => {
      live = false;
    };
  }, [id, tries]);

  if (game === 'missing') return <NotFound />;
  if (!game) {
    const html = serverPage(`/xbox/${path}`);
    if (html) return <div aria-busy="true" dangerouslySetInnerHTML={{ __html: html }} />;
    return (
      <section className="card object" aria-busy="true" aria-label="Loading prices">
        <Cover src={null} />
      </section>
    );
  }
  if ('error' in game)
    return (
      <section className="card">
        <div className="empty" style={{ paddingTop: 0 }}>
          <h1>We couldn’t load this game</h1>
          <p>{game.error}</p>
          <button type="button" className="btn btn-primary" onClick={() => setTries((t) => t + 1)}>
            Try again
          </button>
        </div>
      </section>
    );

  const off = discountPct(game.price, game.base);
  const left = game.endsAt ? timeLeft(game.endsAt) : null;
  const old = game.checkedAt && Date.now() - Date.parse(game.checkedAt) > 36 * 3600_000;
  return (
    <>
      <section className="card object">
        <Cover src={game.image && `${game.image}?w=640`} eager />
        <div style={{ minWidth: 0 }}>
          <h1>{game.title}</h1>
          <p className="meta">{[game.developer, game.genre, isPreorder(game) ? `out ${fmtDate(game.released!)}` : game.released?.slice(0, 4)].filter(Boolean).join(' · ')}</p>
          <p className="facts">
            {isPreorder(game) && <span className="pill pill-warn">Pre-order</span>}
            {game.stars && (
              <span className="muted small">
                <Stars g={game} /> from {count.format(game.ratings)} Xbox {game.ratings === 1 ? 'rating' : 'ratings'}
              </span>
            )}
          </p>
        </div>
      </section>
      <section className="card xbox-buy" aria-labelledby="xbuy-h">
        <div className="card-head">
          <h2 id="xbuy-h">Where to buy</h2>
        </div>
        <ul className="offers">
          <li className="offer best">
            <div className="s-id">
              <StoreLogo store="xbox" />
              <div>
                <div className="s-name">Xbox</div>
                <div className="s-kind">
                  {[game.pc ? 'Also plays on PC with the same purchase' : 'Console version', left && `sale ends in ${left}`, old && `price as of ${fmtShort(game.checkedAt!)}`].filter(Boolean).join(' · ')}
                </div>
              </div>
            </div>
            <span>
              <span className="price">{inr(game.price)}</span>
              {off > 0 && <span className="was"> {inr(game.base)}</span>}
            </span>
            <span className="o-pct" style={{ textAlign: 'right' }}>
              {off > 0 ? <span className="pill pill-pos num">−{off}%</span> : <span className="faint">—</span>}
            </span>
            <a className="btn btn-sm" href={xboxUrl(game.id)} target="_blank" rel="noopener noreferrer" aria-label="Buy on Xbox (opens in a new tab)">
              Buy <ExternalLink size={13} aria-hidden />
            </a>
          </li>
        </ul>
        <p className="buy-foot">
          We don’t have a PC store price for this game. You pay Xbox directly at the price shown there; INRcade adds nothing and takes no commission.
        </p>
      </section>
      <Gallery from={`/api/xbox/${game.id}/media`} title={game.title} />
      <p className="note">
        <Link to="/xbox" className="genre-link">
          See all Xbox games
        </Link>
      </p>
    </>
  );
}
