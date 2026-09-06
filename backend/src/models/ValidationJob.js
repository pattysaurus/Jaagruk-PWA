import mongoose from 'mongoose';

const validationJobSchema = new mongoose.Schema({
  issueId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Issue',
    required: true,
    index: true,
  },
  status: {
    type: String,
    enum: ['pending', 'processing', 'completed', 'failed'],
    default: 'pending',
    index: true,
  },
  attempts: {
    type: Number,
    default: 0,
  },
  lastError: String,
}, { timestamps: true });

export const ValidationJob = mongoose.model('ValidationJob', validationJobSchema);
