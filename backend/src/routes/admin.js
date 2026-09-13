import { Router } from 'express';
import { Issue, ISSUE_STATUSES } from '../models/Issue.js';
import { User } from '../models/User.js';
import { AuditEvent } from '../models/AuditEvent.js';
import { Comment } from '../models/Comment.js';
import { deleteImage } from '../services/storageService.js';
import { requireAuth, requireAdmin } from '../middleware/auth.js';
import { log } from '../utils/logger.js';
import { recordAudit } from '../utils/audit.js';
import { emitEvent } from '../utils/eventBus.js';

const router = Router();

// All admin endpoints require a logged-in admin. requireAuth first (so we
// know the user exists), then requireAdmin (so we know they're an admin).
// We use this combo on every route instead of just requireAdmin because
// requireAdmin assumes req.user was already populated.
router.use(requireAuth, requireAdmin);

/**
 * Shape an Issue doc for the API response. The admin view returns the same
 * shape as the citizen view plus the `status` field at the top level (was
 * previously buried inside `extra.status`). We null out extra.status so the
 * frontend doesn't render it twice.
 */
function toApi(issue) {
  const [lng, lat] = issue.location?.coordinates ?? [];
  const { status: _extraStatus, ...extraRest } = issue.extra || {};
  return {
    id: issue._id.toString(),
    userId: issue.userId?.toString() ?? null,
    title: issue.title,
    description: issue.description,
    image: issue.imageUrl,
    imageKey: issue.imageKey,
    location: { lat, lng },
    votes: issue.votes,
    status: issue.status,
    createdAt: issue.createdAt.toISOString(),
    flags: issue.flags,
    extra: extraRest,
  };
}

// GET /api/admin/audit — read-only timeline of admin actions.
router.get('/audit', async (req, res, next) => {
  try {
    const { limit = 50, offset = 0 } = req.query;
    const events = await AuditEvent.find({})
      .sort({ createdAt: -1 })
      .skip(Number(offset))
      .limit(Number(limit))
      .populate('actorId', 'username role')
      .lean();

    const shaped = events.map(e => ({
      id: e._id.toString(),
      actor: e.actorId ? {
        id: e.actorId._id.toString(),
        username: e.actorId.username
      } : null,
      action: e.action,
      targetType: e.targetType,
      targetId: e.targetId.toString(),
      meta: e.meta,
      createdAt: e.createdAt.toISOString(),
    }));

    res.json(shaped);
  } catch (err) {
    next(err);
  }
});

// GET /api/admin/issues — list everything. Admin needs the full picture
// including flagged content and posts by banned authors.
router.get('/issues', async (req, res, next) => {
  try {
    const { department, pendingResolution, includeDeleted } = req.query;
    const query = {};
    if (department) query.department = department;
    if (pendingResolution === 'true') query.pendingResolution = true;
    if (includeDeleted !== 'true') query.deletedAt = null;

    const issues = await Issue.find(query).sort({ createdAt: -1 }).lean();
    const shaped = issues.map((doc) => {
      const [lng, lat] = doc.location?.coordinates ?? [];
      const { status: _extraStatus, ...extraRest } = doc.extra || {};
      return {
        id: doc._id.toString(),
        userId: doc.userId?.toString() ?? null,
        title: doc.title,
        description: doc.description,
        image: doc.imageUrl,
        imageKey: doc.imageKey,
        location: { lat, lng },
        votes: doc.votes,
        status: doc.status,
        createdAt: doc.createdAt.toISOString(),
        flags: doc.flags,
        extra: extraRest,
      };
    });
    res.json(shaped);
  } catch (err) {
    next(err);
  }
});

// PATCH /api/admin/issues/:id/status — change moderation status.
router.patch('/issues/:id/status', async (req, res, next) => {
  try {
    const { status } = req.body || {};
    if (!status || !ISSUE_STATUSES.includes(status)) {
      return res.status(400).json({
        code: 'validation_error',
        message: `status must be one of: ${ISSUE_STATUSES.join(', ')}`,
      });
    }

    const issue = await Issue.findByIdAndUpdate(
      req.params.id,
      {
        $set: {
          status,
          ...(status === 'Resolved' ? { pendingResolution: false } : {})
        }
      },
      { new: true }
    );
    if (!issue) {
      return res.status(404).json({ code: 'not_found', message: 'Issue not found' });
    }

    await recordAudit({
      actorId: req.user._id,
      action: 'status_change',
      targetType: 'Issue',
      targetId: issue._id,
      meta: { newStatus: status },
    });

    emitEvent('ISSUE_STATUS_CHANGED', {
      id: issue._id.toString(),
      status: status
    });

    log('admin', req.user.username, 'set status', status, 'on issue', issue._id.toString());
    res.json(toApi(issue));
  } catch (err) {
    next(err);
  }
});

