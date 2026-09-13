# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

> **Required reading:** Before doing anything in this repo, read [`FUTURE_PLANS.md`](./FUTURE_PLANS.md) so you know what's planned, in progress, or parked. **You must update it** when work in this session changes a planned item's status (started, completed, deferred, dropped) or surfaces a new idea/concern/risk. One line in the change log, flip the status tag, done. This file is the single source of truth for intent — don't duplicate its content elsewhere.

## Project: Jaagruk (जागरूक) — Civic Issue Reporting PWA

Anonymous, mobile-first Progressive Web App for reporting Delhi civic issues (potholes, broken streetlights, garbage dumps, open sewers, etc.). Tagline: **"Vigilant & Resilient."**

Two-package monorepo: `frontend/` (React + Vite) and `backend/` (Express + MongoDB + S3).

---

## Common Commands

### Frontend (`frontend/`)

```bash
npm install          # install deps
npm run dev          # vite dev server on http://localhost:3000
npm run build        # production build → dist/
npm run preview      # preview production build
npm run lint         # eslint src --ext js,jsx   # (no .eslintrc in repo yet)
```

### Backend (`backend/`)

```bash
npm install
npm run dev          # node --watch src/server.js on http://localhost:5000
npm start            # production start
npm run lint         # eslint src --ext js       # (eslint not installed locally)
node scripts/seedAdmin.js           # one-shot admin creation from .env
node scripts/migrateStatusField.js  # run once after deploying Phase 2 if you have legacy issues
```

### First-time setup

1. Copy `frontend/.env.example` → `frontend/.env` (sets `VITE_API_URL`)
2. Copy `backend/.env.example` → `backend/.env` (Mongo URI, AWS keys, S3 bucket, JWT_SECRET, ADMIN_USERNAME, ADMIN_PASSWORD)
3. Generate `JWT_SECRET`: `node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"`
4. Seed the first admin: `node scripts/seedAdmin.js` (idempotent)
5. See `backend/README.md` for the required S3 bucket policy (public-read via bucket policy, not per-object ACL — AWS disables ACLs on new buckets by default)

### Running both together

Two terminals: `cd backend && npm run dev` then `cd frontend && npm run dev`. The frontend's `VITE_API_URL` defaults to `http://localhost:5000/api`.

### Restarting after a stale process

If the backend fails with `EADDRINUSE`, kill the stale Node process on port 5000:

```powershell
# PowerShell
Get-NetTCPConnection -LocalPort 5000 | Select-Object -ExpandProperty OwningProcess | ForEach-Object { Stop-Process -Id $_ -Force }
```

```bash
# Bash / Linux
lsof -ti:5000 | xargs kill -9
```

**There are currently no tests.** Lint commands are wired but no ESLint config or test runner is committed. Don't add a test runner without confirming the user wants it.

---

## Architecture

### Data flow

```
[React :3000]  ──HTTP──>  [Express :5000]  ──>  [MongoDB Atlas]
   │ JWT                        │
   │                            ├──>  [AWS S3] (issue images)
   │                            └──>  bcrypt verification
   │
   └──localStorage for: jaagruk_token (JWT), activePage, activeTab
```

### Frontend (`frontend/src/`)

Split into pages + shared components + a single auth-aware dashboard. All UI uses inline styles; there is no CSS framework.

```
frontend/src/
├── App.jsx              # Router (4 routes + global ConfirmDialog host)
├── MainApp.jsx          # Authenticated citizen dashboard (explore / report / news / about / profile)
├── index.jsx            # Root: ReactDOM + AuthProvider + BrowserRouter
├── index.css            # Global reset
├── lib/
│   ├── api.js           # Single fetch client; JWT inject; 401 auto-signout
│   ├── auth.jsx         # AuthContext (useAuth hook) + refreshUser
│   └── confirm.jsx      # Global confirm() helper backed by ConfirmDialog
├── components/
│   ├── ProtectedRoute.jsx   # Route guard (optionally requireAdmin)
│   └── ConfirmDialog.jsx    # Modal host (danger/warning/info + optional reason)
└── pages/
    ├── LandingPage.jsx       # Marketing splash → /auth
    ├── AuthPage.jsx          # Sign Up / Sign In tabs (citizens)
    ├── AdminLoginPage.jsx    # Amber-accented admin portal; rejects non-admin
    └── AdminDashboard.jsx    # Issues / Users / Banned tabs (search, status, ban, delete)
```

