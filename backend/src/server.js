import 'dotenv/config';
import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import morgan from 'morgan';

import { connectDB } from './config/db.js';
import healthRouter from './routes/health.js';
import issuesRouter from './routes/issues.js';
import { errorHandler } from './middleware/errorHandler.js';
import { log, error as logError } from './utils/logger.js';

const PORT = Number(process.env.PORT) || 5000;
const FRONTEND_ORIGIN = process.env.FRONTEND_ORIGIN || 'http://localhost:3000';

const app = express();

// Security headers. Allow images from our S3 public base so the frontend can
// render them via <img src=...> without CORS issues.
app.use(
  helmet({
    contentSecurityPolicy: false, // tighten when we know the deployment host
    crossOriginResourcePolicy: { policy: 'cross-origin' },
  })
);

app.use(
  cors({
    origin: FRONTEND_ORIGIN,
    credentials: false,
  })
);

app.use(morgan(process.env.NODE_ENV === 'production' ? 'combined' : 'dev'));

// JSON for non-multipart routes (upvote, health). Multipart routes use multer.
app.use(express.json({ limit: '100kb' }));

app.get('/', (_req, res) => {
  res.json({
    name: 'Jaagruk API',
    version: '1.0.0',
    docs: '/api/health',
  });
});

app.use('/api/health', healthRouter);
app.use('/api/issues', issuesRouter);

// 404 for unknown /api/* paths
app.use((req, res, next) => {
  if (req.path.startsWith('/api/')) {
    return res.status(404).json({ error: 'Not found' });
  }
  next();
});

app.use(errorHandler);

async function start() {
  try {
    await connectDB();
    app.listen(PORT, () => log(`listening on http://localhost:${PORT}`));
  } catch (err) {
    logError('startup failed:', err.message);
    process.exit(1);
  }
}

start();
