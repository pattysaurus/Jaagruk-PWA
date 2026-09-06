import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  MapContainer,
  TileLayer,
  CircleMarker,
  Marker,
  useMap,
} from 'react-leaflet';
import MarkerClusterGroup from 'react-leaflet-cluster';
import 'leaflet/dist/leaflet.css';
import 'leaflet.markercluster/dist/MarkerCluster.css';
import 'leaflet.markercluster/dist/MarkerCluster.Default.css';
import L from 'leaflet';
import iconRetinaUrl from 'leaflet/dist/images/marker-icon-2x.png';
import iconUrl from 'leaflet/dist/images/marker-icon.png';
import shadowUrl from 'leaflet/dist/images/marker-shadow.png';
import { api } from '../lib/api.js';

// Keep Leaflet's default icon machinery happy even though we render our
// own divIcons everywhere — Popup internals + some plugins still reach for
// the default icon path.
L.Icon.Default.mergeOptions({ iconRetinaUrl, iconUrl, shadowUrl });

// ---------------------------------------------------------------------------
// Constants & helpers
// ---------------------------------------------------------------------------

// Status → marker color. Matches the chrono colors in MainApp.jsx so a
// citizen looking at a pin gets the same visual signal as in the feed.
const STATUS_COLOR = {
  'Pending Verification': '#f59e0b',
  'Escalated to Ministry': '#f97316',
  'Resolved': '#10b981',
};

// Geographic bounds: Delhi NCR. maxBounds on the MapContainer keeps
// panning inside the NCR — outside is not meaningful for this app (every
// issue comes from this area). The rectangle covers Delhi, Noida, Greater
// Noida, Ghaziabad, Gurugram, Faridabad and the surrounding district
// areas with a small buffer so edge pins aren't clipped.
const DELHI_NCR_BOUNDS = [
  [27.8, 76.8], // south-west [lat, lng]
  [29.2, 78.0], // north-east [lat, lng]
];

// Lowest zoom level that still keeps the full Delhi NCR visible at
// typical dashboard widths (~600-900 px). At z=9 the NCR's ~1.2° of
// longitude fits the viewport with margin; lower zooms would either
// show the world or, with maxBounds set, snap to a corner. Street-level
// zoom (z=19) is still available for "tap a pin to see it up close".
const NCR_MIN_ZOOM = 9;

// Tile source: public OpenStreetMap, no API key. Both "dark" and "light"
// modes point at the same URL — a true dark variant would require a
// key-bearing provider (Stadia / Mapbox / CartoDB-with-key), so the
// toggle still flips its icon and persists state, but the visual is
// identical between modes. The control is preserved for the day a dark
// source is wired up. Per OSM's tile usage policy, this is fine for
// low-traffic development/testing; swap to a self-hosted or commercial
// provider before going to production at scale.
const TILE_LAYERS = {
  dark: {
    url: 'https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png',
    attribution:
      '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
  },
  light: {
    url: 'https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png',
    attribution:
      '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
  },
};

const TILE_STORAGE_KEY = 'jaagruk.map.tileMode';
const LEGEND_STORAGE_KEY = 'jaagruk.map.legendCollapsed';

// Basic geocoding map for common Delhi localities to allow "jump-to" functionality.
const LOCALITY_COORDS = {
  'connaught place': [28.6315, 77.2167],
  'hauz khas': [28.545, 77.1926],
  'karol bagh': [28.6517, 77.1909],
  'lajpat nagar': [28.5673, 77.2436],
  'saket': [28.5245, 77.2066],
  'dwarka': [28.582, 77.050],
  'rohini': [28.704, 77.103],
  'janakpuri': [28.625, 77.078],
  'shahdara': [28.683, 77.283],
  'preet vihar': [28.643, 77.278],
  'vasant kunj': [28.528, 77.153],
  'sarita vihar': [28.534, 77.278],
  'okhla': [28.536, 77.273],
};