**Routes** (see `App.jsx`):
- `/` → `LandingPage` (bounces to `/app` if logged in)
- `/auth` → `AuthPage` (bounces to `/app` if logged in)
- `/admin` → `AdminLoginPage`
- `/admin/dashboard` → `AdminDashboard` (requires `requireAdmin`)
- `/app/*` → `MainApp` (requires any logged-in user)
- `*` → redirect to `/`

**Key frontend helpers in `MainApp.jsx`:**
- `normalizeIssue(raw)` — adapts Mongo docs to the JSX shape; reads category/address/locality/userWhoReported from `extra`, status from top-level (with fallback to `extra.status` for legacy data).
- `deriveTitle(description)` — backend requires a title; frontend derives it from the description (first 80 chars).
- `handleImageUpload` — canvas-based compression: 800px max width, JPEG 70%.
- `handleGPSLock` — geolocation with Delhi fallback (28.6139, 77.2090).
- `handleUpvote` — optimistic UI bump + rollback on server 409.
- `handleEscalateToX` — opens Twitter `intent/tweet` URL pre-tagging `@MCD_Delhi`.
- `handleSaveProfile` — Edit Civic Profile form: optional password change → PATCH /me with only changed fields → `refreshUser()`. Inline status banner, disabled-while-submitting button.

**State**
- `useAuth()` returns `{ user, loading, isAdmin, login, signup, logout, refreshUser }`. All auth state lives in this context. Don't re-introduce `localStorage`-based auth.
- `activePage` / `activeTab` for the dashboard's view state still live in `localStorage` so a refresh doesn't bounce the user back to Home.
- The `jaagruk_token` key in `localStorage` holds the JWT. The api client reads it on every request and clears it on 401.

**Image pipeline:** file → FileReader → Image → canvas (800px, JPEG 70%) → dataURL preview. On submit, the dataURL is converted back to a Blob and POSTed as multipart/form-data so multer accepts it. Avatar uploads use a 200x200 square crop at JPEG 75%.

### Backend (`backend/src/`)

```
backend/src/
├── server.js              # Express bootstrap, helmet, CORS, morgan
├── config/db.js           # Mongoose connection (strictQuery, serverSelectionTimeoutMS: 10s)
├── models/
│   ├── Issue.js           # title/desc/imageUrl/imageKey/location(GeoJSON)/votes/flags/status/extra/pendingResolution/archived
│   ├── User.js            # username/passwordHash/role/ageBracket/locality/bio/avatar/banState
│   └── Vote.js            # issueId + userId, unique compound index
├── services/
│   ├── storageService.js   # S3 abstraction (PutObject/DeleteObject, public URL builder)
│   └── jobProcessor.js     # Background tasks: draft expiry, auto-archive, auto-decay
├── routes/
│   ├── health.js          # GET /api/health
│   ├── auth.js            # signup / login / me / PATCH me / change-password
│   ├── issues.js          # POST/GET /api/issues, POST /api/issues/:id/upvote, POST /api/issues/:id/resolve-request
│   └── admin.js           # admin-only moderation endpoints
├── middleware/
│   ├── auth.js            # requireAuth, requireAdmin
│   ├── rateLimit.js       # loginLimiter (10 / 15min / IP)
│   ├── upload.js          # multer memoryStorage, 5MB default, MIME whitelist
│   ├── validateIssue.js   # title/desc/lat/lng validation, whitelists `extra` keys
│   └── errorHandler.js    # central error → JSON mapper (Multer/Mongoose/11000/AWS)
├── utils/
│   ├── jwt.js             # signToken / verifyToken / extractBearer
│   └── logger.js          # tagged [jaagruk] console wrapper
└── scripts/
    ├── seedAdmin.js           # one-shot: ADMIN_USERNAME/PASSWORD/.env → admin user
    └── migrateStatusField.js  # one-shot: extra.status → top-level status
```

