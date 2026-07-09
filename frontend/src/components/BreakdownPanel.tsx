import { useState, type ReactNode } from 'react';
import { Card } from './ui/Card';
import { Skeleton } from './ui/Skeleton';
import { EmptyState } from './ui/EmptyState';
import { ErrorState } from './ui/ErrorState';
import type { XY } from '@/api/types';
import { formatFull, formatNumber, truncateMiddle } from '@/lib/format';
import { countryFlag, countryName } from '@/lib/geo';
import { cn } from '@/lib/cn';

export type LabelKind = 'text' | 'path' | 'referrer' | 'country';

export interface BreakdownTab {
  key: string;
  label: string;
  data: XY[] | undefined;
  loading?: boolean;
  error?: boolean;
  kind?: LabelKind;
  /** Called when a row is clicked (for drill-down filtering). */
  onSelect?: (value: string) => void;
  activeValue?: string;
}

interface BreakdownPanelProps {
  title: ReactNode;
  icon?: ReactNode;
  tabs: BreakdownTab[];
  rows?: number;
  valueLabel?: string;
  action?: ReactNode;
  onRetry?: () => void;
  className?: string;
}

function renderLabel(value: string, kind: LabelKind): ReactNode {
  if (kind === 'country') {
    return (
      <span className="flex items-center gap-2">
        <span aria-hidden className="text-base leading-none">
          {countryFlag(value)}
        </span>
        <span className="truncate">{countryName(value)}</span>
      </span>
    );
  }
  if (kind === 'referrer') {
    const display = value === '' || value === 'direct' ? 'Direct / None' : value;
    return <span className="truncate">{display}</span>;
  }
  if (kind === 'path') {
    return <span className="truncate font-mono text-[0.8125rem]">{truncateMiddle(value, 42)}</span>;
  }
  return <span className="truncate">{value || '(none)'}</span>;
}

export function BreakdownPanel({
  title,
  icon,
  tabs,
  rows = 7,
  valueLabel = 'Views',
  action,
  onRetry,
  className,
}: BreakdownPanelProps) {
  const [active, setActive] = useState(0);
  const tab = tabs[active] ?? tabs[0];
  const data = tab?.data ?? [];
  const max = Math.max(...data.map((d) => d.y), 1);

  return (
    <Card className={cn('flex flex-col', className)}>
      <div className="flex items-center justify-between gap-2 px-4 pt-3.5">
        <div className="flex items-center gap-2 text-sm font-semibold text-fg">
          {icon && <span className="text-fg-subtle">{icon}</span>}
          {title}
        </div>
        <div className="flex items-center gap-1">
          {tabs.length > 1 &&
            tabs.map((t, i) => (
              <button
                key={t.key}
                onClick={() => setActive(i)}
                className={cn(
                  'rounded-md px-2 py-1 text-xs font-medium transition-colors cursor-pointer',
                  i === active
                    ? 'bg-surface-2 text-fg'
                    : 'text-fg-subtle hover:bg-surface-2 hover:text-fg-muted',
                )}
              >
                {t.label}
              </button>
            ))}
          {action}
        </div>
      </div>

      <div className="mt-1 flex items-center justify-between px-4 pb-1 text-2xs font-medium uppercase tracking-wide text-fg-subtle">
        <span>{tab?.label}</span>
        <span>{valueLabel}</span>
      </div>

      <div className="flex-1 px-2 pb-2">
        {tab?.loading ? (
          <div className="space-y-1.5 px-2 py-1.5">
            {Array.from({ length: rows }).map((_, i) => (
              <Skeleton key={i} className="h-7 w-full" style={{ opacity: 1 - i * 0.1 } as React.CSSProperties} />
            ))}
          </div>
        ) : tab?.error ? (
          <ErrorState compact onRetry={onRetry} />
        ) : data.length === 0 ? (
          <EmptyState compact title="No data yet" description="Nothing recorded in this period." />
        ) : (
          <ul className="space-y-0.5">
            {data.slice(0, rows).map((d) => {
              const pct = (d.y / max) * 100;
              const kind = tab.kind ?? 'text';
              const clickable = !!tab.onSelect;
              const isActive = tab.activeValue === d.x;
              return (
                <li key={d.x}>
                  <button
                    type="button"
                    disabled={!clickable}
                    onClick={() => tab.onSelect?.(d.x)}
                    title={kind === 'country' ? countryName(d.x) : d.x || '(none)'}
                    className={cn(
                      'group relative flex w-full items-center justify-between gap-3 overflow-hidden rounded-lg px-2.5 py-1.5 text-left text-sm transition-colors',
                      clickable && 'cursor-pointer hover:bg-surface-2',
                      isActive && 'bg-primary/10',
                      !clickable && 'cursor-default',
                    )}
                  >
                    <span
                      className="absolute inset-y-0 left-0 rounded-lg bg-primary/[0.07] transition-all duration-500 group-hover:bg-primary/[0.12]"
                      style={{ width: `${pct}%` }}
                      aria-hidden
                    />
                    <span className="relative z-10 min-w-0 flex-1 text-fg-muted group-hover:text-fg">
                      {renderLabel(d.x, kind)}
                    </span>
                    <span className="relative z-10 shrink-0 font-medium text-fg tnum tabular-nums" title={formatFull(d.y)}>
                      {formatNumber(d.y)}
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </Card>
  );
}
