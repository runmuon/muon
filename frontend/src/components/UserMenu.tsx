import { useEffect, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { LogOut, User as UserIcon } from 'lucide-react';
import { authStore } from '@/lib/auth';
import { useAuth } from '@/hooks/useAuth';

export function UserMenu() {
  const auth = useAuth();
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', onDown);
    return () => document.removeEventListener('mousedown', onDown);
  }, [open]);

  const user = auth?.user;
  const name = user?.displayName || user?.email || 'Account';
  const initial = (name[0] || 'U').toUpperCase();

  const logout = () => {
    authStore.clear();
    qc.clear();
  };

  return (
    <div className="relative" ref={ref}>
      <button
        onClick={() => setOpen((o) => !o)}
        className="flex h-9 w-9 items-center justify-center rounded-lg border border-border bg-surface text-sm font-semibold text-fg transition-colors hover:bg-surface-2 cursor-pointer"
        aria-label="Account menu"
      >
        {initial}
      </button>

      {open && (
        <div className="absolute right-0 z-40 mt-2 w-56 overflow-hidden rounded-xl border border-border bg-surface shadow-pop animate-scale-in">
          <div className="flex items-center gap-3 border-b border-border px-3.5 py-3">
            <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-gradient-to-br from-primary to-accent text-sm font-bold text-white">
              {initial}
            </span>
            <div className="min-w-0">
              <p className="truncate text-sm font-medium text-fg">{user?.displayName || 'User'}</p>
              <p className="truncate text-xs text-fg-subtle">{user?.email}</p>
            </div>
          </div>
          <div className="p-1.5">
            <div className="flex items-center gap-2 rounded-lg px-2.5 py-2 text-sm text-fg-muted">
              <UserIcon className="h-4 w-4" />
              <span className="truncate">{user?.username}</span>
            </div>
            <button
              onClick={logout}
              className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-sm font-medium text-negative transition-colors hover:bg-negative/10 cursor-pointer"
            >
              <LogOut className="h-4 w-4" /> Sign out
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
