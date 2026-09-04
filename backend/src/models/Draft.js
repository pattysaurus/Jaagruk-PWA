import mongoose from 'mongoose';

const draftSchema = new mongoose.Schema({
  userId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true,
    index: true,
  },
  imageKey: {
    type: String,
    required: true,
  },
  location: {
    type: {
      type: String,
      enum: ['Point'],
      default: 'Point',
    },
    coordinates: {
      type: [Number], // [lng, lat]
      required: true,
    },
  },
  capturedAt: {
    type: Date,
    default: Date.now,
  },
  expiresAt: {
    type: Date,
    required: true,
    index: { expires: 0 }, // MongoDB TTL index: automatically deletes doc when this date is reached
  },
  status: {
    type: String,
    enum: ['active', 'submitted', 'expired', 'discarded'],
    default: 'active',
    index: true,
  },
  imageHash: { type: String }, // Computed on capture for duplicate checks
  submittedIssueId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Issue',
  },
}, { timestamps: true });

// GeoJSON index for drafts (though primarily used for cleanup/user view)
draftSchema.index({ location: '2dsphere' });

export const Draft = mongoose.model('Draft', draftSchema);
