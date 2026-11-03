import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { animate, AnimatePresence, motion, useInView, useReducedMotion } from 'motion/react';
import { ArrowBigUp, Heart, ThumbsUp } from 'lucide-react';
import { actions, getSaved, requireSignIn, useSaved } from '../lib/store';
import { api } from '../lib/api';
import { useVoteCount } from '../lib/votes';
import { inr, num, steamVerdict } from '../lib/format';
import { toast } from './Toasts';
import type { Game } from '../lib/catalog';

/**
 * A store image that shimmers until it arrives, then fades in, instead of popping in.
 * Keyed by `src` so a new picture starts its own load.
 */
export function FadeImg({ src, eager = false, width = 460, height = 215 }: { src: string; eager?: boolean; width?: number; height?: number }) {
  return <FadeImgInner key={src} src={src} eager={eager} width={width} height={height} />;
}

function FadeImgInner({ src, eager, width, height }: { src: string; eager: boolean; width: number; height: number }) {
  const [state, setState] = useState<'loading' | 'loaded' | 'cached' | 'failed'>('loading');
  const ref = useRef<HTMLImageElement>(null);
  // Already in the browser cache: show it before the first paint, without fading, so revisits don't blink.
  useLayoutEffect(() => {
    if (ref.current?.complete && ref.current.naturalWidth > 0) setState('cached');
  }, []);
  if (state === 'failed') return null;
  return (
    <>
      {state === 'loading' && <span className="shimmer" aria-hidden />}
      <img
        ref={ref}
        src={src}
        alt=""
        loading={eager ? 'eager' : 'lazy'}
        decoding="async"
        width={width}
        height={height}
        data-loaded={state === 'loading' ? 'false' : state === 'cached' ? 'cached' : 'true'}
        onLoad={() => setState('loaded')}
        onError={() => setState('failed')}
      />
    </>
  );
}

export function Cover({ src, className = 'cover', eager = false }: { src: string | null; className?: string; eager?: boolean }) {
  return <div className={className}>{src && <FadeImg src={src} eager={eager} />}</div>;
}

export function WishButton({ game, withLabel = false }: { game: Game; withLabel?: boolean }) {
  const on = useSaved((s) => !!s.wishlist[game.slug]);
  const [burst, setBurst] = useState(0);

  const click = () => {
    const before = getSaved().wishlist[game.slug];
    const result = actions.toggleWish(game.slug);
    if (result === 'signin') return;
    if (result === 'added') {
      setBurst((b) => b + 1);
      toast(`${game.title} added to your wishlist`, { to: '/wishlist', label: 'Set a price' });
    } else {
      toast(`${game.title} removed from your wishlist`, undefined, { label: 'Undo', run: () => actions.restoreWish(game.slug, before) });
    }
  };

  const icon = (
    <span style={{ position: 'relative', display: 'grid', placeItems: 'center' }}>
      <motion.span key={burst} initial={burst ? { scale: 0.4 } : false} animate={{ scale: 1 }} transition={{ type: 'spring', stiffness: 600, damping: 14 }} style={{ display: 'grid' }}>
        <Heart size={18} strokeWidth={2} fill={on ? 'currentColor' : 'none'} />
      </motion.span>
      <AnimatePresence>
        {burst > 0 && on && (
          <motion.span
            key={'ring' + burst}
            aria-hidden
            initial={{ scale: 0.4, opacity: 0.9 }}
            animate={{ scale: 2.4, opacity: 0 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.55, ease: [0.16, 1, 0.3, 1] }}
            style={{ position: 'absolute', width: 18, height: 18, borderRadius: '50%', boxShadow: '0 0 0 2px var(--accent)' }}
          />
        )}
      </AnimatePresence>
    </span>
  );

  if (withLabel) {
    return (
      <button type="button" className={on ? 'btn' : 'btn btn-primary'} aria-pressed={on} onClick={click}>
        {icon}
        {on ? 'On your wishlist' : 'Add to wishlist'}
      </button>
    );
  }
  return (
    <button type="button" className="heart" aria-pressed={on} aria-label={on ? `Remove ${game.title} from wishlist` : `Add ${game.title} to wishlist`} onClick={click}>
      {icon}
    </button>
  );
}

