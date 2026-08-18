# Jaagruk — Future Plans

> **Convention:** Every Claude Code session working in this repo **must read this file before planning work** and **must update it** when:
> - A planned item is started, completed, deferred, or dropped.
> - A new idea / concern / risk surfaces during a session.
> - The priority or ordering of items changes.
>
> Update the status tag on the item itself (`[ ]` → `[~]` → `[x]`) and add a short note in the **Change log** at the bottom with the date and what changed.
>
> **Do not** use this file for code-derivable facts (architecture, file layout, API surface) — those belong in `CLAUDE.md`. This file is for what we *intend* to build and why.

---

## Legend

- `[ ]` — planned, not started
- `[~]` — in progress
- `[x]` — shipped (move to **Shipped** section below)
- `[?]` — deferred / parked, needs a decision later
- `[!]` — blocked on something

---

## Roadmap (prioritized)

### Phase 3 — Trust, moderation & visual features

#### A. Duplicate & stale-image detection (top priority)
**Why:** A person uploading an old / solved / recycled photo is the most direct abuse vector. Schema is already shaped for this — we just need the logic.
- [ ] **Perceptual hash (pHash) on upload** — server computes a 64-bit hash from the image, stores it on `Issue.imageHash`. On submit, query for nearby hashes (`hammingDistance <= 5`) within a geo-radius. Flag matches as "possible duplicate."
- [x] **Geo map view (Snap-Map style) — slice #1 PARTIAL 2026-08-13 / status corrected 2026-08-15** — `/demo-map` route + in-dashboard `🗺️ Map` tab. **Stack is Leaflet + react-leaflet** (`leaflet@^1.9.4`, `react-leaflet@^4.2.1`) — **NOT Maplibre.** The earlier note claiming `maplibre-gl@^6.3.0` is wrong; the 2026-08-13 "ship" was never committed. Current `MapPage.jsx` (272 lines, untracked) renders CartoDB Dark Matter tiles, status-colored `CircleMarker` pins, click → preview popup, `fitBounds` to all pins, demo-mode fallback (`MOCK_PINS`) when `/api/issues` fails, and an in-dashboard mount wrapped in `position: relative; height: calc(100vh - 80px); overflow: hidden` so the nav header sits above the map cleanly. `toPin()` at `MapPage.jsx:27-29` silently drops issues where `lat === 0 && lng === 0` (failed GPS at submit time).
  - [x] **Slice #2 — Snap-Map + Google-Maps polish (shipped 2026-08-18, commit 7632820)** — 32px image-thumbnail pins (44px when active) with status-colored ring, Snap-Map-style story card on click (image header, status pill, category, title, locality, description, upvotes, "Open details"), pin clustering via `react-leaflet-cluster@2.1.0` + `leaflet.markercluster` (React-18-compatible; the 4.x line peer-deps React 19), dark/light tile toggle (CartoDB Dark Matter + Voyager) persisted in `localStorage`, custom Leaflet control cluster (locate-me + tile-toggle), locate-me with pulsing accuracy halo, `flyTo` on pin click + dashed pulsing ring on active pin, pop-in keyframe animation, collapsible footer legend (collapsed state persisted). `MapPage.jsx` is now ~480 lines (was 272). Still parked from original slice #2: backend `$near` viewport query, "Report from here" button, locality search/jump.
- [ ] **EXIF recency check** — reject uploads where EXIF `DateTimeOriginal` is > 30 days old, or where EXIF is entirely absent (screenshots / recycled images). Use `exifr`. Soft-warn, don't hard-block — let the user confirm "yes, this is from my archive."
- [ ] **Geo-cluster dedupe suggestion** — before submit, if 3+ issues of the same category exist within 100m in the last 7 days, show the citizen a "looks like a duplicate — view existing?" prompt. Pure frontend check against `GET /api/issues?near=`.
- **Dependencies:** none new if pHash is hand-rolled; `exifr` (~50KB) otherwise.
- **Effort:** ~1–2 days.

#### B. Citizen "mark as resolved" + auto-expiry
**Why:** Crowdsources cleanup of solved problems. Directly addresses the "old solved pic still has upvotes" problem.
- [ ] **Citizen button** "I think this is resolved" on each issue → POSTs to a new endpoint, moves issue to admin moderation queue with `pendingResolution: true`.
- [ ] **Admin "Resolved" tab filter** — surface pending-resolution issues first.
- [ ] **Auto-archive rule** — issues marked Resolved by admin auto-hide from public feed after 30 days (still in DB, still findable via search).
- [ ] **Auto-decay rule** — issues with `votes < 2` and no admin action for 14 days drop off the public feed.
- **Dependencies:** none new.
- **Effort:** ~1 day.

