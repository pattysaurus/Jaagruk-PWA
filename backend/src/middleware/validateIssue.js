/**
 * Validates the multipart form payload for POST /api/issues.
 * Runs after multer so `req.file` is populated.
 *
 * `extra` is a flexible JSON blob of frontend-only fields (category,
 * address, locality, status). We accept any of these as optional form fields
 * and pack them into a single object.
 *
 * Note: `userWhoReported` is NOT in the whitelist — the server sets it from
 * `req.user.username` (set by requireAuth middleware) so the client can't
 * impersonate another user.
 */
const ALLOWED_EXTRA_KEYS = [
  'category',
  'address',
  'locality',
];

export function validateIssue(req, res, next) {
  const { title, description, lat, lng } = req.body;

  if (!req.file) {
    return res.status(400).json({ error: 'image is required' });
  }
  if (!title || typeof title !== 'string' || title.trim().length === 0) {
    return res.status(400).json({ error: 'title is required' });
  }
  if (title.length > 200) {
    return res.status(400).json({ error: 'title must be <= 200 chars' });
  }
  if (!description || typeof description !== 'string' || description.trim().length === 0) {
    return res.status(400).json({ error: 'description is required' });
  }
  if (description.length > 2000) {
    return res.status(400).json({ error: 'description must be <= 2000 chars' });
  }

  const latNum = Number(lat);
  const lngNum = Number(lng);
  if (!Number.isFinite(latNum) || latNum < -90 || latNum > 90) {
    return res.status(400).json({ error: 'lat must be a number in [-90, 90]' });
  }
  if (!Number.isFinite(lngNum) || lngNum < -180 || lngNum > 180) {
    return res.status(400).json({ error: 'lng must be a number in [-180, 180]' });
  }

  // Collect whitelisted extra fields. Anything else is dropped.
  const extra = {};
  for (const key of ALLOWED_EXTRA_KEYS) {
    if (req.body[key] != null && req.body[key] !== '') {
      extra[key] = String(req.body[key]).slice(0, 500);
    }
  }

  // Normalize for downstream handlers.
  req.validated = {
    title: title.trim(),
    description: description.trim(),
    lat: latNum,
    lng: lngNum,
    extra,
  };
  next();
}