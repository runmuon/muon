import { Navigate, Outlet, useLocation } from 'react-router-dom';
import { useIsAuthed } from '@/hooks/useAuth';

export function RequireAuth() {
  const authed = useIsAuthed();
  const location = useLocation();
  if (!authed) {
    return <Navigate to="/login" replace state={{ from: location.pathname }} />;
  }
  return <Outlet />;
}
