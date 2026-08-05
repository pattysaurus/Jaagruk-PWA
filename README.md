# Jaagruk (जागरूक) — Civic Issue Reporting PWA

Anonymous, mobile-first Progressive Web App for reporting Delhi civic issues (potholes, broken streetlights, garbage dumps, open sewers, etc.). Tagline: **"Vigilant & Resilient."**

Two-package monorepo:

- **`frontend/`** — React + Vite SPA with React Router, JWT-backed auth, citizen dashboard
- **`backend/`** — Node + Express + MongoDB + S3 API with role-based admin moderation

---

## Features

### 👥 Citizen (authenticated)
- **Sign up / sign in** with username + password (jwtwebtoken, 7-day sessions). Age bracket + Delhi locality collected at signup.
- **Report an issue** — 5-step wizard: photo → category → description/location → GPS lock → publish. Photos are EXIF-stripped on-device and uploaded to S3; location is `[lng, lat]` GeoJSON.
- **Explore feed** — browse, filter by category, search by text, upvote (one per user per issue).
- **Twitter escalation** — one-tap `intent/tweet` URL pre-tagged `@MCD_Delhi`.
- **Profile edit** — change username, bio, avatar (200x200 JPEG), and password (with current-password verification).

### 🛡️ Admin (role: `admin`)
Separate portal at `/admin`. Admins can:
- **Change issue status** — `Pending Verification` → `Escalated to Ministry` → `Resolved`
- **Flag AI-generated** images (manual toggle)
- **Delete issues** (with S3 image cleanup)
- **Ban / unban users** with a reason prompt; banned users get 403 on every authenticated request

### ⚙️ Operational
- Server-side `userWhoReported` is set from the JWT (never trusted from the client)
- Bcrypt password hashing (cost 10) + server-side username uniqueness
- Rate limiter (10 attempts / 15 min / IP) on `signup`, `login`, `change-password`
- Best-effort S3 orphan cleanup if Mongo writes fail
- GeoJSON location with 2dsphere index for future `$near` queries

---

## Tech stack

| Layer | Tool |
|---|---|
| Frontend | React 18, React Router 6, Vite 4 |
| Backend | Node 18+, Express 4, Mongoose 8 |
| Storage | MongoDB Atlas, AWS S3 (bucket-policy public read) |
| Auth | JWT (HS256), bcryptjs |
| Tools | Multer (uploads), helmet, cors, morgan, express-rate-limit |

---

## Project structure

```
.
├── frontend/
│   ├── src/
│   │   ├── App.jsx              # Router (4 routes + ConfirmDialog host)
│   │   ├── MainApp.jsx          # Authenticated citizen dashboard
│   │   ├── index.jsx            # Root + AuthProvider + BrowserRouter
│   │   ├── index.css            # Global reset
│   │   ├── lib/
│   │   │   ├── api.js           # Single fetch client (JWT inject, 401 auto-signout)
│   │   │   ├── auth.jsx         # AuthContext (useAuth hook)
│   │   │   └── confirm.jsx      # Global confirm() helper
│   │   ├── components/
│   │   │   ├── ProtectedRoute.jsx
│   │   │   └── ConfirmDialog.jsx
│   │   └── pages/
│   │       ├── LandingPage.jsx
│   │       ├── AuthPage.jsx
│   │       ├── AdminLoginPage.jsx
│   │       └── AdminDashboard.jsx
│   ├── public/
│   │   ├── index.html
│   │   └── manifest.json
│   ├── vite.config.js
│   └── package.json
├── backend/
│   ├── src/
│   │   ├── server.js                   # Express bootstrap
│   │   ├── config/db.js                # Mongoose connection
│   │   ├── models/{Issue,User,Vote}.js
│   │   ├── services/storageService.js  # S3 abstraction
│   │   ├── routes/{auth,issues,admin,health}.js
│   │   ├── middleware/{auth,rateLimit,upload,validateIssue,errorHandler}.js
│   │   └── utils/{jwt,logger}.js
│   ├── scripts/
│   │   ├── seedAdmin.js                # One-shot admin creation
│   │   └── migrateStatusField.js       # extra.status → top-level status
│   ├── .env.example
│   └── package.json
├── CLAUDE.md
└── README.md
```

---

## Quick start

### 1. Prerequisites
- Node.js 18+
- npm 9+
- A MongoDB Atlas cluster (free tier works)
- An AWS S3 bucket configured with the public-read policy in `backend/README.md`

### 2. Clone and install

```bash
git clone <repo-url>
cd Jaagruk
cd frontend && npm install && cd ..
cd backend && npm install && cd ..
```

### 3. Configure environment

