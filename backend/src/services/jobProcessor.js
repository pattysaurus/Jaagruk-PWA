import { ValidationJob } from '../models/ValidationJob.js';
import { Issue } from '../models/Issue.js';
import { User } from '../models/User.js';
import { validateIssueContent } from './aiValidationService.js';
import { deleteImage } from './storageService.js';
import { log } from '../utils/logger.js';
import { recordAudit } from '../utils/audit.js';

/**
 * Background processor for AI Issue Validation (Feature L).
 * Runs on a loop to process pending validation jobs.
 */

async function processAutoArchive() {
  const thirtyDaysAgo = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);
  const result = await Issue.updateMany(
    {
      status: 'Resolved',
      archived: false,
      updatedAt: { $lt: thirtyDaysAgo },
    },
    { $set: { archived: true } }
  );
  if (result.modifiedCount > 0) {
    log(`Auto-archived ${result.modifiedCount} resolved issues`);
  }
}

async function processAutoDecay() {
  const fourteenDaysAgo = new Date(Date.now() - 14 * 24 * 60 * 60 * 1000);
  const result = await Issue.updateMany(
    {
      votes: { $lt: 2 },
      archived: false,
      updatedAt: { $lt: fourteenDaysAgo },
    },
    { $set: { archived: true } }
  );
  if (result.modifiedCount > 0) {
    log(`Auto-decayed ${result.modifiedCount} low-vote issues`);
  }
}

async function processHardDeletes() {
  const thirtyDaysAgo = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);

  // 1. Hard-delete Issues + S3 cleanup
  const deletedIssues = await Issue.find({ deletedAt: { $lt: thirtyDaysAgo } }).lean();
  for (const issue of deletedIssues) {
    try {
      if (issue.imageKey) {
        await deleteImage(issue.imageKey);
      }
      await Issue.deleteOne({ _id: issue._id });
      await recordAudit({
        actorId: null, // System action
        action: 'hard_delete_issue',
        targetType: 'Issue',
        targetId: issue._id,
      });
    } catch (err) {
      log('Hard-delete failed for issue', issue._id.toString(), err.message);
    }
  }

  // 2. Hard-delete Users
  const deletedUsers = await User.find({ deletedAt: { $lt: thirtyDaysAgo } }).lean();
  for (const user of deletedUsers) {
    try {
      await User.deleteOne({ _id: user._id });
      await recordAudit({
        actorId: null, // System action
        action: 'hard_delete_user',
        targetType: 'User',
        targetId: user._id,
      });
    } catch (err) {
      log('Hard-delete failed for user', user._id.toString(), err.message);
    }
  }
}

export async function processValidationJobs() {

  const job = await ValidationJob.findOne({ status: 'pending' }).sort({ createdAt: 1 });

  if (!job) return;

  try {
    await ValidationJob.updateOne({ _id: job._id }, { status: 'processing' });

    const issue = await Issue.findById(job.issueId);
    if (!issue) {
      await ValidationJob.updateOne({ _id: job._id }, { status: 'completed' });
      return;
    }

    const result = await validateIssueContent(issue);

    if (result) {
      const updates = {
        'flags.nsfw': result.isNsfw,
        'flags.validationConfidence': result.confidence,
        'flags.validationNote': result.note,
      };

      if (result.autoCorrected) {
        updates['flags.autoCorrected'] = true;
        updates['title'] = result.suggestedTitle || issue.title;
        updates['extra.category'] = result.suggestedCategory || issue.extra?.category;

        // Log auto-correction in Audit Log (Feature I)
        await recordAudit({
          actorId: null, // System action
          action: 'ai_autocorrect',
          targetType: 'Issue',
          targetId: issue._id,
          meta: {
            oldCategory: issue.extra?.category,
            newCategory: result.suggestedCategory,
            oldTitle: issue.title,
            newTitle: result.suggestedTitle,
          },
        });
      }

      await Issue.findByIdAndUpdate(issue._id, { $set: updates });
      await ValidationJob.updateOne({ _id: job._id }, { status: 'completed' });
      log('AI validation completed', issue._id.toString());
    } else {
      throw new Error('AI validation returned no result');
    }
  } catch (err) {
    log('Job processing failed', `Job ${job._id}: ${err.message}`);
    await ValidationJob.updateOne({
      _id: job._id,
      $set: { status: 'failed', lastError: err.message },
      $inc: { attempts: 1 },
    });
  }
}

export function startJobProcessor(intervalMs = 30000) {
  log('Starting AI validation job processor...');
  setInterval(async () => {
    try {
      await processValidationJobs();
      await processAutoArchive();
      await processAutoDecay();
      await processHardDeletes();
    } catch (err) {
      console.error('[jaagruk] Job processor loop error:', err.message);
    }
  }, intervalMs);
}
