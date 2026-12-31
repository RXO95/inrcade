import { useEffect, useRef, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { LayoutGroup, motion } from 'motion/react';
import { BellRing, ExternalLink, Share2 } from 'lucide-react';
import { gameTitle, xboxUrl } from '../../shared/pages';
import type { PricePoint } from '../../shared/types';
import { giveawayState, STORES, type CatalogData, type Game, type Offer, type StoreId } from '../lib/catalog';
import { discountPct, fmtDate, fmtIST, fmtShort, inr, priceLabel, timeLeft, usd } from '../lib/format';
import { actions, useSaved } from '../lib/store';
import { useNow } from '../lib/useNow';
import { Cover, FallingPrice, GAME_PASS_URL, SteamScore, UpvoteButton, WishButton, rise, stagger } from '../components/bits';
import { CatalogGate, useEntrance } from '../components/Gate';
import { PriceChart, rangeFor, useHistory, type Range } from '../components/PriceChart';
import { Comments, Reviews, useComments, useReviews } from '../components/Talk';
import { toast } from '../components/Toasts';
import { StoreLogo } from '../components/StoreLogo';
import { Gallery } from '../components/Gallery';
import NotFound from './NotFound';
import { GENRES, inGenre, tagKey } from '../../shared/genres';

type Tab = 'prices' | 'reviews' | 'comments';

/** The small line under a store's name: what it charges in, when a sale ends, how fresh the price is. */
function offerNote(o: Offer) {
  const parts: string[] = [];
  if (o.currency === 'USD' && o.priceMinor != null) parts.push(`Charged as ${usd(o.priceMinor)}`);
  else parts.push(STORES[o.store].kind);
  const left = o.endsAt ? timeLeft(o.endsAt) : null;
  if (left) parts.push(`sale ends in ${left}`);
  // Epic prices come from a rotating feed, so say when we last saw one that isn't from today.
  if (Date.now() - new Date(o.checkedAt).getTime() > 36 * 3600_000) parts.push(`price as of ${fmtShort(o.checkedAt)}`);
  return parts.join(' · ');
}

function missingNote(store: StoreId, game: Game) {
  if (store === 'gog' && !game.gogChecked) return 'Checking soon';
  if (store === 'microsoft' && !game.msChecked) return 'Checking soon';
  if (store === 'steam' && !game.steamChecked) return 'Checking soon';
  if (store === 'epic') return 'Not in Epic’s current list';
  return 'Not sold here';
}

/** The console price, apart from the PC stores: it never counts towards the best price, deals or alerts. */
function XboxOffer({ game }: { game: Game }) {
  const x = game.xbox;
  const off = x ? discountPct(x.price, x.base) : 0;
  const left = x?.endsAt ? timeLeft(x.endsAt) : null;
  const old = x && Date.now() - new Date(x.checkedAt).getTime() > 36 * 3600_000;
  return (
    <section className="console" aria-labelledby="console-h">
      <h3 id="console-h">On a console</h3>
      <ul className="offers">
        <li className={x ? 'offer' : 'offer missing'}>
          <div className="s-id">
            <StoreLogo store="xbox" />
            <div>
              <div className="s-name">Xbox</div>
              <div className="s-kind">
                {!x
                  ? 'Official store'
                  : [x.pc ? 'Also plays on PC with the same purchase' : 'Console version', left && `sale ends in ${left}`, old && `price as of ${fmtShort(x.checkedAt)}`]
                      .filter(Boolean)
                      .join(' · ')}
              </div>
            </div>
          </div>
          {x ? <span className="price">{inr(x.price)}</span> : <span className="faint">{game.xboxChecked ? 'Not found on Xbox' : 'Checking soon'}</span>}
          <span className="o-pct" style={{ textAlign: 'right' }}>{x && (off > 0 ? <span className="pill pill-pos num">−{off}%</span> : <span className="faint">—</span>)}</span>
          {x ? (
            <a className="btn btn-sm" href={xboxUrl(x.id)} target="_blank" rel="noopener noreferrer" aria-label="Buy on Xbox (opens in a new tab)">
              Buy <ExternalLink size={13} aria-hidden />
            </a>
          ) : (
            <span />
          )}
        </li>
      </ul>
    </section>
  );
}

/** The phone's share sheet where there is one (WhatsApp is a tap away); otherwise copy the link. */
async function share(title: string, price: number) {
  const url = location.origin + location.pathname;
  const text = `${title} is ${inr(price)} right now`;
  if (navigator.share) {
    try {
      await navigator.share({ title, text, url });
    } catch {
      // Closing the share sheet is not an error.
    }
    return;
  }
  try {
    await navigator.clipboard.writeText(`${text}: ${url}`);
    toast('Link copied');
  } catch {
    toast(url);
  }
}

function AlertCard({ slug, best, seen }: { slug: string; best: number; seen: PricePoint[] }) {
  const item = useSaved((s) => s.wishlist[slug]);
  const [value, setValue] = useState(String(item?.target ?? seen[0]?.price ?? best));
  const [touched, setTouched] = useState(false);
  const [error, setError] = useState('');
  const input = useRef<HTMLInputElement>(null);

  // History loads after the card: suggest the latest sale price, unless the visitor has typed or has a target.
  const suggestion = seen[0]?.price;
  useEffect(() => {
    if (!touched && item?.target == null && suggestion != null) setValue(String(suggestion));
  }, [suggestion]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const focus = () => input.current?.focus();
    window.addEventListener('focus-alert', focus);
    return () => window.removeEventListener('focus-alert', focus);
  }, []);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const n = Math.round(Number(value.replace(/[₹,\s]/g, '')));
    if (!Number.isFinite(n) || n <= 0) {
      setError('Enter a whole number, like 999.');
      return;
    }
    setError('');
    if (await actions.setTarget(slug, n)) {
      toast(n >= best ? `It's already ${inr(best)}. We'll flag it on your wishlist.` : `We'll tell you when it drops to ${inr(n)}`, { to: '/wishlist', label: 'Wishlist' });
    }
  };

  return (
    <motion.section className="card span2 card-fill" variants={rise} aria-labelledby="alert-h">
      <div className="card-head">
        <h2 id="alert-h">Price alert</h2>
      </div>
      <form onSubmit={submit} className="form-fill" noValidate>
        <div className="field">
          <label htmlFor="target">Tell me when it costs</label>
          <div className="input-rupee">
            <span aria-hidden>₹</span>
            <input
              ref={input}
              id="target"
              className="input num"
              inputMode="numeric"
              autoComplete="off"
              value={value}
              onChange={(e) => {
                setTouched(true);
                setValue(e.target.value);
              }}
              aria-describedby="target-hint target-err"
              aria-invalid={!!error}
            />
          </div>
          <span id="target-hint" className="hint">
            Alerts show on the bell and your Alerts page.
          </span>
          <span className="error" id="target-err" role="alert">
            {error}
          </span>
        </div>
        {seen.length > 0 && (
          <div className="field">
            <span className="label" id="past-l">
              Sale prices we’ve recorded
            </span>
            <div className="quick" role="group" aria-labelledby="past-l">
              {seen.map((p) => (
                <button key={p.date} type="button" className="quick-pick" aria-pressed={value === String(p.price)} onClick={() => {
                    setTouched(true);
                    setValue(String(p.price));
                  }}>
                  <span className="num">{inr(p.price)}</span>
                  <span className="faint">{fmtShort(p.date)}</span>
                </button>
              ))}
            </div>
          </div>
        )}
        {item?.target != null && (
          <p className="small muted">
            Alert on at {inr(item.target)}.{' '}
            {best <= item.target ? <span className="drop">It's there now: {inr(best)}.</span> : `${inr(best - item.target)} to go.`}
          </p>
        )}
        <button type="submit" className="btn btn-primary">
          <BellRing size={16} />
          {item?.target != null ? 'Update alert' : 'Set alert'}
        </button>
      </form>
    </motion.section>
  );
}

