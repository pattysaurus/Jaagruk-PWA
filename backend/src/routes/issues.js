import { Router } from 'express';
import { Issue } from '../models/Issue.js';
import { Vote } from '../models/Vote.js';
import { uploadImage, deleteImage } from '../services/storageService.js';
import { upload } from '../middleware/upload.js';
import { validateIssue } from '../middleware/validateIssue.js';
import { log } from '../utils/logger.js';

const router = Router();

/**
 * Shape an Issue doc for the API response. The frontend today expects the
 * fields the in-memory state used (id, title, description, image, location,
 * votes, createdAt, imageKey for S3 deletion later, plus the flexible
 * `extra` bag of category/address/locality/etc.).
 */
function toApi(issue) {
  const [lng, lat] = issue.location?.coordinates ?? [];
  return {
    id: issue._id.toString(),
    title: issue.title,
    description: issue.description,
    image: issue.imageUrl,
    imageKey: issue.imageKey,
    location: { lat, lng },
    votes: issue.votes,
    createdAt: issue.createdAt.toISOString(),
    flags: issue.flags,
    extra: issue.extra || {},
  };
}

// POST /api/issues
router.post('/', upload.single('image'), validateIssue, async (req, res, next) => {
  let uploadedKey = null;
  try {
    const { title, description, lat, lng, extra } = req.validated;
    const file = req.file;

    const { key, url } = await uploadImage(file.buffer, file.mimetype, file.originalname);
    uploadedKey = key;
    const location = Issue.buildLocation(lat, lng);

    const issue = await Issue.create({
      title,
      description,
      imageUrl: url,
      imageKey: key,
      location,
      extra,
    });

    log('issue created', issue._id.toString());
    res.status(201).json(toApi(issue));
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
});

// GET /api/issues
router.get('/', async (_req, res, next) => {
  try {
    const issues = await Issue.find({}).sort({ createdAt: -1 }).lean();
    const shaped = issues.map((doc) => {
      const [lng, lat] = doc.location?.coordinates ?? [];
      return {
        id: doc._id.toString(),
        title: doc.title,
        description: doc.description,
        image: doc.imageUrl,
        imageKey: doc.imageKey,
        location: { lat, lng },
        votes: doc.votes,
        createdAt: doc.createdAt.toISOString(),
        flags: doc.flags,
        extra: doc.extra || {},
      };
    });
    res.json(shaped);
  } catch (err) {
    next(err);
  }
});

// POST /api/issues/:id/upvote
// One vote per (issue, voter-hash). Same client cannot double-vote.
router.post('/:id/upvote', async (req, res, next) => {
  try {
    const voterHash = Vote.hashVoter(req);

    // Try to record the vote. Unique index will reject duplicates with 11000.
    try {
      await Vote.create({ issueId: req.params.id, voterHash });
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

export default router;