#### C. Per-user upload rate limit
**Why:** Cheap defense against a single bad actor flooding the feed. `express-rate-limit` is already a dep.
- [ ] Apply rate limiter to `POST /api/issues` — e.g. 10 reports / hour / user, 30 / day / user.
- [ ] Add a 24h new-account cooldown: if `User.createdAt` < 24h ago, uploads go straight to admin queue instead of public feed.
- **Dependencies:** none new.
- **Effort:** ~2 hours.

#### D. AI-generated / stock-photo image detection
**Why:** `flags.aiGenerated` is already in the schema; we just need to populate it from a real signal instead of an admin toggle.
- [ ] Pick a provider (Hive, Illuminarty, Sightengine — evaluate cost/accuracy trade-off).
- [ ] Async pipeline: on S3 upload success, enqueue an image-classification job. Don't block the upload response.
- [ ] When classifier returns high confidence, set `flags.aiGenerated = true` and push to admin queue.
- **Dependencies:** one external API + a tiny job runner (BullMQ + Redis, or just a setInterval for now).
- **Effort:** ~2 days including provider eval.

#### E. Abusive-language filter (Hindi + English)
**Why:** Schema-side defense against slurs / spam in titles and descriptions.
- [ ] Pick library (e.g. `bad-words` for English, curated Hindi wordlist or a small LLM call for Hindi).
- [ ] Run on submit, before write. Replace flagged words with `***`, or hard-reject if density is too high.
- [ ] Log rejections so admins can tune the list.
- **Dependencies:** one of: `bad-words` (~10KB), or an LLM call (cost per submit).
- **Effort:** ~1 day.
- **Decision needed:** library vs LLM call — both work; library is free but weaker on Hindi.

#### F. Geo map view (Snap-Map style)
**Why:** Killer demo feature. The 2dsphere index on `Issue.location` is already in place.
- [ ] Add a `/map` route in `MainApp.jsx`, full-screen Leaflet + OSM tiles.
- [ ] Use Mongo `$near` query (`Issue.find({ location: { $near: { $maxDistance: 5000, $geometry: ... } } })`) to load issues in viewport.
- [ ] Pin clustering at low zoom, individual pins at high zoom.
- [ ] Tap pin → issue preview card with image, votes, status.
- [ ] "Report from here" button on the map → opens the report flow with lat/lng pre-filled.
- **Dependencies:** `leaflet` + `react-leaflet` (~150KB total). Deliberate new-dep decision — `CLAUDE.md` flags new deps as needing user sign-off.
- **Effort:** ~3 days.
- **Decision needed:** Leaflet+OSM (free, no key) vs Mapbox (smoother, needs token).

#### G. Real-time updates (SSE)
**Why:** Pairs naturally with the map — new pins drop in live, upvotes update without refresh.
- [ ] Add `/api/stream` SSE endpoint on the backend. Emits events: `issue.created`, `issue.updated`, `issue.voted`.
- [ ] Frontend `EventSource` client, reconnects on drop, falls back to polling if SSE unavailable.
- [ ] Only for the public feed + map view; admin dashboard can poll.
- **Dependencies:** none new (SSE is native). Could use `eventsource-polyfill` for older browsers.
- **Effort:** ~1 day.

#### H. Comments / threaded discussion
**Why:** Lets citizens add updates ("the work started today," "still broken after the rain") without spawning duplicate issues.
- [ ] New `Comment` model: `{ issueId, userId, body, createdAt, hidden }`.
- [ ] `GET /api/issues/:id/comments`, `POST /api/issues/:id/comments` (auth required, rate-limited same as issues).
- [ ] Admin can hide a single comment without deleting it.
- [ ] Frontend: thread under each issue card in the explore feed and on the map pin.
- **Dependencies:** none new.
- **Effort:** ~2 days.

#### I. Audit log for admin actions
**Why:** Compliance + debugging "who banned this user / why was this deleted."
- [ ] New `AuditEvent` model: `{ actorId, action, targetType, targetId, meta, createdAt }`.
- [ ] Wrap every admin endpoint to write an event after success.
- [ ] Admin Dashboard → new "Audit" tab (read-only timeline).
- **Dependencies:** none new.
- **Effort:** ~1 day.

#### J. Soft-delete with restore window
**Why:** Mistakes happen; admins shouldn't be able to permanently nuke an issue with one click.
- [ ] Add `deletedAt` and `deletedBy` to Issue and User.
- [ ] `DELETE` endpoints set `deletedAt` instead of removing.
- [ ] Restore endpoint (admin-only) clears `deletedAt`.
- [ ] Cron: hard-delete rows where `deletedAt < now - 30 days`.
- **Dependencies:** none new; cron can be a `setInterval` in `server.js` for now.
- **Effort:** ~1 day.

### Phase 4 — Quality of life & PWA

