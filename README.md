# Jaagruk (जागरूक) — Civic Issue Reporting PWA
## Final Release Version

Anonymous, mobile-first Progressive Web App for reporting Delhi civic issues (potholes, broken streetlights, garbage dumps, open sewers, etc.). Tagline: **"Vigilant & Resilient."**

Two-package monorepo:
- **`frontend/`** — React + Vite PWA with a high-performance App Shell, offline-first capture, and civic intelligence dashboard.
- **`backend/`** — Node + Express + MongoDB + S3 API with AI-powered moderation and real-time event streaming.

---

## Core Features

### 👥 Citizen Experience
- **Secure Auth**: JWT-backed authentication with 1-hour access tokens and secure refresh-token rotation. Includes a full "Forgot Password" flow via Resend.
- **Resilient Reporting**: A 5-step capture wizard. Supports **Offline Mode**: captures photos and GPS locally via IndexedDB and syncs automatically when connection is restored.
- **Intelligence Feed**: 
  - **Explore**: Browse and search grievances using a hybrid Text + Regex engine for partial matches.
  - **Live Map**: Leaflet-based map with clustering, "Report from here" logic, and Delhi NCR bounding.
  - **Daily Digest**: A newspaper-style macro-view of civic health, surfacing trending hotspots and departmental performance.
- **Engagement**: Upvote issues to drive priority and participate in threaded community discussions.
- **Direct Action**: One-tap escalation to @MCD_Delhi via Twitter.

### 🛡️ Admin Moderation
- **AI Pipeline**: Automated relevance and NSFW detection, with smart category auto-correction.
- **Audit Trail**: Full logging of all admin actions (bans, deletions, status changes).
- **Life-cycle Management**: 
  - Soft-deletion with a 30-day restore window.
  - Resolution management: "Pending Resolution" requests from citizens.
  - User management: Role-based access and permanent banning.

### ⚙️ Technical Foundation
- **Real-time**: Server-Sent Events (SSE) for instant notifications of new reports and status updates.
- **Storage**: AWS S3 for evidence images with strict metadata stripping for privacy.
- **Security**: Bcrypt hashing, strict rate-limiting, and helmet security headers.
- **Quality**: Full ESLint configuration, unit tests for core logic (Jest/Vitest), and E2E flow verification (Playwright).

---

## Tech Stack

| Layer | Tool |
|---|---|
| Frontend | React 18, React Router 6, Vite, Workbox (PWA) |
| Backend | Node 18+, Express 4, Mongoose 8 |
| Storage | MongoDB Atlas (2dsphere indexed), AWS S3 |
| Auth | JWT (HS256), bcryptjs, Resend (Email) |
| AI/Moderation | Claude Vision API |
| Quality | Jest, Vitest, Playwright, ESLint, Prettier |

---

## Project Structure
```
.
├── frontend/
│   ├── src/
│   │   ├── App.jsx              # Router & Global State
│   │   ├── MainApp.jsx          # Citizen Dashboard & Feed
│   │   ├── pages/              # Landing, Auth, Admin, Digest, Map, Profile
│   │   ├── lib/                # api.js, auth.jsx, offlineQueue.js, draftStore.js
│   │   └── components/         # ProtectedRoute, ConfirmDialog, CaptureCamera
│   └── public/                 # manifest.json, offline.html
├── backend/
│   ├── src/
│   │   ├── server.js            # Express Bootstrap & SSE
│   │   ├── models/             # Issue, User, Vote, Comment, AuditEvent
│   │   ├── routes/             # auth, issues, admin, health
│   │   ├── services/           # storageService, emailService, aiValidation
│   │   └── middleware/         # auth, rateLimit, upload, validateIssue
│   └── scripts/                # seedAdmin.js, migrateStatusField.js
├── .eslintrc.json              # Unified monorepo linting
└── README.md
```

---

## Quick Start

### 1. Configuration
Copy `.env.example` to `.env` in both `/frontend` and `/backend`. 
Required: `MONGO_URI`, `AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY`, `S3_BUCKET`, `JWT_SECRET`, `RESEND_API_KEY`.

### 2. Setup & Launch
```bash
# Install dependencies
cd frontend && npm install && cd ..
cd backend && npm install && cd ..

# Seed first admin
cd backend && node scripts/seedAdmin.js && cd ..

# Run (two terminals)
cd backend && npm run dev
cd frontend && npm run dev
```

---

## Privacy & Security
- **Zero PII**: No emails or phone numbers are stored.
- **Privacy First**: Image metadata is stripped on-device before upload.
- **Safe-Access**: Banned users are blocked at the middleware level for all authenticated routes.

**Jaagruk** — *Vigilant & Resilient* 🔥
