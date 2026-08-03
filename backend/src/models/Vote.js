import mongoose from 'mongoose';
import crypto from 'node:crypto';

const { Schema, model } = mongoose;

/**
 * Tracks individual votes so the same client cannot upvote the same issue twice.
 * In Phase 1, the voter identity is a SHA-256 hash of (IP + User-Agent). When
 * auth lands in a later phase, this will be replaced with a real userId.
 */
const VoteSchema = new Schema(
  {
    issueId: { type: Schema.Types.ObjectId, ref: 'Issue', required: true, index: true },
    voterHash: { type: String, required: true, index: true },
  },
  { timestamps: { createdAt: true, updatedAt: false } }
);

// One vote per (issue, voter). Prevents double-upvote.
VoteSchema.index({ issueId: 1, voterHash: 1 }, { unique: true });

/**
 * Build a stable voter hash from request metadata. Hashed (not stored raw) so
 * IPs don't leak into the DB.
 */
VoteSchema.statics.hashVoter = function hashVoter(req) {
  const ip = req.ip || req.headers['x-forwarded-for'] || req.socket?.remoteAddress || '';
  const ua = req.headers['user-agent'] || '';
  return crypto.createHash('sha256').update(`${ip}|${ua}`).digest('hex');
};

export const Vote = model('Vote', VoteSchema);
