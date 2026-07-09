import type { ReactNode } from 'react';
import { Card } from './ui/Card';
import { Skeleton } from './ui/Skeleton';
import { DeltaBadge } from './DeltaBadge';
import { Sparkline } from './charts/Sparkline';
import type { XY } from '@/api/types';
import { cn } from '@/lib/cn';

interface StatCardProps {
  label: string;
  value: string;
  current: number;
  previous: number;
  icon?: ReactNode;
  inverse?: boolean;
  spark?: XY[];
  sparkColor?: string;
  loading?: boolean;
  active?: boolean;
  onClick?: () => void;
}

/** A KPI tile: big value, delta vs previous period, optional sparkline. */
export function StatCard({
  label,
  value,
  current,
  previous,
  icon,
  inverse,
  spark,
  sparkColor,
  loading,
  active,
  onClick,
}: StatCardProps) {
  if (loading) {
    return (
      <Card className="p-4">
        <Skeleton className="h-4 w-20" />
        <Skeleton className="mt-3 h-8 w-24" />
        <Skeleton className="mt-3 h-4 w-16" />
      </Card>
    );
  }

  const interactive = !!onClick;

  return (
    <Card
      onClick={onClick}
      className={cn(
        'group relative overflow-hidden p-4 transition-all duration-200',
        interactive && 'cursor-pointer hover:-translate-y-0.5 hover:shadow-card-hover',
        active && 'ring-2 ring-primary/50',
      )}
    >
      <div className="flex items-center justify-between">
        <span className="text-xs font-medium text-fg-muted">{label}</span>
        {icon && <span className="text-fg-subtle">{icon}</span>}
      </div>

      <div className="mt-2 flex items-end justify-between gap-2">
        <div>
          <div className="text-2xl font-semibold leading-none text-fg tnum tabular-nums">{value}</div>
          <div className="mt-2">
            <DeltaBadge current={current} previous={previous} inverse={inverse} size="sm" />
          </div>
        </div>
        {spark && spark.length > 1 && (
          <div className="opacity-90 transition-opacity group-hover:opacity-100">
            <Sparkline data={spark} color={sparkColor ?? 'currentColor'} width={92} height={38} />
          </div>
        )}
      </div>
    </Card>
  );
}