- [ ] **Service worker + offline support** — installable offline, queue reports for upload when back online. `manifest.json` is already in place.
- [ ] **Forgotten-password / email verification** — needs an email provider decision (SES? Resend?).
- [ ] **Refresh-token rotation** — shorten JWT TTL to 1h, add a refresh endpoint.
- [ ] **Search beyond substring** — Mongo text index on `title + description`, debounced server-side search.
- [ ] **Tests + ESLint config** — currently zero. CLAUDE.md says don't add a runner without user sign-off — this is the sign-off moment.
- [ ] **Newspaper-style "today's digest" view** — once a day, surface trending issues by locality.

### Parked / decisions pending

- [?] **Reputation system** — high-rep users' reports surface faster / skip some checks. Risk: creates an elite tier that suppresses new voices. Revisit when we have 10k+ users.
- [?] **On-device ML for image classification** — heavy, slow on cheap phones. Skip unless we hit a clear need.
- [?] **Forced identity verification** — kills the anonymous promise. Almost certainly no.
- [?] **Multi-city expansion beyond Delhi** — geo-fence is currently implicit; needs explicit city config before this makes sense.

---

## Change log

> One line per change. Newest at the top. Format: `YYYY-MM-DD — what changed and why`.

- 2026-08-18 — Picked up slice #2. Installed `react-leaflet-cluster@2.1.0` + `leaflet.markercluster` (React-18-compatible; 4.x peer-deps React 19). Refactored `MapPage.jsx`: tile toggle (dark/light, localStorage-persisted), pop-in mount animation, locate-me with pulsing accuracy halo, `flyTo` + dashed active-pin ring, 32px image-thumbnail pins with status ring (44px when active), Snap-Map-style story card on click (replaces the basic Popup), `<MarkerClusterGroup>` for clustering, glass control cluster (locate-me + tile toggle), collapsible footer legend (persisted). Wired `onPinOpen` from `MainApp.jsx` so the story card's "Open details" jumps to the existing issue modal. Production build clean, `/demo-map` returns 200. Shipped as commit `7632820` — Phase 3.2.0 Map slice #2.
- 2026-08-15 — Slice #1 status corrected (was mislabeled "shipped" — actual `MapPage.jsx` is untracked and on Leaflet, not Maplibre; the Maplibre note in this file and the slice-1 memory were wrong). Slice #2 promoted to `[~]` with full scope: locate-me (pulsing accuracy dot), thumbnail-on-hover pins, Snap-Map-style story card, pin clustering via `react-leaflet-cluster` (new dep, user sign-off received), dark/light layer toggle (CartoDB Dark Matter + Voyager), flyTo + pop-in animation + active-pin ring, glass control cluster, collapsible legend. Still parked: backend `$near`, "Report from here", locality search. Feature wishlist captured in `~/.claude/memory/jaagruk-map-features-wishlist.md` so future sessions don't drop it.
- 2026-08-13 — Phase 3.1.0 ship prep: stripped diagnostic overlay + OSM `<img>` fallback + `OFFLINE_STYLE` + 4s CDN watchdog + `webglcontextlost` listeners + `preserveDrawingBuffer` + `setMapReady` retry hack from `MapPage.jsx` (530 → 318 lines). Added `?debug=1` console-only opt-in. Verification: backend returns 1 issue with valid coords, Vite serves the updated module, but no browser in this env to confirm WebGL canvas paint — user is checking in-browser. Slice #1 ships if map paints; slice #2 (dark style, `$near`, clustering, "report from here") remains parked.
- 2026-08-12 — Parked map-blank debugging session. Initial deploy went green: dev :3000, backend :5000 connected to Atlas, `/api/issues` returns 200, login works after killing stale Node procs holding 3000/3001. Map component renders controls + pins correctly but WebGL canvas paints for ~1s then disappears. Hypothesized cause: WebGL `preserveDrawingBuffer` missing + Vite HMR leaving stale canvases. Applied fix attempt (`preserveDrawingBuffer: true`, defensive cleanup of stale canvas nodes, forced `map.resize()` post-init, plus a static OSM fallback layer behind Maplibre + diagnostic overlay). Status: unverified by user; flagged "fix later". Session total: ~6 files touched, 530 new lines (MapPage.jsx + FUTURE_PLANS.md), 16 lines added to existing files. Memory: recorded feedback note `debug-by-evidence-not-guess`.
- 2026-08-12 — Map page slice #1 running end-to-end: dev :3002, backend :5000 connected to Atlas, `/api/issues` returns 200, `/demo-map` + in-dashboard Map tab both render. Header-overlap bug + dark tile style deferred to slice #2.
- 2026-08-08 — File created. Initial roadmap laid out from the Phase 3+ backlog in `backend/README.md` plus the abuse/trust discussion (duplicate detection, EXIF recency, mark-resolved, rate limits).
