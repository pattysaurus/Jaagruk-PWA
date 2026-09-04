import { Router } from 'express';
import { AuditEvent } from '../models/AuditEvent.js';
import { requireAuth, requireAdmin } from '../middleware/auth.js';
import { log } from '../utils/logger.js';

const router = Router();

// All audit routes require admin privileges
router.use(requireAuth, requireAdmin);

// GET /api/admin/audit - Retrieve the audit timeline
router.get('/', async (_req, res, next) => {
  try {
    // Fetch audit events with the actor (admin) info
    const events = await AuditEvent.find({})
      .populate('actorId', 'username')
      .sort({ createdAt: -1 })
      .limit(100);

    const shaped = events.map(e => ({
      id: e._id,
      actor: e.actorId?.username || 'Unknown Admin',
      action: e.action,
      targetType: e.targetType,
      targetId: e.targetId,
      meta: e.meta,
      createdAt: e.createdAt,
    }));

    res.json(shaped);
  } catch (err) {
    next(err);
  }
});

export default router;
