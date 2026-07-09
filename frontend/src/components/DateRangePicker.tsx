import { useEffect, useRef, useState } from 'react';
import { Calendar, Check, ChevronDown } from 'lucide-react';
import { PRESETS, dateInputToMs, msToDateInput, type PresetKey } from '@/lib/dateRange';
import { useAnalyticsParams } from '@/hooks/useAnalyticsParams';
import { Button } from './ui/Button';
import { cn } from '@/lib/cn';

export function DateRangePicker() {
  const { range, setPreset, setCustom } = useAnalyticsParams();
  const [open, setOpen] = useState(false);
  const [start, setStart] = useState(() => msToDateInput(range.startAt));
  const [end, setEnd] = useState(() => msToDateInput(range.endAt));
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', onDown);
    return () => document.removeEventListener('mousedown', onDown);
  }, [open]);

  const applyCustom = () => {
    setCustom(dateInputToMs(start), dateInputToMs(end, true));
    setOpen(false);
  };

  const choose = (key: Exclude<PresetKey, 'custom'>) => {
    setPreset(key);
    setOpen(false);
  };

  return (
    <div className="relative" ref={ref}>
      <button
        onClick={() => setOpen((o) => !o)}
        className="flex h-9 items-center gap-2 rounded-lg border border-border bg-surface px-3 text-sm font-medium text-fg transition-colors hover:bg-surface-2 hover:border-border-strong cursor-pointer"
        aria-haspopup="true"
        aria-expanded={open}
      >
        <Calendar className="h-4 w-4 text-fg-subtle" />
        <span>{range.label}</span>
        <ChevronDown className={cn('h-3.5 w-3.5 text-fg-subtle transition-transform', open && 'rotate-180')} />
      </button>

      {open && (
        <div className="absolute right-0 z-40 mt-2 w-64 overflow-hidden rounded-xl border border-border bg-surface shadow-pop animate-scale-in">
          <div className="p-1.5">
            {PRESETS.map((p) => (
              <button
                key={p.key}
                onClick={() => choose(p.key)}
                className={cn(
                  'flex w-full items-center justify-between rounded-lg px-3 py-2 text-sm transition-colors cursor-pointer',
                  range.key === p.key ? 'bg-surface-2 font-medium text-fg' : 'text-fg-muted hover:bg-surface-2',
                )}
              >
                {p.label}
                {range.key === p.key && <Check className="h-4 w-4 text-primary" />}
              </button>
            ))}
          </div>
          <div className="border-t border-border p-3">
            <p className="mb-2 text-2xs font-medium uppercase tracking-wide text-fg-subtle">Custom range</p>
            <div className="flex items-center gap-2">
              <input
                type="date"
                value={start}
                max={end}
                onChange={(e) => setStart(e.target.value)}
                className="h-8 w-full rounded-md border border-border bg-surface px-2 text-xs text-fg [color-scheme:light] dark:[color-scheme:dark]"
              />
              <span className="text-fg-subtle">–</span>
              <input
                type="date"
                value={end}
                min={start}
                onChange={(e) => setEnd(e.target.value)}
                className="h-8 w-full rounded-md border border-border bg-surface px-2 text-xs text-fg [color-scheme:light] dark:[color-scheme:dark]"
              />
            </div>
            <Button size="sm" className="mt-2 w-full" onClick={applyCustom}>
              Apply
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
