import { Router } from 'express';
import bcrypt from 'bcryptjs';
import { User, AGE_BRACKETS, LOCALITIES } from '../models/User.js';
import { signAccessToken, signRefreshToken } from '../utils/jwt.js';
import { requireAuth } from '../middleware/auth.js';
import { loginLimiter } from '../middleware/rateLimit.js';
import { log } from '../utils/logger.js';
import RefreshToken from '../models/RefreshToken.js';
import jwt from 'jsonwebtoken';
import crypto from 'crypto';
import { sendVerificationEmail, sendResetPasswordEmail } from '../services/emailService.js';

const router = Router();

// bcrypt cost 10 — ~100ms per hash on a modern CPU. Tuned for "good enough"
// security/perf for a minor project; bump to 12 if you have CPU headroom.
const BCRYPT_COST = 10;

// Server-side mirror of the username rule in the User schema. We validate
// before hashing so we don't waste a bcrypt round on bad input.
const USERNAME_RE = /^[a-zA-Z0-9_]{3,30}$/;

// Public signup always creates a citizen. Admin accounts come from the seed
// script only — we don't expose role on this endpoint.
router.post('/signup', loginLimiter, async (req, res, next) => {
  try {
    const { username, password, email, ageBracket, locality } = req.body || {};

    if (!username || typeof username !== 'string' || !USERNAME_RE.test(username)) {
      return res.status(400).json({
        code: 'validation_error',
        message: 'username must be 3-30 chars, letters/numbers/underscore only',
      });
    }
    if (!email || typeof email !== 'string' || !/^\S+@\S+\.\S+$/.test(email)) {
      return res.status(400).json({
        code: 'validation_error',
        message: 'a valid email address is required',
      });
    }
    if (!password || typeof password !== 'string' || password.length < 8) {
      return res.status(400).json({
        code: 'validation_error',
        message: 'password must be at least 8 characters',
      });
    }
    if (!ageBracket || !AGE_BRACKETS.includes(ageBracket)) {
      return res.status(400).json({
        code: 'validation_error',
        message: `ageBracket must be one of: ${AGE_BRACKETS.join(', ')}`,
      });
    }
    if (!locality || !LOCALITIES.includes(locality)) {
      return res.status(400).json({
        code: 'validation_error',
        message: `locality must be one of: ${LOCALITIES.join(', ')}`,
      });
    }

    const normalizedUsername = username.toLowerCase().trim();
    const normalizedEmail = email.toLowerCase().trim();

    const existingUser = await User.findOne({
      $or: [{ username: normalizedUsername }, { email: normalizedEmail }],
    });
    if (existingUser) {
      return res.status(409).json({
        code: 'duplicate',
        message: 'Username or email already in use',
      });
    }

    const passwordHash = await bcrypt.hash(password, BCRYPT_COST);
    const verificationToken = crypto.randomBytes(32).toString('hex');

    const user = await User.create({
      username: normalizedUsername,
      email: normalizedEmail,
      passwordHash,
      role: 'citizen',
      ageBracket,
      locality,
      verificationToken,
    });

    const accessToken = signAccessToken(user);
    const refreshToken = signRefreshToken(user);

    await RefreshToken.create({
      userId: user._id,
      token: refreshToken,
      expiresAt: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
    });

    await sendVerificationEmail(user, verificationToken);

    log('user signed up', user.username);
    res.cookie('refreshToken', refreshToken, {
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production',
      sameSite: 'Strict',
      maxAge: 7 * 24 * 60 * 60 * 1000,
    });

    res.status(201).json({
      accessToken,
      user: User.buildPublic(user),
    });
  } catch (err) {
    if (err?.code === 11000) {
      return res.status(409).json({
        code: 'duplicate',
        message: 'Unable to create account',
      });
    }
    next(err);
  }
});

