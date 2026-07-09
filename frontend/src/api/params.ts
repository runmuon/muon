import type { DateRange } from '@/lib/dateRange';
import { browserTimezone } from '@/lib/dateRange';
import type { Query } from './client';

/** Optional dimension filters shared by every analytics endpoint. */
export interface Filters {
  path?: string;
  referrer?: string;
  browser?: string;
  os?: string;
  device?: string;
  country?: string;
  event?: string;
  release?: string;
}

export const EMPTY_FILTERS: Filters = {};

export interface AnalyticsParams {
  range: DateRange;
  filters: Filters;
}

/** Build the query object (startAt/endAt/unit/timezone + filters) for an endpoint. */
export function analyticsQuery(p: AnalyticsParams, extra?: Query): Query {
  return {
    startAt: p.range.startAt,
    endAt: p.range.endAt,
    unit: p.range.unit,
    timezone: browserTimezone(),
    ...p.filters,
    ...extra,
  };
}

/** Stable key fragment for react-query caching. */
export function paramsKey(p: AnalyticsParams): unknown {
  return {
    s: p.range.startAt,
    e: p.range.endAt,
    u: p.range.unit,
    f: p.filters,
  };
}

/** Count active dimension filters. */
export function activeFilterCount(f: Filters): number {
  return Object.values(f).filter((v) => v != null && v !== '').length;
}
