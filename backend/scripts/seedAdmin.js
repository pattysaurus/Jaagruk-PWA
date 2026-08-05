import 'dotenv/config';
import mongoose from 'mongoose';
import bcrypt from 'bcrypt';
import { User } from '../src/models/User.js';

const USERNAME_RE = /^[a-zA-Z0-9_]{3,30}$/;

async function main() {
  const username = (process.env.ADMIN_USERNAME || '').trim();
  const password = process.env.ADMIN_PASSWORD || '';

  if (!username || !USERNAME_RE.test(username)) {
    console.error('[seed] ADMIN_USERNAME must be set and match /^[a-zA-Z0-9_]{3,30}$/');
    process.exit(1);
  }
  if (!password || password.length < 8) {
    console.error('[seed] ADMIN_PASSWORD must be at least 8 characters');
    process.exit(1);
  }
  const locality = process.env.ADMIN_LOCALITY || 'Central New Delhi';
  const ageBracket = process.env.ADMIN_AGE_BRACKET || '26-45';

  const uri = process.env.MONGO_URI;
  if (!uri) {
    console.error('[seed] MONGO_URI is not set');
    process.exit(1);
  }

  await mongoose.connect(uri, { serverSelectionTimeoutMS: 10000 });

  const normalized = username.toLowerCase();
  const existing = await User.findOne({ username: normalized });
  if (existing) {
    if (existing.role === 'admin') {
      console.log(`[seed] admin "${normalized}" already exists — nothing to do`);
      await mongoose.disconnect();
      return;
    }
    console.error(
      `[seed] user "${normalized}" exists but is role=${existing.role}. ` +
        `Pick a different ADMIN_USERNAME or delete the user first.`
    );
    process.exit(1);
  }

  const passwordHash = await bcrypt.hash(password, 10);
  const admin = await User.create({
    username: normalized,
    passwordHash,
    role: 'admin',
    ageBracket,
    locality,
  });

  console.log(`[seed] created admin "${admin.username}" (id=${admin._id})`);
  await mongoose.disconnect();
}

main().catch((err) => {
  console.error('[seed] failed:', err.message);
  process.exit(1);
});