function GameBody({ data, slug }: { data: CatalogData; slug: string }) {
  const deal = data.bySlug.get(slug);
  const [params, setParams] = useSearchParams();
  const tab = (params.get('tab') as Tab) || 'prices';
  // The range opens on the shortest one that covers the game's whole history; a pick holds until another game opens.
  const [picked, setPicked] = useState<{ slug: string; range: Range } | null>(null);
  const range = picked?.slug === slug ? picked.range : rangeFor(deal?.game.trackedSince ?? null);
  const setRange = (r: Range) => setPicked({ slug, range: r });
  const reviews = useReviews(slug);
  const comments = useComments(slug);
  const history = useHistory(slug);
  const now = useNow(30_000);
  const entrance = useEntrance();

  useEffect(() => {
    if (deal) document.title = gameTitle(deal.game);
  }, [deal]);

  if (!deal) return <NotFound />;
  const { game, best, home, low, pct } = deal;
  const homeName = STORES[game.homeStore].name;
  const base = game.base ?? best.base;
  const giveaway = data.giveaways.find((g) => g.slug === slug && giveawayState(g, now) !== 'ended');
  const commentCount = comments.list?.reduce((n, c) => n + 1 + c.replies.length, 0) ?? null;
  // Recorded home-store prices below the regular price, newest first, as quick picks for the alert.
  const seen = (history.points ?? [])
    .filter((p) => p.store === game.homeStore && p.price < base)
    .reverse()
    .filter((p, i, a) => a.findIndex((q) => q.price === p.price) === i)
    .slice(0, 4);
  const trackedForYear = game.trackedSince && Date.now() - new Date(game.trackedSince).getTime() > 365 * 86400000;
  // Genre pages this game is on, in the order its Steam tags rank them; a few are enough.
  const own = [...game.tags, ...game.genres].map(tagKey);
  const rank = (g: (typeof GENRES)[number]) => Math.min(...g.tags.map((t) => own.indexOf(tagKey(t))).filter((i) => i >= 0));
  const genres = GENRES.filter((g) => inGenre(game, g))
    .sort((a, b) => rank(a) - rank(b))
    .slice(0, 4);

  const setTab = (t: Tab) => {
    const next = new URLSearchParams(params);
    if (t === 'prices') next.delete('tab');
    else next.set('tab', t);
    setParams(next, { replace: true });
  };

  return (
    <>
      <motion.section className="card object" initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.5, ease: [0.16, 1, 0.3, 1] }}>
        <motion.div initial={{ clipPath: 'inset(0 100% 0 0 round 14px)' }} animate={{ clipPath: 'inset(0 0% 0 0 round 14px)' }} transition={{ duration: 0.8, ease: [0.65, 0, 0.35, 1] }}>
          <Cover src={game.image} eager />
        </motion.div>
        <div style={{ minWidth: 0 }}>
          <h1>{game.title}</h1>
          <p className="meta">
            {[game.developer, game.year].filter(Boolean).join(' · ')}
            {genres.length > 0 ? (
              <>
                {(game.developer || game.year) && ' · '}
                {genres.map((g, i) => (
                  <span key={g.slug}>
                    {i > 0 && ', '}
                    <Link to={`/genre/${g.slug}`} className="genre-link">
                      {g.name}
                    </Link>
                  </span>
                ))}
              </>
            ) : (
              game.genres.length > 0 && `${game.developer || game.year ? ' · ' : ''}${game.genres.join(', ')}`
            )}
          </p>
          {(game.rating || game.gamePass) && (
            <p className="facts">
              <SteamScore rating={game.rating} />
              {game.gamePass && <span className="pill pill-neutral">Included with PC Game Pass</span>}
            </p>
          )}
          {giveaway && (
            <p style={{ marginTop: 8 }}>
              <span className="pill pill-pos">{giveawayState(giveaway, now) === 'live' ? 'Free to keep now' : 'Free soon'}</span>{' '}
              <span className="muted small">
                on {STORES[giveaway.store].name},{' '}
                {giveawayState(giveaway, now) === 'live' ? `until ${fmtIST(giveaway.endsAt)}` : `from ${fmtIST(giveaway.startsAt)}`}
              </span>
            </p>
          )}
        </div>
        <div className="actions">
          <WishButton game={game} withLabel />
          <UpvoteButton game={game} withLabel />
          <button
            type="button"
            className="btn"
            onClick={() => {
              setTab('prices');
              setTimeout(() => window.dispatchEvent(new Event('focus-alert')), 50);
            }}
          >
            <BellRing size={16} />
            Price alert
          </button>
          <button type="button" className="btn icon-btn" aria-label={`Share ${game.title}`} onClick={() => share(game.title, best.price)}>
            <Share2 size={16} aria-hidden />
          </button>
        </div>
      </motion.section>

      <LayoutGroup id="tabs">
        <div className="tabs" role="tablist" aria-label="Game sections">
          {(
            [
              ['prices', 'Prices', null],
              ['reviews', 'Reviews', reviews.list?.length ?? null],
              ['comments', 'Comments', commentCount],
            ] as const
          ).map(([id, label, n]) => (
            <button key={id} type="button" role="tab" id={`tab-${id}`} aria-selected={tab === id} aria-controls={`panel-${id}`} onClick={() => setTab(id)}>
              {label}
              {n != null && <span className="count num">{n}</span>}
              {tab === id && <motion.span layoutId="tab-line" className="tab-line" transition={{ type: 'spring', stiffness: 500, damping: 40 }} />}
            </button>
          ))}
        </div>
      </LayoutGroup>

      {tab === 'prices' && (
        <motion.div id="panel-prices" role="tabpanel" aria-labelledby="tab-prices" className="grid6" variants={stagger} initial={entrance} animate="show">
          <motion.div className="card span2 kpi" variants={rise}>
            <div className="l">Best price today</div>
            <div className="v">
              {best.currency === 'INR' ? <FallingPrice from={base} to={best.price} /> : <span>{priceLabel(best)}</span>}
            </div>
            <div className="s">
              on {STORES[best.store].name}
              {pct > 0 && <span className="drop"> · {inr(base - best.price)} off</span>}
            </div>
          </motion.div>
          <motion.div className="card span2 kpi" variants={rise}>
            <div className="l">{trackedForYear ? `Lowest on ${homeName}, last 12 months` : `Lowest ${homeName} price we’ve recorded`}</div>
            <div className="v">{low ? inr(low.price) : '—'}</div>
            <div className="s">
              {low && game.trackedSince
                ? low.price < base
                  ? `first seen ${fmtDate(low.date)}`
                  : `No discount since we started on ${fmtDate(game.trackedSince)}`
                : `No ${homeName} price yet`}
            </div>
          </motion.div>
          <motion.div className="card span2 kpi" variants={rise}>
            <div className="l">{homeName} today</div>
            <div className="v">{home ? inr(home.price) : '—'}</div>
            <div className="s">
              {!home ? (
                `Not sold on ${homeName}`
              ) : home.price < home.base ? (
                <>
                  <span className="was">{inr(home.base)}</span> · {home.endsAt ? `sale ends in ${timeLeft(home.endsAt) ?? 'under a minute'}` : 'on sale'}
                </>
              ) : (
                'Regular price'
              )}
            </div>
          </motion.div>

          <motion.section className="card span4 card-fill" variants={rise} aria-labelledby="buy-h">
            <div className="card-head">
              <h2 id="buy-h">Where to buy</h2>
            </div>
            <ul className="offers">
              {game.offers.map((o, i) => {
                const off = discountPct(o.price, base);
                return (
                  <li key={o.store} className={i === 0 ? 'offer best' : 'offer'}>
                    <div className="s-id">
                      <StoreLogo store={o.store} />
                      <div>
                        <div className="s-name">{STORES[o.store].name}</div>
                        <div className="s-kind">{offerNote(o)}</div>
                      </div>
                    </div>
                    <span className="price">{priceLabel(o)}</span>
                    <span className="o-pct" style={{ textAlign: 'right' }}>
                      {off > 0 ? <span className="pill pill-pos num">−{off}%</span> : <span className="faint">—</span>}
                    </span>
                    <a className="btn btn-sm" href={o.url} target="_blank" rel="noopener noreferrer" aria-label={`Buy on ${STORES[o.store].name} (opens in a new tab)`}>
                      Buy <ExternalLink size={13} aria-hidden />
                    </a>
                    {off > 0 && (
                      <motion.span
                        className="bar"
                        style={{ width: `${off}%` }}
                        initial={{ scaleX: 0 }}
                        whileInView={{ scaleX: 1 }}
                        viewport={{ once: true }}
                        transition={{ delay: 0.3 + i * 0.08, duration: 0.8, ease: [0.16, 1, 0.3, 1] }}
                      />
                    )}
                  </li>
                );
              })}
              {game.gamePass && (
                <li className="offer gp">
                  <div className="s-id">
                    <StoreLogo store="xbox" />
                    <div>
                      <div className="s-name">PC Game Pass</div>
                      <div className="s-kind">Play it with a subscription instead of buying</div>
                    </div>
                  </div>
                  <span className="price">Included</span>
                  <span className="o-pct" />
                  <a className="btn btn-sm" href={GAME_PASS_URL} target="_blank" rel="noopener noreferrer" aria-label="See PC Game Pass on Xbox (opens in a new tab)">
                    View <ExternalLink size={13} aria-hidden />
                  </a>
                </li>
              )}
              {(['steam', 'epic', 'gog', 'microsoft'] as StoreId[])
                .filter((id) => !game.offers.some((o) => o.store === id))
                .map((id) => (
                  <li key={id} className="offer missing">
                    <div className="s-id">
                      <StoreLogo store={id} />
                      <div>
                        <div className="s-name">{STORES[id].name}</div>
                        <div className="s-kind">{STORES[id].kind}</div>
                      </div>
                    </div>
                    <span className="faint">{missingNote(id, game)}</span>
                    <span className="o-pct" />
                    <span />
                  </li>
                ))}
            </ul>
            <p className="buy-foot">
              {!home || best.store === home.store ? (
                <>{homeName} is the cheapest store for PC today.</>
              ) : (
                <>
                  Buying on {STORES[best.store].name} instead of {homeName} saves about <span className="drop">{inr(home.price - best.price)}</span> today.
                  {best.currency === 'USD' && ' GOG charges in US dollars, so your bank may add a foreign-currency fee.'}
                </>
              )}{' '}
              You pay the store directly at the price shown there; INRcade adds nothing and takes no commission.
            </p>
            <XboxOffer game={game} />
          </motion.section>

          <AlertCard key={slug} slug={slug} best={best.price} seen={seen} />

          <Gallery from={`/api/games/${slug}/media`} title={game.title} />

          <motion.section className="card span6" variants={rise} aria-labelledby="hist-h">
            <div className="card-head" style={{ alignItems: 'center', flexWrap: 'wrap' }}>
              <h2 id="hist-h">Price history</h2>
              <LayoutGroup id="range">
                <div className="seg" role="group" aria-label="Time range">
                  {([90, 180, 365] as Range[]).map((r) => (
                    <button key={r} type="button" aria-pressed={range === r} onClick={() => setRange(r)}>
                      {range === r && <motion.span layoutId="seg-thumb" className="seg-thumb" transition={{ type: 'spring', stiffness: 500, damping: 40 }} />}
                      {r === 90 ? '3M' : r === 180 ? '6M' : '1Y'}
                    </button>
                  ))}
                </div>
              </LayoutGroup>
            </div>
            {history.points && history.points.length > 0 ? (
              <PriceChart points={history.points} offers={game.offers} homeStore={game.homeStore} base={home?.base ?? base} range={range} trackedSince={game.trackedSince} />
            ) : history.error ? (
              <p className="error">{history.error}</p>
            ) : history.points ? (
              <p className="muted">No prices recorded for this game yet.</p>
            ) : (
              <div className="sk" style={{ height: 250, borderRadius: 12 }} role="img" aria-label="Loading price history" />
            )}
          </motion.section>
        </motion.div>
      )}

      {tab === 'reviews' && (
        <div id="panel-reviews" role="tabpanel" aria-labelledby="tab-reviews">
          <Reviews slug={slug} title={game.title} />
        </div>
      )}
      {tab === 'comments' && (
        <div id="panel-comments" role="tabpanel" aria-labelledby="tab-comments">
          <Comments slug={slug} />
        </div>
      )}

      <p className="note">
        <Link to="/deals" style={{ textDecoration: 'underline' }}>
          Back to all deals
        </Link>
      </p>
    </>
  );
}

export default function GamePage() {
  const { slug = '' } = useParams();
  return <CatalogGate title="Game prices">{(data) => <GameBody key={slug} data={data} slug={slug} />}</CatalogGate>;
}
