const rupees = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 0 });

/** ₹1,23,456 — Indian digit grouping. */
export const inr = (n: number) => rupees.format(n);

/** Discount as shown: computed from the two prices on screen so the figures always agree. */
export const discountPct = (price: number, base: number) => (base > 0 ? Math.round((1 - price / base) * 100) : 0);

const dateFmt = new Intl.DateTimeFormat('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
const shortDate = new Intl.DateTimeFormat('en-IN', { day: 'numeric', month: 'short' });
const istTime = new Intl.DateTimeFormat('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', timeZone: 'Asia/Kolkata' });

export const fmtDate = (iso: string) => dateFmt.format(new Date(iso.length === 10 ? iso + 'T00:00:00Z' : iso));
export const fmtShort = (iso: string) => shortDate.format(new Date(iso.length === 10 ? iso + 'T00:00:00Z' : iso));
export const fmtIST = (iso: string) => istTime.format(new Date(iso)) + ' IST';

/** "3d 4h", "5h 12m", "12m" — a duration until `iso`, or null once it has passed. */
export function timeLeft(iso: string, now = Date.now()) {
  const ms = new Date(iso).getTime() - now;
  if (ms <= 0) return null;
  const m = Math.floor(ms / 60000);
  const d = Math.floor(m / 1440);
  const h = Math.floor((m % 1440) / 60);
  const min = m % 60;
  if (d > 0) return `${d}d ${h}h`;
  if (h > 0) return `${h}h ${min}m`;
  return `${min}m`;
}

export const plural = (n: number, one: string, many = one + 's') => `${n} ${n === 1 ? one : many}`;

const dollars = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' });

/** $10.55, for stores that charge Indian buyers in US dollars. */
export const usd = (cents: number) => dollars.format(cents / 100);

/** "₹1,005" for rupee prices, "≈ ₹1,005" when converted from another currency. */
export const priceLabel = (o: { price: number; currency: string }) => (o.currency === 'INR' ? inr(o.price) : `≈ ${inr(o.price)}`);

export interface SteamVerdict {
  label: string; // Steam's own wording, e.g. "Very Positive"
  pct: number; // share of reviews recommending the game
  total: number;
  tone: 'pos' | 'mixed' | 'neg';
}

/** A Steam rating in Steam's words, using Steam's thresholds. Null under 10 reviews, where Steam gives no verdict. */
export function steamVerdict(r: { up: number; down: number } | null): SteamVerdict | null {
  const total = r ? r.up + r.down : 0;
  if (!r || total < 10) return null;
  const pct = Math.floor((r.up / total) * 100);
  const label =
    pct >= 80
      ? pct >= 95 && total >= 500
        ? 'Overwhelmingly Positive'
        : total >= 50
          ? 'Very Positive'
          : 'Positive'
      : pct >= 70
        ? 'Mostly Positive'
        : pct >= 40
          ? 'Mixed'
          : pct >= 20
            ? 'Mostly Negative'
            : total >= 500
              ? 'Overwhelmingly Negative'
              : total >= 50
                ? 'Very Negative'
                : 'Negative';
  return { label, pct, total, tone: pct >= 70 ? 'pos' : pct >= 40 ? 'mixed' : 'neg' };
}

const count = new Intl.NumberFormat('en-IN');

/** 12,34,567 — a count with Indian digit grouping. */
export const num = (n: number) => count.format(n);