**Critical model details:**

- `Issue.location` is GeoJSON Point in `[lng, lat]` order (Mongo convention). The Issue schema has a 2dsphere index for future `$near` queries. Use `Issue.buildLocation(lat, lng)` to construct it safely.
- `Issue.status` is a top-level indexed enum (`Pending Verification` / `Escalated to Ministry` / `Resolved`). For legacy docs that still have `extra.status`, the `toApi()` shaper keeps reading `extra.status` as a fallback. Run `scripts/migrateStatusField.js` once after deploying Phase 2 if you're upgrading from Phase 1.
- `Issue.extra` is `Schema.Types.Mixed` — a free-form bag for frontend-only fields (category, address, locality, userWhoReported). The validator middleware whitelists which keys it accepts. `status` is NOT in `extra` anymore.
- `Issue.userId` is required and indexed; upvotes dedupe by `userId`, not by IP/UA hash.
- `Issue.deletedAt` and `Issue.deletedBy` are used for soft-deletion; items are permanently removed by a background job in `jobProcessor.js` after 30 days.
- `User.passwordHash` has `select: false` — opt in with `.select('+passwordHash')` only when comparing.
- `User.isBanned` is checked at login AND in `requireAuth`, so a JWT can't outlive a ban.
- `User.buildPublic(user)` strips `passwordHash` and `bannedBy` (internal audit detail). Use it on every response that ships a user.
- Orphan cleanup: if S3 upload succeeds but Mongo write fails, the route handler best-effort deletes the S3 object to avoid leaking storage.

**Auth model:**
- JWT (HS256), 7-day TTL. Embeds `{ sub, username, role }` — username can change, role CAN too (admin demote), so `requireAuth` re-fetches the full user from Mongo on every request to make `req.user` always current.
- Banned users get `403 { code: "account_banned" }` — distinct from `401 auth_required` because they ARE authenticated.
- Admin endpoints stack `requireAuth` THEN `requireAdmin`. Don't collapse into one middleware — admin-only endpoints still need to know which user is calling.

**API surface (Phase 2):**
- `GET /api/health` → `{ status, uptime, db.state, timestamp }`
- `POST /api/auth/signup` → `{ username, password, ageBracket, locality }` → `{ token, user }`
- `POST /api/auth/login` → `{ username, password }` → `{ token, user }` (works for both citizens and admins)
- `GET /api/auth/me` → `{ user }`
- `PATCH /api/auth/me` → `{ username?, bio?, avatar? }` → `{ user }`. `avatar: null` clears. Re-checks username uniqueness.
- `POST /api/auth/change-password` → `{ currentPassword, newPassword }` → 204. Rate-limited.
- `POST /api/issues` → multipart (auth required): `image`, `title`, `description`, `lat`, `lng`, plus whitelisted `extra` fields. Server sets `userId` + `extra.userWhoReported` from the JWT.
- `GET /api/issues` → array, newest first (public)
- `POST /api/issues/:id/upvote` → 409 on duplicate (auth required), returns `{ id, votes }`
- Admin (all require `requireAdmin`): `GET /api/admin/issues`, `PATCH /api/admin/issues/:id/status`, `DELETE /api/admin/issues/:id`, `PATCH /api/admin/issues/:id/flags`, `GET /api/admin/users`, `PATCH /api/admin/users/:id/ban`

### Storage pattern (S3)

