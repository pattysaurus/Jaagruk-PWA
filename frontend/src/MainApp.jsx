import React, { useState, useEffect, useCallback } from 'react';
import { useNavigate, useLocation } from 'react-router-dom';
import { api } from './lib/api.js';
import { useAuth } from './lib/auth.jsx';
import MapPage from './pages/MapPage.jsx';
import CaptureCamera from './components/CaptureCamera.jsx';
import { getDraftsCount } from './lib/draftStore.js';
import DraftFinishDialog from './components/DraftFinishDialog.jsx';
import { queueReport } from './lib/offlineQueue.js';
import DigestView from './pages/DigestView.jsx';

/**
 * Map a backend Issue document to the shape the existing JSX expects.
 * The frontend was originally written around an in-memory state model;
 * this adapter keeps the rest of the component unchanged.
 */
function normalizeIssue(raw) {
  if (!raw) return null;
  const extra = raw.extra || {};
  return {
    id: raw.id,
    userId: raw.userId ?? null,
    description: raw.description,
    category: extra.category || '🛣️ Other',
    address: extra.address || '',
    locality: extra.locality || '',
    department: raw.department || 'MCD',
    coordinates: {
      lat: raw.location?.lat ?? 0,
      lng: raw.location?.lng ?? 0,
    },
    upvotes: raw.votes ?? 0,
    userWhoReported: extra.userWhoReported || 'Anonymous',
    // Top-level `status` is canonical post-Phase 2.2. Fall back to `extra.status`
    // for any old data ingested before the migration ran.
    status: raw.status || extra.status || 'Pending Verification',
    autoCorrected: raw.flags?.autoCorrected || false,
    timestamp: raw.createdAt ? new Date(raw.createdAt).getTime() : Date.now(),
    image: raw.image || null,
    photos: raw.photos || [],
    latitude: raw.latitude || 0,
    longitude: raw.longitude || 0,
    accuracy: raw.accuracy || 0,
    createdAt: raw.createdAt || 0,
  };
}

export { normalizeIssue };

/**
 * Derive a short title from the description for the backend.
 * Backend requires a `title` field; the frontend never had one.
 */
function deriveTitle(description) {
  if (!description) return 'Civic Issue';
  const trimmed = description.trim();
  if (trimmed.length <= 80) return trimmed;
  return trimmed.slice(0, 77) + '...';
}

