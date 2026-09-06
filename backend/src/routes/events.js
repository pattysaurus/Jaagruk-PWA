import express from 'express';
import { onEvent } from '../utils/eventBus.js';

const router = express.Router();

/**
 * SSE Endpoint for real-time updates.
 * Clients connect here to receive a stream of events.
 */
router.get('/', (req, res) => {
  // Set SSE headers
  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Connection', 'keep-alive');
  res.flushHeaders();

  // Send initial connection success message
  res.write('event: CONNECTION_ESTABLISHED\n');
  res.write('data: {"message": "Connected to Jaagruk real-time stream"}\n\n');

  // Listener function to push events to the client
  const handleWildcardEvent = ({ type, data }) => {
    res.write(`event: ${type}\n`);
    res.write(`data: ${JSON.stringify(data)}\n\n`);
  };

  // Subscribe to all events using the wildcard
  const unsubscribe = onEvent('*', handleWildcardEvent);

  // Heartbeat to keep connection alive (every 30s)
  const heartbeat = setInterval(() => {
    res.write(': heartbeat\n\n');
  }, 30000);

  // Clean up on connection close
  req.on('close', () => {
    clearInterval(heartbeat);
    unsubscribe();
  });
});

export default router;
