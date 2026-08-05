import mongoose from 'mongoose';

const { Schema, model } = mongoose;

/**
 * Tracks individual votes so the same user cannot upvote the same issue twice.
 *
 * Voter identity is the User._id (from the JWT). Trade-off: a single user with
 * two devices (phone + laptop) can vote twice because we don't track device
 * fingerprints. Acceptable for v1 — anonymous civic voting is intrinsically
 * approximate, and adding device tracking later is a backward-compatible
 * change (add a `devices: [hash]` field, keep userId as primary key).
 */
const VoteSchema = new Schema(
  {
    issueId: {
      type: Schema.Types.ObjectId,
      ref: 'Issue',
      required: true,
      index: true,
    },
    userId: {
      type: Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
  },
  { timestamps: { createdAt: true, updatedAt: false } }
);

// One vote per (issue, user). Prevents double-upvote from the same account.
VoteSchema.index({ issueId: 1, userId: 1 }, { unique: true });

export const Vote = model('Vote', VoteSchema);