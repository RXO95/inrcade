import { forwardRef } from 'react';
import { Link } from 'react-router-dom';
import { motion } from 'motion/react';
import { STORES, type Deal } from '../lib/catalog';
import { inr, priceLabel } from '../lib/format';
import { Cover, GamePassTag, SteamScore, WishButton } from './bits';

export const DealRow = motion.create(
  forwardRef<HTMLLIElement, { deal: Deal }>(function DealRow({ deal }, ref) {
    const { game, best, pct, atLow } = deal;
    const base = game.base ?? best.base;
    return (
      <li ref={ref} className="row">
        <Cover src={game.image} />
        <div style={{ minWidth: 0 }}>
          <Link to={`/game/${game.slug}`} className="row-link t">
            {game.title}
          </Link>
          <div className="sub">
            <SteamScore rating={game.rating} compact />
            {game.gamePass && <GamePassTag />}
            {atLow ? <span className="drop">Lowest price we’ve recorded</span> : game.genres.join(' · ') || ' '}
          </div>
        </div>
        <div className="store">{STORES[best.store].name}</div>
        <div className="prices">
          <span className="price">{priceLabel(best)}</span>
          {best.price < base && <span className="was">{inr(base)}</span>}
        </div>
        <div className="pct">{pct > 0 ? <span className="pill pill-pos num">−{pct}%</span> : <span className="faint">—</span>}</div>
        <WishButton game={game} />
      </li>
    );
  }),
);