// DELETE /api/admin/issues/:id — soft delete.
// S3 images are preserved until hard-delete cron cleans them up.
router.delete('/issues/:id', async (req, res, next) => {
  try {
    const issue = await Issue.findByIdAndUpdate(
      req.params.id,
      {
        $set: {
          deletedAt: new Date(),
          deletedBy: req.user._id,
        },
      },
      { new: true }
    );
    if (!issue) {
      return res.status(404).json({ code: 'not_found', message: 'Issue not found' });
    }

    await recordAudit({
      actorId: req.user._id,
      action: 'soft_delete_issue',
      targetType: 'Issue',
      targetId: issue._id,
    });

    log('admin', req.user.username, 'soft-deleted issue', issue._id.toString());
    res.status(204).end();
  } catch (err) {
    next(err);
  }
});

// POST /api/admin/issues/:id/restore — restore a soft-deleted issue.
router.post('/issues/:id/restore', async (req, res, next) => {
  try {
    const issue = await Issue.findByIdAndUpdate(
      req.params.id,
      {
        $set: {
          deletedAt: null,
          deletedBy: null,
        },
      },
      { new: true }
    );
    if (!issue) {
      return res.status(404).json({ code: 'not_found', message: 'Issue not found' });
    }

    await recordAudit({
      actorId: req.user._id,
      action: 'restore_issue',
      targetType: 'Issue',
      targetId: issue._id,
    });

    log('admin', req.user.username, 'restored issue', issue._id.toString());
    res.json(toApi(issue));
  } catch (err) {
    next(err);
  }
});

// PATCH /api/admin/issues/:id/flags — toggle aiGenerated flag.
router.patch('/issues/:id/flags', async (req, res, next) => {
  try {
    const { aiGenerated } = req.body || {};
    if (typeof aiGenerated !== 'boolean') {
      return res.status(400).json({
        code: 'validation_error',
        message: 'aiGenerated must be a boolean',
      });
    }

    const issue = await Issue.findByIdAndUpdate(
      req.params.id,
      { $set: { 'flags.aiGenerated': aiGenerated } },
      { new: true }
    );
    if (!issue) {
      return res.status(404).json({ code: 'not_found', message: 'Issue not found' });
    }

    await recordAudit({
      actorId: req.user._id,
      action: 'toggle_ai_flag',
      targetType: 'Issue',
      targetId: issue._id,
      meta: { aiGenerated },
    });

    log('admin', req.user.username, 'set aiGenerated=', aiGenerated, 'on issue', issue._id.toString());
    res.json(toApi(issue));
  } catch (err) {
    next(err);
  }
});

// GET /api/admin/users — list users + per-user issue stats.
// We aggregate separately from the user list so we don't N+1 the issues
// collection. Two queries total.
router.get('/users', async (_req, res, next) => {
  try {
    const users = await User.find({})
      .sort({ createdAt: -1 })
      .lean();

    // Aggregate issue counts + total upvotes grouped by userId.
    const stats = await Issue.aggregate([
      {
        $group: {
          _id: '$userId',
          issueCount: { $sum: 1 },
          totalUpvotes: { $sum: '$votes' },
        },
      },
    ]);
    const statsByUser = new Map(
      stats.map((s) => [s._id?.toString(), s])
    );

    const shaped = users.map((u) => {
      // Strip the same sensitive fields buildPublic does — passwordHash +
      // bannedBy (admin user id) — but inline because we don't have the
      // static method available on lean docs.
      const { passwordHash: _ph, bannedBy: _bb, __v, ...rest } = u;
      const s = statsByUser.get(u._id.toString());
      return {
        id: u._id.toString(),
        username: u.username,
        role: u.role,
        ageBracket: u.ageBracket,
        locality: u.locality,
        isBanned: !!u.isBanned,
        bannedAt: u.bannedAt || null,
        bannedReason: u.bannedReason || null,
        createdAt: u.createdAt,
        issueCount: s?.issueCount ?? 0,
        totalUpvotesReceived: s?.totalUpvotes ?? 0,
      };
    });
    res.json(shaped);
  } catch (err) {
    next(err);
  }
});