The backend relies on **bucket-policy-based public read**, not per-object ACL. New AWS buckets have ACLs disabled, so `uploadImage()` does NOT pass `ACL: 'public-read'`. Configure the bucket with the JSON policy documented in `backend/README.md` and turn off "Block all public access". Keys are `issues/<uuid>.<ext>`.

The `storageService` interface (`uploadImage`, `deleteImage`, `publicUrl`) is the seam for swapping providers later (Supabase Storage, Cloudflare R2, etc.) without touching routes.

### Integration contract

The frontend expects the backend to return issues shaped by `toApi()` in `routes/issues.js`:
```
{ id, userId, title, description, image, imageKey, location:{lat,lng}, votes, status, createdAt, flags, extra }
```

`normalizeIssue()` on the frontend reads from this shape and stuffs `extra.*` into the top-level fields the JSX uses. `status` is top-level (post-Phase 2.2) with `extra.status` kept as a fallback for legacy data.

For user objects, both backend routes use `User.buildPublic(user)`:
```
{ id, username, role, ageBracket, locality, bio, avatar, isBanned, bannedAt, bannedReason, createdAt }
```
Strip `passwordHash` and `bannedBy` always. `userId` on an issue is the source of truth for "who filed this" — not `extra.userWhoReported` (which is a denormalized display string).

---

## Design conventions

- **Frontend theme:** dark `#0b0f19` background, `#f43f5e` (rose-red) primary accent, `#fb7185` gradient pair, `#10b981` (emerald) for success, `#f59e0b` (amber) for warnings, `#38bdf8` (sky) for links.
- **Backend logging:** always prefix non-HTTP logs with `[jaagruk]`. Morgan handles HTTP logs in `combined` (prod) / `dev` (dev).
- **No emojis in code comments** unless describing UI strings.
- **No new dependencies without checking** — the backend stack is deliberately lean: express, mongoose, multer, helmet, cors, morgan, dotenv, @aws-sdk/client-s3, bcrypt, jsonwebtoken, express-rate-limit. The frontend stack is react, react-dom, react-router-dom, vite. Don't add to either without asking.

---

## Known constraints / Phase 3+ (explicitly NOT built yet)

Phase 2 (auth + admin) is now done. From `backend/README.md`:

- AI-generated image detection (currently a manual flag toggle only)
- Abusive language filter (Hindi + English)
- Geo map view (Snapchat-Snap-Map style)
- Forgot-password / email / refresh-token rotation
- Search beyond client-side substring matching
- Audit log for admin actions
- Soft-delete with restore window

The `Issue.flags` object (`aiGenerated`, `nsfw`) is pre-wired in the schema for the moderation work.

---

## Environment variables

**Frontend** (`frontend/.env`):
- `VITE_API_URL` — defaults to `http://localhost:5000/api`

**Backend** (`backend/.env`):
- `PORT` (default 5000), `NODE_ENV`, `FRONTEND_ORIGIN`
- `MONGO_URI` — MongoDB Atlas connection string
- `AWS_REGION`, `AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY`
- `S3_BUCKET`, `S3_PUBLIC_BASE_URL`
- `MAX_UPLOAD_MB` (default 5)
- `JWT_SECRET` — **required in production**, optional in dev. Generate with `node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"`. Rotate to invalidate every active session.
- `ADMIN_USERNAME`, `ADMIN_PASSWORD` — read only by `scripts/seedAdmin.js`. Set them once and re-run the script to create the first admin.
- `ADMIN_LOCALITY`, `ADMIN_AGE_BRACKET` — optional seed defaults for the admin user.

`.env` files are gitignored — never commit them. `.env.example` templates are committed for both packages.

---

## PWA notes

`frontend/public/manifest.json` declares the app as standalone, portrait-primary, with a "Report Issue" shortcut. Icons are inline SVG data URLs. No service worker is registered yet — offline support is in the roadmap.
