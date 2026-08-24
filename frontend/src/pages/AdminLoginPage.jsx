import { useEffect, useState } from 'react';
import { useNavigate, Link } from 'react-router-dom';
import { useAdminAuth } from '../lib/adminAuth.jsx';

/**
 * Hidden admin login page. Uses a dedicated admin auth context (separate
 * token slot) so a successful admin sign-in never overwrites the active
 * citizen session, and vice-versa. If the returned user isn't an admin
 * we kick them out with a clear message.
 */
export function AdminLoginPage() {
  const [form, setForm] = useState({ username: '', password: '' });
  const [error, setError] = useState(null);
  const [submitting, setSubmitting] = useState(false);
  const { admin, loading, isAdmin, loginAsAdmin, logoutAdmin } = useAdminAuth();
  const navigate = useNavigate();

  // If somehow already logged in as admin, go straight to the dashboard.
  // We wait for `loading` to clear so we don't redirect during rehydration.
  useEffect(() => {
    if (!loading && admin && isAdmin) {
      navigate('/admin/dashboard', { replace: true });
    }
  }, [admin, isAdmin, loading, navigate]);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);

    try {
      await loginAsAdmin(form.username, form.password);
      navigate('/admin/dashboard', { replace: true });
    } catch (err) {
      // Make sure no admin token leaked in if the server somehow returned
      // a non-admin user — the context rejects those pre-storage, but we
      // also clear any stale slot just in case.
      logoutAdmin();
      setError(err.message || 'Login failed');
    } finally {
      setSubmitting(false);
    }
  };

  const inputStyle = {
    width: '100%',
    padding: '12px 16px',
    background: 'rgba(15, 23, 42, 0.6)',
    border: '1px solid #374151',
    borderRadius: '8px',
    color: '#f8fafc',
    fontSize: '14px',
    outline: 'none',
    boxSizing: 'border-box',
    fontFamily: 'inherit',
  };

  return (
    <div style={{
      width: '100%',
      minHeight: '100vh',
      background: '#0b0f19',
      display: 'flex',
      alignItems: 'center',
      justifyContent: 'center',
      padding: '24px',
    }}>
      <div style={{
        width: '100%',
        maxWidth: '420px',
        background: 'rgba(17, 24, 39, 0.85)',
        backdropFilter: 'blur(12px)',
        border: '1px solid rgba(245, 158, 11, 0.3)', // amber accent to distinguish
        borderRadius: '14px',
        padding: '40px',
        boxShadow: '0 0 30px rgba(245, 158, 11, 0.1)',
      }}>
        <div style={{ fontSize: '12px', fontWeight: '700', color: '#f59e0b', textTransform: 'uppercase', letterSpacing: '0.1em', marginBottom: '8px', textAlign: 'center' }}>
          🔒 Admin Portal
        </div>
        <div style={{ fontSize: '28px', fontWeight: 'bold', color: '#f8fafc', marginBottom: '8px', textAlign: 'center' }}>
          JAAGRUK <span style={{ color: '#f59e0b' }}>Admin</span>
        </div>
        <div style={{ fontSize: '13px', color: '#94a3b8', marginBottom: '32px', textAlign: 'center' }}>
          Restricted access — administrators only
        </div>

        <form onSubmit={handleSubmit}>
          <div style={{ marginBottom: '16px' }}>
            <label style={{ display: 'block', color: '#f8fafc', marginBottom: '8px', fontSize: '13px', fontWeight: '500' }}>
              Username
            </label>
            <input
              type="text"
              value={form.username}
              onChange={(e) => { setForm({ ...form, username: e.target.value }); setError(null); }}
              placeholder="admin handle"
              style={inputStyle}
              autoFocus
              autoComplete="username"
            />
          </div>

          <div style={{ marginBottom: '20px' }}>
            <label style={{ display: 'block', color: '#f8fafc', marginBottom: '8px', fontSize: '13px', fontWeight: '500' }}>
              Password
            </label>
            <input
              type="password"
              value={form.password}
              onChange={(e) => { setForm({ ...form, password: e.target.value }); setError(null); }}
              placeholder="••••••••"
              style={inputStyle}
              autoComplete="current-password"
            />
          </div>

          {error && (
            <div style={{
              padding: '10px 14px',
              background: 'rgba(244, 63, 94, 0.1)',
              border: '1px solid rgba(244, 63, 94, 0.3)',
              borderRadius: '8px',
              color: '#fb7185',
              fontSize: '13px',
              marginBottom: '16px',
            }}>
              {error}
            </div>
          )}

          <button
            type="submit"
            disabled={submitting}
            style={{
              width: '100%',
              background: submitting ? 'rgba(245, 158, 11, 0.5)' : '#f59e0b',
              color: '#0b0f19',
              fontSize: '15px',
              fontWeight: 'bold',
              padding: '14px',
              border: 'none',
              borderRadius: '8px',
              cursor: submitting ? 'wait' : 'pointer',
            }}
          >
            {submitting ? 'Signing in…' : 'Sign In to Admin'}
          </button>
        </form>

        <div style={{ textAlign: 'center', marginTop: '20px', fontSize: '12px', color: '#64748b' }}>
          Lost access? Contact the project owner. Admin accounts are created via the seed script.
        </div>

        <div style={{ textAlign: 'center', marginTop: '12px', fontSize: '13px', color: '#94a3b8' }}>
          <Link to="/" style={{ color: '#94a3b8', textDecoration: 'none' }}>
            ← Back to public site
          </Link>
        </div>
      </div>
    </div>
  );
}

export default AdminLoginPage;
