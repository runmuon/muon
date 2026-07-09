/* ---------------------------------------------------------------------------
   Formatting + delta helpers. Pure functions — unit tested.
--------------------------------------------------------------------------- */

const compact = new Intl.NumberFormat('en', { notation: 'compact', maximumFractionDigits: 1 });
const full = new Intl.NumberFormat('en');

/** Human number: 1234 -> "1,234", 12345 -> "12.3K", 2_400_000 -> "2.4M". */
export function formatNumber(n: number | null | undefined): string {
  if (n == null || Number.isNaN(n)) return '—';
  if (Math.abs(n) < 10000) return full.format(Math.round(n));
  return compact.format(n);
}

/** Always-grouped integer, e.g. exact counts in tables/tooltips. */
export function formatFull(n: number | null | undefined): string {
  if (n == null || Number.isNaN(n)) return '—';
  return full.format(Math.round(n));
}

/** Percentage with one decimal when small, e.g. 0.423 -> "42.3%". */
export function formatPercent(ratio: number | null | undefined, digits = 1): string {
  if (ratio == null || Number.isNaN(ratio)) return '—';
  return `${(ratio * 100).toFixed(digits)}%`;
}

/** Seconds -> compact duration, e.g. 95 -> "1m 35s", 3720 -> "1h 2m". */
export function formatDuration(seconds: number | null | undefined): string {
  if (seconds == null || Number.isNaN(seconds) || seconds <= 0) return '0s';
  const s = Math.round(seconds);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  if (h > 0) return `${h}h ${m}m`;
  if (m > 0) return `${m}m ${sec}s`;
  return `${sec}s`;
}

export type Trend = 'up' | 'down' | 'flat';

export interface Delta {
  /** Absolute change: current - previous. */
  absolute: number;
  /** Fractional change vs previous (0.34 == +34%). null when previous is 0. */
  ratio: number | null;
  trend: Trend;
}

/** Compute the change of a metric vs its previous-period value. */
export function computeDelta(current: number, previous: number): Delta {
  const absolute = current - previous;
  let ratio: number | null;
  if (previous === 0) {
    ratio = current === 0 ? 0 : null; // null = "new" (was zero)
  } else {
    ratio = absolute / previous;
  }
  const trend: Trend = absolute > 0 ? 'up' : absolute < 0 ? 'down' : 'flat';
  return { absolute, ratio, trend };
}

/** Render a delta ratio as a signed percent label, e.g. "+34%", "−12%", "New". */
export function formatDeltaPercent(delta: Delta): string {
  if (delta.ratio === null) return delta.absolute > 0 ? 'New' : '—';
  if (delta.ratio === 0) return '0%';
  const pct = delta.ratio * 100;
  const sign = pct > 0 ? '+' : '−';
  const abs = Math.abs(pct);
  const shown = abs >= 100 ? Math.round(abs) : Math.round(abs * 10) / 10;
  return `${sign}${shown}%`;
}

/**
 * Whether an "up" trend is good. For most metrics more is better; for bounce
 * rate an increase is bad — callers pass `inverse` for those.
 */
export function deltaTone(delta: Delta, inverse = false): 'positive' | 'negative' | 'neutral' {
  if (delta.trend === 'flat') return 'neutral';
  const good = inverse ? delta.trend === 'down' : delta.trend === 'up';
  return good ? 'positive' : 'negative';
}

/** Bounce rate as a fraction from raw stats. */
export function bounceRate(bounces: number, visits: number): number {
  if (!visits) return 0;
  return bounces / visits;
}

/** Average visit time in seconds from totaltime + visit count. */
export function avgVisitTime(totaltime: number, visits: number): number {
  if (!visits) return 0;
  return totaltime / visits;
}

/** Truncate a URL/label to a readable middle-ellipsis form. */
export function truncateMiddle(text: string, max = 48): string {
  if (text.length <= max) return text;
  const half = Math.floor((max - 1) / 2);
  return `${text.slice(0, half)}…${text.slice(text.length - half)}`;
}

/** Relative "time ago" from an ISO date or Date. */
export function timeAgo(input: string | number | Date, now: number = Date.now()): string {
  const t = input instanceof Date ? input.getTime() : new Date(input).getTime();
  const diff = Math.max(0, now - t);
  const s = Math.floor(diff / 1000);
  if (s < 60) return `${s}s ago`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m}m ago`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h}h ago`;
  const d = Math.floor(h / 24);
  if (d < 30) return `${d}d ago`;
  const mo = Math.floor(d / 30);
  if (mo < 12) return `${mo}mo ago`;
  return `${Math.floor(mo / 12)}y ago`;
}