// Map a backend Issue document to the shape the pin UI needs. Mirrors
// normalizeIssue() in MainApp.jsx but kept local so this page can be lifted
// out of the dashboard shell without dragging the rest of the app along.
function toPin(raw) {
  if (!raw) return null;
  const lat = raw.location?.lat;
  const lng = raw.location?.lng;
  // Skip pins with no usable coordinates — the map can't place them and
  // they'd just clutter the layer. (Older issues may have lat=0/lng=0
  // if geolocation failed at submit time.)
  if (typeof lat !== 'number' || typeof lng !== 'number' || (lat === 0 && lng === 0)) {
    return null;
  }
  const extra = raw.extra || {};
  return {
    id: raw.id,
    title: raw.title || (extra.address || 'Civic Issue'),
    description: raw.description,
    image: raw.image,
    category: extra.category || 'Other',
    locality: extra.locality || '',
    address: extra.address || '',
    votes: raw.votes ?? 0,
    commentCount: raw.commentCount ?? 0,
    status: raw.status || extra.status || 'Pending Verification',
    lat,
    lng,
  };
}

// Build a divIcon for a pin. Two visual modes:
//   - With image: 32×32 circular thumbnail with a status-colored ring,
//     so the map actually looks like Snap-Map at a glance.
//   - Without image: a small status-colored dot (the original look).
// Both go through divIcon so they render as L.Marker children and cluster
// correctly via react-leaflet-cluster (CircleMarker would not cluster).
function buildPinIcon(pin, isActive) {
  const color = STATUS_COLOR[pin.status] || '#f43f5e';
  const size = isActive ? 44 : 32;
  if (pin.image) {
    const html = `
      <span class="jaagruk-pin jaagruk-pin--thumb" style="
        display:inline-block;
        width:${size}px; height:${size}px;
        border-radius:50%;
        background-image: url('${pin.image}');
        background-size: cover;
        background-position: center;
        border: 3px solid ${color};
        box-shadow: 0 0 ${isActive ? '16px' : '8px'} ${color}cc, 0 2px 6px rgba(0,0,0,0.6);
        transition: width .2s ease, height .2s ease, box-shadow .2s ease;
      "></span>`;
    return L.divIcon({
      html,
      className: 'jaagruk-pin-wrapper',
      iconSize: [size, size],
      iconAnchor: [size / 2, size / 2],
    });
  }
  const dotSize = isActive ? 22 : 14;
  const html = `
    <span class="jaagruk-pin" style="
      display:inline-block;
      width:${dotSize}px; height:${dotSize}px;
      border-radius:50%;
      background:${color};
      border:2.5px solid #0b0f19;
      box-shadow:0 0 ${isActive ? '14px' : '6px'} ${color}99;
      transition: width .2s ease, height .2s ease, box-shadow .2s ease;
    "></span>`;
  return L.divIcon({
    html,
    className: 'jaagruk-pin-wrapper',
    iconSize: [dotSize, dotSize],
    iconAnchor: [dotSize / 2, dotSize / 2],
  });
}

