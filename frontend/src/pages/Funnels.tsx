import { useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import { Filter, Plus, Target, Trash2 } from 'lucide-react';
import { useFunnels, useFunnelReport, useDeleteFunnel } from '@/api/hooks';
import { useAnalyticsParams } from '@/hooks/useAnalyticsParams';
import { PageHeader } from '@/components/PageHeader';
import { FunnelBuilderModal } from '@/components/FunnelBuilderModal';
import { FunnelChart } from '@/components/FunnelChart';
import { Card, CardHeader } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { Skeleton } from '@/components/ui/Skeleton';
import { EmptyState } from '@/components/ui/EmptyState';
import { ErrorState } from '@/components/ui/ErrorState';
import { Badge } from '@/components/ui/Badge';
import { cn } from '@/lib/cn';

export function FunnelsPage() {
  const { id } = useParams<{ id: string }>();
  const { params } = useAnalyticsParams();
  const [builderOpen, setBuilderOpen] = useState(false);
  const [selected, setSelected] = useState<string | undefined>();

  const funnels = useFunnels(id!);
  const del = useDeleteFunnel(id!);
  const report = useFunnelReport(id!, selected, params);

  const list = funnels.data ?? [];

  // Auto-select the first funnel once loaded.
  useEffect(() => {
    if (!selected && list.length > 0) setSelected(list[0].id);
    if (selected && list.length > 0 && !list.some((f) => f.id === selected)) {
      setSelected(list[0]?.id);
    }
  }, [list, selected]);

  const selectedFunnel = list.find((f) => f.id === selected);
  const steps = report.data?.steps ?? [];
  const overall = steps.length >= 2 ? steps[steps.length - 1].conversionRate : null;

  const handleDelete = async (fid: string) => {
    await del.mutateAsync(fid);
    if (selected === fid) setSelected(undefined);
  };

  return (
    <div className="space-y-5">
      <PageHeader
        title="Funnels"
        description="Measure step-by-step conversion through sequential journeys."
        action={
          <Button onClick={() => setBuilderOpen(true)}>
            <Plus className="h-4 w-4" /> New funnel
          </Button>
        }
      />

      {funnels.isLoading ? (
        <Skeleton className="h-64 w-full rounded-2xl" />
      ) : funnels.isError ? (
        <Card>
          <ErrorState onRetry={() => funnels.refetch()} />
        </Card>
      ) : list.length === 0 ? (
        <Card>
          <EmptyState
            icon={<Filter className="h-5 w-5" />}
            title="No funnels yet"
            description="Create a funnel to see where users drop off between steps."
            action={
              <Button className="mt-1" onClick={() => setBuilderOpen(true)}>
                <Plus className="h-4 w-4" /> Create funnel
              </Button>
            }
          />
        </Card>
      ) : (
        <div className="grid gap-4 lg:grid-cols-[18rem_1fr]">
          {/* Funnel list */}
          <Card className="h-fit">
            <CardHeader title="Your funnels" subtitle={`${list.length} total`} />
            <ul className="p-1.5">
              {list.map((f) => (
                <li key={f.id}>
                  <button
                    onClick={() => setSelected(f.id)}
                    className={cn(
                      'group flex w-full items-center justify-between gap-2 rounded-lg px-3 py-2.5 text-left transition-colors cursor-pointer',
                      f.id === selected ? 'bg-primary/10' : 'hover:bg-surface-2',
                    )}
                  >
                    <span className="min-w-0">
                      <span className={cn('block truncate text-sm font-medium', f.id === selected ? 'text-primary' : 'text-fg')}>
                        {f.name}
                      </span>
                      <span className="block text-2xs text-fg-subtle">
                        {new Date(f.createdAt).toLocaleDateString()}
                      </span>
                    </span>
                    <span
                      role="button"
                      tabIndex={0}
                      onClick={(e) => {
                        e.stopPropagation();
                        handleDelete(f.id);
                      }}
                      className="rounded-md p-1.5 text-fg-subtle opacity-0 transition-all hover:bg-negative/10 hover:text-negative group-hover:opacity-100 cursor-pointer"
                      aria-label={`Delete ${f.name}`}
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          </Card>

          {/* Report */}
          <Card className="p-4 sm:p-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-semibold text-fg">{selectedFunnel?.name ?? 'Funnel report'}</h3>
                <p className="mt-0.5 text-xs text-fg-muted">Conversion across the selected date range.</p>
              </div>
              {overall != null && (
                <Badge tone={overall >= 20 ? 'positive' : overall >= 5 ? 'warning' : 'negative'}>
                  <Target className="h-3 w-3" /> {overall.toFixed(1)}% overall conversion
                </Badge>
              )}
            </div>

            <div className="mt-4">
              {report.isLoading ? (
                <div className="space-y-2">
                  {Array.from({ length: 3 }).map((_, i) => (
                    <Skeleton key={i} className="h-16 w-full rounded-xl" />
                  ))}
                </div>
              ) : report.isError ? (
                <ErrorState onRetry={() => report.refetch()} />
              ) : steps.length === 0 ? (
                <EmptyState title="No data" description="No sessions matched this funnel in the selected period." />
              ) : (
                <FunnelChart steps={steps} />
              )}
            </div>
          </Card>
        </div>
      )}

      <FunnelBuilderModal
        projectId={id!}
        open={builderOpen}
        onClose={() => setBuilderOpen(false)}
        onCreated={(fid) => setSelected(fid)}
      />
    </div>
  );
}
