import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  deleteDraft,
  getAllDrafts,
} from '../lib/draftStore';

// 48-hour hard cap on draft lifetime, per the spec. After this the photo + GPS
// stamp is considered stale (a Delhi pothole in monsoon is not the same beast
// 2 days later) and the user is pushed to recapture.
const DRAFT_TTL_MS = 48 * 60 * 60 * 1000;

function relativeTime(iso) {
  const then = new Date(iso).getTime();
  const diff = Date.now() - then;
  if (!Number.isFinite(diff) || diff < 0) return 'just now';
  const minutes = Math.floor(diff / 60_000);
  if (minutes < 1) return 'just now';
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours} hour${hours === 1 ? '' : 's'} ago`;
  const days = Math.floor(hours / 24);
  return `${days} day${days === 1 ? '' : 's'} ago`;
}

function expiryFor(iso) {
  const created = new Date(iso).getTime();
  if (!Number.isFinite(created)) {
    return { expired: true, label: '⛔ Expired', tone: 'expired', msLeft: 0 };
  }
  const msLeft = DRAFT_TTL_MS - (Date.now() - created);
  if (msLeft <= 0) {
    return { expired: true, label: '⛔ Expired', tone: 'expired', msLeft: 0 };
  }
  const hours = msLeft / 3_600_000;
  if (hours < 2) {
    const mins = Math.max(1, Math.floor(msLeft / 60_000));
    return {
      expired: false,
      label: `⚠️ Expiring soon (< 2h) — ${mins} min left`,
      tone: 'urgent',
      msLeft,
    };
  }
  if (hours < 24) {
    return {
      expired: false,
      label: `⏳ Expires in ${Math.floor(hours)} hour${Math.floor(hours) === 1 ? '' : 's'}`,
      tone: 'soon',
      msLeft,
    };
  }
  const days = Math.floor(hours / 24);
  return {
    expired: false,
    label: `⏳ Expires in ${days} day${days === 1 ? '' : 's'}`,
    tone: 'fresh',
    msLeft,
  };
}

export default function DraftsPage() {
  const navigate = useNavigate();
  const [drafts, setDrafts] = useState([]);
  const [loading, setLoading] = useState(true);

  // Re-render the countdown badges every minute. We don't actually mutate
  // state — we bump a tick counter that drives a useMemo re-compute. Cheap
  // and keeps the chips honest without prop-drilling the time.
  const [tick, setTick] = useState(0);
  useEffect(() => {
    const id = setInterval(() => setTick((n) => n + 1), 60_000);
    return () => clearInterval(id);
  }, []);

  const loadDrafts = async () => {
    setLoading(true);
    try {
      setDrafts(await getAllDrafts());
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadDrafts();
  }, []);

  // Pair each draft with its expiry metadata. tick forces a refresh on the
  // minute interval so the chips count down visibly.
  const decorated = useMemo(() => {
    return drafts.map((draft) => ({
      ...draft,
      expiry: expiryFor(draft.createdAt),
      captured: relativeTime(draft.createdAt),
    }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [drafts, tick]);

  const freshCount = decorated.filter((d) => !d.expiry.expired).length;
  const expiredCount = decorated.length - freshCount;

  const completeDraft = (draft) => {
    if (draft.expiry.expired) return; // belt + suspenders
    navigate('/app', {
      state: { captureDraft: draft },
    });
  };

  const removeDraft = async (id) => {
    await deleteDraft(id);
    setDrafts((current) => current.filter((draft) => draft.id !== id));
  };

  const purgeExpired = async () => {
    const expired = decorated.filter((d) => d.expiry.expired);
    await Promise.all(expired.map((d) => deleteDraft(d.id)));
    setDrafts((current) => current.filter((draft) => !expired.find((e) => e.id === draft.id)));
  };

  return (
    <main style={styles.page}>
      <header style={styles.header}>
        <button onClick={() => navigate(-1)} style={styles.back} aria-label="Back">←</button>
        <div style={{ flex: 1, minWidth: 0 }}>
          <h1 style={styles.title}>Offline Drafts</h1>
          <p style={styles.subtitle}>
            Photo + GPS captured but not yet published. Drafts auto-expire after 48 hours.
          </p>
        </div>
        {expiredCount > 0 && (
          <button onClick={purgeExpired} style={styles.purgeAll}>
            🧹 Purge {expiredCount} expired
          </button>
        )}
      </header>

      {loading ? (
        <div style={styles.statusBox}>Loading drafts…</div>
      ) : !decorated.length ? (
        <section style={styles.empty}>
          <div style={styles.emptyEmoji}>📂</div>
          <h2 style={styles.emptyTitle}>No saved drafts</h2>
          <p style={styles.emptyBody}>
            Capture an issue with the <strong>📸 Snap Issue</strong> button and
            save it locally to complete the report later.
          </p>
          <button onClick={() => navigate('/app')} style={styles.emptyCta}>
            Go to dashboard
          </button>
        </section>
      ) : (
        <>
          <div style={styles.summaryRow}>
            <div style={styles.summaryChip}>
              <span style={{ ...styles.summaryDot, ...styles.summaryDotFresh }} />
              {freshCount} active
            </div>
            <div style={styles.summaryChip}>
              <span style={{ ...styles.summaryDot, ...styles.summaryDotExpired }} />
              {expiredCount} expired
            </div>
            <div style={styles.summaryChip}>
              <span style={{ ...styles.summaryDot, ...styles.summaryDotNeutral }} />
              {decorated.length} total
            </div>
          </div>

          <div style={styles.grid}>
            {decorated.map((draft) => (
              <DraftCard
                key={draft.id}
                draft={draft}
                onFinish={() => completeDraft(draft)}
                onDelete={() => removeDraft(draft.id)}
              />
            ))}
          </div>
        </>
      )}
    </main>
  );
}

function DraftCard({ draft, onFinish, onDelete }) {
  const { expiry, captured, photos = [], latitude, longitude, accuracy, address, createdAt } = draft;
  const cover = photos[0];
  const remainingPhotos = Math.max(0, photos.length - 1);

  const badgeStyle = (() => {
    switch (expiry.tone) {
      case 'fresh':  return styles.badgeFresh;
      case 'soon':   return styles.badgeSoon;
      case 'urgent': return styles.badgeUrgent;
      case 'expired':return styles.badgeExpired;
      default:       return styles.badgeSoon;
    }
  })();

  return (
    <article style={{ ...styles.card, ...(expiry.expired ? styles.cardExpired : null) }}>
      {/* COVER — left column thumbnail */}
      <div style={styles.cover}>
        {cover ? (
          <img src={cover} alt="Draft evidence preview" style={styles.coverImg} />
        ) : (
          <div style={styles.coverPlaceholder}>📷</div>
        )}
        {remainingPhotos > 0 && (
          <div style={styles.coverBadge}>+{remainingPhotos} more</div>
        )}
      </div>

      {/* META — right column */}
      <div style={styles.meta}>
        <div style={styles.metaTop}>
          <div style={styles.metaTime}>
            <span style={styles.metaTimeEmoji}>🕒</span>
            {captured}
          </div>
          <div style={{ ...badgeStyle }}>
            {expiry.label}
          </div>
        </div>

        <div style={styles.metaCoords}>
          <span style={styles.metaCoordsEmoji}>📍</span>
          <span style={styles.metaCoordsText}>
            {Number(latitude).toFixed(5)}, {Number(longitude).toFixed(5)}
          </span>
          {accuracy ? <span style={styles.metaCoordsAcc}>±{Math.round(accuracy)}m</span> : null}
        </div>

        {address ? (
          <div style={styles.metaAddress} title={address}>
            🏠 {address}
          </div>
        ) : null}

        <div style={styles.metaFooter}>
          <div style={styles.metaCount}>
            {photos.length} photo{photos.length === 1 ? '' : 's'}
          </div>
          <div style={styles.metaId} title={createdAt}>
            #{String(draft.id).slice(-6)}
          </div>
        </div>

        <div style={styles.actions}>
          <button
            onClick={onFinish}
            disabled={expiry.expired}
            style={{
              ...styles.primary,
              ...(expiry.expired ? styles.primaryDisabled : null),
            }}
            title={expiry.expired ? 'Draft expired — recapture to file a report' : 'Finish and publish this report'}
          >
            Finish Report ➔
          </button>
          <button
            onClick={onDelete}
            style={styles.delete}
            title={expiry.expired ? 'Purge expired draft' : 'Delete draft'}
          >
            {expiry.expired ? '🗑️ Purge' : '🗑️ Delete'}
          </button>
        </div>
      </div>
    </article>
  );
}

const styles = {
  page: {
    // Position fixed so the global html/body `overflow: hidden` rule
    // (set in index.css for landing-page animations) cannot clip us.
    // We own our own scrollbar here regardless of parent.
    position: 'fixed',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    width: '100%',
    height: '100vh',
    // 100dvh keeps the bottom safe-area on mobile browsers correct.
    minHeight: '100vh',
    background: '#0b0f19',
    color: '#f8fafc',
    padding: '24px 20px 60px',
    overflowY: 'auto',
    overflowX: 'hidden',
    WebkitOverflowScrolling: 'touch',
    boxSizing: 'border-box',
    zIndex: 1,
  },
  header: {
    maxWidth: 1180,
    margin: '0 auto 20px',
    display: 'flex',
    alignItems: 'flex-start',
    gap: 16,
    flexWrap: 'wrap',
  },
  back: {
    background: 'rgba(244,63,94,0.12)',
    border: '1px solid rgba(244,63,94,0.3)',
    borderRadius: 10,
    color: '#fb7185',
    width: 40, height: 40,
    fontSize: 20,
    cursor: 'pointer',
    flexShrink: 0,
  },
  title: {
    margin: 0,
    fontSize: 24,
    fontWeight: 800,
    color: '#f8fafc',
    background: 'linear-gradient(135deg, #f43f5e 0%, #fb7185 100%)',
    WebkitBackgroundClip: 'text',
    WebkitTextFillColor: 'transparent',
  },
  subtitle: {
    margin: '4px 0 0',
    color: '#94a3b8',
    fontSize: 13,
    lineHeight: 1.5,
  },
  purgeAll: {
    padding: '9px 14px',
    background: 'rgba(244, 63, 94, 0.12)',
    border: '1px solid rgba(244, 63, 94, 0.35)',
    borderRadius: 10,
    color: '#fb7185',
    fontSize: 12,
    fontWeight: 700,
    cursor: 'pointer',
    whiteSpace: 'nowrap',
    alignSelf: 'center',
  },
  statusBox: {
    maxWidth: 1180,
    margin: '60px auto',
    textAlign: 'center',
    color: '#94a3b8',
    fontSize: 14,
  },
  empty: {
    maxWidth: 480,
    margin: '80px auto 0',
    textAlign: 'center',
    color: '#cbd5e1',
    padding: 32,
    background: 'rgba(17, 24, 39, 0.6)',
    border: '1px solid #1e2d45',
    borderRadius: 18,
  },
  emptyEmoji: { fontSize: 48, marginBottom: 12 },
  emptyTitle: { fontSize: 20, color: '#f8fafc', margin: '0 0 8px' },
  emptyBody: { fontSize: 14, lineHeight: 1.6, color: '#94a3b8', margin: '0 0 20px' },
  emptyCta: {
    padding: '10px 18px',
    background: 'linear-gradient(135deg, #f43f5e 0%, #fb7185 100%)',
    border: 'none',
    borderRadius: 10,
    color: '#fff',
    fontSize: 13,
    fontWeight: 700,
    cursor: 'pointer',
  },
  summaryRow: {
    maxWidth: 1180,
    margin: '0 auto 18px',
    display: 'flex',
    gap: 8,
    flexWrap: 'wrap',
  },
  summaryChip: {
    display: 'inline-flex',
    alignItems: 'center',
    gap: 8,
    padding: '6px 12px',
    background: 'rgba(15, 23, 42, 0.7)',
    border: '1px solid #1e2d45',
    borderRadius: 999,
    color: '#cbd5e1',
    fontSize: 12,
    fontWeight: 600,
  },
  summaryDot: {
    width: 8, height: 8, borderRadius: '50%',
    background: '#64748b',
    display: 'inline-block',
  },
  // Color hooks for the summary dots — read via [data-tone=...] attribute
  // selectors on the actual element.
  summaryDotFresh:    { background: '#10b981' },
  summaryDotExpired:  { background: '#f43f5e' },
  summaryDotNeutral:  { background: '#64748b' },

  // Horizontal grid: each card is its own row but the cards themselves use
  // a side-by-side layout (thumb + meta) so they read as horizontal cards
  // rather than a plain vertical list.
  grid: {
    maxWidth: 1180,
    margin: '0 auto',
    display: 'grid',
    gridTemplateColumns: 'repeat(auto-fill, minmax(360px, 1fr))',
    gap: 18,
  },

  card: {
    display: 'flex',
    flexDirection: 'row',
    alignItems: 'stretch',
    gap: 14,
    padding: 14,
    background: 'rgba(17, 24, 39, 0.78)',
    backdropFilter: 'blur(14px)',
    WebkitBackdropFilter: 'blur(14px)',
    border: '1px solid #1e2d45',
    borderRadius: 16,
    boxShadow: '0 8px 32px rgba(0, 0, 0, 0.35)',
    transition: 'transform 0.2s ease, box-shadow 0.2s ease, border-color 0.2s ease',
    boxSizing: 'border-box',
    minWidth: 0,
  },
  cardExpired: {
    opacity: 0.78,
    borderColor: 'rgba(244, 63, 94, 0.35)',
    background: 'rgba(127, 29, 29, 0.18)',
  },

  cover: {
    position: 'relative',
    width: 132,
    minWidth: 132,
    height: 132,
    borderRadius: 12,
    overflow: 'hidden',
    background: 'linear-gradient(135deg, rgba(244,63,94,0.12) 0%, rgba(15,23,42,0.9) 100%)',
    border: '1px solid #1e2d45',
    flexShrink: 0,
  },
  coverImg: {
    width: '100%', height: '100%',
    objectFit: 'cover', display: 'block',
  },
  coverPlaceholder: {
    width: '100%', height: '100%',
    display: 'grid', placeItems: 'center',
    fontSize: 40, color: '#475569',
  },
  coverBadge: {
    position: 'absolute',
    left: 8, bottom: 8,
    padding: '3px 8px',
    background: 'rgba(11, 15, 25, 0.85)',
    border: '1px solid rgba(244, 63, 94, 0.4)',
    borderRadius: 999,
    color: '#fb7185',
    fontSize: 10,
    fontWeight: 700,
    letterSpacing: '0.04em',
  },

  meta: {
    flex: 1,
    minWidth: 0,
    display: 'flex',
    flexDirection: 'column',
    gap: 8,
  },
  metaTop: {
    display: 'flex',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: 10,
    flexWrap: 'wrap',
  },
  metaTime: {
    display: 'inline-flex',
    alignItems: 'center',
    gap: 6,
    color: '#cbd5e1',
    fontSize: 12,
    fontWeight: 600,
  },
  metaTimeEmoji: { fontSize: 13 },

  badgeFresh: {
    padding: '4px 10px',
    background: 'rgba(16, 185, 129, 0.12)',
    border: '1px solid rgba(16, 185, 129, 0.35)',
    borderRadius: 999,
    color: '#10b981',
    fontSize: 11,
    fontWeight: 700,
    whiteSpace: 'nowrap',
  },
  badgeSoon: {
    padding: '4px 10px',
    background: 'rgba(245, 158, 11, 0.12)',
    border: '1px solid rgba(245, 158, 11, 0.35)',
    borderRadius: 999,
    color: '#f59e0b',
    fontSize: 11,
    fontWeight: 700,
    whiteSpace: 'nowrap',
  },
  badgeUrgent: {
    padding: '4px 10px',
    background: 'rgba(244, 63, 94, 0.12)',
    border: '1px solid rgba(244, 63, 94, 0.45)',
    borderRadius: 999,
    color: '#fb7185',
    fontSize: 11,
    fontWeight: 700,
    whiteSpace: 'nowrap',
  },
  badgeExpired: {
    padding: '4px 10px',
    background: 'rgba(244, 63, 94, 0.18)',
    border: '1px solid rgba(244, 63, 94, 0.55)',
    borderRadius: 999,
    color: '#fca5a5',
    fontSize: 11,
    fontWeight: 800,
    whiteSpace: 'nowrap',
  },

  metaCoords: {
    display: 'inline-flex',
    alignItems: 'center',
    gap: 6,
    background: 'rgba(56, 189, 248, 0.1)',
    border: '1px solid rgba(56, 189, 248, 0.3)',
    borderRadius: 8,
    padding: '5px 10px',
    color: '#7dd3fc',
    fontSize: 12,
    fontWeight: 600,
    alignSelf: 'flex-start',
    flexWrap: 'wrap',
  },
  metaCoordsEmoji: { fontSize: 13 },
  metaCoordsText: { fontVariantNumeric: 'tabular-nums' },
  metaCoordsAcc: {
    color: '#94a3b8',
    fontSize: 11,
    fontWeight: 500,
  },
  metaAddress: {
    color: '#cbd5e1',
    fontSize: 12,
    lineHeight: 1.5,
    wordBreak: 'break-word',
    overflowWrap: 'break-word',
  },
  metaFooter: {
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'space-between',
    color: '#64748b',
    fontSize: 11,
    fontWeight: 600,
  },
  metaCount: {},
  metaId: {
    fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
    color: '#475569',
  },

  actions: {
    display: 'flex',
    gap: 8,
    marginTop: 4,
  },
  primary: {
    flex: 1,
    padding: '10px 12px',
    background: 'linear-gradient(135deg, #f43f5e 0%, #fb7185 100%)',
    border: 'none',
    borderRadius: 10,
    color: '#fff',
    fontSize: 12,
    fontWeight: 700,
    cursor: 'pointer',
    boxShadow: '0 4px 16px rgba(244, 63, 94, 0.35)',
  },
  primaryDisabled: {
    background: 'rgba(148, 163, 184, 0.15)',
    color: '#94a3b8',
    boxShadow: 'none',
    cursor: 'not-allowed',
  },
  delete: {
    padding: '10px 12px',
    background: 'rgba(15, 23, 42, 0.6)',
    border: '1px solid rgba(244, 63, 94, 0.35)',
    borderRadius: 10,
    color: '#fb7185',
    fontSize: 12,
    fontWeight: 700,
    cursor: 'pointer',
    whiteSpace: 'nowrap',
  },
};
