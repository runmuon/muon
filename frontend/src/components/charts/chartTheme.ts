import { useTheme } from '@/context/ThemeContext';

export interface ChartColors {
  primary: string;
  secondary: string;
  positive: string;
  negative: string;
  warning: string;
  grid: string;
  axis: string;
  /** Ordered categorical palette for breakdown bars/segments. */
  categorical: string[];
}

const LIGHT: ChartColors = {
  primary: '#4F46E5',
  secondary: '#0D9488',
  positive: '#059669',
  negative: '#E12D4A',
  warning: '#CA8A04',
  grid: '#E5E9EF',
  axis: '#8B94A3',
  categorical: ['#4F46E5', '#0D9488', '#F59E0B', '#EC4899', '#0EA5E9', '#8B5CF6', '#10B981', '#F43F5E'],
};

const DARK: ChartColors = {
  primary: '#818CF8',
  secondary: '#2DD4BF',
  positive: '#34D399',
  negative: '#FB7185',
  warning: '#FBBF24',
  grid: '#242A36',
  axis: '#6C7585',
  categorical: ['#818CF8', '#2DD4BF', '#FBBF24', '#F472B6', '#38BDF8', '#A78BFA', '#34D399', '#FB7185'],
};

export function useChartColors(): ChartColors {
  const { theme } = useTheme();
  return theme === 'dark' ? DARK : LIGHT;
}
