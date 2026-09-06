import { Router } from 'express';
import { Draft } from '../models/Draft.js';
import { Issue } from '../models/Issue.js';
import { FilterRejection } from '../models/FilterRejection.js';
import { ValidationJob } from '../models/ValidationJob.js';
import { requireAuth } from '../middleware/auth.js';
import { upload } from '../middleware/upload.js';
import {
  draftCaptureHourlyLimiter,
  draftCaptureDailyLimiter,
  draftSubmitLimiter
} from '../middleware/rateLimit.js';
import * as storage from '../services/storageService.js';
import * as validator from '../services/imageValidationService.js';
import * as langFilter from '../services/languageFilterService.js';
import { getResponsibleDepartment } from '../config/departments.js';
import { log } from '../utils/logger.js';
import { recordAudit } from '../utils/audit.js';

const router = Router();

// POST /api/drafts - Capture a photo and save as draft
router.post('/',
  requireAuth,
  draftCaptureHourlyLimiter,
  draftCaptureDailyLimiter,
  upload.single('image'),
  async (req, res, next) => {
  try {
    const { lat, lng } = req.body || {};
    const file = req.file;

    if (!file) {
      return res.status(400).json({ code: 'missing_image', message: 'Image is required' });
    }
    if (!lat || !lng) {
      return res.status(400).json({ code: 'missing_location', message: 'Latitude and longitude are required' });
    }

    // 1. Image Validation (Feature A)
    const { isStale, date } = await validator.checkRecency(file.buffer);
    const hash = await validator.generatepHash(file.buffer);

    // Check for duplicates within 500m radius
    const nearbyIssues = await Issue.find({
      location: {
        $near: {
          $geometry: { type: 'Point', coordinates: [Number(lng), Number(lat)] },
          $maxDistance: 500,
        },
      },
    });

    const duplicate = nearbyIssues.find(i =>
      validator.computeHammingDistance(hash, i.imageHash) <= 5
    );

    // 2. Upload to S3 under 'drafts' folder
    const { key, url } = await storage.uploadImage(
      file.buffer,
      file.mimetype,
      file.originalname,
      'drafts'
    );

    // 3. Create Draft document
    const DRAFT_SOFT_CAP = 10;
    const activeDrafts = await Draft.find({ userId: req.user._id, status: 'active' }).sort({ createdAt: 1 });

    if (activeDrafts.length >= DRAFT_SOFT_CAP) {
      const oldest = activeDrafts[0];
      await storage.deleteImage(oldest.imageKey);
      await Draft.deleteOne({ _id: oldest._id });
      log('draft cap reached: purged oldest', oldest._id.toString());
    }

    const expiresAt = new Date();
    expiresAt.setHours(expiresAt.getHours() + 24);

    const draft = await Draft.create({
      userId: req.user._id,
      imageKey: key,
      imageHash: hash,
      location: {
        type: 'Point',
        coordinates: [Number(lng), Number(lat)],
      },
      expiresAt,
      status: 'active',
    });

    log('draft created', draft._id.toString(), 'by', req.user.username);
    res.status(201).json({
      id: draft._id,
      imageKey: draft.imageKey,
      imageUrl: url,
      expiresAt: draft.expiresAt,
      isStale,
      captureDate: date,
      isPossibleDuplicate: !!duplicate,
      duplicateIssueId: duplicate?._id,
    });
  } catch (err) {
    next(err);
  }
});

// GET /api/drafts/me - List user's active drafts
router.get('/me', requireAuth, async (req, res, next) => {
  try {
    const drafts = await Draft.find({
      userId: req.user._id,
      status: 'active',
    }).sort({ createdAt: -1 });

    const results = drafts.map(d => ({
      id: d._id,
      imageKey: d.imageKey,
      imageUrl: storage.publicUrl(d.imageKey),
      location: { lat: d.location.coordinates[1], lng: d.location.coordinates[0] },
      createdAt: d.createdAt,
      expiresAt: d.expiresAt,
      imageHash: d.imageHash,
    }));

    res.json(results);
  } catch (err) {
    next(err);
  }
});

