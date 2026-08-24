import { useEffect, useState } from 'react';
import { MapContainer, TileLayer, Marker, Popup, useMap } from 'react-leaflet';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';

const API_URL = import.meta.env.VITE_API_URL || 'http://localhost:5000/api';

// Delhi-NCR viewport — center the free OpenStreetMap tiles on the city.
const DELHI_CENTER = [28.6139, 77.2090]; // [lat, lng] (Leaflet convention)
const DELHI_ZOOM = 11.5;
const DELHI_MIN_ZOOM = 10;
const DELHI_MAX_ZOOM = 19;
// Strictly inside Delhi, no NCR drift to Gurgaon / Noida
const DELHI_MAX_BOUNDS = [
  [28.40, 76.84],
  [28.88, 77.35],
];

function markerColor(issue) {
  if (issue.status === 'Resolved') return '#10b981';

  const category = String(issue.extra?.category || '').toLowerCase();
  if (category.includes('street')) return '#f59e0b';
  if (category.includes('water')) return '#38bdf8';
  return '#f43f5e';
}

function issueLatLng(issue) {
  const lat = Number(issue.location?.lat ?? issue.latitude);
  const lng = Number(issue.location?.lng ?? issue.longitude);
  return [lat, lng];
}

// Build a colored teardrop pin as an inline SVG so we don't depend on the
// default Leaflet marker assets (which fail to load under Vite without
// manual URL rewriting).
function buildPinIcon(color) {
  const svg = `
    <svg xmlns="http://www.w3.org/2000/svg" width="32" height="44" viewBox="0 0 32 44">
      <path d="M16 0C7.16 0 0 7.16 0 16c0 11.5 14.4 26.4 15.02 27 .43.43 1.13.43 1.56 0C17.6 42.4 32 27.5 32 16 32 7.16 24.84 0 16 0z"
        fill="${color}" stroke="white" stroke-width="3" />
      <circle cx="16" cy="16" r="5" fill="white" />
    </svg>`;
  return L.divIcon({
    className: 'jgruk-pin',
    html: svg,
    iconSize: [32, 44],
    iconAnchor: [16, 42],
    popupAnchor: [0, -38],
  });
}

// Invalidate the map's size once the container actually has a box. React-
// Leaflet computes the canvas from the container at mount, so if the
// parent is still laying out, the tiles paint on a 0×0 surface.
function MapReadyHandler({ onReady }) {
  const map = useMap();

  useEffect(() => {
    // Two staggered resizes — Leaflet measures the container at mount,
    // so if the parent is still laying out we need to nudge it again.
    const t1 = setTimeout(() => map.invalidateSize(), 50);
    const t2 = setTimeout(() => map.invalidateSize(), 400);

    map.whenReady(() => onReady?.());
    map.on('layeradd', () => onReady?.());

    return () => {
      clearTimeout(t1);
      clearTimeout(t2);
    };
  }, [map, onReady]);

  return null;
}

