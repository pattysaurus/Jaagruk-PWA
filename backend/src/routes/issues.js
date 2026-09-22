import { Router } from 'express';
import { Issue } from '../models/Issue.js';
import { Vote } from '../models/Vote.js';
import { Comment } from '../models/Comment.js';
import { uploadImage, deleteImage } from '../services/storageService.js';
import { upload } from '../middleware/upload.js';
import { validateIssue } from '../middleware/validateIssue.js';
import { requireAuth } from '../middleware/auth.js';
import { legacyIssueLimiter, commentPostingLimiter } from '../middleware/rateLimit.js';
import { log } from '../utils/logger.js';
import { getResponsibleDepartment } from '../config/departments.js';
import { emitEvent } from '../utils/eventBus.js';

const router = Router();

/**
 * Shape an Issue doc for the API response. Includes `userId` so the frontend
 * can match issues against the current user's id (e.g. "my filed complaints").
 * Top-level `status` is the canonical field; `extra.status` is nulled out so
 * the frontend doesn't render it twice.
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

// POST /api/issues — authenticated citizens only.
router.post(
  '/',
  requireAuth,
  legacyIssueLimiter,
  upload.single('image'),
  validateIssue,
  async (req, res, next) => {
    let uploadedKey = null;
    try {
      const { title, description, lat, lng, extra } = req.validated;
      const file = req.file;

      const { key, url } = await uploadImage(file.buffer, file.mimetype, file.originalname);
      uploadedKey = key;
      const location = Issue.buildLocation(lat, lng);

      // Check for new account cooldown (Feature C)
      const COOLDOWN_HOURS = 24;
      const isNewAccount = (Date.now() - new Date(req.user.createdAt).getTime()) < COOLDOWN_HOURS * 60 * 60 * 1000;

      // userWhoReported is set server-side from the authenticated user — the
      // client can't pass it. Status is set on the schema to its default
      // ('Pending Verification') and only admins can change it.
      const department = getResponsibleDepartment(extra?.category, extra?.locality);
      const issue = await Issue.create({
        title,
        description,
        imageUrl: url,
        imageKey: key,
        location,
        userId: req.user._id,
        pendingModeration: isNewAccount,
        department,
        extra: {
          ...extra,
          userWhoReported: req.user.username,
        },
      });

      log('issue created', issue._id.toString(), 'by', req.user.username);
      const apiIssue = toApi(issue);
      emitEvent('NEW_ISSUE', apiIssue);
      res.status(201).json(apiIssue);
    } catch (err) {
      // If S3 succeeded but DB write failed, clean up the orphan object so we
      // don't leak storage. Best-effort - log and continue with the real error.
      if (uploadedKey) {
        try {
          await deleteImage(uploadedKey);
          log('cleaned up orphan S3 object', uploadedKey);
        } catch (cleanupErr) {
          // eslint-disable-next-line no-console
          console.error('[jaagruk] orphan cleanup failed', uploadedKey, cleanupErr.message);
        }
      }
      next(err);
    }
  }
);

// GET /api/issues — public (read-only feed).
router.get('/', async (req, res, next) => {
  try {
    const { near, q } = req.query;
    let query = { archived: { $ne: true }, deletedAt: null };
    let sort = { createdAt: -1 };
    let projection = {};

    if (q) {
      query.$text = { $search: q };
      projection = { score: { $meta: 'textScore' } };
      sort = { score: { $meta: 'textScore' } };
    }

    if (near) {
      const [lng, lat] = near.split(',').map(Number);
      const maxDistance = req.query.maxDistance ? Number(req.query.maxDistance) : 10000; // Default to 10km for map view

      if (isNaN(lng) || isNaN(lat)) {
        return res.status(400).json({ error: 'Invalid near coordinates' });
      }

      query.location = {
        $near: {
          $geometry: { type: 'Point', coordinates: [lng, lat] },
          $maxDistance: maxDistance,
        },
      };
    }

    const issues = await Issue.find(query, projection).sort(sort).lean();

    const shaped = await Promise.all(issues.map(async (doc) => {
      const [lng, lat] = doc.location?.coordinates ?? [];
      const { status: _extraStatus, ...extraRest } = doc.extra || {};

      const commentCount = await Comment.countDocuments({
        issueId: doc._id,
        isHidden: false
      });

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
        commentCount,
      };
    }));
    res.json(shaped);
  } catch (err) {
    next(err);
  }
});

// POST /api/issues/:id/upvote — authenticated. One vote per (issue, user).
router.post('/:id/upvote', requireAuth, async (req, res, next) => {
// ... (upvote logic)
// (I will use a larger snippet for replacement to avoid ambiguity)

  try {
    const userId = req.user._id;

    // Try to record the vote. Unique index rejects duplicates with 11000.
    try {
      await Vote.create({ issueId: req.params.id, userId });
    } catch (err) {
      if (err?.code === 11000) {
        return res.status(409).json({ error: 'Already upvoted' });
      }
      throw err;
    }

    const issue = await Issue.findByIdAndUpdate(
      req.params.id,
      { $inc: { votes: 1 } },
      { new: true }
    );
    if (!issue) {
      return res.status(404).json({ error: 'Issue not found' });
    }
    res.json({ id: issue._id.toString(), votes: issue.votes });
  } catch (err) {
    next(err);
  }
});

// POST /api/issues/:id/resolve-request — authenticated citizens.
router.post('/:id/resolve-request', requireAuth, async (req, res, next) => {
  try {
    const issue = await Issue.findByIdAndUpdate(
      req.params.id,
      { $set: { pendingResolution: true } },
      { new: true }
    );
    if (!issue) {
      return res.status(404).json({ error: 'Issue not found' });
    }
    res.json(toApi(issue));
  } catch (err) {
    next(err);
  }
});

// GET /api/issues/:id/comments — public.
router.get('/:id/comments', async (req, res, next) => {
  try {
    const comments = await Comment.find({
      issueId: req.params.id,
      isHidden: false
    })
    .populate('userId', 'username')
    .sort({ createdAt: 1 })
    .lean();

    res.json(comments);
  } catch (err) {
    next(err);
  }
});

// POST /api/issues/:id/comments — authenticated.
router.post('/:id/comments', requireAuth, commentPostingLimiter, async (req, res, next) => {
  try {
    const { text, parentId } = req.body;
    if (!text) {
      return res.status(400).json({ error: 'Comment text is required' });
    }

    const comment = await Comment.create({
      issueId: req.params.id,
      userId: req.user._id,
      parentId,
      text,
    });

    // Emit event for real-time update
    emitEvent('NEW_COMMENT', {
      issueId: req.params.id,
      comment: {
        _id: comment._id,
        text: comment.text,
        userId: { username: req.user.username },
        parentId: comment.parentId,
        createdAt: comment.createdAt
      }
    });

    res.status(201).json(comment);
  } catch (err) {
    next(err);
  }
});

export default router;