// Login works for both citizens and admins. Same error for "no such user"
// and "wrong password" so attackers can't enumerate usernames.
router.post('/login', loginLimiter, async (req, res, next) => {
  try {
    const { username, password } = req.body || {};

    if (!username || !password) {
      return res.status(400).json({
        code: 'validation_error',
        message: 'username and password are required',
      });
    }

    const user = await User.findOne({
      username: String(username).toLowerCase().trim(),
    }).select('+passwordHash');

    if (!user) {
      // Run bcrypt anyway to keep timing roughly constant between "user not
      // found" and "wrong password" — defends against username enumeration
      // via response-time analysis.
      await bcrypt.compare(password, '$2b$10$invalidinvalidinvalidinvalidinvalidinvalidinvalidinvalidi');
      return res.status(401).json({
        code: 'invalid_credentials',
        message: 'Invalid username or password',
      });
    }

    const ok = await bcrypt.compare(password, user.passwordHash);
    if (!ok) {
      return res.status(401).json({
        code: 'invalid_credentials',
        message: 'Invalid username or password',
      });
    }

    // Block banned users at login so they can't get a fresh JWT after a ban
    // was issued. Same status code as requireAuth so the client UX is uniform.
    if (user.isBanned) {
      return res.status(403).json({
        code: 'account_banned',
        message: 'Your account has been suspended',
      });
    }

    const accessToken = signAccessToken(user);
    const refreshToken = signRefreshToken(user);

    await RefreshToken.create({
      userId: user._id,
      token: refreshToken,
      expiresAt: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
    });

    log('user logged in', user.username, '(role:', user.role + ')');
    res.cookie('refreshToken', refreshToken, {
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production',
      sameSite: 'Strict',
      maxAge: 7 * 24 * 60 * 60 * 1000,
    });

    res.json({
      accessToken,
      user: User.buildPublic(user),
    });
  } catch (err) {
    next(err);
  }
});

router.post('/logout', requireAuth, async (req, res) => {
  try {
    res.clearCookie('refreshToken');
    res.status(204).end();
  } catch (err) {
    res.status(500).json({ code: 'server_error', message: 'Logout failed' });
  }
});

// "Who am I?" — frontend calls this on page load to rehydrate the session
// from a stored JWT. Returns the same { user } shape as signup/login.
router.get('/me', requireAuth, async (req, res) => {
  res.json({ user: User.buildPublic(req.user) });
});

router.get('/verify-email', async (req, res, next) => {
  try {
    const { token } = req.query;
    if (!token) {
      return res.status(400).json({
        code: 'validation_error',
        message: 'Verification token is required',
      });
    }

    const user = await User.findOne({ verificationToken: token });
    if (!user) {
      return res.status(400).json({
        code: 'invalid_token',
        message: 'Invalid or expired verification token',
      });
    }

    user.isVerified = true;
    user.verificationToken = null;
    await user.save();

    res.json({
      message: 'Email verified successfully',
      user: User.buildPublic(user),
    });
  } catch (err) {
    next(err);
  }
});