// Demo pins shown when the backend is unreachable. Hard-coded Delhi locations
// so the map always has something to render.
const MOCK_PINS = [
  {
    id: 'mock-1',
    title: 'Pothole on Ring Road',
    description: 'Deep pothole near the IIT flyover, causing traffic to swerve. Reported 3 days ago, no repairs yet.',
    image: null,
    category: '🛣️ Pothole',
    locality: 'Hauz Khas',
    address: 'Outer Ring Road, near IIT Gate',
    votes: 47,
    status: 'Pending Verification',
    lat: 28.545,
    lng: 77.1926,
  },
  {
    id: 'mock-2',
    title: 'Streetlight cluster dark',
    description: 'Entire stretch of streetlights off after the recent rain. Safety hazard for evening commuters.',
    image: null,
    category: '💡 Streetlight',
    locality: 'Karol Bagh',
    address: 'Ajmal Khan Road',
    votes: 22,
    status: 'Escalated to Ministry',
    lat: 28.6517,
    lng: 77.1909,
  },
  {
    id: 'mock-3',
    title: 'Garbage dump — uncollected for 9 days',
    description: 'MCD has not cleared this pile since the last strike. Stray dogs now scavenging.',
    image: null,
    category: '🗑️ Garbage',
    locality: 'Lajpat Nagar',
    address: 'Central Market, Block A',
    votes: 89,
    status: 'Pending Verification',
    lat: 28.5673,
    lng: 77.2436,
  },
  {
    id: 'mock-4',
    title: 'Open sewer — child injury risk',
    description: 'Uncovered manhole on residential lane. Local kids playing nearby.',
    image: null,
    category: '🚰 Open Sewer',
    locality: 'Saket',
    address: 'Pocket A, Saket District Centre',
    votes: 134,
    status: 'Escalated to Ministry',
    lat: 28.5245,
    lng: 77.2066,
  },
  {
    id: 'mock-5',
    title: 'Resolved: Footpath repaved',
    description: 'Broken tiles replaced last week. Reporting to close the loop.',
    image: null,
    category: '🛣️ Footpath',
    locality: 'Connaught Place',
    address: 'Block N',
    votes: 12,
    status: 'Resolved',
    lat: 28.6315,
    lng: 77.2167,
  },
];

// ---------------------------------------------------------------------------
// Inner map helpers (must run inside <MapContainer>)
// ---------------------------------------------------------------------------

// Pan/zoom to frame the pins (or the full NCR if there are no pins) on
// first load. Leaflet has no declarative fitBounds, so we wire it through
// a small inner component. The result is clamped to DELHI_NCR_BOUNDS so
// we never zoom into a single issue at street level on initial mount —
// tapping a pin is what triggers the close-up, not loading the page.
function FitToPins({ pins, defaultCenter, onReady }) {
  const map = useMap();
  useEffect(() => {
    if (!pins || pins.length === 0) {
      // No issues yet — frame the whole NCR so the user sees the region
      // they're reporting on, even before the API returns.
      map.fitBounds(DELHI_NCR_BOUNDS, { padding: [20, 20] });
      if (onReady) onReady(defaultCenter);
      return;
    }
    // With pins available, fit to the intersection of the pin cluster
    // and the NCR bounds. If a pin is outside the NCR (legacy data
    // outside the area), it gets clamped to the boundary by maxBounds
    // on the MapContainer, so the visible frame is the NCR.
    const lats = pins.map((p) => p.lat);
    const lngs = pins.map((p) => p.lng);
    const pinSW = [Math.min(...lats), Math.min(...lngs)];
    const pinNE = [Math.max(...lats), Math.max(...lngs)];
    // Clamp the pin-fit rectangle to the NCR rectangle so a stray
    // out-of-bounds pin can't drag the view out of the NCR.
    const southWest = [
      Math.max(pinSW[0], DELHI_NCR_BOUNDS[0][0]),
      Math.max(pinSW[1], DELHI_NCR_BOUNDS[0][1]),
    ];
    const northEast = [
      Math.min(pinNE[0], DELHI_NCR_BOUNDS[1][0]),
      Math.min(pinNE[1], DELHI_NCR_BOUNDS[1][1]),
    ];
    // If clamping collapsed the rectangle (all pins are outside the
    // NCR, or only one pin and it's outside), fall back to the NCR.
    if (southWest[0] >= northEast[0] || southWest[1] >= northEast[1]) {
      map.fitBounds(DELHI_NCR_BOUNDS, { padding: [20, 20] });
    } else {
      map.fitBounds([southWest, northEast], { padding: [40, 40], maxZoom: 13 });
    }
    if (onReady) {
      const center = map.getCenter();
      onReady([center.lat, center.lng]);
    }
  }, [pins, map]);
  return null;
}

