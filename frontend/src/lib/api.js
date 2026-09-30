const API_BASE = import.meta.env.VITE_API_URL || 'http://localhost:5000/api';
const TOKEN_KEY = 'jaagruk_token';
export const TOKEN_STORAGE_KEY = TOKEN_KEY;
export const REFRESH_TOKEN_STORAGE_KEY = 'jaagruk_refresh_token';
export const ADMIN_TOKEN_STORAGE_KEY = 'jaagruk_admin_token';
export const ADMIN_REFRESH_TOKEN_STORAGE_KEY = 'jaagruk_admin_refresh_token';

/**
 * Which storage key to use for the Authorization header. Defaults to the
 * citizen token; admin endpoints pass `audience: 'admin'` so their 401s
 * don't clear the citizen session and vice-versa.
 */
function readToken(audience = 'citizen') {
  return audience === 'admin'
    ? localStorage.getItem(ADMIN_TOKEN_STORAGE_KEY)
    : localStorage.getItem(TOKEN_KEY);
}

function dispatchExpired(audience) {
  // Clear only the slot that expired — citizen 401s never nuke admin tokens.
  if (audience === 'admin') {
    localStorage.removeItem(ADMIN_TOKEN_STORAGE_KEY);
    window.dispatchEvent(new CustomEvent('jaagruk:admin-auth-expired'));
  } else {
    localStorage.removeItem(TOKEN_KEY);
    window.dispatchEvent(new CustomEvent('jaagruk:auth-expired'));
  }
}

let isRefreshing = false;
let refreshQueue = [];

async function handleRefresh(audience) {
  const res = await fetch(`${API_BASE}/auth/refresh`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
  });

  if (!res.ok) throw new Error('Refresh failed');

  const { accessToken } = await res.json();

  if (audience === 'admin') {
    localStorage.setItem(ADMIN_TOKEN_STORAGE_KEY, accessToken);
  } else {
    localStorage.setItem(TOKEN_KEY, accessToken);
  }

  return accessToken;
}

async function request(path, { method = 'GET', body, formData, headers = {}, audience = 'citizen' } = {}) {
  const token = readToken(audience);

  const opts = {
    method,
    headers: { ...headers },
    credentials: 'include',
  };


  if (token) opts.headers.Authorization = `Bearer ${token}`;

  if (formData) {
    opts.body = formData;
  } else if (body !== undefined) {
    opts.headers['Content-Type'] = 'application/json';
    opts.body = JSON.stringify(body);
  }

  let res = await fetch(`${API_BASE}${path}`, opts);

  // Handle token expiration
  if (res.status === 401) {
    const errorData = await res.clone().json().catch(() => ({}));
    if (errorData.code === 'token_expired') {
      try {
        if (!isRefreshing) {
          isRefreshing = true;
          const newToken = await handleRefresh(audience);
          isRefreshing = false;

          // Update opts for the current retry
          opts.headers.Authorization = `Bearer ${newToken}`;
          res = await fetch(`${API_BASE}${path}`, opts);
        } else {
          // Wait for the current refresh to complete
          await new Promise((resolve) => {
            refreshQueue.push({ resolve });
          });

          const newToken = readToken(audience);
          opts.headers.Authorization = `Bearer ${newToken}`;
          res = await fetch(`${API_BASE}${path}`, opts);
        }
      } catch (refreshErr) {
        dispatchExpired(audience);
        throw refreshErr;
      } finally {
        if (!isRefreshing && refreshQueue.length > 0) {
          while (refreshQueue.length > 0) {
            const { resolve } = refreshQueue.shift();
            resolve();
          }
        }
      }
    } else {
      // Other 401s (invalid credentials, etc.) just expire session
      dispatchExpired(audience);
    }
  }

  if (!res.ok) {
    let message = `Request failed: ${res.status}`;
    try {
      const err = await res.json();
      if (err?.message) message = err.message;
      else if (err?.error) message = err.error;
    } catch {
      // body wasn't JSON; keep default message
    }
    const error = new Error(message);
    error.status = res.status;
    throw error;
  }

  if (res.status === 204) return null;
  return res.json();
}

export const api = {
  get: (path, opts) => request(path, { ...opts, method: 'GET' }),
  post: (path, body, opts) => request(path, { ...opts, method: 'POST', body }),
  postForm: (path, formData, opts) => request(path, { ...opts, method: 'POST', formData }),
  patch: (path, body, opts) => request(path, { ...opts, method: 'PATCH', body }),
  del: (path, opts) => request(path, { ...opts, method: 'DELETE' }),
};
