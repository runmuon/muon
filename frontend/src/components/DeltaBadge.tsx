import { ArrowDownRight, ArrowUpRight, Minus } from 'lucide-react';
import { cn } from '@/lib/cn';
import { computeDelta, formatDeltaPercent, deltaTone } from '@/lib/format';

interface DeltaBadgeProps {
  current: number;
  previous: number;
  /** For metrics where "up" is bad (e.g. bounce rate), flip the coloring. */
  inverse?: boolean;
  size?: 'sm' | 'md';
  className?: string;
}

const toneClass = {
  positive: 'text-positive bg-positive/10',
  negative: 'text-negative bg-negative/10',
  neutral: 'text-fg-muted bg-surface-2',
} as const;

/** Signed percent change vs previous period, colored by whether it's good. */
export function DeltaBadge({ current, previous, inverse, size = 'md', className }: DeltaBadgeProps) {
  const delta = computeDelta(current, previous);
  const tone = deltaTone(delta, inverse);
  const label = formatDeltaPercent(delta);
  const Icon = delta.trend === 'up' ? ArrowUpRight : delta.trend === 'down' ? ArrowDownRight : Minus;

  return (
    <span
      className={cn(
        'inline-flex items-center gap-0.5 rounded-md font-medium tnum tabular-nums',
        size === 'sm' ? 'px-1.5 py-0.5 text-2xs' : 'px-2 py-1 text-xs',
        toneClass[tone],
        className,
      )}
      title={`${delta.absolute >= 0 ? '+' : ''}${delta.absolute} vs previous period`}
    >
      <Icon className={size === 'sm' ? 'h-3 w-3' : 'h-3.5 w-3.5'} aria-hidden />
      {label}
    </span>
  );
}
