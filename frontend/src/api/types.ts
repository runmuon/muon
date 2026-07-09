/* API response types — mirrors the Rust backend contract (base path /api). */

export interface User {
  id: string;
  email: string;
  username: string;
  displayName?: string;
}

export interface AuthResponse {
  token: string;
  user: User;
}

export interface Website {
  id: string;
  name: string;
  domain: string | null;
  createdAt: string;
  kind: string;
  workspaceId: string;
  shareId: string | null;
}

export interface Paged<T> {
  data: T[];
  count: number;
  page: number;
  pageSize: number;
}

export interface Stats {
  pageviews: number;
  visitors: number;
  visits: number;
  bounces: number;
  totaltime: number;
}

export interface StatsWithComparison extends Stats {
  comparison: Stats;
}

export interface XY {
  x: string;
  y: number;
}

export interface Timeseries {
  pageviews: XY[];
  sessions: XY[];
}

export type MetricType =
  | 'url'
  | 'referrer'
  | 'browser'
  | 'os'
  | 'device'
  | 'country'
  | 'language'
  | 'title'
  | 'event'
  | 'release';

export interface EventRow {
  id: string;
  eventName: string | null;
  urlPath: string | null;
  browser: string | null;
  os: string | null;
  device: string | null;
  country: string | null;
  properties: Record<string, unknown>;
  createdAt: string;
}

export interface RecentError {
  errorType: string;
  message: string;
  count: number;
  lastSeen: string;
}

export interface Overview {
  stats: Stats;
  comparison: Stats;
  timeseries: Timeseries;
  pages: XY[];
  referrers: XY[];
  countries: XY[];
  browsers: XY[];
  devices: XY[];
  os: XY[];
  events: XY[];
  recentErrors: RecentError[];
}

export interface ErrorGroup {
  fingerprint: string;
  errorType: string;
  message: string;
  count: number;
  sessions: number;
  firstSeen: string;
  lastSeen: string;
}

export interface ErrorsResponse {
  data: ErrorGroup[];
  count: number;
  browsers: XY[];
  os: XY[];
  releases: XY[];
  pages: XY[];
}

export interface ErrorInsight {
  kind: string;
  severity: 'high' | 'medium' | 'info';
  message: string;
  release?: string;
  previousRelease?: string;
  change?: number;
}

export interface Funnel {
  id: string;
  name: string;
  createdAt: string;
}

export type StepKind = 'pageview' | 'event';

export interface FunnelStep {
  order: number;
  name: string;
  kind: StepKind;
  matchValue: string;
}

export interface FunnelDetail {
  id: string;
  name: string;
  steps: FunnelStep[];
}

export interface FunnelReportStep extends FunnelStep {
  visitors: number;
  conversionRate: number;
}

export interface FunnelReport {
  steps: FunnelReportStep[];
}

export interface Goal {
  id: string;
  name: string;
  kind: StepKind;
  matchValue: string;
  completions: number;
}
