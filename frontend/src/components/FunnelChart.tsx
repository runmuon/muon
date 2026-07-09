import { ArrowDown } from 'lucide-react';
import type { FunnelReportStep } from '@/api/types';
import { formatFull, formatNumber } from '@/lib/format';
import { cn } from '@/lib/cn';

/** Vertical funnel: each step as a proportional bar with step-to-step drop-off. */
export function FunnelChart({ steps }: { steps: FunnelReportStep[] }) {
  if (steps.length === 0) return null;
  const first = steps[0]?.visitors || 1;

  return (
    <div className="space-y-1">
      {steps.map((step, i) => {
        const widthPct = Math.max((step.visitors / first) * 100, 1.5);
        const prev = i > 0 ? steps[i - 1].visitors : step.visitors;
        const stepDrop = prev > 0 ? ((prev - step.visitors) / prev) * 100 : 0;
        const dropped = prev - step.visitors;

        return (
          <div key={step.order}>
            {i > 0 && (
              <div className="flex items-center gap-2 py-1.5 pl-3 text-2xs text-fg-subtle">
                <ArrowDown className="h-3 w-3" />
                {stepDrop > 0 ? (
                  <span>
                    <span className="font-medium text-negative">{stepDrop.toFixed(1)}% drop-off</span>
                    <span className="text-fg-subtle"> · {formatFull(dropped)} lost</span>
                  </span>
                ) : (
                  <span className="text-positive">No drop-off</span>
                )}
              </div>
            )}
            <div className="group relative overflow-hidden rounded-xl border border-border bg-surface-2/40">
              <div
                className={cn(
                  'absolute inset-y-0 left-0 bg-gradient-to-r from-primary/25 to-primary/10 transition-all duration-700',
                )}
                style={{ width: `${widthPct}%` }}
                aria-hidden
              />
              <div className="relative flex items-center justify-between gap-4 px-4 py-3">
                <div className="flex min-w-0 items-center gap-3">
                  <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-primary text-2xs font-bold text-primary-fg">
                    {i + 1}
                  </span>
                  <div className="min-w-0">
                    <p className="truncate text-sm font-medium text-fg">{step.name}</p>
                    <p className="truncate text-2xs text-fg-subtle">
                      {step.kind === 'pageview' ? 'Page' : 'Event'} · {step.matchValue}
                    </p>
                  </div>
                </div>
                <div className="shrink-0 text-right">
                  <p className="text-sm font-semibold text-fg tnum tabular-nums" title={formatFull(step.visitors)}>
                    {formatNumber(step.visitors)}
                  </p>
                  <p className="text-2xs text-fg-muted tnum">{step.conversionRate.toFixed(1)}% of start</p>
                </div>
              </div>
            </div>
          </div>
        );
      })}
    </div>
  );
}
