import { Navigate, Route, Routes } from 'react-router-dom';
import { RequireAuth } from './layouts/RequireAuth';
import { DashboardLayout } from './layouts/DashboardLayout';
import { LoginPage } from './pages/Login';
import { OverviewPage } from './pages/Overview';
import { TrafficPage } from './pages/Traffic';
import { PagesPage } from './pages/Pages';
import { EventsPage } from './pages/Events';
import { FunnelsPage } from './pages/Funnels';
import { ErrorsPage } from './pages/Errors';
import { SettingsPage } from './pages/Settings';
import { ProjectsIndex } from './pages/ProjectsIndex';
import { NotFound } from './pages/NotFound';

export function App() {
  return (
    <Routes>
      <Route path="/login" element={<LoginPage />} />

      <Route element={<RequireAuth />}>
        <Route path="/" element={<ProjectsIndex />} />
        <Route path="/websites/:id" element={<DashboardLayout />}>
          <Route index element={<Navigate to="overview" replace />} />
          <Route path="overview" element={<OverviewPage />} />
          <Route path="traffic" element={<TrafficPage />} />
          <Route path="pages" element={<PagesPage />} />
          <Route path="events" element={<EventsPage />} />
          <Route path="funnels" element={<FunnelsPage />} />
          <Route path="errors" element={<ErrorsPage />} />
          <Route path="settings" element={<SettingsPage />} />
        </Route>
      </Route>

      <Route path="*" element={<NotFound />} />
    </Routes>
  );
}
