import { Fragment, useEffect, useId, useMemo, useRef, useState, type ReactNode } from 'react';
import { Link, NavLink, useLocation, useNavigate } from 'react-router-dom';
import { AnimatePresence, motion } from 'motion/react';
import { Bell, Download, Flag, Flame, Gamepad2, Gift, Heart, House, LogOut, Search, Shapes, Tag, Trash2 } from 'lucide-react';
import type { SteamHit } from '../../shared/types';
import { api } from '../lib/api';
import { addGames, loadCatalog, splitGiveaways, useCatalog, type Deal, type Game } from '../lib/catalog';
import { inr, priceLabel } from '../lib/format';
import { toast } from './Toasts';
import { useAlerts } from '../lib/alerts';
import { actions, requireSignIn, useSaved } from '../lib/store';
import { CONTACT_EMAIL } from '../../shared/policy';
import { CookieNotice, SignInButton, SignInDialog, TermsNotice } from './Consent';

export { SignInButton };
import { useNow } from '../lib/useNow';
import { StoreLogo, StoreName } from './StoreLogo';
import { useCovers, useXbox, xboxLink, type XboxListed } from '../lib/xbox';
import { buildIndex, hasNickname, search, spellOut } from '../../shared/search';

export function Wordmark({ size = 26 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" aria-hidden>
      <rect width="32" height="32" rx="8" fill="#1a1a1a" />
      <path d="M9 9h14M9 14h14M17 14c0 5-4 6-8 6l9 5" fill="none" stroke="#c6f24e" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function NavItem({ to, icon, label, count, hovered, setHovered }: { to: string; icon: ReactNode; label: string; count?: number; hovered: string | null; setHovered: (s: string | null) => void }) {
  return (
    <NavLink to={to} end={to === '/'} onMouseEnter={() => setHovered(to)} onFocus={() => setHovered(to)}>
      {hovered === to && <motion.span layoutId="nav-hover" className="nav-hover" transition={{ type: 'spring', stiffness: 500, damping: 40 }} />}
      {icon}
      {label}
      {count ? <span className="count faint num">{count}</span> : null}
    </NavLink>
  );
}

type Option = { kind: 'game'; deal: Deal } | { kind: 'xbox'; game: XboxListed } | { kind: 'steam'; hit: SteamHit };

/** What to ask Steam: the search as typed, or with a nickname written out ("cod" finds nothing useful there). */
const steamTerm = (term: string) => (hasNickname(term) ? spellOut(term) : term);

function SearchBox() {
  const [q, setQ] = useState('');
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const [steam, setSteam] = useState<{ q: string; hits: SteamHit[] } | null>(null);
  const [adding, setAdding] = useState<number | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const navigate = useNavigate();
  const id = useId();
  const cat = useCatalog();
  const deals = cat.status === 'ready' ? cat.data.deals : null;
  const term = q.trim();
  const searching = term !== '';
  // Built on the first search, not on every visit.
  const index = useMemo(() => (searching && deals ? buildIndex(deals, (d) => d.game) : []), [searching, deals]);
  const xbox = useXbox(searching);
  // Those with a PC page here are found through it; it shows the Xbox price too.
  const consoleIndex = useMemo(() => (xbox.status === 'ready' ? buildIndex(xbox.games.filter((g) => !g.slug), (g) => g) : []), [xbox]);

  // Steam's own search, for games we don't track yet. Debounced; only for 3+ characters.
  useEffect(() => {
    if (term.length < 3) {
      setSteam(null);
      return;
    }
    let live = true;
    const t = setTimeout(() => {
      api<SteamHit[]>(`/api/steam/search?q=${encodeURIComponent(steamTerm(term))}`)
        .then((hits) => live && setSteam({ q: term, hits }))
        .catch(() => live && setSteam({ q: term, hits: [] }));
    }, 350);
    return () => {
      live = false;
      clearTimeout(t);
    };
  }, [term]);

  const options = useMemo<Option[]>(() => {
    if (!term || !deals) return [];
    const ours = search(index, term, 6);
    // Steam sometimes knows a name we don't; its answer may be a game we already track.
    if (ours.length < 3 && steam?.q === term) {
      for (const h of steam.hits) {
        const d = deals.find((x) => x.game.slug === h.slug);
        if (d && !ours.includes(d) && ours.length < 6) ours.push(d);
      }
    }
    const known = new Set(ours.map((d) => d.game.appId));
    const fromSteam = (steam?.q === term ? steam.hits : []).filter((h) => !h.slug && !known.has(h.appId) && h.price != null).slice(0, 4);
    const onXbox = search(consoleIndex, term, ours.length ? 4 : 6, ours.length > 0);
    return [...ours.map((deal): Option => ({ kind: 'game', deal })), ...onXbox.map((game): Option => ({ kind: 'xbox', game })), ...fromSteam.map((hit): Option => ({ kind: 'steam', hit }))];
  }, [term, deals, index, consoleIndex, steam]);
  const cover = useCovers(options.flatMap((o) => (o.kind === 'xbox' ? [o.game.id] : [])));

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === '/' && document.activeElement?.tagName !== 'INPUT' && document.activeElement?.tagName !== 'TEXTAREA') {
        e.preventDefault();
        input.current?.focus();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const close = () => {
    setQ('');
    setOpen(false);
    input.current?.blur();
  };

  const choose = async (o: Option) => {
    if (o.kind === 'game') {
      close();
      navigate(`/game/${o.deal.game.slug}`);
      return;
    }
    if (o.kind === 'xbox') {
      close();
      navigate(xboxLink(o.game));
      return;
    }
    if (!requireSignIn(`Sign in to start tracking ${o.hit.title}.`)) return;
    setAdding(o.hit.appId);
    try {
      const { slug, game } = await api<{ slug: string; game?: Game | null }>('/api/games/track', { method: 'POST', body: { appId: o.hit.appId } });
      if (game) addGames([game]);
      else await loadCatalog(true);
      close();
      navigate(`/game/${slug}`);
      toast(`Now tracking ${o.hit.title}`);
    } catch (e) {
      toast((e as Error).message);
    } finally {
      setAdding(null);
    }
  };

  const showList = open && term.length > 0;
  const firstXbox = options.findIndex((o) => o.kind === 'xbox');
  const firstSteam = options.findIndex((o) => o.kind === 'steam');
  const searchingSteam = term.length >= 3 && steam?.q !== term;

  return (
    <div className="search">
      <Search size={16} />
      <input
        ref={input}
        type="search"
        role="combobox"
        aria-expanded={showList}
        aria-controls={id}
        aria-activedescendant={showList && options[active] ? `${id}-${active}` : undefined}
        aria-label="Search games"
        placeholder="Search any game…"
        value={q}
        onChange={(e) => {
          setQ(e.target.value);
          setActive(0);
          setOpen(true);
        }}
        onFocus={() => setOpen(true)}
        onBlur={() => setTimeout(() => setOpen(false), 120)}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown') {
            e.preventDefault();
            setActive((a) => Math.min(a + 1, options.length - 1));
          } else if (e.key === 'ArrowUp') {
            e.preventDefault();
            setActive((a) => Math.max(a - 1, 0));
          } else if (e.key === 'Enter' && options[active]) {
            choose(options[active]);
          } else if (e.key === 'Escape') {
            setOpen(false);
            input.current?.blur();
          }
        }}
      />
      <kbd aria-hidden>/</kbd>
      <AnimatePresence>
        {showList && (
          <motion.ul
            id={id}
            role="listbox"
            className="results"
            initial={{ opacity: 0, y: -6, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -4, transition: { duration: 0.12 } }}
            transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
            style={{ transformOrigin: 'top center' }}
          >
            {options.length === 0 && (
              <li className="r-empty" role="presentation">
                {!deals || xbox.status === 'loading' ? 'Loading games…' : searchingSteam ? 'Searching Steam…' : term.length < 3 ? 'Keep typing to search Steam too.' : `No game matches “${term}”.`}
              </li>
            )}
            {options.map((o, i) => (
              <Fragment key={o.kind === 'game' ? o.deal.game.slug : o.kind === 'xbox' ? o.game.id : `steam-${o.hit.appId}`}>
                {i === firstXbox && (
                  <li className="r-group" role="presentation">
                    On Xbox
                  </li>
                )}
                {i === firstSteam && (
                  <li className="r-group" role="presentation">
                    On Steam, not tracked yet
                  </li>
                )}
                <li
                  id={`${id}-${i}`}
                  role="option"
                  aria-selected={i === active}
                  className="result"
                  onMouseEnter={() => setActive(i)}
                  onMouseDown={(e) => {
                    e.preventDefault();
                    choose(o);
                  }}
                >
                  {o.kind === 'game' ? (
                    <>
                      {o.deal.game.image ? <img src={o.deal.game.image} alt="" width={64} height={30} /> : <span style={{ width: 64 }} />}
                      <span className="r-title">{o.deal.game.title}</span>
                      <span className="price">{priceLabel(o.deal.best)}</span>
                      <span className="faint small">
                        <StoreName store={o.deal.best.store} />
                      </span>
                    </>
                  ) : o.kind === 'xbox' ? (
                    <>
                      {cover(o.game.id) ? <img src={cover(o.game.id)!} alt="" width={64} height={30} /> : <span style={{ width: 64 }} />}
                      <span className="r-title">{o.game.title}</span>
                      <span className="price">{inr(o.game.price)}</span>
                      <span className="faint small">
                        <span className="store-name">
                          <StoreLogo store="xbox" />
                          <span>Xbox</span>
                        </span>
                      </span>
                    </>
                  ) : (
                    <>
                      {o.hit.image ? <img src={o.hit.image} alt="" width={64} height={30} /> : <span style={{ width: 64 }} />}
                      <span className="r-title">{o.hit.title}</span>
                      <span className="price">{inr(o.hit.price!)}</span>
                      <span className="r-track">{adding === o.hit.appId ? 'Adding…' : 'Track'}</span>
                    </>
                  )}
                </li>
              </Fragment>
            ))}
            {searchingSteam && options.length > 0 && (
              <li className="r-empty" role="presentation">
                Searching Steam…
              </li>
            )}
          </motion.ul>
        )}
      </AnimatePresence>
    </div>
  );
}

function DeleteAccountDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  const [busy, setBusy] = useState(false);
  const navigate = useNavigate();
  useEffect(() => {
    const d = ref.current;
    if (open && d && !d.open) d.showModal();
    if (!open && d?.open) d.close();
  }, [open]);
  return (
    <dialog ref={ref} className="dialog" aria-labelledby="del-h" onClose={onClose}>
      <div className="dialog-body">
        <h2 id="del-h">Delete your account?</h2>
        <p className="muted">
          Your wishlist, price alerts, reviews and comments are deleted, and we forget your name, picture and Google ID. Comments other people replied to stay as “Comment deleted” so
          their replies still make sense. This can’t be undone.
        </p>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 6 }}>
          <button
            type="button"
            className="btn btn-danger"
            disabled={busy}
            onClick={async () => {
              setBusy(true);
              try {
                await actions.deleteAccount();
                onClose();
                navigate('/');
                toast('Your account is deleted');
              } catch (e) {
                toast((e as Error).message);
              } finally {
                setBusy(false);
              }
            }}
          >
            {busy ? 'Deleting…' : 'Delete my account'}
          </button>
          <button type="button" className="btn" onClick={onClose}>
            Keep it
          </button>
        </div>
      </div>
    </dialog>
  );
}

function Account() {
  const user = useSaved((s) => s.user);
  const status = useSaved((s) => s.status);
  const moderator = useSaved((s) => s.moderator);
  const [open, setOpen] = useState(false);
  const [confirming, setConfirming] = useState(false);
  if (status === 'loading') return <span className="account-slot" aria-hidden />;
  if (!user) return <SignInButton />;
  return (
    <div className="account" onBlur={(e) => !e.currentTarget.contains(e.relatedTarget) && setOpen(false)}>
      <button type="button" className="avatar-btn" aria-expanded={open} aria-haspopup="menu" aria-label={`Account: ${user.name}`} onClick={() => setOpen((o) => !o)}>
        {user.avatar ? <img src={user.avatar} alt="" width={30} height={30} referrerPolicy="no-referrer" /> : <span className="avatar">{user.name.charAt(0)}</span>}
      </button>
      <AnimatePresence>
        {open && (
          <motion.div
            role="menu"
            className="menu"
            initial={{ opacity: 0, y: -6, scale: 0.97 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -4, transition: { duration: 0.12 } }}
            transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
          >
            <p className="menu-name">Signed in as {user.name}</p>
            {moderator && (
              <Link role="menuitem" to="/moderation" onClick={() => setOpen(false)}>
                <Flag size={15} aria-hidden /> Moderation
              </Link>
            )}
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                setOpen(false);
                actions.signOut();
              }}
            >
              <LogOut size={15} aria-hidden /> Sign out
            </button>
            <a role="menuitem" href="/api/me/export" download onClick={() => setOpen(false)}>
              <Download size={15} aria-hidden /> Download my data
            </a>
            <button
              type="button"
              role="menuitem"
              className="menu-danger"
              onClick={() => {
                setOpen(false);
                setConfirming(true);
              }}
            >
              <Trash2 size={15} aria-hidden /> Delete account
            </button>
          </motion.div>
        )}
      </AnimatePresence>
      <DeleteAccountDialog open={confirming} onClose={() => setConfirming(false)} />
    </div>
  );
}

