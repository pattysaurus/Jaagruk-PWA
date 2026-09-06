import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAdminAuth } from '../lib/adminAuth.jsx';
import { api } from '../lib/api.js';
import { confirm } from '../lib/confirm.jsx';

// Every admin request rides the admin token slot so its 401 handler clears
// the admin session without touching the citizen JWT.
const ADMIN = { audience: 'admin' };

/**
 * Status taxonomy mirrors the backend enum. Kept here (not imported) so the
 * dashboard doesn't break if the backend file moves.
 */
const STATUSES = [
  'Pending Verification',
  'Escalated to Ministry',
  'Resolved',
];

const STATUS_COLORS = {
  'Pending Verification': '#94a3b8',
  'Escalated to Ministry': '#f59e0b',
  'Resolved': '#10b981',
};

const STATUS_BG = {
  'Pending Verification': 'rgba(148, 163, 184, 0.12)',
  'Escalated to Ministry': 'rgba(245, 158, 11, 0.15)',
  'Resolved': 'rgba(16, 185, 129, 0.15)',
};

const TABS = [
  { id: 'issues', label: '📋 Issues' },
  { id: 'users', label: '👥 Users' },
  { id: 'banned', label: '🚫 Banned' },
  { id: 'audit', label: '📜 Audit' },
];

/**
 * Shape an Issue API response into the form the dashboard renders.
 * Backend returns `flags.aiGenerated` and a `userWhoReported` we pull from
 * `extra`.
 */
function normalizeIssue(raw) {
  return {
    id: raw.id,
    userId: raw.userId,
    title: raw.title,
    description: raw.description,
    image: raw.image,
    department: raw.department || 'MCD',
    category: raw.extra?.category || 'Other',
    locality: raw.extra?.locality || 'Unknown',
    address: raw.extra?.address || '',
    userWhoReported: raw.extra?.userWhoReported || 'Anonymous',
    votes: raw.votes ?? 0,
    status: raw.status || 'Pending Verification',
    pendingResolution: !!raw.pendingResolution,
    aiGenerated: !!raw.flags?.aiGenerated,
    createdAt: raw.createdAt,
  };
}

/**
 * Admin moderation surface. Replaces the old placeholder. Three tabs:
 *   - Issues: list, search, status-filter, status dropdown, AI flag toggle,
 *     delete (with confirm)
 *   - Users: list with stats, ban / unban (with reason prompt on ban)
 *   - Banned: filtered users tab — short cut, no extra state
 *
 * All destructive actions (delete, ban) are confirmed via the global
 * `confirm()` modal mounted in App.jsx.
 */
