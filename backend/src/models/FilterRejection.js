import mongoose from 'mongoose';

const filterRejectionSchema = new mongoose.Schema({
  userId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true,
    index: true,
  },
  text: {
    type: String,
    required: true,
  },
  field: {
    type: String, // 'title' or 'description'
    required: true,
  },
  toxicityScore: {
    type: Number,
    required: true,
  },
  flaggedWords: [String],
}, { timestamps: true });

export const FilterRejection = mongoose.model('FilterRejection', filterRejectionSchema);
