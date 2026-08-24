import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { api, ADMIN_TOKEN_STORAGE_KEY } from './api.js';

const AdminAuthContext = createContext(null);

/**
 * Admin-only auth context. Deliberately separate from the citizen
 * `useAuth()` so an admin signing in here never overwrites the active
 * citizen session in localStorage. Tokens live under their own key.
 */
export function AdminAuthProvider({ children }) {
  const [admin, setAdmin] = useState(null);
  const [loading, setLoading] = useState(true);

  // Rehydrate from the admin JWT on mount. If the token is bad, the api
  // client will clear it on 401 and we'll end up null.
  useEffect(() => {
    const token = localStorage.getItem(ADMIN_TOKEN_STORAGE_KEY);
    if (!token) {
      setLoading(false);
      return;
    }
    (async () => {
      try {
        const { user: me } = await api.get('/auth/me');
        // Only treat it as an admin session if the server says so. A citizen
        // JWT sitting under the admin key shouldn't unlock the dashboard.
        if (me?.role === 'admin') {
          setAdmin(me);
        } else {
          localStorage.removeItem(ADMIN_TOKEN_STORAGE_KEY);
        }
      } catch {
        // cleared on 401
      } finally {
        setLoading(false);
      }
    })();
  }, []);

  // If a non-admin token ever sneaks in via a stray 401 we want the same
  // hook the citizen flow uses so api.get can clear the admin slot too.
  useEffect(() => {
    const handler = () => setAdmin(null);
    window.addEventListener('jaagruk:admin-auth-expired', handler);
    return () => window.removeEventListener('jaagruk:admin-auth-expired', handler);
  }, []);

  const loginAsAdmin = useCallback(async (username, password) => {
    const data = await api.post('/auth/login', { username, password });
    if (data.user?.role !== 'admin') {
      // Reject immediately — don't leak the citizen JWT into the admin slot.
      throw new Error('Access denied. This portal is for admins only.');
    }
    localStorage.setItem(ADMIN_TOKEN_STORAGE_KEY, data.token);
    setAdmin(data.user);
    return data.user;
  }, []);

  const logoutAdmin = useCallback(() => {
    localStorage.removeItem(ADMIN_TOKEN_STORAGE_KEY);
    setAdmin(null);
  }, []);

  const value = useMemo(() => ({
    admin,
    loading,
    isAdmin: !!admin,
    loginAsAdmin,
    logoutAdmin,
  }), [admin, loading, loginAsAdmin, logoutAdmin]);

  return <AdminAuthContext.Provider value={value}>{children}</AdminAuthContext.Provider>;
}

export function useAdminAuth() {
  const ctx = useContext(AdminAuthContext);
  if (!ctx) throw new Error('useAdminAuth must be used inside <AdminAuthProvider>');
  return ctx;
}
