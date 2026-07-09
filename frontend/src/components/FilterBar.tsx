import { X } from 'lucide-react';
import { useAnalyticsParams } from '@/hooks/useAnalyticsParams';
import type { Filters } from '@/api/params';
import { truncateMiddle } from '@/lib/format';

const LABELS: Record<keyof Filters, string> = {
  path: 'Page',
  referrer: 'Referrer',
  browser: 'Browser',
  os: 'OS',
  device: 'Device',
  country: 'Country',
  event: 'Event',
  release: 'Release',
};

/** Renders the active dimension filters as removable chips. */
export function FilterBar() {
  const { filters, setFilter, clearFilters } = useAnalyticsParams();
  const entries = Object.entries(filters) as [keyof Filters, string][];
  if (entries.length === 0) return null;

  return (
    <div className="flex flex-wrap items-center gap-2 animate-fade-in">
      <span className="text-2xs font-medium uppercase tracking-wide text-fg-subtle">Filters</span>
      {entries.map(([key, value]) => (
        <button
          key={key}
          onClick={() => setFilter(key, undefined)}
          className="group inline-flex items-center gap-1.5 rounded-full border border-primary/25 bg-primary/10 py-1 pl-2.5 pr-1.5 text-xs font-medium text-primary transition-colors hover:bg-primary/15 cursor-pointer"
        >
          <span className="text-primary/70">{LABELS[key]}:</span>
          <span className="max-w-[16rem] truncate">{truncateMiddle(value || '(none)', 32)}</span>
          <X className="h-3 w-3 opacity-60 group-hover:opacity-100" />
        </button>
      ))}
      {entries.length > 1 && (
        <button
          onClick={clearFilters}
          className="text-xs font-medium text-fg-subtle underline-offset-2 hover:text-fg hover:underline cursor-pointer"
        >
          Clear all
        </button>
      )}
    </div>
  );
}
