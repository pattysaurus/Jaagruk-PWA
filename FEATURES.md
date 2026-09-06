# Jaagruk Features Documentation

This document provides a comprehensive overview of all fully implemented features in the Jaagruk civic reporting platform.

## 🛡️ Core Architecture
- **Anonymous Reporting**: No PII (Personally Identifiable Information) is collected.
- **JWT Authentication**: Secure, role-based access (Citizen vs. Admin) using JSON Web Tokens.
- **S3 Cloud Storage**: Evidence photos are stored in AWS S3 with public-read bucket policies for fast retrieval.
- **Geo-Spatial Indexing**: Uses MongoDB `2dsphere` indexes for location-based queries (e.g., finding nearby issues).

## 📸 Evidence & Trust (Tier 1)
- **Quick-Capture Draft Flow**: 
  - Integrated in-app camera prevents gallery/screenshot uploads.
  - GPS and timestamp are locked at the moment of capture.
  - Drafts are stored on the server with a 24-hour TTL to allow deferred report filling.
- **Recency Verification**: Prevents "recycled" photos by checking EXIF data or draft capture times.
- **Duplicate Detection**: Uses Perceptual Hashing (pHash) to detect visually similar images within a 500m radius.
- **Rate Limiting**: Protects API endpoints (Captures and Submissions) via `express-rate-limit` to prevent spam.

## ⚖️ Moderation Pipeline (Tier 2)
- **AI Vision Validation**: 
  - Asynchronous pipeline using Claude 3 Haiku.
  - Verifies image relevance (Is this actually a civic issue?), clarity, and NSFW content.
- **Smart Content Auto-Correction**: 
  - AI compares the user's selected category with the image content.
  - On mismatch, the system automatically suggests/updates the category and title.
  - Users are notified via a frontend banner when an update occurs.
- **Abusive Language Filter**: Filters slurs and toxicity in titles/descriptions (English + Hindi) before the issue is saved.
- **Admin Audit Log**: Every administrative action (status change, ban, delete, AI correction) is permanently recorded for accountability.

## 🏛️ Civic Routing & Resolution (Tier 3)
- **Department Routing**: Automatically assigns issues to the responsible authority (MCD, PWD, DJB, etc.) based on category and locality.
- **Citizen-Led Resolution**: Citizens can "Mark as Resolved" to signal that an issue has been fixed. This flags the issue as `pendingResolution` for admin verification.
- **Automated Ledger Maintenance**:
  - **Auto-Archive**: Issues marked 'Resolved' are hidden from the public feed after 30 days.
  - **Auto-Decay**: Issues with < 2 votes and no admin action for 14 days are automatically archived.

## 🗺️ Map & Exploration
- **Live Civic Map**: A Leaflet-based interactive map with:
  - Marker clustering for high-density areas.
  - "Locate Me" functionality with accuracy halos.
  - Dynamic pins with status rings and image thumbnails.
  - Snap-Map style story cards for quick issue previews.
- **Public Ledger**: A trending feed sorted by upvotes and filtered by category/locality.