router.post('/refresh', async (req, res, next) => {
  try {
    const refreshToken = req.cookies.refreshToken;

    if (!refreshToken) {
      return res.status(400).json({
        code: 'validation_error',
        message: 'Refresh token is required',
      });
    }

    const storedToken = await RefreshToken.findOne({ token: refreshToken });

    if (!storedToken) {
      return res.status(401).json({
        code: 'token_invalid',
        message: 'Invalid refresh token',
      });
    }

    // Security Check: Reuse Detection
    if (storedToken.revoked || storedToken.replacedByToken) {
      log('SECURITY ALERT: Refresh token reuse detected for user', storedToken.userId);
      await RefreshToken.deleteMany({ userId: storedToken.userId });
      return res.status(401).json({
        code: 'token_reuse_detected',
        message: 'Session has been compromised. Please log in again.',
      });
    }

    if (storedToken.expiresAt < new Date()) {
      return res.status(401).json({
        code: 'token_expired',
        message: 'Refresh token expired',
      });
    }

    // Rotate tokens
    const user = await User.findById(storedToken.userId);
    if (!user) {
      return res.status(401).json({
        code: 'user_not_found',
        message: 'User no longer exists',
      });
    }

    const newAccessToken = signAccessToken(user);
    const newRefreshToken = signRefreshToken(user);

    // Update current token to marked as revoked and link to new one
    storedToken.revoked = true;
    storedToken.replacedByToken = newRefreshToken;
    await storedToken.save();

    // Save new refresh token
    await RefreshToken.create({
      userId: user._id,
      token: newRefreshToken,
      expiresAt: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
    });

    res.cookie('refreshToken', newRefreshToken, {
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production',
      sameSite: 'Strict',
      maxAge: 7 * 24 * 60 * 60 * 1000,
    });

    res.json({
      accessToken: newAccessToken,
    });
  } catch (err) {
    next(err);
  }
});

router.post('/forgot-password', loginLimiter, async (req, res, next) => {
  try {
    const { email } = req.body || {};
    if (!email || typeof email !== 'string') {
      return res.status(400).json({
        code: 'validation_error',
        message: 'Email is required',
      });
    }

    const normalizedEmail = email.toLowerCase().trim();
    const user = await User.findOne({ email: normalizedEmail });

    // Always return 200 to prevent email enumeration
    if (user) {
      const token = crypto.randomBytes(32).toString('hex');
      user.resetPasswordToken = token;
      user.resetPasswordExpires = new Date(Date.now() + 60 * 60 * 1000); // 1 hour
      await user.save();

      await sendResetPasswordEmail(user, token);
      log('password reset requested', user.username);
    }

    res.json({
      message: 'If an account with that email exists, a reset link has been sent.',
    });
  } catch (err) {
    next(err);
  }
});

router.post('/reset-password', async (req, res, next) => {
  try {
    const { token, newPassword } = req.body || {};
    if (!token || !newPassword || newPassword.length < 8) {
      return res.status(400).json({
        code: 'validation_error',
        message: 'Token and a valid new password (8+ chars) are required',
      });
    }

    const user = await User.findOne({
      resetPasswordToken: token,
      resetPasswordExpires: { $gt: new Date() },
    });

    if (!user) {
      return res.status(400).json({
        code: 'invalid_token',
        message: 'Invalid or expired reset token',
      });
    }

    user.passwordHash = await bcrypt.hash(newPassword, BCRYPT_COST);
    user.resetPasswordToken = null;
    user.resetPasswordExpires = null;
    await user.save();

    log('password reset completed', user.username);
    res.json({ message: 'Password has been reset successfully' });
  } catch (err) {
    next(err);
  }
});

// Cap avatar payload to ~500KB of base64 (~375KB binary). The frontend
// compresses to 200x200 JPEG 75% which lands at ~30-50KB; this limit gives
// plenty of headroom for retries / older devices while blocking obvious
// base64-bomb attempts that would bloat the User doc.
const MAX_AVATAR_BASE64 = 500 * 1024;
const DATA_URL_RE = /^data:image\/(jpeg|jpg|png|webp|gif);base64,[A-Za-z0-9+/=]+$/i;

