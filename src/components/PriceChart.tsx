import { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import type { Offer, PricePoint, StoreId } from '../../shared/types';
import { STORES } from '../lib/catalog';
import { api } from '../lib/api';
import { fmtDate, inr } from '../lib/format';

const W = 760;
const H = 250;
const PAD = { l: 58, r: 18, t: 22, b: 30 };
const DAY = 86400000;
const t = (iso: string) => new Date(iso + 'T00:00:00Z').getTime();

export type Range = 90 | 180 | 365;

const cache = new Map<string, Promise<PricePoint[]>>();

/** Price changes at every store that sells the game, fetched once per visit. */
export function useHistory(slug: string) {
  const [state, setState] = useState<{ slug: string; points: PricePoint[] | null; error: string | null }>({ slug, points: null, error: null });
  useEffect(() => {
    let live = true;
    if (!cache.has(slug)) cache.set(slug, api<PricePoint[]>(`/api/games/${slug}/history`));
    cache
      .get(slug)!
      .then((points) => live && setState({ slug, points, error: null }))
      .catch((e: Error) => {
        cache.delete(slug);
        if (live) setState({ slug, points: null, error: e.message });
      });
    return () => {
      live = false;
    };
  }, [slug]);
  return state.slug === slug ? state : { slug, points: null, error: null };
}

/** Each store keeps its colour wherever it is charted. */
export const STORE_COLOR: Record<StoreId, string> = {
  steam: 'var(--accent)',
  epic: '#7fb2ff',
  gog: '#c79bff',
  microsoft: '#5ed3c4',
};
const ORDER: StoreId[] = ['steam', 'epic', 'gog', 'microsoft'];

interface Series {
  store: StoreId;
  hist: { at: number; price: number }[];
  firstAt: number;
  priceAt: (ms: number) => number;
}

/**
 * The game's prices over time, one step line per store it is sold at: a price holds until the day it changes.
 * Each line ends at the price the site shows today, so a sale that lapsed while no one was looking still ends at the
 * regular price.
 */
export function PriceChart({
  points,
  offers,
  homeStore,
  base,
  range,
  trackedSince,
}: {
  points: PricePoint[];
  offers: Offer[];
  homeStore: StoreId;
  base: number;
  range: Range;
  trackedSince: string | null;
}) {
  const end = t(new Date().toISOString().slice(0, 10));
  const start = end - range * DAY;
  const [hover, setHover] = useState<{ x: number; date: number } | null>(null);
  const svg = useRef<SVGSVGElement>(null);

  const { series, low, paths, yTicks, xTicks, x, y, firstAt } = useMemo(() => {
    const series: Series[] = [];
    for (const store of ORDER) {
      const offer = offers.find((o) => o.store === store);
      if (!offer) continue; // not sold there any more, or no longer listed
      const hist = points.filter((p) => p.store === store).map((p) => ({ at: t(p.date), price: p.price }));
      if (hist.length === 0) continue;
      if (hist[hist.length - 1].price !== offer.price) {
        const last = hist[hist.length - 1];
        if (last.at >= end) last.price = offer.price;
        else hist.push({ at: end, price: offer.price });
      }
      const priceAt = (ms: number) => {
        let p = hist[0].price;
        for (const h of hist) if (h.at <= ms) p = h.price;
        return p;
      };
      series.push({ store, hist, firstAt: hist[0].at, priceAt });
    }
    // The home store's line is drawn last, on top.
    series.sort((a, b) => Number(a.store === homeStore) - Number(b.store === homeStore));

    const firstAt = Math.min(...series.map((s) => s.firstAt));
    const stepsOf = (s: Series) => {
      const from = Math.max(start, s.firstAt);
      return [{ at: from, price: s.priceAt(from) }, ...s.hist.filter((h) => h.at > from && h.at <= end)];
    };
    const all = series.flatMap((s) => stepsOf(s).map((st) => ({ ...st, store: s.store })));
    const top = Math.ceil((Math.max(base, ...all.map((s) => s.price)) * 1.12) / 500) * 500;
    const x = (ms: number) => PAD.l + ((ms - start) / (end - start)) * (W - PAD.l - PAD.r);
    const y = (p: number) => PAD.t + (1 - p / top) * (H - PAD.t - PAD.b);

    const paths = series.map((s) => {
      const steps = stepsOf(s);
      let d = `M${x(steps[0].at)},${y(steps[0].price)}`;
      for (let i = 1; i < steps.length; i++) d += ` H${x(steps[i].at)} V${y(steps[i].price)}`;
      d += ` H${x(end)}`;
      return { store: s.store, d };
    });

    const low = all.reduce((m, s) => (s.price < m.price ? s : m), all[0]);
    const yTicks = [0, top / 2, top];
    const xTicks: { at: number; label: string }[] = [];
    const m = new Date(start);
    m.setUTCDate(1);
    m.setUTCMonth(m.getUTCMonth() + 1);
    const every = range === 365 ? 2 : 1;
    let i = 0;
    while (m.getTime() < end) {
      if (i++ % every === 0) xTicks.push({ at: m.getTime(), label: m.toLocaleString('en-IN', { month: 'short', timeZone: 'UTC' }) });
      m.setUTCMonth(m.getUTCMonth() + 1);
    }
    return { series, low, paths, yTicks, xTicks, x, y, firstAt };
  }, [points, offers, homeStore, base, range, start, end]);

  if (series.length === 0) return <p className="muted">No prices recorded for this game yet.</p>;

  const trackedLater = firstAt > start;
  const name = (s: StoreId) => STORES[s].name;
  const describe = (s: Series) => {
    const from = Math.max(start, s.firstAt);
    const lowest = Math.min(s.priceAt(from), ...s.hist.filter((h) => h.at > from).map((h) => h.price));
    return { lowest, now: s.priceAt(end) };
  };
  const home = series.find((s) => s.store === homeStore) ?? series[series.length - 1];
  const others = series.filter((s) => s !== home);
  const period = trackedLater ? `since ${fmtDate(new Date(Math.max(start, home.firstAt)).toISOString())}` : `over the last ${range === 365 ? '12 months' : range === 180 ? '6 months' : '3 months'}`;
  const h = describe(home);
  const summary =
    `${name(home.store)} price ${period}: lowest ${inr(h.lowest)}, now ${inr(h.now)}, regular price ${inr(base)}.` +
    others.map((s) => ` ${name(s.store)}: lowest ${inr(describe(s).lowest)}, now ${inr(describe(s).now)}.`).join('');

  const onMove = (e: React.PointerEvent<SVGSVGElement>) => {
    const box = svg.current!.getBoundingClientRect();
    const sx = ((e.clientX - box.left) / box.width) * W;
    const clamped = Math.min(Math.max(sx, x(Math.max(start, firstAt))), W - PAD.r);
    const ms = start + ((clamped - PAD.l) / (W - PAD.l - PAD.r)) * (end - start);
    setHover({ x: clamped, date: ms });
  };
  const shown = hover ? series.filter((s) => s.firstAt <= hover.date) : [];

  return (
    <>
      <div className="chart-wrap">
        <svg ref={svg} viewBox={`0 0 ${W} ${H}`} role="img" aria-label={summary} onPointerMove={onMove} onPointerLeave={() => setHover(null)} style={{ touchAction: 'pan-y' }}>
          {trackedLater && (
            <g>
              <rect x={PAD.l} y={PAD.t} width={Math.max(x(firstAt) - PAD.l, 0)} height={H - PAD.t - PAD.b} fill="#ffffff" opacity={0.03} rx={3} />
              {x(firstAt) - PAD.l > 120 && (
                <text x={(PAD.l + x(firstAt)) / 2} y={PAD.t + (H - PAD.t - PAD.b) / 2} textAnchor="middle" fill="#949494" fontSize="12">
                  Before we tracked it
                </text>
              )}
            </g>
          )}
          {yTicks.map((v) => (
            <g key={v}>
              <line x1={PAD.l} x2={W - PAD.r} y1={y(v)} y2={y(v)} stroke="#1f1f1f" />
              <text x={PAD.l - 10} y={y(v) + 4} textAnchor="end" fill="#949494" fontSize="12" className="num">
                {inr(v)}
              </text>
            </g>
          ))}
          {xTicks.map((tk) => (
            <text key={tk.at} x={x(tk.at)} y={H - 8} textAnchor="middle" fill="#949494" fontSize="12">
              {tk.label}
            </text>
          ))}
          <line x1={PAD.l} x2={W - PAD.r} y1={y(base)} y2={y(base)} stroke="#6b6b6b" strokeDasharray="3 5" />

          {paths.map((p) => (
            <motion.path
              key={p.store + range}
              d={p.d}
              fill="none"
              stroke={STORE_COLOR[p.store]}
              strokeWidth={p.store === home.store ? 2.25 : 1.75}
              strokeOpacity={p.store === home.store ? 1 : 0.9}
              strokeLinejoin="round"
              initial={{ pathLength: 0 }}
              animate={{ pathLength: 1 }}
              transition={{ duration: 1.2, ease: [0.65, 0, 0.35, 1] }}
            />
          ))}

          {low.price < base && (
            <motion.g key={'low' + range} initial={{ opacity: 0, scale: 0.6 }} animate={{ opacity: 1, scale: 1 }} transition={{ delay: 0.9, duration: 0.4 }} style={{ transformOrigin: `${x(low.at)}px ${y(low.price)}px` }}>
              <circle cx={x(low.at)} cy={y(low.price)} r={4.5} fill={STORE_COLOR[low.store]} />
              <text x={Math.min(x(low.at) + 8, W - 110)} y={y(low.price) + 18} fill="#ffffff" fontSize="12" fontWeight={600} className="num">
                Lowest {inr(low.price)}
              </text>
            </motion.g>
          )}

          {series.map((s) => (
            <motion.circle
              key={'now' + s.store + range}
              cx={x(end)}
              cy={y(s.priceAt(end))}
              r={s.store === home.store ? 5 : 4}
              fill="var(--ground)"
              stroke={STORE_COLOR[s.store]}
              strokeWidth={2.25}
              initial={{ scale: 0 }}
              animate={{ scale: [0, 1.6, 1] }}
              transition={{ delay: 1.15, duration: 0.5 }}
              style={{ transformOrigin: `${x(end)}px ${y(s.priceAt(end))}px` }}
            />
          ))}

          <AnimatePresence>
            {hover && (
              <motion.g initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.12 }}>
                <line x1={hover.x} x2={hover.x} y1={PAD.t} y2={H - PAD.b} stroke="#ffffff" strokeOpacity={0.35} />
                {shown.map((s) => (
                  <circle key={s.store} cx={hover.x} cy={y(s.priceAt(hover.date))} r={4} fill={STORE_COLOR[s.store]} />
                ))}
              </motion.g>
            )}
          </AnimatePresence>
        </svg>
        {hover && shown.length > 0 && (
          <div className="chart-tip" style={{ left: `${(hover.x / W) * 100}%` }}>
            <span className="faint">{fmtDate(new Date(hover.date).toISOString())}</span>
            {[...shown].reverse().map((s) => (
              <span key={s.store} className="tip-row">
                <i style={{ background: STORE_COLOR[s.store] }} />
                {series.length > 1 && <span className="muted">{name(s.store)}</span>}
                <span className="price num">{inr(s.priceAt(hover.date))}</span>
              </span>
            ))}
          </div>
        )}
      </div>
      <div className="chart-legend" style={{ marginTop: 10 }}>
        {[...series].reverse().map((s) => (
          <span key={s.store}>
            <i style={{ background: STORE_COLOR[s.store] }} />
            {name(s.store)}
          </span>
        ))}
        <span>
          <i className="base" />
          Regular price {inr(base)}
        </span>
        {low.price < base && (
          <span>
            <i className="dot" style={{ background: STORE_COLOR[low.store] }} />
            Lowest in range
          </span>
        )}
        {trackedSince && <span className="faint">Tracking since {fmtDate(trackedSince)}</span>}
      </div>
    </>
  );
}

/** The shortest range that covers everything we have recorded, so a new game's chart isn't mostly empty. */
export function rangeFor(trackedSince: string | null): Range {
  const days = trackedSince ? (Date.now() - new Date(trackedSince).getTime()) / DAY : 0;
  return days <= 90 ? 90 : days <= 180 ? 180 : 365;
}
