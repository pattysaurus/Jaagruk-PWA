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

/**
 * Per-user keying for the upload / draft endpoints. `express-rate-limit`
 * defaults to keying on `req.ip`; that's wrong here because shared NAT
 * (school WiFi, mobile carrier CGNAT) would lump multiple users into a
 * single bucket. `req.user._id` is populated by `requireAuth` and is
 * available by the time these limiters run. The `?? req.ip` fallback keeps
 * the limiter functional if a future refactor breaks the auth ordering.
 */
const userKey = (req) =>
  req.user?._id?.toString?.() ?? req.ip;

/**
 * Shared error payload so the frontend `api.js` surface is consistent.
 */
const rateLimitedMessage = (label, max) => ({
  code: 'rate_limited',
  message: `Too many ${label}. Limit is ${max} per window. Please wait and try again.`,
});

/**
 * Per-user hourly + daily draft capture caps (Feature C). Stacked: a user
 * can do at most 10 captures in any hour AND at most 30 in any 24 h window.
 * Both are evaluated independently, so a burst is bounded by both.
 *
 * Defaults match FUTURE_PLANS.md §C. Tunable via env so ops can dial them
 * without a redeploy.
 */
function readMax(name, fallback) {
  const v = Number(process.env[name]);
  return Number.isFinite(v) && v > 0 ? v : fallback;
}

export const draftCaptureHourlyLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  max: readMax('DRAFT_CAPTURE_MAX_PER_HOUR', 10),
  keyGenerator: userKey,
  standardHeaders: true,
  legacyHeaders: false,
  message: rateLimitedMessage('captures', 10),
});

export const draftCaptureDailyLimiter = rateLimit({
  windowMs: 24 * 60 * 60 * 1000,
  max: readMax('DRAFT_CAPTURE_MAX_PER_DAY', 30),
  keyGenerator: userKey,
  standardHeaders: true,
  legacyHeaders: false,
  message: rateLimitedMessage('captures (daily)', 30),
});

/**
 * Per-user hourly submit cap. Submits are cheaper than captures (no S3
 * upload, no EXIF strip), so the limit is higher — but a user who hits
 * 30 submits/h is already past their capture cap, so no daily limit.
 */
export const draftSubmitLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  max: readMax('DRAFT_SUBMIT_MAX_PER_HOUR', 30),
  keyGenerator: userKey,
  standardHeaders: true,
  legacyHeaders: false,
  message: rateLimitedMessage('draft submissions', 30),
});

/**
 * Soft limiter on the legacy `POST /api/issues` route. Once Feature K is GA
 * this path is deprecated, but until the frontend's legacy 5-step wizard is
 * removed (it's currently kept under <details> for regression) the route
 * needs SOME bound so a bad actor doesn't use it as the easy bypass around
 * the draft-endpoint limiters. 20/h per user — generous for demos, tight
 * enough to prevent flooding.
 */
export const legacyIssueLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  max: readMax('LEGACY_ISSUE_MAX_PER_HOUR', 20),
  keyGenerator: userKey,
  standardHeaders: true,
  legacyHeaders: false,
  message: rateLimitedMessage('legacy submissions', 20),
});

/**
 * Per-user hourly comment posting cap. Prevents spamming threads.
 */
export const commentPostingLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  max: readMax('COMMENT_MAX_PER_HOUR', 20),
  keyGenerator: userKey,
  standardHeaders: true,
  legacyHeaders: false,
  message: rateLimitedMessage('comments', 20),
});
