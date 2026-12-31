import { Link } from 'react-router-dom';
import { motion } from 'motion/react';
import { STORES, type GiveawayWithState } from '../lib/catalog';
import { fmtIST, inr, timeLeft } from '../lib/format';
import { FadeImg, RollingText } from './bits';
import { StoreName } from './StoreLogo';

/** Our game page when we track the game, otherwise the store's own page. */
export function GiveawayLink({ g, children, className, label }: { g: GiveawayWithState; children: React.ReactNode; className?: string; label?: string }) {
  if (g.slug) {
    return (
      <Link to={`/game/${g.slug}`} className={className} aria-label={label}>
        {children}
      </Link>
    );
  }
  return (
    <a href={g.url} target="_blank" rel="noopener noreferrer" className={className} aria-label={label ? `${label} (opens ${STORES[g.store].name})` : undefined}>
      {children}
    </a>
  );
}

export function FreeTile({ g, now }: { g: GiveawayWithState; now: number }) {
  const left = timeLeft(g.endsAt, now);
  return (
    <motion.div whileHover="hover" initial="rest" animate="rest">
      <GiveawayLink g={g} className="free-tile" label={`${g.title}, free on ${STORES[g.store].name}`}>
        <motion.div
          className="art"
          variants={{ rest: { scale: 1.04 }, hover: { scale: 1.1 } }}
          animate={{ x: ['-1.5%', '1.5%'] }}
          transition={{ x: { duration: 14, repeat: Infinity, repeatType: 'mirror', ease: 'easeInOut' }, scale: { duration: 0.6, ease: [0.16, 1, 0.3, 1] } }}
        >
          {g.image && <FadeImg src={g.image} eager />}
        </motion.div>
      </GiveawayLink>
      <div className="free-meta">
        <h3>
          <GiveawayLink g={g}>{g.title}</GiveawayLink>
        </h3>
        <p className="worth small">
          <StoreName store={g.store} />
          {g.worth ? (
            <>
              {' '}
              · usually <span className="was">{inr(g.worth)}</span>
            </>
          ) : null}
        </p>
        <p className="free-left" title={`Ends ${fmtIST(g.endsAt)}`}>
          <span className="t">{left ? <RollingText text={left} /> : 'Ended'}</span>
          {left && <span className="faint small"> left to claim</span>}
        </p>
      </div>
    </motion.div>
  );
}
