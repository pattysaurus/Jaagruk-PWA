import 'dotenv/config';
import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import morgan from 'morgan';
import cookieParser from 'cookie-parser';
import { startJobProcessor } from './services/jobProcessor.js';
import { emitEvent, onEvent } from './utils/eventBus.js';

import { connectDB } from './config/db.js';
import healthRouter from './routes/health.js';
import issuesRouter from './routes/issues.js';
import eventsRouter from './routes/events.js';
import authRouter from './routes/auth.js';
import adminRouter from './routes/admin.js';
import draftsRouter from './routes/drafts.js';
import auditRouter from './routes/audit.js';
import { errorHandler } from './middleware/errorHandler.js';
import { log, error as logError } from './utils/logger.js';

const PORT = Number(process.env.PORT) || 5000;
const FRONTEND_ORIGIN = process.env.FRONTEND_ORIGIN || 'http://localhost:3000';

// Fail fast in production if JWT_SECRET is missing. In dev we let it slide
// so a fresh clone can boot — the signin/signup endpoints will throw at
// request time with a clear message instead.
if (process.env.NODE_ENV === 'production' && !process.env.JWT_SECRET) {
  // eslint-disable-next-line no-console
  console.error('[jaagruk] FATAL: JWT_SECRET is required in production');
  process.exit(1);
}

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
    credentials: true,
  })
);

app.use(morgan(process.env.NODE_ENV === 'production' ? 'combined' : 'dev'));
app.use(cookieParser());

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
app.use('/api/auth', authRouter);

app.use('/api/events', eventsRouter);

app.use('/api/issues', issuesRouter);
app.use('/api/drafts', draftsRouter);
app.use('/api/admin', adminRouter);
app.use('/api/admin/audit', auditRouter);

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
    startJobProcessor();
    app.listen(PORT, () => log(`listening on http://localhost:${PORT}`));
  } catch (err) {
    logError('startup failed:', err.message);
    process.exit(1);
  }
}

start();
