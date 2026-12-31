import { useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { AnimatePresence, LayoutGroup, motion } from 'motion/react';
import type { SteamImport } from '../../shared/types';
import { parseSteamProfile, PROFILE_HELP } from '../../shared/steam';
import { api } from '../lib/api';
import { addGames, STORES, type CatalogData, type Deal } from '../lib/catalog';
import { DealRow } from '../components/DealRow';
import { inr, priceLabel } from '../lib/format';
import { actions, applyMe, requireSignIn, useSaved, type WishItem } from '../lib/store';
import { toast } from '../components/Toasts';
import { Cover, WishButton } from '../components/bits';
import { CatalogGate } from '../components/Gate';
import { SignInButton } from '../components/Shell';
import { StoreName } from '../components/StoreLogo';

type Show = 'all' | 'hit' | 'waiting';

function TargetInput({ slug, item }: { slug: string; item: WishItem }) {
  const [v, setV] = useState(item.target != null ? String(item.target) : '');
  const commit = () => {
    const n = Math.round(Number(v.replace(/[₹,\s]/g, '')));
    actions.setTarget(slug, v.trim() && Number.isFinite(n) && n > 0 ? n : null);
  };
  return (
    <div className="input-rupee">
      <span aria-hidden>₹</span>
      <input
        className="input num"
        inputMode="numeric"
        placeholder="e.g. 999…"
        aria-label="Alert me at this price"
        value={v}
        onChange={(e) => setV(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => e.key === 'Enter' && (e.currentTarget as HTMLInputElement).blur()}
      />
    </div>
  );
}

function Status({ deal, item }: { deal: Deal; item: WishItem }) {
  const best = deal.best.price;
  if (item.target == null) return <div className="status"><b>No price set</b><span className="faint">Add one to get an alert</span></div>;
  if (best <= item.target) {
    return (
      <div className="status">
        <b className="drop">At your price</b>
        <span className="muted">{priceLabel(deal.best)} on {STORES[deal.best.store].name}</span>
      </div>
    );
  }
  // How far the price has come from the regular price towards the target.
  const base = deal.game.base ?? deal.best.base;
  const progress = Math.max(0, Math.min(1, (base - best) / Math.max(1, base - item.target)));
  return (
    <div className="status">
      <b>Waiting</b>
      <span className="muted num">{inr(best - item.target)} above your price</span>
      <div className="gap-bar" aria-hidden>
        <motion.span initial={{ scaleX: 0 }} animate={{ scaleX: progress }} transition={{ duration: 0.8, ease: [0.16, 1, 0.3, 1] }} />
      </div>
    </div>
  );
}

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** What an import did, in a sentence or two. */
function importSummary(r: SteamImport) {
  const head = r.added
    ? `Added ${plural(r.added, 'game', 'games')} from Steam to your wishlist${r.newGames ? `, ${r.newGames} of them new to INRcade` : ''}.`
    : 'Everything on your Steam wishlist that we can price is already here.';
  const rest = [
    r.alreadyThere > 0 && `${r.alreadyThere} ${r.alreadyThere === 1 ? 'was' : 'were'} already on it`,
    r.notSold > 0 && `${r.notSold} ${r.notSold === 1 ? "isn't" : "aren't"} on sale in India yet`,
    r.notGames > 0 && `${r.notGames} ${r.notGames === 1 ? 'is' : 'are'} free to play, not a game, or gone from Steam`,
    r.later > 0 && `${r.later} more will come in if you import again in 10 minutes`,
    r.onSteam > r.considered && `we looked at the top ${r.considered.toLocaleString('en-IN')} of your ${r.onSteam.toLocaleString('en-IN')} by your Steam ranking`,
  ].filter(Boolean);
  return rest.length ? `${head} ${rest.join('; ')}.` : head;
}

function SteamImportCard({ spaced = true }: { spaced?: boolean }) {
  const [profile, setProfile] = useState('');
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<string | null>(null);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!profile.trim() || !requireSignIn('Sign in to import your Steam wishlist.')) return;
    if (!parseSteamProfile(profile)) {
      setDone(PROFILE_HELP);
      return;
    }
    setBusy(true);
    setDone(null);
    try {
      const r = await api<SteamImport>('/api/wishlist/import', { method: 'POST', body: { profile } });
      addGames(r.games);
      applyMe(r.me);
      setDone(importSummary(r));
      setProfile('');
    } catch (err) {
      toast((err as Error).message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <section className="card" aria-labelledby="steam-import-h" style={spaced ? { marginTop: 'var(--gap)' } : undefined}>
      <div className="card-head">
        <h2 id="steam-import-h">Import your Steam wishlist</h2>
      </div>
      <form className="import-form" onSubmit={submit}>
        <label className="visually-hidden" htmlFor="steam-profile">
          Steam profile link
        </label>
        <input
          id="steam-profile"
          className="input"
          placeholder="steamcommunity.com/id/yourname…"
          autoComplete="off"
          spellCheck={false}
          value={profile}
          onChange={(e) => setProfile(e.target.value)}
        />
        <button type="submit" className="btn btn-primary" disabled={busy || !profile.trim()}>
          {busy ? 'Importing…' : 'Import'}
        </button>
      </form>
      <p className="muted small" style={{ marginTop: 10 }} aria-live="polite">
        {done ?? 'Paste your Steam profile link. Your wishlist must be public: in Steam, Privacy Settings → Game details → Public. We add its games here with price alerts on, and never sign in to Steam.'}
      </p>
    </section>
  );
}

export default function Wishlist() {
  return <CatalogGate title="Wishlist">{(data) => <WishlistBody data={data} />}</CatalogGate>;
}

function WishlistBody({ data }: { data: CatalogData }) {
  const wishlist = useSaved((s) => s.wishlist);
  const user = useSaved((s) => s.user);
  const [show, setShow] = useState<Show>('all');
  const items = Object.entries(wishlist)
    .map(([slug, item]) => ({ slug, item, deal: data.bySlug.get(slug)! }))
    .filter((x) => x.deal)
    .sort((a, b) => b.item.addedAt.localeCompare(a.item.addedAt));
  const hit = (x: (typeof items)[number]) => x.item.target != null && x.deal.best.price <= x.item.target;
  const groups: Record<Show, typeof items> = { all: items, hit: items.filter(hit), waiting: items.filter((x) => !hit(x)) };
  const list = groups[show];

  return (
    <>
      <div className="title-row">
        <div>
          <h1>Wishlist</h1>
        </div>
      </div>

      {items.length === 0 ? (
        <div className="grid6">
          <section className="card span2 card-fill" style={{ alignSelf: 'start' }}>
            {user ? (
              <>
                <div className="empty" style={{ paddingTop: 0 }}>
                  <h2>Your wishlist is empty</h2>
                  <p>Tap the heart next to any game to track it, then set the price you would pay.</p>
                </div>
                <Link to="/deals" className="btn btn-primary" style={{ alignSelf: 'flex-start' }}>
                  Browse all deals
                </Link>
              </>
            ) : (
              <>
                <div className="empty" style={{ paddingTop: 0 }}>
                  <h2>Sign in to keep a wishlist</h2>
                  <p>Your wishlist and price alerts are saved to your account, so they follow you from phone to PC.</p>
                </div>
                <div style={{ alignSelf: 'flex-start' }}>
                  <SignInButton label="Sign in with Google" primary />
                </div>
              </>
            )}
          </section>
          <section className="card span4" aria-labelledby="start-h">
            <div className="card-head">
              <h2 id="start-h">{data.deals.some((d) => d.pct > 0) ? 'Big games on sale now' : 'Big games to watch'}</h2>
            </div>
            <ul className="rows">
              {[...data.deals]
                .filter((d) => (d.game.base ?? 0) >= 1500)
                .sort((a, b) => b.pct - a.pct || (b.game.base ?? 0) - (a.game.base ?? 0))
                .slice(0, 5)
                .map((d) => (
                  <DealRow key={d.game.slug} deal={d} />
                ))}
            </ul>
          </section>
          {user && (
            <div className="span6">
              <SteamImportCard spaced={false} />
            </div>
          )}
        </div>
      ) : (
        <>
          <LayoutGroup id="wish">
            <div className="counts" role="group" aria-label="Show" style={{ gridTemplateColumns: 'repeat(3, minmax(0, 1fr))' }}>
              {(
                [
                  ['all', 'Tracking'],
                  ['hit', 'At your price'],
                  ['waiting', 'Waiting'],
                ] as const
              ).map(([id, label]) => (
                <button key={id} type="button" className="count-card" aria-pressed={show === id} onClick={() => setShow(id)}>
                  {show === id && <motion.span layoutId="wish-sel" className="sel" transition={{ type: 'spring', stiffness: 500, damping: 38 }} />}
                  <span className="l">{label}</span>
                  <span className="v">{groups[id].length}</span>
                </button>
              ))}
            </div>
          </LayoutGroup>

          <section className="card" aria-label="Tracked games">
            {list.length === 0 ? (
              <div className="empty" style={{ paddingTop: 0 }}>
                <h3>{show === 'hit' ? 'Nothing at your price yet' : 'Nothing waiting'}</h3>
                <p>{show === 'hit' ? "We'll move games here the moment a store reaches your price." : 'Every tracked game is at or below your price.'}</p>
              </div>
            ) : (
              <ul>
                <AnimatePresence mode="popLayout" initial={false}>
                  {list.map(({ slug, item, deal }) => (
                    <motion.li
                      key={slug}
                      className="wish-row"
                      layout="position"
                      initial={{ opacity: 0, y: 12 }}
                      animate={{ opacity: 1, y: 0 }}
                      exit={{ opacity: 0, x: -24, transition: { duration: 0.2 } }}
                      transition={{ duration: 0.4, ease: [0.16, 1, 0.3, 1] }}
                    >
                      <Cover src={deal.game.image} />
                      <div style={{ minWidth: 0 }}>
                        <Link to={`/game/${slug}`} style={{ fontWeight: 500 }}>
                          {deal.game.title}
                        </Link>
                        <div className="faint small">{deal.low ? `Lowest recorded ${inr(deal.low.price)}` : deal.game.genres.join(' · ')}</div>
                      </div>
                      <div className="w-best">
                        <span className="price">{priceLabel(deal.best)}</span>
                        <div className="faint small">
                          <StoreName store={deal.best.store} />
                        </div>
                      </div>
                      <div className="w-target">
                        <TargetInput slug={slug} item={item} />
                      </div>
                      <div className="w-status">
                        <Status deal={deal} item={item} />
                      </div>
                      <WishButton game={deal.game} />
                    </motion.li>
                  ))}
                </AnimatePresence>
              </ul>
            )}
          </section>
          <SteamImportCard />
        </>
      )}
    </>
  );
}
