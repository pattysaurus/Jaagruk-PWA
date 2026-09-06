import { useEffect, useState } from 'react';
import { api } from '../lib/api.js';

/**
 * "Finish report" dialog for a captured draft.
 *
 * The camera screen (CaptureCamera.jsx) only stamps the photo + GPS + time.
 * The user fills in the form fields HERE so the photo can be re-taken in
 * the field while the form-filling happens at a desk (the original Feature K
 * intent: "users can defer form-filling until later").
 *
 * Submit hits POST /api/drafts/:id/submit, which copies the S3 object from
 * drafts/ -> issues/ and creates a real Issue. On success, the parent gets
 * the new issue via onSubmitted so it can prepend it to the local feed.
 *
 * Server is the source of truth on expiry: if the draft expired between
 * capture and submit, the endpoint returns 410 `draft_expired` and we tell
 * the user to recapture.
 */

const CATEGORIES = [
  '🛣️ Potholes & Roads',
  '🕳️ Open Gutters',
  '🗑️ Garbage Dumps',
  '💡 Dead Streetlights',
  '🚶 Footpath Encroachment',
  '🚰 Pipeline Leaks',
  '🐂 Stray Hazards',
];

export function DraftFinishDialog({ draft, onSubmitted, onClose, onExpired }) {
  const [category, setCategory] = useState('');
  const [locality, setLocality] = useState('');
  const [address, setAddress] = useState('');
  const [description, setDescription] = useState('');
  const [lat, setLat] = useState(draft?.location?.lat ?? '');
  const [lng, setLng] = useState(draft?.location?.lng ?? '');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState(null);
  const [clusterWarning, setClusterWarning] = useState(null);

  // Lock body scroll while the dialog is open.
  useEffect(() => {
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = '';
    };
  }, []);

  // Geo-cluster dedupe suggestion (Feature A)
  useEffect(() => {
    if (!category || !lat || !lng) {
      setClusterWarning(null);
      return;
    }

    async function checkCluster() {
      try {
        // Fetch issues within 100m
        const issues = await api.get(`/issues?near=${lng},${lat}&maxDistance=100`);

        const sevenDaysAgo = new Date();
        sevenDaysAgo.setDate(sevenDaysAgo.getDate() - 7);

        const matches = issues.filter(i =>
          i.extra?.category === category &&
          new Date(i.createdAt) > sevenDaysAgo
        );

        if (matches.length >= 3) {
          setClusterWarning({
            message: `Looks like a duplicate! ${matches.length} similar issues reported here recently. View existing?`,
            issues: matches,
          });
        } else {
          setClusterWarning(null);
        }
      } catch (err) {
        console.error('Cluster check failed', err);
      }
    }

    checkCluster();
  }, [category, lat, lng]);

  if (!draft) return null;

  const descriptionOk = description.trim().length >= 20;
  const canSubmit =
    category && locality.trim() && address.trim() && descriptionOk &&
    Number.isFinite(Number(lat)) && Number.isFinite(Number(lng)) &&
    !submitting;

  async function handleSubmit() {
    if (!canSubmit) return;
    setSubmitting(true);
    setError(null);
    try {
      const issue = await api.post(`/drafts/${draft.id}/submit`, {
        title: description.trim().slice(0, 80) || 'Civic Issue',
        description: description.trim(),
        lat: Number(lat),
        lng: Number(lng),
        category,
        address: address.trim(),
        locality: locality.trim(),
      });
      onSubmitted?.(issue);
    } catch (err) {
      // 410 draft_expired is a special case: the photo + GPS stamp is too old.
      if (err.status === 410) {
        onExpired?.(draft);
        return;
      }
      setError(err.message || 'Could not finish this report.');
    } finally {
      setSubmitting(false);
    }
  }

  const capturedLabel = (() => {
    try {
      const d = new Date(draft.capturedAt);
      return d.toLocaleString();
    } catch {
      return draft.capturedAt;
    }
  })();

  return (
    <div
      onClick={() => {
        if (!submitting) onClose?.();
      }}
      onKeyDown={(e) => {
        if (e.key === 'Escape' && !submitting) onClose?.();
      }}
      style={{
        position: 'fixed', inset: 0,
        backgroundColor: 'rgba(11, 15, 25, 0.9)',
        backdropFilter: 'blur(8px)',
        zIndex: 9700,
        display: 'flex', alignItems: 'center', justifyContent: 'center',
        padding: '20px', boxSizing: 'border-box', overflowY: 'auto',
      }}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        style={{
          width: '100%', maxWidth: '560px',
          background: 'rgba(17, 24, 39, 0.98)',
          border: '1px solid #2a3a52',
          borderRadius: '14px',
          padding: '24px',
          boxShadow: '0 0 60px rgba(244, 63, 94, 0.18)',
          boxSizing: 'border-box',
          maxHeight: '92vh',
          overflowY: 'auto',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '14px' }}>
          <div style={{ fontSize: '17px', fontWeight: 700, color: '#f8fafc' }}>
            Finish report
          </div>
          <button
            onClick={() => !submitting && onClose?.()}
            style={{
              background: 'rgba(244, 63, 94, 0.15)',
              border: '1px solid rgba(244, 63, 94, 0.3)',
              borderRadius: '8px', color: '#f43f5e',
              padding: '6px 12px', fontSize: '13px', fontWeight: 700,
              cursor: submitting ? 'wait' : 'pointer',
            }}
          >
            ✕
          </button>
        </div>

        {/* The capture is already done — show the photo + the stamp so the
            user can see exactly what they're publishing. */}
        <div
          style={{
            background: 'rgba(15, 23, 42, 0.55)',
            border: '1px solid #1e2d45',
            borderRadius: '10px',
            padding: '12px',
            marginBottom: '18px',
          }}
        >
          <img
            src={draft.image}
            alt="Captured photo"
            style={{
              width: '100%', maxHeight: '220px',
              objectFit: 'cover', borderRadius: '8px', marginBottom: '10px',
            }}
          />
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px', fontSize: '12px', color: '#94a3b8' }}>
            <div>📅 <strong style={{ color: '#cbd5e1' }}>{capturedLabel}</strong></div>
            <div>📍 <strong style={{ color: '#cbd5e1' }}>{Number(draft.location?.lat).toFixed(5)}, {Number(draft.location?.lng).toFixed(5)}</strong></div>
          </div>
        </div>

        {/* Category */}
        <Field label="Category *">
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(140px, 1fr))', gap: '8px' }}>
            {CATEGORIES.map((cat) => (
              <button
                key={cat}
                onClick={() => setCategory(cat)}
                type="button"
                style={{
                  padding: '10px 12px',
                  background: category === cat ? 'rgba(244, 63, 94, 0.25)' : 'rgba(30, 41, 59, 0.8)',
                  border: category === cat ? '2px solid #f43f5e' : '1px solid #2a3a52',
                  borderRadius: '8px',
                  color: category === cat ? '#f43f5e' : '#94a3b8',
                  fontSize: '12px', fontWeight: 600,
                  cursor: 'pointer',
                  textAlign: 'left',
                  wordBreak: 'break-word',
                }}
              >
                {cat}
              </button>
            ))}
          </div>
        </Field>

        <Field label="Locality *">
          <TextInput
            value={locality}
            onChange={setLocality}
            placeholder="e.g., Safdarjung Enclave"
          />
        </Field>

        <Field label="Address / Landmark *">
          <TextInput
            value={address}
            onChange={setAddress}
            placeholder="e.g., Outside Metro Pillar 12, near Lajpat Nagar Market"
          />
        </Field>

        <Field label="Description (20+ chars) *">
          <textarea
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="Describe what's wrong, hazard level, duration..."
            rows={4}
            style={{
              ...inputStyle,
              minHeight: '96px',
              resize: 'vertical',
              fontFamily: 'inherit',
            }}
            onFocus={(e) => (e.target.style.borderColor = '#f43f5e')}
            onBlur={(e) => (e.target.style.borderColor = '#374151')}
          />
          <div style={{ fontSize: '11px', color: descriptionOk ? '#10b981' : '#64748b', marginTop: '4px' }}>
            {description.trim().length} / 20+
          </div>
        </Field>

        {/* Optional GPS override — the camera already stamped one. Lets the
            user nudge if the capture happened slightly off-target. */}
        <Field label="GPS (from capture — adjust if needed)">
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px' }}>
            <TextInput value={String(lat)} onChange={(v) => setLat(v)} placeholder="Latitude" />
            <TextInput value={String(lng)} onChange={(v) => setLng(v)} placeholder="Longitude" />
          </div>
        </Field>

        {error && (
          <div
            style={{
              marginBottom: '12px',
              padding: '10px 14px',
              background: 'rgba(244, 63, 94, 0.12)',
              border: '1px solid rgba(244, 63, 94, 0.35)',
              borderRadius: '8px',
              color: '#fb7185',
              fontSize: '13px',
            }}
          >
            {error}
          </div>
        )}

        {clusterWarning && (
          <div
            style={{
              marginBottom: '12px',
              padding: '10px 14px',
              background: 'rgba(245, 158, 11, 0.12)',
              border: '1px solid rgba(245, 158, 11, 0.35)',
              borderRadius: '8px',
              color: '#f59e0b',
              fontSize: '13px',
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              gap: '10px',
            }}
          >
            <span>{clusterWarning.message}</span>
            <button
              onClick={() => {
                setClusterWarning(null);
                onClose?.();
                // We don't have a "jump to issues" but closing the dialog
                // and being on the dashboard is the start.
              }}
              style={{
                background: '#f59e0b',
                color: '#000',
                border: 'none',
                borderRadius: '4px',
                padding: '4px 8px',
                fontSize: '11px',
                fontWeight: 700,
                cursor: 'pointer',
              }}
            >
              View
            </button>
          </div>
        )}

        <div style={{ display: 'flex', gap: '10px', justifyContent: 'flex-end' }}>
          <button
            onClick={() => !submitting && onClose?.()}
            style={{
              padding: '10px 16px',
              background: 'rgba(30,41,59,0.8)',
              border: '1px solid #2a3a52',
              borderRadius: '8px',
              color: '#94a3b8',
              fontSize: '13px', fontWeight: 600,
              cursor: submitting ? 'wait' : 'pointer',
            }}
          >
            Cancel
          </button>
          <button
            onClick={handleSubmit}
            disabled={!canSubmit}
            style={{
              padding: '10px 18px',
              background: canSubmit ? 'linear-gradient(135deg, #f43f5e 0%, #fb7185 100%)' : 'rgba(148,163,184,0.15)',
              border: 'none',
              borderRadius: '8px',
              color: canSubmit ? 'white' : '#94a3b8',
              fontSize: '13px', fontWeight: 700,
              cursor: canSubmit ? 'pointer' : 'not-allowed',
              opacity: canSubmit ? 1 : 0.6,
            }}
          >
            {submitting ? 'Publishing…' : '🚀 Publish'}
          </button>
        </div>
      </div>
    </div>
  );
}

function Field({ label, children }) {
  return (
    <div style={{ marginBottom: '14px' }}>
      <label style={{ display: 'block', color: '#f8fafc', fontSize: '13px', fontWeight: 600, marginBottom: '6px' }}>
        {label}
      </label>
      {children}
    </div>
  );
}

function TextInput({ value, onChange, placeholder }) {
  return (
    <input
      type="text"
      value={value}
      onChange={(e) => onChange(e.target.value)}
      placeholder={placeholder}
      style={inputStyle}
      onFocus={(e) => (e.target.style.borderColor = '#f43f5e')}
      onBlur={(e) => (e.target.style.borderColor = '#374151')}
    />
  );
}

const inputStyle = {
  width: '100%',
  padding: '10px 12px',
  background: 'rgba(15, 23, 42, 0.6)',
  border: '1px solid #374151',
  borderRadius: '8px',
  color: '#f8fafc',
  fontSize: '14px',
  outline: 'none',
  boxSizing: 'border-box',
};

export default DraftFinishDialog;
