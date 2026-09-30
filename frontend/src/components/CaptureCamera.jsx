import { useCallback, useEffect, useRef, useState } from 'react';
import { saveDraft } from '../lib/draftStore';
import { queueReport } from '../lib/offlineQueue';

function getCurrentPosition() {
  return new Promise((resolve, reject) => {
    if (!navigator.geolocation) {
      reject(new Error('Geolocation is unavailable.'));
      return;
    }

    navigator.geolocation.getCurrentPosition(resolve, reject, {
      enableHighAccuracy: true,
      timeout: 10000,
      maximumAge: 0,
    });
  });
}

function stopStream(stream) {
  stream?.getTracks().forEach((track) => track.stop());
}

export default function CaptureCamera({ onClose, onReport, onToast }) {
  const videoRef = useRef(null);
  const canvasRef = useRef(null);
  const streamRef = useRef(null);

  const [photos, setPhotos] = useState([]);
  const [location, setLocation] = useState(null);
  const [locationLoading, setLocationLoading] = useState(false);
  const [cameraError, setCameraError] = useState('');
  const [validationWarning, setValidationWarning] = useState('');
  const [saving, setSaving] = useState(false);

  const startCamera = useCallback(async () => {
    try {
      let stream;

      try {
        stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: { exact: 'environment' } },
          audio: false,
        });
      } catch {
        stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: 'user' },
          audio: false,
        });
      }

      streamRef.current = stream;

      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play();
      }
    } catch {
      setCameraError('Camera access was denied or is unavailable.');
    }
  }, []);

  useEffect(() => {
    startCamera();

    return () => stopStream(streamRef.current);
  }, [startCamera]);

  const lockLocation = useCallback(async () => {
    if (location || locationLoading) return;

    setLocationLoading(true);

    try {
      const result = await getCurrentPosition();

      setLocation({
        latitude: result.coords.latitude,
        longitude: result.coords.longitude,
        accuracy: result.coords.accuracy,
      });
    } catch {
      setCameraError('Location access is required to geotag this report.');
    } finally {
      setLocationLoading(false);
    }
  }, [location, locationLoading]);

  const capturePhoto = async () => {
    if (!videoRef.current || photos.length >= 4) return;

    await lockLocation();

    const video = videoRef.current;
    const canvas = canvasRef.current;

    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;

    const context = canvas.getContext('2d');
    context.drawImage(video, 0, 0, canvas.width, canvas.height);

    const image = canvas.toDataURL('image/jpeg', 0.78);
    setPhotos((current) => [...current, image]);
  };

  const removePhoto = (index) => {
    setPhotos((current) => current.filter((_, photoIndex) => photoIndex !== index));
  };

  const reportNow = () => {
    if (!photos.length || !location) return;

    stopStream(streamRef.current);
    onReport({
      photos,
      ...location,
      createdAt: new Date().toISOString(),
    });
  };

  const saveCurrentDraft = async () => {
    if (!photos.length || !location) return;

    setSaving(true);
    setValidationWarning('');

    try {
      if (!navigator.onLine) {
        // Queue locally using IndexedDB when offline
        await queueReport({
          photos,
          ...location,
          createdAt: new Date().toISOString(),
        });
        onToast?.('Offline: Report queued for upload when connection is restored.');
        stopStream(streamRef.current);
        onClose();
        return;
      }

      const draft = await saveDraft({
        photos,
        ...location,
        address: 'Delhi',
        createdAt: new Date().toISOString(),
      });

      if (draft.isStale || draft.isPossibleDuplicate) {
        const warnings = [];
        if (draft.isStale) warnings.push('Photo appears to be old (>30 days).');
        if (draft.isPossibleDuplicate) warnings.push('Similar issue already reported nearby.');
        setValidationWarning(warnings.join(' '));
        onToast?.('Draft saved with warnings.');
      } else {
        onToast?.('Draft saved successfully.');
        stopStream(streamRef.current);
        onClose();
      }
    } catch (err) {
      if (err.status === 429) {
        setCameraError('You have reached your capture limit. Please try again later.');
      } else {
        setCameraError('Unable to save the draft. Please check your connection.');
      }
    } finally {
      setSaving(false);
    }
  };

  return (
    <div style={styles.backdrop} role="dialog" aria-modal="true">
      <div style={styles.modal}>
        <div style={styles.header}>
          <strong>Snap Issue</strong>
          <button style={styles.closeButton} onClick={onClose} aria-label="Close camera">
            ×
          </button>
        </div>

        {cameraError && <div style={styles.error}>{cameraError}</div>}
        {validationWarning && <div style={styles.warning}>{validationWarning}</div>}

        <div style={styles.viewfinder}>
          <video ref={videoRef} muted playsInline />
          {!cameraError && <div style={styles.focusFrame} />}
        </div>

        <canvas ref={canvasRef} style={{ display: 'none' }} />

        {photos.length > 0 && (
          <div style={styles.filmstrip}>
            {photos.map((photo, index) => (
              <div style={styles.thumbnail} key={`${photo.slice(0, 20)}-${index}`}>
                <img src={photo} alt={`Captured angle ${index + 1}`} />
                <button onClick={() => removePhoto(index)} aria-label="Remove photo">
                  ×
                </button>
              </div>
            ))}
          </div>
        )}

        <div style={styles.locationBadge}>
          {locationLoading
            ? 'Locking GPS…'
            : location
              ? `GPS locked · ${location.latitude.toFixed(5)}, ${location.longitude.toFixed(5)} · ±${Math.round(location.accuracy)}m`
              : 'GPS will lock on first capture'}
        </div>

        <div style={styles.controls}>
          <button
            style={styles.shutter}
            onClick={capturePhoto}
            disabled={photos.length >= 4 || locationLoading}
            aria-label="Capture photo"
          />
          <span style={styles.photoCount}>{photos.length}/4</span>
        </div>

        {photos.length > 0 && (
          <div style={styles.actionCard}>
            <strong>Ready to report?</strong>
            <button
              style={styles.primaryButton}
              onClick={reportNow}
              disabled={!location}
            >
              Report Issue Now
            </button>
            <button
              style={styles.secondaryButton}
              onClick={saveCurrentDraft}
              disabled={!location || saving}
            >
              {saving ? 'Saving…' : 'Save as Draft'}
            </button>
          </div>
        )}
      </div>
    </div>
  );
}

