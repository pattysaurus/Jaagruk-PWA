import 'dotenv/config';
import mongoose from 'mongoose';
import { Issue, ISSUE_STATUSES } from '../src/models/Issue.js';

/**
 * One-time migration: copy `extra.status` to the new top-level `status` field
 * on existing Issue documents. Safe to re-run — it filters to docs that don't
 * yet have the top-level field set.
 *
 * Run: `node scripts/migrateStatusField.js`
 */
async function main() {
  const uri = process.env.MONGO_URI;
  if (!uri) {
    console.error('[migrate] MONGO_URI is not set');
    process.exit(1);
  }
  await mongoose.connect(uri, { serverSelectionTimeoutMS: 10000 });

  const cursor = Issue.find(
    { status: { $exists: false } },
    null,
    { strictQuery: false } // tolerate docs without the field we're checking
  ).cursor();

  let migrated = 0;
  let skipped = 0;
  const invalidStatuses = [];

  for await (const doc of cursor) {
    const raw = doc.extra?.status;
    let next;
    if (typeof raw === 'string' && ISSUE_STATUSES.includes(raw)) {
      next = raw;
    } else if (!raw) {
      // Never had a status at all — use the schema default
      next = 'Pending Verification';
    } else {
      // Status was a value we don't recognize anymore — log it and fall back
      // to default rather than losing the issue's state silently.
      invalidStatuses.push({ id: doc._id.toString(), rawStatus: raw });
      next = 'Pending Verification';
    }

    doc.status = next;
    await doc.save();
    migrated += 1;
  }

  // docs that already had top-level status set were filtered out by the query
  skipped = await Issue.countDocuments({ status: { $exists: true } });

  console.log(`[migrate] migrated: ${migrated}`);
  console.log(`[migrate] skipped (already had status): ${skipped}`);
  if (invalidStatuses.length) {
    console.log(`[migrate] WARNING: ${invalidStatuses.length} docs had an unknown extra.status value, defaulted to "Pending Verification":`);
    for (const r of invalidStatuses.slice(0, 10)) {
      console.log(`  - ${r.id}: ${JSON.stringify(r.rawStatus)}`);
    }
  }

  await mongoose.disconnect();
}

main().catch((err) => {
  console.error('[migrate] failed:', err.message);
  process.exit(1);
});