import { useEffect, useState, useSyncExternalStore } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { ThumbsDown, ThumbsUp } from 'lucide-react';
import { LIMITS, type Comment, type Review, type User } from '../../shared/types';
import { api } from '../lib/api';
import { requireSignIn, useSaved } from '../lib/store';
import { fmtDate, plural } from '../lib/format';
import { toast } from './Toasts';
import { SignInButton } from './Shell';
import { ConfirmButton, ReportButton } from './bits';
import { Link } from 'react-router-dom';

// ---------- per-game lists, cached for the visit ----------

type ListState<T> = { list: T[] | null; error: string | null };
const lists = new Map<string, ListState<unknown>>();
const listeners = new Set<() => void>();
const setList = (key: string, s: ListState<unknown>) => {
  lists.set(key, s);
  listeners.forEach((l) => l());
};
const EMPTY: ListState<never> = { list: null, error: null };

function useList<T>(key: string, url: string): ListState<T> & { replace: (list: T[]) => void } {
  useEffect(() => {
    if (lists.has(key)) return;
    setList(key, EMPTY);
    api<T[]>(url)
      .then((list) => setList(key, { list, error: null }))
      .catch((e: Error) => {
        setList(key, { list: null, error: e.message });
        lists.delete(key);
      });
  }, [key, url]);
  const s = useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => (lists.get(key) ?? EMPTY) as ListState<T>,
  );
  return { ...s, replace: (list: T[]) => setList(key, { list, error: null }) };
}

export const useReviews = (slug: string) => useList<Review>(`reviews:${slug}`, `/api/games/${slug}/reviews`);
export const useComments = (slug: string) => useList<Comment>(`comments:${slug}`, `/api/games/${slug}/comments`);

// ---------- shared bits ----------

const appear = {
  initial: { opacity: 0, y: -10, height: 0 },
  animate: { opacity: 1, y: 0, height: 'auto' },
  transition: { duration: 0.4, ease: [0.16, 1, 0.3, 1] as const },
};

function Avatar({ user }: { user: User }) {
  return user.avatar ? (
    <img className="avatar" src={user.avatar} alt="" width={30} height={30} referrerPolicy="no-referrer" />
  ) : (
    <span className="avatar" aria-hidden>
      {user.name.charAt(0).toUpperCase()}
    </span>
  );
}

function Loading({ error }: { error: string | null }) {
  if (error) return <p className="error">{error}</p>;
  return (
    <div aria-busy="true" aria-label="Loading">
      {[0, 1].map((i) => (
        <div key={i} className="sk-post" aria-hidden>
          <span className="sk" style={{ width: 30, height: 30, borderRadius: 99 }} />
          <div>
            <span className="sk sk-line" style={{ width: '30%' }} />
            <span className="sk sk-line" style={{ width: '85%', marginTop: 12 }} />
            <span className="sk sk-line" style={{ width: '60%', marginTop: 8 }} />
          </div>
        </div>
      ))}
    </div>
  );
}

// ---------- reviews ----------

