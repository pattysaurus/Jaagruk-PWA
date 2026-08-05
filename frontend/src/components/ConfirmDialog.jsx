import { useState, useEffect, useRef } from 'react';

/**
 * Singleton-driven confirmation dialog. The `confirm()` helper pushes a
 * request into a module-level queue; this component renders the visible
 * modal and resolves the promise when the user clicks Cancel / Confirm.
 *
 * Keeps the dialog dependency-free (no zustand, no context provider) by
 * using module-level state + a single React component mounted at the app
 * root. See `lib/confirm.jsx` for the call site.
 *
 * Supports three variants (`danger`, `warning`, `info`) and an optional
 * textarea for collecting a reason (e.g. banned reason). Escape cancels,
 * Enter confirms when there's no textarea.
 */

let nextId = 1;
let handler = null;

export function confirmDialog(opts) {
  return new Promise((resolve) => {
    const request = {
      id: nextId++,
      title: opts.title ?? 'Are you sure?',
      message: opts.message ?? '',
      confirmText: opts.confirmText ?? 'Confirm',
      cancelText: opts.cancelText ?? 'Cancel',
      variant: opts.variant ?? 'danger', // 'danger' | 'warning' | 'info'
      reasonLabel: opts.reasonLabel ?? null,
      reasonPlaceholder: opts.reasonPlaceholder ?? '',
      reasonRequired: !!opts.reasonRequired,
      reason: '',
    };
    if (handler) handler(request, resolve);
  });
}

function getVariantColors(variant) {
  switch (variant) {
    case 'warning':
      return { accent: '#f59e0b', accentBg: 'rgba(245, 158, 11, 0.15)', accentBorder: 'rgba(245, 158, 11, 0.4)' };
    case 'info':
      return { accent: '#38bdf8', accentBg: 'rgba(56, 189, 248, 0.15)', accentBorder: 'rgba(56, 189, 248, 0.4)' };
    case 'danger':
    default:
      return { accent: '#f43f5e', accentBg: 'rgba(244, 63, 94, 0.15)', accentBorder: 'rgba(244, 63, 94, 0.4)' };
  }
}

export function ConfirmDialogHost() {
  const [request, setRequest] = useState(null);
  const [resolveFn, setResolveFn] = useState(null);
  const [reason, setReason] = useState('');
  const textareaRef = useRef(null);

  useEffect(() => {
    handler = (req, resolve) => {
      setRequest(req);
      setResolveFn(() => resolve);
      setReason(req.reason || '');
    };
    return () => { handler = null; };
  }, []);

  // Lock body scroll while the dialog is open.
  useEffect(() => {
    if (request) {
      document.body.style.overflow = 'hidden';
      // Focus the textarea if there's one, otherwise nothing dangerous to focus.
      setTimeout(() => textareaRef.current?.focus(), 0);
    } else {
      document.body.style.overflow = '';
    }
    return () => { document.body.style.overflow = ''; };
  }, [request]);

  if (!request) return null;

  const colors = getVariantColors(request.variant);
  const hasReason = !!request.reasonLabel;
  const canConfirm = !request.reasonRequired || reason.trim().length > 0;

  const close = (result, withReason) => {
    if (resolveFn) resolveFn({ confirmed: result, reason: hasReason ? withReason : '' });
    setRequest(null);
    setResolveFn(null);
    setReason('');
  };

  const handleKeyDown = (e) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      close(false, '');
    } else if (e.key === 'Enter' && !hasReason) {
      e.preventDefault();
      if (canConfirm) close(true, '');
    }
  };

  return (
    <div
      onClick={() => close(false, '')}
      onKeyDown={handleKeyDown}
      style={{
        position: 'fixed', top: 0, left: 0, width: '100vw', height: '100vh',
        backgroundColor: 'rgba(11, 15, 25, 0.85)',
        backdropFilter: 'blur(8px)',
        zIndex: 10000,
        display: 'flex', alignItems: 'center', justifyContent: 'center',
        padding: '24px', boxSizing: 'border-box', overflowY: 'auto',
      }}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        style={{
          width: '100%', maxWidth: '440px',
          background: 'rgba(17, 24, 39, 0.97)',
          border: '1px solid #2a3a52',
          borderRadius: '14px',
          padding: '28px',
          boxShadow: `0 0 60px ${colors.accentBg}`,
          boxSizing: 'border-box',
        }}
      >
        <div style={{
          fontSize: '17px', fontWeight: '700', color: '#f8fafc',
          marginBottom: '10px',
          wordBreak: 'break-word', overflowWrap: 'break-word', whiteSpace: 'normal',
        }}>
          {request.title}
        </div>
        {request.message && (
          <div style={{
            fontSize: '13px', color: '#94a3b8', lineHeight: '1.6',
            marginBottom: hasReason ? '16px' : '20px',
            wordBreak: 'break-word', overflowWrap: 'break-word', whiteSpace: 'normal',
          }}>
            {request.message}
          </div>
        )}

        {hasReason && (
          <div style={{ marginBottom: '20px' }}>
            <label style={{
              display: 'block', fontSize: '12px', fontWeight: '600',
              color: '#cbd5e1', marginBottom: '6px',
            }}>
              {request.reasonLabel}
              {request.reasonRequired && (
                <span style={{ color: '#fb7185', marginLeft: '4px' }}>*</span>
              )}
            </label>
            <textarea
              ref={textareaRef}
              value={reason}
              onChange={(e) => setReason(e.target.value.slice(0, 500))}
              placeholder={request.reasonPlaceholder}
              rows={3}
              style={{
                width: '100%',
                padding: '10px 12px',
                background: 'rgba(15, 23, 42, 0.6)',
                border: '1px solid #374151',
                borderRadius: '8px',
                color: '#f8fafc',
                fontSize: '13px',
                outline: 'none',
                boxSizing: 'border-box',
                fontFamily: 'inherit',
                resize: 'vertical',
                minHeight: '72px',
              }}
              onFocus={(e) => e.target.style.borderColor = colors.accent}
              onBlur={(e) => e.target.style.borderColor = '#374151'}
            />
            <div style={{ fontSize: '11px', color: '#64748b', marginTop: '4px', textAlign: 'right' }}>
              {reason.length}/500
            </div>
          </div>
        )}

        <div style={{ display: 'flex', gap: '10px', justifyContent: 'flex-end' }}>
          <button
            onClick={() => close(false, '')}
            style={{
              padding: '10px 18px',
              background: 'rgba(30,41,59,0.8)',
              border: '1px solid #2a3a52',
              borderRadius: '8px',
              color: '#94a3b8',
              fontSize: '13px', fontWeight: '600',
              cursor: 'pointer',
            }}
          >
            {request.cancelText}
          </button>
          <button
            onClick={() => canConfirm && close(true, reason.trim())}
            disabled={!canConfirm}
            style={{
              padding: '10px 18px',
              background: canConfirm ? colors.accent : 'rgba(148,163,184,0.15)',
              border: 'none',
              borderRadius: '8px',
              color: canConfirm ? 'white' : '#94a3b8',
              fontSize: '13px', fontWeight: '700',
              cursor: canConfirm ? 'pointer' : 'not-allowed',
              opacity: canConfirm ? 1 : 0.6,
            }}
          >
            {request.confirmText}
          </button>
        </div>
      </div>
    </div>
  );
}
