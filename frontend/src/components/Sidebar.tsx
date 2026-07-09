import { NavLink, useParams } from 'react-router-dom';
import {
  AlertTriangle,
  BarChart3,
  FileText,
  Filter,
  LayoutDashboard,
  MousePointerClick,
  Settings,
  X,
} from 'lucide-react';
import { ProjectSwitcher } from './ProjectSwitcher';
import { cn } from '@/lib/cn';

const NAV = [
  { to: 'overview', label: 'Overview', icon: LayoutDashboard },
  { to: 'traffic', label: 'Traffic', icon: BarChart3 },
  { to: 'pages', label: 'Pages', icon: FileText },
  { to: 'events', label: 'Events', icon: MousePointerClick },
  { to: 'funnels', label: 'Funnels', icon: Filter },
  { to: 'errors', label: 'Errors', icon: AlertTriangle, highlight: true },
  { to: 'settings', label: 'Settings', icon: Settings },
];

function Brand() {
  return (
    <div className="flex items-center gap-2.5 px-1">
      <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-gradient-to-br from-primary to-accent shadow-sm">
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
  );
}

export function Sidebar({
  onCreateProject,
  onClose,
}: {
  onCreateProject: () => void;
  onClose?: () => void;
}) {
  const { id } = useParams();

  return (
    <div className="flex h-full flex-col gap-4 p-3">
      <div className="flex items-center justify-between pl-1 pt-1">
        <Brand />
        {onClose && (
          <button
            onClick={onClose}
            className="rounded-lg p-1.5 text-fg-subtle hover:bg-surface-2 hover:text-fg lg:hidden cursor-pointer"
            aria-label="Close menu"
          >
            <X className="h-5 w-5" />
          </button>
        )}
      </div>

      <ProjectSwitcher onCreate={onCreateProject} />

      <nav className="flex-1 space-y-0.5">
        {NAV.map(({ to, label, icon: Icon, highlight }) => (
          <NavLink
            key={to}
            to={`/websites/${id}/${to}`}
            onClick={onClose}
            className={({ isActive }) =>
              cn(
                'group flex items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium transition-colors',
                isActive
                  ? 'bg-primary/10 text-primary'
                  : 'text-fg-muted hover:bg-surface-2 hover:text-fg',
              )
            }
          >
            {({ isActive }) => (
              <>
                <Icon
                  className={cn(
                    'h-[1.15rem] w-[1.15rem] shrink-0',
                    highlight && !isActive && 'text-warning/80',
                  )}
                />
                <span className="flex-1">{label}</span>
              </>
            )}
          </NavLink>
        ))}
      </nav>

      <div className="rounded-xl border border-border bg-surface-2/60 p-3">
        <p className="text-xs font-medium text-fg">Muon Analytics</p>
        <p className="mt-0.5 text-2xs text-fg-subtle">
          Privacy-first web &amp; product analytics with built-in error tracking.
        </p>
      </div>
    </div>
  );
}