// POST /api/drafts/:id/submit - Promote draft to a real issue
router.post('/:id/submit',
  requireAuth,
  draftSubmitLimiter,
  async (req, res, next) => {
  try {
    const { title, description, category, address, locality } = req.body || {};
    const draftId = req.params.id;

    const draft = await Draft.findOne({ _id: draftId, userId: req.user._id, status: 'active' });
    if (!draft) {
      return res.status(404).json({ code: 'draft_not_found', message: 'Active draft not found' });
    }

    if (!title || !description) {
      return res.status(400).json({ code: 'validation_error', message: 'Title and description are required' });
    }

    // 1. Abusive Language Filter (Feature E)
    const titleAnalysis = await langFilter.filterText(title);
    const descAnalysis = await langFilter.filterText(description);

    if (titleAnalysis.isToxic || descAnalysis.isToxic) {
      // Log rejections for tuning (Feature E)
      const rejections = [];
      if (titleAnalysis.isToxic) {
        rejections.push(FilterRejection.create({
          userId: req.user._id,
          text: title,
          field: 'title',
          toxicityScore: titleAnalysis.toxicityScore,
          flaggedWords: titleAnalysis.flaggedWords,
        }));
      }
      if (descAnalysis.isToxic) {
        rejections.push(FilterRejection.create({
          userId: req.user._id,
          text: description,
          field: 'description',
          toxicityScore: descAnalysis.toxicityScore,
          flaggedWords: descAnalysis.flaggedWords,
        }));
      }
      await Promise.all(rejections);

      return res.status(400).json({
        code: 'abusive_content',
        message: 'Your report contains too much abusive language. Please rephrase and try again.',
      });
    }

    // 2. Move image from 'drafts/' to 'issues/'
    const newKey = `issues/${draft.imageKey.split('/').pop()}`;
    await storage.copyImage(draft.imageKey, newKey);
    await storage.deleteImage(draft.imageKey);

    // Check for new account cooldown (Feature C)
    const COOLDOWN_HOURS = 24;
    const isNewAccount = (Date.now() - new Date(req.user.createdAt).getTime()) < COOLDOWN_HOURS * 60 * 60 * 1000;

    // 3. Create the Issue
    const department = getResponsibleDepartment(category, locality);

    const issue = await Issue.create({
      userId: req.user._id,
      title: titleAnalysis.filteredText,
      description: descAnalysis.filteredText,
      imageKey: newKey,
      image: storage.publicUrl(newKey),
      location: {
        type: 'Point',
        coordinates: draft.location.coordinates,
      },
      status: 'Pending Verification',
      imageHash: draft.imageHash,
      pendingModeration: isNewAccount,
      department,
      extra: {
        category,
        address,
        locality,
        userWhoReported: req.user.username,
      },
    });

    // 4. Mark draft as submitted
    draft.status = 'submitted';
    draft.submittedIssueId = issue._id;
    await draft.save();

    // Enqueue AI Validation Job (Feature L)
    await ValidationJob.create({
      issueId: issue._id,
      status: 'pending',
    });

    log('draft submitted as issue', issue._id.toString());
    res.status(201).json({ issueId: issue._id });
  } catch (err) {
    next(err);
  }
});

// DELETE /api/drafts/:id - Discard a draft
router.delete('/:id', requireAuth, async (req, res, next) => {
  try {
    const draft = await Draft.findOne({ _id: req.params.id, userId: req.user._id });
    if (!draft) {
      return res.status(404).json({ code: 'draft_not_found', message: 'Draft not found' });
    }

    // Delete image from S3
    await storage.deleteImage(draft.imageKey);

    // Update status to discarded
    draft.status = 'discarded';
    await draft.save();

    res.status(204).end();
  } catch (err) {
    next(err);
  }
});

export default router;
