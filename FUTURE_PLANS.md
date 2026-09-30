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
- `[x]` — shipped (rolled into **Change log**)
- `[?]` — deferred / parked, needs a decision later
- `[!]` — blocked on something

---

## Build order (top-to-bottom, single sequence)

> Every item assumes the items above it are done. Total ~15 days of remaining work.

**Tier 1 — Stop the bleeding (trust + safety):** **K → C → A** [x]
**Tier 2 — Complete the moderation pipeline:** **I → E → L** [x]
**Tier 3 — Surface the work to humans:** **M → B → N** [x]
**Tier 4 — Real-time + social:** **H → G** [x]
**Tier 5 — Polish + infra:** **J → [x] refresh-token → [x] forgot-password → [x] search → [x] service worker**
**Tier 6 — Payoff + quality:** **[x] digest → tests + ESLint**

---

## Roadmap

### Phase 3 — Trust, moderation & visual features

#### A. Duplicate & stale-image detection
**Why:** Closes the "same photo uploaded twice" / "recycled photo" class of abuse. Schema is already shaped for this.
- [x] **Perceptual hash (pHash) on upload** — server computes a 64-bit hash from the image, stores it on `Issue.imageHash`. On submit, query for nearby hashes (`hammingDistance <= 5`) within a geo-radius. Flag matches as "possible duplicate."
- [x] **EXIF / capture-time recency check** — reject uploads where EXIF `DateTimeOriginal` is > 30 days old. For draft submissions (Feature **K**), fall back on `Draft.capturedAt` so the absence of EXIF isn't a problem. Soft-warn, don't hard-block — let the user confirm "yes, this is from my archive." Use `exifr` (~50 KB).
- [x] **Geo-cluster dedupe suggestion** — before submit, if 3+ issues of the same category exist within 100 m in the last 7 days, show the citizen a "looks like a duplicate — view existing?" prompt. Pure frontend check against `GET /api/issues?near=`.
- **Dependencies:** none new if pHash is hand-rolled; `exifr` otherwise.
- **Effort:** ~1–2 days.

> **Cross-ref:** pHash and dedupe run *inside* the draft-submit pipeline (Feature **K**) so a flagged submission can still be saved with the user-visible "duplicate" warning, not lost.

#### C. Per-user upload rate limit
**Why:** Cheap defense against a single bad actor flooding the feed. `express-rate-limit` is already a dep.
- [x] Apply rate limiter to `POST /api/drafts` — e.g. 10 captures / hour / user, 30 / day / user.
- [x] Apply the same limiter to `POST /api/drafts/:id/submit`.
- [ ] Add a 24 h new-account cooldown: if `User.createdAt` < 24 h ago, submissions land in the admin queue instead of the public feed.
- [x] Once Feature **K** is GA, deprecate the legacy `POST /api/issues` route's limiter — drafts are the canonical path.
- **Dependencies:** none new.
- **Effort:** ~2 hours (refit into draft endpoints, plus the legacy tap-down).

#### E. Abusive-language filter (Hindi + English)
**Why:** Schema-side defense against slurs / spam in titles and descriptions.
- [x] Pick library (e.g. `bad-words` for English, curated Hindi wordlist or a small LLM call for Hindi).
- [x] Run on `POST /api/drafts/:id/submit`, before the Issue write. Replace flagged words with `***`, or hard-reject if density is too high.
- [x] Log rejections so admins can tune the list.
- **Dependencies:** one of: `bad-words` (~10 KB), or an LLM call (cost per submit).
- **Effort:** ~1 day.
- **Decision needed:** library vs LLM call — both work; library is free but weaker on Hindi.

#### I. Audit log for admin actions
**Why:** Compliance + debugging "who banned this user / why was this deleted / which submission was auto-corrected." Required to ship *before* Feature **L**, because L's `autoCorrected: true` flag must be auditable.
- [x] New `AuditEvent` model: `{ actorId, action, targetType, targetId, meta, createdAt }`.
- [x] Wrap every admin endpoint to write an event after success.
- [x] Admin Dashboard → new "Audit" tab (read-only timeline).
- **Dependencies:** none new.
- **Effort:** ~1 day.

