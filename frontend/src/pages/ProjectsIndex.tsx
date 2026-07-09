import { useState } from 'react';
import { Navigate, Link } from 'react-router-dom';
import { ArrowRight, Globe, Loader2, Plus } from 'lucide-react';
import { useWebsites } from '@/api/hooks';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { EmptyState } from '@/components/ui/EmptyState';
import { ThemeToggle } from '@/components/ThemeToggle';
import { UserMenu } from '@/components/UserMenu';
import { CreateProjectModal } from '@/components/CreateProjectModal';
import { formatNumber } from '@/lib/format';

function initials(name: string) {
  return name.split(/\s+/).slice(0, 2).map((w) => w[0]).join('').toUpperCase();
}

export function ProjectsIndex() {
  const { data, isLoading, isError } = useWebsites();
  const [createOpen, setCreateOpen] = useState(false);

  if (isLoading) {
    return (
      <div className="flex min-h-dvh items-center justify-center bg-bg">
        <Loader2 className="h-6 w-6 animate-spin text-fg-subtle" />
      </div>
    );
  }

  const websites = data?.data ?? [];

  // Single project → jump straight into it.
  if (!isError && websites.length === 1) {
    return <Navigate to={`/websites/${websites[0].id}/overview`} replace />;
  }

  return (
    <div className="min-h-dvh bg-bg">
      <header className="sticky top-0 z-20 flex h-16 items-center border-b border-border bg-bg/80 px-6 backdrop-blur-md">
        <div className="flex items-center gap-2.5">
          <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-gradient-to-br from-primary to-accent">
            <svg viewBox="0 0 32 32" className="h-5 w-5">
              <circle cx="16" cy="16" r="4.5" fill="#fff" />
              <g stroke="#fff" strokeOpacity="0.85" strokeWidth="1.8" fill="none">
                <ellipse cx="16" cy="16" rx="11" ry="4.5" />
                <ellipse cx="16" cy="16" rx="11" ry="4.5" transform="rotate(60 16 16)" />
                <ellipse cx="16" cy="16" rx="11" ry="4.5" transform="rotate(120 16 16)" />
              </g>
            </svg>
          </span>
          <span className="text-lg font-semibold tracking-tight text-fg">Muon</span>
        </div>
        <div className="ml-auto flex items-center gap-2">
          <ThemeToggle />
          <UserMenu />
        </div>
      </header>

      <main className="mx-auto max-w-5xl px-6 py-10">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h1 className="text-2xl font-semibold tracking-tight text-fg">Your projects</h1>
            <p className="mt-1 text-sm text-fg-muted">Select a project to open its dashboard.</p>
          </div>
          <Button onClick={() => setCreateOpen(true)}>
            <Plus className="h-4 w-4" /> New project
          </Button>
        </div>

        {websites.length === 0 ? (
          <Card className="mt-8">
            <EmptyState
              icon={<Globe className="h-5 w-5" />}
              title="No projects yet"
              description="Create your first project to start collecting analytics and errors."
              action={
                <Button className="mt-1" onClick={() => setCreateOpen(true)}>
                  <Plus className="h-4 w-4" /> Create project
                </Button>
              }
            />
          </Card>
        ) : (
          <div className="mt-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {websites.map((w) => (
              <Link
                key={w.id}
                to={`/websites/${w.id}/overview`}
                className="group rounded-2xl border border-border bg-surface p-5 shadow-card transition-all hover:-translate-y-0.5 hover:shadow-card-hover"
              >
                <div className="flex items-center justify-between">
                  <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-gradient-to-br from-primary to-accent text-sm font-bold text-white">
                    {initials(w.name)}
                  </span>
                  <ArrowRight className="h-4 w-4 text-fg-subtle transition-transform group-hover:translate-x-0.5 group-hover:text-primary" />
                </div>
                <p className="mt-4 truncate text-base font-semibold text-fg">{w.name}</p>
                <p className="truncate text-sm text-fg-muted">{w.domain || 'No domain set'}</p>
                <p className="mt-3 text-2xs uppercase tracking-wide text-fg-subtle">
                  {w.kind} · created {new Date(w.createdAt).toLocaleDateString()}
                </p>
              </Link>
            ))}
          </div>
        )}

        {websites.length > 0 && (
          <p className="mt-6 text-xs text-fg-subtle">
            {formatNumber(websites.length)} project{websites.length === 1 ? '' : 's'}
          </p>
        )}
      </main>

      <CreateProjectModal open={createOpen} onClose={() => setCreateOpen(false)} />
    </div>
  );
}