export function Reviews({ slug, title }: { slug: string; title: string }) {
  const reviews = useReviews(slug);
  const user = useSaved((s) => s.user);
  const mine = reviews.list?.find((r) => r.user.id === user?.id);
  const [rec, setRec] = useState<boolean | null>(null);
  const [hours, setHours] = useState('');
  const [text, setText] = useState('');
  const [honest, setHonest] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);

  // Editing: start from the visitor's own review once it loads.
  useEffect(() => {
    if (mine) {
      setRec(mine.recommended);
      setHours(mine.hours != null ? String(mine.hours) : '');
      setText(mine.text);
    }
  }, [mine?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const list = reviews.list ?? [];
  const yes = list.filter((r) => r.recommended).length;
  const share = list.length ? Math.round((yes / list.length) * 100) : 0;

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!requireSignIn('Sign in to post a review.')) return;
    const errs: Record<string, string> = {};
    // Checked in the order the fields appear, so focus lands on the first one that needs fixing.
    if (rec === null) errs.rec = 'Choose whether you recommend it.';
    if (text.trim().length < LIMITS.reviewMin) errs.text = `Write at least ${LIMITS.reviewMin} characters (${text.trim().length} so far).`;
    const h = hours.trim() ? Number(hours) : null;
    if (h !== null && (!Number.isFinite(h) || h < 0)) errs.hours = 'Hours played must be a number, 0 or more.';
    if (!honest) errs.honest = 'Confirm that you played it and this is your own honest opinion.';
    setErrors(errs);
    const first = Object.keys(errs)[0];
    if (first) {
      const target = { rec: 'rv-rec-yes', text: 'rv-text', hours: 'rv-hours', honest: 'rv-honest' }[first];
      if (target) document.getElementById(target)?.focus();
      return;
    }
    setBusy(true);
    try {
      reviews.replace(await api<Review[]>(`/api/games/${slug}/reviews`, { method: 'POST', body: { recommended: rec, hours: h, text: text.trim(), honest } }));
      setHonest(false);
      toast(mine ? 'Review updated' : 'Review posted');
    } catch (err) {
      toast((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="grid6">
      <section className="card span4" aria-labelledby="rev-h">
        <div className="card-head">
          <h2 id="rev-h">Player reviews</h2>
          <span className="faint small">{plural(list.length, 'review')}</span>
        </div>
        {!reviews.list ? (
          <Loading error={reviews.error} />
        ) : list.length > 0 ? (
          <div className="review-sum" style={{ marginBottom: 6 }}>
            <p className="num" style={{ fontSize: 28, fontWeight: 600, letterSpacing: '-0.02em' }}>
              {share}% <span className="muted" style={{ fontSize: 14, fontWeight: 500, letterSpacing: 0 }}>recommend it</span>
            </p>
            <div className="ratio" role="img" aria-label={`${yes} of ${list.length} recommend`}>
              <motion.span initial={{ scaleX: 0 }} animate={{ scaleX: 1 }} transition={{ duration: 0.8, ease: [0.16, 1, 0.3, 1] }} style={{ width: `${share}%` }} />
            </div>
          </div>
        ) : (
          <div className="empty" style={{ paddingTop: 0 }}>
            <h3>No reviews of {title} yet</h3>
            <p>Played it? Say whether it's worth the price in rupees. Your review is the first one here.</p>
          </div>
        )}
        <ul>
          <AnimatePresence initial={false}>
            {list.map((r) => (
              <motion.li key={r.id + r.at} className="review" {...appear}>
                <header>
                  <Avatar user={r.user} />
                  <strong>{r.user.name}</strong>
                  <span className={r.recommended ? 'pill pill-pos' : 'pill pill-neg'}>{r.recommended ? 'Recommends' : 'Does not recommend'}</span>
                  <span className="faint small">
                    {r.hours != null ? `${r.hours} h played · ` : ''}
                    {fmtDate(r.at)}
                  </span>
                </header>
                <p>{r.text}</p>
                {r.user.id !== user?.id && <ReportButton kind="review" id={r.id} />}
                {r.user.id === user?.id && (
                  <ConfirmButton
                    label="Delete review"
                    question="Delete your review?"
                    confirm="Delete"
                    onConfirm={async () => {
                      try {
                        reviews.replace(await api<Review[]>(`/api/games/${slug}/reviews`, { method: 'DELETE' }));
                        setRec(null);
                        setHours('');
                        setText('');
                        toast('Review deleted');
                      } catch (e) {
                        toast((e as Error).message);
                      }
                    }}
                  />
                )}
              </motion.li>
            ))}
          </AnimatePresence>
        </ul>
      </section>

      <section className="card span2" aria-labelledby="write-h" style={{ alignSelf: 'start' }}>
        <div className="card-head">
          <h2 id="write-h">{mine ? 'Edit your review' : 'Write a review'}</h2>
        </div>
        {!user ? (
          <div className="empty" style={{ paddingTop: 0 }}>
            <p>Sign in with Google to review {title}. Your Google first name shows on the review.</p>
            <SignInButton label="Sign in to review" primary />
          </div>
        ) : (
          <form className="form-grid" onSubmit={submit} noValidate>
            <div className="field">
              <span className="label" id="rec-l">
                Do you recommend it?
              </span>
              <div className="choice" role="group" aria-labelledby="rec-l" aria-describedby="rec-err">
                <button type="button" id="rv-rec-yes" aria-pressed={rec === true} onClick={() => setRec(true)}>
                  <ThumbsUp size={15} /> Yes
                </button>
                <button type="button" aria-pressed={rec === false} onClick={() => setRec(false)}>
                  <ThumbsDown size={15} /> No
                </button>
              </div>
              <span id="rec-err" className="error">
                {errors.rec}
              </span>
            </div>
            <div className="field">
              <label htmlFor="rv-text">Your review</label>
              <textarea id="rv-text" className="textarea" maxLength={LIMITS.reviewMax} value={text} onChange={(e) => setText(e.target.value)} aria-describedby="rv-text-err" aria-invalid={!!errors.text} />
              <span id="rv-text-err" className="error">
                {errors.text}
              </span>
            </div>
            <div className="field">
              <label htmlFor="rv-hours">Hours played</label>
              <input id="rv-hours" className="input num" inputMode="decimal" placeholder="e.g. 40…" value={hours} onChange={(e) => setHours(e.target.value)} aria-describedby="rv-hours-err" />
              <span id="rv-hours-err" className="error">
                {errors.hours}
              </span>
            </div>
            <div className="field">
              <label className="check" htmlFor="rv-honest">
                <input id="rv-honest" type="checkbox" checked={honest} onChange={(e) => setHonest(e.target.checked)} aria-describedby="rv-honest-err" />
                <span>I played this game, and this review is my own honest opinion. Nobody paid me or gave me anything for it.</span>
              </label>
              <span id="rv-honest-err" className="error">
                {errors.honest}
              </span>
            </div>
            <button type="submit" className="btn btn-primary" disabled={busy}>
              {busy ? 'Posting…' : mine ? 'Update review' : 'Post review'}
            </button>
            <p className="hint">
              Posting as {user.name}. One review per game; posting again replaces it. Fake or rewarded reviews are removed. <Link to="/terms" style={{ textDecoration: 'underline' }}>Review rules</Link>
            </p>
          </form>
        )}
      </section>
    </div>
  );
}

// ---------- comments ----------

function CommentItem({ c, slug, onReply, replying }: { c: Comment; slug: string; onReply?: () => void; replying?: boolean }) {
  const me = useSaved((s) => s.user);
  const comments = useComments(slug);
  return (
    <div className="comment">
      {c.deleted || !c.user ? (
        <p className="faint" style={{ marginTop: 0 }}>
          Comment deleted
        </p>
      ) : (
        <>
          <header>
            <Avatar user={c.user} />
            <strong>{c.user.name}</strong>
            <span className="faint small">{fmtDate(c.at)}</span>
          </header>
          <p>{c.text}</p>
        </>
      )}
      <div className="comment-actions">
        {onReply && !c.deleted && (
          <button type="button" className="link-btn" onClick={onReply} aria-expanded={replying}>
            {replying ? 'Cancel reply' : 'Reply'}
          </button>
        )}
        {!c.deleted && c.user && c.user.id !== me?.id && <ReportButton kind="comment" id={c.id} />}
        {!c.deleted && c.user && c.user.id === me?.id && (
          <ConfirmButton
            label="Delete"
            question="Delete this comment?"
            confirm="Delete"
            onConfirm={async () => {
              try {
                comments.replace(await api<Comment[]>(`/api/comments/${c.id}`, { method: 'DELETE' }));
              } catch (e) {
                toast((e as Error).message);
              }
            }}
          />
        )}
      </div>
      {c.replies.length > 0 && (
        <ul className="replies">
          <AnimatePresence initial={false}>
            {c.replies.map((r) => (
              <motion.li key={r.id} {...appear}>
                <CommentItem c={r} slug={slug} />
              </motion.li>
            ))}
          </AnimatePresence>
        </ul>
      )}
    </div>
  );
}

function CommentForm({ slug, parentId, onDone, autoFocus }: { slug: string; parentId?: number; onDone?: () => void; autoFocus?: boolean }) {
  const comments = useComments(slug);
  const user = useSaved((s) => s.user);
  const [text, setText] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const id = parentId ?? 'top';

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!requireSignIn('Sign in to join the discussion.')) return;
    if (!text.trim()) {
      setError('Write something first.');
      return;
    }
    setError('');
    setBusy(true);
    try {
      comments.replace(await api<Comment[]>(`/api/games/${slug}/comments`, { method: 'POST', body: { text: text.trim(), parentId: parentId ?? null } }));
      setText('');
      onDone?.();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  if (!user && !parentId) {
    return (
      <div className="empty" style={{ paddingTop: 0 }}>
        <p>Sign in with Google to comment. Your Google first name shows on what you post.</p>
        <SignInButton label="Sign in to comment" primary />
      </div>
    );
  }

  return (
    <form className="form-grid" onSubmit={submit} noValidate style={parentId ? { margin: '12px 0 0 40px' } : undefined}>
      <div className="field">
        <label htmlFor={`c-text-${id}`}>{parentId ? 'Your reply' : 'Add a comment'}</label>
        <textarea id={`c-text-${id}`} className="textarea" maxLength={LIMITS.commentMax} autoFocus={autoFocus} value={text} onChange={(e) => setText(e.target.value)} style={{ minHeight: parentId ? 70 : 96 }} aria-describedby={`c-err-${id}`} />
      </div>
      <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
        <button type="submit" className="btn btn-primary" disabled={busy}>
          {busy ? 'Posting…' : parentId ? 'Post reply' : 'Post comment'}
        </button>
        {user && <span className="hint">Posting as {user.name}</span>}
      </div>
      <span className="error" id={`c-err-${id}`} role="alert">
        {error}
      </span>
    </form>
  );
}

export function Comments({ slug }: { slug: string }) {
  const comments = useComments(slug);
  const [replyTo, setReplyTo] = useState<number | null>(null);

  return (
    <section className="card" aria-labelledby="com-h">
      <div className="card-head">
        <h2 id="com-h">Discussion</h2>
        <span className="faint small">Ask about editions, regional pricing or which store to buy from</span>
      </div>
      <CommentForm slug={slug} />
      {!comments.list ? (
        <Loading error={comments.error} />
      ) : comments.list.length === 0 ? (
        <div className="empty">
          <h3>No comments yet</h3>
          <p>Start the thread.</p>
        </div>
      ) : (
        <ul style={{ marginTop: 18 }}>
          <AnimatePresence initial={false}>
            {comments.list.map((c) => (
              <motion.li key={c.id} {...appear}>
                <CommentItem
                  c={c}
                  slug={slug}
                  replying={replyTo === c.id}
                  onReply={() => {
                    if (requireSignIn('Sign in to reply.')) setReplyTo(replyTo === c.id ? null : c.id);
                  }}
                />
                {replyTo === c.id && <CommentForm slug={slug} parentId={c.id} autoFocus onDone={() => setReplyTo(null)} />}
              </motion.li>
            ))}
          </AnimatePresence>
        </ul>
      )}
    </section>
  );
}
