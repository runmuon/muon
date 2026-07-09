import { Link } from 'react-router-dom';
import { Button } from '@/components/ui/Button';

export function NotFound() {
  return (
    <div className="flex min-h-dvh flex-col items-center justify-center gap-4 bg-bg px-6 text-center">
      <p className="text-5xl font-semibold tracking-tight text-fg">404</p>
      <p className="max-w-sm text-sm text-fg-muted">
        We couldn&apos;t find that page. It may have moved or never existed.
      </p>
      <Link to="/">
        <Button variant="secondary">Back to projects</Button>
      </Link>
    </div>
  );
}
