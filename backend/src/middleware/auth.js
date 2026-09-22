import { User } from '../models/User.js';
import { verifyToken, extractBearer } from '../utils/jwt.js';

/**
 * Decode the JWT from the Authorization header and load the user. Attaches
 * `req.user` (full User doc minus passwordHash). Sends 401 on missing /
 * invalid / expired tokens.
 *
 * Why load the full user instead of trusting the JWT payload: usernames can
 * change, users can be deleted, and `req.user.role` should always reflect the
 * current DB state — not a stale token claim. The cost is one DB query per
 * authenticated request, which is fine for a minor project.
 */
export async function requireAuth(req, res, next) {
  const token = extractBearer(req.headers.authorization);
  if (!token) {
    return res.status(401).json({
      code: 'auth_required',
      message: 'Authentication required',
    });
  }

  let payload;
  try {
    payload = verifyToken(token);
  } catch (err) {
    return res.status(401).json({ code: err.code || 'token_invalid', message: err.message });
  }

  try {
    // `select: false` on passwordHash means we have to opt in explicitly
    // when we DO want it (we never do, but be explicit anyway).
    const user = await User.findById(payload.sub);
    if (!user) {
      return res.status(401).json({
        code: 'auth_required',
        message: 'Authentication required',
      });
    }

    // Block banned users at the gate so an existing JWT can't outlive a ban.
    // The next request after admin issues a ban is the first one to fail.
    // We use 403 (not 401) because the caller IS authenticated — they're
    // just not authorized anymore.
export async function requireAuth(req, res, next) {
  const token = extractBearer(req.headers.authorization);
  if (!token) {
    return res.status(401).json({
      code: 'auth_required',
      message: 'Authentication required',
    });
  }

  let payload;
  try {
    payload = verifyToken(token);
  } catch (err) {
    return res.status(401).json({ code: err.code || 'token_invalid', message: err.message });
  }

  try {
    const user = await User.findById(payload.sub);
    if (!user) {
      return res.status(401).json({
        code: 'auth_required',
        message: 'Authentication required',
      });
    }

    if (user.isBanned) {
      return res.status(403).json({
        code: 'account_banned',
        message: 'Your account has been suspended',
      });
    }

    req.user = user;
    next();
  } catch (err) {
    next(err);
  }
}

/**
 * Block requests from users who haven't verified their email.
 */
export function requireVerified(req, res, next) {
  if (!req.user || !req.user.isVerified) {
    return res.status(403).json({
      code: 'email_not_verified',
      message: 'Please verify your email address to perform this action',
    });
  }
  next();
}

/**
 * Require an authenticated user with role === 'admin'. 403 (not 401) when
 * the caller is logged in but isn't an admin — 401 implies "you're not
 * logged in at all."
 */
export function requireAdmin(req, res, next) {
  if (!req.user) {
    return res.status(401).json({
      code: 'auth_required',
      message: 'Authentication required',
    });
  }
  if (req.user.role !== 'admin') {
    return res.status(403).json({
      code: 'forbidden',
      message: 'Admin access required',
    });
  }
  next();
}