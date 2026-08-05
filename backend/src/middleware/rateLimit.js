import rateLimit from 'express-rate-limit';

/**
 * Brute-force protection for auth endpoints. Allows 10 attempts per 15 min
 * per IP. Tight enough to slow automated attacks; loose enough that a real
 * user mistyping their password a few times won't get locked out.
 */
export const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 10,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    code: 'rate_limited',
    message: 'Too many attempts. Please try again in a few minutes.',
  },
});