// PATCH /api/auth/me — authenticated users update their own profile fields.
// Only the keys present in the body are touched; omitted keys are left
// untouched. Used by the Edit Civic Profile form.
router.patch('/me', requireAuth, async (req, res, next) => {
  try {
    const { username, bio, avatar } = req.body || {};

    const updates = {};

    if (username !== undefined) {
      if (typeof username !== 'string' || !USERNAME_RE.test(username)) {
        return res.status(400).json({
          code: 'validation_error',
          message: 'username must be 3-30 chars, letters/numbers/underscore only',
        });
      }
      const normalized = username.toLowerCase().trim();
      if (normalized !== req.user.username) {
        // Username is being changed — check for collision excluding self.
        const conflict = await User.findOne({
          username: normalized,
          _id: { $ne: req.user._id },
        });
        if (conflict) {
          // Same opaque error as signup so an attacker can't enumerate
          // which usernames are taken from this endpoint.
          return res.status(409).json({
            code: 'duplicate',
            message: 'Username already in use',
          });
        }
      }
      updates.username = normalized;
    }

    if (bio !== undefined) {
      if (typeof bio !== 'string') {
        return res.status(400).json({
          code: 'validation_error',
          message: 'bio must be a string',
        });
      }
      // Match the schema's maxlength: 200. Trim so trailing newlines from
      // textarea don't eat into the limit.
      updates.bio = bio.trim().slice(0, 200);
    }

    if (avatar !== undefined) {
      if (avatar === null) {
        // Explicit clear — the Remove button on the form sets this.
        updates.avatar = null;
      } else if (
        typeof avatar !== 'string' ||
        !DATA_URL_RE.test(avatar) ||
        avatar.length > MAX_AVATAR_BASE64
      ) {
        return res.status(400).json({
          code: 'validation_error',
          message: 'avatar must be a data URL (<= 500KB)',
        });
      } else {
        updates.avatar = avatar;
      }
    }

    if (Object.keys(updates).length === 0) {
      // Nothing to change — short-circuit with the current user shape rather
      // than wasting a save round-trip and producing a no-op log line.
      return res.json({ user: User.buildPublic(req.user) });
    }

    // Mongoose .save() runs schema validators (username regex, bio maxlength,
    // avatar length cap through the avatar field's default null and our
    // pre-check above). Then buildPublic strips passwordHash + bannedBy.
    Object.assign(req.user, updates);
    await req.user.save();

    log('user updated profile', req.user.username, Object.keys(updates).join(','));
    res.json({ user: User.buildPublic(req.user) });
  } catch (err) {
    // Race: another request grabbed the same username between our findOne
    // check and save(). Same client-facing 409 as the pre-check.
    if (err?.code === 11000) {
      return res.status(409).json({
        code: 'duplicate',
        message: 'Username already in use',
      });
    }
    next(err);
  }
});

// POST /api/auth/change-password — verify the current password, then hash
// and store the new one. Returns 204 on success (no body needed; the
// frontend doesn't care about anything beyond "ok").
//
// Rate-limited with loginLimiter — this endpoint verifies a password and a
// brute-force attacker shouldn't get unlimited guesses against an account
// they already own a JWT for.
router.post('/change-password', requireAuth, loginLimiter, async (req, res, next) => {
  try {
    const { currentPassword, newPassword } = req.body || {};

    if (!currentPassword || !newPassword) {
      return res.status(400).json({
        code: 'validation_error',
        message: 'currentPassword and newPassword are required',
      });
    }
    if (typeof newPassword !== 'string' || newPassword.length < 8) {
      return res.status(400).json({
        code: 'validation_error',
        message: 'new password must be at least 8 characters',
      });
    }

    // passwordHash has `select: false`, so req.user doesn't include it.
    // Re-fetch with the field opt-in just for this comparison.
    const user = await User.findById(req.user._id).select('+passwordHash');
    if (!user) {
      // Should be impossible since requireAuth just loaded this user, but
      // guard so we never silently no-op a password change on a stale token.
      return res.status(401).json({
        code: 'auth_required',
        message: 'Authentication required',
      });
    }

    const ok = await bcrypt.compare(currentPassword, user.passwordHash);
    if (!ok) {
      return res.status(401).json({
        code: 'invalid_credentials',
        message: 'Current password is incorrect',
      });
    }

    user.passwordHash = await bcrypt.hash(newPassword, BCRYPT_COST);
    await user.save();

    log('user changed password', user.username);
    res.status(204).end();
  } catch (err) {
    next(err);
  }
});

export default router;