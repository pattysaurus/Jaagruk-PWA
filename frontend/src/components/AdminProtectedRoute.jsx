import { Navigate, useLocation } from 'react-router-dom';
import { useAdminAuth } from '../lib/adminAuth.jsx';

/**
 * Admin route guard. Reads from the dedicated admin auth context so it
 * never confuses a citizen session for an admin one. While the admin
 * slot is rehydrating we show a placeholder to avoid a redirect flicker.
 */
export function AdminProtectedRoute({ children }) {
  const { admin, loading, isAdmin } = useAdminAuth();
  const location = useLocation();

  if (loading) {
    return (
      <div style={{
        minHeight: '100vh',
        background: '#0b0f19',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        color: '#94a3b8',
        fontFamily: 'inherit',
      }}>
        Loading…
      </div>
    );
  }

  if (!admin || !isAdmin) {
    return <Navigate to="/admin" replace state={{ from: location.pathname }} />;
  }

  return children;
}
