import mongoose from 'mongoose';

const { Schema, model } = mongoose;

/**
 * GeoJSON Point sub-schema. Mongo's 2dsphere index expects [lng, lat] order.
 * We accept lat/lng from the client and reorder on save.
 */
const PointSchema = new Schema(
  {
    type: { type: String, enum: ['Point'], default: 'Point', required: true },
    // [longitude, latitude]
    coordinates: {
      type: [Number],
      required: true,
      validate: {
        validator: (arr) =>
          Array.isArray(arr) &&
          arr.length === 2 &&
          arr[0] >= -180 &&
          arr[0] <= 180 &&
          arr[1] >= -90 &&
          arr[1] <= 90,
        message: 'coordinates must be [lng, lat] within valid ranges',
      },
    },
  },
  { _id: false }
);

// Status enum used by both the schema and the admin status-change route.
// Kept here so they can't drift.
export const ISSUE_STATUSES = [
  'Pending Verification',
  'Escalated to Ministry',
  'Resolved',
];

const IssueSchema = new Schema(
  {
    title: { type: String, required: true, trim: true, maxlength: 200 },
    description: { type: String, required: true, trim: true, maxlength: 2000 },

    // Image (S3)
    imageUrl: { type: String, required: true },
    imageKey: { type: String, required: true },

    // Owner
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },

    // Location
    location: { type: PointSchema, required: true },

    // Engagement
    votes: { type: Number, default: 0, min: 0 },

    // Moderation status. Promoted out of `extra` in Phase 2.2 so admins can
    // change it directly via PATCH. Existing docs pre-migration still have
    // their old `extra.status`; see scripts/migrateStatusField.js.
    status: {
      type: String,
      enum: ISSUE_STATUSES,
      default: 'Pending Verification',
      index: true,
    },

    // Moderation - flags default false; populated by Phase 2 features.
    flags: {
      aiGenerated: { type: Boolean, default: false },
      nsfw: { type: Boolean, default: false },
      autoCorrected: { type: Boolean, default: false },
      validationConfidence: { type: Number, default: 0 },
      validationNote: { type: String },
    },
    imageHash: { type: String, index: true }, // Perceptual hash for duplicate detection (Feature A)

    // New-account cooldown (Feature C). Issues submitted by accounts younger
    // than NEW_ACCOUNT_COOLDOWN_HOURS are flagged here so the admin dashboard
    // can surface them first. The issue still appears on the public feed
    // (per the design decision on 2026-08-19) — this is a review queue,
    // not a hide. Cleared by PATCH /api/admin/issues/:id/approve.
    pendingModeration: { type: Boolean, default: false, index: true },
    pendingResolution: { type: Boolean, default: false, index: true },
    archived: { type: Boolean, default: false, index: true },
    deletedAt: { type: Date, default: null, index: true },
    deletedBy: { type: Schema.Types.ObjectId, ref: 'User', default: null },
    department: { type: String, index: true }, // Responsible authority (Feature M)

    // Free-form metadata from the client (category, address, locality,
    // userWhoReported, etc.). Schema.Types.Mixed so we don't have to redeclare
    // the shape every time the frontend adds a field. Note: `status` is NOT
    // in here anymore — it lives at the top level now.
    extra: { type: Schema.Types.Mixed, default: {} },
  },
  { timestamps: true }
);

// Geo index for the future map view (`$near` queries).
IssueSchema.index({ location: '2dsphere' });
IssueSchema.index({ createdAt: -1 });
// Text index for global search across title and description.
IssueSchema.index({ title: 'text', description: 'text' });
// Compound index for the admin dashboard's "pending first" sort.
IssueSchema.index({ pendingModeration: -1, createdAt: -1 });

/**
 * Helper: build a Mongoose location from { lat, lng }.
 * Returns null if either is missing or out of range.
 */
IssueSchema.statics.buildLocation = function buildLocation(lat, lng) {
  const latNum = Number(lat);
  const lngNum = Number(lng);
  if (!Number.isFinite(latNum) || !Number.isFinite(lngNum)) return null;
  if (latNum < -90 || latNum > 90 || lngNum < -180 || lngNum > 180) return null;
  return { type: 'Point', coordinates: [lngNum, latNum] };
};

export const Issue = model('Issue', IssueSchema);
