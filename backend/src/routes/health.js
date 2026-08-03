import { Router } from 'express';
import mongoose from 'mongoose';

const router = Router();

router.get('/', (_req, res) => {
  const dbStateMap = ['disconnected', 'connected', 'connecting', 'disconnecting'];
  res.json({
    status: 'ok',
    uptime: process.uptime(),
    db: {
      state: dbStateMap[mongoose.connection.readyState] ?? 'unknown',
    },
    timestamp: new Date().toISOString(),
  });
});

export default router;
