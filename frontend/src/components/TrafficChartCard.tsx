import { useState, type ReactNode } from 'react';
import { Card } from './ui/Card';
import { Skeleton } from './ui/Skeleton';
import { EmptyState } from './ui/EmptyState';
import { ErrorState } from './ui/ErrorState';
import { TimeSeriesChart, type Series } from './charts/TimeSeriesChart';
import { useChartColors } from './charts/chartTheme';
import type { Timeseries } from '@/api/types';
import type { RangeUnit } from '@/lib/dateRange';
import { formatNumber } from '@/lib/format';
import { cn } from '@/lib/cn';

interface TrafficChartCardProps {
  title?: ReactNode;
  data: Timeseries | undefined;
  unit: RangeUnit;
  loading?: boolean;
  error?: boolean;
  onRetry?: () => void;
  height?: number;
  action?: ReactNode;
}

function sum(arr?: { y: number }[]): number {
  return (arr ?? []).reduce((a, b) => a + b.y, 0);
}

export function TrafficChartCard({
  title = 'Traffic',
  data,
  unit,
  loading,
  error,
  onRetry,
  height = 300,
  action,
}: TrafficChartCardProps) {
  const colors = useChartColors();
  const [visible, setVisible] = useState({ pageviews: true, sessions: true });

  const legend = [
    { key: 'pageviews' as const, name: 'Pageviews', color: colors.primary, total: sum(data?.pageviews) },
    { key: 'sessions' as const, name: 'Sessions', color: colors.secondary, total: sum(data?.sessions) },
  ];

  const series: Series[] = legend
    .filter((l) => visible[l.key])
    .map((l) => ({ key: l.key, name: l.name, data: data?.[l.key] ?? [], color: l.color }));

  const hasData = (data?.pageviews?.length ?? 0) > 0 || (data?.sessions?.length ?? 0) > 0;

  return (
    <Card className="p-4 sm:p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <h3 className="text-sm font-semibold text-fg">{title}</h3>
        <div className="flex items-center gap-2">
          {action}
          <div className="flex items-center gap-1.5">
            {legend.map((l) => (
              <button
                key={l.key}
                onClick={() => setVisible((v) => ({ ...v, [l.key]: !v[l.key] }))}
                className={cn(
                  'flex items-center gap-2 rounded-lg border px-2.5 py-1.5 text-left transition-colors cursor-pointer',
                  visible[l.key] ? 'border-border bg-surface-2/70' : 'border-transparent opacity-50 hover:opacity-80',
                )}
              >
                <span className="h-2.5 w-2.5 rounded-full" style={{ background: l.color }} aria-hidden />
                <span className="text-xs">
                  <span className="block font-semibold text-fg tnum tabular-nums leading-none">
                    {formatNumber(l.total)}
                  </span>
                  <span className="mt-0.5 block text-2xs text-fg-subtle">{l.name}</span>
                </span>
              </button>
            ))}
          </div>
        </div>
      </div>

      <div className="mt-4">
        {loading ? (
          <Skeleton className="w-full rounded-xl" style={{ height }} />
        ) : error ? (
          <ErrorState onRetry={onRetry} />
        ) : !hasData ? (
          <EmptyState
            title="No traffic in this period"
            description="Adjust the date range or install the tracker to start collecting data."
          />
        ) : (
          <TimeSeriesChart series={series} unit={unit} height={height} />
        )}
      </div>
    </Card>
  );
}
