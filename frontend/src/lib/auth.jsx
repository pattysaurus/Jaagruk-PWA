import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { api, TOKEN_STORAGE_KEY, REFRESH_TOKEN_STORAGE_KEY } from './api.js';

const AuthContext = createContext(null);

/**
 * Citizen auth state. Admin sessions live in a separate context
 * (`AdminAuthProvider` / `useAdminAuth`) with its own token slot so the
 * two never overwrite each other.
 */
export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(true);

  // Rehydrate from stored JWT on mount. If the token is invalid, the api
  // client clears it on 401 and we end up with user=null.
  useEffect(() => {
    const token = localStorage.getItem(TOKEN_STORAGE_KEY);
    if (!token) {
      setLoading(false);
      return;
    }
    (async () => {
      try {
        const { user: me } = await api.get('/auth/me');
        setUser(me);
      } catch {
        // api.get cleared the token on 401; just leave user null
      } finally {
        setLoading(false);
      }
    })();
  }, []);

  // Citizen-only auth expiry.
  useEffect(() => {
    const handler = () => setUser(null);
    window.addEventListener('jaagruk:auth-expired', handler);
    return () => window.removeEventListener('jaagruk:auth-expired', handler);
  }, []);

  const handleAuthResponse = useCallback(({ accessToken, user: u }) => {
    localStorage.setItem(TOKEN_STORAGE_KEY, accessToken);
    setUser(u);
  }, []);

  const login = useCallback(async (username, password) => {
    const data = await api.post('/auth/login', { username, password });
    handleAuthResponse(data);
    return data.user;
  }, [handleAuthResponse]);

  const signup = useCallback(async (payload) => {
    const data = await api.post('/auth/signup', payload);
    handleAuthResponse(data);
    return data.user;
  }, [handleAuthResponse]);

  const logout = useCallback(() => {
    localStorage.removeItem(TOKEN_STORAGE_KEY);
    setUser(null);
  }, []);

  // Pull a fresh user doc from the backend and update the context. Used by
  // the profile-edit flow after a successful PATCH so the UI reflects the
  // new username / bio / avatar without a full sign-out / sign-in cycle.
  const refreshUser = useCallback(async () => {
    const { user: me } = await api.get('/auth/me');
    setUser(me);
    return me;
  }, []);

  const value = useMemo(() => ({
    user,
    loading,
    isAdmin: user?.role === 'admin',
    login,
    signup,
    logout,
    refreshUser,
  }), [user, loading, login, signup, logout, refreshUser]);

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside <AuthProvider>');
  return ctx;
}
