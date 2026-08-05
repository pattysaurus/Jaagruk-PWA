import { Navigate, useLocation } from 'react-router-dom';
import { useAuth } from '../lib/auth.jsx';

/**
 * Route guard. Wraps a component and only mounts it if the user is logged in.
 * If `requireAdmin` is true, also enforces admin role.
 *
 * On initial mount, `useAuth().loading` is true while we rehydrate the
 * session from the stored JWT. We render a tiny placeholder instead of
 * redirecting prematurely — otherwise a returning user would briefly bounce
 * to /auth on every refresh.
 */
export function ProtectedRoute({ children, requireAdmin = false }) {
  const { user, loading, isAdmin } = useAuth();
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

  if (!user) {
    return <Navigate to="/auth" replace state={{ from: location.pathname }} />;
  }

  if (requireAdmin && !isAdmin) {
    return <Navigate to="/admin" replace />;
  }

  return children;
}