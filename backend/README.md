# Jaagruk Backend

REST API for the Jaagruk civic-engagement PWA. Phase 1: persistence and image upload for the existing frontend features (issue reporting, geolocation, upvotes, image feed).

## Stack

- Node.js + Express
- MongoDB Atlas (Mongoose)
- AWS S3 for image storage
- Multer for `multipart/form-data` uploads

## Setup

1. Copy env template and fill in values:
   ```bash
   cp .env.example .env
   ```
2. Install dependencies:
   ```bash
   npm install
   ```
3. Run in development:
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

## API

| Method | Path | Description |
|---|---|---|
| GET | `/api/health` | Liveness + DB state |
| POST | `/api/issues` | Create issue (`multipart/form-data`: `image`, `title`, `description`, `lat`, `lng`) |
| GET | `/api/issues` | List all issues, newest first |
| POST | `/api/issues/:id/upvote` | Upvote; dedup by hashed voter identity |

See `src/routes/` for handlers and `src/models/` for schemas.

## Project layout

```
backend/
├── src/
│   ├── server.js              # Express bootstrap
│   ├── config/db.js           # Mongoose connection
│   ├── models/                # Issue, Vote
│   ├── services/              # S3 storage abstraction
│   ├── routes/                # issues, health
│   ├── middleware/            # upload, validation, error handler
│   └── utils/                 # logger
├── .env.example
├── package.json
└── README.md
```

## Phase 2+ (queued, not implemented yet)

- AI-generated image detection
- Abusive language filter (Hindi + English)
- Geo map view (Snapchat-Snap-Map style)
- User auth
- Admin dashboard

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
