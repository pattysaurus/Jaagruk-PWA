import path from 'path';
import dotenv from 'dotenv';
import mongoose from 'mongoose';
import { Issue } from '../src/models/Issue.js';

dotenv.config({ path: path.resolve(process.cwd(), 'backend/.env') });

async function checkDb() {
  try {
    await mongoose.connect(process.env.MONGO_URI);
    const issues = await Issue.find({}).lean();
    console.log(`Total issues in DB: ${issues.length}`);

    issues.forEach((issue, i) => {
      console.log(`Issue ${i+1}: ID=${issue._id}, Archived=${issue.archived}, Status=${issue.status}, Category=${issue.extra?.category}`);
    });

    await mongoose.disconnect();
  } catch (err) {
    console.error('DB Check Error:', err);
  }
}

checkDb();
