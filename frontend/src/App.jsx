import { Routes, Route, Navigate } from 'react-router-dom';
import { ProtectedRoute } from './components/ProtectedRoute.jsx';
import { ConfirmDialogHost } from './components/ConfirmDialog.jsx';
import { LandingPage } from './pages/LandingPage.jsx';
import { AuthPage } from './pages/AuthPage.jsx';
import { AdminLoginPage } from './pages/AdminLoginPage.jsx';
import { AdminDashboard } from './pages/AdminDashboard.jsx';
import MainApp from './MainApp.jsx';
import MapPage from './pages/MapPage.jsx';

/**
 * Top-level route map. Order of Routes doesn't matter — React Router picks
 * the most specific match. All routes live here so it's easy to audit at a
 * glance. `ConfirmDialogHost` is mounted above the routes so any page can
 * use the global confirm() helper without owning its own modal.
 */
export default function App() {
  return (
    <>
      <Routes>
        <Route path="/" element={<LandingPage />} />
        <Route path="/auth" element={<AuthPage />} />
        <Route path="/admin" element={<AdminLoginPage />} />
        <Route
          path="/admin/dashboard"
          element={
            <ProtectedRoute requireAdmin>
              <AdminDashboard />
            </ProtectedRoute>
          }
        />
        <Route
          path="/app/*"
          element={
            <ProtectedRoute>
              <MainApp />
            </ProtectedRoute>
          }
        />
        <Route path="/demo-map" element={<MapPage fixedFullBleed />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
      <ConfirmDialogHost />
    </>
  );
}