// Custom Leaflet control: tile-mode toggle + locate-me. Drawn into Leaflet's
// control layer so it inherits the map's z-index and stacks correctly with
// built-in zoom controls.
function MapControls({ tileMode, onToggleTile, onLocate, locating, onReportFromHere }) {
  const map = useMap();
  useEffect(() => {
    const Control = L.Control.extend({
      onAdd: () => {
        const container = L.DomUtil.create('div', 'jaagruk-map-controls');
        // Stop clicks from bubbling into the map (so clicking a button
        // doesn't pan the map).
        L.DomEvent.disableClickPropagation(container);
        L.DomEvent.disableScrollPropagation(container);

        const tileBtn = L.DomUtil.create('button', 'jaagruk-ctrl-btn', container);
        tileBtn.type = 'button';
        tileBtn.title = tileMode === 'dark' ? 'Switch to light tiles' : 'Switch to dark tiles';
        tileBtn.innerHTML = tileMode === 'dark' ? '☀️' : '🌙';
        tileBtn.onclick = onToggleTile;

        const sep = L.DomUtil.create('div', 'jaagruk-ctrl-sep', container);

        const locateBtn = L.DomUtil.create('button', 'jaagruk-ctrl-btn', container);
        locateBtn.type = 'button';
        locateBtn.title = 'Locate me';
        locateBtn.innerHTML = locating ? '⏳' : '📍';
        locateBtn.onclick = onLocate;

        const reportBtn = L.DomUtil.create('button', 'jaagruk-ctrl-btn', container);
        reportBtn.type = 'button';
        reportBtn.title = 'Report issue here';
        reportBtn.innerHTML = '📝';
        reportBtn.onclick = () => {
          const center = map.getCenter();
          onReportFromHere(center.lat, center.lng);
        };

        return container;
      },
    });
    const ctrl = new Control({ position: 'topright' });
    ctrl.addTo(map);
    return () => {
      ctrl.remove();
    };
  }, [map, tileMode, locating, onToggleTile, onLocate, onReportFromHere]);
  return null;
}

// ---------------------------------------------------------------------------
// The page
// ---------------------------------------------------------------------------

/**
 * MapPage
 *
 * Props:
 *   - `fixedFullBleed` (default false): if true, render with `position:
 *     fixed; inset: 0` so the map escapes any parent (used when mounted
 *     directly under the App router at `/demo-map`). When false (in-dashboard
 *     mount), render with `position: absolute; inset: 0` so the map fills
 *     its parent container — the parent then controls size, which lets the
 *     dashboard's nav header sit above the map cleanly.
 *   - `onPinOpen` (optional): callback when a pin is activated, so the
 *     dashboard's modal can open issue details. If absent, the story card
 *     acts standalone (no "Open details" handler).
 */
