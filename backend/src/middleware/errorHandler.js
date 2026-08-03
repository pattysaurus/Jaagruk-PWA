/**
 * Central error handler. Keeps route handlers free of try/catch noise and
 * produces consistent JSON error responses. Always returns a `message` field
 * plus a stable `code` for client-side handling.
 */
// eslint-disable-next-line no-unused-vars
export function errorHandler(err, _req, res, _next) {
  // Multer-specific errors
  if (err?.name === 'MulterError') {
    return res.status(400).json({ code: 'upload_error', message: err.message });
  }

  // Mongoose validation
  if (err?.name === 'ValidationError') {
    return res.status(400).json({ code: 'validation_error', message: err.message });
  }

  // Duplicate key (e.g. vote uniqueness)
  if (err?.code === 11000) {
    return res.status(409).json({ code: 'duplicate', message: 'Already recorded' });
  }

  // S3 / AWS errors tend to expose statusCode
  const status = typeof err?.$metadata?.httpStatusCode === 'number'
    ? err.$metadata.httpStatusCode
    : err?.statusCode;

  if (status && status >= 400 && status < 600) {
    return res.status(status).json({
      code: 'upstream_error',
      message: err.message || 'Upstream error',
    });
  }

  // Unknown - log so we can fix it; don't leak stack to client.
  // eslint-disable-next-line no-console
  console.error('[unhandled]', err);
  res.status(500).json({ code: 'internal_error', message: 'Internal server error' });
}
