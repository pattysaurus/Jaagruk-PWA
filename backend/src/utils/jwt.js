import jwt from 'jsonwebtoken';
import { error as logError } from './logger.js';

const ACCESS_TOKEN_TTL = '15m';
const REFRESH_TOKEN_TTL = '7d';

/**
 * Sign a short-lived Access Token for a user.
 */
export function signAccessToken(user) {
  const secret = process.env.JWT_SECRET;
  if (!secret) {
    throw new Error(
      'JWT_SECRET is not set. Copy backend/.env.example to backend/.env and configure it.'
    );
  }
  return jwt.sign(
    {
      sub: user._id?.toString() || user.id,
      username: user.username,
      role: user.role,
    },
    secret,
    { expiresIn: ACCESS_TOKEN_TTL }
  );
}

/**
 * Sign a long-lived Refresh Token for a user.
 */
export function signRefreshToken(user) {
  const secret = process.env.JWT_SECRET;
  if (!secret) {
    throw new Error(
      'JWT_SECRET is not set. Copy backend/.env.example to backend/.env and configure it.'
    );
  }
  return jwt.sign(
    {
      sub: user._id?.toString() || user.id,
    },
    secret,
    { expiresIn: REFRESH_TOKEN_TTL }
  );
}

/**
 * @deprecated Use signAccessToken instead.
 */
export function signToken(user) {
  return signAccessToken(user);
}

/**
 * Verify a JWT. Throws an Error with a `.code` property so middleware can
 * distinguish failure modes (expired vs invalid vs missing).
 */
export function verifyToken(token) {
  const secret = process.env.JWT_SECRET;
  if (!secret) {
    const err = new Error('JWT_SECRET is not configured on the server');
    err.code = 'server_misconfigured';
    throw err;
  }
  try {
    return jwt.verify(token, secret);
  } catch (err) {
    if (err.name === 'TokenExpiredError') {
      const e = new Error('Session expired');
      e.code = 'token_expired';
      throw e;
    }
    if (err.name === 'JsonWebTokenError') {
      const e = new Error('Invalid session');
      e.code = 'token_invalid';
      throw e;
    }
    logError('unexpected jwt error:', err.message);
    const e = new Error('Session could not be verified');
    e.code = 'token_invalid';
    throw e;
  }
}

/**
 * Extract a Bearer token from an Authorization header. Returns null if
 * missing or malformed.
 */
export function extractBearer(authHeader) {
  if (!authHeader || typeof authHeader !== 'string') return null;
  const [scheme, token] = authHeader.split(' ');
  if (scheme !== 'Bearer' || !token) return null;
  return token;
}