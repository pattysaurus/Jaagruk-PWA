# Jaagruk Backend

REST API for the Jaagruk civic-engagement PWA.

## Stack

- Node.js + Express
- MongoDB Atlas (Mongoose)
- AWS S3 for image storage
- Multer for `multipart/form-data` uploads
- bcrypt for password hashing
- JWT (jsonwebtoken) for stateless sessions
- express-rate-limit for auth brute-force protection

## Setup

1. Copy env template and fill in values:
   ```bash
   cp .env.example .env
   ```
2. Install dependencies:
   ```bash
   npm install
   ```
3. **Generate a JWT secret and put it in `.env`**:
   ```bash
   node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"
   ```
4. **Seed your first admin account** (sets `ADMIN_USERNAME` / `ADMIN_PASSWORD` in `.env` first):
   ```bash
   node scripts/seedAdmin.js
   ```
5. Run in development:
   ```bash
   npm run dev
   ```
   Server listens on `http://localhost:5000` by default.

## Environment variables

| Var | Purpose |
|---|---|
| `PORT` | HTTP port (default 5000) |
| `FRONTEND_ORIGIN` | Allowed CORS origin (Vite dev URL) |
| `MONGO_URI` | MongoDB Atlas connection string |
| `AWS_REGION` | S3 bucket region |
| `AWS_ACCESS_KEY_ID` | IAM key with `s3:PutObject` + `s3:DeleteObject` |
| `AWS_SECRET_ACCESS_KEY` | Paired secret |
| `S3_BUCKET` | Bucket name |
| `S3_PUBLIC_BASE_URL` | Public read URL prefix for uploaded objects |
| `MAX_UPLOAD_MB` | Max image size in MB (default 5) |
| `JWT_SECRET` | **Required in production.** Random 48-byte hex string. Rotate to invalidate sessions. |
| `ADMIN_USERNAME` / `ADMIN_PASSWORD` | Read only by the seed script |
| `ADMIN_LOCALITY` / `ADMIN_AGE_BRACKET` | Optional seed defaults |

## API

| Method | Path | Auth | Description |
|---|---|---|---|
| GET | `/api/health` | public | Liveness + DB state |
| POST | `/api/auth/signup` | public (rate-limited) | Create citizen `{ username, password, ageBracket, locality }` → `{ token, user }` |
| POST | `/api/auth/login` | public (rate-limited) | Login (citizens + admins) `{ username, password }` → `{ token, user }` |
| GET | `/api/auth/me` | bearer | Current user from JWT |
| PATCH | `/api/auth/me` | bearer | Update own profile `{ username?, bio?, avatar? }`. `avatar: null` clears it. Username uniqueness re-checked. |
| POST | `/api/auth/change-password` | bearer (rate-limited) | Change own password `{ currentPassword, newPassword }` → 204 |
| POST | `/api/issues` | bearer | Create issue (`multipart/form-data`: `image`, `title`, `description`, `lat`, `lng`, `category`, `address`, `locality`) |
| GET | `/api/issues` | public | List all issues, newest first |
| POST | `/api/issues/:id/upvote` | bearer | Upvote; dedup by `userId` |
| GET | `/api/admin/issues` | admin | List all issues (admin view, same shape as public) |
| PATCH | `/api/admin/issues/:id/status` | admin | Body: `{ status: 'Pending Verification' \| 'Escalated to Ministry' \| 'Resolved' }` |
| DELETE | `/api/admin/issues/:id` | admin | Hard delete; best-effort S3 cleanup |
| PATCH | `/api/admin/issues/:id/flags` | admin | Body: `{ aiGenerated: boolean }` |
| GET | `/api/admin/users` | admin | List users with `issueCount` + `totalUpvotesReceived` |
| PATCH | `/api/admin/users/:id/ban` | admin | Body: `{ banned: boolean, reason?: string }`. Cannot ban admins (422). |

Send the JWT as `Authorization: Bearer <token>`. Errors use `{ code, message }`.

Banned users get `403 { code: "account_banned" }` on every authenticated request — both on login and on the bearer-token middleware.

### Rate limiting

Three endpoints share a single rate limiter (`loginLimiter`, 10 attempts / 15 min / IP):

- `POST /api/auth/signup`
- `POST /api/auth/login`
- `POST /api/auth/change-password`

When the limit is hit, the server returns `429 { code: "rate_limited", message: "Too many attempts. Please try again in a few minutes." }`. The limiter is in-memory, so it clears on backend restart.

### Restarting the backend

The dev script uses `node --watch`, so changes in `src/` auto-restart. If the watcher gets stuck or you have a stale process on port 5000:

```powershell
# PowerShell — kill anything on port 5000
Get-NetTCPConnection -LocalPort 5000 | Select-Object -ExpandProperty OwningProcess | ForEach-Object { Stop-Process -Id $_ -Force }

# Then restart
npm run dev
```

On Linux/macOS:
```bash
lsof -ti:5000 | xargs kill -9
npm run dev
```

## Creating your first admin

1. Set `ADMIN_USERNAME` (e.g. `admin_pratham`), `ADMIN_PASSWORD` (8+ chars), and `JWT_SECRET` in `.env`.
2. `node scripts/seedAdmin.js` — idempotent; safe to re-run.
3. Sign in via `POST /api/auth/login` (admin login uses the same endpoint as citizens).
4. To make more admins later, set a new `ADMIN_USERNAME` and re-run the script.

Admins are not created automatically at server startup — there is no default admin password in code.

## Project layout

```
backend/
├── src/
│   ├── server.js              # Express bootstrap
│   ├── config/db.js           # Mongoose connection
│   ├── models/                # Issue, Vote, User
│   ├── services/              # S3 storage abstraction
│   ├── routes/                # auth, issues, admin, health
│   ├── middleware/            # upload, validation, auth, rate-limit, error handler
│   └── utils/                 # logger, jwt
├── scripts/
│   ├── seedAdmin.js           # One-shot admin creation
│   └── migrateStatusField.js  # One-shot migration: extra.status → top-level status
├── .env.example
├── package.json
└── README.md
```

## Phase 2+ (queued, not implemented yet)

- Real AI-generated image detection (currently manual flag only)
- Abusive language filter (Hindi + English)
- Geo map view (Snapchat-Snap-Map style)
- Forgot-password flow (no email channel yet)
- Refresh-token rotation
- Audit log ("admin X banned user Y at time Z")
- Bulk moderation actions
- Soft-delete with restore window

## S3 bucket policy

New AWS buckets have ACLs disabled by default. The backend does NOT set `ACL: 'public-read'` per object. Instead, attach this bucket policy (replace `jaagruk-images` with your bucket name and your account ID) so uploaded objects are publicly readable:

```json
{
  "Version": "2012-10-17",
  "Statement": [
    {
      "Sid": "PublicReadGetObject",
      "Effect": "Allow",
      "Principal": "*",
      "Action": "s3:GetObject",
      "Resource": "arn:aws:s3:::jaagruk-images/*"
    }
  ]
}
```

Also turn off "Block all public access" in the bucket permissions, or this policy will be ignored.

## Production checklist

- [ ] `JWT_SECRET` is set (server refuses to boot without it when `NODE_ENV=production`)
- [ ] `FRONTEND_ORIGIN` points to the deployed frontend (not localhost)
- [ ] `MONGO_URI` uses the Atlas production cluster with a least-privilege user
- [ ] AWS credentials belong to an IAM user with only `s3:PutObject` + `s3:DeleteObject` on the bucket
- [ ] HTTPS termination is handled by the hosting platform (Render, Railway, Fly, etc.)
