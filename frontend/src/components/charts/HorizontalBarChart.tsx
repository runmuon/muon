import {
  Bar,
  BarChart,
  Cell,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import type { XY } from '@/api/types';
import { formatNumber, truncateMiddle } from '@/lib/format';
import { useChartColors } from './chartTheme';
import { ChartTooltip } from './ChartTooltip';

/** Horizontal bars for ranked categorical data (top events, releases, …). */
export function HorizontalBarChart({
  data,
  color,
  height,
  max = 10,
}: {
  data: XY[];
  color?: string;
  height?: number;
  max?: number;
}) {
  const colors = useChartColors();
  const rows = data.slice(0, max).map((d) => ({ ...d, label: truncateMiddle(d.x || '(none)', 28) }));
  const barColor = color ?? colors.primary;
  const h = height ?? Math.max(120, rows.length * 38);

  return (
    <ResponsiveContainer width="100%" height={h}>
      <BarChart data={rows} layout="vertical" margin={{ top: 0, right: 16, left: 0, bottom: 0 }} barCategoryGap={8}>
        <XAxis type="number" hide />
        <YAxis
          type="category"
          dataKey="label"
          width={150}
          tick={{ fill: colors.axis, fontSize: 12 }}
          axisLine={false}
          tickLine={false}
        />
        <Tooltip cursor={{ fill: `${barColor}12` }} content={<ChartTooltip />} />
        <Bar dataKey="y" name="Count" radius={[0, 5, 5, 0]} isAnimationActive={false} maxBarSize={22}>
          {rows.map((r) => (
            <Cell key={r.x} fill={barColor} />
          ))}
        </Bar>
      </BarChart>
    </ResponsiveContainer>
  );
}

/** Simple label formatter re-exported for axis reuse. */
export const barLabel = (v: number) => formatNumber(v);
