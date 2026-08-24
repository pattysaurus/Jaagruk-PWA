import React from 'react';
import { Routes, Route, Navigate } from 'react-router-dom';
import {LandingPage} from './pages/LandingPage';
import {AuthPage} from './pages/AuthPage';
import {AdminLoginPage} from './pages/AdminLoginPage';
import AdminDashboard from './pages/AdminDashboard';
import MainApp from './MainApp';
import MapPage from './pages/MapPage';
import { useAuth } from './lib/auth.jsx';
import { ConfirmDialogHost } from './components/ConfirmDialog';
import { AdminProtectedRoute } from './components/AdminProtectedRoute';
import DraftsPage from './pages/DraftsPage';

/**
 * Citizen-side guard. Admin sessions live in a separate context, so this
 * only ever reacts to the citizen JWT.
 */
function ProtectedRoute({ children, requireAdmin = false }) {
  const { user, loading } = useAuth();

  if (loading) {
    return (
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', height: '100vh', background: '#0a0f1d', color: '#fff' }}>
        Loading...
      </div>
    );
  }

  if (!user) {
    return <Navigate to="/auth" replace />;
  }

  if (requireAdmin && user.role !== 'admin') {
    return <Navigate to="/app" replace />;
  }

  return children;
}

export default function App() {
  return (
    <>
      <Routes>
        {/* Public routes */}
        <Route path="/" element={<LandingPage />} />
        <Route path="/auth" element={<AuthPage />} />

        {/* Admin routes — independent of the citizen session */}
        <Route path="/admin" element={<AdminLoginPage />} />
        <Route
          path="/admin/dashboard"
          element={
            <AdminProtectedRoute>
              <AdminDashboard />
            </AdminProtectedRoute>
          }
        />

        {/* Citizen routes */}
        <Route
          path="/app/*"
          element={
            <ProtectedRoute>
              <MainApp />
            </ProtectedRoute>
          }
        />
        <Route path="/map" element={<MapPage />} />
        <Route path="/demo-map-element" element={<MapPage />} />
        <Route
          path="/drafts"
          element={
            <ProtectedRoute>
              <DraftsPage />
            </ProtectedRoute>
          }
        />

        {/* Catch-all */}
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
      <ConfirmDialogHost />
    </>
  );
}
