import React, { useState, useEffect } from 'react';
import { api } from '../lib/api.js';
import { normalizeIssue } from '../MainApp.jsx'; // Note: We might need to export normalizeIssue from MainApp

const DigestView = ({ setSelectedIssueId }) => {
  const [digestData, setDigestData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  useEffect(() => {
    (async () => {
      try {
        const data = await api.get('/issues/digest');
        setDigestData(data);
      } catch (err) {
        setError(err.message);
      } finally {
        setLoading(false);
      }
    })();
  }, []);

  if (loading) {
    return (
      <div style={{ display: 'flex', justifyContent: 'center', alignItems: 'center', height: '80vh', color: '#f43f5e', fontSize: '18px', fontWeight: 'bold' }}>
        Loading Daily Digest... 📰
      </div>
    );
  }

  if (error) {
    return (
      <div style={{ textAlign: 'center', padding: '40px', color: '#fb7185' }}>
        <h2>Failed to load digest</h2>
        <p>{error}</p>
      </div>
    );
  }

  const { departmentStats, trendingLocalities, recentSuccesses, hotTopics, generatedAt } = digestData;

  // Styles shared with MainApp (usually these would be in a theme file)
  const cardBase = {
    background: 'rgba(17, 24, 39, 0.85)',
    backdropFilter: 'blur(12px)',
    border: '1px solid #1e2d45',
    borderRadius: '14px',
    padding: '20px',
    boxShadow: '0 4px 24px rgba(0,0,0,0.3)',
    color: '#f8fafc'
  };

  const getStatusColor = (status) => {
    switch (status) {
      case 'Pending Verification': return '#94a3b8';
      case 'Escalated to Ministry': return '#f59e0b';
      case 'Resolved': return '#10b981';
      default: return '#94a3b8';
    }
  };

  return (
    <div style={{
      display: 'flex',
      flexDirection: 'column',
      gap: '24px',
      maxWidth: '1200px',
      margin: '0 auto',
      padding: '0 16px',
      width: '100%',
      boxSizing: 'border-box',
      minHeight: '100vh'
    }}>
      {/* MAIN COLUMN */}
      <div style={{ display: 'flex', flexDirection: 'column', gap: '24px', width: '100%' }}>

        {/* Masthead */}
        <div style={{
          borderBottom: '4px double #f43f5e',
          paddingBottom: '10px',
          marginBottom: '10px',
          textAlign: 'center'
        }}>
          <h1 style={{
            fontSize: 'clamp(32px, 8vw, 48px)',
            fontWeight: '900',
            margin: 0,
            color: '#f8fafc',
            textTransform: 'uppercase',
            letterSpacing: '-2px',
            fontFamily: 'serif',
            textAlign: 'center'
          }}>
            JAAGRUK DAILY
          </h1>
          <div style={{
            display: 'flex',
            justifyContent: 'space-between',
            fontSize: '14px',
            color: '#94a3b8',
            fontWeight: '600',
            borderTop: '1px solid #1e2d45',
            paddingTop: '5px',
            marginTop: '5px'
          }}>
            <span>DELHI CIVIC EDITION</span>
            <span>{new Date(generatedAt).toLocaleDateString(undefined, { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' })}</span>
            <span>VOL. I — NO. 1</span>
          </div>
        </div>

        {/* Featured Section */}
        <div style={{ ...cardBase, borderLeft: '6px solid #f43f5e' }}>
          <div style={{ color: '#f43f5e', fontWeight: 'bold', fontSize: '12px', textTransform: 'uppercase', marginBottom: '8px' }}>
            🔥 Most Urgent Issue
          </div>
          {/* Use the most urgent issue from the first department as the lead story, or find global most urgent */}
          {(() => {
            const allUrgent = departmentStats.map(d => d.mostUrgentIssue).filter(Boolean);
            const lead = allUrgent.sort((a, b) => (b.votes || 0) - (a.votes || 0))[0];
            if (!lead) return <p>No urgent reports today.</p>;
            return (
              <div style={{ display: 'flex', gap: '20px', flexWrap: 'wrap' }}>
                {lead.image && (
                  <img src={lead.image} alt="" style={{ width: '100%', maxWidth: '300px', height: 'auto', aspectRatio: '3/2', objectFit: 'cover', borderRadius: '8px' }} />
                )}
                <div style={{ flex: 1 }}>
                  <h2 style={{ fontSize: '24px', margin: '0 0 10px 0', color: '#f8fafc' }}>{lead.title || lead.description.substring(0, 60) + '...'}</h2>
                  <p style={{ color: '#cbd5e1', lineHeight: '1.6', marginBottom: '15px' }}>{lead.description}</p>
                  <div style={{ display: 'flex', gap: '10px', alignItems: 'center' }}>
                    <span style={{ padding: '4px 8px', background: getStatusColor(lead.status) + '25', color: getStatusColor(lead.status), borderRadius: '4px', fontSize: '12px', fontWeight: 'bold' }}>
                      {lead.status}
                    </span>
                    <span style={{ fontSize: '12px', color: '#64748b' }}>📍 {lead.extra?.locality}</span>
                  </div>
                </div>
                <button
                  onClick={() => setSelectedIssueId(lead.id)}
                  style={{
                    padding: '8px 16px', background: '#f43f5e', color: 'white',
                    border: 'none', borderRadius: '6px', cursor: 'pointer', fontWeight: 'bold',
                    marginTop: '10px', width: '100%', textAlign: 'center'
                  }}
                >
                  View Details ↗
                </button>
              </div>
            );
          })()}
        </div>

        {/* Department Health Grid */}
        <div>
          <h3 style={{ color: '#f8fafc', marginBottom: '16px', fontSize: '20px' }}>🏛️ Agency Health Monitor</h3>
          <div style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fill, minmax(240px, 1fr))',
            gap: '16px'
          }}>
            {departmentStats.map(dept => (
              <div key={dept.department} style={{ ...cardBase, display: 'flex', flexDirection: 'column', justifyContent: 'space-between' }}>
                <div>
                  <div style={{ fontSize: '16px', fontWeight: 'bold', color: '#f8fafc', marginBottom: '4px' }}>{dept.department}</div>
                  <div style={{ fontSize: '12px', color: '#94a3b8', marginBottom: '12px' }}>{dept.count} active reports</div>
                </div>
                {dept.mostUrgentIssue && (
                  <div
                    onClick={() => setSelectedIssueId(dept.mostUrgentIssue.id)}
                    style={{
                      fontSize: '13px', color: '#cbd5e1', padding: '8px',
                      background: 'rgba(0,0,0,0.3)', borderRadius: '6px',
                      cursor: 'pointer', border: '1px solid #1e2d45'
                    }}
                  >
                    <strong>Urgent:</strong> {dept.mostUrgentIssue.description.substring(0, 40)}...
                  </div>
                )}
              </div>
            ))}
          </div>
        </div>

        {/* Success Gallery */}
        <div>
          <h3 style={{ color: '#10b981', marginBottom: '16px', fontSize: '20px' }}>✅ Recent Wins</h3>
          <div style={{ display: 'flex', gap: '16px', overflowX: 'auto', paddingBottom: '10px' }}>
            {recentSuccesses.length === 0 ? (
              <p style={{ color: '#4b5563' }}>No resolutions in the last 48 hours.</p>
            ) : (
              recentSuccesses.map(issue => (
                <div key={issue.id} style={{ ...cardBase, minWidth: '260px', cursor: 'pointer' }} onClick={() => setSelectedIssueId(issue.id)}>
                  <img src={issue.image} alt="" style={{ width: '100%', height: '120px', objectFit: 'cover', borderRadius: '8px', marginBottom: '10px' }} />
                  <div style={{ fontSize: '13px', fontWeight: 'bold', color: '#f8fafc', marginBottom: '5px' }}>{issue.extra?.locality}</div>
                  <div style={{ fontSize: '12px', color: '#94a3b8', lineHeight: '1.4' }}>{issue.description.substring(0, 60)}...</div>
                </div>
              ))
            )}
          </div>
        </div>
      </div>

      {/* SIDEBAR */}
      <div style={{ display: 'flex', flexDirection: 'column', gap: '24px' }}>

        {/* Trending Localities */}
        <div style={{ ...cardBase }}>
          <h4 style={{ color: '#f59e0b', margin: '0 0 16px 0', fontSize: '16px', fontWeight: 'bold' }}>📍 Hotspots</h4>
          <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
            {trendingLocalities.map((loc, idx) => (
              <div key={loc.locality} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: '14px' }}>
                <span style={{ color: '#cbd5e1' }}>{idx + 1}. {loc.locality}</span>
                <span style={{ background: 'rgba(245,158,11,0.2)', color: '#f59e0b', padding: '2px 8px', borderRadius: '10px', fontSize: '11px', fontWeight: 'bold' }}>
                  {loc.count}
                </span>
              </div>
            ))}
          </div>
        </div>

        {/* Hot Topics / Discussion */}
        <div style={{ ...cardBase }}>
          <h4 style={{ color: '#38bdf8', margin: '0 0 16px 0', fontSize: '16px', fontWeight: 'bold' }}>💬 Most Discussed</h4>
          <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
            {hotTopics.length === 0 ? (
              <p style={{ color: '#4b5563', fontSize: '13px' }}>No active discussions.</p>
            ) : (
              hotTopics.map(issue => (
                <div
                  key={issue.id}
                  onClick={() => setSelectedIssueId(issue.id)}
                  style={{
                    fontSize: '13px', color: '#cbd5e1', cursor: 'pointer',
                    padding: '8px', borderRadius: '6px', transition: 'background 0.2s',
                    borderBottom: '1px solid #1e2d45'
                  }}
                  onMouseEnter={(e) => e.currentTarget.style.background = 'rgba(255,255,255,0.05)'}
                  onMouseLeave={(e) => e.currentTarget.style.background = 'transparent'}
                >
                  <div style={{ fontWeight: 'bold', marginBottom: '4px' }}>{issue.description.substring(0, 40)}...</div>
                  <div style={{ fontSize: '11px', color: '#38bdf8' }}>💬 {issue.commentCount} comments</div>
                </div>
              ))
            )}
          </div>
        </div>
      </div>
    </div>
  );
};

export default DigestView;
