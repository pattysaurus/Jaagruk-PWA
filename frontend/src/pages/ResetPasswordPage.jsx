import React from 'react';
import { api } from '../lib/api.js';
import { useNavigate, Link } from 'react-router-dom';

export default function ResetPasswordPage() {
  const [password, setPassword] = React.useState('');
  const [confirmPassword, setConfirmPassword] = React.useState('');
  const [status, setStatus] = React.useState({ type: '', message: '' });
  const [loading, setLoading] = React.useState(false);
  const navigate = useNavigate();

  // Get token from URL query parameters
  const queryParams = new URLSearchParams(window.location.search);
  const token = queryParams.get('token');

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (password !== confirmPassword) {
      setStatus({ type: 'error', message: 'Passwords do not match' });
      return;
    }

    setLoading(true);
    setStatus({ type: '', message: '' });

    try {
      await api.post('/auth/reset-password', { token, newPassword: password });
      setStatus({
        type: 'success',
        message: 'Password has been reset successfully! Redirecting to login...'
      });
      setTimeout(() => navigate('/auth'), 3000);
    } catch (err) {
      setStatus({
        type: 'error',
        message: err.message || 'Invalid or expired token. Please request a new one.'
      });
    } finally {
      setLoading(false);
    }
  };

  if (!token) {
    return (
      <div style={{
        backgroundColor: '#0b0f19',
        color: 'white',
        minHeight: '100vh',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: '20px',
        fontFamily: 'sans-serif'
      }}>
        <div style={{ textAlign: 'center' }}>
          <h1 style={{ color: '#f43f5e' }}>Invalid Link</h1>
          <p style={{ color: '#94a3b8' }}>The reset token is missing from the URL.</p>
          <Link to="/forgot-password" style={{ color: '#38bdf8', textDecoration: 'none' }}>Request a new link</Link>
        </div>
      </div>
    );
  }

  return (
    <div style={{
      backgroundColor: '#0b0f19',
      color: 'white',
      minHeight: '100vh',
      display: 'flex',
      flexDirection: 'column',
      alignItems: 'center',
      justifyContent: 'center',
      padding: '20px',
      fontFamily: 'sans-serif'
    }}>
      <div style={{
        maxWidth: '400px',
        width: '100%',
        backgroundColor: '#161b2a',
        padding: '32px',
        borderRadius: '16px',
        boxShadow: '0 10px 25px rgba(0,0,0,0.3)',
        textAlign: 'center'
      }}>
        <h1 style={{ fontSize: '24px', marginBottom: '12px', color: '#f43f5e' }}>Set New Password</h1>
        <p style={{ color: '#94a3b8', marginBottom: '24px', fontSize: '14px' }}>
          Please enter your new password. It must be at least 8 characters long.
        </p>

        <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
          <div style={{ textAlign: 'left' }}>
            <label style={{ display: 'block', fontSize: '12px', color: '#94a3b8', marginBottom: '4px', marginLeft: '4px' }}>New Password</label>
            <input
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              required
              style={{
                width: '100%',
                padding: '12px',
                borderRadius: '8px',
                border: '1px solid #334155',
                backgroundColor: '#0b0f19',
                color: 'white',
                boxSizing: 'border-box',
                fontSize: '16px'
              }}
            />
          </div>

          <div style={{ textAlign: 'left' }}>
            <label style={{ display: 'block', fontSize: '12px', color: '#94a3b8', marginBottom: '4px', marginLeft: '4px' }}>Confirm New Password</label>
            <input
              type="password"
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              required
              style={{
                width: '100%',
                padding: '12px',
                borderRadius: '8px',
                border: '1px solid #334155',
                backgroundColor: '#0b0f19',
                color: 'white',
                boxSizing: 'border-box',
                fontSize: '16px'
              }}
            />
          </div>

          <button
            type="submit"
            disabled={loading}
            style={{
              backgroundColor: '#f43f5e',
              color: 'white',
              padding: '12px',
              borderRadius: '8px',
              border: 'none',
              fontWeight: '600',
              cursor: loading ? 'not-allowed' : 'pointer',
              opacity: loading ? 0.7 : 1,
              fontSize: '16px',
              transition: 'background 0.2s'
            }}
          >
            {loading ? 'Updating...' : 'Update Password'}
          </button>
        </form>

        {status.message && (
          <div style={{
            marginTop: '20px',
            padding: '12px',
            borderRadius: '8px',
            fontSize: '14px',
            backgroundColor: status.type === 'success' ? 'rgba(16, 185, 129, 0.1)' : 'rgba(244, 63, 94, 0.1)',
            color: status.type === 'success' ? '#10b981' : '#f43f5e',
            border: `1px solid ${status.type === 'success' ? '#10b981' : '#f43f5e'}`
          }}>
            {status.message}
          </div>
        )}
      </div>
    </div>
  );
}
