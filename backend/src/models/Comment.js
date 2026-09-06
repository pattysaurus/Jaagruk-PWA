import mongoose from 'mongoose';
const { Schema } = mongoose;

const CommentSchema = new Schema({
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
  parentId: {
    type: Schema.Types.ObjectId,
    ref: 'Comment',
    default: null,
  },
  text: {
    type: String,
    required: true,
    maxlength: 1000,
  },
  isHidden: {
    type: Boolean,
    default: false,
  },
  hiddenBy: {
    type: Schema.Types.ObjectId,
    ref: 'User',
    default: null,
  },
}, {
  timestamps: true
});

export const Comment = mongoose.model('Comment', CommentSchema);
