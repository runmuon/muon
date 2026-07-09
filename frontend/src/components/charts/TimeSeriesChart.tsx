import { useMemo } from 'react';
import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import type { XY } from '@/api/types';
import { formatNumber } from '@/lib/format';
import { formatBucketLabel, formatBucketTooltip, type RangeUnit } from '@/lib/dateRange';
import { useChartColors } from './chartTheme';
import { ChartTooltip } from './ChartTooltip';

export interface Series {
  key: string;
  name: string;
  data: XY[];
  color: string;
}

interface TimeSeriesChartProps {
  series: Series[];
  unit: RangeUnit;
  height?: number;
}

/** Merge multiple XY series onto a shared x-axis for a stacked-area look. */
function mergeSeries(series: Series[]): Record<string, number | string>[] {
  const byX = new Map<string, Record<string, number | string>>();
  for (const s of series) {
    for (const point of s.data) {
      let row = byX.get(point.x);
      if (!row) {
        row = { x: point.x };
        byX.set(point.x, row);
      }
      row[s.key] = point.y;
    }
  }
  return Array.from(byX.values()).sort((a, b) => String(a.x).localeCompare(String(b.x)));
}

export function TimeSeriesChart({ series, unit, height = 300 }: TimeSeriesChartProps) {
  const colors = useChartColors();
  const data = useMemo(() => mergeSeries(series), [series]);

  return (
    <ResponsiveContainer width="100%" height={height}>
      <AreaChart data={data} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
        <defs>
          {series.map((s) => (
            <linearGradient key={s.key} id={`grad-${s.key}`} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={s.color} stopOpacity={0.28} />
              <stop offset="100%" stopColor={s.color} stopOpacity={0.02} />
            </linearGradient>
          ))}
        </defs>
        <CartesianGrid vertical={false} stroke={colors.grid} strokeDasharray="0" />
        <XAxis
          dataKey="x"
          tickFormatter={(v) => formatBucketLabel(String(v), unit)}
          tick={{ fill: colors.axis, fontSize: 11 }}
          axisLine={false}
          tickLine={false}
          minTickGap={28}
          dy={8}
        />
        <YAxis
          tickFormatter={(v) => formatNumber(v as number)}
          tick={{ fill: colors.axis, fontSize: 11 }}
          axisLine={false}
          tickLine={false}
          width={44}
          allowDecimals={false}
        />
        <Tooltip
          cursor={{ stroke: colors.axis, strokeWidth: 1, strokeDasharray: '4 4' }}
          content={<ChartTooltip labelFormatter={(l) => formatBucketTooltip(l, unit)} />}
        />
        {series.map((s) => (
          <Area
            key={s.key}
            type="monotone"
            dataKey={s.key}
            name={s.name}
            stroke={s.color}
            strokeWidth={2}
            fill={`url(#grad-${s.key})`}
            activeDot={{ r: 4, strokeWidth: 0, fill: s.color }}
            isAnimationActive={false}
          />
        ))}
      </AreaChart>
    </ResponsiveContainer>
  );
}
