import { useParams } from 'react-router-dom';
import { FileText, Type } from 'lucide-react';
import { useMetrics } from '@/api/hooks';
import { useAnalyticsParams } from '@/hooks/useAnalyticsParams';
import { PageHeader } from '@/components/PageHeader';
import { BreakdownPanel } from '@/components/BreakdownPanel';
import { FilterBar } from '@/components/FilterBar';

export function PagesPage() {
  const { id } = useParams<{ id: string }>();
  const { params, filters, setFilter } = useAnalyticsParams();

  const urls = useMetrics(id!, 'url', params, 100);
  const titles = useMetrics(id!, 'title', params, 100);

  return (
    <div className="space-y-5">
      <PageHeader title="Pages" description="Your most-visited URLs and page titles." />
      <FilterBar />

      <div className="grid gap-4 lg:grid-cols-2">
        <BreakdownPanel
          title="Top pages"
          icon={<FileText className="h-4 w-4" />}
          rows={14}
          tabs={[
            {
              key: 'url',
              label: 'Path',
              data: urls.data,
              loading: urls.isLoading,
              error: urls.isError,
              kind: 'path',
              onSelect: (v) => setFilter('path', v),
              activeValue: filters.path,
            },
          ]}
        />
        <BreakdownPanel
          title="Page titles"
          icon={<Type className="h-4 w-4" />}
          rows={14}
          tabs={[
            {
              key: 'title',
              label: 'Title',
              data: titles.data,
              loading: titles.isLoading,
              error: titles.isError,
            },
          ]}
        />
      </div>
    </div>
  );
}
