import { Link } from 'react-router-dom';
import { motion } from 'motion/react';
import { ArrowBigUp } from 'lucide-react';
import { splitGiveaways, type CatalogData, type Deal } from '../lib/catalog';
import { inr, plural, priceLabel } from '../lib/format';
import { useSaved } from '../lib/store';
import { useVotes, hotDeals } from '../lib/votes';
import { useNow } from '../lib/useNow';
import { Cover, FreeAlertSwitch, rise, stagger } from '../components/bits';
import { DealRow, endsSoon } from '../components/DealRow';
import { FreeTile } from '../components/FreeTile';
import { CatalogGate, useEntrance } from '../components/Gate';
import { SignInButton } from '../components/Shell';
import { StoreName } from '../components/StoreLogo';

function MiniList({ title, to, deals, empty, wide = false }: { title: string; to: string; deals: Deal[]; empty: string; wide?: boolean }) {
  return (
    <motion.section className={wide ? 'card span6' : 'card span3'} variants={rise} aria-labelledby={title}>
      <div className="card-head">
        <h2 id={title}>{title}</h2>
        <Link to={to}>See all</Link>
      </div>
      {deals.length === 0 ? (
        <p className="muted">{empty}</p>
      ) : (
        <ul className="rows">
          {deals.slice(0, wide ? 6 : 4).map((d) => (
            <li key={d.game.slug} className="row row-mini">
              <Cover src={d.game.image} />
              <div style={{ minWidth: 0 }}>
                <Link to={`/game/${d.game.slug}`} className="row-link t">
                  {d.game.title}
                </Link>
                <div className="sub">
                  <StoreName store={d.best.store} />
                </div>
              </div>
              <div className="prices">
                <span className="price">{priceLabel(d.best)}</span>
                {d.best.price < (d.game.base ?? d.best.base) && <span className="was">{inr(d.game.base ?? d.best.base)}</span>}
              </div>
            </li>
          ))}
        </ul>
      )}
    </motion.section>
  );
}

/**
 * The top of Hot deals: the most upvoted deals of the last 24 hours. Before anyone has upvoted today, the card shows the
 * sales ending soonest instead of an empty box.
 */
function HotDealsCard({ data, now }: { data: CatalogData; now: number }) {
  const { counts, ready } = useVotes();
  const top = hotDeals(data, counts).slice(0, 4);
  if (ready && top.length === 0) {
    const ending = data.deals
      .filter((d) => endsSoon(d, now))
      .sort((a, b) => new Date(a.best.endsAt!).getTime() - new Date(b.best.endsAt!).getTime() || b.pct - a.pct);
    if (ending.length > 0) {
      return (
        <motion.section className="card span3" variants={rise} aria-labelledby="ending-h">
          <div className="card-head">
            <h2 id="ending-h">Sales ending soon</h2>
            <Link to="/deals?show=sale&sort=ends">See all</Link>
          </div>
          <ul className="rows">
            {ending.slice(0, 4).map((d) => (
              <li key={d.game.slug} className="row row-mini">
                <Cover src={d.game.image} />
                <div style={{ minWidth: 0 }}>
                  <Link to={`/game/${d.game.slug}`} className="row-link t">
                    {d.game.title}
                  </Link>
                  <div className="sub ends">{endsSoon(d, now)}</div>
                </div>
                <div className="prices">
                  <span className="price">{priceLabel(d.best)}</span>
                  <span className="was">{inr(d.game.base ?? d.best.base)}</span>
                </div>
              </li>
            ))}
          </ul>
          <p className="muted card-hint">
            No upvotes yet today. Upvote a deal that’s worth the money and <Link to="/hot-deals">Hot deals</Link> takes this spot.
          </p>
        </motion.section>
      );
    }
  }
  return (
    <motion.section className="card span3" variants={rise} aria-labelledby="hot-h">
      <div className="card-head">
        <h2 id="hot-h">Hot deals today</h2>
        <Link to="/hot-deals">See all</Link>
      </div>
      {!ready ? null : top.length === 0 ? (
        <p className="muted">
          No upvotes yet today. Tap the arrow next to a deal that’s worth the money, and the most upvoted show up here for everyone.
        </p>
      ) : (
        <ol className="rows">
          {top.map((d) => (
            <li key={d.game.slug} className="row row-mini">
              <Cover src={d.game.image} />
              <div style={{ minWidth: 0 }}>
                <Link to={`/game/${d.game.slug}`} className="row-link t">
                  {d.game.title}
                </Link>
                <div className="sub">
                  {priceLabel(d.best)} on <StoreName store={d.best.store} />
                </div>
              </div>
              <span className="num upvote-count" aria-label={plural(counts[d.game.slug] ?? 0, 'upvote')}>
                <ArrowBigUp size={16} fill="currentColor" aria-hidden />
                {counts[d.game.slug] ?? 0}
              </span>
            </li>
          ))}
        </ol>
      )}
    </motion.section>
  );
}

