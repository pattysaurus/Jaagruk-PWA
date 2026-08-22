// One-shot script: rename the existing admin user from `admin_pratham` to
// `admin` and reset the password to match ADMIN_PASSWORD in .env.
//
// Why a separate script (not just re-running seedAdmin.js):
//   seedAdmin.js only creates an admin if no user with ADMIN_USERNAME exists.
//   It also refuses to touch a user whose role isn't `admin`. So a leftover
//   `admin_pratham` admin blocks both re-seeding and re-naming through the
//   seed script. This script does the rename + password reset directly.
//
// SAFETY:
//   - Aborts if it doesn't find exactly ONE admin user with username
//     `admin_pratham`. Will not silently create a new admin or touch any
//     other user.
//   - Aborts if a user named `admin` already exists (would collide on the
//     unique index).
//   - Prints the user id and the resolved username before mutating, then
//     asks you to confirm by passing `--confirm`.
//
// Usage (from a machine whose IP is whitelisted in Atlas):
//   cd backend
//   node scripts/resetAdmin.js            # dry-run summary
//   node scripts/resetAdmin.js --confirm   # actually mutate

import 'dotenv/config';
import mongoose from 'mongoose';
import bcrypt from 'bcrypt';
import { User } from '../src/models/User.js';

const FROM_USERNAME = 'admin_pratham';
const TO_USERNAME = 'admin'; // matches ADMIN_USERNAME=ADMIN in .env (lowercased)

async function main() {
  const confirmed = process.argv.includes('--confirm');

  const uri = process.env.MONGO_URI;
  if (!uri) {
    console.error('[reset-admin] MONGO_URI is not set');
    process.exit(1);
  }

  const targetPassword = process.env.ADMIN_PASSWORD;
  if (!targetPassword || targetPassword.length < 8) {
    console.error('[reset-admin] ADMIN_PASSWORD must be set in .env (>= 8 chars)');
    process.exit(1);
  }

  await mongoose.connect(uri, { serverSelectionTimeoutMS: 10000 });

  // Use the lowercase form because the User schema stores username lowercased.
  const fromLower = FROM_USERNAME.toLowerCase();

  const target = await User.findOne({ username: fromLower }).select('+passwordHash');
  if (!target) {
    console.error(`[reset-admin] no user found with username "${fromLower}". Aborting.`);
    await mongoose.disconnect();
    process.exit(1);
  }
  if (target.role !== 'admin') {
    console.error(
      `[reset-admin] user "${fromLower}" exists but is role=${target.role}, not admin. ` +
        `Aborting to avoid demoting/renaming a citizen account.`
    );
    await mongoose.disconnect();
    process.exit(1);
  }

  const collision = await User.findOne({ username: TO_USERNAME, _id: { $ne: target._id } });
  if (collision) {
    console.error(
      `[reset-admin] a user with username "${TO_USERNAME}" already exists (id=${collision._id}, ` +
        `role=${collision.role}). Aborting to avoid a unique-index collision.`
    );
    await mongoose.disconnect();
    process.exit(1);
  }

  console.log('[reset-admin] target user:');
  console.log(`  id         = ${target._id}`);
  console.log(`  username   = ${target.username}`);
  console.log(`  role       = ${target.role}`);
  console.log(`  createdAt  = ${target.createdAt}`);
  console.log('[reset-admin] planned changes:');
  console.log(`  username      : "${target.username}" -> "${TO_USERNAME}"`);
  console.log(`  passwordHash  : reset to a bcrypt hash of ADMIN_PASSWORD (length ${targetPassword.length})`);

  if (!confirmed) {
    console.log('\n[reset-admin] dry-run only. Re-run with --confirm to apply.');
    await mongoose.disconnect();
    return;
  }

  target.username = TO_USERNAME;
  target.passwordHash = await bcrypt.hash(targetPassword, 10);
  await target.save();

  console.log(`[reset-admin] done. You can now log in as "${TO_USERNAME}" with ADMIN_PASSWORD.`);
  await mongoose.disconnect();
}

main().catch((err) => {
  console.error('[reset-admin] failed:', err.message);
  process.exit(1);
});