const styles = {
  backdrop: {
    position: 'fixed',
    inset: 0,
    zIndex: 1000,
    background: 'rgba(0,0,0,.86)',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    padding: 16,
  },
  modal: {
    width: '100%',
    maxWidth: 520,
    maxHeight: '95vh',
    overflowY: 'auto',
    background: '#0b0f19',
    color: '#fff',
    borderRadius: 22,
    padding: 16,
  },
  header: {
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 12,
    fontSize: 20,
  },
  closeButton: {
    border: 0,
    background: 'transparent',
    color: '#fff',
    fontSize: 30,
    cursor: 'pointer',
  },
  error: {
    background: '#7f1d1d',
    padding: 10,
    borderRadius: 10,
    marginBottom: 10,
  },
  warning: {
    background: '#f59e0b',
    color: '#000',
    padding: 10,
    borderRadius: 10,
    marginBottom: 10,
    fontSize: 13,
    fontWeight: 600,
    textAlign: 'center',
  },
  viewfinder: {
    position: 'relative',
    overflow: 'hidden',
    background: '#000',
    borderRadius: 18,
    aspectRatio: '3 / 4',
  },
  focusFrame: {
    position: 'absolute',
    inset: '18%',
    border: '2px solid rgba(255,255,255,.7)',
    borderRadius: 14,
  },
  filmstrip: {
    display: 'flex',
    gap: 8,
    overflowX: 'auto',
    padding: '12px 0',
  },
  thumbnail: {
    position: 'relative',
    flex: '0 0 70px',
  },
  locationBadge: {
    color: '#86efac',
    fontSize: 12,
    textAlign: 'center',
    margin: '8px 0',
  },
  controls: {
    position: 'relative',
    display: 'flex',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 12,
  },
  shutter: {
    width: 68,
    height: 68,
    borderRadius: '50%',
    border: '7px solid #fff',
    background: '#f43f5e',
    cursor: 'pointer',
  },
  photoCount: {
    position: 'absolute',
    right: 20,
    color: '#cbd5e1',
  },
  actionCard: {
    display: 'grid',
    gap: 10,
    padding: 14,
    background: '#172033',
    borderRadius: 16,
  },
  primaryButton: {
    border: 0,
    borderRadius: 10,
    padding: 13,
    background: '#f43f5e',
    color: '#fff',
    fontWeight: 700,
    cursor: 'pointer',
  },
  secondaryButton: {
    border: '1px solid #64748b',
    borderRadius: 10,
    padding: 13,
    background: 'transparent',
    color: '#fff',
    cursor: 'pointer',
  },
};
