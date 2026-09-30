# CLAUDE.md (Final Release)

This file provides the final architectural guidance for the Jaagruk project.

## Project: Jaagruk (जागरूक) — Civic Issue Reporting PWA
Anonymous, mobile-first Progressive Web App for reporting Delhi civic issues.

### Tech Stack
- **Frontend**: React 18, Vite, React Router 6, Workbox (PWA).
- **Backend**: Node 18, Express, MongoDB Atlas, AWS S3.
- **Quality**: Jest (Backend), Vitest (Frontend), Playwright (E2E), ESLint, Prettier.

---

## Core Architecture

### Data Flow
`[React :3000] <-> [Express :5000] <-> [MongoDB Atlas]`
`[React :3000] <-> [SSE Stream] <-> [Express :5000]`
`[React :3000] -> [AWS S3]`

### Critical Patterns
- **Offline-First**: Capture flow uses IndexedDB (`offlineQueue.js`) to store reports when offline, syncing them via a Background Sync event.
- **AI Moderation**: Every submitted issue passes through a vision pipeline (Claude Vision) for relevance and category validation.
- **Auth**: JWT (HS256) with 1-hour TTL and HttpOnly cookie-based refresh token rotation.

### Key Endpoints
- `POST /api/issues`: Multipart upload for reporting.
- `GET /api/issues/digest`: Aggregated macro-view of city health.
- `GET /api/stream`: SSE endpoint for real-time updates.

---

## Maintenance Commands

### Frontend
- `npm run dev`: Start Vite server.
- `npm run build`: Production build.
- `npm run lint`: Quality check.

### Backend
- `npm run dev`: Start server with watch mode.
- `npm test`: Run Jest suites.
- `node scripts/seedAdmin.js`: Create/Update first admin.

### Global
- `npm run lint`: Run unified ESLint across monorepo.

---

## Security Baseline
- **Bcrypt**: Password cost 10.
- **Helmet**: Security headers enabled.
- **Rate Limiting**: 10 attempts / 15 min per IP on auth endpoints.
- **S3 Policy**: Bucket-policy public read (no per-object ACLs).
