import crypto from 'node:crypto';
import { Op } from 'sequelize';
import { env } from '../config/env.js';
import { EmailMessage, PasswordToken, User, sequelize } from '../models/index.js';
import { invalid } from '../utils/errors.js';
import { audit } from './audit.js';
import { hashPassword, revokeSessions } from './auth.js';
import { queueEmail } from './email/queue.js';

export const TOKEN_MINUTES = { reset: 30, setup: 72 * 60 };
const MAX_PER_HOUR = 3;
const sha = (v) => crypto.createHash('sha256').update(v).digest('hex');
const open = { usedAt: null, revokedAt: null };

/** Makes a link that works once. A new reset link ends all earlier links; a late welcome message does not end a reset link. Only the hash is stored. */
export async function issueToken(userId, purpose) {
  const token = crypto.randomBytes(32).toString('base64url');
  await sequelize.transaction(async (transaction) => {
    await PasswordToken.update({ revokedAt: new Date() }, { where: { userId, ...open, ...(purpose === 'setup' && { purpose }) }, transaction });
    await PasswordToken.create({ userId, purpose, tokenHash: sha(token), expiresAt: new Date(Date.now() + TOKEN_MINUTES[purpose] * 60_000) }, { transaction });
  });
  return { actionUrl: `${env.appUrl}/reset-password?token=${token}`, tokenMinutes: TOKEN_MINUTES[purpose] };
}

/** Says nothing about whether the account exists; the caller always gives the same answer. */
export async function requestReset(email, { ip }) {
  const user = await User.findOne({ where: { email, status: 'active' } });
  // The visitor always gets the same answer, so the reason must at least be in the server log. No address is written there.
  if (!user) { console.warn('Password reset: no email sent, no active account uses the address that was entered'); return; }
  // Counted in the database, so it also holds after a restart and with several processes.
  const recent = await EmailMessage.count({ where: { recipientUserId: user.id, notificationType: 'password_reset', createdAt: { [Op.gt]: new Date(Date.now() - 3600_000) } } });
  if (recent >= MAX_PER_HOUR) { console.warn(`Password reset: no email sent, user ${user.id} already asked ${MAX_PER_HOUR} times within an hour`); return; }
  if (!env.mailReady) console.error('Password reset: the email waits, because SMTP_HOST, SMTP_USER or SMTP_PASS is missing on the server');
  await sequelize.transaction(async (transaction) => {
    await queueEmail('password_reset', user, {}, { key: crypto.randomUUID(), related: ['user', user.id], transaction });
    await audit({ userId: user.id, ip }, 'auth.password_reset_requested', 'user', user.id, null, transaction);
  });
}

const refused = () => invalid('This link has expired or was already used. Ask for a new one.', { token: 'Not valid' });
const findOpen = (token, options) => PasswordToken.findOne({ where: { tokenHash: sha(token), ...open, expiresAt: { [Op.gt]: new Date() } }, ...options });
export async function checkToken(token) {
  const row = await findOpen(token);
  if (!row || !(await User.count({ where: { id: row.userId, status: 'active' } }))) throw refused();
  return { purpose: row.purpose };
}

export async function useToken(token, newPassword, { ip }) {
  await checkToken(token); // cheap answer for bad links, before the slow hashing
  const passwordHash = await hashPassword(newPassword);
  await sequelize.transaction(async (transaction) => {
    const row = await findOpen(token, { transaction, lock: transaction.LOCK.UPDATE });
    const user = row && await User.findOne({ where: { id: row.userId, status: 'active' }, transaction });
    if (!user) throw refused();
    await User.update({ passwordHash }, { where: { id: user.id }, transaction });
    await row.update({ usedAt: new Date() }, { transaction });
    await revokeTokens(user.id, transaction);
    await revokeSessions(user.id, { transaction });
    await audit({ userId: user.id, ip }, 'auth.password_reset', 'user', user.id, { purpose: row.purpose }, transaction);
    await passwordChanged(user, {}, transaction);
  });
}
export const revokeTokens = (userId, transaction) => PasswordToken.update({ revokedAt: new Date() }, { where: { userId, ...open }, transaction });
export const passwordChanged = (user, { byAdmin = false }, transaction) =>
  queueEmail('password_changed', user, { changedAt: new Date(), byAdmin }, { key: crypto.randomUUID(), related: ['user', user.id], transaction });
