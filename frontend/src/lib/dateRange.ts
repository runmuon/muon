/* ---------------------------------------------------------------------------
   Date-range presets that drive startAt/endAt (epoch ms) + chart bucket unit.
--------------------------------------------------------------------------- */

export type RangeUnit = 'hour' | 'day' | 'month';

export type PresetKey = 'today' | '24h' | '7d' | '30d' | '90d' | 'custom';

export interface DateRange {
  key: PresetKey;
  label: string;
  startAt: number;
  endAt: number;
  unit: RangeUnit;
}

const HOUR = 3600_000;
const DAY = 24 * HOUR;

export const PRESETS: { key: Exclude<PresetKey, 'custom'>; label: string }[] = [
  { key: 'today', label: 'Today' },
  { key: '24h', label: 'Last 24h' },
  { key: '7d', label: 'Last 7 days' },
  { key: '30d', label: 'Last 30 days' },
  { key: '90d', label: 'Last 90 days' },
];

/** Pick a sensible bucket unit for a span so charts stay readable. */
export function unitForSpan(spanMs: number): RangeUnit {
  if (spanMs <= 2 * DAY) return 'hour';
  if (spanMs <= 120 * DAY) return 'day';
  return 'month';
}

export function presetRange(key: Exclude<PresetKey, 'custom'>, now: number = Date.now()): DateRange {
  const label = PRESETS.find((p) => p.key === key)?.label ?? key;
  let startAt: number;
  const endAt = now;
  switch (key) {
    case 'today': {
      const d = new Date(now);
      d.setHours(0, 0, 0, 0);
      startAt = d.getTime();
      break;
    }
    case '24h':
      startAt = now - DAY;
      break;
    case '7d':
      startAt = now - 7 * DAY;
      break;
    case '30d':
      startAt = now - 30 * DAY;
      break;
    case '90d':
      startAt = now - 90 * DAY;
      break;
  }
  return { key, label, startAt, endAt, unit: unitForSpan(endAt - startAt) };
}

export function customRange(startAt: number, endAt: number): DateRange {
  const s = Math.min(startAt, endAt);
  const e = Math.max(startAt, endAt);
  return { key: 'custom', label: 'Custom', startAt: s, endAt: e, unit: unitForSpan(e - s) };
}

export const DEFAULT_RANGE: Exclude<PresetKey, 'custom'> = '7d';

/** IANA timezone of the current browser, defaulting to UTC. */
export function browserTimezone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
  } catch {
    return 'UTC';
  }
}

/** Format a bucket x-value (ISO-ish string) for a chart axis given the unit. */
export function formatBucketLabel(x: string, unit: RangeUnit): string {
  const d = new Date(x.length <= 10 ? `${x}T00:00:00` : x);
  if (Number.isNaN(d.getTime())) return x;
  if (unit === 'hour') return d.toLocaleTimeString('en', { hour: 'numeric' });
  if (unit === 'month') return d.toLocaleDateString('en', { month: 'short', year: '2-digit' });
  return d.toLocaleDateString('en', { month: 'short', day: 'numeric' });
}

export function formatBucketTooltip(x: string, unit: RangeUnit): string {
  const d = new Date(x.length <= 10 ? `${x}T00:00:00` : x);
  if (Number.isNaN(d.getTime())) return x;
  if (unit === 'hour')
    return d.toLocaleString('en', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
  if (unit === 'month') return d.toLocaleDateString('en', { month: 'long', year: 'numeric' });
  return d.toLocaleDateString('en', { weekday: 'short', month: 'short', day: 'numeric' });
}

/** Convert an <input type="date"> value (yyyy-mm-dd) to epoch ms (local). */
export function dateInputToMs(value: string, endOfDay = false): number {
  const [y, m, d] = value.split('-').map(Number);
  const date = new Date(y, (m || 1) - 1, d || 1);
  if (endOfDay) date.setHours(23, 59, 59, 999);
  return date.getTime();
}

export function msToDateInput(ms: number): string {
  const d = new Date(ms);
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}
