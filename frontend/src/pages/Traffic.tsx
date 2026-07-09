import { useParams } from 'react-router-dom';
import { Globe2, Languages, MapPin, MonitorSmartphone } from 'lucide-react';
import { usePageviews, useMetrics } from '@/api/hooks';
import { useAnalyticsParams } from '@/hooks/useAnalyticsParams';
import { PageHeader } from '@/components/PageHeader';
import { TrafficChartCard } from '@/components/TrafficChartCard';
import { BreakdownPanel } from '@/components/BreakdownPanel';
import { FilterBar } from '@/components/FilterBar';
import type { Filters } from '@/api/params';

export function TrafficPage() {
  const { id } = useParams<{ id: string }>();
  const { params, filters, setFilter } = useAnalyticsParams();

  const ts = usePageviews(id!, params);
  const referrers = useMetrics(id!, 'referrer', params);
  const countries = useMetrics(id!, 'country', params);
  const browsers = useMetrics(id!, 'browser', params);
  const os = useMetrics(id!, 'os', params);
  const devices = useMetrics(id!, 'device', params);
  const languages = useMetrics(id!, 'language', params);

  const filterProps = (key: keyof Filters) => ({
    onSelect: (v: string) => setFilter(key, v),
    activeValue: filters[key],
  });

  return (
    <div className="space-y-5">
      <PageHeader title="Traffic" description="Where your visitors come from and what they use." />
      <FilterBar />

      <TrafficChartCard
        data={ts.data}
        unit={params.range.unit}
        loading={ts.isLoading}
        error={ts.isError}
        onRetry={() => ts.refetch()}
        height={340}
      />

      <div className="grid gap-4 lg:grid-cols-2">
        <BreakdownPanel
          title="Referrers"
          icon={<Globe2 className="h-4 w-4" />}
          rows={9}
          tabs={[
            {
              key: 'ref',
              label: 'Source',
              data: referrers.data,
              loading: referrers.isLoading,
              error: referrers.isError,
              kind: 'referrer',
              ...filterProps('referrer'),
            },
          ]}
        />
        <BreakdownPanel
          title="Countries"
          icon={<MapPin className="h-4 w-4" />}
          rows={9}
          tabs={[
            {
              key: 'country',
              label: 'Country',
              data: countries.data,
              loading: countries.isLoading,
              error: countries.isError,
              kind: 'country',
              ...filterProps('country'),
            },
          ]}
        />
        <BreakdownPanel
          title="Browsers & OS"
          icon={<MonitorSmartphone className="h-4 w-4" />}
          rows={9}
          tabs={[
            {
              key: 'browser',
              label: 'Browser',
              data: browsers.data,
              loading: browsers.isLoading,
              error: browsers.isError,
              ...filterProps('browser'),
            },
            {
              key: 'os',
              label: 'OS',
              data: os.data,
              loading: os.isLoading,
              error: os.isError,
              ...filterProps('os'),
            },
            {
              key: 'device',
              label: 'Device',
              data: devices.data,
              loading: devices.isLoading,
              error: devices.isError,
              ...filterProps('device'),
            },
          ]}
        />
        <BreakdownPanel
          title="Languages"
          icon={<Languages className="h-4 w-4" />}
          rows={9}
          tabs={[
            {
              key: 'lang',
              label: 'Language',
              data: languages.data,
              loading: languages.isLoading,
              error: languages.isError,
            },
          ]}
        />
      </div>
    </div>
  );
}
