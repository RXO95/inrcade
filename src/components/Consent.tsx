// Everything a visitor agrees to or is told about: the sign-in notice and consent, the notice when
// the terms change, and the cookie notice. Kept together so the wording stays consistent.
import { useEffect, useId, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { AnimatePresence, motion } from 'motion/react';
import { actions, closeSignIn, needsConsent, requireSignIn, signInUrl, useSaved } from '../lib/store';
import { toast } from './Toasts';

function GoogleMark() {
  return (
    <svg width="16" height="16" viewBox="0 0 48 48" aria-hidden>
      <path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.4-.4-3.5z" />
      <path fill="#FF3D00" d="m6.3 14.7 6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z" />
      <path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-8l-6.5 5C9.5 39.6 16.2 44 24 44z" />
      <path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.4-.4-3.5z" />
    </svg>
  );
}

/** Opens the sign-in notice; nobody goes to Google without reading it and ticking the box. */
export function SignInButton({ label = 'Sign in', primary = false, reason = 'Sign in to keep a wishlist, get price alerts and post reviews.' }: { label?: string; primary?: boolean; reason?: string }) {
  return (
    <button type="button" className={primary ? 'btn btn-primary' : 'btn btn-sm'} onClick={() => requireSignIn(reason)}>
      <GoogleMark />
      {label}
    </button>
  );
}

/** The notice shown before sign-in: what we collect, why, your rights, and the consent box. */
export function SignInDialog() {
  const reason = useSaved((s) => s.signInReason);
  const ref = useRef<HTMLDialogElement>(null);
  const [agreed, setAgreed] = useState(false);
  const id = useId();
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (reason && !d.open) {
      setAgreed(false);
      d.showModal();
    }
    if (!reason && d.open) d.close();
  }, [reason]);

  return (
    <dialog ref={ref} className="dialog" aria-labelledby="signin-h" onClose={closeSignIn} onClick={(e) => e.target === e.currentTarget && closeSignIn()}>
      <div className="dialog-body">
        <h2 id="signin-h">Sign in to GamingINR</h2>
        <p className="muted">{reason}</p>
        <div className="notice">
          <p>
            <strong>What we collect from Google:</strong> your first name, profile picture and an account ID. Not your email, contacts or anything else.
          </p>
          <p>
            <strong>Why:</strong> to keep you signed in, save your wishlist and alerts, and show your name on reviews and comments.
          </p>
          <p>
            <strong>Your choices:</strong> download or delete everything any time from the menu under your picture. No ads, no tracking, never sold.
          </p>
        </div>
        <label className="check" htmlFor={id}>
          <input id={id} type="checkbox" checked={agreed} onChange={(e) => setAgreed(e.target.checked)} />
          <span>
            I’m 18 or older and I agree to the{' '}
            <Link to="/terms" onClick={closeSignIn}>
              Terms of Service
            </Link>{' '}
            and{' '}
            <Link to="/privacy" onClick={closeSignIn}>
              Privacy Policy
            </Link>
            .
          </span>
        </label>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 6 }}>
          <button
            type="button"
            className="btn btn-primary"
            disabled={!agreed}
            aria-describedby={agreed ? undefined : `${id}-why`}
            onClick={() => {
              location.href = signInUrl();
            }}
          >
            <GoogleMark />
            Continue with Google
          </button>
          <button type="button" className="btn" onClick={closeSignIn}>
            Not now
          </button>
        </div>
        {!agreed && (
          <p id={`${id}-why`} className="hint">
            Tick the box above to continue.
          </p>
        )}
      </div>
    </dialog>
  );
}

/** Shown to signed-in players when the terms have changed since they agreed. */
export function TermsNotice() {
  const show = useSaved(needsConsent);
  const [busy, setBusy] = useState(false);
  return (
    <AnimatePresence>
      {show && (
        <motion.div className="banner" role="region" aria-label="Updated terms" initial={{ opacity: 0, y: -8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -8 }}>
          <p>
            We’ve updated our <Link to="/terms">Terms of Service</Link> and <Link to="/privacy">Privacy Policy</Link>. Agree to keep saving your wishlist, alerts and reviews.
          </p>
          <div style={{ display: 'flex', gap: 8 }}>
            <button
              type="button"
              className="btn btn-primary btn-sm"
              disabled={busy}
              onClick={async () => {
                setBusy(true);
                try {
                  await actions.acceptTerms();
                  toast('Thanks. You’re all set.');
                } catch (e) {
                  toast((e as Error).message);
                } finally {
                  setBusy(false);
                }
              }}
            >
              I agree
            </button>
            <button type="button" className="btn btn-sm" onClick={() => actions.signOut()}>
              Sign out
            </button>
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

const COOKIE_KEY = 'gaminginr:cookie-notice';

/**
 * GamingINR sets only essential cookies, so there is nothing to accept or reject; the law asks us to
 * say so clearly. The notice shows once, until dismissed.
 */
export function CookieNotice() {
  const [show, setShow] = useState(false);
  useEffect(() => {
    try {
      setShow(localStorage.getItem(COOKIE_KEY) !== '1');
    } catch {
      setShow(true);
    }
  }, []);
  const dismiss = () => {
    setShow(false);
    try {
      localStorage.setItem(COOKIE_KEY, '1');
    } catch {
      // Private mode: it shows again next visit, which is fine.
    }
  };
  return (
    <AnimatePresence>
      {show && (
        <motion.div
          className="cookie"
          role="region"
          aria-label="Cookie notice"
          initial={{ opacity: 0, y: 24 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: 24 }}
          transition={{ duration: 0.35, ease: [0.16, 1, 0.3, 1] }}
        >
          <p>
            We use only essential cookies: one keeps you signed in. No ads, no analytics, no tracking. <Link to="/cookies">Cookie policy</Link>
          </p>
          <button type="button" className="btn btn-primary btn-sm" onClick={dismiss}>
            Got it
          </button>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
