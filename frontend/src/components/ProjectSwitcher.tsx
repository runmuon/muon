import { useEffect, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { Check, ChevronsUpDown, Globe, Plus } from 'lucide-react';
import { useWebsites } from '@/api/hooks';
import { cn } from '@/lib/cn';

function initials(name: string): string {
  return name
    .split(/\s+/)
    .slice(0, 2)
    .map((w) => w[0])
    .join('')
    .toUpperCase();
}

export function ProjectSwitcher({ onCreate }: { onCreate?: () => void }) {
  const { id } = useParams();
  const navigate = useNavigate();
  const { data } = useWebsites();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  const websites = data?.data ?? [];
  const current = websites.find((w) => w.id === id);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', onDown);
    return () => document.removeEventListener('mousedown', onDown);
  }, [open]);

  const select = (wid: string) => {
    navigate(`/websites/${wid}/overview`);
    setOpen(false);
  };

  return (
    <div className="relative" ref={ref}>
      <button
        onClick={() => setOpen((o) => !o)}
        className="flex w-full items-center gap-2.5 rounded-xl border border-border bg-surface px-2.5 py-2 text-left transition-colors hover:bg-surface-2 hover:border-border-strong cursor-pointer"
      >
        <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-gradient-to-br from-primary to-accent text-2xs font-bold text-white">
          {current ? initials(current.name) : <Globe className="h-4 w-4" />}
        </span>
        <span className="min-w-0 flex-1">
          <span className="block truncate text-sm font-semibold text-fg">
            {current?.name ?? 'Select project'}
          </span>
          <span className="block truncate text-xs text-fg-subtle">
            {current?.domain || 'No domain set'}
          </span>
        </span>
        <ChevronsUpDown className="h-4 w-4 shrink-0 text-fg-subtle" />
      </button>

      {open && (
        <div className="absolute left-0 right-0 z-40 mt-2 overflow-hidden rounded-xl border border-border bg-surface shadow-pop animate-scale-in">
          <div className="max-h-72 overflow-y-auto p-1.5">
            <p className="px-2.5 py-1.5 text-2xs font-medium uppercase tracking-wide text-fg-subtle">
              Projects
            </p>
            {websites.length === 0 && (
              <p className="px-2.5 py-2 text-sm text-fg-muted">No projects yet.</p>
            )}
            {websites.map((w) => (
              <button
                key={w.id}
                onClick={() => select(w.id)}
                className={cn(
                  'flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left transition-colors cursor-pointer',
                  w.id === id ? 'bg-surface-2' : 'hover:bg-surface-2',
                )}
              >
                <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-gradient-to-br from-primary to-accent text-2xs font-bold text-white">
                  {initials(w.name)}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-medium text-fg">{w.name}</span>
                  <span className="block truncate text-xs text-fg-subtle">{w.domain || '—'}</span>
                </span>
                {w.id === id && <Check className="h-4 w-4 shrink-0 text-primary" />}
              </button>
            ))}
          </div>
          {onCreate && (
            <button
              onClick={() => {
                setOpen(false);
                onCreate();
              }}
              className="flex w-full items-center gap-2 border-t border-border px-3.5 py-2.5 text-sm font-medium text-primary transition-colors hover:bg-surface-2 cursor-pointer"
            >
              <Plus className="h-4 w-4" /> New project
            </button>
          )}
        </div>
      )}
    </div>
  );
}