function WishSummary({ data }: { data: CatalogData }) {
  const wishlist = useSaved((s) => s.wishlist);
  const user = useSaved((s) => s.user);
  const items = Object.entries(wishlist)
    .map(([slug, w]) => ({ deal: data.bySlug.get(slug)!, w }))
    .filter((x) => x.deal);
  const hit = items.filter((x) => x.w.target != null && x.deal.best.price <= x.w.target);

  return (
    <motion.section className="card span2 card-fill" variants={rise} aria-labelledby="wish-h">
      <div className="card-head">
        <h2 id="wish-h">Your wishlist</h2>
        {items.length > 0 && <Link to="/wishlist">Open</Link>}
      </div>
      {!user ? (
        <div className="empty" style={{ paddingTop: 4 }}>
          <h3>Track games across devices</h3>
          <p>Sign in, tap the heart on any game, and set the price you would pay. We flag it the day it gets there.</p>
          <SignInButton label="Sign in with Google" primary />
        </div>
      ) : items.length === 0 ? (
        <div className="empty" style={{ paddingTop: 4 }}>
          <h3>Nothing tracked yet</h3>
          <p>Tap the heart on any game, set the price you would pay, and we flag it here the day it gets there.</p>
          <Link to="/deals" className="btn btn-primary">
            Browse deals
          </Link>
        </div>
      ) : (
        <>
          <p style={{ fontSize: 34, fontWeight: 600, letterSpacing: '-0.02em', lineHeight: 1.1, fontStretch: '115%' }} className="num">
            {hit.length}
            <span className="muted" style={{ fontSize: 15, fontWeight: 500, letterSpacing: 0, fontStretch: '100%' }}>
              {' '}
              of {items.length} at your price
            </span>
          </p>
          <ul style={{ marginTop: 14, display: 'grid', gap: 10 }}>
            {items.slice(0, 4).map(({ deal, w }) => (
              <li key={deal.game.slug} style={{ display: 'flex', justifyContent: 'space-between', gap: 12 }}>
                <Link to={`/game/${deal.game.slug}`} style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                  {deal.game.title}
                </Link>
                <span className={w.target != null && deal.best.price <= w.target ? 'drop num' : 'num muted'}>{priceLabel(deal.best)}</span>
              </li>
            ))}
          </ul>
        </>
      )}
      <div style={{ paddingTop: 18, marginTop: 18, borderTop: '1px solid var(--rule)' }}>
        <FreeAlertSwitch label="Alert me to free games" />
      </div>
    </motion.section>
  );
}

