import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { AnimatePresence, motion } from 'motion/react';
import type { ReportedPost } from '../../shared/types';
import { REPORTS_TO_HIDE } from '../../shared/policy';
import { api } from '../lib/api';
import { useSaved } from '../lib/store';
import { fmtDate, plural } from '../lib/format';
import { toast } from '../components/Toasts';
import NotFound from './NotFound';

const REASON_LABELS: [keyof ReportedPost['reasons'], string][] = [
  ['fake', 'fake'],
  ['spam', 'spam'],
  ['abuse', 'abusive'],
  ['other', 'other'],
];

/** Reported reviews and comments, for the moderators listed in the MODERATORS secret. */
export default function Moderation() {
  const status = useSaved((s) => s.status);
  const moderator = useSaved((s) => s.moderator);
  if (status === 'loading') return null;
  if (!moderator) return <NotFound />;
  return <Queue />;
}

function Queue() {
  const [list, setList] = useState<ReportedPost[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  useEffect(() => {
    api<ReportedPost[]>('/api/mod/reports').then(setList, (e) => setError((e as Error).message));
  }, []);

  async function decide(p: ReportedPost, action: 'keep' | 'remove') {
    setBusy(`${p.kind}-${p.id}`);
    try {
      setList(await api<ReportedPost[]>(`/api/mod/${p.kind}/${p.id}`, { method: 'POST', body: { action } }));
      toast(action === 'keep' ? `Kept. The ${p.kind} shows again.` : `Removed the ${p.kind}.`);
    } catch (e) {
      toast((e as Error).message);
    } finally {
      setBusy(null);
    }
  }

  const hidden = list?.filter((p) => p.hidden).length ?? 0;

  return (
    <>
      <div className="title-row">
        <div>
          <h1>Moderation</h1>
          <p>
            {list == null
              ? 'Loading reports…'
              : list.length === 0
                ? 'Nothing reported. All clear.'
                : `${plural(list.length, 'reported post')}, ${hidden} hidden until you decide.`}
          </p>
        </div>
      </div>

      <section className="card" aria-label="Reported posts" aria-busy={list == null}>
        {error ? (
          <div className="empty" style={{ paddingTop: 0 }}>
            <h2>Reports did not load</h2>
            <p>{error}</p>
          </div>
        ) : list && list.length === 0 ? (
          <div className="empty" style={{ paddingTop: 0 }}>
            <h2>No open reports</h2>
            <p>
              When players report a review or comment it shows up here. {REPORTS_TO_HIDE} reports from different players hide it from everyone until you keep or remove it.
            </p>
          </div>
        ) : (
          <ul>
            <AnimatePresence initial={false}>
              {list?.map((p) => {
                const key = `${p.kind}-${p.id}`;
                const reasons = REASON_LABELS.filter(([r]) => p.reasons[r] > 0).map(([r, label]) => `${p.reasons[r]} ${label}`);
                return (
                  <motion.li
                    key={key}
                    className="review mod-post"
                    layout
                    initial={{ opacity: 0, y: 8 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, x: 24, transition: { duration: 0.18 } }}
                    transition={{ duration: 0.3, ease: [0.16, 1, 0.3, 1] }}
                  >
                    <header>
                      <span className={p.hidden ? 'pill pill-neg' : 'pill pill-warn'}>{p.hidden ? 'Hidden' : 'Showing'}</span>
                      <span className="pill pill-neutral">{p.kind === 'review' ? (p.recommended ? 'Review · Recommends' : 'Review · Doesn’t recommend') : 'Comment'}</span>
                      <strong>{p.author}</strong>
                      <span className="faint small">
                        on <Link to={`/game/${p.game.slug}`}>{p.game.title}</Link> · {fmtDate(p.at)}
                      </span>
                    </header>
                    <p>{p.text}</p>
                    <div className="mod-foot">
                      <span className="muted small">
                        {plural(p.reports, 'report')}: {reasons.join(', ')}. Last {fmtDate(p.lastReport)}.
                      </span>
                      <span className="mod-actions">
                        <button type="button" className="btn btn-sm" disabled={busy === key} onClick={() => decide(p, 'keep')}>
                          Keep
                        </button>
                        <button type="button" className="btn btn-sm btn-danger" disabled={busy === key} onClick={() => decide(p, 'remove')}>
                          Remove
                        </button>
                      </span>
                    </div>
                  </motion.li>
                );
              })}
            </AnimatePresence>
          </ul>
        )}
      </section>
    </>
  );
}
