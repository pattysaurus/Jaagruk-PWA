import mongoose from 'mongoose';

const { Schema, model } = mongoose;

export const AGE_BRACKETS = ['Under 18', '18-25', '26-45', '46-60', '60+'];
export const LOCALITIES = [
  'South Delhi',
  'North Delhi',
  'East Delhi',
  'West Delhi',
  'Central New Delhi',
];
export const ROLES = ['citizen', 'admin'];

// Username rule: 3-30 chars, alphanumeric + underscore. Stored lowercase so
// 'Pratham' and 'pratham' resolve to the same account. The regex runs on the
// raw input before the lowercase transform.
const USERNAME_RE = /^[a-zA-Z0-9_]{3,30}$/;

const UserSchema = new Schema(
  {
    username: {
      type: String,
      required: true,
      unique: true,
      trim: true,
      lowercase: true,
      validate: {
        validator: (v) => USERNAME_RE.test(v),
        message:
          'username must be 3-30 characters, letters/numbers/underscore only',
      },
    },
    passwordHash: {
      type: String,
      required: true,
      select: false, // never returned by default queries
    },
    role: {
      type: String,
      enum: ROLES,
      default: 'citizen',
      required: true,
    },
    ageBracket: {
      type: String,
      enum: AGE_BRACKETS,
      required: true,
    },
    locality: {
      type: String,
      enum: LOCALITIES,
      required: true,
    },
    bio: { type: String, default: '', maxlength: 200 },
    avatar: { type: String, default: null }, // base64 dataURL
    email: {
      type: String,
      required: true,
      unique: true,
      trim: true,
      lowercase: true,
    },
    isVerified: { type: Boolean, default: false },
    verificationToken: { type: String, default: null },
    resetPasswordToken: { type: String, default: null },
    resetPasswordExpires: { type: Date, default: null },

    // Moderation state. Set by admins via PATCH /api/admin/users/:id/ban.
    // Banned users are blocked at login and at requireAuth so an existing
    // JWT can't outlive a ban.
    isBanned: { type: Boolean, default: false, index: true },
    bannedAt: { type: Date, default: null },
    bannedBy: { type: Schema.Types.ObjectId, ref: 'User', default: null },
    bannedReason: { type: String, default: null, maxlength: 500 },
    deletedAt: { type: Date, default: null, index: true },
    deletedBy: { type: Schema.Types.ObjectId, ref: 'User', default: null },
  },
  { timestamps: true }
);

// Username already has unique index from `unique: true`. Add an index on role
// so future "list all admins" queries are cheap.
UserSchema.index({ role: 1 });

/**
 * Strip sensitive fields (passwordHash) before sending a user doc to the
 * client. Pass either a Mongoose doc or a plain object.
 *
 * `bannedBy` (the admin who issued the ban) is never exposed — it's an
 * internal audit detail, not for the public-facing client. The other ban
 * fields are exposed so the frontend can render the "Banned" badge.
 */
UserSchema.statics.buildPublic = function buildPublic(user) {
  if (!user) return null;
  const obj = typeof user.toObject === 'function' ? user.toObject() : user;
  // eslint-disable-next-line no-unused-vars
  const { passwordHash, bannedBy, __v, ...rest } = obj;
  return {
    id: rest._id?.toString(),
    username: rest.username,
    email: rest.email,
    role: rest.role,
    ageBracket: rest.ageBracket,
    locality: rest.locality,
    bio: rest.bio || '',
    avatar: rest.avatar || null,
    isVerified: !!rest.isVerified,
    isBanned: !!rest.isBanned,
    bannedAt: rest.bannedAt || null,
    bannedReason: rest.bannedReason || null,
    createdAt: rest.createdAt,
  };
};

export const User = model('User', UserSchema);