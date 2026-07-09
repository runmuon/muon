import { Link, useParams } from 'react-router-dom';
import {
  AlertTriangle,
  Clock,
  Eye,
  Globe2,
  MapPin,
  MonitorSmartphone,
  MousePointerClick,
  TrendingDown,
  Users,
} from 'lucide-react';
import { useOverview } from '@/api/hooks';
import { useAnalyticsParams } from '@/hooks/useAnalyticsParams';
import { StatCard } from '@/components/StatCard';
import { TrafficChartCard } from '@/components/TrafficChartCard';
import { BreakdownPanel } from '@/components/BreakdownPanel';
import { FilterBar } from '@/components/FilterBar';
import { Card } from '@/components/ui/Card';
import { EmptyState } from '@/components/ui/EmptyState';
import { Badge } from '@/components/ui/Badge';
import { useChartColors } from '@/components/charts/chartTheme';
import {
  avgVisitTime,
  bounceRate,
  formatDuration,
  formatNumber,
  formatPercent,
  timeAgo,
} from '@/lib/format';

export function OverviewPage() {
  const { id } = useParams<{ id: string }>();
  const { params, filters, setFilter } = useAnalyticsParams();
  const colors = useChartColors();
  const q = useOverview(id!, params);

  const s = q.data?.stats;
  const c = q.data?.comparison;
  const loading = q.isLoading;

  const pv = q.data?.timeseries.pageviews ?? [];
  const sess = q.data?.timeseries.sessions ?? [];

  const kpis = [
    {
      label: 'Visitors',
      value: formatNumber(s?.visitors ?? 0),
      current: s?.visitors ?? 0,
      previous: c?.visitors ?? 0,
      icon: <Users className="h-4 w-4" />,
      spark: sess,
      sparkColor: colors.secondary,
    },
    {
      label: 'Sessions',
      value: formatNumber(s?.visits ?? 0),
      current: s?.visits ?? 0,
      previous: c?.visits ?? 0,
      icon: <MonitorSmartphone className="h-4 w-4" />,
      spark: sess,
      sparkColor: colors.secondary,
    },
    {
      label: 'Pageviews',
      value: formatNumber(s?.pageviews ?? 0),
      current: s?.pageviews ?? 0,
      previous: c?.pageviews ?? 0,
      icon: <Eye className="h-4 w-4" />,
      spark: pv,
      sparkColor: colors.primary,
    },
    {
      label: 'Events',
      value: formatNumber(q.data?.events.reduce((a, b) => a + b.y, 0) ?? 0),
      current: q.data?.events.reduce((a, b) => a + b.y, 0) ?? 0,
      previous: 0,
      icon: <MousePointerClick className="h-4 w-4" />,
    },
    {
      label: 'Bounce rate',
      value: formatPercent(bounceRate(s?.bounces ?? 0, s?.visits ?? 0)),
      current: bounceRate(s?.bounces ?? 0, s?.visits ?? 0),
      previous: bounceRate(c?.bounces ?? 0, c?.visits ?? 0),
      icon: <TrendingDown className="h-4 w-4" />,
      inverse: true,
    },
    {
      label: 'Avg. visit time',
      value: formatDuration(avgVisitTime(s?.totaltime ?? 0, s?.visits ?? 0)),
      current: avgVisitTime(s?.totaltime ?? 0, s?.visits ?? 0),
      previous: avgVisitTime(c?.totaltime ?? 0, c?.visits ?? 0),
      icon: <Clock className="h-4 w-4" />,
    },
  ];

  const recentErrors = q.data?.recentErrors ?? [];

  return (
    <div className="space-y-5">
      <FilterBar />

      {/* KPI row */}
      <div className="grid grid-cols-2 gap-3 sm:gap-4 md:grid-cols-3 xl:grid-cols-6">
        {kpis.map((k) => (
          <StatCard key={k.label} loading={loading} {...k} />
        ))}
      </div>

      {/* Main chart */}
      <TrafficChartCard
        title="Traffic over time"
        data={q.data?.timeseries}
        unit={params.range.unit}
        loading={loading}
        error={q.isError}
        onRetry={() => q.refetch()}
        height={320}
      />

      {/* Breakdowns */}
      <div className="grid gap-4 lg:grid-cols-2 xl:grid-cols-3">
        <BreakdownPanel
          title="Top pages"
          icon={<Eye className="h-4 w-4" />}
          valueLabel="Views"
          tabs={[
            {
              key: 'pages',
              label: 'Page',
              data: q.data?.pages,
              loading,
              kind: 'path',
              onSelect: (v) => setFilter('path', v),
              activeValue: filters.path,
            },
          ]}
        />
        <BreakdownPanel
          title="Referrers"
          icon={<Globe2 className="h-4 w-4" />}
          valueLabel="Views"
          tabs={[
            {
              key: 'referrers',
              label: 'Source',
              data: q.data?.referrers,
              loading,
              kind: 'referrer',
              onSelect: (v) => setFilter('referrer', v),
              activeValue: filters.referrer,
            },
          ]}
        />
        <BreakdownPanel
          title="Countries"
          icon={<MapPin className="h-4 w-4" />}
          valueLabel="Views"
          tabs={[
            {
              key: 'countries',
              label: 'Country',
              data: q.data?.countries,
              loading,
              kind: 'country',
              onSelect: (v) => setFilter('country', v),
              activeValue: filters.country,
            },
          ]}
        />
        <BreakdownPanel
          title="Devices & tech"
          icon={<MonitorSmartphone className="h-4 w-4" />}
          valueLabel="Views"
          tabs={[
            {
              key: 'browsers',
              label: 'Browser',
              data: q.data?.browsers,
              loading,
              onSelect: (v) => setFilter('browser', v),
              activeValue: filters.browser,
            },
            {
              key: 'os',
              label: 'OS',
              data: q.data?.os,
              loading,
              onSelect: (v) => setFilter('os', v),
              activeValue: filters.os,
            },
            {
              key: 'devices',
              label: 'Device',
              data: q.data?.devices,
              loading,
              onSelect: (v) => setFilter('device', v),
              activeValue: filters.device,
            },
          ]}
        />
        <BreakdownPanel
          title="Top events"
          icon={<MousePointerClick className="h-4 w-4" />}
          valueLabel="Count"
          tabs={[
            {
              key: 'events',
              label: 'Event',
              data: q.data?.events,
              loading,
              onSelect: (v) => setFilter('event', v),
              activeValue: filters.event,
            },
          ]}
        />

        {/* Recent errors panel */}
        <Card className="flex flex-col">
          <div className="flex items-center justify-between px-4 pt-3.5">
            <div className="flex items-center gap-2 text-sm font-semibold text-fg">
              <AlertTriangle className="h-4 w-4 text-warning" />
              Recent errors
            </div>
            <Link
              to={`/websites/${id}/errors`}
              className="text-xs font-medium text-primary hover:underline"
            >
              View all
            </Link>
          </div>
          <div className="flex-1 px-2 pb-2 pt-2">
            {loading ? (
              <div className="space-y-2 px-2 py-1">
                {Array.from({ length: 3 }).map((_, i) => (
                  <div key={i} className="skeleton h-10 w-full rounded-lg" />
                ))}
              </div>
            ) : recentErrors.length === 0 ? (
              <EmptyState compact title="No errors" description="No browser errors in this period. 🎉" />
            ) : (
              <ul className="space-y-0.5">
                {recentErrors.map((e, i) => (
                  <li
                    key={`${e.message}-${i}`}
                    className="flex items-start justify-between gap-3 rounded-lg px-2.5 py-2 hover:bg-surface-2"
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <Badge tone="negative">{e.errorType}</Badge>
                        <span className="text-2xs text-fg-subtle">{timeAgo(e.lastSeen)}</span>
                      </div>
                      <p className="mt-1 truncate font-mono text-xs text-fg-muted" title={e.message}>
                        {e.message}
                      </p>
                    </div>
                    <span className="shrink-0 text-sm font-semibold text-fg tnum">{formatNumber(e.count)}</span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </Card>
      </div>
    </div>
  );
}
