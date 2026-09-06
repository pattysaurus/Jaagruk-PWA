import mongoose from 'mongoose';

const auditEventSchema = new mongoose.Schema({
  actorId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true,
    index: true,
  },
  action: {
    type: String,
    required: true,
    index: true, // e.g., 'ban_user', 'resolve_issue', 'delete_issue'
  },
  targetType: {
    type: String,
    required: true,
    index: true, // 'User' or 'Issue'
  },
  targetId: {
    type: mongoose.Schema.Types.ObjectId,
    required: true,
    index: true,
  },
  meta: {
    type: mongoose.Schema.Types.Mixed,
    // Store context: { reason: '...', oldStatus: '...', newStatus: '...' }
  },
}, { timestamps: true });

// Index for chronological timeline queries
auditEventSchema.index({ createdAt: -1 });

export const AuditEvent = mongoose.model('AuditEvent', auditEventSchema);
