import multer from 'multer';

const MAX_MB = Number(process.env.MAX_UPLOAD_MB) || 5;
const MAX_BYTES = MAX_MB * 1024 * 1024;

const ALLOWED = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/gif']);

/**
 * In-memory multer. We need the buffer to forward to S3; the frontend
 * already compresses to 800px / 70% JPEG so payloads stay small.
 */
export const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_BYTES, files: 1 },
  fileFilter: (_req, file, cb) => {
    if (!ALLOWED.has(file.mimetype)) {
      return cb(new Error(`Unsupported image type: ${file.mimetype}`));
    }
    cb(null, true);
  },
});
