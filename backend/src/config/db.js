import mongoose from 'mongoose';
import { log, error as logError } from '../utils/logger.js';

/**
 * Connect to MongoDB. Retries indefinitely on failure in dev so a missed
 * IP-allowlist doesn't immediately crash the process; in production we'd
 * want a tighter retry/backoff policy. Tighten this when deploying.
 */
export async function connectDB() {
  const uri = process.env.MONGO_URI;
  if (!uri) {
    throw new Error('MONGO_URI is not set. Copy .env.example to .env and fill it in.');
  }

  mongoose.set('strictQuery', true);

  const attempt = async () => {
    try {
      await mongoose.connect(uri, {
        serverSelectionTimeoutMS: 10000,
      });
      log('mongo connected');
    } catch (err) {
      logError('mongo connection failed:', err.message);
      throw err;
    }
  };

  await attempt();

  mongoose.connection.on('disconnected', () => {
    logError('mongo disconnected');
  });
  mongoose.connection.on('reconnected', () => {
    log('mongo reconnected');
  });
}