// DELETE /api/admin/users/:id — soft delete a user.
router.delete('/users/:id', async (req, res, next) => {
  try {
    const target = await User.findByIdAndUpdate(
      req.params.id,
      {
        $set: {
          deletedAt: new Date(),
          deletedBy: req.user._id,
        },
      },
      { new: true }
    );
    if (!target) {
      return res.status(404).json({ code: 'not_found', message: 'User not found' });
    }

    await recordAudit({
      actorId: req.user._id,
      action: 'soft_delete_user',
      targetType: 'User',
      targetId: target._id,
    });

    log('admin', req.user.username, 'soft-deleted user', target.username);
    res.status(204).end();
  } catch (err) {
    next(err);
  }
});

// POST /api/admin/users/:id/restore — restore a soft-deleted user.
router.post('/users/:id/restore', async (req, res, next) => {
  try {
    const target = await User.findByIdAndUpdate(
      req.params.id,
      {
        $set: {
          deletedAt: null,
          deletedBy: null,
        },
      },
      { new: true }
    );
    if (!target) {
      return res.status(404).json({ code: 'not_found', message: 'User not found' });
    }

    await recordAudit({
      actorId: req.user._id,
      action: 'restore_user',
      targetType: 'User',
      targetId: target._id,
    });

    log('admin', req.user.username, 'restored user', target.username);
    res.json(User.buildPublic(target));
  } catch (err) {
    next(err);
  }
});

// PATCH /api/admin/users/:id/ban — toggle ban state.
// Cannot ban other admins (would let admins lock each other out).
router.patch('/users/:id/ban', async (req, res, next) => {
  try {
    const { banned, reason } = req.body || {};

    if (typeof banned !== 'boolean') {
      return res.status(400).json({
        code: 'validation_error',
        message: 'banned must be a boolean',
      });
    }

    if (banned && typeof reason === 'string' && reason.length > 500) {
      return res.status(400).json({
        code: 'validation_error',
        message: 'reason must be <= 500 chars',
      });
    }

    const target = await User.findById(req.params.id);
    if (!target) {
      return res.status(404).json({ code: 'not_found', message: 'User not found' });
    }

    if (target.role === 'admin') {
      return res.status(422).json({
        code: 'cannot_ban_admin',
        message: 'Admins cannot be banned',
      });
    }

    // No-op ban if the requested state matches current state — return early
    // without bumping bannedAt or rewriting reason.
    if (target.isBanned === banned) {
      return res.json(User.buildPublic(target));
    }

    if (banned) {
      target.isBanned = true;
      target.bannedAt = new Date();
      target.bannedBy = req.user._id;
      target.bannedReason = typeof reason === 'string' && reason.trim() ? reason.trim() : null;
    } else {
      target.isBanned = false;
      target.bannedAt = null;
      target.bannedBy = null;
      target.bannedReason = null;
    }
    await target.save();

    await recordAudit({
      actorId: req.user._id,
      action: banned ? 'user_ban' : 'user_unban',
      targetType: 'User',
      targetId: target._id,
      meta: { reason: target.bannedReason },
    });

    log(
      'admin',
      req.user.username,
      banned ? 'banned' : 'unbanned',
      target.username,
      target.bannedReason ? `reason="${target.bannedReason}"` : ''
    );
    res.json(User.buildPublic(target));
  } catch (err) {
    next(err);
  }
});

// PATCH /api/admin/comments/:id/hide — mark a comment as hidden.
router.patch('/comments/:id/hide', async (req, res, next) => {
  try {
    const comment = await Comment.findByIdAndUpdate(
      req.params.id,
      { $set: { isHidden: true, hiddenBy: req.user._id } },
      { new: true }
    );
    if (!comment) {
      return res.status(404).json({ code: 'not_found', message: 'Comment not found' });
    }

    await recordAudit({
      actorId: req.user._id,
      action: 'hide_comment',
      targetType: 'Comment',
      targetId: comment._id,
    });

    log('admin', req.user.username, 'hid comment', comment._id.toString());
    res.json({ success: true, id: comment._id });
  } catch (err) {
    next(err);
  }
});

export default router;