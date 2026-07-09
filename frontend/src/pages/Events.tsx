import { Fragment, useState } from 'react';
import { useParams } from 'react-router-dom';
import { ChevronRight, MousePointerClick } from 'lucide-react';
import { useEvents, useMetrics } from '@/api/hooks';
import { useAnalyticsParams } from '@/hooks/useAnalyticsParams';
import { PageHeader } from '@/components/PageHeader';
import { FilterBar } from '@/components/FilterBar';
import { Card, CardHeader } from '@/components/ui/Card';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Skeleton } from '@/components/ui/Skeleton';
import { EmptyState } from '@/components/ui/EmptyState';
import { ErrorState } from '@/components/ui/ErrorState';
import { HorizontalBarChart } from '@/components/charts/HorizontalBarChart';
import { countryFlag } from '@/lib/geo';
import { formatNumber, timeAgo } from '@/lib/format';
import { cn } from '@/lib/cn';

const PAGE_SIZE = 25;

export function EventsPage() {
  const { id } = useParams<{ id: string }>();
  const { params } = useAnalyticsParams();
  const [page, setPage] = useState(1);
  const [expanded, setExpanded] = useState<string | null>(null);

  const topEvents = useMetrics(id!, 'event', params, 12);
  const list = useEvents(id!, params, page, PAGE_SIZE);

  const rows = list.data?.data ?? [];
  const total = list.data?.count ?? 0;
  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));

  return (
    <div className="space-y-5">
      <PageHeader title="Events" description="Custom events and their properties." />
      <FilterBar />

      {/* Top events bar chart */}
      <Card className="p-4 sm:p-5">
        <CardHeader
          title="Top events"
          subtitle="Most frequent custom events in this period."
          icon={<MousePointerClick className="h-4 w-4" />}
          className="px-0 pt-0"
        />
        <div className="mt-4">
          {topEvents.isLoading ? (
            <Skeleton className="h-56 w-full rounded-xl" />
          ) : topEvents.isError ? (
            <ErrorState onRetry={() => topEvents.refetch()} />
          ) : (topEvents.data?.length ?? 0) === 0 ? (
            <EmptyState
              icon={<MousePointerClick className="h-5 w-5" />}
              title="No custom events yet"
              description="Track events with muon.track('checkout_started', { cartValue: 12800, currency: 'USD' })."
            />
          ) : (
            <HorizontalBarChart data={topEvents.data ?? []} max={12} />
          )}
        </div>
      </Card>

      {/* Raw events feed */}
      <Card>
        <CardHeader title="Event stream" subtitle={`${formatNumber(total)} events`} />
        <div className="mt-3 overflow-x-auto">
          <table className="w-full min-w-[640px] text-sm">
            <thead>
              <tr className="border-y border-border text-left text-2xs uppercase tracking-wide text-fg-subtle">
                <th className="w-8 px-4 py-2" />
                <th className="px-2 py-2 font-medium">Event</th>
                <th className="px-2 py-2 font-medium">Path</th>
                <th className="px-2 py-2 font-medium">Context</th>
                <th className="px-4 py-2 text-right font-medium">When</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {list.isLoading ? (
                Array.from({ length: 8 }).map((_, i) => (
                  <tr key={i}>
                    <td colSpan={5} className="px-4 py-2.5">
                      <Skeleton className="h-5 w-full" />
                    </td>
                  </tr>
                ))
              ) : list.isError ? (
                <tr>
                  <td colSpan={5}>
                    <ErrorState onRetry={() => list.refetch()} />
                  </td>
                </tr>
              ) : rows.length === 0 ? (
                <tr>
                  <td colSpan={5}>
                    <EmptyState compact title="No events" description="Nothing recorded in this period." />
                  </td>
                </tr>
              ) : (
                rows.map((ev) => {
                  const hasProps = ev.properties && Object.keys(ev.properties).length > 0;
                  const open = expanded === ev.id;
                  return (
                    <Fragment key={ev.id}>
                      <tr
                        className={cn('group transition-colors hover:bg-surface-2/60', hasProps && 'cursor-pointer')}
                        onClick={() => hasProps && setExpanded(open ? null : ev.id)}
                      >
                        <td className="px-4 py-2.5 align-top">
                          {hasProps && (
                            <ChevronRight
                              className={cn('h-4 w-4 text-fg-subtle transition-transform', open && 'rotate-90')}
                            />
                          )}
                        </td>
                        <td className="px-2 py-2.5 align-top">
                          <Badge tone="primary">{ev.eventName || 'event'}</Badge>
                        </td>
                        <td className="max-w-[220px] truncate px-2 py-2.5 align-top font-mono text-xs text-fg-muted">
                          {ev.urlPath || '—'}
                        </td>
                        <td className="px-2 py-2.5 align-top text-xs text-fg-muted">
                          <span className="inline-flex items-center gap-1.5">
                            {ev.country && <span aria-hidden>{countryFlag(ev.country)}</span>}
                            {[ev.browser, ev.os, ev.device].filter(Boolean).join(' · ') || '—'}
                          </span>
                        </td>
                        <td className="px-4 py-2.5 text-right align-top text-xs text-fg-subtle" title={new Date(ev.createdAt).toLocaleString()}>
                          {timeAgo(ev.createdAt)}
                        </td>
                      </tr>
                      {open && hasProps && (
                        <tr className="bg-surface-2/40">
                          <td />
                          <td colSpan={4} className="px-2 py-3">
                            <div className="rounded-lg border border-border bg-surface p-3">
                              <p className="mb-2 text-2xs font-medium uppercase tracking-wide text-fg-subtle">
                                Properties
                              </p>
                              <div className="grid gap-1.5 sm:grid-cols-2">
                                {Object.entries(ev.properties).map(([k, v]) => (
                                  <div key={k} className="flex items-center justify-between gap-3 rounded-md bg-surface-2/60 px-2.5 py-1.5">
                                    <span className="font-mono text-xs text-fg-muted">{k}</span>
                                    <span className="truncate font-mono text-xs font-medium text-fg" title={String(v)}>
                                      {typeof v === 'object' ? JSON.stringify(v) : String(v)}
                                    </span>
                                  </div>
                                ))}
                              </div>
                            </div>
                          </td>
                        </tr>
                      )}
                    </Fragment>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        {/* Pagination */}
        {total > PAGE_SIZE && (
          <div className="flex items-center justify-between border-t border-border px-4 py-3">
            <span className="text-xs text-fg-muted">
              Page {page} of {totalPages}
            </span>
            <div className="flex gap-2">
              <Button variant="secondary" size="sm" disabled={page <= 1} onClick={() => setPage((p) => p - 1)}>
                Previous
              </Button>
              <Button variant="secondary" size="sm" disabled={page >= totalPages} onClick={() => setPage((p) => p + 1)}>
                Next
              </Button>
            </div>
          </div>
        )}
      </Card>
    </div>
  );
}