export default function Shell({ children }: { children: ReactNode }) {
  const [hovered, setHovered] = useState<string | null>(null);
  const wishCount = useSaved((s) => Object.keys(s.wishlist).length);
  const { unread } = useAlerts();
  const now = useNow(60_000);
  const cat = useCatalog();
  const liveFree = cat.status === 'ready' ? splitGiveaways(cat.data.giveaways, now).live.length : 0;
  const location = useLocation();

  return (
    <div className="shell">
      <a href="#main" className="skip">Skip to content</a>
      <aside className="sidebar" aria-label="Main">
        <Link to="/" className="wordmark" aria-label="INRcade home">
          <Wordmark />
          <span translate="no">
            <b>INR</b>cade
          </span>
        </Link>
        <nav className="nav" onMouseLeave={() => setHovered(null)} onBlur={() => setHovered(null)}>
          <NavItem to="/" icon={<House size={17} />} label="Home" hovered={hovered} setHovered={setHovered} />
          <NavItem to="/deals" icon={<Tag size={17} />} label="Deals" hovered={hovered} setHovered={setHovered} />
          <NavItem to="/xbox" icon={<Gamepad2 size={17} />} label="Xbox games" hovered={hovered} setHovered={setHovered} />
          <NavItem to="/hot-deals" icon={<Flame size={17} />} label="Hot deals" hovered={hovered} setHovered={setHovered} />
          <NavItem to="/free" icon={<Gift size={17} />} label="Free games" count={liveFree} hovered={hovered} setHovered={setHovered} />
          <NavItem to="/genres" icon={<Shapes size={17} />} label="Genres" hovered={hovered} setHovered={setHovered} />
          <div className="nav-group">Yours</div>
          <NavItem to="/wishlist" icon={<Heart size={17} />} label="Wishlist" count={wishCount} hovered={hovered} setHovered={setHovered} />
          <NavItem to="/alerts" icon={<Bell size={17} />} label="Alerts" count={unread.length} hovered={hovered} setHovered={setHovered} />
        </nav>
        <p className="sidebar-foot">
          Free to use, no fees.{' '}
          <Link to="/terms" style={{ textDecoration: 'underline' }}>
            Terms
          </Link>{' '}
          ·{' '}
          <Link to="/privacy" style={{ textDecoration: 'underline' }}>
            Privacy
          </Link>
        </p>
      </aside>

      <header className="topbar">
        <Link to="/" className="topbar-mark" aria-label="INRcade home">
          <Wordmark size={28} />
        </Link>
        <SearchBox />
        <div className="region">
          <Link to="/alerts" className="bell" aria-label={unread.length ? `Alerts, ${unread.length} new` : 'Alerts'}>
            <Bell size={18} />
            <AnimatePresence>
              {unread.length > 0 && (
                <motion.span className="dot num" initial={{ scale: 0 }} animate={{ scale: 1 }} exit={{ scale: 0 }} transition={{ type: 'spring', stiffness: 500, damping: 20 }}>
                  {unread.length}
                </motion.span>
              )}
            </AnimatePresence>
          </Link>
          <span className="region-label">
            Region <strong>India · ₹ INR</strong>
          </span>
          <Account />
        </div>
      </header>

      <main id="main" className="main">
        <TermsNotice />
        {children}
        <footer className="site-foot">
          <span>INRcade is free. No fees, no commissions: you buy directly from the store at its price.</span>
          <nav aria-label="Legal">
            <Link to="/privacy">Privacy</Link>
            <Link to="/terms">Terms</Link>
            <Link to="/cookies">Cookies</Link>
            <a href={`mailto:${CONTACT_EMAIL}`}>Contact</a>
          </nav>
        </footer>
      </main>
      <SignInDialog />
      <CookieNotice />

      <nav className="tabbar" aria-label="Main">
        {[
          { to: '/', icon: <House size={20} />, label: 'Home' },
          { to: '/deals', icon: <Tag size={20} />, label: 'Deals' },
          { to: '/hot-deals', icon: <Flame size={20} />, label: 'Hot' },
          { to: '/free', icon: <Gift size={20} />, label: 'Free' },
          { to: '/wishlist', icon: <Heart size={20} />, label: 'Wishlist' },
          { to: '/alerts', icon: <Bell size={20} />, label: 'Alerts', dot: unread.length > 0 },
        ].map((t) => (
          <NavLink key={t.to} to={t.to} end={t.to === '/'} aria-current={location.pathname === t.to ? 'page' : undefined}>
            {t.icon}
            {t.label}
            {t.dot && <span className="dot" aria-label="new alerts" />}
          </NavLink>
        ))}
      </nav>
    </div>
  );
}
