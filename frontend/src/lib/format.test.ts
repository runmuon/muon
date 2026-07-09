import { describe, it, expect } from 'vitest';
import {
  formatNumber,
  formatPercent,
  formatDuration,
  computeDelta,
  formatDeltaPercent,
  deltaTone,
  bounceRate,
  avgVisitTime,
  truncateMiddle,
  timeAgo,
} from './format';

describe('formatNumber', () => {
  it('groups small numbers and compacts large ones', () => {
    expect(formatNumber(1234)).toBe('1,234');
    expect(formatNumber(12345)).toBe('12.3K');
    expect(formatNumber(2_400_000)).toBe('2.4M');
  });
  it('handles nullish/NaN', () => {
    expect(formatNumber(null)).toBe('—');
    expect(formatNumber(undefined)).toBe('—');
    expect(formatNumber(NaN)).toBe('—');
  });
});

describe('formatPercent', () => {
  it('renders a fraction as percent', () => {
    expect(formatPercent(0.423)).toBe('42.3%');
    expect(formatPercent(1)).toBe('100.0%');
    expect(formatPercent(null)).toBe('—');
  });
});

describe('formatDuration', () => {
  it('formats seconds compactly', () => {
    expect(formatDuration(45)).toBe('45s');
    expect(formatDuration(95)).toBe('1m 35s');
    expect(formatDuration(3720)).toBe('1h 2m');
    expect(formatDuration(0)).toBe('0s');
    expect(formatDuration(null)).toBe('0s');
  });
});

describe('computeDelta / formatDeltaPercent', () => {
  it('computes positive change', () => {
    const d = computeDelta(134, 100);
    expect(d.absolute).toBe(34);
    expect(d.ratio).toBeCloseTo(0.34);
    expect(d.trend).toBe('up');
    expect(formatDeltaPercent(d)).toBe('+34%');
  });
  it('computes negative change with minus glyph', () => {
    const d = computeDelta(88, 100);
    expect(d.trend).toBe('down');
    expect(formatDeltaPercent(d)).toBe('−12%');
  });
  it('flat when equal', () => {
    const d = computeDelta(50, 50);
    expect(d.trend).toBe('flat');
    expect(formatDeltaPercent(d)).toBe('0%');
  });
  it('treats growth from zero as New', () => {
    const d = computeDelta(10, 0);
    expect(d.ratio).toBeNull();
    expect(formatDeltaPercent(d)).toBe('New');
  });
  it('rounds large changes to whole percents', () => {
    expect(formatDeltaPercent(computeDelta(340, 100))).toBe('+240%');
  });
});

describe('deltaTone', () => {
  it('up is positive by default, negative when inverse (e.g. bounce rate)', () => {
    const up = computeDelta(120, 100);
    expect(deltaTone(up)).toBe('positive');
    expect(deltaTone(up, true)).toBe('negative');
  });
  it('flat is neutral', () => {
    expect(deltaTone(computeDelta(5, 5))).toBe('neutral');
  });
});

describe('derived stats', () => {
  it('bounceRate and avgVisitTime guard against zero visits', () => {
    expect(bounceRate(30, 100)).toBeCloseTo(0.3);
    expect(bounceRate(1, 0)).toBe(0);
    expect(avgVisitTime(600, 10)).toBe(60);
    expect(avgVisitTime(600, 0)).toBe(0);
  });
});

describe('truncateMiddle', () => {
  it('keeps short strings and ellipsizes long ones', () => {
    expect(truncateMiddle('/short', 48)).toBe('/short');
    const long = '/a/very/long/path/that/keeps/going/and/going/forever/x';
    const out = truncateMiddle(long, 20);
    expect(out).toContain('…');
    expect(out.length).toBeLessThanOrEqual(21);
  });
});

describe('timeAgo', () => {
  it('formats recent times', () => {
    const now = 1_000_000_000_000;
    expect(timeAgo(now - 5000, now)).toBe('5s ago');
    expect(timeAgo(now - 5 * 60_000, now)).toBe('5m ago');
    expect(timeAgo(now - 3 * 3600_000, now)).toBe('3h ago');
    expect(timeAgo(now - 2 * 86_400_000, now)).toBe('2d ago');
  });
});