/**
 * Paisa Vasool: "this deal is worth the money". Shows the game's upvotes from the last 24 hours.
 * Compact (in lists) it is an arrow over the count; `withLabel` (on a game page) is a button with words.
 */
export function UpvoteButton({ game, withLabel = false }: { game: Game; withLabel?: boolean }) {
  const on = useSaved((s) => s.votes.includes(game.slug));
  // Counts are cached at the edge for 30 seconds, so a fresh upvote may not be in them yet.
  const n = Math.max(useVoteCount(game.slug), on ? 1 : 0);
  const [burst, setBurst] = useState(0);
  const click = () => {
    const r = actions.toggleVote(game.slug);
    if (r === 'up') setBurst((b) => b + 1);
  };
  const icon = (
    <motion.span key={burst} initial={burst ? { y: 5, scale: 0.7 } : false} animate={{ y: 0, scale: 1 }} transition={{ type: 'spring', stiffness: 600, damping: 15 }} style={{ display: 'grid' }}>
      <ArrowBigUp size={withLabel ? 18 : 20} strokeWidth={2} fill={on ? 'currentColor' : 'none'} aria-hidden />
    </motion.span>
  );
  const label = `${on ? 'Take back your upvote for' : 'Upvote'} ${game.title}: ${n === 1 ? '1 upvote' : `${num(n)} upvotes`} today`;

  if (withLabel) {
    return (
      <button type="button" className="btn upvote-btn" aria-pressed={on} aria-label={label} title="Worth the money? Upvotes count for 24 hours." onClick={click}>
        {icon}
        {on ? 'Paisa vasool!' : 'Paisa vasool?'}
        {n > 0 && <span className="num upvote-n">{num(n)}</span>}
      </button>
    );
  }
  return (
    <button type="button" className="upvote" aria-pressed={on} aria-label={label} title="Worth the money? Upvote it." onClick={click}>
      {icon}
      {n > 0 && <span className="num">{num(n)}</span>}
    </button>
  );
}

/** A rupee figure that falls from `from` to `to` the first time it is seen: the price dropping into place. */
export function FallingPrice({ from, to, className }: { from: number; to: number; className?: string }) {
  const ref = useRef<HTMLSpanElement>(null);
  const seen = useInView(ref, { once: true });
  const reduce = useReducedMotion();
  const [shown, setShown] = useState(reduce ? to : from);

  useEffect(() => {
    if (!seen || reduce || from === to) {
      setShown(to);
      return;
    }
    const c = animate(from, to, { duration: 1.1, ease: [0.16, 1, 0.3, 1], onUpdate: (v) => setShown(Math.round(v)) });
    return () => c.stop();
  }, [seen, from, to, reduce]);

  return (
    <span ref={ref} className={className} aria-label={inr(to)}>
      <span aria-hidden>{inr(shown)}</span>
    </span>
  );
}

/** Digits that roll when they change, for the giveaway countdowns. */
export function RollingText({ text }: { text: string }) {
  return (
    <span aria-label={text} style={{ display: 'inline-flex' }}>
      {text.split('').map((ch, i) => (
        <span key={i} className="digit-roll" aria-hidden>
          <AnimatePresence mode="popLayout" initial={false}>
            <motion.span
              key={ch}
              initial={{ y: '-100%', opacity: 0 }}
              animate={{ y: 0, opacity: 1 }}
              exit={{ y: '100%', opacity: 0 }}
              transition={{ duration: 0.35, ease: [0.16, 1, 0.3, 1] }}
            >
              {ch === ' ' ? ' ' : ch}
            </motion.span>
          </AnimatePresence>
        </span>
      ))}
    </span>
  );
}

/** Children settle into place one after another. They stay visible throughout: fading them in read as flicker. */
export const stagger = {
  hidden: {},
  show: { transition: { staggerChildren: 0.06, delayChildren: 0.04 } },
};
export const rise = {
  hidden: { y: 10 },
  show: { y: 0, transition: { duration: 0.4, ease: [0.16, 1, 0.3, 1] } },
};