#### B. Citizen "mark as resolved" + auto-expiry/auto-decay
**Why:** Crowdsources cleanup of solved problems. Directly addresses the "old solved pic still has upvotes" problem.
- [x] **Citizen button** "I think this is resolved" on each issue → POSTs to a new endpoint, moves issue to admin moderation queue with `pendingResolution: true`.
- [x] **Admin "Resolved" tab filter** — surface pending-resolution issues first.
- [x] **Auto-archive rule** — issues marked Resolved by admin auto-hide from the public feed after 30 days (still in DB, still findable via search).
- [x] **Auto-decay rule** — issues with `votes < 2` and no admin action for 14 days drop off the public feed. Uses `Issue.department` (Feature **M**) so each decay appears under the right department's queue.
- **Dependencies:** Feature **I** (every "resolved" / "decayed" event is audit-logged).
- **Effort:** ~1 day.

#### J. Soft-delete with restore window
**Why:** Mistakes happen; admins shouldn't permanently nuke an issue with one click.
- [x] Add `deletedAt` and `deletedBy` to `Issue` and `User`.
- [x] `DELETE` endpoints set `deletedAt` instead of removing.
- [x] Restore endpoint (admin-only) clears `deletedAt`.
- [x] Cron: hard-delete rows where `deletedAt < now - 30 days`. (Same `setInterval` pattern used for drafts expiry.)
- **Dependencies:** Feature **I** (the delete and restore events must be audited).
- **Effort:** ~1 day.

#### N. Map view — finishing work
**Why:** Slice #1 + slice #2 of the Snap-Map view are shipped. Three map-side items remain open from the original slice #2 plan.
- [x] **Backend `$near` viewport query** — `GET /api/issues?near=lng,lat,maxMeters` so the frontend only fetches issues in the current map bounds, not the full list. Already possible today (2dsphere index is in place).
- [x] **"Report from here" button** on the map → opens the Feature **K** capture flow with `lat,lng` pre-filled.
- [x] **Locality search / jump** — type a locality, map pans + opens draft-pre-filled at that pin.
- **Dependencies:** Feature **K** (the report flow lives in K now).
- **Effort:** ~1 day.

### Phase 4 — Quality of life, PWA & safety pipeline

#### K. Quick-capture / draft flow (in-app camera + GPS stamp + deadline)
**Why:** The current `ReportIssue` modal accepts a previously-taken photo. That's the most direct abuse vector (gallery, screenshots, recycled images). Routing every photo through an in-app camera lets us prove the shot was taken by Jaagruk at the GPS+time we stamped, and lets users defer form-filling until later.

- [x] **In-app integrated camera only** — new `<CaptureCamera>` component using `navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } })`. No file picker, no gallery, no OS camera fallback. On unsupported origins, show a screen explaining the requirement instead of degrading.
- [x] **Capture-time stamp** — on shutter click, capture `lat,lng` (`geolocation`, Delhi fallback `28.6139, 77.2090`) + `capturedAt` (device clock) and write them into the draft. Photo goes to S3 under `drafts/<userId>/<uuid>.<ext>` (NOT `issues/`) so it's bound to a user, not a published issue.
- [x] **Draft model + endpoints** — new `Draft` model `{ userId, imageKey, capturedAt, location:{lat,lng}, expiresAt, status:'active'|'submitted'|'expired'|'discarded', submittedIssueId? }`. Endpoints: `POST /api/drafts`, `GET /api/drafts/me`, `POST /api/drafts/:id/submit`, `DELETE /api/drafts/:id`. On submit: copy S3 object from `drafts/` → `issues/`, run validation chain (recency + language + AI content + category match), create the `Issue` in one transaction-like flow, mark draft `submitted`.
- [x] **Expiry deadline** — drafts auto-expire after a configurable TTL (default **24 h**, env var `DRAFT_TTL_HOURS`). User can extend once, then they expire. Cron via `setInterval` in `server.js`.
- [x] **Drafts UI** — `MainApp.jsx` Report tab gets a new "Drafts" sub-section (bell icon with badge). Card per draft shows thumbnail + countdown to expiry + "Finish report" + "Discard." After submit, the card flips to the new issue.
- [x] **Soft cap per user** — max e.g. 10 active drafts (configurable). Oldest is purged on the next capture so the cap isn't abused as cheap storage.
- [x] **Mobile polish** — portrait-first, full-bleed preview, safe-area insets, rear-camera hint, shutter feedback (haptic if available), keep-screen-awake while capture screen is open.
- [x] **Hook into Phase 3.A + L + E** — recency (EXIF vs `capturedAt`, **A**), language filter (**E**), and AI content validation (**L**) all run on `POST /api/drafts/:id/submit`, not on `POST /api/issues` directly. Flagged submissions are still saved with corrected metadata (per the smart-categorization rule in **L**).
- **Open decisions:**
  - Expiry TTL (24 h default proposed).
  - S3 strategy on promote: copy (recoverable) vs move (cheaper). Recommend copy + cleanup after 7 d.
  - Offline drafts: defer to the service-worker pass (later in this phase).
