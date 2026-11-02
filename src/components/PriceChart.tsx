import { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import type { PricePoint } from '../../shared/types';
import { api } from '../lib/api';
import { fmtDate, inr } from '../lib/format';

const W = 760;
const H = 250;
const PAD = { l: 58, r: 18, t: 22, b: 30 };
const DAY = 86400000;
const t = (iso: string) => new Date(iso + 'T00:00:00Z').getTime();

export type Range = 90 | 180 | 365;

const cache = new Map<string, Promise<PricePoint[]>>();

/** Price changes at the game's home store, fetched once per visit. */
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

/** A store's price over time as a step line: the price holds until the day it changes. */
export function PriceChart({ points, base, range, store = 'Steam' }: { points: PricePoint[]; base: number; range: Range; store?: string }) {
  const end = t(new Date().toISOString().slice(0, 10));
  const start = end - range * DAY;
  const [hover, setHover] = useState<{ x: number; price: number; date: number } | null>(null);
  const svg = useRef<SVGSVGElement>(null);

  const { steps, low, path, yTicks, xTicks, x, y, priceAt, firstAt } = useMemo(() => {
    const hist = points.map((p) => ({ at: t(p.date), price: p.price }));
    const firstAt = hist[0].at;
    const priceAt = (ms: number) => {
      let p = hist[0].price;
      for (const h of hist) if (h.at <= ms) p = h.price;
      return p;
    };
    // The line starts where tracking started, if that is inside the range.
    const from = Math.max(start, firstAt);
    const steps = [{ at: from, price: priceAt(from) }, ...hist.filter((h) => h.at > from && h.at <= end)];
    const top = Math.ceil((Math.max(base, ...steps.map((s) => s.price)) * 1.12) / 500) * 500;
    const x = (ms: number) => PAD.l + ((ms - start) / (end - start)) * (W - PAD.l - PAD.r);
    const y = (p: number) => PAD.t + (1 - p / top) * (H - PAD.t - PAD.b);

    let d = `M${x(steps[0].at)},${y(steps[0].price)}`;
    for (let i = 1; i < steps.length; i++) d += ` H${x(steps[i].at)} V${y(steps[i].price)}`;
    d += ` H${x(end)}`;

    const low = steps.reduce((m, s) => (s.price < m.price ? s : m), steps[0]);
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
    return { steps, low, path: d, yTicks, xTicks, x, y, priceAt, firstAt };
  }, [points, base, range, start, end]);

  const current = steps[steps.length - 1].price;
  const trackedLater = firstAt > start;

  const onMove = (e: React.PointerEvent<SVGSVGElement>) => {
    const box = svg.current!.getBoundingClientRect();
    const sx = ((e.clientX - box.left) / box.width) * W;
    const clamped = Math.min(Math.max(sx, x(Math.max(start, firstAt))), W - PAD.r);
    const ms = start + ((clamped - PAD.l) / (W - PAD.l - PAD.r)) * (end - start);
    setHover({ x: clamped, price: priceAt(ms), date: ms });
  };

  const summary = `${store} price ${trackedLater ? `since ${fmtDate(new Date(firstAt).toISOString())}` : `over the last ${range === 365 ? '12 months' : range === 180 ? '6 months' : '3 months'}`}: lowest ${inr(low.price)}, now ${inr(current)}, regular price ${inr(base)}.`;

  return (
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

        <motion.path
          key={range}
          d={path}
          fill="none"
          stroke="var(--accent)"
          strokeWidth={2.25}
          strokeLinejoin="round"
          initial={{ pathLength: 0 }}
          animate={{ pathLength: 1 }}
          transition={{ duration: 1.2, ease: [0.65, 0, 0.35, 1] }}
        />

        {low.price < base && (
          <motion.g key={'low' + range} initial={{ opacity: 0, scale: 0.6 }} animate={{ opacity: 1, scale: 1 }} transition={{ delay: 0.9, duration: 0.4 }} style={{ transformOrigin: `${x(low.at)}px ${y(low.price)}px` }}>
            <circle cx={x(low.at)} cy={y(low.price)} r={4.5} fill="var(--accent)" />
            <text x={Math.min(x(low.at) + 8, W - 110)} y={y(low.price) + 18} fill="#ffffff" fontSize="12" fontWeight={600} className="num">
              Lowest {inr(low.price)}
            </text>
          </motion.g>
        )}

        <motion.circle
          key={'now' + range}
          cx={x(end)}
          cy={y(current)}
          r={5}
          fill="var(--ground)"
          stroke="var(--accent)"
          strokeWidth={2.25}
          initial={{ scale: 0 }}
          animate={{ scale: [0, 1.6, 1] }}
          transition={{ delay: 1.15, duration: 0.5 }}
          style={{ transformOrigin: `${x(end)}px ${y(current)}px` }}
        />

        <AnimatePresence>
          {hover && (
            <motion.g initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.12 }}>
              <line x1={hover.x} x2={hover.x} y1={PAD.t} y2={H - PAD.b} stroke="#ffffff" strokeOpacity={0.35} />
              <circle cx={hover.x} cy={y(hover.price)} r={4} fill="#ffffff" />
            </motion.g>
          )}
        </AnimatePresence>
      </svg>
      {hover && (
        <div className="chart-tip" style={{ left: `${(hover.x / W) * 100}%` }}>
          <span className="price">{inr(hover.price)}</span>
          <span className="faint">{fmtDate(new Date(hover.date).toISOString())}</span>
        </div>
      )}
    </div>
  );
}