const MapPage = ({ fixedFullBleed = false, onPinOpen, onReportFromHere } = {}) => {
  const [pins, setPins] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  // Tile style + legend collapse: persisted in localStorage so a returning
  // user keeps their preference.
  const [tileMode, setTileMode] = useState(() => {
    try { return localStorage.getItem(TILE_STORAGE_KEY) || 'dark'; }
    catch { return 'dark'; }
  });
  const [legendCollapsed, setLegendCollapsed] = useState(() => {
    try { return localStorage.getItem(LEGEND_STORAGE_KEY) === '1'; }
    catch { return false; }
  });
  const [searchLocality, setSearchLocality] = useState('');


  useEffect(() => {
    try { localStorage.setItem(TILE_STORAGE_KEY, tileMode); } catch {}
  }, [tileMode]);
  useEffect(() => {
    try { localStorage.setItem(LEGEND_STORAGE_KEY, legendCollapsed ? '1' : '0'); } catch {}
  }, [legendCollapsed]);

  // Active pin (clicked): drives story-card render + flyTo + pulsing ring.
  const [activePinId, setActivePinId] = useState(null);
  const activePin = useMemo(
    () => pins.find((p) => p.id === activePinId) || null,
    [pins, activePinId],
  );

  // Locate-me: stores the user's GPS fix + accuracy in meters so we can
  // draw a halo around it.
  const [userLocation, setUserLocation] = useState(null); // { lat, lng, accuracy }
  const [locating, setLocating] = useState(false);
  const [locationError, setLocationError] = useState(null);

  // Fetch issues once on mount. Public endpoint, no auth needed. If the
  // backend is down (e.g. demo mode without Mongo), fall back to mock pins
  // so the page still renders the map UI for visual review.
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const data = await api.get('/issues');
        if (!cancelled) setPins(data.map(toPin).filter(Boolean));
      } catch (err) {
        if (!cancelled) {
          setPins(MOCK_PINS);
          setError('Backend unreachable — showing demo pins. (' + (err.message || 'fetch failed') + ')');
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => { cancelled = true; };
  }, []);

  // Default view: Delhi — same fallback as the GPS helper. Leaflet uses
  // [lat, lng] (Mongo GeoJSON is the opposite, watch the swap when wiring
  // the backend `$near` query).
  const defaultCenter = [28.6139, 77.2090];

  // Outer wrapper: when fixedFullBleed=true we own the full viewport
  // (used at /demo-map). When false (in-dashboard mount), we fill our
  // parent so the dashboard's nav header sits above us cleanly.
  const outerStyle = fixedFullBleed
    ? { position: 'fixed', top: 0, left: 0, right: 0, bottom: 0, background: '#0b0f19' }
    : { position: 'absolute', inset: 0, background: '#0b0f19' };

  const tile = TILE_LAYERS[tileMode] || TILE_LAYERS.dark;

  // Imperative ref so we can call map.flyTo from outside the MapContainer
  // (e.g. when a pin's "view on map" button is clicked from the story card).
  const mapRef = useRef(null);

  const handlePinClick = (pin) => {
    setActivePinId(pin.id);
    const map = mapRef.current;
    if (map) {
      map.flyTo([pin.lat, pin.lng], Math.max(map.getZoom(), 14), { duration: 0.8 });
    }
  };

  const handleLocate = () => {
    if (!navigator.geolocation) {
      setLocationError('Geolocation not supported on this device.');
      return;
    }
    setLocating(true);
    setLocationError(null);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const fix = {
          lat: pos.coords.latitude,
          lng: pos.coords.longitude,
          accuracy: pos.coords.accuracy,
        };
        setUserLocation(fix);
        setLocating(false);
        const map = mapRef.current;
        if (map) {
          // Zoom to a sensible city-block level; clamp the zoom so we don't
          // accidentally jump into streetview-tight zoom on a phone.
          const targetZoom = Math.max(15, map.getZoom());
          map.flyTo([fix.lat, fix.lng], targetZoom, { duration: 0.8 });
        }
      },
      (err) => {
        setLocating(false);
        setLocationError(err.message || 'Could not get your location.');
      },
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 60000 },
    );
  };

  const handleJumpToLocality = () => {
    const query = searchLocality.toLowerCase().trim();
    const coords = LOCALITY_COORDS[query];
    if (coords) {
      const map = mapRef.current;
      if (map) {
        map.flyTo(coords, 14, { duration: 0.8 });
      }
      setSearchLocality('');
    } else {
      alert('Locality not found. Try: Connaught Place, Saket, Dwarka, etc.');
    }
  };


  return (
    <div style={outerStyle}>
      {/* Pop-in keyframe for pins + locate-halo pulse. Global so Leaflet's
          internal nodes (which render outside React's tree) still pick it up. */}
      <style>{`
        @keyframes jaagrukPinPop {
          0%   { transform: scale(0.2); opacity: 0; }
          60%  { transform: scale(1.15); opacity: 1; }
          100% { transform: scale(1); opacity: 1; }
        }
        @keyframes jaagrukHaloPulse {
          0%   { transform: scale(0.6); opacity: 0.55; }
          70%  { transform: scale(2.4);  opacity: 0;   }
          100% { transform: scale(2.4);  opacity: 0;   }
        }
        .jaagruk-pin-wrapper > .jaagruk-pin {
          animation: jaagrukPinPop 320ms ease-out;
        }
        .jaagruk-map-controls {
          display: flex;
          flex-direction: column;
          gap: 6px;
          padding: 6px;
          background: rgba(11,15,25,0.78);
          backdrop-filter: blur(8px);
          border: 1px solid #1e2d45;
          border-radius: 10px;
          box-shadow: 0 4px 18px rgba(0,0,0,0.4);
        }
        .jaagruk-ctrl-btn {
          width: 32px; height: 32px;
          display: flex; align-items: center; justify-content: center;
          background: rgba(248,250,252,0.06);
          border: 1px solid #2a3a52;
          border-radius: 8px;
          color: #f8fafc;
          font-size: 16px;
          cursor: pointer;
          transition: background .15s ease, transform .15s ease;
        }
        .jaagruk-ctrl-btn:hover {
          background: rgba(244,63,94,0.18);
          transform: translateY(-1px);
        }
        .jaagruk-ctrl-sep {
          height: 1px;
          background: #1e2d45;
          margin: 2px 6px;
        }
        /* Override the cluster bubble so it matches the Jaagruk palette. */
        .marker-cluster {
          background: rgba(244,63,94,0.25);
        }
        .marker-cluster div {
          background: linear-gradient(135deg, #f43f5e 0%, #fb7185 100%);
          color: #fff;
          font-weight: 700;
        }
      `}</style>

      <MapContainer
        center={defaultCenter}
        zoom={10}
        minZoom={NCR_MIN_ZOOM}
        maxBounds={DELHI_NCR_BOUNDS}
        maxBoundsViscosity={1.0}
        // worldCopyJump=false + the bounds clamp means dragging past the
        // world wrap will stop at the edge of the NCR rather than
        // teleporting the user to the antipode or showing a second copy
        // of the tiles.
        worldCopyJump={false}
        scrollWheelZoom
        whenReady={(e) => { mapRef.current = e.target; }}
        style={{ width: '100%', height: '100%', background: '#0b0f19' }}
      >
        <TileLayer
          key={tileMode}
          url={tile.url}
          attribution={tile.attribution}
          subdomains="abc"
          maxZoom={19}
          noWrap
        />

        <MarkerClusterGroup chunkedLoading>
          {pins.map((pin) => (
            <Marker
              key={pin.id}
              position={[pin.lat, pin.lng]}
              icon={buildPinIcon(pin, activePinId === pin.id)}
              eventHandlers={{
                click: () => handlePinClick(pin),
              }}
            />
          ))}
        </MarkerClusterGroup>

        {/* Active-pin pulsing ring (drawn as a CircleMarker so it doesn't
            compete with the icon's own click handler). */}
        {activePin && (
          <CircleMarker
            key={`active-${activePin.id}`}
            center={[activePin.lat, activePin.lng]}
            radius={18}
            pathOptions={{
              color: STATUS_COLOR[activePin.status] || '#f43f5e',
              weight: 2,
              fillOpacity: 0.0,
              dashArray: '4 4',
            }}
            interactive={false}
          />
        )}

        {/* User-location pulsing halo. Two concentric CircleMarkers: a solid
            inner dot (the fix) and a soft outer ring that pulses outward. */}
        {userLocation && (
          <>
            <CircleMarker
              center={[userLocation.lat, userLocation.lng]}
              radius={Math.min(20, Math.max(6, userLocation.accuracy / 30))}
              pathOptions={{ color: '#38bdf8', fillColor: '#38bdf8', fillOpacity: 0.85, weight: 2 }}
              interactive={false}
            />
            <CircleMarker
              center={[userLocation.lat, userLocation.lng]}
              radius={Math.min(60, Math.max(20, userLocation.accuracy / 8))}
              pathOptions={{ color: '#38bdf8', fillColor: '#38bdf8', fillOpacity: 0.15, weight: 1 }}
              interactive={false}
            />
          </>
        )}

        <FitToPins pins={pins} defaultCenter={defaultCenter} />
        <MapControls
          tileMode={tileMode}
          locating={locating}
          onToggleTile={() => setTileMode((m) => (m === 'dark' ? 'light' : 'dark'))}
          onLocate={handleLocate}
          onReportFromHere={onReportFromHere}
        />
      </MapContainer>

      {/* Top-left status pill — matches the dashboard's dark glass aesthetic */}
      <div style={{
        position: 'absolute', top: 16, left: 16, zIndex: 1000,
        background: 'rgba(11,15,25,0.78)', backdropFilter: 'blur(8px)',
        border: '1px solid #1e2d45', borderRadius: 10, padding: '10px 14px',
        color: '#cbd5e1', fontSize: 13, lineHeight: 1.4,
        maxWidth: 260,
        display: 'flex', flexDirection: 'column', gap: '8px'
      }}>
        <div style={{ fontWeight: 700, color: '#f43f5e', fontSize: 11, letterSpacing: '0.08em', textTransform: 'uppercase' }}>
          Live Issue Map
        </div>
        <div style={{ display: 'flex', gap: '6px' }}>
          <input
            type="text"
            value={searchLocality}
            onChange={(e) => setSearchLocality(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && handleJumpToLocality()}
            placeholder="Jump to locality..."
            style={{
              flex: 1, background: 'rgba(0,0,0,0.3)', border: '1px solid #2a3a52',
              borderRadius: '6px', padding: '4px 8px', color: '#f8fafc', fontSize: '11px',
              outline: 'none', fontFamily: 'inherit'
            }}
          />
          <button
            onClick={handleJumpToLocality}
            style={{
              background: 'rgba(244,63,94,0.2)', border: '1px solid #f43f5e',
              borderRadius: '6px', color: '#f43f5e', fontSize: '11px',
              cursor: 'pointer', padding: '4px 8px', fontWeight: '600'
            }}
          >
            Go
          </button>
        </div>
        {loading && <span>Loading pins…</span>}
        {!loading && (
          <span>{pins.length} pin{pins.length === 1 ? '' : 's'} on the map</span>
        )}
        {error && (
          <div style={{ color: '#fb7185', fontSize: 11, marginTop: 4 }}>
            Demo mode: {error}
          </div>
        )}
        {locationError && (
          <div style={{ color: '#fb7185', fontSize: 11, marginTop: 4 }}>
            Location: {locationError}
          </div>
        )}
      </div>

      {/* Collapsible legend — bottom-left. Persists collapsed state. */}
      <div
        onClick={() => setLegendCollapsed((c) => !c)}
        style={{
          position: 'absolute', bottom: 16, left: 16, zIndex: 1000,
          background: 'rgba(11,15,25,0.78)', backdropFilter: 'blur(8px)',
          border: '1px solid #1e2d45', borderRadius: 10, padding: '8px 12px',
          color: '#94a3b8', fontSize: 11, cursor: 'pointer',
          display: 'flex', alignItems: 'center', gap: 10,
          userSelect: 'none',
        }}
      >
        <span style={{ fontWeight: 700, color: '#f43f5e', fontSize: 11, letterSpacing: '0.08em', textTransform: 'uppercase' }}>
          Legend
        </span>
        {!legendCollapsed && (
          <>
            <span><span style={{ display: 'inline-block', width: 8, height: 8, borderRadius: '50%', background: '#f59e0b', marginRight: 4 }} />Pending</span>
            <span><span style={{ display: 'inline-block', width: 8, height: 8, borderRadius: '50%', background: '#f97316', marginRight: 4 }} />Escalated</span>
            <span><span style={{ display: 'inline-block', width: 8, height: 8, borderRadius: '50%', background: '#10b981', marginRight: 4 }} />Resolved</span>
          </>
        )}
        <span style={{
          marginLeft: legendCollapsed ? 0 : 'auto',
          fontSize: 13, lineHeight: 1,
          transform: legendCollapsed ? 'rotate(-90deg)' : 'rotate(0deg)',
          transition: 'transform .2s ease',
        }}>
          ▾
        </span>
      </div>

      {/* Snap-Map-style story card for the active pin. */}
      {activePin && (
        <div
          // Click on the dim layer to close; click on the card to keep open.
          onClick={() => setActivePinId(null)}
          style={{
            position: 'absolute', inset: 0, zIndex: 1100,
            background: 'rgba(11,15,25,0.55)',
            display: 'flex', alignItems: 'flex-end', justifyContent: 'center',
            padding: 16, boxSizing: 'border-box',
            animation: 'none',
          }}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            style={{
              width: '100%', maxWidth: 420,
              background: 'rgba(17, 24, 39, 0.97)',
              border: '1px solid #2a3a52',
              borderRadius: 18,
              overflow: 'hidden',
              boxShadow: '0 16px 60px rgba(0,0,0,0.6)',
              animation: 'jaagrukPinPop 240ms ease-out',
            }}
          >
            {activePin.image ? (
              <img
                src={activePin.image}
                alt=""
                style={{
                  width: '100%', height: 180,
                  objectFit: 'cover',
                  background: 'rgba(15,23,42,0.5)',
                }}
              />
            ) : (
              <div style={{
                width: '100%', height: 100,
                background: 'linear-gradient(135deg, rgba(244,63,94,0.12) 0%, rgba(17,24,39,0.8) 100%)',
                display: 'flex', alignItems: 'center', justifyContent: 'center',
                color: '#4b5563', fontSize: 13,
              }}>
                No photo attached
              </div>
            )}
            <div style={{ padding: '16px 18px 18px' }}>
              <div style={{
                fontSize: 11, fontWeight: 700, textTransform: 'uppercase',
                letterSpacing: '0.06em',
                color: STATUS_COLOR[activePin.status] || '#f43f5e',
                marginBottom: 6,
              }}>
                {activePin.status} · {activePin.category}
              </div>
              <div style={{
                fontSize: 16, fontWeight: 700, color: '#f8fafc',
                marginBottom: 6,
                wordBreak: 'break-word', overflowWrap: 'break-word', whiteSpace: 'normal',
              }}>
                {activePin.title}
              </div>
              {activePin.locality && (
                <div style={{
                  fontSize: 12, color: '#94a3b8', marginBottom: 8,
                  wordBreak: 'break-word', overflowWrap: 'break-word', whiteSpace: 'normal',
                }}>
                  📍 {activePin.locality}{activePin.address ? ` · ${activePin.address}` : ''}
                </div>
              )}
              {activePin.description && (
                <div style={{
                  fontSize: 13, color: '#cbd5e1', lineHeight: 1.5, marginBottom: 12,
                  wordBreak: 'break-word', overflowWrap: 'break-word', whiteSpace: 'normal',
                }}>
                  {activePin.description}
                </div>
              )}
              <div style={{
                display: 'flex', alignItems: 'center', gap: 12,
                paddingTop: 12, borderTop: '1px solid #1e2d45',
              }}>
                <div style={{ display: 'flex', gap: '12px', alignItems: 'center' }}>
                  <span style={{ color: '#f43f5e', fontWeight: 700, fontSize: 13 }}>
                    ▲ {activePin.votes} upvote{activePin.votes === 1 ? '' : 's'}
                  </span>
                  <span style={{ color: '#94a3b8', fontWeight: 700, fontSize: 13 }}>
                    💬 {activePin.commentCount || 0}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    // Close the story card *first* so the parent's
                    // detail modal isn't fighting for the same screen.
                    const pin = activePin;
                    setActivePinId(null);
                    if (onPinOpen) onPinOpen(pin);
                  }}
                  style={{
                    marginLeft: 'auto',
                    padding: '8px 14px',
                    background: 'linear-gradient(135deg, #f43f5e 0%, #fb7185 100%)',
                    border: 'none', borderRadius: 8,
                    color: 'white', fontSize: 12, fontWeight: 700,
                    cursor: 'pointer',
                  }}
                >
                  Open details ↗
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default MapPage;
