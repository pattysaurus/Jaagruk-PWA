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

const IssueSchema = new Schema(
  {
    title: { type: String, required: true, trim: true, maxlength: 200 },
    description: { type: String, required: true, trim: true, maxlength: 2000 },

    // Image (S3)
    imageUrl: { type: String, required: true },
    imageKey: { type: String, required: true },

    // Location
    location: { type: PointSchema, required: true },

    // Engagement
    votes: { type: Number, default: 0, min: 0 },

    // Moderation - flags default false; populated by Phase 2 features.
    flags: {
      aiGenerated: { type: Boolean, default: false },
      nsfw: { type: Boolean, default: false },
    },

    // Free-form metadata from the client (category, address, locality,
    // userWhoReported, status, etc.). Schema.Types.Mixed so we don't have
    // to redeclare the shape every time the frontend adds a field.
    extra: { type: Schema.Types.Mixed, default: {} },
  },
  { timestamps: true }
);

// Geo index for the future map view (`$near` queries).
IssueSchema.index({ location: '2dsphere' });
IssueSchema.index({ createdAt: -1 });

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
