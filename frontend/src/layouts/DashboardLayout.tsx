import { useState } from 'react';
import { Outlet, useParams } from 'react-router-dom';
import { Menu } from 'lucide-react';
import { Sidebar } from '@/components/Sidebar';
import { UserMenu } from '@/components/UserMenu';
import { ThemeToggle } from '@/components/ThemeToggle';
import { DateRangePicker } from '@/components/DateRangePicker';
import { CreateProjectModal } from '@/components/CreateProjectModal';
import { AnalyticsParamsProvider } from '@/hooks/useAnalyticsParams';
import { cn } from '@/lib/cn';

export function DashboardLayout() {
  const { id } = useParams();
  const [mobileNav, setMobileNav] = useState(false);
  const [createOpen, setCreateOpen] = useState(false);

  return (
    // Re-mount params provider per project so filters/range reset on switch.
    <AnalyticsParamsProvider key={id}>
      <div className="min-h-dvh bg-bg">
        {/* Desktop sidebar */}
        <aside className="fixed inset-y-0 left-0 z-30 hidden w-64 border-r border-border bg-bg-subtle lg:block">
          <Sidebar onCreateProject={() => setCreateOpen(true)} />
        </aside>

        {/* Mobile drawer */}
        {mobileNav && (
          <div className="fixed inset-0 z-40 lg:hidden">
            <div className="absolute inset-0 bg-slate-950/50 backdrop-blur-sm" onClick={() => setMobileNav(false)} />
            <aside className="absolute inset-y-0 left-0 w-72 border-r border-border bg-bg-subtle animate-scale-in">
              <Sidebar onCreateProject={() => setCreateOpen(true)} onClose={() => setMobileNav(false)} />
            </aside>
          </div>
        )}

        <div className="lg:pl-64">
          {/* Top bar */}
          <header
            className={cn(
              'sticky top-0 z-20 flex h-16 items-center gap-3 border-b border-border',
              'bg-bg/80 px-4 backdrop-blur-md sm:px-6',
            )}
          >
            <button
              onClick={() => setMobileNav(true)}
              className="rounded-lg p-2 text-fg-muted hover:bg-surface-2 lg:hidden cursor-pointer"
              aria-label="Open menu"
            >
              <Menu className="h-5 w-5" />
            </button>
            <div className="flex-1" />
            <DateRangePicker />
            <ThemeToggle />
            <UserMenu />
          </header>

          <main className="mx-auto max-w-[1400px] px-4 py-6 sm:px-6 lg:py-8">
            <Outlet />
          </main>
        </div>

        <CreateProjectModal open={createOpen} onClose={() => setCreateOpen(false)} />
      </div>
    </AnalyticsParamsProvider>
  );
}