const MainApp = () => {
  // ========== FIRESTORM IGNITION STATE ==========
  const [isIgnited, setIsIgnited] = useState(false);

  // ========== PROFILE EDIT STATE ==========
  const [isEditingProfile, setIsEditingProfile] = useState(false);
  const [editFormData, setEditFormData] = useState({
    username: '',
    bio: '',
    currentPassword: '',
    newPassword: '',
    avatarPreview: null
  });
  // Inline status for the Save button — { tone: 'error'|'success', text }.
  // Lives in component state instead of an alert() so it sits in the same
  // visual frame as the form it belongs to.
  const [profileSaveStatus, setProfileSaveStatus] = useState(null);
  const [profileSubmitting, setProfileSubmitting] = useState(false);

  // Mirror of the USERNAME_RE in backend/src/models/User.js and routes/auth.js.
  // Client-side validation only — the server re-checks every time.
  const USERNAME_RE = /^[a-zA-Z0-9_]{3,30}$/;

  // ========== SAVE PROFILE CHANGES ==========
  // Two-step: optional password change first (so a typo in the new password
  // doesn't ruin a perfectly good profile update), then the broader profile
  // patch. On any failure we surface the API error inline without resetting
  // either field, so the user can correct and re-submit.
  const handleSaveProfile = async () => {
    setProfileSaveStatus(null);

    const trimmedUsername = editFormData.username.trim();
    if (!USERNAME_RE.test(trimmedUsername)) {
      setProfileSaveStatus({
        tone: 'error',
        text: 'Username must be 3-30 characters, letters/numbers/underscore only',
      });
      return;
    }

    setProfileSubmitting(true);
    try {
      // Step 1: password change if the user filled it in. Required: if you
      // typed a new password you also typed the current one (we don't allow
      // setting an unknown-current password, since this endpoint is also
      // the only place to verify it without a sign-out round-trip).
      if (editFormData.newPassword) {
        if (!editFormData.currentPassword) {
          setProfileSaveStatus({
            tone: 'error',
            text: 'Enter your current password to change it.',
          });
          setProfileSubmitting(false);
          return;
        }
        await api.post('/auth/change-password', {
          currentPassword: editFormData.currentPassword,
          newPassword: editFormData.newPassword,
        });
        // Clear password fields on success so a second Save click doesn't
        // re-submit them. Profile fields stay so the next click only sends
        // the PATCH with whatever the user changed.
        setEditFormData((prev) => ({ ...prev, currentPassword: '', newPassword: '' }));
      }

      // Step 2: build the PATCH payload with only the fields that actually
      // differ from the current user. `avatar: null` is intentionally kept
      // so the Remove button on the form can clear an avatar.
      const patch = {};
      if (trimmedUsername !== user.username) patch.username = trimmedUsername;
      if ((editFormData.bio || '') !== (user.bio || '')) patch.bio = editFormData.bio;
      if (editFormData.avatarPreview !== (user.avatar || null)) {
        patch.avatar = editFormData.avatarPreview;
      }

      if (Object.keys(patch).length > 0) {
        await api.patch('/auth/me', patch);
        await refreshUser();
      }

      setProfileSaveStatus({
        tone: 'success',
        text: '✅ Profile updated.',
      });
      setIsEditingProfile(false);
    } catch (err) {
      setProfileSaveStatus({
        tone: 'error',
        text: err.message || 'Could not save profile.',
      });
    } finally {
      setProfileSubmitting(false);
    }
  };

  // ========== STATE INITIALIZATION ==========
  // User comes from AuthContext (JWT-backed). localStorage keys for the
  // dashboard view (activePage / activeTab) still live in localStorage so
  // refresh doesn't bounce the user back to Home.
  const { user, logout, refreshUser } = useAuth();
  const navigate = useNavigate();
  const [isOffline, setIsOffline] = useState(!navigator.onLine);

  const [activePage, setActivePage] = useState(() => {
    return localStorage.getItem('activePage') || 'home';
  });

  const [activeTab, setActiveTab] = useState(() => {
    return localStorage.getItem('activeTab') || 'explore';
  });

  const [searchTerm, setSearchTerm] = useState('');
  const [isSearching, setIsSearching] = useState(false);
  const [activeCategory, setActiveCategory] = useState('All');

  // ===== MASTER/DETAIL STATE =====
  const [selectedIssueId, setSelectedIssueId] = useState(null);
  const [comments, setComments] = useState([]);
  const [newCommentText, setNewCommentText] = useState('');

  // Fetch comments whenever the selected issue changes
  useEffect(() => {
    if (!selectedIssueId) {
      setComments([]);
      setNewCommentText('');
      return;
    }
    (async () => {
      try {
        const data = await api.get(`/issues/${selectedIssueId}/comments`);
        setComments(data);
      } catch (err) {
        console.error('Failed to load comments:', err.message);
      }
    })();
  }, [selectedIssueId]);


  // ===== NEWS ACCORDION STATE =====
  const [expandedNewsIndex, setExpandedNewsIndex] = useState(null);

  const [issues, setIssues] = useState([]);
  // Tracks issues whose upvote request is in flight, so the button shows a
  // pending state and the user can't double-tap before the server replies.
  const [upvotingIds, setUpvotingIds] = useState(new Set());

  const [reportStep, setReportStep] = useState(1);
  const [reportData, setReportData] = useState({
    image: null,
    imagePreview: null,
    category: '',
    description: '',
    locality: '',
    address: '',
    coordinates: null,
    coordinatesLocked: false
  });

  const [selectedFactIndex, setSelectedFactIndex] = useState(0);

  // ========== CAMERA / DRAFT / MAP STATE ==========
  // Camera modal is opened from the floating action button (FAB) at the
  // bottom-right. After a capture the user can publish straight away (which
  // jumps us to the Report tab with the photo + GPS pre-filled) or save
  // the captured photos + coordinates as an offline draft via draftStore.
  const [cameraOpen, setCameraOpen] = useState(false);
  const [toast, setToast] = useState(null);
  const [draftsCount, setDraftsCount] = useState(0);
  const [activeDraft, setActiveDraft] = useState(null);

  const location = useLocation();

  const refreshDraftsCount = useCallback(async () => {
    try {
      const count = await getDraftsCount();
      setDraftsCount(count);
    } catch {
      // IndexedDB may not be available in private mode — show 0 instead of crashing.
      setDraftsCount(0);
    }
  }, []);

  // Subscribe to the 'jaagruk:drafts-changed' event so the badge stays in
  // sync with drafts saved from anywhere in the app (camera modal, drafts
  // page, etc.) without prop-drilling.
  useEffect(() => {
    refreshDraftsCount();
    const onChange = () => refreshDraftsCount();
    window.addEventListener('jaagruk:drafts-changed', onChange);
    return () => window.removeEventListener('jaagruk:drafts-changed', onChange);
  }, [refreshDraftsCount]);

  useEffect(() => {
    const handleOnline = () => setIsOffline(false);
    const handleOffline = () => setIsOffline(true);
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  // Honour a "complete this draft" handoff that DraftsPage pushes through
  // router state. We open the DraftFinishDialog so the user can fill in
  // category / locality / address / description on top of the captured
  // photos + GPS.
  useEffect(() => {
    if (location.state?.captureDraft) {
      setActiveDraft(location.state.captureDraft);
      // Clear the location state so a refresh doesn't re-open it.
      window.history.replaceState({}, '');
    }
  }, [location.state]);

  // Auto-dismiss the toast after a few seconds.
  useEffect(() => {
    if (!toast) return undefined;
    const id = setTimeout(() => setToast(null), 3000);
    return () => clearTimeout(id);
  }, [toast]);

  // ========== REAL-TIME UPDATES (SSE) ==========
  useEffect(() => {
    const eventSource = new EventSource(`${import.meta.env.VITE_API_URL}/events`);

    const handleNewIssue = (e) => {
      const newIssue = normalizeIssue(JSON.parse(e.data));
      if (newIssue) {
        setIssues(prev => [newIssue, ...prev]);
        setToast('🚨 New civic issue reported in your area!');
      }
    };

    const handleNewComment = (e) => {
      const { issueId, comment } = JSON.parse(e.data);
      if (issueId === selectedIssueId) {
        setComments(prev => [...prev, comment]);
      }
    };

    const handleStatusChange = (e) => {
      const { id, status } = JSON.parse(e.data);
      setIssues(prev => prev.map(issue =>
        issue.id === id ? { ...issue, status } : issue
      ));
    };

    eventSource.addEventListener('NEW_ISSUE', handleNewIssue);
    eventSource.addEventListener('NEW_COMMENT', handleNewComment);
    eventSource.addEventListener('ISSUE_STATUS_CHANGED', handleStatusChange);

    return () => {
      eventSource.close();
    };
  }, [selectedIssueId]);

  // ========== PERSIST DASHBOARD STATE TO LOCALSTORAGE ==========
  useEffect(() => { localStorage.setItem('activePage', activePage); }, [activePage]);
  useEffect(() => { localStorage.setItem('activeTab', activeTab); }, [activeTab]);

  // ========== FETCH ISSUES FROM API ON MOUNT & SEARCH ==========
  useEffect(() => {
    let cancelled = false;
    let debounceTimer;

    const fetchIssues = async (query = '') => {
      if (query) setIsSearching(true);
      try {
        const data = await api.get('/issues', { q: query });
        if (!cancelled) {
          setIssues(data.map(normalizeIssue).filter(Boolean));
        }
      } catch (err) {
        if (!cancelled) console.warn('Failed to load issues:', err.message);
      } finally {
        if (!cancelled) setIsSearching(false);
      }
    };

    // Initial fetch
    fetchIssues();

    // Setup search debounce
    const handleSearch = (term) => {
      clearTimeout(debounceTimer);
      debounceTimer = setTimeout(() => {
        fetchIssues(term);
      }, 300);
    };

    // We use a separate effect for searchTerm to avoid complex logic here,
    // but we define the fetch logic in a way that it can be reused.
    return () => {
      cancelled = true;
      clearTimeout(debounceTimer);
    };
  }, []);

  // Debounce search term changes
  useEffect(() => {
    let debounceTimer;
    const fetchIssues = async (query = '', category = 'All') => {
      if (query || category !== 'All') setIsSearching(true);
      try {
        const data = await api.get('/issues', { q: query, category });
        setIssues(data.map(normalizeIssue).filter(Boolean));
      } catch (err) {
        console.warn('Search failed:', err.message);
      } finally {
        setIsSearching(false);
      }
    };

    debounceTimer = setTimeout(() => {
      fetchIssues(searchTerm, activeCategory);
    }, 300);

    return () => clearTimeout(debounceTimer);
  }, [searchTerm, activeCategory]);

  // ========== REAL-TIME UPDATES (SSE) ==========
  useEffect(() => {
    // EventSource requires the full URL. api.baseUrl (or the env var) is used.
    // We assume api.js provides access to the base URL or we use the relative path
    // if the browser handles it (which it does if hosted on the same origin).
    const eventSource = new EventSource(`${import.meta.env.VITE_API_URL}/events`);

    const handleNewIssue = (event) => {
      const newIssueRaw = JSON.parse(event.data);
      const normalized = normalizeIssue(newIssueRaw);
      if (normalized) {
        setIssues(prev => [normalized, ...prev]);
        setToast('🚨 New civic issue reported in your area!');
      }
    };

    const handleNewComment = (event) => {
      const { issueId, comment } = JSON.parse(event.data);
      if (selectedIssueId === issueId) {
        setComments(prev => [...prev, comment]);
      }
    };

    const handleStatusChanged = (event) => {
      const { id, status } = JSON.parse(event.data);
      setIssues(prev => prev.map(issue =>
        issue.id === id ? { ...issue, status } : issue
      ));
    };

    eventSource.addEventListener('NEW_ISSUE', handleNewIssue);
    eventSource.addEventListener('NEW_COMMENT', handleNewComment);
    eventSource.addEventListener('ISSUE_STATUS_CHANGED', handleStatusChanged);

    eventSource.onopen = () => console.log('[jaagruk] Connected to real-time stream');
    eventSource.onerror = (err) => {
      console.error('SSE connection error:', err);
      eventSource.close();
    };

    return () => {
      eventSource.close();
    };
  }, [selectedIssueId]);

  // ========== FIRESTORM IGNITION TIMEOUT ==========
  useEffect(() => {
    if (isIgnited) {
      const timer = setTimeout(() => {
        setIsIgnited(false);
      }, 4000);
      return () => clearTimeout(timer);
    }
  }, [isIgnited]);

  // Lock/unlock body scroll when modal is open
  useEffect(() => {
    if (selectedIssueId) {
      document.body.style.overflow = 'hidden';
    } else {
      document.body.style.overflow = '';
    }
    return () => { document.body.style.overflow = ''; };
  }, [selectedIssueId]);

  // ========== DAYS UNRESOLVED HELPER ==========
  const getDaysElapsed = (timestamp) => {
    return Math.floor((Date.now() - timestamp) / 86400000);
  };

  // ========== FIRESTORM PARTICLE GENERATION ==========
  const SPARK_SYMBOLS = ['✨', '💥', '🔸', '🔥', '⚡'];
  const generateFireParticles = () => {
    const particles = [];
    for (let i = 0; i < 130; i++) {
      particles.push({
        id: i,
        symbol: SPARK_SYMBOLS[Math.floor(Math.random() * SPARK_SYMBOLS.length)],
        left: 5 + Math.random() * 90,
        size: 14 + Math.random() * 28,
        duration: 1.4 + Math.random() * 2.2,
        delay: Math.random() * 1.6,
        drift: (Math.random() - 0.5) * 160,
        rise: 35 + Math.random() * 65
      });
    }
    return particles;
  };

  const getChronoDisplay = (issue) => {
    const days = getDaysElapsed(issue.timestamp);
    switch (issue.status) {
      case 'Pending Verification':
        return {
          text: `⚠️ Unresolved for ${days} day${days !== 1 ? 's' : ''}`,
          color: '#d97706',
          bg: 'rgba(217, 119, 6, 0.12)'
        };
      case 'Escalated to Ministry':
        return {
          text: `⏳ Escalated for ${days} day${days !== 1 ? 's' : ''}`,
          color: '#f97316',
          bg: 'rgba(249, 115, 22, 0.12)'
        };
      case 'Resolved':
        return {
          text: `✅ Resolved in ${days} day${days !== 1 ? 's' : ''}`,
          color: '#10b981',
          bg: 'rgba(16, 185, 129, 0.12)'
        };
      default:
        return { text: `${days}d elapsed`, color: '#94a3b8', bg: 'rgba(148,163,184,0.1)' };
    }
  };

  // ========== UPVOTE HANDLER ==========
  // Optimistic UI: bump the count locally first, then confirm with the server.
  // The server is the source of truth — it dedupes by userId and returns
  // 409 if this client already upvoted. The api client attaches the JWT
  // automatically.
  const handleUpvote = async (issueId, e) => {
    e.stopPropagation();
    if (!user) { alert('Please log in to upvote'); return; }
    if (upvotingIds.has(issueId)) return; // already in flight

    setUpvotingIds(prev => new Set(prev).add(issueId));
    setIssues(prev => prev.map(issue =>
      issue.id === issueId ? { ...issue, upvotes: issue.upvotes + 1 } : issue
    ));

    try {
      await api.post(`/issues/${issueId}/upvote`, {});
    } catch (err) {
      // Server rejected (already voted, network error, etc). Roll back the
      // optimistic bump so the UI matches reality.
      setIssues(prev => prev.map(issue =>
        issue.id === issueId ? { ...issue, upvotes: issue.upvotes - 1 } : issue
      ));
      alert(err.message || '❌ Could not record upvote');
    } finally {
      setUpvotingIds(prev => {
        const next = new Set(prev);
        next.delete(issueId);
        return next;
      });
    }
  };

  const handlePostComment = async (parentId = null) => {
    if (!user) { alert('Please log in to comment'); return; }
    const text = parentId
      ? (await prompt('Reply to comment:')) // Simple prompt for nested replies for now
      : newCommentText;

    if (!text || text.trim().length === 0) return;

    try {
      const comment = await api.post(`/issues/${selectedIssueId}/comments`, {
        text: text.trim(),
        parentId
      });
      setComments(prev => [...prev, comment]);
      if (!parentId) setNewCommentText('');
      setToast('💬 Comment posted!');
    } catch (err) {
      alert('❌ Failed to post comment: ' + err.message);
    }
  };

  const renderComments = (parentId = null, depth = 0) => {
    return comments
      .filter(c => c.parentId === parentId)
      .map(c => (
        <div key={c._id} style={{
          marginLeft: depth > 0 ? '20px' : '0',
          padding: '10px',
          borderLeft: depth > 0 ? '2px solid #1e2d45' : 'none',
          background: depth > 0 ? 'rgba(15,23,42,0.3)' : 'transparent',
          borderRadius: '8px',
          marginBottom: '8px'
        }}>
          <div style={{ fontSize: '12px', fontWeight: 'bold', color: '#f43f5e', marginBottom: '4px' }}>
            {c.userId?.username || 'Anonymous'}
          </div>
          <div style={{ fontSize: '13px', color: '#cbd5e1', marginBottom: '8px' }}>
            {c.text}
          </div>
          <div style={{ display: 'flex', gap: '10px', alignItems: 'center' }}>
             <button onClick={() => handlePostComment(c._id)} style={{
               background: 'none', border: 'none', color: '#94a3b8', fontSize: '11px', cursor: 'pointer', padding: 0
             }}>
               Reply
             </button>
             <span style={{ fontSize: '10px', color: '#4b5563' }}>
               {new Date(c.createdAt).toLocaleDateString()}
             </span>
          </div>
          {depth < 3 && renderComments(c._id, depth + 1)}
        </div>
      ));
  };

  // ========== IMAGE HANDLER ==========
  const handleImageUpload = (e) => {
    const file = e.target.files[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (event) => {
      const img = new Image();
      img.onload = () => {
        const canvas = document.createElement('canvas');
        const MAX_WIDTH = 800;
        const scale = MAX_WIDTH / img.width;
        canvas.width = MAX_WIDTH;
        canvas.height = img.height * scale;
        const ctx = canvas.getContext('2d');
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        const compressed = canvas.toDataURL('image/jpeg', 0.7);
        setReportData({ ...reportData, image: file, imagePreview: compressed });
      };
      img.src = event.target.result;
    };
    reader.readAsDataURL(file);
  };

  // ========== GPS HANDLER ==========
  const handleGPSLock = () => {
    if (navigator.geolocation) {
      navigator.geolocation.getCurrentPosition(
        (position) => {
          setReportData({ ...reportData, coordinates: { lat: position.coords.latitude, lng: position.coords.longitude }, coordinatesLocked: true });
        },
        () => {
          setReportData({ ...reportData, coordinates: { lat: 28.6139, lng: 77.2090 }, coordinatesLocked: true });
        }
      );
    } else {
      setReportData({ ...reportData, coordinates: { lat: 28.6139, lng: 77.2090 }, coordinatesLocked: true });
    }
  };

  const handleReportFromHere = (lat, lng) => {
    setReportData((prev) => ({
      ...prev,
      coordinates: { lat, lng },
      coordinatesLocked: true,
    }));
    setActiveTab('report');
    setActivePage('home');
    setToast('📍 Location locked from map. Please capture evidence to continue.');
  };


  // ========== CAMERA HANDOFF ==========
  // CaptureCamera calls this when the user picks "Report Issue Now".
  // It hands us the captured photos + GPS; we drop the user into the
  // multi-step report form at step 2 (image already on file) so they
  // can fill in category / description / locality / address.
  const handleCameraReport = (capture) => {
    const firstPhoto = capture?.photos?.[0];
    setReportData((prev) => ({
      ...prev,
      image: null,
      imagePreview: firstPhoto || null,
      coordinates: capture
        ? { lat: capture.latitude, lng: capture.longitude }
        : prev.coordinates,
      coordinatesLocked: Boolean(capture),
    }));
    setReportStep(firstPhoto ? 2 : 1);
    setActiveTab('report');
    setActivePage('home');
    setCameraOpen(false);
    setToast('Photo + GPS attached. Finish the report below.');
  };

  // ========== PUBLISH REPORT ==========
  const handlePublishReport = async () => {
    if (!reportData.category || !reportData.description || !reportData.address || !reportData.coordinatesLocked) {
      alert('Please complete all required steps');
      return;
    }
    if (!reportData.imagePreview) {
      alert('Please add an evidence photo');
      return;
    }

    try {
      // Convert the dataURL preview back into a real Blob so multer accepts it
      // as a multipart 'image' field. The dataURL is JPEG from canvas compression.
      const blob = await (await fetch(reportData.imagePreview)).blob();
      const formData = new FormData();
      const fileName = `issue-${Date.now()}.jpg`;
      formData.append('image', blob, fileName);
      formData.append('title', deriveTitle(reportData.description));
      formData.append('description', reportData.description);
      formData.append('lat', String(reportData.coordinates.lat));
      formData.append('lng', String(reportData.coordinates.lng));
      formData.append('category', reportData.category);
      formData.append('address', reportData.address);
      formData.append('locality', reportData.locality);
      // `status` is server-controlled (defaults to 'Pending Verification' on
      // the schema). Admins change it from /admin/dashboard.

      // userWhoReported is set by the server from the JWT — never trust a
      // client-supplied value here.
      const created = await api.postForm('/issues', formData);
      const normalized = normalizeIssue(created);
      if (normalized) setIssues([normalized, ...issues]);

      alert('✅ Report Published Successfully to the Public Ledger!');
      setReportData({ image: null, imagePreview: null, category: '', description: '', locality: '', address: '', coordinates: null, coordinatesLocked: false });
      setReportStep(1);
      setActiveTab('explore');
    } catch (err) {
      alert('❌ Failed to publish report: ' + err.message);
    }
  };

  // ========== FILTER & SORT ISSUES ==========
  const getFilteredIssues = () => {
    // Search and Category filtering are now handled server-side.
    // We keep the final sort by upvotes for the "Trending" view.
    return issues.sort((a, b) => b.upvotes - a.upvotes);
  };

  const getUserIssues = () => {
    if (!user) return [];
    return issues.filter(issue => issue.userWhoReported === user.username);
  };

  // ========== TWITTER ESCALATION ==========
  const handleEscalateToX = (issue, e) => {
    e.stopPropagation();
    const tweetText = encodeURIComponent(
      `Civic Issue Verified via JAAGRUK at ${issue.address} (${issue.coordinates.lat.toFixed(4)}, ${issue.coordinates.lng.toFixed(4)}). ${issue.description.substring(0, 100)}... demanding rapid remediation from @MCD_Delhi! #Jaagruk`
    );
    window.open(`https://twitter.com/intent/tweet?text=${tweetText}`, '_blank');
  };

  const handleResolveRequest = async (issueId, e) => {
    e.stopPropagation();
    if (!user) { alert('Please log in to mark as resolved'); return; }
    try {
      await api.post(`/issues/${issueId}/resolve-request`, {});
      setIssues(prev => prev.map(issue =>
        issue.id === issueId ? { ...issue, pendingResolution: true } : issue
      ));
      setToast('✅ Resolution request submitted. Admin will verify.');
    } catch (err) {
      alert('❌ Could not submit request: ' + err.message);
    }
  };

  // ========== STATUS COLOR HANDLER ==========

  const getStatusColor = (status) => {
    switch (status) {
      case 'Pending Verification': return '#94a3b8';
      case 'Escalated to Ministry': return '#f59e0b';
      case 'Resolved': return '#10b981';
      default: return '#94a3b8';
    }
  };

  // ========== EXPANDED NEWS DATA (8 articles) ==========
  const newsHeadlines = [
    {
      title: 'MCD Deploys Monsoon Water-Logging Red Alerts Across 14 Flood-Prone Zones',
      subtext: 'Ring Road infrastructure emergency protocols activated',
      body: 'The Municipal Corporation of Delhi has issued pre-monsoon water-logging red alerts covering 14 historically flood-prone zones including Minto Road, Pul Prahladpur, and Mayapuri. Emergency pumping stations are on 24-hour standby. Officials cite improved drainage clearance rates of 63% compared to last year, though civic monitors note that 9 of the 14 zones still lack permanent stormwater infrastructure. Citizens are encouraged to report any new blockages using the JAAGRUK platform for real-time crowdsourced mapping.',
      metrics: 'Zones Covered: 14 | Pumping Stations Active: 28 | Drainage Clearance Rate: 63%'
    },
    {
      title: 'PWD Approves ₹250Cr Pothole Remediation Budget for FY 2025-26',
      subtext: 'January timeline for major arterial roads',
      body: 'The Public Works Department has formally approved a ₹250 crore budget allocation for road resurfacing and pothole remediation across major arterial corridors. Priority zones include NH-48, the Mathura Road stretch near Faridabad border, and Ring Road from Dhaula Kuan to Kashmere Gate. Work orders have been issued to 7 contractors with a January 2026 completion deadline. Independent civic monitors warn the budget may fall short given the 11,000+ potholes currently documented by platforms like JAAGRUK.',
      metrics: 'Budget: ₹250 Crore | Priority Corridors: 12 | Target Deadline: January 2026 | Potholes Catalogued: 11,000+'
    },
    {
      title: 'Delhi Civic Alert: Safdarjung Sewage Leak Escalated to Health Ministry',
      subtext: 'Health ministry intervention requested after 90-day delay',
      body: 'After three months of unresolved complaints, the Safdarjung open sewer leak has formally been escalated to the Union Health Ministry following a public health advisory issued by the South Delhi district health office. Tests revealed coliform bacteria levels 400x above the acceptable threshold in adjacent groundwater samples. The DJB (Delhi Jal Board) has promised emergency patch repair within 72 hours, though local residents remain skeptical citing prior broken timelines. The incident has renewed calls for a unified sewage complaint portal.',
      metrics: 'Days Unresolved: 92 | Coliform Level: 400x safe limit | Complaints Filed: 34 | Households Affected: ~200'
    },
    {
      title: 'Citizens Report 1,200+ Streetlight Failures Across East & North Delhi',
      subtext: 'NDPL drafting urgent replacement schedule after crowdsourced mapping',
      body: 'A surge in crowdsourced citizen reports has revealed over 1,200 non-functional streetlights concentrated in East Delhi (Shahdara, Preet Vihar) and North Delhi (Rohini, Bawana). NDPL has acknowledged the cluster and attributed the failures to aging sodium vapor fixtures that have exceeded their 15-year operational lifespan. A phased LED replacement drive under the PM Street Light National Programme has been promised, with 300 lights targeted for replacement in Q3. Safety data shows a 22% spike in after-dark road incidents in unlit zones.',
      metrics: 'Total Failures Reported: 1,247 | Zones Affected: 8 | Replacement Target Q3: 300 | Night Incident Spike: +22%'
    },
    {
      title: 'Footpath Encroachment Task Force Mobilized: 15km of Pedestrian Zones to Be Cleared',
      subtext: 'Vendors, barriers, and illegal parking structures in scope',
      body: 'The Delhi Urban Shelter Improvement Board (DUSIB) in coordination with traffic police has launched a footpath encroachment task force targeting 15 kilometres of blocked pedestrian infrastructure across 6 districts. Encroachments include illegal vendor stalls, parking barricades, and unauthorised construction material storage. The drive focuses on Lajpat Nagar, Nehru Place, and Connaught Place commercial zones. Civil society groups have cautioned that eviction without rehabilitation creates a cycle of re-encroachment, urging simultaneous vendor zone designation.',
      metrics: 'Target Length: 15km | Districts Covered: 6 | Encroachments Mapped: 842 | Timeline: 45 days'
    },
    {
      title: 'DDA Opens 1,400 Affordable Housing Units in Dwarka Sector 19 Under New Phase',
      subtext: 'Infrastructure connectivity gaps raise concerns among allottees',
      body: 'The Delhi Development Authority has inaugurated 1,400 affordable housing units in Dwarka Sector 19B under its Housing Scheme 2025. While the housing stock addresses critical backlog demand, allottees and civic monitors are raising concerns about infrastructure readiness — roads within the sector remain unpaved, metro feeder connectivity is absent, and stormwater drainage is incomplete. DDA officials have committed to infrastructure handover within 6 months. Independent observers note a pattern of residential handover preceding civic infrastructure, a recurring Delhi development challenge.',
      metrics: 'Units Allotted: 1,400 | Paved Roads: 0% | Metro Connectivity: Absent | Infrastructure Completion ETA: 6 months'
    },
    {
      title: 'Yamuna Pollution Index Hits 3-Year High: Ammonia Levels Spike Upstream of Okhla',
      subtext: 'DJB treatment plants operating below 70% capacity',
      body: 'The Central Pollution Control Board has recorded ammonia levels in the Yamuna at the Okhla barrage reaching 8.4 mg/litre — a 3-year high and 28x above the safe drinking threshold. DJB treatment plants at Coronation Pillar and Sonia Vihar are operating at 67% capacity due to ageing infrastructure, pushing untreated effluent loads into the river. The pollution event has triggered a civic watchdog demand for an independent audit of DJB sewage treatment capacity. The upcoming Chhath Puja season has added urgency, as lakhs of devotees use Yamuna ghats for religious bathing.',
      metrics: 'Ammonia Level: 8.4 mg/L (safe: 0.3 mg/L) | Treatment Plant Capacity Utilised: 67% | Pollution Index: 3-year high'
    },
    {
      title: 'MCD Launches AI-Based Garbage Collection Route Optimisation Pilot in 3 Wards',
      subtext: 'Targeting 40% reduction in missed collection cycles',
      body: 'The Municipal Corporation of Delhi has launched a pilot programme in Saket, Janakpuri, and Preet Vihar wards deploying AI-based route optimisation for garbage collection vehicles. The system uses GPS telemetry and complaint data to dynamically reroute collection trucks to high-priority zones. Early data from the 4-week pilot shows a 31% reduction in missed collection events and a 19% improvement in fleet utilisation. If successful, the model will be scaled to all 12 MCD zones by mid-2026. Critics note that software optimisation cannot substitute for the 2,000+ vacant sanitation worker positions that remain unfilled.',
      metrics: 'Pilot Wards: 3 | Missed Collection Reduction: 31% | Fleet Utilisation Gain: +19% | Rollout Target: 12 zones by mid-2026'
    }
  ];

  const didYouKnow = [
    '💡 Delhi has 5 overlapping civic agencies (MCD, PWD, DDA, NDPL, DJB) with no unified command structure.',
    '💡 The average pothole repair takes 45 days due to jurisdictional bureaucracy.',
    '💡 Only 2% of citizen complaints reach municipal records due to informal reporting channels.',
    '💡 Delhi generates 15,000 tons of waste daily but has infrastructure for only 12,000 tons.',
    '💡 40% of sewage complaints are unregistered due to privacy fears among citizens.'
  ];

  const emergencyContacts = [
    { name: 'MCD Emergency Hotline', number: '1916' },
    { name: 'PWD Complaint Portal', number: '1800-180-0055' },
    { name: 'DJB Water Emergency', number: '1199' },
    { name: 'NDPL Power Failures', number: '1912' },
    { name: 'Police Non-Emergency', number: '8468-9000-0' }
  ];

  // ========== SHARED INLINE STYLES ==========
  const cardBase = {
    background: 'rgba(17, 24, 39, 0.85)',
    backdropFilter: 'blur(12px)',
    border: '1px solid #1e2d45',
    borderRadius: '14px',
    padding: '20px',
    boxShadow: '0 4px 24px rgba(0,0,0,0.3)'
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
    fontFamily: 'inherit'
  };

  // ========== SELECTED ISSUE (for modal) ==========
  const selectedIssue = selectedIssueId ? issues.find(i => i.id === selectedIssueId) : null;

  // ========== MAIN DASHBOARD (TWO-COLUMN LAYOUT) ==========
  // MainApp is only mounted for authenticated users (gated by ProtectedRoute).
  // Sign-out lives in the top nav so users can end their session without
  // hitting the auth page first.
  const handleSignOut = () => {
    logout();
    navigate('/auth', { replace: true });
  };

  if (user) {
    const fireParticles = isIgnited ? generateFireParticles() : [];

    return (
      <div style={{ width: '100%', minHeight: '100vh', height: 'auto', background: '#0b0f19', overflow: 'auto' }}>

        {/* ===== FIRESTORM KEYFRAMES ===== */}
        <style>{`
          @keyframes fireRise {
            0% {
              transform: translateY(0px) translateX(0px) scale(1);
              opacity: 1;
            }
            40% {
              opacity: 0.85;
            }
            100% {
              transform: translateY(var(--rise-dist)) translateX(var(--drift-dist)) scale(0.3);
              opacity: 0;
            }
          }
          @keyframes fireShimmer {
            0%, 100% { filter: brightness(1); }
            50% { filter: brightness(1.6) drop-shadow(0 0 6px #f43f5e); }
          }
        `}</style>

        {/* ===== FIRESTORM PARTICLE OVERLAY ===== */}
        {isIgnited && (
          <div style={{
            position: 'fixed', top: 0, left: 0, width: '100vw', height: '100vh',
            zIndex: 10000, pointerEvents: 'none', overflow: 'hidden'
          }}>
            {fireParticles.map(p => (
              <div
                key={p.id}
                style={{
                  position: 'absolute',
                  left: `${p.left}%`,
                  bottom: '0px',
                  fontSize: `${p.size}px`,
                  '--rise-dist': `-${p.rise}vh`,
                  '--drift-dist': `${p.drift}px`,
                  animation: `fireRise ${p.duration}s ease-out ${p.delay}s forwards, fireShimmer ${p.duration * 0.5}s ease-in-out ${p.delay}s infinite`,
                  willChange: 'transform, opacity'
                }}
              >
                {p.symbol}
              </div>
            ))}
          </div>
        )}

        {/* ===== CONNECTIVITY BANNER ===== */}
        {isOffline && (
          <div style={{
            position: 'fixed', top: 0, left: 0, width: '100vw',
            background: '#f59e0b', color: '#000', textAlign: 'center',
            padding: '6px 0', fontSize: '12px', fontWeight: '700',
            zIndex: 10001, pointerEvents: 'none'
          }}>
            ⚠️ You are currently offline. Some features may be limited.
          </div>
        )}

        {/* ===== MASTER/DETAIL MODAL OVERLAY ===== */}
        {selectedIssue && (
          <div
            onClick={() => setSelectedIssueId(null)}
            style={{
              position: 'fixed', top: 0, left: 0, width: '100vw', height: '100vh',
              backgroundColor: 'rgba(11, 15, 25, 0.9)',
              backdropFilter: 'blur(16px)',
              zIndex: 9999,
              display: 'flex', alignItems: 'center', justifyContent: 'center',
              padding: '24px', boxSizing: 'border-box', overflowY: 'auto'
            }}
          >
            <div
              onClick={(e) => e.stopPropagation()}
              style={{
                width: '100%', maxWidth: '720px',
                background: 'rgba(17, 24, 39, 0.97)',
                border: '1px solid #2a3a52',
                borderRadius: '18px',
                padding: '36px',
                boxShadow: '0 0 60px rgba(244,63,94,0.2)',
                position: 'relative',
                boxSizing: 'border-box',
                maxHeight: '90vh', overflowY: 'auto'
              }}
            >
              {/* Close Button */}
              <button
                onClick={() => setSelectedIssueId(null)}
                style={{
                  position: 'absolute', top: '16px', right: '16px',
                  background: 'rgba(244,63,94,0.15)', border: '1px solid rgba(244,63,94,0.3)',
                  borderRadius: '8px', color: '#f43f5e', fontSize: '16px', fontWeight: 'bold',
                  padding: '8px 14px', cursor: 'pointer', zIndex: 1
                }}
              >
                ✕ Close
              </button>

              {/* AI Auto-Correction Banner */}
              {selectedIssue.autoCorrected && (
                <div style={{
                  padding: '10px 14px',
                  background: 'rgba(56, 189, 248, 0.15)',
                  border: '1px solid rgba(56, 189, 248, 0.3)',
                  borderRadius: '8px',
                  color: '#38bdf8',
                  fontSize: '13px',
                  fontWeight: '500',
                  marginBottom: '16px',
                  display: 'flex', alignItems: 'center', gap: '8px'
                }}>
                  <span>✨</span> We updated the title/category based on the photo — tap to review.
                </div>
              )}

              {/* Category Badge */}
              <div style={{
                display: 'inline-block', padding: '6px 14px',
                background: 'rgba(245, 158, 11, 0.15)', color: '#f59e0b',
                borderRadius: '6px', fontSize: '12px', fontWeight: '700',
                textTransform: 'uppercase', letterSpacing: '0.05em', marginBottom: '16px'
              }}>
                {selectedIssue.category}
              </div>

              {/* Issue Image */}
              {selectedIssue.image ? (
                <img
                  src={selectedIssue.image}
                  alt="Evidence"
                  style={{
                    width: '100%', maxHeight: '320px',
                    objectFit: 'cover', borderRadius: '12px',
                    marginBottom: '8px', border: '1px solid #1e2d45',
                    background: 'rgba(15,23,42,0.5)'
                  }}
                />
              ) : (
                <div style={{
                  width: '100%', height: '220px',
                  background: 'linear-gradient(135deg, rgba(244,63,94,0.12) 0%, rgba(17,24,39,0.8) 100%)',
                  borderRadius: '12px', display: 'flex', alignItems: 'center', justifyContent: 'center',
                  marginBottom: '24px', border: '1px solid #1e2d45', flexDirection: 'column', gap: '8px'
                }}>
                  <div style={{ fontSize: '48px' }}>📷</div>
                  <div style={{ fontSize: '13px', color: '#4b5563' }}>Evidence photo — metadata stripped</div>
                </div>
              )}
              {selectedIssue.image && (
                <div style={{ fontSize: '11px', color: '#4b5563', marginBottom: '24px', fontStyle: 'italic' }}>
                  Evidence photo — metadata stripped
                </div>
              )}

              {/* Full Description */}
              <div style={{ marginBottom: '20px' }}>
                <div style={{ fontSize: '11px', fontWeight: '600', color: '#4b5563', textTransform: 'uppercase', letterSpacing: '0.08em', marginBottom: '8px' }}>
                  Full Incident Report
                </div>
                <div style={{
                  fontSize: '15px', color: '#e2e8f0', lineHeight: '1.75',
                  wordBreak: 'break-word', overflowWrap: 'break-word', whiteSpace: 'normal'
                }}>
                  {selectedIssue.description}
                </div>
              </div>

              {/* Divider */}
              <div style={{ height: '1px', background: '#1e2d45', marginBottom: '20px' }} />

              {/* Details Grid */}
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '16px', marginBottom: '20px' }}>
                {[
                  { label: 'Landmark Address', value: selectedIssue.address },
                  { label: 'Locality Zone', value: selectedIssue.locality },
                  { label: 'Reported By', value: selectedIssue.userWhoReported },
                  { label: 'Issue ID', value: selectedIssue.id }
                ].map(row => (
                  <div key={row.label} style={{
                    background: 'rgba(15,23,42,0.5)', borderRadius: '8px', padding: '12px',
                    border: '1px solid #1e2d45'
                  }}>
                    <div style={{ fontSize: '10px', fontWeight: '600', color: '#4b5563', textTransform: 'uppercase', letterSpacing: '0.07em', marginBottom: '4px' }}>
                      {row.label}
                    </div>
                    <div style={{ fontSize: '13px', color: '#cbd5e1', wordBreak: 'break-word', overflowWrap: 'break-word', whiteSpace: 'normal' }}>
                      {row.value}
                    </div>
                  </div>
                ))}
              </div>

              {/* Comments Section */}
              <div style={{ marginBottom: '20px' }}>
                <div style={{ fontSize: '10px', fontWeight: '600', color: '#4b5563', textTransform: 'uppercase', letterSpacing: '0.07em', marginBottom: '12px' }}>
                  Community Discussion ({comments.length})
                </div>
                <div style={{ display: 'flex', gap: '8px', marginBottom: '16px' }}>
                  <input
                    type="text"
                    value={newCommentText}
                    onChange={(e) => setNewCommentText(e.target.value)}
                    placeholder={user ? "Add a comment..." : "Log in to discuss"}
                    disabled={!user}
                    style={{ ...inputStyle, flex: 1, padding: '8px 12px', fontSize: '13px' }}
                  />
                  <button
                    onClick={() => handlePostComment()}
                    disabled={!user || !newCommentText.trim()}
                    style={{
                      padding: '8px 16px',
                      background: (!user || !newCommentText.trim()) ? 'rgba(148,163,184,0.15)' : '#f43f5e',
                      color: 'white',
                      border: 'none',
                      borderRadius: '8px',
                      fontSize: '12px',
                      fontWeight: 'bold',
                      cursor: (!user || !newCommentText.trim()) ? 'not-allowed' : 'pointer'
                    }}
                  >
                    Post
                  </button>
                </div>
                <div style={{ maxHeight: '300px', overflowY: 'auto', paddingRight: '8px' }}>
                  {comments.length === 0 ? (
                    <div style={{ textAlign: 'center', padding: '20px', color: '#4b5563', fontSize: '13px', fontStyle: 'italic' }}>
                      No comments yet. Be the first to start the discussion!
                    </div>
                  ) : (
                    renderComments()
                  )}
                </div>
              </div>

              {/* GPS Coordinates Link */}
              <div style={{ marginBottom: '20px' }}>
                <div style={{ fontSize: '10px', fontWeight: '600', color: '#4b5563', textTransform: 'uppercase', letterSpacing: '0.07em', marginBottom: '6px' }}>
                  Raw GPS Coordinates
                </div>
                <a
                  href={`https://maps.google.com/?q=${selectedIssue.coordinates.lat},${selectedIssue.coordinates.lng}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  style={{ fontSize: '14px', color: '#38bdf8', textDecoration: 'none', wordBreak: 'break-all' }}
                >
                  🗺️ {selectedIssue.coordinates.lat.toFixed(6)}, {selectedIssue.coordinates.lng.toFixed(6)} — Open in Maps ↗
                </a>
              </div>

              {/* Status + Chrono */}
              <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap', alignItems: 'center' }}>
                <div style={{
                  padding: '8px 14px',
                  background: getStatusColor(selectedIssue.status) + '25',
                  color: getStatusColor(selectedIssue.status),
                  borderRadius: '8px', fontSize: '12px', fontWeight: '700'
                }}>
                  {selectedIssue.status}
                </div>
                {user && selectedIssue.status !== 'Resolved' && !selectedIssue.pendingResolution && (
                  <button
                    onClick={(e) => handleResolveRequest(selectedIssue.id, e)}
                    style={{
                      padding: '8px 14px',
                      background: 'rgba(16, 185, 129, 0.15)',
                      border: '1px solid rgba(16, 185, 129, 0.3)',
                      borderRadius: '8px',
                      color: '#10b981',
                      fontSize: '12px',
                      fontWeight: '600',
                      cursor: 'pointer',
                      whiteSpace: 'nowrap'
                    }}
                  >
                    ✅ Mark as Resolved
                  </button>
                )}
                {(() => {
                  const chrono = getChronoDisplay(selectedIssue);
                  return (
                    <div style={{
                      padding: '8px 14px', background: chrono.bg,
                      color: chrono.color, borderRadius: '8px', fontSize: '12px', fontWeight: '600'
                    }}>
                      {chrono.text}
                    </div>
                  );
                })()}
                <div style={{ marginLeft: 'auto' }}>
                  <div style={{
                    padding: '8px 14px', background: 'rgba(244,63,94,0.15)',
                    color: '#fb7185', borderRadius: '8px', fontSize: '13px', fontWeight: '700'
                  }}>
                    ⬆️ {selectedIssue.upvotes} upvotes
                  </div>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* ===== TOP NAVIGATION ===== */}
        <div style={{
          background: 'rgba(11, 15, 25, 0.9)',
          backdropFilter: 'blur(16px)',
          borderBottom: '1px solid #1e2d45',
          padding: '14px 28px',
          display: 'flex', alignItems: 'center', gap: '20px', flexWrap: 'wrap',
          position: 'sticky', top: 0, zIndex: 100
        }}>
          <div
            onClick={() => setIsIgnited(true)}
            title="Ignite the movement"
            style={{
              fontSize: '22px', fontWeight: 'bold',
              background: 'linear-gradient(135deg, #f43f5e 0%, #fb7185 100%)',
              WebkitBackgroundClip: 'text', WebkitTextFillColor: 'transparent',
              cursor: 'pointer', whiteSpace: 'nowrap',
              userSelect: 'none',
              transition: 'filter 0.2s ease'
            }}
            onMouseEnter={(e) => e.currentTarget.style.filter = 'brightness(1.25)'}
            onMouseLeave={(e) => e.currentTarget.style.filter = 'brightness(1)'}
          >
            JAAGRUK 🔥
          </div>

          <div style={{ flex: '1', minWidth: '220px', maxWidth: '560px', position: 'relative' }}>
            <input type="text" value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder="🔍 Search complaints by category or Delhi locality..."
              style={{ ...inputStyle, padding: '10px 18px', borderRadius: '10px', fontSize: '13px' }}
              onFocus={(e) => e.target.style.borderColor = '#f43f5e'}
              onBlur={(e) => e.target.style.borderColor = '#374151'}
            />
            {isSearching && (
              <div style={{
                position: 'absolute', right: '12px', top: '50%', transform: 'translateY(-50%)',
                fontSize: '14px', color: '#f43f5e', pointerEvents: 'none'
              }}>
                ⌛
              </div>
            )}
          </div>

          <div style={{ display: 'flex', gap: '10px', alignItems: 'center', flexWrap: 'wrap' }}>
            {[
              { label: '🏠 Home', page: 'home' },
              { label: '🗺️ Map', page: 'map' },
              { label: '📰 Daily Digest', page: 'digest' },
              { label: '📰 News & Facts', page: 'news' },
              { label: 'ℹ️ About Platform', page: 'about' },
              { label: `👤 ${user.username}`, page: 'profile' }
            ].map(btn => (
              <button key={btn.page} onClick={() => setActivePage(btn.page)} style={{
                padding: '9px 15px',
                background: activePage === btn.page ? '#f43f5e' : 'rgba(248,250,252,0.07)',
                border: '1px solid ' + (activePage === btn.page ? '#f43f5e' : '#2a3a52'),
                borderRadius: '8px',
                color: activePage === btn.page ? 'white' : '#94a3b8',
                fontSize: '13px', cursor: 'pointer',
                fontWeight: activePage === btn.page ? '600' : '400',
                transition: 'all 0.2s ease', whiteSpace: 'nowrap'
              }}>
                {btn.label}
              </button>
            ))}
            <button
              onClick={() => navigate('/admin')}
              title="Admin portal"
              style={{
                padding: '9px 14px',
                background: 'rgba(245, 158, 11, 0.12)',
                border: '1px solid rgba(245, 158, 11, 0.35)',
                borderRadius: '8px',
                color: '#f59e0b',
                fontSize: '13px',
                cursor: 'pointer',
                fontWeight: '600',
                whiteSpace: 'nowrap',
              }}
            >
              🛡️ Admin
            </button>
            <button
              onClick={() => navigate('/drafts')}
              title="My Drafts"
              style={{
                position: 'relative',
                padding: '9px 14px',
                background: 'rgba(245,158,11,0.12)',
                border: '1px solid rgba(245,158,11,0.3)',
                borderRadius: '8px',
                color: '#f59e0b',
                fontSize: '13px',
                cursor: 'pointer',
                fontWeight: '500',
              }}
            >
              📂 Drafts
              {draftsCount > 0 && (
                <span
                  aria-label={`${draftsCount} drafts pending`}
                  style={{
                    position: 'absolute',
                    top: '-6px',
                    right: '-6px',
                    minWidth: 20,
                    height: 20,
                    padding: '0 6px',
                    borderRadius: 999,
                    background: '#f43f5e',
                    color: '#fff',
                    fontSize: 11,
                    fontWeight: 700,
                    display: 'inline-flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    boxShadow: '0 0 0 2px #0b0f19',
                  }}
                >
                  {draftsCount}
                </span>
              )}
            </button>
            <button
              onClick={handleSignOut}
              title={`Sign out ${user.username}`}
              style={{
                padding: '9px 14px',
                background: 'transparent',
                border: '1px solid rgba(244, 63, 94, 0.3)',
                borderRadius: '8px',
                color: '#fb7185',
                fontSize: '13px',
                cursor: 'pointer',
                fontWeight: '500',
              }}
            >
              Sign out
            </button>
          </div>
        </div>

        {/* ===== MAP PAGE (full-bleed — breaks out of the 78/22 grid) ===== */}
        {activePage === 'map' && (
          <div style={{ position: 'relative', height: 'calc(100vh - 80px)', overflow: 'hidden' }}>
            <MapPage
              onPinOpen={(pin) => {
                // The map pin IDs are backend `id`s (already normalized),
                // so we can look them up directly in `issues`.
                setActiveTab('explore');
                setSelectedIssueId(pin.id);
              }}
              onReportFromHere={handleReportFromHere}
            />
          </div>
        )}

        {/* ===== RESPONSIVE LAYOUT (Stacks on mobile, 2-column on desktop) ===== */}
        {activePage !== 'map' && (
        <div style={{
          display: 'flex',
          flexDirection: 'column',
          gap: '24px',
          padding: '28px',
          maxWidth: '1600px',
          margin: '0 auto',
          alignItems: 'start',
          width: '100%',
          boxSizing: 'border-box'
        }}>

          {/* ============================================================
              COLUMN 1 — MAIN FLUID WORKSPACE
          ============================================================ */}
          <div style={{ width: '100%', minWidth: 0, overflow: 'auto' }}>

            {/* ===== DIGEST PAGE ===== */}
            {activePage === 'digest' && (
              <DigestView setSelectedIssueId={setSelectedIssueId} />
            )}

            {/* ===== HOME PAGE ===== */}
            {activePage === 'home' && (
              <div>
                {/* Tab Toggle */}
                <div style={{
                  display: 'flex', gap: '4px', marginBottom: '20px',
                  background: 'rgba(17,24,39,0.8)', border: '1px solid #1e2d45',
                  borderRadius: '12px', padding: '4px'
                }}>
                  {[
                    { id: 'explore', label: '🔍 Explore Grievances' },
                    { id: 'map', label: '🗺️ Live Map' },
                    { id: 'report', label: '✍️ File Report' }
                  ].map(tab => (
                    <button key={tab.id} onClick={() => setActiveTab(tab.id)} style={{
                      flex: '1', padding: '11px 16px',
                      background: activeTab === tab.id ? '#f43f5e' : 'transparent',
                      border: 'none', borderRadius: '8px',
                      color: activeTab === tab.id ? 'white' : '#94a3b8',
                      fontWeight: activeTab === tab.id ? '600' : '400',
                      cursor: 'pointer', transition: 'all 0.2s ease', fontSize: '14px'
                    }}>
                      {tab.label}
                    </button>
                  ))}
                </div>

                {/* ===== EXPLORE TAB ===== */}
                {activeTab === 'explore' && (
                  <div>
                    {/* Category Filters */}
                    <div style={{ display: 'flex', gap: '8px', overflowX: 'auto', paddingBottom: '10px', marginBottom: '20px' }}>
                      {['All', '🛣️ Potholes & Roads', '🕳️ Open Gutters', '🗑️ Garbage Dumps', '💡 Dead Streetlights', '🚶 Footpath Encroachment', '🚰 Pipeline Leaks', '🐂 Stray Hazards'].map(cat => (
                        <button key={cat} onClick={() => setActiveCategory(cat)} style={{
                          padding: '7px 14px',
                          background: activeCategory === cat ? '#f43f5e' : 'rgba(17,24,39,0.8)',
                          border: '1px solid ' + (activeCategory === cat ? '#f43f5e' : '#2a3a52'),
                          borderRadius: '8px',
                          color: activeCategory === cat ? 'white' : '#94a3b8',
                          fontSize: '12px', cursor: 'pointer', whiteSpace: 'nowrap',
                          transition: 'all 0.2s ease', fontWeight: activeCategory === cat ? '600' : '400'
                        }}>
                          {cat}
                        </button>
                      ))}
                    </div>

                    <div style={{ fontSize: '13px', fontWeight: '600', color: '#f43f5e', marginBottom: '14px' }}>
                      🔥 Trending Priority ({getFilteredIssues().length} issues)
                    </div>

                    {/* Issue Cards Grid */}
                    <div style={{
                      display: 'grid',
                      gridTemplateColumns: 'repeat(auto-fill, minmax(300px, 1fr))',
                      gap: '16px'
                    }}>
                      {getFilteredIssues().map(issue => {
                        const chrono = getChronoDisplay(issue);
                        return (
                          <div
                            key={issue.id}
                            onClick={() => setSelectedIssueId(issue.id)}
                            style={{
                              ...cardBase,
                              cursor: 'pointer',
                              transition: 'transform 0.2s ease, box-shadow 0.2s ease',
                              width: '100%', boxSizing: 'border-box',
                              overflow: 'hidden'
                            }}
                            onMouseEnter={(e) => {
                              e.currentTarget.style.transform = 'translateY(-3px)';
                              e.currentTarget.style.boxShadow = '0 8px 32px rgba(244,63,94,0.18)';
                            }}
                            onMouseLeave={(e) => {
                              e.currentTarget.style.transform = 'translateY(0)';
                              e.currentTarget.style.boxShadow = '0 4px 24px rgba(0,0,0,0.3)';
                            }}
                          >
                            {/* Category Badge */}
                            <div style={{
                              fontSize: '11px', color: '#f59e0b', fontWeight: '700',
                              marginBottom: '4px', textTransform: 'uppercase', letterSpacing: '0.05em',
                              wordBreak: 'break-word', overflowWrap: 'break-word', whiteSpace: 'normal'
                            }}>
                              {issue.category}
                            </div>
                            <div style={{
                              fontSize: '10px', color: '#94a3b8', fontWeight: '500',
                              marginBottom: '10px', textTransform: 'none',
                              wordBreak: 'break-word', overflowWrap: 'break-word', whiteSpace: 'normal'
                            }}>
                              🏛️ {issue.department}
                            </div>

                            {/* Evidence thumbnail */}
                            {issue.image && (
                              <img
                                src={issue.image}
                                alt=""
                                style={{
                                  width: '100%', height: '140px',
                                  objectFit: 'cover', borderRadius: '8px',
                                  marginBottom: '12px', border: '1px solid #1e2d45',
                                  background: 'rgba(15,23,42,0.5)'
                                }}
                              />
                            )}

                            {/* Truncated Description Snippet */}
                            <div style={{
                              fontSize: '14px', color: '#f1f5f9', fontWeight: '600',
                              marginBottom: '10px', lineHeight: '1.5',
                              wordBreak: 'break-word', overflowWrap: 'break-word', whiteSpace: 'normal',
                              width: '100%', boxSizing: 'border-box'
                            }}>
                              {issue.description.length > 90
                                ? issue.description.substring(0, 90) + '…'
                                : issue.description}
                            </div>

                            {/* Locality */}
                            <div style={{
                              fontSize: '12px', color: '#64748b', marginBottom: '12px',
                              wordBreak: 'break-word', overflowWrap: 'break-word', whiteSpace: 'normal'
                            }}>
                              📍 {issue.locality}
                            </div>

                            {/* Status Pill + Chrono */}
                            <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', marginBottom: '14px', alignItems: 'center' }}>
                              <div style={{
                                padding: '4px 10px',
                                background: getStatusColor(issue.status) + '25',
                                color: getStatusColor(issue.status),
                                borderRadius: '6px', fontSize: '11px', fontWeight: '600',
                                whiteSpace: 'nowrap'
                              }}>
                                {issue.status}
                              </div>
                              <div style={{
                                padding: '4px 10px', background: chrono.bg,
                                color: chrono.color, borderRadius: '6px',
                                fontSize: '11px', fontWeight: '600',
                                wordBreak: 'break-word', overflowWrap: 'break-word', whiteSpace: 'normal'
                              }}>
                                {chrono.text}
                              </div>
                            </div>

                            {/* Click to expand hint */}
                            <div style={{ fontSize: '11px', color: '#374151', marginBottom: '12px', fontStyle: 'italic' }}>
                              Tap card to view full details ↗
                            </div>

                            {/* Action Buttons */}
                            <div style={{ display: 'flex', gap: '8px' }}>
                              <button
                                onClick={(e) => handleUpvote(issue.id, e)}
                                disabled={upvotingIds.has(issue.id)}
                                style={{
                                  flex: '1', padding: '8px',
                                  background: upvotingIds.has(issue.id) ? 'rgba(148,163,184,0.15)' : 'rgba(244,63,94,0.18)',
                                  border: 'none', borderRadius: '7px',
                                  color: upvotingIds.has(issue.id) ? '#94a3b8' : '#f43f5e',
                                  fontSize: '12px', fontWeight: '700',
                                  cursor: upvotingIds.has(issue.id) ? 'wait' : 'pointer',
                                  opacity: upvotingIds.has(issue.id) ? 0.6 : 1,
                                  transition: 'all 0.2s'
                                }}
                              >
                                ⬆️ {issue.upvotes}
                              </button>
                              <button
                                onClick={(e) => handleEscalateToX(issue, e)}
                                style={{
                                  flex: '1', padding: '8px',
                                  background: 'rgba(30,41,59,0.8)', border: '1px solid #2a3a52',
                                  borderRadius: '7px', color: '#f8fafc',
                                  fontSize: '12px', fontWeight: '700', cursor: 'pointer',
                                  transition: 'all 0.2s'
                                }}
                              >
                                📢 Escalate
                              </button>
                            </div>
                          </div>
                        );
                      })}
                    </div>

                    {getFilteredIssues().length === 0 && (
                      <div style={{ textAlign: 'center', padding: '60px 20px', color: '#94a3b8' }}>
                        <div style={{ fontSize: '48px', marginBottom: '16px' }}>🔍</div>
                        <div>No issues found matching your filters</div>
                      </div>
                    )}
                  </div>
                )}

                {/* ===== MAP TAB ===== */}
                {activeTab === 'map' && (
                  <div style={{ position: 'relative', height: '520px', borderRadius: 12, overflow: 'hidden', border: '1px solid #1e2d45' }}>
                    <div style={{ fontSize: '13px', fontWeight: 600, color: '#f43f5e', marginBottom: '14px', position: 'absolute', top: -28, left: 0 }}>
                      🗺️ Live Delhi Map · {issues.length} reports pinned
                    </div>
                    <MapPage
                      onPinOpen={(pin) => {
                        setActiveTab('explore');
                        setSelectedIssueId(pin.id);
                      }}
                      onReportFromHere={handleReportFromHere}
                    />
                  </div>
                )}

                {/* ===== REPORT TAB ===== */}
                {activeTab === 'report' && (
                  <div style={{ maxWidth: '680px' }}>
                    {/* Progress Bar */}
                    <div style={{ ...cardBase, marginBottom: '20px' }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '10px' }}>
                        {[1, 2, 3, 4, 5].map(step => (
                          <div key={step} style={{
                            fontSize: '12px',
                            color: reportStep >= step ? '#f43f5e' : '#374151',
                            fontWeight: reportStep === step ? 'bold' : 'normal'
                          }}>
                            Step {step}
                          </div>
                        ))}
                      </div>
                      <div style={{ height: '4px', background: 'rgba(148,163,184,0.15)', borderRadius: '2px', overflow: 'hidden' }}>
                        <div style={{
                          height: '100%', width: `${(reportStep / 5) * 100}%`,
                          background: 'linear-gradient(90deg, #f43f5e 0%, #fb7185 100%)',
                          transition: 'width 0.3s ease'
                        }} />
                      </div>
                    </div>

                    <div style={{ ...cardBase }}>
                      {/* STEP 1 */}
                      {reportStep === 1 && (
                        <div>
                          <div style={{ fontSize: '20px', fontWeight: 'bold', color: '#f8fafc', marginBottom: '8px' }}>📸 Capture Evidence</div>
                          <div style={{ fontSize: '14px', color: '#94a3b8', marginBottom: '24px' }}>Upload a photo of the infrastructure issue. Metadata will be stripped.</div>
                          {!reportData.imagePreview ? (
                            <label style={{
                              display: 'block', padding: '60px', border: '2px dashed #1e2d45',
                              borderRadius: '12px', textAlign: 'center', cursor: 'pointer',
                              background: 'rgba(244,63,94,0.04)'
                            }}>
                              <div style={{ fontSize: '48px', marginBottom: '12px' }}>📸</div>
                              <div style={{ color: '#94a3b8', fontSize: '14px' }}>Click to upload or drag & drop</div>
                              <input type="file" accept="image/*" capture="environment" onChange={handleImageUpload} style={{ display: 'none' }} />
                            </label>
                          ) : (
                            <div>
                              <img src={reportData.imagePreview} alt="Preview" style={{ width: '100%', maxHeight: '300px', objectFit: 'contain', borderRadius: '8px', marginBottom: '16px' }} />
                              <div style={{ padding: '12px', background: 'rgba(16,185,129,0.1)', border: '1px solid #10b981', borderRadius: '8px', color: '#10b981', fontSize: '13px', marginBottom: '16px' }}>
                                ✅ Image processed and metadata stripped
                              </div>
                              <button onClick={() => setReportStep(2)} style={{ width: '100%', padding: '12px', background: '#f43f5e', color: 'white', border: 'none', borderRadius: '8px', fontWeight: 'bold', cursor: 'pointer' }}>
                                Next Step ➔
                              </button>
                            </div>
                          )}
                        </div>
                      )}

                      {/* STEP 2 */}
                      {reportStep === 2 && (
                        <div>
                          <div style={{ fontSize: '20px', fontWeight: 'bold', color: '#f8fafc', marginBottom: '8px' }}>🏷️ Classify Issue</div>
                          <div style={{ fontSize: '14px', color: '#94a3b8', marginBottom: '20px' }}>Select the appropriate infrastructure category.</div>
                          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: '12px', marginBottom: '24px' }}>
                            {['🛣️ Potholes & Roads', '🕳️ Open Gutters', '🗑️ Garbage Dumps', '💡 Dead Streetlights', '🚶 Footpath Encroachment', '🚰 Pipeline Leaks'].map(cat => (
                              <button key={cat} onClick={() => setReportData({ ...reportData, category: cat })} style={{
                                padding: '14px',
                                background: reportData.category === cat ? 'rgba(244,63,94,0.25)' : 'rgba(30,41,59,0.8)',
                                border: reportData.category === cat ? '2px solid #f43f5e' : '1px solid #2a3a52',
                                borderRadius: '8px', color: reportData.category === cat ? '#f43f5e' : '#94a3b8',
                                fontSize: '13px', fontWeight: '600', cursor: 'pointer', transition: 'all 0.2s',
                                wordBreak: 'break-word', overflowWrap: 'break-word', whiteSpace: 'normal'
                              }}>
                                {cat}
                              </button>
                            ))}
                          </div>
                          <div style={{ display: 'flex', gap: '12px' }}>
                            <button onClick={() => setReportStep(1)} style={{ flex: '1', padding: '12px', background: 'rgba(30,41,59,0.8)', border: '1px solid #2a3a52', borderRadius: '8px', color: '#94a3b8', fontWeight: 'bold', cursor: 'pointer' }}>← Back</button>
                            <button onClick={() => reportData.category && setReportStep(3)} disabled={!reportData.category} style={{ flex: '1.5', padding: '12px', background: reportData.category ? '#f43f5e' : 'rgba(148,163,184,0.15)', border: 'none', borderRadius: '8px', color: reportData.category ? 'white' : '#94a3b8', fontWeight: 'bold', cursor: reportData.category ? 'pointer' : 'not-allowed' }}>Next Step ➔</button>
                          </div>
                        </div>
                      )}

                      {/* STEP 3 */}
                      {reportStep === 3 && (
                        <div>
                          <div style={{ fontSize: '20px', fontWeight: 'bold', color: '#f8fafc', marginBottom: '8px' }}>📝 Describe & Locate Issue</div>
                          <div style={{ fontSize: '14px', color: '#94a3b8', marginBottom: '16px' }}>Provide details and specify the exact location.</div>
                          {[
                            { label: 'Locality Name', key: 'locality', type: 'input', placeholder: 'e.g., Safdarjung Enclave' },
                            { label: 'Brief Address & Landmark Context', key: 'address', type: 'textarea', placeholder: 'e.g., Outside Metro Pillar 12, near Lajpat Nagar Market...' },
                            { label: 'Detailed Description', key: 'description', type: 'textarea', placeholder: 'Describe what\'s wrong, hazard level, duration...' }
                          ].map(field => (
                            <div key={field.key} style={{ marginBottom: '16px' }}>
                              <label style={{ color: '#f8fafc', fontSize: '13px', fontWeight: '600', marginBottom: '8px', display: 'block' }}>{field.label}</label>
                              {field.type === 'input' ? (
                                <input type="text" value={reportData[field.key]} onChange={(e) => setReportData({ ...reportData, [field.key]: e.target.value })} placeholder={field.placeholder} style={inputStyle} />
                              ) : (
                                <textarea value={reportData[field.key]} onChange={(e) => setReportData({ ...reportData, [field.key]: e.target.value })} placeholder={field.placeholder} style={{ ...inputStyle, minHeight: field.key === 'description' ? '100px' : '72px', resize: 'vertical' }} />
                              )}
                            </div>
                          ))}
                          <div style={{ display: 'flex', gap: '12px', marginTop: '8px' }}>
                            <button onClick={() => setReportStep(2)} style={{ flex: '1', padding: '12px', background: 'rgba(30,41,59,0.8)', border: '1px solid #2a3a52', borderRadius: '8px', color: '#94a3b8', fontWeight: 'bold', cursor: 'pointer' }}>← Back</button>
                            <button onClick={() => (reportData.description.length >= 20 && reportData.address && reportData.locality) && setReportStep(4)} disabled={reportData.description.length < 20 || !reportData.address || !reportData.locality} style={{ flex: '1.5', padding: '12px', background: (reportData.description.length >= 20 && reportData.address && reportData.locality) ? '#f43f5e' : 'rgba(148,163,184,0.15)', border: 'none', borderRadius: '8px', color: (reportData.description.length >= 20 && reportData.address && reportData.locality) ? 'white' : '#94a3b8', fontWeight: 'bold', cursor: (reportData.description.length >= 20 && reportData.address && reportData.locality) ? 'pointer' : 'not-allowed' }}>Next Step ➔</button>
                          </div>
                        </div>
                      )}

                      {/* STEP 4 */}
                      {reportStep === 4 && (
                        <div>
                          <div style={{ fontSize: '20px', fontWeight: 'bold', color: '#f8fafc', marginBottom: '8px' }}>📍 Precision Geotag Lock</div>
                          <div style={{ fontSize: '14px', color: '#94a3b8', marginBottom: '24px' }}>Capture the exact location for accurate routing.</div>
                          {!reportData.coordinatesLocked ? (
                            <button onClick={handleGPSLock} style={{ width: '100%', padding: '36px', background: 'linear-gradient(135deg, #f43f5e 0%, #fb7185 100%)', color: 'white', border: 'none', borderRadius: '12px', fontSize: '18px', fontWeight: 'bold', cursor: 'pointer', marginBottom: '24px' }}>
                              📍 Capture Current Location
                            </button>
                          ) : (
                            <div style={{ padding: '20px', background: 'rgba(16,185,129,0.1)', border: '1px solid #10b981', borderRadius: '12px', marginBottom: '24px' }}>
                              <div style={{ fontSize: '15px', fontWeight: 'bold', color: '#10b981', marginBottom: '10px' }}>✅ Coordinates Locked</div>
                              <div style={{ fontSize: '13px', color: '#10b981', lineHeight: '1.6' }}>
                                <div><strong>Latitude:</strong> {reportData.coordinates.lat.toFixed(6)}</div>
                                <div><strong>Longitude:</strong> {reportData.coordinates.lng.toFixed(6)}</div>
                              </div>
                            </div>
                          )}
                          <div style={{ display: 'flex', gap: '12px' }}>
                            <button onClick={() => setReportStep(3)} style={{ flex: '1', padding: '12px', background: 'rgba(30,41,59,0.8)', border: '1px solid #2a3a52', borderRadius: '8px', color: '#94a3b8', fontWeight: 'bold', cursor: 'pointer' }}>← Back</button>
                            <button onClick={() => reportData.coordinatesLocked && setReportStep(5)} disabled={!reportData.coordinatesLocked} style={{ flex: '1.5', padding: '12px', background: reportData.coordinatesLocked ? '#f43f5e' : 'rgba(148,163,184,0.15)', border: 'none', borderRadius: '8px', color: reportData.coordinatesLocked ? 'white' : '#94a3b8', fontWeight: 'bold', cursor: reportData.coordinatesLocked ? 'pointer' : 'not-allowed' }}>Next Step ➔</button>
                          </div>
                        </div>
                      )}

                      {/* STEP 5 */}
                      {reportStep === 5 && (
                        <div>
                          <div style={{ fontSize: '20px', fontWeight: 'bold', color: '#f8fafc', marginBottom: '8px' }}>🚀 Review & Publish</div>
                          <div style={{ fontSize: '14px', color: '#94a3b8', marginBottom: '20px' }}>Final review before publishing to the public ledger.</div>
                          {reportData.imagePreview && (
                            <img src={reportData.imagePreview} alt="Evidence" style={{ width: '100%', maxHeight: '200px', objectFit: 'cover', borderRadius: '8px', marginBottom: '16px' }} />
                          )}
                          <div style={{ background: 'rgba(15,23,42,0.5)', border: '1px solid #1e2d45', borderRadius: '10px', padding: '16px', marginBottom: '24px' }}>
                            {[
                              { label: 'Category', value: reportData.category },
                              { label: 'Locality', value: reportData.locality },
                              { label: 'Address', value: reportData.address },
                              { label: 'Description', value: reportData.description }
                            ].map(row => (
                              <div key={row.label} style={{ marginBottom: '12px' }}>
                                <div style={{ fontSize: '11px', color: '#4b5563', fontWeight: '600', textTransform: 'uppercase' }}>{row.label}</div>
                                <div style={{ color: '#f8fafc', fontSize: '13px', marginTop: '4px', lineHeight: '1.5', wordBreak: 'break-word', overflowWrap: 'break-word', whiteSpace: 'normal' }}>{row.value}</div>
                              </div>
                            ))}
                          </div>
                          <div style={{ display: 'flex', gap: '12px' }}>
                            <button onClick={() => setReportStep(4)} style={{ flex: '1', padding: '12px', background: 'rgba(30,41,59,0.8)', border: '1px solid #2a3a52', borderRadius: '8px', color: '#94a3b8', fontWeight: 'bold', cursor: 'pointer' }}>← Back</button>
                            <button onClick={handlePublishReport} style={{ flex: '1.5', padding: '12px', background: 'linear-gradient(135deg, #f43f5e 0%, #fb7185 100%)', color: 'white', border: 'none', borderRadius: '8px', fontWeight: 'bold', cursor: 'pointer' }}>🚀 Publish Anonymously</button>
                          </div>
                        </div>
                      )}
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* ===== NEWS PAGE (ACCORDION) ===== */}
            {activePage === 'news' && (
              <div>
                <div style={{ fontSize: '22px', fontWeight: 'bold', color: '#f8fafc', marginBottom: '8px' }}>
                  📰 Delhi Civic Pulse
                </div>
                <div style={{ fontSize: '13px', color: '#4b5563', marginBottom: '24px' }}>
                  Click any headline to expand the full investigative brief.
                </div>
                <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
                  {newsHeadlines.map((news, idx) => (
                    <div
                      key={idx}
                      style={{
                        ...cardBase, padding: '0', overflow: 'hidden',
                        border: expandedNewsIndex === idx ? '1px solid rgba(244,63,94,0.4)' : '1px solid #1e2d45',
                        transition: 'border-color 0.2s ease'
                      }}
                    >
                      {/* Headline Row — always visible */}
                      <div
                        onClick={() => setExpandedNewsIndex(expandedNewsIndex === idx ? null : idx)}
                        style={{
                          padding: '18px 20px', cursor: 'pointer', display: 'flex',
                          alignItems: 'center', gap: '12px', justifyContent: 'space-between'
                        }}
                      >
                        <div style={{ minWidth: 0 }}>
                          <div style={{
                            fontSize: '15px', fontWeight: '700', color: '#f1f5f9',
                            marginBottom: '4px', lineHeight: '1.4',
                            wordBreak: 'break-word', overflowWrap: 'break-word', whiteSpace: 'normal'
                          }}>
                            {news.title}
                          </div>
                          <div style={{
                            fontSize: '12px', color: '#64748b',
                            wordBreak: 'break-word', overflowWrap: 'break-word', whiteSpace: 'normal'
                          }}>
                            {news.subtext}
                          </div>
                        </div>
                        <div style={{
                          color: expandedNewsIndex === idx ? '#f43f5e' : '#374151',
                          fontSize: '18px', flexShrink: 0,
                          transform: expandedNewsIndex === idx ? 'rotate(180deg)' : 'rotate(0deg)',
                          transition: 'transform 0.25s ease, color 0.2s'
                        }}>
                          ▾
                        </div>
                      </div>

                      {/* Expanded Body */}
                      {expandedNewsIndex === idx && (
                        <div style={{
                          padding: '0 20px 20px 20px',
                          borderTop: '1px solid #1e2d45'
                        }}>
                          <div style={{
                            fontSize: '14px', color: '#94a3b8', lineHeight: '1.75',
                            marginTop: '16px', marginBottom: '16px',
                            wordBreak: 'break-word', overflowWrap: 'break-word', whiteSpace: 'normal'
                          }}>
                            {news.body}
                          </div>
                          <div style={{
                            padding: '10px 14px',
                            background: 'rgba(244,63,94,0.08)',
                            border: '1px solid rgba(244,63,94,0.2)',
                            borderRadius: '8px',
                            fontSize: '12px', color: '#f59e0b', fontWeight: '600',
                            lineHeight: '1.6',
                            wordBreak: 'break-word', overflowWrap: 'break-word', whiteSpace: 'normal'
                          }}>
                            📊 {news.metrics}
                          </div>
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* ===== ABOUT PAGE (SCROLLABLE) ===== */}
            {activePage === 'about' && (
              <div style={{ ...cardBase, overflowY: 'auto', maxHeight: 'calc(100vh - 160px)' }}>
                <div style={{ fontSize: '26px', fontWeight: 'bold', color: '#f43f5e', marginBottom: '20px' }}>
                  About JAAGRUK 🔥
                </div>
                <div style={{ paddingRight: '8px' }}>
                  <div style={{ fontSize: '16px', fontWeight: '700', color: '#f8fafc', marginBottom: '12px' }}>
                    The Need for Decentralized Civic Intelligence
                  </div>
                  <div style={{ fontSize: '14px', color: '#94a3b8', lineHeight: '1.8', marginBottom: '28px' }}>
                    <p>
                      Delhi's urban infrastructure faces a systemic crisis: structural delays, overlapping jurisdictions (MCD vs PWD vs DDA), and communication blockades within municipal frameworks. Citizens report grievances through informal channels, and only 2% ever reach official records.
                    </p>
                    <p style={{ marginTop: '14px' }}>
                      The average pothole takes 45 days to repair due to bureaucratic jurisdictional disputes. Open sewers persist for months. Streetlights remain dead for weeks. The system is broken not because resources lack, but because accountability is fragmented across too many bodies with no unified civic ledger.
                    </p>
                    <p style={{ marginTop: '14px' }}>
                      Delhi's population of 33 million generates over 15,000 tonnes of municipal waste daily, yet the city's formal collection infrastructure handles barely 12,000 tonnes. This 3,000-tonne daily overflow ends up on roadsides, in storm drains, and in the Yamuna river — creating cascading civic health emergencies that are invisible to official records.
                    </p>
                  </div>

                  <div style={{ fontSize: '16px', fontWeight: '700', color: '#f8fafc', marginBottom: '12px' }}>
                    The Catalytic Need
                  </div>
                  <div style={{ fontSize: '14px', color: '#94a3b8', lineHeight: '1.8', marginBottom: '28px' }}>
                    <p>
                      Traditional complaint mechanisms fail for three structural reasons: fear of identification, absence of follow-through accountability, and no social pressure amplification. A complaint filed through the MCD mobile app vanishes into a database. There is no public record. No community witness. No pressure mechanism.
                    </p>
                    <p style={{ marginTop: '14px' }}>
                      JAAGRUK disrupts this model by creating a public ledger of civic failure — one that cannot be quietly archived. Every report is visible to all citizens, creating the kind of social pressure that accelerates official response times.
                    </p>
                  </div>

                  <div style={{ fontSize: '16px', fontWeight: '700', color: '#f8fafc', marginBottom: '12px' }}>
                    The JAAGRUK Structural Advantages
                  </div>
                  <div style={{ fontSize: '14px', color: '#94a3b8', lineHeight: '1.8' }}>
                    {[
                      { title: 'Complete Anonymity', desc: 'Zero PII protocol means no names, emails, or phone numbers. Your identity is structurally detached from your reports. Even the platform itself cannot identify you from your complaints.' },
                      { title: 'On-Device Privacy', desc: 'Image metadata is stripped locally on your device before any upload. No cloud processing of your evidence. No EXIF data leaks. Your location at time of photo capture is never logged.' },
                      { title: 'Public Amplification', desc: 'Every report is visible to all citizens and indexed publicly. This creates organic social pressure on ward-level officials and becomes a searchable accountability record.' },
                      { title: 'Direct Escalation Engine', desc: 'One-click escalation to @MCD_Delhi and media outlets using pre-populated Twitter intent URLs. The report context, GPS data, and agency handle are pre-filled — your only action is to post.' },
                      { title: 'Trending-Based Prioritisation', desc: 'The most upvoted issues bubble to the top naturally, creating crowdsourced prioritisation. Issues with high community upvotes represent genuine public priority — not bureaucratic queue position.' }
                    ].map(item => (
                      <div key={item.title} style={{ marginBottom: '16px', paddingLeft: '16px', borderLeft: '2px solid rgba(16,185,129,0.4)' }}>
                        <div style={{ fontWeight: '700', color: '#10b981', marginBottom: '4px' }}>{item.title}</div>
                        <div style={{ wordBreak: 'break-word', overflowWrap: 'break-word', whiteSpace: 'normal' }}>{item.desc}</div>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            )}

            {/* ===== PROFILE PAGE ===== */}
            {activePage === 'profile' && (
              <div>
                {/* Profile Header Card */}
                <div style={{ ...cardBase, marginBottom: '20px' }}>
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '16px', marginBottom: '16px', flexWrap: 'wrap' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '16px', minWidth: 0 }}>
                      <div style={{
                        width: '56px', height: '56px',
                        background: user.avatar
                          ? `url(${user.avatar})`
                          : 'linear-gradient(135deg, #f43f5e 0%, #fb7185 100%)',
                        backgroundSize: 'cover',
                        backgroundPosition: 'center',
                        borderRadius: '50%', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '26px', flexShrink: 0,
                        border: '2px solid #f43f5e'
                      }}>
                        {!user.avatar && '👤'}
                      </div>
                      <div style={{ minWidth: 0 }}>
                        <div style={{ fontSize: '20px', fontWeight: 'bold', color: '#f8fafc', wordBreak: 'break-word', overflowWrap: 'break-word', whiteSpace: 'normal' }}>{user.username}</div>
                        <div style={{ fontSize: '13px', color: '#64748b' }}>📍 {user.locality} • 👥 {user.ageBracket}</div>
                        {user.bio && (
                          <div style={{ fontSize: '12px', color: '#94a3b8', marginTop: '4px', fontStyle: 'italic', wordBreak: 'break-word', overflowWrap: 'break-word', whiteSpace: 'normal' }}>
                            "{user.bio}"
                          </div>
                        )}
                      </div>
                    </div>
                    <button onClick={() => {
                      setIsEditingProfile(!isEditingProfile);
                      if (!isEditingProfile) {
                        setEditFormData({
                          username: user.username,
                          bio: user.bio || '',
                          currentPassword: '',
                          newPassword: '',
                          avatarPreview: user.avatar || null
                        });
                      }
                    }} style={{
                      padding: '8px 14px',
                      background: isEditingProfile ? 'rgba(244,63,94,0.25)' : 'rgba(16,185,129,0.15)',
                      border: isEditingProfile ? '1px solid #f43f5e' : '1px solid #10b981',
                      borderRadius: '8px',
                      color: isEditingProfile ? '#f43f5e' : '#10b981',
                      fontSize: '12px',
                      fontWeight: '700',
                      cursor: 'pointer',
                      whiteSpace: 'nowrap'
                    }}>
                      {isEditingProfile ? '✕ Cancel' : '✏️ Edit Civic Profile'}
                    </button>
                  </div>
                  <div style={{ display: 'inline-block', padding: '7px 16px', background: 'rgba(16,185,129,0.15)', color: '#10b981', borderRadius: '20px', fontSize: '12px', fontWeight: '600' }}>
                    🏅 Vigilance Rank: Active Citizen
                  </div>
                </div>

                {/* ===== EDIT PROFILE FORM ===== */}
                {isEditingProfile && (
                  <div style={{ ...cardBase, marginBottom: '20px' }}>
                    <div style={{ fontSize: '18px', fontWeight: 'bold', color: '#f8fafc', marginBottom: '20px' }}>
                      ✏️ Update Your Civic Profile
                    </div>

                    {/* Avatar Upload */}
                    <div style={{ marginBottom: '20px' }}>
                      <label style={{ display: 'block', color: '#f8fafc', fontSize: '13px', fontWeight: '600', marginBottom: '10px' }}>
                        📸 Profile Avatar
                      </label>
                      {editFormData.avatarPreview && (
                        <div style={{ marginBottom: '12px', display: 'flex', alignItems: 'center', gap: '12px' }}>
                          <img src={editFormData.avatarPreview} alt="Avatar Preview" style={{
                            width: '80px', height: '80px', borderRadius: '50%', objectFit: 'cover',
                            border: '2px solid #f43f5e'
                          }} />
                          <button onClick={() => setEditFormData({ ...editFormData, avatarPreview: null })} style={{
                            padding: '6px 12px', background: 'rgba(244,63,94,0.15)', border: '1px solid rgba(244,63,94,0.3)',
                            borderRadius: '6px', color: '#f43f5e', fontSize: '12px', cursor: 'pointer', fontWeight: '600'
                          }}>
                            ✕ Remove
                          </button>
                        </div>
                      )}
                      <label style={{
                        display: 'block', padding: '24px', border: '2px dashed #1e2d45',
                        borderRadius: '8px', textAlign: 'center', cursor: 'pointer',
                        background: 'rgba(244,63,94,0.04)', color: '#94a3b8', fontSize: '12px'
                      }}>
                        📷 Click to upload new avatar
                        <input type="file" accept="image/*" onChange={(e) => {
                          const file = e.target.files[0];
                          if (!file) return;
                          const reader = new FileReader();
                          reader.onload = (event) => {
                            const img = new Image();
                            img.onload = () => {
                              const canvas = document.createElement('canvas');
                              const SIZE = 200;
                              canvas.width = SIZE;
                              canvas.height = SIZE;
                              const ctx = canvas.getContext('2d');
                              const minDim = Math.min(img.width, img.height);
                              const sx = (img.width - minDim) / 2;
                              const sy = (img.height - minDim) / 2;
                              ctx.drawImage(img, sx, sy, minDim, minDim, 0, 0, SIZE, SIZE);
                              const compressed = canvas.toDataURL('image/jpeg', 0.75);
                              setEditFormData({ ...editFormData, avatarPreview: compressed });
                            };
                            img.src = event.target.result;
                          };
                          reader.readAsDataURL(file);
                        }} style={{ display: 'none' }} />
                      </label>
                    </div>

                    {/* Username Field */}
                    <div style={{ marginBottom: '16px' }}>
                      <label style={{ display: 'block', color: '#f8fafc', fontSize: '13px', fontWeight: '600', marginBottom: '8px' }}>
                        New Anonymous Handle
                      </label>
                      <input
                        type="text"
                        value={editFormData.username}
                        onChange={(e) => setEditFormData({ ...editFormData, username: e.target.value })}
                        placeholder="e.g., Jaagruk_SouthDelhi"
                        style={inputStyle}
                        onFocus={(e) => e.target.style.borderColor = '#f43f5e'}
                        onBlur={(e) => e.target.style.borderColor = '#374151'}
                      />
                    </div>

                    {/* Bio Field */}
                    <div style={{ marginBottom: '20px' }}>
                      <label style={{ display: 'block', color: '#f8fafc', fontSize: '13px', fontWeight: '600', marginBottom: '8px' }}>
                        User Biography / Bio
                      </label>
                      <textarea
                        value={editFormData.bio}
                        onChange={(e) => setEditFormData({ ...editFormData, bio: e.target.value })}
                        placeholder="e.g., Tracking streetlights in South West Delhi"
                        style={{ ...inputStyle, minHeight: '72px', resize: 'vertical' }}
                      />
                    </div>

                    {/* Password Reset */}
                    <div style={{ marginBottom: '20px', paddingTop: '16px', borderTop: '1px solid #1e2d45' }}>
                      <div style={{ fontSize: '13px', fontWeight: '700', color: '#f59e0b', marginBottom: '14px', display: 'flex', alignItems: 'center', gap: '6px' }}>
                        🔐 Password Reset <span style={{ fontSize: '11px', color: '#64748b', fontWeight: '400' }}>(leave blank to keep current)</span>
                      </div>
                      <div style={{ marginBottom: '12px' }}>
                        <label style={{ display: 'block', color: '#f8fafc', fontSize: '12px', fontWeight: '600', marginBottom: '6px' }}>
                          Current Password
                        </label>
                        <input
                          type="password"
                          value={editFormData.currentPassword}
                          onChange={(e) => setEditFormData({ ...editFormData, currentPassword: e.target.value })}
                          placeholder="Enter your current password to change it"
                          style={{ ...inputStyle, fontSize: '13px' }}
                          onFocus={(e) => e.target.style.borderColor = '#f59e0b'}
                          onBlur={(e) => e.target.style.borderColor = '#374151'}
                        />
                      </div>
                      <div>
                        <label style={{ display: 'block', color: '#f8fafc', fontSize: '12px', fontWeight: '600', marginBottom: '6px' }}>
                          New Password
                        </label>
                        <input
                          type="password"
                          value={editFormData.newPassword}
                          onChange={(e) => setEditFormData({ ...editFormData, newPassword: e.target.value })}
                          placeholder="Enter new password"
                          style={{ ...inputStyle, fontSize: '13px' }}
                          onFocus={(e) => e.target.style.borderColor = '#f59e0b'}
                          onBlur={(e) => e.target.style.borderColor = '#374151'}
                        />
                      </div>
                    </div>

                    {/* Save status banner */}
                    {profileSaveStatus && (
                      <div style={{
                        marginBottom: '12px',
                        padding: '10px 14px',
                        background: profileSaveStatus.tone === 'error' ? 'rgba(244,63,94,0.12)' : 'rgba(16,185,129,0.12)',
                        border: '1px solid ' + (profileSaveStatus.tone === 'error' ? 'rgba(244,63,94,0.35)' : 'rgba(16,185,129,0.35)'),
                        borderRadius: '8px',
                        color: profileSaveStatus.tone === 'error' ? '#fb7185' : '#10b981',
                        fontSize: '13px',
                        wordBreak: 'break-word', overflowWrap: 'break-word',
                      }}>
                        {profileSaveStatus.text}
                      </div>
                    )}

                    {/* Action Buttons */}
                    <div style={{ display: 'flex', gap: '12px' }}>
                      <button
                        onClick={handleSaveProfile}
                        disabled={profileSubmitting}
                        style={{
                          flex: '1', padding: '12px',
                          background: profileSubmitting ? 'rgba(244,63,94,0.5)' : 'linear-gradient(135deg, #f43f5e 0%, #fb7185 100%)',
                          color: 'white', border: 'none', borderRadius: '8px', fontWeight: 'bold',
                          cursor: profileSubmitting ? 'wait' : 'pointer',
                          fontSize: '14px',
                          opacity: profileSubmitting ? 0.7 : 1,
                        }}
                      >
                        {profileSubmitting ? 'Please wait…' : '💾 Save Changes'}
                      </button>
                      <button
                        onClick={() => {
                          setIsEditingProfile(false);
                          setProfileSaveStatus(null);
                        }}
                        disabled={profileSubmitting}
                        style={{
                          flex: '1', padding: '12px', background: 'rgba(30,41,59,0.8)', color: '#94a3b8',
                          border: '1px solid #2a3a52', borderRadius: '8px', fontWeight: 'bold',
                          cursor: profileSubmitting ? 'not-allowed' : 'pointer',
                          fontSize: '14px',
                          opacity: profileSubmitting ? 0.6 : 1,
                        }}
                      >
                        ✕ Cancel
                      </button>
                    </div>
                  </div>
                )}

                {/* Stats Grid */}
                <div style={{ ...cardBase, display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(120px, 1fr))', gap: '12px', marginBottom: '20px' }}>
                  {[
                    { val: getUserIssues().length, label: 'Reports Filed', color: '#f43f5e' },
                    { val: getUserIssues().filter(i => i.status === 'Resolved').length, label: 'Resolved', color: '#10b981' },
                    { val: getUserIssues().reduce((sum, i) => sum + i.upvotes, 0), label: 'Total Upvotes', color: '#f59e0b' }
                  ].map(s => (
                    <div key={s.label} style={{ textAlign: 'center', padding: '8px' }}>
                      <div style={{ fontSize: '24px', fontWeight: 'bold', color: s.color }}>{s.val}</div>
                      <div style={{ fontSize: '11px', color: '#64748b' }}>{s.label}</div>
                    </div>
                  ))}
                </div>

                <div style={{ fontSize: '15px', fontWeight: 'bold', color: '#f8fafc', marginBottom: '14px' }}>
                  📋 My Filed Complaints
                </div>

                {getUserIssues().length === 0 ? (
                  <div style={{ ...cardBase, textAlign: 'center', padding: '40px' }}>
                    <div style={{ fontSize: '40px', marginBottom: '12px' }}>📝</div>
                    <div style={{ color: '#94a3b8', marginBottom: '16px' }}>You haven't filed any complaints yet</div>
                    <button onClick={() => { setActivePage('home'); setActiveTab('report'); }} style={{ padding: '10px 20px', background: '#f43f5e', color: 'white', border: 'none', borderRadius: '8px', fontSize: '13px', fontWeight: '600', cursor: 'pointer' }}>
                      File Your First Report
                    </button>
                  </div>
                ) : (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
                    {getUserIssues().map(issue => {
                      const chrono = getChronoDisplay(issue);
                      return (
                        <div key={issue.id} style={{ ...cardBase }}>
                          {issue.image && (
                            <img
                              src={issue.image}
                              alt=""
                              style={{
                                width: '100%', height: '160px',
                                objectFit: 'cover', borderRadius: '8px',
                                marginBottom: '12px', border: '1px solid #1e2d45'
                              }}
                            />
                          )}
                          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: '10px', flexWrap: 'wrap', gap: '8px' }}>
                            <div style={{ minWidth: 0 }}>
                              <div style={{ fontSize: '11px', color: '#f59e0b', fontWeight: '700', marginBottom: '4px', textTransform: 'uppercase' }}>{issue.category}</div>
                              <div style={{ fontSize: '13px', color: '#f8fafc', wordBreak: 'break-word', overflowWrap: 'break-word', whiteSpace: 'normal' }}>{issue.address}</div>
                            </div>
                            <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap', flexShrink: 0 }}>
                              <div style={{ padding: '4px 10px', background: getStatusColor(issue.status) + '25', color: getStatusColor(issue.status), borderRadius: '6px', fontSize: '11px', fontWeight: '600', whiteSpace: 'nowrap' }}>{issue.status}</div>
                              <div style={{ padding: '4px 10px', background: chrono.bg, color: chrono.color, borderRadius: '6px', fontSize: '11px', fontWeight: '600', whiteSpace: 'nowrap' }}>{chrono.text}</div>
                            </div>
                          </div>

                          {/* Timeline */}
                          <div style={{ display: 'flex', alignItems: 'center', gap: '6px', overflowX: 'auto', paddingTop: '10px', borderTop: '1px solid #1e2d45' }}>
                            {[
                              { label: 'Reported', emoji: '🔘', check: true },
                              { label: 'Verified', emoji: '🟡', check: issue.status !== 'Resolved' },
                              { label: 'Escalated', emoji: '🟠', check: issue.status === 'Escalated to Ministry' || issue.status === 'Resolved' },
                              { label: 'Resolved', emoji: '🟢', check: issue.status === 'Resolved' }
                            ].map((stage, idx, arr) => (
                              <React.Fragment key={stage.label}>
                                <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', minWidth: '54px' }}>
                                  <div style={{ fontSize: '16px', marginBottom: '2px', opacity: stage.check ? 1 : 0.25 }}>{stage.emoji}</div>
                                  <div style={{ fontSize: '9px', color: stage.check ? '#f8fafc' : '#374151', textAlign: 'center' }}>{stage.label}</div>
                                </div>
                                {idx < arr.length - 1 && (
                                  <div style={{ flex: '1', height: '2px', background: stage.check ? '#f43f5e' : '#1e2d45', minWidth: '10px' }} />
                                )}
                              </React.Fragment>
                            ))}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            )}
          </div>

          {/* ============================================================
              COLUMN 2 — PINNED RIGHT SIDEBAR (Platform Metrics + Emergency)
          ============================================================ */}
          <div style={{
            display: 'flex', flexDirection: 'column', gap: '16px',
            position: 'sticky', top: '80px',
            alignSelf: 'start'
          }}>

            {/* Platform Metrics */}
            <div style={{ ...cardBase }}>
              <div style={{ fontSize: '11px', color: '#f43f5e', fontWeight: '700', marginBottom: '14px', textTransform: 'uppercase', letterSpacing: '0.08em' }}>
                📊 Platform Metrics
              </div>
              {[
                { label: 'Active Citizens', val: new Set(issues.map(i => i.userWhoReported)).size + 1, color: '#f43f5e' },
                { label: 'Grievances Logged', val: issues.length, color: '#10b981' },
                { label: 'Resolved This Week', val: issues.filter(i => i.status === 'Resolved' && (Date.now() - i.timestamp) < 7 * 86400000).length, color: '#f59e0b' },
                { label: 'Total Upvotes Cast', val: issues.reduce((sum, i) => sum + i.upvotes, 0), color: '#38bdf8' }
              ].map(metric => (
                <div key={metric.label} style={{ marginBottom: '14px' }}>
                  <div style={{ fontSize: '11px', color: '#4b5563', marginBottom: '3px' }}>{metric.label}</div>
                  <div style={{ fontSize: '22px', fontWeight: 'bold', color: metric.color }}>{metric.val}</div>
                </div>
              ))}

              {/* Knowledge Fact */}
              <div style={{ height: '1px', background: '#1e2d45', margin: '12px 0' }} />
              <div style={{ fontSize: '11px', color: '#10b981', fontWeight: '700', marginBottom: '8px', textTransform: 'uppercase', letterSpacing: '0.06em' }}>
                Knowledge Base
              </div>
              <div style={{ fontSize: '13px', color: '#94a3b8', lineHeight: '1.6', marginBottom: '10px', wordBreak: 'break-word', overflowWrap: 'break-word', whiteSpace: 'normal' }}>
                {didYouKnow[selectedFactIndex]}
              </div>
              <div style={{ display: 'flex', gap: '6px', alignItems: 'center' }}>
                <button onClick={() => setSelectedFactIndex((selectedFactIndex - 1 + didYouKnow.length) % didYouKnow.length)} style={{ flex: '1', padding: '6px', background: 'rgba(244,63,94,0.15)', border: 'none', borderRadius: '6px', color: '#f43f5e', cursor: 'pointer', fontSize: '11px', fontWeight: '600' }}>← Prev</button>
                <span style={{ color: '#374151', fontSize: '11px' }}>{selectedFactIndex + 1}/{didYouKnow.length}</span>
                <button onClick={() => setSelectedFactIndex((selectedFactIndex + 1) % didYouKnow.length)} style={{ flex: '1', padding: '6px', background: 'rgba(244,63,94,0.15)', border: 'none', borderRadius: '6px', color: '#f43f5e', cursor: 'pointer', fontSize: '11px', fontWeight: '600' }}>Next →</button>
              </div>
            </div>

            {/* Emergency Contacts */}
            <div style={{ ...cardBase }}>
              <div style={{ fontSize: '11px', color: '#f43f5e', fontWeight: '700', marginBottom: '14px', textTransform: 'uppercase', letterSpacing: '0.08em' }}>
                🚨 Emergency Contacts
              </div>
              {emergencyContacts.map((contact, idx) => (
                <div key={idx} style={{
                  paddingBottom: idx < emergencyContacts.length - 1 ? '12px' : 0,
                  marginBottom: idx < emergencyContacts.length - 1 ? '12px' : 0,
                  borderBottom: idx < emergencyContacts.length - 1 ? '1px solid #1e2d45' : 'none'
                }}>
                  <div style={{ fontSize: '12px', fontWeight: '600', color: '#cbd5e1', marginBottom: '3px', wordBreak: 'break-word', overflowWrap: 'break-word', whiteSpace: 'normal' }}>{contact.name}</div>
                  <div style={{ fontSize: '15px', fontWeight: 'bold', color: '#f43f5e' }}>{contact.number}</div>
                </div>
              ))}
            </div>
          </div>
        </div>
        )}

        {/* ===== FLOATING ACTION BUTTON (Snap Issue) ===== */}
        <button
          onClick={() => setCameraOpen(true)}
          title="Snap Issue"
          aria-label="Snap Issue"
          style={{
            position: 'fixed',
            bottom: '24px',
            right: '24px',
            zIndex: 1000,
            display: 'flex',
            alignItems: 'center',
            gap: '8px',
            padding: '14px 20px',
            background: 'linear-gradient(135deg, #f43f5e 0%, #fb7185 100%)',
            color: '#fff',
            border: 'none',
            borderRadius: '999px',
            fontSize: '14px',
            fontWeight: 700,
            cursor: 'pointer',
            boxShadow: '0 8px 30px rgba(244,63,94,0.45)',
            transition: 'transform 0.15s ease, box-shadow 0.2s ease',
          }}
          onMouseEnter={(e) => {
            e.currentTarget.style.transform = 'translateY(-2px) scale(1.03)';
            e.currentTarget.style.boxShadow = '0 12px 36px rgba(244,63,94,0.55)';
          }}
          onMouseLeave={(e) => {
            e.currentTarget.style.transform = 'translateY(0) scale(1)';
            e.currentTarget.style.boxShadow = '0 8px 30px rgba(244,63,94,0.45)';
          }}
        >
          📸 Snap Issue
        </button>

        {/* ===== CAMERA MODAL ===== */}
        {cameraOpen && (
          <CaptureCamera
            onClose={() => setCameraOpen(false)}
            onReport={handleCameraReport}
            onToast={(message) => setToast(message)}
          />
        )}

        {/* ===== DRAFT FINISH DIALOG ===== */}
        {activeDraft && (
          <DraftFinishDialog
            draft={activeDraft}
            onClose={() => setActiveDraft(null)}
            onSubmitted={async () => {
              setActiveDraft(null);
              try {
                const data = await api.get('/issues');
                setIssues(data.map(normalizeIssue).filter(Boolean));
              } catch { /* ignore */ }
              setToast('Report published from draft.');
            }}
            onExpired={() => {
              setActiveDraft(null);
              setToast('That draft expired. Capture again to file a fresh report.');
            }}
          />
        )}

        {/* ===== TOAST ===== */}
        {toast && (
          <div
            role="status"
            style={{
              position: 'fixed',
              bottom: '90px',
              right: '24px',
              zIndex: 1100,
              maxWidth: '320px',
              padding: '12px 16px',
              background: 'rgba(17, 24, 39, 0.95)',
              border: '1px solid rgba(244, 63, 94, 0.45)',
              borderRadius: '10px',
              color: '#f8fafc',
              fontSize: '13px',
              boxShadow: '0 8px 24px rgba(0,0,0,0.4)',
              backdropFilter: 'blur(8px)',
            }}
          >
            {toast}
          </div>
        )}
      </div>
    );
  }

  return null;
};

export default MainApp;