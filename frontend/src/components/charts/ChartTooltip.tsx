import type { TooltipProps } from 'recharts';
import { formatFull } from '@/lib/format';

interface Extra {
  labelFormatter?: (label: string) => string;
}

/** Shared styled tooltip for Recharts line/area/bar charts. */
export function ChartTooltip({
  active,
  payload,
  label,
  labelFormatter,
}: TooltipProps<number, string> & Extra) {
  if (!active || !payload || payload.length === 0) return null;
  return (
    <div className="rounded-lg border border-border bg-surface/95 px-3 py-2 shadow-pop backdrop-blur">
      <div className="mb-1 text-2xs font-medium uppercase tracking-wide text-fg-subtle">
        {labelFormatter ? labelFormatter(String(label)) : label}
      </div>
      <div className="space-y-1">
        {payload.map((entry) => (
          <div key={entry.name} className="flex items-center gap-2 text-xs">
            <span
              className="h-2 w-2 shrink-0 rounded-full"
              style={{ background: entry.color }}
              aria-hidden
            />
            <span className="text-fg-muted">{entry.name}</span>
            <span className="ml-auto font-semibold text-fg tnum tabular-nums">
              {formatFull(entry.value as number)}
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}
