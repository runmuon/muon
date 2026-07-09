import { AlertTriangle, RotateCw } from 'lucide-react';
import { Button } from './Button';

export function ErrorState({
  message = 'Something went wrong loading this data.',
  onRetry,
  compact,
}: {
  message?: string;
  onRetry?: () => void;
  compact?: boolean;
}) {
  return (
    <div className={`flex flex-col items-center justify-center gap-3 text-center ${compact ? 'py-8' : 'py-14'}`}>
      <div className="flex h-11 w-11 items-center justify-center rounded-xl border border-negative/20 bg-negative/10 text-negative">
        <AlertTriangle className="h-5 w-5" />
      </div>
      <p className="max-w-xs text-sm text-fg-muted">{message}</p>
      {onRetry && (
        <Button variant="secondary" size="sm" onClick={onRetry}>
          <RotateCw className="h-3.5 w-3.5" /> Retry
        </Button>
      )}
    </div>
  );
}
