import { useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../lib/auth.jsx';

/**
 * Tiny landing page. Citizens land here first; if they're already signed in
 * we bounce them straight to the dashboard. Otherwise it's a one-screen brand
 * splash with a CTA into /auth.
 */
export function LandingPage() {
  const { user, loading } = useAuth();
  const navigate = useNavigate();

  useEffect(() => {
    if (!loading && user) {
      navigate('/app', { replace: true });
    }
  }, [user, loading, navigate]);

  return (
    <div style={{
      width: '100%',
      minHeight: '100vh',
      background: '#0b0f19',
      display: 'flex',
      flexDirection: 'column',
      alignItems: 'center',
      justifyContent: 'center',
      padding: '40px',
      textAlign: 'center',
    }}>
      <div style={{
        fontSize: 'clamp(48px, 10vw, 88px)',
        fontWeight: 'bold',
        background: 'linear-gradient(135deg, #f43f5e 0%, #fb7185 100%)',
        WebkitBackgroundClip: 'text',
        WebkitTextFillColor: 'transparent',
        marginBottom: '24px',
        letterSpacing: '-0.02em',
      }}>
        JAAGRUK 🔥
      </div>
      <div style={{ fontSize: '20px', color: '#f8fafc', marginBottom: '32px', fontWeight: '300', maxWidth: '600px' }}>
        The Decentralized Municipal Observability Network of Delhi
      </div>
      <button
        onClick={() => navigate('/auth')}
        style={{
          padding: '18px 44px',
          background: '#f43f5e',
          color: 'white',
          fontSize: '18px',
          fontWeight: 'bold',
          border: 'none',
          borderRadius: '12px',
          cursor: 'pointer',
          boxShadow: '0 0 30px rgba(244, 63, 94, 0.4)',
        }}
        onMouseEnter={(e) => (e.currentTarget.style.transform = 'scale(1.05)')}
        onMouseLeave={(e) => (e.currentTarget.style.transform = 'scale(1)')}
      >
        Become Jaagruk ➔
      </button>
    </div>
  );
}