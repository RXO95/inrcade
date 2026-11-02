import { motion } from 'motion/react';
import { ExternalLink } from 'lucide-react';
import { splitGiveaways, STORES, type CatalogData } from '../lib/catalog';
import { fmtIST, fmtShort, inr, timeLeft } from '../lib/format';
import { useNow } from '../lib/useNow';
import { Cover, FreeAlertSwitch, RollingText, rise, stagger } from '../components/bits';
import { GiveawayLink } from '../components/FreeTile';
import { CatalogGate, useEntrance } from '../components/Gate';

function FreeBody({ data }: { data: CatalogData }) {
  const now = useNow(1000);
  const entrance = useEntrance();
  const { live, upcoming, ended } = splitGiveaways(data.giveaways, now);
  const worth = live.reduce((n, g) => n + (g.worth ?? 0), 0);

  return (
    <>
      <div className="title-row">
        <div>
          <h1>Free games</h1>
          <p>
            {live.length > 0 ? (
              <>
                <span className="finding">
                  {live.length} to keep right now{worth > 0 ? `, worth ${inr(worth)} together at Indian store prices` : ''}.
                </span>{' '}
                Claim before the timer runs out and they stay in your library.
              </>
            ) : (
              'Nothing free to keep at the moment.'
            )}
          </p>
        </div>
        <FreeAlertSwitch />
      </div>

      <motion.div className="grid6" variants={stagger} initial={entrance} animate="show">
        <motion.section className="card span6" variants={rise} aria-labelledby="live-h">
          <div className="card-head">
            <h2 id="live-h">Free to keep now</h2>
          </div>
          {live.length === 0 ? (
            <div className="empty">
              <h3>No giveaways running</h3>
              <p>Epic's next free games go live on Thursday at 9:30 pm IST.</p>
            </div>
          ) : (
            <ul>
              {live.map((g) => {
                const left = timeLeft(g.endsAt, now);
                return (
                  <li key={g.id} className="giveaway">
                    <GiveawayLink g={g} label={g.title}>
                      <Cover src={g.image} />
                    </GiveawayLink>
                    <div style={{ minWidth: 0 }}>
                      <h3>
                        <GiveawayLink g={g}>{g.title}</GiveawayLink>
                      </h3>
                      <p className="muted" style={{ marginTop: 4 }}>
                        Free on {STORES[g.store].name}
                        {g.worth ? (
                          <>
                            {' '}
                            · usually <span className="was">{inr(g.worth)}</span>
                          </>
                        ) : null}
                      </p>
                      <p className="faint small" style={{ marginTop: 2 }}>
                        Ends {fmtIST(g.endsAt)}
                      </p>
                    </div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 18, flexWrap: 'wrap' }}>
                      <div className="free-clock">
                        <div className="t">{left ? <RollingText text={left} /> : 'Ended'}</div>
                        <div className="faint small">left to claim</div>
                      </div>
                      <a className="btn btn-primary" href={g.url} target="_blank" rel="noopener noreferrer" aria-label={`Claim ${g.title} on ${STORES[g.store].name} (opens in a new tab)`}>
                        Claim <ExternalLink size={14} aria-hidden />
                      </a>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </motion.section>

        <motion.section className="card span6" variants={rise} aria-labelledby="next-h">
          <div className="card-head">
            <h2 id="next-h">Coming next</h2>
            <span className="faint small">Announced by the store</span>
          </div>
          {upcoming.length === 0 ? (
            <p className="muted">No upcoming giveaways announced yet.</p>
          ) : (
            <ul>
              {upcoming.map((g) => (
                <li key={g.id} className="giveaway">
                  <GiveawayLink g={g} label={g.title}>
                    <Cover src={g.image} />
                  </GiveawayLink>
                  <div style={{ minWidth: 0 }}>
                    <h3>
                      <GiveawayLink g={g}>{g.title}</GiveawayLink>
                    </h3>
                    <p className="muted" style={{ marginTop: 4 }}>
                      {STORES[g.store].name}
                      {g.worth ? ` · usually ${inr(g.worth)}` : ''}
                    </p>
                  </div>
                  <div className="free-clock">
                    <div className="t" style={{ color: 'var(--text)' }}>
                      {timeLeft(g.startsAt, now) ?? 'Now'}
                    </div>
                    <div className="faint small">until {fmtIST(g.startsAt)}</div>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </motion.section>

        {ended.length > 0 && (
          <motion.section className="card span6" variants={rise} aria-labelledby="past-h">
            <div className="card-head">
              <h2 id="past-h">Recently ended</h2>
            </div>
            <ul className="past">
              {ended.map((g) => (
                <li key={g.id}>
                  <GiveawayLink g={g}>
                    <Cover src={g.image} />
                    <div style={{ marginTop: 8, fontWeight: 500 }}>{g.title}</div>
                    <div className="faint small">
                      {STORES[g.store].name} · {fmtShort(g.startsAt)} to {fmtShort(g.endsAt)}
                    </div>
                  </GiveawayLink>
                </li>
              ))}
            </ul>
          </motion.section>
        )}
      </motion.div>
      <p className="note">Giveaways come from Epic's free-games feed for India and refresh every 30 minutes.</p>
    </>
  );
}

export default function Free() {
  return <CatalogGate title="Free games">{(data) => <FreeBody data={data} />}</CatalogGate>;
}
