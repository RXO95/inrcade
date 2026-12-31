import { Link } from 'react-router-dom';
import { AnimatePresence, motion } from 'motion/react';
import { useAlerts } from '../lib/alerts';
import { splitGiveaways, type CatalogData } from '../lib/catalog';
import { actions, useSaved } from '../lib/store';
import { Cover, FreeAlertSwitch } from '../components/bits';
import { CatalogGate } from '../components/Gate';
import { fmtShort } from '../lib/format';
import { StoreName } from '../components/StoreLogo';

export default function Alerts() {
  return <CatalogGate title="Alerts">{(data) => <AlertsBody data={data} />}</CatalogGate>;
}

function AlertsBody({ data }: { data: CatalogData }) {
  const { list, unread } = useAlerts();
  const { live, upcoming } = splitGiveaways(data.giveaways);
  const read = useSaved((s) => s.readAlerts);
  const freeOn = useSaved((s) => s.freeAlerts);
  const tracked = useSaved((s) => Object.values(s.wishlist).filter((w) => w.target != null).length);

  return (
    <>
      <div className="title-row">
        <div>
          <h1>Alerts</h1>
          <p>
            {tracked > 0 ? `Watching ${tracked} target ${tracked === 1 ? 'price' : 'prices'}` : 'No target prices set'}
            {freeOn ? ' and every free game.' : '. Free-game alerts are off.'}
          </p>
        </div>
        <button type="button" className="btn" disabled={unread.length === 0} onClick={() => actions.markAlertsRead(unread.map((a) => a.id))}>
          Mark all as read
        </button>
      </div>

      <div className="grid6">
      <section className={list.length === 0 ? 'card span3' : 'card span6'} style={{ alignSelf: 'start' }} aria-label="Alerts">
        {list.length === 0 ? (
          <div className="empty" style={{ paddingTop: 0 }}>
            <h2>No alerts yet</h2>
            <p>Set a target price on your wishlist, or turn on free-game alerts. Matches show up here and on the bell.</p>
            <Link to="/wishlist" className="btn btn-primary">
              Set a target price
            </Link>
          </div>
        ) : (
          <ul>
            <AnimatePresence initial={false}>
              {list.map((a, i) => {
                const isNew = !read.includes(a.id);
                return (
                  <motion.li key={a.id} className="alert" initial={{ opacity: 0, x: -12 }} animate={{ opacity: 1, x: 0 }} transition={{ delay: i * 0.05, duration: 0.4, ease: [0.16, 1, 0.3, 1] }}>
                    <Cover src={a.image} />
                    <div style={{ minWidth: 0 }}>
                      <div style={{ fontWeight: 500 }}>
                        {isNew && <span className="unread-dot" aria-label="New" />}
                        {a.title}
                      </div>
                      <div className="muted small">{a.detail}</div>
                    </div>
{a.slug ? (
                      <Link to={`/game/${a.slug}`} className="btn btn-sm" onClick={() => actions.markAlertsRead([a.id])}>
                        {a.kind === 'free' ? 'See game' : 'See prices'}
                      </Link>
                    ) : (
                      <a href={a.url} target="_blank" rel="noopener noreferrer" className="btn btn-sm" onClick={() => actions.markAlertsRead([a.id])}>
                        Claim
                      </a>
                    )}
                  </motion.li>
                );
              })}
            </AnimatePresence>
          </ul>
        )}
      </section>
      {list.length === 0 && (
        <section className="card span3 card-fill" aria-labelledby="soon-h">
          <div className="card-head">
            <h2 id="soon-h">Free games you would hear about</h2>
          </div>
          <ul>
            {[...live, ...upcoming].slice(0, 4).map((g) => (
              <li key={g.id} className="alert">
                <Cover src={g.image} />
                <div style={{ minWidth: 0 }}>
                  <div style={{ fontWeight: 500 }}>{g.title}</div>
                  <div className="muted small">
                    <StoreName store={g.store} /> · {g.state === 'live' ? 'free now' : `from ${fmtShort(g.startsAt)}`}
                  </div>
                </div>
              </li>
            ))}
          </ul>
          <div style={{ paddingTop: 16 }}>
            <FreeAlertSwitch />
          </div>
        </section>
      )}
      </div>
    </>
  );
}