```bash
# Frontend
cp frontend/.env.example frontend/.env
# Defaults to VITE_API_URL=http://localhost:5000/api — change if your backend runs elsewhere

# Backend
cp backend/.env.example backend/.env
# Fill in MONGO_URI, AWS_*, S3_*, JWT_SECRET, ADMIN_USERNAME, ADMIN_PASSWORD
```

### 4. Generate a JWT secret and seed the first admin

```bash
# Generate a 48-byte random secret
node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"
# Paste the output into backend/.env as JWT_SECRET=<hex>

# Seed your first admin (idempotent — safe to re-run)
cd backend
node scripts/seedAdmin.js
cd ..
```

### 5. Run both servers

Open two terminals:

```bash
# Terminal 1 — backend (http://localhost:5000)
cd backend
npm run dev

# Terminal 2 — frontend (http://localhost:3000)
cd frontend
npm run dev
```

The frontend opens automatically. Browse to `http://localhost:3000`, sign up, and you're in.

### 6. Admin portal

Visit `http://localhost:3000/admin` (or just `/admin/dashboard` if already logged in as admin). The admin login is the same endpoint as citizens — your role determines what you see.

To create more admins later, change `ADMIN_USERNAME`/`ADMIN_PASSWORD` in `backend/.env` and re-run `node scripts/seedAdmin.js`.

---

## Restarting both servers (after pulling updates)

The backend uses `node --watch`, so file changes in `backend/src/` auto-restart. **However**, sometimes the watch gets stuck or you have an old process from a previous session. Here's the canonical reset:

```powershell
# PowerShell — kill anything on the backend port
Get-NetTCPConnection -LocalPort 5000 | Select-Object -ExpandProperty OwningProcess | ForEach-Object { Stop-Process -Id $_ -Force }
```

Then in two terminals:

```bash
cd backend && npm run dev
cd frontend && npm run dev
```

If you see `EADDRINUSE` on startup, the old process on port 5000 is still running. The kill command above will clear it.

### Rate limit gotcha

The auth endpoints are rate-limited at **10 attempts per 15 min per IP**. Hitting it returns:

```json
{ "code": "rate_limited", "message": "Too many attempts. Please try again in a few minutes." }
```

Either wait 15 minutes or restart the backend — the limiter state is in-memory and clears on restart.

---

## API surface (full)

See `backend/README.md` for the complete table. Quick reference:

| Method | Path | Auth | Purpose |
|---|---|---|---|
| GET | `/api/health` | public | DB state + uptime |
| POST | `/api/auth/signup` | public | Create citizen |
| POST | `/api/auth/login` | public | Login (citizen or admin) |
| GET | `/api/auth/me` | bearer | Current user |
| PATCH | `/api/auth/me` | bearer | Update username / bio / avatar |
| POST | `/api/auth/change-password` | bearer | Change password (rate-limited) |
| POST | `/api/issues` | bearer | Create issue (multipart) |
| GET | `/api/issues` | public | List all issues |
| POST | `/api/issues/:id/upvote` | bearer | Upvote (one per user) |
| GET | `/api/admin/issues` | admin | List all issues |
| PATCH | `/api/admin/issues/:id/status` | admin | Change status |
| DELETE | `/api/admin/issues/:id` | admin | Delete + S3 cleanup |
| PATCH | `/api/admin/issues/:id/flags` | admin | Toggle AI flag |
| GET | `/api/admin/users` | admin | List users + stats |
| PATCH | `/api/admin/users/:id/ban` | admin | Ban / unban |

---

## Privacy & security notes

- **No PII collected.** Username is the only identifier; the old `localStorage`-stored `userPassword` is gone. Passwords are bcrypt-hashed server-side.
- **Image metadata is stripped** on-device before upload (Canvas re-encoding).
- **JWTs are stateless** — log out by deleting the token from `localStorage`.
- **Banned users** are blocked on login AND on every authenticated request, so an existing JWT can never outlive a ban.
- **CORS** is locked to `FRONTEND_ORIGIN` (default `http://localhost:3000`).
- **S3 objects** are public-read via bucket policy (NOT per-object ACL — AWS disables ACLs on new buckets by default).

---

## Roadmap

Phase 2 delivered auth + admin. Phase 3+ (none of these built yet):

- AI-generated image detection (currently a manual flag)
- Abusive language filter (Hindi + English)
- Geo map view (Snapchat-Snap-Map style)
- Forgot-password / email / refresh-token rotation
- Comment system
- Real-time updates (WebSocket / SSE)
- Full-text search beyond client-side substring matching
- Audit log for admin actions

---

## License

MIT — feel free to use for civic-engagement projects.

---

**Jaagruk** — *Vigilant & Resilient* 🔥