- **Dependencies:** none new.
- **Effort:** ~3 days (camera UX is the slow part).

#### L. Smart content validation (AI: "is this image a real, on-topic issue?")
**Why:** Friend-sourced scope change (2026-08-18). A user uploading an old / solved / recycled photo is one abuse vector; another is uploading *something irrelevant* (a tree, a meme, a screenshot, NSFW, a stock photo). The AI should verify the **content**, not the provenance — and on category mismatch, *auto-correct* instead of rejecting.
- [x] **Relevance** — does the image plausibly depict a civic issue? Reject if not.
- [x] **Quality / clarity** — is resolution, focus, and lighting sufficient to verify the issue? Flag for retake if not.
- [x] **Category match** — does the image match the user-selected category? On mismatch → don't reject; auto-correct/suggest the accurate title + category and tag the issue `autoCorrected: true` so admins can audit.
- [x] **NSFW / abusive content** — reject or hide, mirror the language filter (**E**).
- [x] **Provider pick** — Hive / Sightengine / a Claude vision call. Decision tree: Claude vision for v1 (free+fast to start); upgrade to a dedicated classifier once volume justifies it.
- [x] **Async pipeline** — on S3 upload success (both draft-submit and any legacy flow), enqueue a classification job. Don't block the response. `setInterval` runner is fine for v1; BullMQ + Redis later.
- [x] **Schema fields** — extend `Issue.flags`: `{ aiGenerated?, nsfw?, autoCorrected?, validationConfidence?, validationNote? }`.
- [x] **Frontend banner** — when `autoCorrected` is set, show a non-blocking banner on the issue detail "We updated the title/category based on the photo — tap to review."
- [x] **Wire into `POST /api/drafts/:id/submit`** (canonical entry point) AND keep `POST /api/issues` working for any legacy flow until deprecation.
- [x] **`autoCorrected` writes an `AuditEvent`** (Feature **I**).
- **Open decisions:**
  - Provider + cost ceiling (Claude vision is the simplest starting point; revisit once we have real volume).
  - Hard-reject vs auto-correct threshold (suggest: confidence < 0.5 → auto-correct and flag; < 0.3 → reject outright).
- **Dependencies:** one provider API + a small job runner. **CLAUDE.md says new deps need user sign-off** — confirm before adding anything beyond `node-fetch`/`undici`.
- **Effort:** ~2 days.
- **Absorbs the old "D — AI-generated / stock-photo detection" item** — the `aiGenerated` flag is still populated, but as a secondary signal inside this same call, not a standalone pipeline.

#### M. Department routing (geo + category → responsible authority)
**Why:** Citizens shouldn't have to know whether a pothole is MCD, PWD, or NDMC. Aggregate by location + category, tag each issue with the responsible department, and surface that to admins (and later to a public digest).
- [x] `Department` reference table — small static seed (MCD, PWD, DJB, BSES Rajdhani / Tata Power Delhi, NDMC, etc.) keyed off `category × locality`. Lives in `backend/src/config/departments.js` for v1; refactor to a `Department` Mongo collection when we expand beyond Delhi.
- [x] On every new `Issue` (draft-submit or legacy route), set `Issue.department` from the lookup. Pure sync — no AI here, just a deterministic rule.
- [x] Admin Dashboard → new filter chip "By department" alongside the existing status / user filters.
- [x] Public explore feed → small department pill on each issue card (subtle).
- [ ] "Today's digest" view (Phase 4) gets a per-department breakdown as a natural extension.
- **Open decisions:** locality coverage for v1 (Central Delhi only? All of Delhi?); how to handle "unknown department" rows (queue for admin assignment vs. silently drop).
- **Dependencies:** none new.
- **Effort:** ~1 day.

