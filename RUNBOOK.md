# Jaagruk — Local Runbook

A copy-paste recipe for booting the whole stack on your own laptop, every time, in the right order. Plus the fixes for the four things that actually go wrong.

> Everything below assumes the project lives at `C:\PRATHAM\College\MINOR PROJECT\code\Jaagruk` and uses Git Bash. PowerShell commands are noted where they differ.

---

## 0. Prerequisites (one-time per machine)

| Tool   | Why                                | Check                                |
|--------|------------------------------------|--------------------------------------|
| Node   | Runs Vite + Express                | `node --version`  → should print v18+ |
| npm    | Comes with Node                    | `npm --version`                      |
| Git    | You're already using it            | `git --version`                      |

That's it. No Mongo, no Docker, no AWS CLI needed locally — both point at Atlas/S3 in the cloud via `.env`.

---

## 1. One-time setup (only the first time, or after a fresh clone)

```bash
# From the repo root
cd "C:/PRATHAM/College/MINOR PROJECT/code/Jaagruk"

# Backend
cd backend
cp .env.example .env          # then fill in MONGO_URI, AWS keys, S3_BUCKET, JWT_SECRET, ADMIN_USERNAME, ADMIN_PASSWORD
npm install
cd ..

# Frontend
cd frontend
cp .env.example .env          # VITE_API_URL=http://localhost:5000/api (default is fine)
npm install
cd ..
```

> **JWT secret:** if `.env` doesn't have one yet, generate it with
> `node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"` and paste the output into `JWT_SECRET=` in `backend/.env`.

> **First admin:** after backend deps are installed, run
> `cd backend && node scripts/seedAdmin.js`. Idempotent — safe to re-run.

---

## 2. Daily boot (the normal path)

You need **two terminals**. Run them in order.

### Terminal A — Backend

```bash
cd "C:/PRATHAM/College/MINOR PROJECT/code/Jaagruk/backend"
npm run dev
```

Wait until you see both lines:

```
[jaagruk] mongo connected
[jaagruk] listening on http://localhost:5000
```

If you don't see both, jump to **Troubleshooting → A1** below.

### Terminal B — Frontend

```bash
cd "C:/PRATHAM/College/MINOR PROJECT/code/Jaagruk/frontend"
npm run dev
```

Wait until you see:

```
VITE v4.x.x  ready in xxx ms
➜  Local:   http://localhost:3000/
```

### Open it

Browser → **http://localhost:3000**

The landing page links to `/auth` for sign-up / sign-in, and `/admin` for the admin portal.

---

## 2.1 Daily boot (the Docker path) — RECOMMENDED

If you have Docker Desktop installed, this is the fastest way to launch everything without needing multiple terminals.

```bash
# From the repo root
docker-compose up -d
```

**To rebuild after code changes:**
```bash
docker-compose up --build -d
```

**Check it's running:**
- Browser → **http://localhost:3000**
- Docker Desktop $\rightarrow$ Look for `jaagruk-frontend` and `jaagruk-backend` (Green ticks).

---

---

## 3. Shutdown (so ports aren't stuck tomorrow)

In each terminal: `Ctrl+C`.

If you closed a terminal without stopping the process, the port stays held. See **A2** to kill it.

---

## 4. Troubleshooting

### D1. Docker — "Failed to fetch" / Backend not responding
Cause: The backend container has crashed.
Fix:
1. Check logs: `docker-compose logs --tail=50 backend`
2. Common cause: `bcrypt` binary mismatch.
   - **Fix:** Ensure `backend/.dockerignore` exists (contains `node_modules`) and you are using `bcryptjs` instead of `bcrypt` in `package.json`.
   - **Apply fix:** `docker-compose up --build -d`

### D2. Docker — "Unknown command: run dev"
Cause: Typo in `Dockerfile` CMD array.
Fix: Ensure `CMD ["npm", "run", "dev"]` is used (with commas and quotes for each word).

### D3. Docker — Port already in use
Cause: A non-Docker process is holding port 3000 or 5000.
Fix: Use the PowerShell/Bash kill commands listed in **A2** and **A3**.

---

### A1. Backend won't start — "Mongo connection error" / hangs on mongo connect

Cause: your current public IP isn't allow-listed in MongoDB Atlas.

Fix (≈30 seconds):

1. Open https://cloud.mongodb.com/v2#/security/network/accessList
2. Click **+ Add IP Address** (top right).
3. Click **Add Current IP Address** (or paste your IP with `/32`).
4. Click **Confirm**. Atlas takes ~30 s to propagate.

Then `Ctrl+C` in Terminal A and re-run `npm run dev`.

> **Find your IP if pasting manually:**
> - Bash: `curl -s https://api.ipify.org`
> - PowerShell: `(Invoke-WebRequest -UseBasicParsing https://api.ipify.org).Content`
> - Browser: just Google "what is my IP".

---

### A2. Backend won't start — `EADDRINUSE: address already in use :::5000`

Cause: a previous backend process is still holding port 5000.

**Bash / Git Bash:**
```bash
# First, try the friendly way
lsof -ti:5000 | xargs kill -9
# If lsof isn't installed (Windows Git Bash often isn't), fall back to netstat:
netstat -ano | grep ":5000" | grep LISTENING
# → note the PID (last column), then:
taskkill /F /PID <pid>
```

**PowerShell:**
```powershell
Get-NetTCPConnection -LocalPort 5000 |
  Select-Object -ExpandProperty OwningProcess |
  ForEach-Object { Stop-Process -Id $_ -Force }
```

