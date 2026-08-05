import { signOut } from './auth.jsx';

const API_BASE = import.meta.env.VITE_API_URL || 'http://localhost:5000/api';
const TOKEN_KEY = 'jaagruk_token';

/**
 * Single HTTP client. All requests go through here so JWT injection and 401
 * handling live in one place.
 *
 *  - Reads token from localStorage and attaches `Authorization: Bearer ...`
 *  - Parses JSON error bodies and throws Error with the server's message
 *  - On 401, signs the user out and dispatches a 'jaagruk:auth-expired' event
 *    so the router can redirect without a circular import
 */
async function request(path, { method = 'GET', body, formData, headers = {} } = {}) {
  const token = localStorage.getItem(TOKEN_KEY);

  const opts = {
    method,
    headers: {
      ...headers,
    },
  };

  if (token) {
    opts.headers.Authorization = `Bearer ${token}`;
  }

  if (formData) {
    // Browser sets Content-Type with the multipart boundary automatically.
    opts.body = formData;
  } else if (body !== undefined) {
    opts.headers['Content-Type'] = 'application/json';
    opts.body = JSON.stringify(body);
  }

  const res = await fetch(`${API_BASE}${path}`, opts);

  if (res.status === 401) {
    // Token is bad/expired. Force sign-out and let the app react.
    signOut();
    window.dispatchEvent(new CustomEvent('jaagruk:auth-expired'));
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
  get: (path) => request(path),
  post: (path, body) => request(path, { method: 'POST', body }),
  postForm: (path, formData) => request(path, { method: 'POST', formData }),
  patch: (path, body) => request(path, { method: 'PATCH', body }),
  del: (path) => request(path, { method: 'DELETE' }),
};

export const TOKEN_STORAGE_KEY = TOKEN_KEY;