#### H. Comments / threaded discussion
**Why:** Lets citizens add updates ("the work started today," "still broken after the rain") without spawning duplicate issues.
- [x] New `Comment` model: `{ issueId, userId, body, createdAt, hidden }`.
- [x] `GET /api/issues/:id/comments`, `POST /api/issues/:id/comments` (auth required, rate-limited the same as issues via Feature **C**).
- [x] Admin can hide a single comment without deleting it (audit-logged via Feature **I**).
- [x] Frontend: thread under each issue card in the explore feed and on the map story card.
- **Dependencies:** none new.
- **Effort:** ~2 days.

#### G. Real-time updates (SSE)
**Why:** Pairs naturally with the map — new pins drop in live, upvotes update without refresh.
- [x] Add `/api/stream` SSE endpoint on the backend. Emits events: `issue.created`, `issue.updated`, `issue.voted`. (Comment events can fold in later.)
- [x] Frontend `EventSource` client, reconnects on drop, falls back to polling if SSE unavailable.
- [x] Only for the public feed + map view; admin dashboard can poll.
- **Dependencies:** none new (SSE is native). Could use `eventsource-polyfill` for older browsers.
- **Effort:** ~1 day.

#### Refresh-token rotation
- [x] Shorten JWT TTL to 1 h, add a refresh endpoint.
- **Why now:** Drafts (Feature **K**) rely on the user being logged in across hours. With drafts shipped, we can safely shorten JWT without breaking the in-flight draft flow.
- **Dependencies:** none new.
- **Effort:** ~½ day.

#### Forgot-password / email verification
- [x] Needs an email provider decision (SES? Resend?). Surface this as a sign-off request before picking a vendor.
- **Dependencies:** chosen provider + a transactional email template.
- **Effort:** ~½ day (after vendor picked).

#### Search beyond substring
- [ ] Mongo text index on `title + description`, debounced server-side search. Especially relevant once comments (**H**) and departments (**M**) are searchable.
- **Dependencies:** none new.
- **Effort:** ~½ day.

#### Service worker + offline support
- [ ] Installable offline, queue draft submissions for upload when back online. `manifest.json` is already in place.
- [ ] Offline drafts (K v2) lands here.
- **Dependencies:** none new.
- **Effort:** TBD.

#### Newspaper-style "today's digest" view
- [ ] Per-department breakdown (**M**), per-locality trending, mark-as-resolved activity (**B**), comment activity (**H**). Demo win.
- **Dependencies:** **K**, **M**, **B**, **H** shipped.
- **Effort:** ~½ day.

#### Tests + ESLint config
- [ ] Currently zero. `CLAUDE.md` says don't add a runner without user sign-off — this is the sign-off moment. Lands last so we don't write tests against code that's about to be re-shaped.
- **Effort:** ~½ day.

---

## Parked / decisions pending

- [?] **Reputation system** — high-rep users' reports surface faster / skip some checks. Risk: creates an elite tier that suppresses new voices. Revisit when we have 10k+ users.
- [?] **On-device ML for image classification** — heavy, slow on cheap phones. Skip unless we hit a clear need.
- [?] **Forced identity verification** — kills the anonymous promise. Almost certainly no.
- [?] **Multi-city expansion beyond Delhi** — geo-fence is currently implicit; needs explicit city config before this makes sense.
- [x] **Mongo Atlas account migration → `jaagruk2027@gmail.com`** — executed 2026-08-22. New DB user `jaagruk2027` (scoped `readWrite@jaagruk`, dual-owned) live; old `gaurpratham52_db_user` retained as rollback lever until 2026-08-29. Full runbook below.

### Atlas account migration runbook

**Goal:** Cluster access/ownership moves from the current personal Atlas account to `jaagruk2027@gmail.com` with zero data loss and ≤ a few minutes of backend downtime (acceptable pre-launch).

**Approach:** Live-cluster transfer (cheaper than a full restore, simpler than building a side-by-side replica). The cluster keeps running; we swap who can administer it and which DB user the app uses.

