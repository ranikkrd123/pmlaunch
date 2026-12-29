import crypto from 'node:crypto';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { Op } from 'sequelize';
import { env } from '../config/env.js';
import { AuthSession, Role, User, sequelize } from '../models/index.js';
import { audit } from './audit.js';
import { passwordChanged, revokeTokens } from './passwordTokens.js';
import { forgetSession } from './push.js';
import { unauthorized } from '../utils/errors.js';

const REUSE_GRACE_MS = 20_000;
const sha = (v) => crypto.createHash('sha256').update(v).digest('hex');
const refreshExpiry = () => new Date(Date.now() + env.REFRESH_TOKEN_DAYS * 86400_000);
export const hashPassword = (p) => bcrypt.hash(p, env.BCRYPT_ROUNDS);
const dummyHash = bcrypt.hashSync('no-such-user', env.BCRYPT_ROUNDS);

const accessToken = (user, sessionId) =>
  jwt.sign({ sub: String(user.id), sid: sessionId }, env.JWT_SECRET, { expiresIn: `${env.ACCESS_TOKEN_MINUTES}m`, algorithm: 'HS256' });

const newRefreshToken = (sessionId) => `${sessionId}.${crypto.randomBytes(32).toString('base64url')}`;

export async function login({ email, password }, { ip, userAgent }) {
  const user = await User.scope('withPassword').findOne({ where: { email }, include: 'role' });
  // Always compare, so response time does not reveal whether the e-mail exists.
  const ok = await bcrypt.compare(password, user?.passwordHash ?? dummyHash);
  if (!user || !ok) {
    await audit({ userId: user?.id, ip }, 'auth.login_failed', 'user', user?.id);
    throw unauthorized('Incorrect email or password', { code: 'INVALID_CREDENTIALS' });
  }
  if (user.status !== 'active') throw unauthorized('This account is inactive. Contact your trainer.', { code: 'INACTIVE' });

  const id = crypto.randomUUID();
  const refresh = newRefreshToken(id);
  await sequelize.transaction(async (transaction) => {
    await AuthSession.create({ id, userId: user.id, tokenHash: sha(refresh), expiresAt: refreshExpiry(), ip, userAgent: userAgent?.slice(0, 255) }, { transaction });
    await user.update({ lastLoginAt: new Date() }, { transaction });
    await audit({ userId: user.id, ip }, 'auth.login', 'user', user.id, null, transaction);
  });
  return { user, accessToken: accessToken(user, id), refreshToken: refresh };
}

export async function refresh(token, { ip }) {
  const sessionId = String(token || '').split('.')[0];
  const result = await sequelize.transaction(async (transaction) => {
    const session = await AuthSession.findByPk(sessionId, { transaction, lock: transaction.LOCK.UPDATE });
    if (!session || session.revokedAt || session.expiresAt < new Date()) return null;
    const user = await User.findByPk(session.userId, { include: 'role', transaction });
    if (!user || user.status !== 'active') return null;

    const hash = sha(token);
    if (hash === session.tokenHash) {
      const next = newRefreshToken(session.id);
      await session.update({ previousTokenHash: hash, tokenHash: sha(next), rotatedAt: new Date(), expiresAt: refreshExpiry() }, { transaction });
      return { user, accessToken: accessToken(user, session.id), refreshToken: next };
    }
    // Two tabs may refresh at once: the loser gets an access token, the winner's cookie stays valid.
    if (hash === session.previousTokenHash && Date.now() - session.rotatedAt < REUSE_GRACE_MS) {
      return { user, accessToken: accessToken(user, session.id) };
    }
    // An old token came back: treat it as stolen and end the session.
    await session.update({ revokedAt: new Date() }, { transaction });
    await audit({ userId: user.id, ip }, 'auth.refresh_reuse_detected', 'session', session.id, null, transaction);
    return null;
  });
  if (!result) throw unauthorized('Your session has expired. Please sign in again.');
  return result;
}

export async function logout(token, ctx) {
  const session = await AuthSession.findByPk(String(token || '').split('.')[0]);
  if (!session || session.revokedAt || ![session.tokenHash, session.previousTokenHash].includes(sha(token))) return;
  await session.update({ revokedAt: new Date() });
  await forgetSession(session.id); // the next person on this phone must not get these notices
  await audit({ ...ctx, userId: session.userId }, 'auth.logout', 'user', session.userId);
}

export const revokeSessions = (userId, { exceptId, transaction } = {}) =>
  AuthSession.update({ revokedAt: new Date() }, {
    where: { userId, revokedAt: null, ...(exceptId && { id: { [Op.ne]: exceptId } }) }, transaction,
  });

/** Loads the user behind a session; null when the session was revoked or the account disabled. */
export async function loadSessionUser(sessionId, userId) {
  const session = await AuthSession.findOne({
    where: { id: sessionId, userId, revokedAt: null, expiresAt: { [Op.gt]: new Date() } },
    include: { model: User, as: 'user', required: true, where: { status: 'active' }, include: { model: Role, as: 'role' } },
  });
  return session?.user ?? null;
}

export async function verifyAccessToken(token) {
  let payload;
  try {
    payload = jwt.verify(token, env.JWT_SECRET, { algorithms: ['HS256'] });
  } catch {
    throw unauthorized('Your session has expired', { code: 'TOKEN_EXPIRED' });
  }
  const user = await loadSessionUser(payload.sid, payload.sub);
  if (!user) throw unauthorized('Your session has ended. Please sign in again.');
  return { user, sessionId: payload.sid };
}

export async function changePassword(userId, sessionId, currentPassword, newPassword, ctx) {
  const user = await User.scope('withPassword').findByPk(userId);
  if (!(await bcrypt.compare(currentPassword, user.passwordHash))) return false;
  const passwordHash = await hashPassword(newPassword);
  await sequelize.transaction(async (transaction) => {
    await user.update({ passwordHash }, { transaction });
    await revokeSessions(userId, { exceptId: sessionId, transaction });
    await revokeTokens(userId, transaction);
    await passwordChanged(user, {}, transaction);
    await audit(ctx, 'user.password_changed', 'user', userId, null, transaction);
  });
  return true;
}
