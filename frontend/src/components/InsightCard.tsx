import { AlertOctagon, Info, TrendingUp } from 'lucide-react';
import type { ErrorInsight } from '@/api/types';
import { cn } from '@/lib/cn';

const CONFIG = {
  high: {
    icon: AlertOctagon,
    wrap: 'border-negative/30 bg-negative/[0.07]',
    iconWrap: 'bg-negative/15 text-negative',
    label: 'High severity',
    labelColor: 'text-negative',
  },
  medium: {
    icon: TrendingUp,
    wrap: 'border-warning/30 bg-warning/[0.07]',
    iconWrap: 'bg-warning/15 text-warning',
    label: 'Needs attention',
    labelColor: 'text-warning',
  },
  info: {
    icon: Info,
    wrap: 'border-primary/25 bg-primary/[0.06]',
    iconWrap: 'bg-primary/15 text-primary',
    label: 'Insight',
    labelColor: 'text-primary',
  },
} as const;

export function InsightCard({ insight }: { insight: ErrorInsight }) {
  const cfg = CONFIG[insight.severity] ?? CONFIG.info;
  const Icon = cfg.icon;
  return (
    <div className={cn('flex items-start gap-3 rounded-xl border p-4 animate-fade-in', cfg.wrap)}>
      <span className={cn('flex h-9 w-9 shrink-0 items-center justify-center rounded-lg', cfg.iconWrap)}>
        <Icon className="h-[1.15rem] w-[1.15rem]" />
      </span>
      <div className="min-w-0">
        <p className={cn('text-2xs font-semibold uppercase tracking-wide', cfg.labelColor)}>{cfg.label}</p>
        <p className="mt-0.5 text-sm font-medium text-fg">{insight.message}</p>
      </div>
    </div>
  );
}
