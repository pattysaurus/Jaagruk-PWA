import { useState } from 'react';
import { useNavigate, Link } from 'react-router-dom';
import { useAuth } from '../lib/auth.jsx';

const AGE_BRACKETS = ['Under 18', '18-25', '26-45', '46-60', '60+'];
const LOCALITIES = ['South Delhi', 'North Delhi', 'East Delhi', 'West Delhi', 'Central New Delhi'];

const USERNAME_RE = /^[a-zA-Z0-9_]{3,30}$/;

/**
 * Citizen auth page. Tabbed: Sign Up / Sign In. Successful auth navigates
 * to /app. Validation is mirrored from the backend so we can catch obvious
 * mistakes before hitting the network.
 */
export function AuthPage() {
  const [mode, setMode] = useState('signup'); // 'signup' | 'signin'
  const [form, setForm] = useState({
    username: '',
    email: '',
    password: '',
    confirmPassword: '',
    ageBracket: '',
    locality: '',
  });
  const [error, setError] = useState(null);
  const [submitting, setSubmitting] = useState(false);
  const { login, signup, user } = useAuth();
  const navigate = useNavigate();

  // If already logged in, bounce to the app.
  if (user) {
    navigate('/app', { replace: true });
  }

  const update = (key) => (e) => {
    setForm({ ...form, [key]: e.target.value });
    setError(null);
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError(null);

    if (!USERNAME_RE.test(form.username)) {
      setError('Username must be 3-30 characters, letters/numbers/underscore only');
      return;
    }
    if (form.password.length < 8) {
      setError('Password must be at least 8 characters');
      return;
    }

    if (mode === 'signup') {
      if (!form.email || !/^\S+@\S+\.\S+$/.test(form.email)) {
        setError('A valid email address is required');
        return;
      }
      if (form.password !== form.confirmPassword) {
        setError('Passwords do not match');
        return;
      }
      if (!form.ageBracket) {
        setError('Please select an age bracket');
        return;
      }
      if (!form.locality) {
        setError('Please select a locality');
        return;
      }
    }

    setSubmitting(true);
    try {
      if (mode === 'signup') {
        await signup({
          username: form.username,
          email: form.email,
          password: form.password,
          ageBracket: form.ageBracket,
          locality: form.locality,
        });
      } else {
        await login(form.username, form.password);
      }
      navigate('/app', { replace: true });
    } catch (err) {
      setError(err.message || 'Something went wrong');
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
        maxWidth: '500px',
        background: 'rgba(17, 24, 39, 0.85)',
        backdropFilter: 'blur(12px)',
        border: '1px solid #374151',
        borderRadius: '14px',
        padding: '48px',
        boxShadow: '0 0 20px rgba(244, 63, 94, 0.1)',
      }}>
        <div style={{ fontSize: '32px', fontWeight: 'bold', color: '#f43f5e', marginBottom: '8px', textAlign: 'center' }}>
          JAAGRUK 🔥
        </div>
        <div style={{ fontSize: '14px', color: '#94a3b8', marginBottom: '32px', textAlign: 'center' }}>
          {mode === 'signup' ? 'Create your anonymous civic identity' : 'Welcome back'}
        </div>

        {/* Tab toggle */}
        <div style={{
          display: 'flex',
          gap: '4px',
          marginBottom: '24px',
          background: 'rgba(15, 23, 42, 0.6)',
          border: '1px solid #1e2d45',
          borderRadius: '10px',
          padding: '4px',
        }}>
          {[
            { id: 'signup', label: 'Sign Up' },
            { id: 'signin', label: 'Sign In' },
          ].map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => { setMode(tab.id); setError(null); }}
              style={{
                flex: 1,
                padding: '10px',
                background: mode === tab.id ? '#f43f5e' : 'transparent',
                border: 'none',
                borderRadius: '8px',
                color: mode === tab.id ? 'white' : '#94a3b8',
                fontWeight: mode === tab.id ? '600' : '400',
                cursor: 'pointer',
                fontSize: '14px',
              }}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <form onSubmit={handleSubmit}>
          <div style={{ marginBottom: '16px' }}>
            <label style={{ display: 'block', color: '#f8fafc', marginBottom: '8px', fontSize: '13px', fontWeight: '500' }}>
              Username
            </label>
            <input
              type="text"
              value={form.username}
              onChange={update('username')}
              placeholder="e.g., jaagruk_southdelhi"
              style={inputStyle}
              autoFocus
              autoComplete="username"
            />
          </div>

          {mode === 'signup' && (
            <div style={{ marginBottom: '16px' }}>
              <label style={{ display: 'block', color: '#f8fafc', marginBottom: '8px', fontSize: '13px', fontWeight: '500' }}>
                Email Address
              </label>
              <input
                type="email"
                value={form.email}
                onChange={update('email')}
                placeholder="name@example.com"
                style={inputStyle}
                autoComplete="email"
              />
            </div>
          )}

          <div style={{ marginBottom: '16px' }}>
            <label style={{ display: 'block', color: '#f8fafc', marginBottom: '8px', fontSize: '13px', fontWeight: '500' }}>
              Password
            </label>
            <input
              type="password"
              value={form.password}
              onChange={update('password')}
              placeholder="At least 8 characters"
              style={inputStyle}
              autoComplete={mode === 'signup' ? 'new-password' : 'current-password'}
            />
          </div>

          {mode === 'signup' && (
            <>
              <div style={{ marginBottom: '16px' }}>
                <label style={{ display: 'block', color: '#f8fafc', marginBottom: '8px', fontSize: '13px', fontWeight: '500' }}>
                  Confirm password
                </label>
                <input
                  type="password"
                  value={form.confirmPassword}
                  onChange={update('confirmPassword')}
                  placeholder="Repeat your password"
                  style={inputStyle}
                  autoComplete="new-password"
                />
              </div>

              <div style={{ marginBottom: '16px' }}>
                <label style={{ display: 'block', color: '#f8fafc', marginBottom: '8px', fontSize: '13px', fontWeight: '500' }}>
                  Age bracket
                </label>
                <select
                  value={form.ageBracket}
                  onChange={update('ageBracket')}
                  style={inputStyle}
                >
                  <option value="">Select...</option>
                  {AGE_BRACKETS.map((a) => (
                    <option key={a} value={a}>{a}</option>
                  ))}
                </select>
              </div>

              <div style={{ marginBottom: '20px' }}>
                <label style={{ display: 'block', color: '#f8fafc', marginBottom: '8px', fontSize: '13px', fontWeight: '500' }}>
                  Delhi locality
                </label>
                <select
                  value={form.locality}
                  onChange={update('locality')}
                  style={inputStyle}
                >
                  <option value="">Select...</option>
                  {LOCALITIES.map((l) => (
                    <option key={l} value={l}>{l}</option>
                  ))}
                </select>
              </div>
            </>
          )}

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
              background: submitting ? 'rgba(244, 63, 94, 0.5)' : '#f43f5e',
              color: 'white',
              fontSize: '15px',
              fontWeight: 'bold',
              padding: '14px',
              border: 'none',
              borderRadius: '8px',
              cursor: submitting ? 'wait' : 'pointer',
              marginBottom: '12px',
            }}
          >
            {submitting ? 'Please wait…' : (mode === 'signup' ? 'Register & Sign In' : 'Sign In')}
          </button>

          {mode === 'signin' && (
            <div style={{ textAlign: 'center', marginTop: '12px' }}>
              <Link to="/forgot-password" style={{ color: '#94a3b8', fontSize: '13px', textDecoration: 'none' }}>
                Forgot password?
              </Link>
            </div>
          )}
        </form>

        <div style={{ textAlign: 'center', marginTop: '16px', fontSize: '13px', color: '#94a3b8' }}>
          <Link to="/" style={{ color: '#94a3b8', textDecoration: 'none' }}>
            ← Back to landing
          </Link>
        </div>
      </div>
    </div>
  );
}