export default function AdminDashboard() {
  const { admin, logoutAdmin } = useAdminAuth();
  const navigate = useNavigate();

  const [tab, setTab] = useState('issues');
  const [issues, setIssues] = useState([]);
  const [issuesLoading, setIssuesLoading] = useState(true);
  const [issuesError, setIssuesError] = useState(null);

  const [users, setUsers] = useState([]);
  const [usersLoading, setUsersLoading] = useState(true);
  const [usersError, setUsersError] = useState(null);
  const [auditLogs, setAuditLogs] = useState([]);
  const [auditLoading, setAuditLoading] = useState(true);
  const [auditError, setAuditError] = useState(null);

  const [issueSearch, setIssueSearch] = useState('');
  const [issueStatusFilter, setIssueStatusFilter] = useState('All');
  const [issueDepartmentFilter, setIssueDepartmentFilter] = useState('All');
  const [issuePendingFilter, setIssuePendingFilter] = useState('All');
  const [userSearch, setUserSearch] = useState('');

  const [pendingIssueIds, setPendingIssueIds] = useState(() => new Set());
  const [pendingUserIds, setPendingUserIds] = useState(() => new Set());
  const [banner, setBanner] = useState(null); // { tone, text }

  // ----- LOAD ISSUES -----
  const loadIssues = async () => {
    setIssuesLoading(true);
    setIssuesError(null);
    try {
      const data = await api.get('/admin/issues', ADMIN);
      setIssues(data.map(normalizeIssue));
    } catch (err) {
      setIssuesError(err.message);
    } finally {
      setIssuesLoading(false);
    }
  };

  // ----- LOAD USERS -----
  const loadUsers = async () => {
    setUsersLoading(true);
    setUsersError(null);
    try {
      const data = await api.get('/admin/users', ADMIN);
      setUsers(data);
    } catch (err) {
      setUsersError(err.message);
    } finally {
      setUsersLoading(false);
    }
  };

  // ----- LOAD AUDIT LOGS -----
  const loadAuditLogs = async () => {
    setAuditLoading(true);
    setAuditError(null);
    try {
      const data = await api.get('/admin/audit', ADMIN);
      setAuditLogs(data);
    } catch (err) {
      setAuditError(err.message);
    } finally {
      setAuditLoading(false);
    }
  };

  useEffect(() => { loadIssues(); }, []);
  useEffect(() => { if (tab !== 'issues') loadUsers(); }, [tab]);
  useEffect(() => { if (tab === 'audit') loadAuditLogs(); }, [tab]);

  // ----- ISSUE ACTIONS -----
  const handleStatusChange = async (issueId, newStatus) => {
    setPendingIssueIds((prev) => new Set(prev).add(issueId));
    // Optimistic update
    const prevIssues = issues;
    setIssues((curr) =>
      curr.map((i) => (i.id === issueId ? { ...i, status: newStatus } : i))
    );
    try {
      const updated = await api.patch(`/admin/issues/${issueId}/status`, { status: newStatus }, ADMIN);
      setIssues((curr) =>
        curr.map((i) => (i.id === issueId ? { ...i, ...normalizeIssue(updated) } : i))
      );
      setBanner({ tone: 'success', text: `Status set to "${newStatus}".` });
    } catch (err) {
      // Roll back
      setIssues(prevIssues);
      setBanner({ tone: 'error', text: err.message || 'Could not change status.' });
    } finally {
      setPendingIssueIds((prev) => {
        const next = new Set(prev);
        next.delete(issueId);
        return next;
      });
      setTimeout(() => setBanner(null), 3500);
    }
  };

  const handleToggleAi = async (issueId, currentValue) => {
    setPendingIssueIds((prev) => new Set(prev).add(issueId));
    const prevIssues = issues;
    setIssues((curr) =>
      curr.map((i) => (i.id === issueId ? { ...i, aiGenerated: !currentValue } : i))
    );
    try {
      const updated = await api.patch(`/admin/issues/${issueId}/flags`, {
        aiGenerated: !currentValue,
      }, ADMIN);
      setIssues((curr) =>
        curr.map((i) => (i.id === issueId ? { ...i, ...normalizeIssue(updated) } : i))
      );
      setBanner({
        tone: 'success',
        text: !currentValue ? 'Flagged as AI-generated.' : 'AI flag cleared.',
      });
    } catch (err) {
      setIssues(prevIssues);
      setBanner({ tone: 'error', text: err.message || 'Could not toggle flag.' });
    } finally {
      setPendingIssueIds((prev) => {
        const next = new Set(prev);
        next.delete(issueId);
        return next;
      });
      setTimeout(() => setBanner(null), 3500);
    }
  };

  const handleDeleteIssue = async (issue) => {
    const res = await confirm({
      title: 'Delete this issue?',
      message: `"${issue.title}" will be removed from the public ledger. The image will also be deleted from cloud storage. This cannot be undone.`,
      confirmText: 'Delete issue',
      variant: 'danger',
    });
    if (!res.confirmed) return;

    setPendingIssueIds((prev) => new Set(prev).add(issue.id));
    try {
      await api.del(`/admin/issues/${issue.id}`, ADMIN);
      setIssues((curr) => curr.filter((i) => i.id !== issue.id));
      setBanner({ tone: 'success', text: 'Issue deleted.' });
    } catch (err) {
      setBanner({ tone: 'error', text: err.message || 'Could not delete issue.' });
    } finally {
      setPendingIssueIds((prev) => {
        const next = new Set(prev);
        next.delete(issue.id);
        return next;
      });
      setTimeout(() => setBanner(null), 3500);
    }
  };

  // ----- USER ACTIONS -----
  const handleBanToggle = async (targetUser) => {
    const isCurrentlyBanned = !!targetUser.isBanned;

    const res = await confirm({
      title: isCurrentlyBanned ? `Unban ${targetUser.username}?` : `Ban ${targetUser.username}?`,
      message: isCurrentlyBanned
        ? 'They will regain the ability to log in, post issues, and upvote.'
        : 'They will be unable to log in, post issues, or upvote. Their existing content will remain visible. This action can be reversed.',
      confirmText: isCurrentlyBanned ? 'Unban user' : 'Ban user',
      variant: isCurrentlyBanned ? 'warning' : 'danger',
      reasonLabel: isCurrentlyBanned ? null : 'Reason (optional, shown to the user)',
      reasonPlaceholder: 'e.g., Repeated spam after warning',
      reasonRequired: false,
    });
    if (!res.confirmed) return;

    setPendingUserIds((prev) => new Set(prev).add(targetUser.id));
    try {
      const updated = await api.patch(`/admin/users/${targetUser.id}/ban`, {
        banned: !isCurrentlyBanned,
        reason: res.reason || undefined,
      }, ADMIN);
      setUsers((curr) =>
        curr.map((u) => (u.id === targetUser.id ? { ...u, ...updated } : u))
      );
      setBanner({
        tone: 'success',
        text: isCurrentlyBanned ? `${targetUser.username} has been unbanned.` : `${targetUser.username} has been banned.`,
      });
    } catch (err) {
      setBanner({ tone: 'error', text: err.message || 'Could not update ban status.' });
    } finally {
      setPendingUserIds((prev) => {
        const next = new Set(prev);
        next.delete(targetUser.id);
        return next;
      });
      setTimeout(() => setBanner(null), 3500);
    }
  };

  const handleLogout = () => {
    logoutAdmin();
    navigate('/admin');
  };

  // ----- DERIVED LISTS -----
  const filteredIssues = useMemo(() => {
    const term = issueSearch.trim().toLowerCase();
    return issues.filter((i) => {
      if (issueStatusFilter !== 'All' && i.status !== issueStatusFilter) return false;
      if (issueDepartmentFilter !== 'All' && i.department !== issueDepartmentFilter) return false;
      if (issuePendingFilter === 'true' && !i.pendingResolution) return false;
      if (issuePendingFilter === 'false' && i.pendingResolution) return false;
      if (!term) return true;
      return (
        i.title.toLowerCase().includes(term) ||
        i.description.toLowerCase().includes(term) ||
        i.locality.toLowerCase().includes(term) ||
        i.address.toLowerCase().includes(term) ||
        i.userWhoReported.toLowerCase().includes(term)
      );
    });
  }, [issues, issueSearch, issueStatusFilter, issueDepartmentFilter, issuePendingFilter]);

  const filteredUsers = useMemo(() => {
    const term = userSearch.trim().toLowerCase();
    const base = tab === 'banned' ? users.filter((u) => u.isBanned) : users;
    if (!term) return base;
    return base.filter((u) => u.username.toLowerCase().includes(term));
  }, [users, userSearch, tab]);

  // ----- STYLE TOKENS -----
  const cardStyle = {
    background: 'rgba(17, 24, 39, 0.85)',
    border: '1px solid #1e2d45',
    borderRadius: '12px',
    padding: '16px',
  };

  const inputStyle = {
    width: '100%',
    padding: '10px 14px',
    background: 'rgba(15, 23, 42, 0.6)',
    border: '1px solid #374151',
    borderRadius: '8px',
    color: '#f8fafc',
    fontSize: '13px',
    outline: 'none',
    boxSizing: 'border-box',
    fontFamily: 'inherit',
  };

  return (
    <div style={{ minHeight: '100vh', background: '#0b0f19', color: '#f8fafc', fontFamily: 'inherit' }}>
      <header style={{
        padding: '20px 32px',
        borderBottom: '1px solid #1e2d45',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        gap: '16px',
        background: 'rgba(11, 15, 25, 0.9)',
        backdropFilter: 'blur(12px)',
        position: 'sticky',
        top: 0,
        zIndex: 100,
      }}>
        <div>
          <div style={{ fontSize: '20px', fontWeight: 'bold', color: '#f43f5e' }}>
            JAAGRUK Admin 🔥
          </div>
          <div style={{ fontSize: '12px', color: '#94a3b8', marginTop: '4px' }}>
            Signed in as <strong>{admin?.username}</strong> (role: admin)
          </div>
        </div>
        <button
          onClick={handleLogout}
          style={{
            padding: '8px 16px',
            background: 'rgba(244, 63, 94, 0.15)',
            border: '1px solid rgba(244, 63, 94, 0.3)',
            borderRadius: '8px',
            color: '#f43f5e',
            fontSize: '13px',
            fontWeight: '600',
            cursor: 'pointer',
          }}
        >
          Sign out
        </button>
      </header>

      <main style={{ padding: '32px', maxWidth: '1200px', margin: '0 auto' }}>
        {/* BANNER (success / error toast inline) */}
        {banner && (
          <div style={{
            marginBottom: '16px',
            padding: '12px 16px',
            background: banner.tone === 'error' ? 'rgba(244, 63, 94, 0.12)' : 'rgba(16, 185, 129, 0.12)',
            border: '1px solid ' + (banner.tone === 'error' ? 'rgba(244, 63, 94, 0.35)' : 'rgba(16, 185, 129, 0.35)'),
            borderRadius: '8px',
            color: banner.tone === 'error' ? '#fb7185' : '#10b981',
            fontSize: '13px',
          }}>
            {banner.text}
          </div>
        )}

        {/* TABS */}
        <div style={{
          display: 'flex',
          gap: '4px',
          marginBottom: '24px',
          background: 'rgba(17, 24, 39, 0.8)',
          border: '1px solid #1e2d45',
          borderRadius: '12px',
          padding: '4px',
          width: 'fit-content',
        }}>
          {TABS.map((t) => (
            <button
              key={t.id}
              onClick={() => setTab(t.id)}
              style={{
                padding: '10px 18px',
                background: tab === t.id ? '#f43f5e' : 'transparent',
                border: 'none',
                borderRadius: '8px',
                color: tab === t.id ? 'white' : '#94a3b8',
                fontSize: '13px',
                fontWeight: tab === t.id ? '700' : '500',
                cursor: 'pointer',
                transition: 'all 0.2s ease',
              }}
            >
              {t.label}
              {t.id === 'banned' && (
                <span style={{ marginLeft: '6px', fontSize: '11px', opacity: 0.7 }}>
                  ({users.filter((u) => u.isBanned).length})
                </span>
              )}
            </button>
          ))}
        </div>

        {/* ============ ISSUES TAB ============ */}
        {tab === 'issues' && (
          <div>
            <h1 style={{ fontSize: '22px', fontWeight: 'bold', marginBottom: '8px' }}>
              All Reported Issues
            </h1>
            <p style={{ color: '#94a3b8', fontSize: '13px', marginBottom: '20px' }}>
              Moderate status, flag AI content, and remove abusive reports.
            </p>

            {/* Search + status filter row */}
            <div style={{ display: 'flex', gap: '12px', flexWrap: 'wrap', marginBottom: '20px' }}>
              <input
                value={issueSearch}
                onChange={(e) => setIssueSearch(e.target.value)}
                placeholder="🔍 Search by title, locality, reporter…"
                style={{ ...inputStyle, flex: '1', minWidth: '260px' }}
                onFocus={(e) => e.target.style.borderColor = '#f43f5e'}
                onBlur={(e) => e.target.style.borderColor = '#374151'}
              />
              <select
                value={issueStatusFilter}
                onChange={(e) => setIssueStatusFilter(e.target.value)}
                style={{ ...inputStyle, flex: '0 0 220px', cursor: 'pointer' }}
              >
                <option value="All">All statuses</option>
                {STATUSES.map((s) => (
                  <option key={s} value={s}>{s}</option>
                ))}
              </select>
              <select
                value={issueDepartmentFilter}
                onChange={(e) => setIssueDepartmentFilter(e.target.value)}
                style={{ ...inputStyle, flex: '0 0 220px', cursor: 'pointer' }}
              >
                <option value="All">All departments</option>
                <option value="MCD">MCD</option>
                <option value="PWD">PWD</option>
                <option value="NDMC">NDMC</option>
                <option value="Delhi Jal Board">Delhi Jal Board</option>
                <option value="BSES Rajdhani">BSES Rajdhani</option>
                <option value="Tata Power DDL">Tata Power DDL</option>
              </select>
              <select
                value={issuePendingFilter}
                onChange={(e) => setIssuePendingFilter(e.target.value)}
                style={{ ...inputStyle, flex: '0 0 220px', cursor: 'pointer' }}
              >
                <option value="All">All resolution requests</option>
                <option value="true">Pending Resolution</option>
                <option value="false">No Request</option>
              </select>
            </div>

            {issuesLoading && <div style={{ color: '#94a3b8' }}>Loading issues…</div>}
            {issuesError && (
              <div style={{
                padding: '16px',
                background: 'rgba(244, 63, 94, 0.1)',
                border: '1px solid rgba(244, 63, 94, 0.3)',
                borderRadius: '8px',
                color: '#fb7185',
                marginBottom: '16px',
              }}>
                Error: {issuesError}
              </div>
            )}

            {!issuesLoading && !issuesError && (
              <div style={{ display: 'grid', gap: '12px' }}>
                {filteredIssues.length === 0 && (
                  <div style={{ ...cardStyle, color: '#94a3b8', textAlign: 'center', padding: '40px' }}>
                    {issues.length === 0
                      ? 'No issues reported yet.'
                      : 'No issues match the current filter.'}
                  </div>
                )}
                {filteredIssues.map((issue) => {
                  const isPending = pendingIssueIds.has(issue.id);
                  return (
                    <div
                      key={issue.id}
                      style={{
                        ...cardStyle,
                        display: 'flex',
                        gap: '16px',
                        alignItems: 'flex-start',
                        opacity: isPending ? 0.6 : 1,
                        transition: 'opacity 0.2s ease',
                      }}
                    >
                      {issue.image && (
                        <img
                          src={issue.image}
                          alt=""
                          style={{
                            width: '80px',
                            height: '80px',
                            objectFit: 'cover',
                            borderRadius: '8px',
                            flexShrink: 0,
                            border: '1px solid #1e2d45',
                          }}
                        />
                      )}
                      <div style={{ flex: 1, minWidth: 0 }}>
                        <div style={{ display: 'flex', alignItems: 'flex-start', gap: '8px', flexWrap: 'wrap', marginBottom: '4px' }}>
                          <div style={{
                            fontSize: '14px', fontWeight: '600',
                            wordBreak: 'break-word', overflowWrap: 'break-word',
                            flex: 1, minWidth: 0,
                          }}>
                            {issue.title}
                          </div>
                          {issue.aiGenerated && (
                            <div style={{
                              padding: '3px 8px',
                              background: 'rgba(245, 158, 11, 0.15)',
                              border: '1px solid rgba(245, 158, 11, 0.35)',
                              borderRadius: '5px',
                              color: '#f59e0b',
                              fontSize: '10px',
                              fontWeight: '700',
                              textTransform: 'uppercase',
                              letterSpacing: '0.04em',
                              whiteSpace: 'nowrap',
                            }}>
                              ⚠ AI
                            </div>
                          )}
                        </div>
                        <div style={{ fontSize: '12px', color: '#94a3b8', marginBottom: '10px' }}>
                          {issue.category} • {issue.locality} • by {issue.userWhoReported}
                        </div>
                        <div style={{ fontSize: '12px', color: '#64748b', marginBottom: '12px' }}>
                          {issue.votes} upvotes • {new Date(issue.createdAt).toLocaleString()}
                        </div>

                        {/* Action row */}
                        <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap', alignItems: 'center' }}>
                          {/* Status dropdown */}
                          <select
                            value={issue.status}
                            onChange={(e) => handleStatusChange(issue.id, e.target.value)}
                            disabled={isPending}
                            style={{
                              padding: '6px 10px',
                              background: STATUS_BG[issue.status],
                              color: STATUS_COLORS[issue.status],
                              border: `1px solid ${STATUS_COLORS[issue.status]}55`,
                              borderRadius: '6px',
                              fontSize: '12px',
                              fontWeight: '600',
                              cursor: isPending ? 'wait' : 'pointer',
                              outline: 'none',
                              fontFamily: 'inherit',
                            }}
                          >
                            {STATUSES.map((s) => (
                              <option key={s} value={s}>{s}</option>
                            ))}
                          </select>

                          {/* AI flag toggle */}
                          <button
                            onClick={() => handleToggleAi(issue.id, issue.aiGenerated)}
                            disabled={isPending}
                            style={{
                              padding: '6px 12px',
                              background: issue.aiGenerated ? 'rgba(245, 158, 11, 0.18)' : 'rgba(148, 163, 184, 0.1)',
                              border: '1px solid ' + (issue.aiGenerated ? 'rgba(245, 158, 11, 0.4)' : '#2a3a52'),
                              borderRadius: '6px',
                              color: issue.aiGenerated ? '#f59e0b' : '#94a3b8',
                              fontSize: '12px',
                              fontWeight: '600',
                              cursor: isPending ? 'wait' : 'pointer',
                            }}
                          >
                            {issue.aiGenerated ? '✓ AI-Generated' : 'Flag AI'}
                          </button>

                          <div style={{ flex: 1 }} />

                          {/* Delete */}
                          <button
                            onClick={() => handleDeleteIssue(issue)}
                            disabled={isPending}
                            style={{
                              padding: '6px 14px',
                              background: 'rgba(244, 63, 94, 0.15)',
                              border: '1px solid rgba(244, 63, 94, 0.3)',
                              borderRadius: '6px',
                              color: '#fb7185',
                              fontSize: '12px',
                              fontWeight: '600',
                              cursor: isPending ? 'wait' : 'pointer',
                            }}
                          >
                            ✕ Delete
                          </button>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* ============ USERS TAB ============ */}
        {(tab === 'users' || tab === 'banned') && (
          <div>
            <h1 style={{ fontSize: '22px', fontWeight: 'bold', marginBottom: '8px' }}>
              {tab === 'banned' ? 'Banned Users' : 'All Users'}
            </h1>
            <p style={{ color: '#94a3b8', fontSize: '13px', marginBottom: '20px' }}>
              {tab === 'banned'
                ? 'Users currently suspended from the platform. Unban to restore access.'
                : 'Citizen accounts and their contribution stats. Admins cannot be banned.'}
            </p>

            <input
              value={userSearch}
              onChange={(e) => setUserSearch(e.target.value)}
              placeholder="🔍 Search by username…"
              style={{ ...inputStyle, marginBottom: '20px', maxWidth: '420px' }}
              onFocus={(e) => e.target.style.borderColor = '#f43f5e'}
              onBlur={(e) => e.target.style.borderColor = '#374151'}
            />

            {usersLoading && <div style={{ color: '#94a3b8' }}>Loading users…</div>}
            {usersError && (
              <div style={{
                padding: '16px',
                background: 'rgba(244, 63, 94, 0.1)',
                border: '1px solid rgba(244, 63, 94, 0.3)',
                borderRadius: '8px',
                color: '#fb7185',
                marginBottom: '16px',
              }}>
                Error: {usersError}
              </div>
            )}

            {!usersLoading && !usersError && (
              <div style={{ display: 'grid', gap: '12px' }}>
                {filteredUsers.length === 0 && (
                  <div style={{ ...cardStyle, color: '#94a3b8', textAlign: 'center', padding: '40px' }}>
                    {tab === 'banned' ? 'No banned users.' : 'No users match the current filter.'}
                  </div>
                )}
                {filteredUsers.map((u) => {
                  const isPending = pendingUserIds.has(u.id);
                  const isAdmin = u.role === 'admin';
                  return (
                    <div
                      key={u.id}
                      style={{
                        ...cardStyle,
                        display: 'flex',
                        gap: '16px',
                        alignItems: 'center',
                        opacity: isPending ? 0.6 : 1,
                      }}
                    >
                      {/* Avatar circle */}
                      <div style={{
                        width: '48px', height: '48px',
                        background: 'linear-gradient(135deg, #f43f5e 0%, #fb7185 100%)',
                        borderRadius: '50%',
                        display: 'flex', alignItems: 'center', justifyContent: 'center',
                        fontSize: '20px', fontWeight: 'bold',
                        flexShrink: 0,
                      }}>
                        {u.username?.[0]?.toUpperCase() || '?'}
                      </div>

                      <div style={{ flex: 1, minWidth: 0 }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap', marginBottom: '4px' }}>
                          <span style={{ fontSize: '14px', fontWeight: '600' }}>
                            {u.username}
                          </span>
                          {isAdmin && (
                            <span style={{
                              padding: '2px 8px',
                              background: 'rgba(56, 189, 248, 0.15)',
                              border: '1px solid rgba(56, 189, 248, 0.3)',
                              borderRadius: '5px',
                              color: '#38bdf8',
                              fontSize: '10px',
                              fontWeight: '700',
                              textTransform: 'uppercase',
                              letterSpacing: '0.04em',
                            }}>
                              ADMIN
                            </span>
                          )}
                          {u.isBanned && (
                            <span style={{
                              padding: '2px 8px',
                              background: 'rgba(244, 63, 94, 0.15)',
                              border: '1px solid rgba(244, 63, 94, 0.3)',
                              borderRadius: '5px',
                              color: '#fb7185',
                              fontSize: '10px',
                              fontWeight: '700',
                              textTransform: 'uppercase',
                              letterSpacing: '0.04em',
                            }}>
                              BANNED
                            </span>
                          )}
                        </div>
                        <div style={{ fontSize: '12px', color: '#94a3b8' }}>
                          📍 {u.locality || 'Unknown'} • 👥 {u.ageBracket || 'N/A'} • 🗓 {new Date(u.createdAt).toLocaleDateString()}
                        </div>
                        <div style={{ fontSize: '12px', color: '#64748b', marginTop: '4px' }}>
                          {u.issueCount ?? 0} issues • {u.totalUpvotesReceived ?? 0} upvotes received
                        </div>
                        {u.isBanned && u.bannedReason && (
                          <div style={{ fontSize: '11px', color: '#fb7185', marginTop: '6px', fontStyle: 'italic' }}>
                            Reason: {u.bannedReason}
                          </div>
                        )}
                      </div>

                      {/* Action button — disabled for admins */}
                      <div style={{ flexShrink: 0 }}>
                        <button
                          onClick={() => handleBanToggle(u)}
                          disabled={isAdmin || isPending}
                          title={isAdmin ? 'Cannot ban admins' : (u.isBanned ? 'Unban this user' : 'Ban this user')}
                          style={{
                            padding: '8px 16px',
                            background: isAdmin
                              ? 'rgba(148, 163, 184, 0.08)'
                              : (u.isBanned ? 'rgba(16, 185, 129, 0.18)' : 'rgba(244, 63, 94, 0.18)'),
                            border: '1px solid ' + (
                              isAdmin
                                ? '#2a3a52'
                                : (u.isBanned ? 'rgba(16, 185, 129, 0.4)' : 'rgba(244, 63, 94, 0.4)')
                            ),
                            borderRadius: '8px',
                            color: isAdmin ? '#475569' : (u.isBanned ? '#10b981' : '#fb7185'),
                            fontSize: '12px',
                            fontWeight: '700',
                            cursor: isAdmin ? 'not-allowed' : (isPending ? 'wait' : 'pointer'),
                          }}
                        >
                          {u.isBanned ? '✓ Unban' : '🚫 Ban'}
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}
        {/* ============ AUDIT TAB ============ */}
        {tab === 'audit' && (
          <div>
            <h1 style={{ fontSize: '22px', fontWeight: 'bold', marginBottom: '8px' }}>
              Admin Audit Log
            </h1>
            <p style={{ color: '#94a3b8', fontSize: '13px', marginBottom: '20px' }}>
              Chronological record of all moderation actions taken by administrators.
            </p>

            {auditLoading && <div style={{ color: '#94a3b8' }}>Loading logs…</div>}
            {auditError && (
              <div style={{
                padding: '16px',
                background: 'rgba(244, 63, 94, 0.1)',
                border: '1px solid rgba(244, 63, 94, 0.3)',
                borderRadius: '8px',
                color: '#fb7185',
                marginBottom: '16px',
              }}>
                Error: {auditError}
              </div>
            )}

            {!auditLoading && !auditError && (
              <div style={{ display: 'grid', gap: '12px' }}>
                {auditLogs.length === 0 && (
                  <div style={{ ...cardStyle, color: '#94a3b8', textAlign: 'center', padding: '40px' }}>
                    No audit events recorded.
                  </div>
                )}
                {auditLogs.map((event) => (
                  <div key={event.id} style={{ ...cardStyle, display: 'flex', gap: '16px', alignItems: 'center' }}>
                    <div style={{
                      width: '40px', height: '40px',
                      background: 'rgba(244, 63, 94, 0.15)',
                      border: '1px solid rgba(244, 63, 94, 0.3)',
                      borderRadius: '8px',
                      display: 'flex', alignItems: 'center', justifyContent: 'center',
                      flexShrink: 0,
                      fontSize: '18px',
                    }}>
                      📜
                    </div>
                    <div style={{ flex: 1 }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '4px' }}>
                        <span style={{ fontSize: '14px', fontWeight: '600', color: '#f8fafc' }}>
                          {event.action.replace('_', ' ').toUpperCase()}
                        </span>
                        <span style={{ fontSize: '11px', color: '#64748b' }}>
                          {new Date(event.createdAt).toLocaleString()}
                        </span>
                      </div>
                      <div style={{ fontSize: '12px', color: '#94a3b8' }}>
                        Admin <strong style={{ color: '#cbd5e1' }}>{event.actor?.username || 'Unknown'}</strong> performed action on {event.targetType} <strong style={{ color: '#cbd5e1' }}>#{event.targetId.slice(-6)}</strong>
                      </div>
                      {event.meta && Object.keys(event.meta).length > 0 && (
                        <div style={{
                          marginTop: '8px',
                          padding: '6px 10px',
                          background: 'rgba(15, 23, 42, 0.6)',
                          borderRadius: '6px',
                          fontSize: '11px',
                          color: '#64748b',
                          borderLeft: '3px solid #f43f5e',
                        }}>
                          {Object.entries(event.meta).map(([k, v]) => `${k}: ${v}`).join(' | ')}
                        </div>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </main>
    </div>
  );
}