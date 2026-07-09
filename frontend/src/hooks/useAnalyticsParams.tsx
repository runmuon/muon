import {
  createContext,
  useContext,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import {
  DEFAULT_RANGE,
  presetRange,
  customRange,
  type DateRange,
  type PresetKey,
} from '@/lib/dateRange';
import type { Filters } from '@/api/params';
import type { AnalyticsParams } from '@/api/params';

interface AnalyticsCtx {
  params: AnalyticsParams;
  range: DateRange;
  filters: Filters;
  setPreset: (key: Exclude<PresetKey, 'custom'>) => void;
  setCustom: (startAt: number, endAt: number) => void;
  setFilter: (key: keyof Filters, value: string | undefined) => void;
  clearFilters: () => void;
}

const Ctx = createContext<AnalyticsCtx | null>(null);

/**
 * Holds the active date range + dimension filters, shared by all screens of a
 * project so switching pages preserves "what am I looking at".
 */
export function AnalyticsParamsProvider({ children }: { children: ReactNode }) {
  const [range, setRange] = useState<DateRange>(() => presetRange(DEFAULT_RANGE));
  const [filters, setFilters] = useState<Filters>({});

  const value = useMemo<AnalyticsCtx>(() => {
    const params: AnalyticsParams = { range, filters };
    return {
      params,
      range,
      filters,
      setPreset: (key) => setRange(presetRange(key)),
      setCustom: (s, e) => setRange(customRange(s, e)),
      setFilter: (key, val) =>
        setFilters((f) => {
          const next = { ...f };
          if (val == null || val === '') delete next[key];
          else next[key] = val;
          return next;
        }),
      clearFilters: () => setFilters({}),
    };
  }, [range, filters]);

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useAnalyticsParams(): AnalyticsCtx {
  const ctx = useContext(Ctx);
  if (!ctx) throw new Error('useAnalyticsParams must be used within AnalyticsParamsProvider');
  return ctx;
}
