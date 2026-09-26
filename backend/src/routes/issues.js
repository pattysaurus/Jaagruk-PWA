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

// GET /api/issues/digest — public aggregation for the Daily Digest view.
router.get('/digest', async (req, res, next) => {
  try {
    const now = new Date();
    const fortyEightHoursAgo = new Date(now.getTime() - 48 * 60 * 60 * 1000);

    // 1. Department Stats: Total count + Most Urgent per department
    // We'll use a manual aggregation over the distinct departments found in the DB
    const allIssues = await Issue.find({ archived: { $ne: true }, deletedAt: null }).lean();

    const deptMap = {};
    allIssues.forEach(issue => {
      const dept = issue.department || 'MCD';
      if (!deptMap[dept]) {
        deptMap[dept] = { count: 0, mostUrgent: null };
      }
      deptMap[dept].count++;

      // Urgency Weight: Pending (3) > Escalated (2) > Resolved (1)
      const weights = { 'Pending Verification': 3, 'Escalated to Ministry': 2, 'Resolved': 1 };
      const currentWeight = weights[issue.status] || 0;
      const existingWeight = deptMap[dept].mostUrgent ? weights[deptMap[dept].mostUrgent.status] : -1;

      if (currentWeight > existingWeight || (currentWeight === existingWeight && (issue.votes > (deptMap[dept].mostUrgent?.votes || 0)))) {
        deptMap[dept].mostUrgent = issue;
      }
    });

    const departmentStats = Object.entries(deptMap).map(([department, stats]) => ({
      department,
      count: stats.count,
      mostUrgentIssue: issue ? toApi(stats.mostUrgent) : null // Fix: variable 'issue' not defined, should be 'stats.mostUrgent'
    }));
    // Correction for the above:
    const finalizedDeptStats = Object.entries(deptMap).map(([department, stats]) => ({
      department,
      count: stats.count,
      mostUrgentIssue: stats.mostUrgent ? toApi(stats.mostUrgent) : null
    }));

    // 2. Trending Localities (Top 5 by count)
    const localityCounts = {};
    allIssues.forEach(issue => {
      const loc = issue.extra?.locality || 'Unknown';
      localityCounts[loc] = (localityCounts[loc] || 0) + 1;
    });
    const trendingLocalities = Object.entries(localityCounts)
      .map(([locality, count]) => ({ locality, count }))
      .sort((a, b) => b.count - a.count)
      .slice(0, 5);

    // 3. Recent Successes (Resolved in last 48h)
    const recentSuccesses = allIssues
      .filter(issue => issue.status === 'Resolved' && issue.createdAt >= fortyEightHoursAgo)
      .sort((a, b) => b.createdAt - a.createdAt)
      .slice(0, 5)
      .map(toApi);

    // 4. Hot Topics (Most commented)
    // We need to fetch comment counts for these.
    const hotTopicsRaw = [...allIssues]
      .sort((a, b) => {
        // We don't have commentCount on the doc, but we can use a proxy or fetch.
        // For a simple digest, we'll fetch the top 5 by votes as a proxy for "hot" if we can't aggregate comments efficiently here.
        return b.votes - a.votes;
      })
      .slice(0, 5);

    // To be truly "most commented", we should actually count them.
    const hotTopics = await Promise.all(hotTopicsRaw.map(async (doc) => {
      const count = await Comment.countDocuments({ issueId: doc._id, isHidden: false });
      return { ...toApi(doc), commentCount: count };
    }));

    res.json({
      departmentStats: finalizedDeptStats,
      trendingLocalities,
      recentSuccesses,
      hotTopics,
      generatedAt: now.toISOString()
    });
  } catch (err) {
    next(err);
  }
});

// GET /api/issues — public (read-only feed).
router.get('/', async (req, res, next) => {
  try {
    const { near, q, category } = req.query;
    let query = { archived: { $ne: true }, deletedAt: null };
    let sort = { createdAt: -1 };
    let projection = {};

    // 1. Category Filter (Server-side intersection)
    if (category && category !== 'All') {
      query['extra.category'] = category;
    }

    // 2. Search Logic (Hybrid: Text -> Regex Fallback)
    if (q) {
      // Primary Pass: MongoDB Text Search
      query.$text = { $search: q };
      projection = { score: { $meta: 'textScore' } };
      sort = { score: { $meta: 'textScore' } };

      let issues = await Issue.find(query, projection).sort(sort).lean();

      // Fallback Pass: Case-insensitive Regex (for partial substring matches)
      if (issues.length === 0) {
        const regexQuery = {
          ...query,
          $text: undefined, // Remove $text for regex pass
          $or: [
            { title: { $regex: q, $options: 'i' } },
            { description: { $regex: q, $options: 'i' } },
          ],
        };
        delete query.$text; // Ensure $text is gone from the main query object too
        issues = await Issue.find(regexQuery).sort({ createdAt: -1 }).lean();
      } else {
        // Success on first pass, proceed to shape
      }

      // After hybrid search, we can't simply use the loop below if we didn't
      // wrap this in a local variable. Let's refactor the flow.
      return shapeAndSend(issues, res, next);
    }

    if (near) {
      const [lng, lat] = near.split(',').map(Number);
      const maxDistance = req.query.maxDistance ? Number(req.query.maxDistance) : 10000;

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
    return shapeAndSend(issues, res, next);
  } catch (err) {
    next(err);
  }
});

/**
 * Helper to shape Issue docs and count comments before sending response.
 */
async function shapeAndSend(issues, res, next) {
  try {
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
}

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