**Pre-migration checklist**
- [ ] Confirm `jaagruk2027@gmail.com` exists and can receive Atlas invites. Owner of that inbox adds it as a member of a Google Workspace or personal Google account that can log into Atlas.
- [ ] Confirm no active user sessions we care about — pre-launch, so JWT_SECRET rotation is fine and we can invalidate every existing token.
- [ ] Snapshot `backend/.env` and `frontend/.env` so we can diff after the swap.
- [ ] Stop the backend (`Ctrl+C` in its terminal) — no writes in flight during the swap.
- [ ] Identify the current Atlas project ID and cluster name from the Atlas UI (Project: `jaagruk`, Cluster: whatever it's named — typically `Cluster0`). Note them.

**Step 1 — Invite the new account**
- In Atlas: `Project Settings → Access → Invite to Project`.
- Email: `jaagruk2027@gmail.com`. Role: **Project Owner** (full admin rights so they can manage DB users and IP allowlists going forward).
- New account accepts the invite email and logs in to Atlas.

**Step 2 — Create a new DB user under the new account**
- `Security → Database Access → Add New Database User`.
- Username: `jaagruk2027` (matching the new account's email prefix).
- Auth method: **Password**. Generate a strong password (`node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"` — store it in a password manager; do NOT commit).
- Built-in role: **`readWrite` on the `jaagruk` database** (not `atlasAdmin` — the app only needs CRUD on its own DB).
- Add user.
- **Keep the old `gaurpratham52_db_user` for now** — we'll remove it last so we can roll back if needed.

**Step 3 — Update IP allowlist (optional but cleaner)**
- `Security → Network Access → Add IP Address`. Add the new account's current IP / VPN range, OR if backend is hosted, add the backend host's static egress IPs.
- **Don't remove old IPs yet** — keep them during the cutover so the old DB user still works.

**Step 4 — Build the new connection string**
- `Deployment → Connect → Drivers`. Pick **Node.js**, version **5.5 or later**.
- Copy the connection string template and substitute:
  - `<username>` → `jaagruk2027`
  - `<password>` → the password generated in Step 2 (URL-encode any special chars; bcrypt-style special chars like `$`/`@`/`#` MUST be percent-encoded)
  - `<dbname>` → `jaagruk`
- New `MONGO_URI` looks like: `mongodb+srv://jaagruk2027:<encoded-password>@<cluster>.tph2nok.mongodb.net/jaagruk?appName=jaagruk`
- **Cluster host will not change** — we're keeping the same physical cluster, just changing who administers it.

**Step 5 — Smoke-test the new connection string before swapping**
- From a whitelisted machine: `cd backend && node -e "require('dotenv').config({path: '.env.test'}); ..."` — write the new URI to a temporary `.env.test`, then `node -e "const m=require('mongoose'); m.connect(process.env.MONGO_URI).then(async()=>{const c=m.connection.db; console.log('collections:', (await c.listCollections().toArray()).map(x=>x.name)); await m.disconnect()})"`.
- Expect: prints `collections: [ 'users', 'issues', 'votes' ]` (or similar — verify against the live cluster's collection list).
- If it fails with auth error: double-check password percent-encoding. If `querySrv ENOTFOUND`: host is wrong. If `IP not whitelisted`: add the IP you're testing from in Step 3.

**Step 6 — Swap `MONGO_URI` in `backend/.env`**
- Replace the `MONGO_URI` value with the new connection string from Step 4.
- Also rotate `JWT_SECRET` while we're here — same env file, generate a fresh 48-byte hex value. This invalidates all existing JWTs, so anyone (only admins in our case) needs to log in again. Pre-launch, this is fine.
- Restart the backend: `npm run dev`. Tail logs for `[jaagruk]` lines — first Mongo connect should succeed.

**Step 7 — Smoke-test the live app**
- `curl http://localhost:5000/api/health` → expect `db.state: 1` (connected).
- `POST /api/auth/login` with the renamed admin (run `scripts/resetAdmin.js` first if you haven't — see task #1). Expect 200 + token.
- `GET /api/issues` → returns the existing list. If empty, the connection string points to a different cluster — go back to Step 5.
- `POST /api/issues` (with auth) → expect 201. If 500, check Mongo logs in Atlas for the new DB user's recent activity.

**Step 8 — Revoke old account access (only after Step 7 is green)**
- `Security → Database Access` → delete `gaurpratham52_db_user`.
- `Security → Network Access` → remove old IPs (only for the old account's dev machine).
- `Project Settings → Access` → for `gaurpratham52_db_user`'s Atlas login: demote to no role, or remove from the project.
- **Rollback window: keep this for 7 days after the migration.** If something breaks in prod-like usage, re-add the old user with the same password and revert `MONGO_URI` in `.env`.

**Risks & mitigations**
- **Connection string typo / bad percent-encoding** — most common cause of auth failures. Mitigation: Step 5 smoke-test before Step 6.
- **IP allowlist too tight** — backend in production behind a NAT often has a small set of egress IPs; document them in `backend/README.md`.
- **Old account accidentally removed before Step 7 is green** — irreversible. Mitigation: do Step 8 last, with a 7-day window.
- **`JWT_SECRET` rotation logs everyone out** — fine pre-launch; document this in the runbook.
- **S3 keys are unrelated** — Atlas migration doesn't touch AWS. Don't touch `.env` AWS lines.

**Files that change**
- `backend/.env` — `MONGO_URI`, `JWT_SECRET`. Nothing else.
- `frontend/.env` — unchanged (frontend doesn't talk to Mongo directly).
- No code changes. No model migrations. No schema changes.
- Memory `jaagruk-team-context.md` — update the "Admin credentials" section + add a new "Atlas account" section noting the new admin email.

**Effort:** ~30 min of clicks in Atlas UI + ~10 min of `.env` swap + smoke tests. Total ~1 hour if everything goes smoothly, ~2 hours if Step 5 catches a connection-string bug.

---

## Change log

> One line per change. Newest at the top. Format: `YYYY-MM-DD — what changed and why`.

- 2026-09-26 — Implemented Newspaper-style Today's Digest view. Created a new backend aggregation endpoint `/api/issues/digest` and a dedicated frontend `DigestView` component with a multi-column "civic intelligence" layout.
- 2026-09-26 — Implemented Service Worker and Offline Support. Integrated `vite-plugin-pwa` for App Shell caching, added a connectivity awareness banner, and implemented an IndexedDB-based offline queue for Quick-capture reports to prevent data loss in low-connectivity zones.
- 2026-09-26 — Completed Forgot-password and Email Verification. Migrated email transport from AWS SES to Resend, implemented full token-based password reset flow, and registered the corresponding frontend routes.
- 2026-09-26 — Completed Refresh-token rotation hardening. Migrated refresh tokens from localStorage to HttpOnly cookies, standardized Access Token TTL to 1h, and implemented a secure rotation flow with reuse detection and a proper /logout endpoint.
- 2026-09-22 — Sync session: Verified completion of Tiers 1-4 and Soft-delete (Feature J). Confirmed remaining path: Refresh-tokens → Forgot-password → Search → Service Worker → Digest → Tests.
- 2026-09-06 — Completed Tier 4 (Real-time + Social).
  - Implemented threaded community discussions (comments) with recursive rendering and admin moderation.
  - Integrated Server-Sent Events (SSE) for real-time notifications of new reports, comments, and status changes.
- 2026-09-06 — Completed Tier 2 (Moderation Pipeline: I, E, L).
  - Implemented async AI vision pipeline via Claude Haiku to validate issue relevance, NSFW content, and auto-correct categories/titles.
  - Added frontend notification banner for auto-corrected reports.
  - Wired abusive language filter and audit logging into the submission flow.
- 2026-09-06 — Completed Tier 1 (Trust & Safety).
  - Implemented server-side Drafts system with soft-cap (10) and TTL expiry.
  - Migrated frontend to use server-side Drafts API, replacing local IndexedDB.
  - Integrated recency (EXIF) and duplicate (pHash) detection into the capture flow.
  - Added rate limiting for captures and submissions.
  - Implemented geo-cluster dedupe suggestions on the frontend using a new `/api/issues?near=` endpoint.
- 2026-08-27 — Map bounded to Delhi NCR + tile source swapped to public OSM. Two issues: (1) the existing tile URL was `https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png` (CARTO) — at the configured usage level it now serves an "API KEY REQUIRED" watermark, which the user wants gone without paying for a key. (2) the map had no `maxBounds`, so panning out showed the world and tiles wrapped horizontally. Fixes in `frontend/src/pages/MapPage.jsx` only. (a) Added `DELHI_NCR_BOUNDS = [[27.8, 76.8], [29.2, 78.0]]` covering Delhi, Noida, Greater Noida, Ghaziabad, Gurugram, Faridabad + buffer. (b) `MapContainer` now takes `minZoom={9}`, `maxBounds={DELHI_NCR_BOUNDS}`, `maxBoundsViscosity={1.0}`, `worldCopyJump={false}`; `TileLayer` now takes `noWrap` — that combination stops both the world-out zoom and the horizontal tile repeat. (c) `TILE_LAYERS` switched to `https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png` (no key, attribution-only) for both `dark` and `light` entries. (d) `FitToPins` rewritten: empty-pin case now frames the full NCR (not the Delhi center); with-pins case clamps the pin-fit rectangle to the NCR rectangle so any stray out-of-bounds pin (legacy data) can't drag the view outside the NCR; the `maxZoom: 13` ceiling is preserved so first-load doesn't auto-zoom into a single pin. (e) `center={defaultCenter}` kept as the initial Leaflet center; `FitToPins`'s `useEffect` immediately overrides it on mount, so the first paint the user sees is the NCR-framed view. Build clean (117 modules, 499 kB).
- 2026-08-27 — `MapView is not defined` ReferenceError on the Home tab's "Live Map" subview. Root cause: `frontend/src/MainApp.jsx:1197` rendered `<MapView issues={issues} />` but no `MapView` symbol exists anywhere — the project migrated from a MapLibre prototype to `MapPage` (Leaflet + react-leaflet-cluster). The two other mount points (route `/map`, route `/demo-map`, in-dashboard `activePage === 'map'`) already use `MapPage`. Replaced the dead `<MapView>` with `<MapPage onPinOpen=… />` inside a fixed-height container (520 px, `position: relative`, `border-radius: 12`, `overflow: hidden`) so the `MapPage`'s `position: absolute; inset: 0` outer wrapper has a sized parent. `MapPage` fetches its own data via `api.get('/issues')` so no `issues` prop is needed (avoids duplicate fetch + inconsistent state); the existing pin-count header keeps reading `issues.length` from the dashboard's state so it matches the Explore feed. `onPinOpen` jumps to the Explore tab + opens the existing detail modal, identical behaviour to the other in-dashboard mount. `vite build` clean (117 modules, 499 kB bundle). Apple-mobile-web-app-capable deprecation left untouched per user instruction (single, non-crashing warning).
- 2026-08-26 — Two latent bugs surfaced on a fresh clone, both fixed. (1) **Parse error in `frontend/src/MainApp.jsx:1879:8`** — the `{activePage !== 'map' && (` conditional opened at line 982 had no matching `)}` to close it; the two-column block ended at line 1878 with `</div>`, and the FAB comment immediately followed. Vite's error pointed at the comment but the real fault was the missing close. Added `)}` between line 1878 and the FAB. (2) **Stale named-import in `frontend/src/App.jsx:8`** — `import { AdminDashboard } from './pages/AdminDashboard.jsx'` doesn't match the file's `export default function AdminDashboard`. Switched to a default import. Both fixes verified by `npx vite build` (clean, 117 modules, 499 kB bundle). Caught both by running the build after the `idb` install fixed the first blocker — the dev server's error overlay was hiding the second one. Lesson: when a fresh-clone popup mentions a parse/import error, run `vite build` after fixing it to flush out other latent issues the dev server may not surface.
- 2026-08-26 — Fresh clone tripped the Vite import-analysis error `[plugin:vite:import-analysis] Failed to resolve import "idb" from "src\lib\draftStore.js"`. Root cause: `idb ^8.0.3` was added to `frontend/package.json` in commit `5e6cf69` but `node_modules` was never installed and the lockfile had zero `idb` references. Fix: `cd frontend && npm install` (43 packages added, lockfile now records `idb`). No code or dep-list change — the dependency was already approved; only the install was missing. Surfacing as a one-line note so the next fresh-clone teammate doesn't burn time debugging it.
- 2026-08-22 — **Atlas migration executed end-to-end.** `jaagruk2027@gmail.com` accepted the Project Owner invite, new DB user `jaagruk2027` (scoped `readWrite@jaagruk`, dual-owned) live; old `gaurpratham52_db_user` retained as rollback lever until 2026-08-29. Full runbook below. Deviation from the original plan: skipped the `.env.test` smoke-test step (user asked to skip "non-main" steps) — caught by the live `curl` check instead, same result. Step 8 (revoke `gaurpratham52_db_user`) deferred to 2026-08-29 (7-day rollback window). Memory `jaagruk-team-context.md` — update the "Admin credentials" section + add a new "Atlas account" section noting the new admin email.
- 2026-08-22 — Filled in the Atlas migration runbook (full step-by-step under the parked item): invite new account as Project Owner, create new DB user `jaagruk2027`, smoke-test the new connection string with a `.env.test` before swapping, swap `MONGO_URI` + rotate `JWT_SECRET` in one shot, smoke-test live app, then revoke old account (with a 7-day rollback window). No code changes — `.env` swap only. Memory `jaagruk-team-context.md` — update the "Admin credentials" section + add a new "Atlas account" section noting the new admin email.
- 2026-08-22 — Two admin/infrastructure items parked. (1) Wrote `backend/scripts/resetAdmin.js` to rename the leftover `admin_pratham` Mongo user to `admin` and re-hash `ADMIN_PASSWORD=Jaagruk123` from `.env` — dry-run is safe, `--confirm` applies; run from an IP-whitelisted machine (this one is not). Root cause of the mismatch: `.env` was reverted on 2026-08-20 but the seeded admin in Atlas was never renamed, so login requires the old creds. Memory updated to flag this. (2) New parked item: Mongo Atlas account migration → `jaagruk2027@gmail.com`. Runbook not written yet; plan is invite new account, clone cluster, swap `MONGO_URI`, rotate `JWT_SECRET`, revoke old access.
- 2026-08-18 — File cleanup pass: ran Phase 3 ↔ Phase 4 clash audit. **F** (map route) marked shipped — captured under Phase 3.A's slice #1/#2 entries. **D** (AI-generated detection) absorbed into **L** as a secondary signal inside the same vision call — kept as an explanatory note, no standalone work. **C** reframed to operate on draft endpoints (Feature **K**) once K is GA. **A**'s EXIF branch softened to fall back on `Draft.capturedAt` for draft submissions. Reframed leftover slice-2 map items as the new **N. Map view — finishing work**. Added a single end-to-end build order (**K → C → A → I → E → L → M → B → N → H → G → J → refresh-token → forgot-password → search → service worker → digest → tests**) at the top of the Roadmap. Feature K's "hook into A + L" line is now explicit so every draft-submit hit runs the recency + language + AI validation chain before write. Removed redundant "Decision needed" boilerplate already captured in the new memory files.
- 2026-08-18 — Picked up Map slice #2. Installed `react-leaflet-cluster@2.1.0` + `leaflet.markercluster` (React-18-compatible; 4.x peer-deps React 19). Refactored `MapPage.jsx`: tile toggle (dark/light, localStorage-persisted), pop-in mount animation, locate-me with pulsing accuracy halo, `flyTo` + dashed active-pin ring, 32 px image-thumbnail pins with status ring (44 px when active), Snap-Map-style story card on click, `<MarkerClusterGroup>` for clustering, glass control cluster (locate-me + tile toggle), collapsible footer legend (persisted). Wired `onPinOpen` from `MainApp.jsx` so the story card's "Open details" jumps to the existing issue modal. Production build clean (117 modules, 499 kB). Shipped as commit `7632820` — Phase 3.2.0 Map slice #2.
- 2026-08-18 — Friend-sourced roadmap dropped in. Three new Phase 4 items: **K** Quick-capture / draft flow, **L** Smart content validation, **M** Department routing. Captured full context (admin creds `ADMIN/Jaagruk123`, post-pull `cp .env.example .env` shortcut, branch-per-feature workflow, team-meetings-over-text norm) in `jaagruk-team-context.md` and the draft-flow design in `jaagruk-quick-capture-draft-flow.md`.
- 2026-08-15 — Slice #1 status corrected; slice #2 promoted to `[~]` with full scope. Feature wishlist captured in `~/.claude/memory/jaagruk-map-features-wishlist.md`.
- 2026-08-13 — Phase 3.1.0 ship prep; slice #1 ships if map paints, slice #2 still parked.
- 2026-08-12 — Parked map-blank debugging session. Recorded feedback note `debug-by-evidence-not-guess`.
- 2026-08-08 — File created. Initial Phase 3 + Phase 4 backlog from `backend/README.md`.