function HomeBody({ data }: { data: CatalogData }) {
  const now = useNow(1000);
  const entrance = useEntrance();
  const { live, upcoming } = splitGiveaways(data.giveaways, now);
  const drops = data.deals.filter((d) => d.pct > 0).sort((a, b) => b.pct - a.pct || a.best.price - b.best.price);
  const lows = data.deals.filter((d) => d.atLow).sort((a, b) => b.pct - a.pct);
  const cheap = data.deals.filter((d) => d.best.price < 500).sort((a, b) => a.best.price - b.best.price);

  return (
    <>
      <div className="title-row">
        <div>
          <h1>PC game prices in rupees, today</h1>
          <p className="finding">
            <span className="hl">{plural(drops.length, 'game')}</span> on sale across Steam, Epic, GOG and Microsoft Store
            {lows.length > 0 ? `, ${lows.length} at their lowest price we’ve recorded` : ''}, and {plural(live.length, 'game')} free to keep.
          </p>
        </div>
        <Link to="/deals" className="btn btn-primary">
          See all {data.deals.length} games
        </Link>
      </div>

      <motion.div className="grid6" variants={stagger} initial={entrance} animate="show">
        <motion.section className="card span4" variants={rise} aria-labelledby="free-h">
          <div className="card-head">
            <h2 id="free-h">Free to keep right now</h2>
            <Link to="/free">{upcoming.length ? `${upcoming.length} coming next` : 'All giveaways'}</Link>
          </div>
          {live.length === 0 ? (
            <div className="empty">
              <h3>No giveaways running right now</h3>
              <p>Epic's next free games go live on Thursday at 9:30 pm IST.</p>
            </div>
          ) : (
            <div className="free-now" style={{ '--cols': Math.min(live.length, 3) } as React.CSSProperties}>
              {live.slice(0, 3).map((g) => (
                <FreeTile key={g.id} g={g} now={now} />
              ))}
            </div>
          )}
        </motion.section>

        <WishSummary data={data} />

        <motion.section className="card span6" variants={rise} aria-labelledby="drops-h">
          <div className="card-head">
            <h2 id="drops-h">Biggest drops right now</h2>
            <Link to="/deals">View all deals</Link>
          </div>
          {drops.length === 0 ? (
            <div className="empty" style={{ paddingTop: 0 }}>
              <h3>No discounts in our list today</h3>
              <p>Prices refresh every hour. Set a target price on your wishlist and we’ll flag the drop for you.</p>
            </div>
          ) : (
            <motion.ul className="rows" variants={stagger} {...(entrance ? { initial: entrance, whileInView: 'show', viewport: { once: true, margin: '-40px' } } : {})}>
              {drops.slice(0, 6).map((d) => (
                <DealRow key={d.game.slug} deal={d} variants={rise} />
              ))}
            </motion.ul>
          )}
        </motion.section>

        <HotDealsCard data={data} now={now} />
        <MiniList title="Under ₹500" to="/deals?max=500&sort=price" deals={cheap} empty="Nothing under ₹500 today." />
        {/* The lowest-price list needs a month of history; until then it stays off the page. */}
        {lows.length > 0 && <MiniList title="At their lowest recorded price" to="/deals?show=lows" deals={lows} empty="" wide />}
      </motion.div>

      <UpdatedNote data={data} />
    </>
  );
}

export function UpdatedNote({ data }: { data: CatalogData }) {
  const at = data.updatedAt ? new Date(data.updatedAt) : null;
  // The catalogue is saved hourly; three hours without a save means something is wrong upstream.
  const stale = !at || Date.now() - at.getTime() > 3 * 3600_000;
  return (
    <p className="note">
      {stale && (
        <>
          <span className="pill pill-warn">Prices may be out of date</span>{' '}
        </>
      )}
      {at ? `Prices checked ${at.toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })}. ` : ''}
      GOG charges in US dollars; prices marked ≈ are converted at
      {data.usdInr ? ` ₹${data.usdInr.toFixed(2)} per dollar` : ' the day’s rate'}.
    </p>
  );
}

export default function Home() {
  return <CatalogGate title="PC game prices in rupees, today">{(data) => <HomeBody data={data} />}</CatalogGate>;
}