export default function MapPage() {
  const [issues, setIssues] = useState([]);
  const [loading, setLoading] = useState(true);
  const [mapLoading, setMapLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    let cancelled = false;

    fetch(`${API_URL}/issues`)
      .then((response) => {
        if (!response.ok) throw new Error('Unable to load reports.');
        return response.json();
      })
      .then((data) => {
        if (!cancelled) setIssues(Array.isArray(data) ? data : data.issues || []);
      })
      .catch((loadError) => {
        if (!cancelled) setError(loadError.message);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    // Safety fallback: never leave the loader hung if tiles fail to
    // fetch (offline, blocked CDN). Force-clear after 2.5s so the map
    // area is always usable.
    const fallback = setTimeout(() => {
      if (!cancelled) {
        setMapLoading(false);
        setLoading(false);
      }
    }, 2500);

    return () => {
      cancelled = true;
      clearTimeout(fallback);
    };
  }, []);

  const handleMapReady = () => setMapLoading(false);

  return (
    <main style={styles.page}>
      <style>{`
        @keyframes jgruk-map-spin {
          from { transform: rotate(0deg); }
          to   { transform: rotate(360deg); }
        }
        /* Leaflet popup polish — match the dark UI without overriding
           core popup behaviour (close button, positioning). */
        .leaflet-popup-content-wrapper {
          border-radius: 14px;
          background: #ffffff;
          color: #111827;
          padding: 4px;
        }
        .leaflet-popup-content {
          margin: 12px 14px;
          font-family: system-ui, -apple-system, sans-serif;
        }
        .leaflet-popup-tip { background: #ffffff; }
        .leaflet-container { background: #111827; font-family: system-ui, -apple-system, sans-serif; }
        .leaflet-control-attribution {
          background: rgba(17, 24, 39, 0.78) !important;
          color: #cbd5e1 !important;
          border-radius: 8px 0 0 0;
        }
        .leaflet-control-attribution a { color: #38bdf8 !important; }
      `}</style>

      <header style={styles.header}>
        <h1>Delhi Reports Map</h1>
        <span>{loading ? 'Loading reports…' : `${issues.length} reports`}</span>
      </header>

      {error && <p style={styles.errorMsg}>{error}</p>}

      <div style={styles.mapShell}>
        {mapLoading && (
          <div style={styles.loader} role="status" aria-live="polite">
            <div style={styles.loaderDot} />
            Loading Delhi map…
          </div>
        )}
        <MapContainer
          center={DELHI_CENTER}
          zoom={DELHI_ZOOM}
          minZoom={DELHI_MIN_ZOOM}
          maxZoom={DELHI_MAX_ZOOM}
          maxBounds={DELHI_MAX_BOUNDS}
          maxBoundsViscosity={0.8}
          scrollWheelZoom
          worldCopyJump={false}
          style={styles.map}
        >
          <TileLayer
            attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
            url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
          />

          <MapReadyHandler onReady={handleMapReady} />

          {issues.map((issue) => {
            const [lat, lng] = issueLatLng(issue);
            if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;

            const color = markerColor(issue);
            const image = issue.image || issue.imageUrl;
            const category = issue.extra?.category || 'General issue';
            const title = issue.title || 'Civic report';
            const upvotes = Number.isFinite(issue.votes) ? issue.votes : 0;
            const description = issue.description || issue.extra?.address || 'No details provided.';
            const locality = issue.extra?.locality || issue.extra?.address || 'Delhi';
            const status = issue.status || 'Pending Verification';

            return (
              <Marker
                key={issue.id || `${lat}-${lng}`}
                position={[lat, lng]}
                icon={buildPinIcon(color)}
              >
                <Popup maxWidth={300} minWidth={220}>
                  <article style={styles.popup}>
                    {image && (
                      <img
                        src={image}
                        alt=""
                        style={styles.popupImage}
                      />
                    )}
                    <span style={styles.popupBadge}>{category}</span>
                    <strong style={styles.popupTitle}>{title}</strong>
                    <div style={styles.popupMeta}>
                      <span style={styles.popupVotes} title="Upvotes">
                        ▲ {upvotes}
                      </span>
                      <span style={{ ...styles.popupStatus, color }}>
                        {status}
                      </span>
                    </div>
                    <p style={styles.popupDescription}>{description}</p>
                    <div style={styles.popupAddress}>📍 {locality}</div>
                  </article>
                </Popup>
              </Marker>
            );
          })}
        </MapContainer>
      </div>
    </main>
  );
}

const styles = {
  page: {
    minHeight: '100vh',
    background: '#0b0f19',
    color: '#fff',
    padding: 16,
    boxSizing: 'border-box',
  },
  header: {
    maxWidth: 1400,
    margin: '0 auto 14px',
    display: 'flex',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: 12,
  },
  mapShell: {
    position: 'relative',
    width: '100%',
    maxWidth: 1400,
    margin: '0 auto',
    // Tall, prominent map — ~540px is the sweet spot for Delhi: enough
    // vertical room to read streets at the default zoom without
    // dominating the whole viewport.
    height: 540,
    minHeight: 520,
    borderRadius: 18,
    overflow: 'hidden',
    boxShadow: '0 12px 40px rgba(0,0,0,.35)',
    background: '#111827',
  },
  map: {
    width: '100%',
    height: '100%',
    borderRadius: 18,
  },
  loader: {
    position: 'absolute',
    inset: 0,
    zIndex: 500,
    display: 'grid',
    placeItems: 'center',
    gap: 12,
    background: '#111827',
    color: '#cbd5e1',
    fontSize: 14,
    pointerEvents: 'none',
  },
  loaderDot: {
    width: 28,
    height: 28,
    borderRadius: '50%',
    border: '3px solid rgba(244, 63, 94, 0.25)',
    borderTopColor: '#f43f5e',
    animation: 'jgruk-map-spin 0.8s linear infinite',
  },
  errorMsg: { color: '#fca5a5', textAlign: 'center' },
  popup: { color: '#111827', fontFamily: 'system-ui, -apple-system, sans-serif' },
  popupImage: {
    width: '100%',
    height: 120,
    objectFit: 'cover',
    borderRadius: 10,
    marginBottom: 8,
    display: 'block',
  },
  popupTitle: { display: 'block', fontSize: 15, marginBottom: 6, lineHeight: 1.3 },
  popupBadge: {
    display: 'inline-block',
    background: '#fef3c7',
    color: '#92400e',
    padding: '4px 8px',
    borderRadius: 999,
    fontSize: 11,
    fontWeight: 700,
    marginBottom: 6,
  },
  popupMeta: {
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    marginBottom: 6,
  },
  popupVotes: {
    background: '#fef2f2',
    color: '#b91c1c',
    padding: '2px 8px',
    borderRadius: 999,
    fontSize: 11,
    fontWeight: 700,
  },
  popupDescription: {
    margin: '6px 0 0',
    fontSize: 12,
    color: '#334155',
    lineHeight: 1.4,
  },
  popupAddress: { marginTop: 8, fontSize: 12, color: '#475569' },
  popupStatus: { fontSize: 12, fontWeight: 700 },
};
