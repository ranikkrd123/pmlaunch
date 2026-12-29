import crypto from 'node:crypto';
import { env } from '../config/env.js';
import { Program, User, sequelize } from '../models/index.js';
import { hashPassword } from '../services/auth.js';
import { ROLE } from '../services/notifications.js';
import { assignProgram } from '../services/programs.js';
import { applyCurriculum } from './curriculum/apply.js';

async function ensureUser(label, roleId, fullName, email, password) {
  const existing = await User.findOne({ where: { email: email.toLowerCase() }, paranoid: false });
  if (existing) return { user: existing, created: false };
  const secret = password || `${crypto.randomBytes(9).toString('base64url')}7a`;
  const user = await User.create({ roleId, fullName, email: email.toLowerCase(), passwordHash: await hashPassword(secret), status: 'active' });
  console.log(`${label}: ${user.email}  password: ${password ? '(from .env)' : `${secret}   <- shown once, save it now`}`);
  return { user, created: true };
}

/** Safe to run again: existing accounts and programs are left alone. */
export async function seed() {
  const { user: admin } = await ensureUser('Super Admin', ROLE.ADMIN, env.SEED_ADMIN_NAME, env.SEED_ADMIN_EMAIL, env.SEED_ADMIN_PASSWORD);
  const student = await ensureUser('Student', ROLE.STUDENT, env.SEED_STUDENT_NAME, env.SEED_STUDENT_EMAIL, env.SEED_STUDENT_PASSWORD);

  if (await Program.count({ paranoid: false })) {
    console.log('Training programs already exist, starter program skipped (npm run db:curriculum updates it)');
    return;
  }
  const { programId } = await sequelize.transaction((t) => applyCurriculum(null, admin.id, t));
  if (student.created) await assignProgram(programId, { userId: student.user.id }, { userId: admin.id });
  console.log('The 90-day IT Project Manager program is ready');
}