export function FreeAlertSwitch({ label = 'Alert me to every free game' }: { label?: string }) {
  const on = useSaved((s) => s.freeAlerts);
  return (
    <button
      type="button"
      className="switch"
      role="switch"
      aria-checked={on}
      onClick={() => {
        if (actions.setFreeAlerts(!on)) toast(on ? 'Free-game alerts off' : 'Free-game alerts on. New giveaways will show in Alerts.');
      }}
    >
      <span className="track">
        <motion.span className="knob" animate={{ x: on ? 16 : 0 }} transition={{ type: 'spring', stiffness: 600, damping: 32 }} />
      </span>
      {label}
    </button>
  );
}

/** A small destructive action that asks once, inline: "Delete review? Delete · Keep". */
export function ConfirmButton({ label, question, confirm, onConfirm }: { label: string; question: string; confirm: string; onConfirm: () => Promise<unknown> | void }) {
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  if (!asking) {
    return (
      <button type="button" className="link-btn" onClick={() => setAsking(true)}>
        {label}
      </button>
    );
  }
  return (
    <span className="confirm" role="group" aria-label={question}>
      <span className="muted small">{question}</span>
      <button
        type="button"
        className="link-btn danger"
        disabled={busy}
        autoFocus
        onClick={async () => {
          setBusy(true);
          try {
            await onConfirm();
          } finally {
            setBusy(false);
            setAsking(false);
          }
        }}
      >
        {busy ? 'Deleting…' : confirm}
      </button>
      <button type="button" className="link-btn" onClick={() => setAsking(false)}>
        Keep
      </button>
    </span>
  );
}

const REASONS = [
  ['fake', 'Fake or paid review'],
  ['spam', 'Spam or advertising'],
  ['abuse', 'Abuse or hate'],
  ['other', 'Something else'],
] as const;

/** Flag someone else's review or comment. Several reports from different players hide it. */
export function ReportButton({ kind, id }: { kind: 'review' | 'comment'; id: number }) {
  const [open, setOpen] = useState(false);
  const [done, setDone] = useState(false);
  if (done) return <span className="faint small">Reported. Thanks.</span>;
  if (!open) {
    return (
      <button type="button" className="link-btn" onClick={() => requireSignIn('Sign in to report a review or comment.') && setOpen(true)}>
        Report
      </button>
    );
  }
  return (
    <span className="confirm" role="group" aria-label={`Report this ${kind}`}>
      <span className="muted small">Why?</span>
      {REASONS.map(([reason, label]) => (
        <button
          key={reason}
          type="button"
          className="link-btn"
          onClick={async () => {
            try {
              await api('/api/reports', { method: 'POST', body: { kind, id, reason } });
              setDone(true);
            } catch (e) {
              toast((e as Error).message);
              setOpen(false);
            }
          }}
        >
          {label}
        </button>
      ))}
      <button type="button" className="link-btn" onClick={() => setOpen(false)}>
        Cancel
      </button>
    </span>
  );
}

const TONE_PILL = { pos: 'pill-pos', mixed: 'pill-warn', neg: 'pill-neg' } as const;

/** Steam's verdict on a game: its wording and share on game pages, just the share in lists. Nothing under 10 reviews. */
export function SteamScore({ rating, compact = false }: { rating: Game['rating']; compact?: boolean }) {
  const v = steamVerdict(rating);
  if (!v) return null;
  if (compact) {
    return (
      <span className={`score score-${v.tone}`} title={`${v.label} on Steam: ${v.pct}% of ${num(v.total)} reviews`}>
        <ThumbsUp size={12} aria-hidden />
        {v.pct}%<span className="visually-hidden"> of Steam reviews are positive</span>
      </span>
    );
  }
  return (
    <span className="rating">
      <span className={`pill ${TONE_PILL[v.tone]}`}>{v.label}</span>
      <span className="muted small">
        {v.pct}% of {num(v.total)} Steam reviews
      </span>
    </span>
  );
}

export const GAME_PASS_URL = 'https://www.xbox.com/en-IN/xbox-game-pass/pc';

export function GamePassTag() {
  return (
    <span className="tag-gp" title="Included with PC Game Pass">
      Game Pass
    </span>
  );
}
