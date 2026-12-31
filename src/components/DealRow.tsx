import { forwardRef } from 'react';
import { Link } from 'react-router-dom';
import { motion } from 'motion/react';
import { STORES, type Deal } from '../lib/catalog';
import { inr, priceLabel, timeLeft } from '../lib/format';
import { Cover, GamePassTag, SteamScore, UpvoteButton, WishButton } from './bits';
import { StoreLogo, StoreName } from './StoreLogo';

/** Sales ending within this long say so in the list. */
const ENDS_SOON = 3 * 86400_000;

/** "Sale ends in 1d 4h" when the best offer's discount ends soon, else null. */
export function endsSoon(deal: Deal, now = Date.now()) {
  const at = deal.best.endsAt;
  if (!at || deal.pct <= 0 || new Date(at).getTime() - now > ENDS_SOON) return null;
  const left = timeLeft(at, now);
  return left ? `Sale ends in ${left}` : null;
}

export const DealRow = motion.create(
  forwardRef<HTMLLIElement, { deal: Deal }>(function DealRow({ deal }, ref) {
    const { game, best, pct, atLow } = deal;
    const base = game.base ?? best.base;
    const ends = endsSoon(deal);
    return (
      <li ref={ref} className="row">
        <Cover src={game.image} />
        <div className="info">
          <Link to={`/game/${game.slug}`} className="row-link t">
            {game.title}
          </Link>
          <div className="sub">
            <SteamScore rating={game.rating} compact />
            {game.gamePass && <GamePassTag />}
            {atLow ? (
              <span className="drop">Lowest price we’ve recorded{ends ? ` · ${ends.toLowerCase()}` : ''}</span>
            ) : ends ? (
              <span className="ends">{ends}</span>
            ) : (
              game.genres.join(' · ') || ' '
            )}
          </div>
        </div>
        <div className="store">
          <StoreName store={best.store} />
        </div>
        <div className="prices">
          <span className="price">
            {/* Phones have no room for the store column, so its logo stands in. */}
            <StoreLogo store={best.store} label={STORES[best.store].name} className="phone-only" />
            {priceLabel(best)}
          </span>
          {best.price < base && <span className="was">{inr(base)}</span>}
        </div>
        <div className="pct">{pct > 0 ? <span className="pill pill-pos num">−{pct}%</span> : <span className="faint">—</span>}</div>
        <div className="acts">
          <UpvoteButton game={game} />
          <WishButton game={game} />
        </div>
      </li>
    );
  }),
);
