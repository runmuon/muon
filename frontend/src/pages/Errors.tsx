import { useParams } from 'react-router-dom';
import {
  AlertTriangle,
  Bug,
  Chrome,
  FileWarning,
  Layers,
  MonitorCog,
  Sparkles,
} from 'lucide-react';
import { useErrors, useErrorInsights, useErrorTimeseries } from '@/api/hooks';
import { useAnalyticsParams } from '@/hooks/useAnalyticsParams';
import { PageHeader } from '@/components/PageHeader';
import { FilterBar } from '@/components/FilterBar';
import { InsightCard } from '@/components/InsightCard';
import { BreakdownPanel } from '@/components/BreakdownPanel';
import { Card, CardHeader } from '@/components/ui/Card';
import { Badge } from '@/components/ui/Badge';
import { Skeleton } from '@/components/ui/Skeleton';
import { EmptyState } from '@/components/ui/EmptyState';
import { ErrorState } from '@/components/ui/ErrorState';
import { TimeSeriesChart } from '@/components/charts/TimeSeriesChart';
import { useChartColors } from '@/components/charts/chartTheme';
import { formatFull, formatNumber, timeAgo, truncateMiddle } from '@/lib/format';
import type { Filters } from '@/api/params';

export function ErrorsPage() {
  const { id } = useParams<{ id: string }>();
  const { params, filters, setFilter } = useAnalyticsParams();
  const colors = useChartColors();

  const insights = useErrorInsights(id!, params);
  const ts = useErrorTimeseries(id!, params);
  const errors = useErrors(id!, params);

  const groups = errors.data?.data ?? [];
  const total = errors.data?.count ?? 0;
  const affectedSessions = groups.reduce((a, g) => a + g.sessions, 0);
  const insightCards = insights.data?.insights ?? [];

  const filterProps = (key: keyof Filters) => ({
    onSelect: (v: string) => setFilter(key, v),
    activeValue: filters[key],
  });

  return (
    <div className="space-y-5">
      <PageHeader
        title="Errors"
        description="Browser JavaScript errors, grouped by fingerprint — Muon's built-in error analytics."
      />
      <FilterBar />

      {/* Insight cards */}
      {insights.isLoading ? (
        <div className="grid gap-3 sm:grid-cols-2">
          <Skeleton className="h-20 rounded-xl" />
          <Skeleton className="h-20 rounded-xl" />
        </div>
      ) : insightCards.length > 0 ? (
        <div className="grid gap-3 sm:grid-cols-2">
          {insightCards.map((ins, i) => (
            <InsightCard key={i} insight={ins} />
          ))}
        </div>
      ) : (
        !errors.isLoading &&
        groups.length > 0 && (
          <div className="flex items-center gap-3 rounded-xl border border-positive/25 bg-positive/[0.06] p-4">
            <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-positive/15 text-positive">
              <Sparkles className="h-[1.15rem] w-[1.15rem]" />
            </span>
            <p className="text-sm font-medium text-fg">No unusual error spikes detected this period.</p>
          </div>
        )
      )}

      {/* Error count timeseries + summary */}
      <div className="grid gap-4 lg:grid-cols-[1fr_16rem]">
        <Card className="p-4 sm:p-5">
          <CardHeader
            title="Errors over time"
            icon={<AlertTriangle className="h-4 w-4 text-warning" />}
            className="px-0 pt-0"
          />
          <div className="mt-4">
            {ts.isLoading ? (
              <Skeleton className="h-64 w-full rounded-xl" />
            ) : ts.isError ? (
              <ErrorState onRetry={() => ts.refetch()} />
            ) : (ts.data?.errors?.length ?? 0) === 0 ? (
              <EmptyState title="No errors" description="Nothing to plot in this period." />
            ) : (
              <TimeSeriesChart
                unit={params.range.unit}
                height={256}
                series={[
                  { key: 'errors', name: 'Errors', data: ts.data?.errors ?? [], color: colors.negative },
                ]}
              />
            )}
          </div>
        </Card>

        <div className="grid grid-cols-2 gap-4 lg:grid-cols-1">
          <SummaryTile
            icon={<Bug className="h-4 w-4" />}
            label="Total errors"
            value={formatNumber(total)}
            loading={errors.isLoading}
          />
          <SummaryTile
            icon={<Layers className="h-4 w-4" />}
            label="Unique issues"
            value={formatNumber(groups.length)}
            loading={errors.isLoading}
          />
          <SummaryTile
            icon={<MonitorCog className="h-4 w-4" />}
            label="Affected sessions"
            value={formatNumber(affectedSessions)}
            loading={errors.isLoading}
          />
        </div>
      </div>

      {/* Top errors table */}
      <Card>
        <CardHeader title="Top errors" subtitle="Grouped by message fingerprint" icon={<FileWarning className="h-4 w-4" />} />
        <div className="mt-3 overflow-x-auto">
          <table className="w-full min-w-[720px] text-sm">
            <thead>
              <tr className="border-y border-border text-left text-2xs uppercase tracking-wide text-fg-subtle">
                <th className="px-4 py-2 font-medium">Error</th>
                <th className="px-2 py-2 text-right font-medium">Events</th>
                <th className="px-2 py-2 text-right font-medium">Sessions</th>
                <th className="px-2 py-2 text-right font-medium">First seen</th>
                <th className="px-4 py-2 text-right font-medium">Last seen</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {errors.isLoading ? (
                Array.from({ length: 6 }).map((_, i) => (
                  <tr key={i}>
                    <td colSpan={5} className="px-4 py-3">
                      <Skeleton className="h-6 w-full" />
                    </td>
                  </tr>
                ))
              ) : errors.isError ? (
                <tr>
                  <td colSpan={5}>
                    <ErrorState onRetry={() => errors.refetch()} />
                  </td>
                </tr>
              ) : groups.length === 0 ? (
                <tr>
                  <td colSpan={5}>
                    <EmptyState
                      icon={<Sparkles className="h-5 w-5" />}
                      title="No errors recorded"
                      description={'Enable error tracking with data-track-errors="true" on the tracker snippet.'}
                    />
                  </td>
                </tr>
              ) : (
                groups.map((g) => (
                  <tr key={g.fingerprint} className="group transition-colors hover:bg-surface-2/60">
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-2">
                        <Badge tone="negative">{g.errorType}</Badge>
                      </div>
                      <p className="mt-1 max-w-[420px] truncate font-mono text-xs text-fg-muted" title={g.message}>
                        {truncateMiddle(g.message, 80)}
                      </p>
                    </td>
                    <td className="px-2 py-3 text-right font-semibold text-fg tnum" title={formatFull(g.count)}>
                      {formatNumber(g.count)}
                    </td>
                    <td className="px-2 py-3 text-right text-fg-muted tnum">{formatNumber(g.sessions)}</td>
                    <td className="px-2 py-3 text-right text-xs text-fg-subtle" title={new Date(g.firstSeen).toLocaleString()}>
                      {timeAgo(g.firstSeen)}
                    </td>
                    <td className="px-4 py-3 text-right text-xs text-fg-subtle" title={new Date(g.lastSeen).toLocaleString()}>
                      {timeAgo(g.lastSeen)}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </Card>

      {/* Breakdowns */}
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <BreakdownPanel
          title="By release"
          icon={<Layers className="h-4 w-4" />}
          valueLabel="Errors"
          rows={6}
          tabs={[{ key: 'rel', label: 'Release', data: errors.data?.releases, loading: errors.isLoading, ...filterProps('release') }]}
        />
        <BreakdownPanel
          title="By browser"
          icon={<Chrome className="h-4 w-4" />}
          valueLabel="Errors"
          rows={6}
          tabs={[{ key: 'br', label: 'Browser', data: errors.data?.browsers, loading: errors.isLoading, ...filterProps('browser') }]}
        />
        <BreakdownPanel
          title="By OS"
          icon={<MonitorCog className="h-4 w-4" />}
          valueLabel="Errors"
          rows={6}
          tabs={[{ key: 'os', label: 'OS', data: errors.data?.os, loading: errors.isLoading, ...filterProps('os') }]}
        />
        <BreakdownPanel
          title="By page"
          icon={<FileWarning className="h-4 w-4" />}
          valueLabel="Errors"
          rows={6}
          tabs={[{ key: 'pg', label: 'Page', data: errors.data?.pages, loading: errors.isLoading, kind: 'path', ...filterProps('path') }]}
        />
      </div>
    </div>
  );
}

function SummaryTile({
  icon,
  label,
  value,
  loading,
}: {
  icon: React.ReactNode;
  label: string;
  value: string;
  loading?: boolean;
}) {
  return (
    <Card className="flex items-center gap-3 p-4">
      <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-negative/10 text-negative">{icon}</span>
      <div>
        {loading ? (
          <Skeleton className="h-6 w-14" />
        ) : (
          <p className="text-xl font-semibold text-fg tnum tabular-nums leading-none">{value}</p>
        )}
        <p className="mt-1 text-xs text-fg-muted">{label}</p>
      </div>
    </Card>
  );
}