Then `npm run dev` again.

---

### A3. Frontend won't start — `EADDRINUSE :::3000`

Same idea, different port:

**Bash:**
```bash
netstat -ano | grep ":3000" | grep LISTENING
taskkill /F /PID <pid>
```

**PowerShell:**
```powershell
Get-NetTCPConnection -LocalPort 3000 |
  Select-Object -ExpandProperty OwningProcess |
  ForEach-Object { Stop-Process -Id $_ -Force }
```

---

### B1. Frontend loads but login fails / "Network Error"

The frontend can't reach the backend. Check, in order:

1. **Is the backend still running?** Look at Terminal A — `[jaagruk] listening on http://localhost:5000` should still be there.
2. **Does `curl http://localhost:5000/api/health` return JSON?** It should print `{"status":"ok","db":{"state":"connected"},...}`. If it prints nothing or hangs → backend is dead, restart Terminal A.
3. **Is `frontend/.env` correct?** It should contain exactly:
   ```
   VITE_API_URL=http://localhost:5000/api
   ```
   Vite reads `.env` only on startup — if you changed it, `Ctrl+C` in Terminal B and re-run `npm run dev`.

---

### B2. Sign-up succeeds but the page never logs you in

Almost always means Mongo rejected the write. Open the browser **DevTools → Network** tab, look at the `/api/auth/signup` response — the backend returns a structured JSON error. Paste that error and I can decode it.

Common cases:
- **Username already taken** → backend returns 409. Try a different username.
- **Validation failed** (missing username/password, weak password, etc.) → backend returns 400 with a `details` array.

---

### C1. Image uploads fail / 500 on reporting an issue

The backend uploads to S3. If the upload fails:

1. Confirm `backend/.env` has `AWS_REGION`, `AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY`, `S3_BUCKET`, `S3_PUBLIC_BASE_URL` filled in.
2. Confirm the S3 bucket has **"Block all public access" turned OFF** and a bucket policy allowing public read on `issues/*`. Full policy JSON is in `backend/README.md`.
3. Look at Terminal A — there's usually a stack trace right after the failed request.

---

### C2. Admin login fails even with the right password

Two possibilities:

1. **The admin user was never seeded.** Run `cd backend && node scripts/seedAdmin.js`. It reads `ADMIN_USERNAME` / `ADMIN_PASSWORD` from `.env`, creates the user if missing, and is safe to re-run.
2. **You're hitting `/auth` instead of `/admin.** Admins must sign in at **http://localhost:3000/admin** — the amber-themed page. `/auth` rejects admin accounts by design (citizen-only flow).

---

### D1. Lint / "npm run lint" does nothing

Known and documented in `CLAUDE.md`: ESLint is wired in `package.json` but no config is committed. Don't worry about it — `npm run lint` is a no-op until we add an `.eslintrc`.

---

### D2. "How do I run the migrate script?" / leftover Phase 1 data

```bash
cd "C:/PRATHAM/College/MINOR PROJECT/code/Jaagruk/backend"
node scripts/migrateStatusField.js
```

One-shot. Only matters if you have legacy issues with `status` inside `extra` instead of at the top level.

---

## 5. Quick reference — every command in one place

```bash
# ── Setup (once) ─────────────────────────────────────────────
cd "C:/PRATHAM/College/MINOR PROJECT/code/Jaagruk"
cd backend && cp .env.example .env && npm install && cd ..
cd frontend && cp .env.example .env && npm install && cd ..

# ── Daily boot (Normal/Manual) ───────────────────────────────
# Terminal A
cd "C:/PRATHAM/College/MINOR PROJECT/code/Jaagruk/backend"
npm run dev
# Terminal B
cd "C:/PRATHAM/College/MINOR PROJECT/code/Jaagruk/frontend"
npm run dev

# ── Daily boot (Docker) ──────────────────────────────────────
# Start background
docker-compose up -d
# Rebuild & restart
docker-compose up --build -d
# Stop everything
docker-compose down
# See backend logs
docker-compose logs -f backend

# ── Health check ─────────────────────────────────────────────
curl http://localhost:5000/api/health
# expect: {"status":"ok","db":{"state":"connected"}, ...}

# ── Seed first admin ─────────────────────────────────────────
cd "C:/PRATHAM/College/MINOR PROJECT/code/Jaagruk/backend"
node scripts/seedAdmin.js

# ── Kill stuck ports (PowerShell) ────────────────────────────
Get-NetTCPConnection -LocalPort 5000 | Select-Object -ExpandProperty OwningProcess | ForEach-Object { Stop-Process -Id $_ -Force }
Get-NetTCPConnection -LocalPort 3000 | Select-Object -ExpandProperty OwningProcess | ForEach-Object { Stop-Process -Id $_ -Force }
```

---

## 6. Where things live (when you need to read the code)

- **Frontend entry / routes:** `frontend/src/App.jsx`
- **Citizen dashboard (explore / report / profile):** `frontend/src/MainApp.jsx`
- **Admin dashboard:** `frontend/src/pages/AdminDashboard.jsx`
- **Backend routes:** `backend/src/routes/` (issues, auth, admin)
- **Models:** `backend/src/models/` (Issue, User, Vote)
- **API base URL:** `frontend/.env` → `VITE_API_URL`
- **Secrets / config:** `backend/.env`

If a fix here ever stops working, open the relevant file above and the line that changed will be obvious — comments are dense on purpose.
