import { Router } from 'express';
import express from 'express';
import crypto from 'node:crypto';
import { env } from '../config/env.js';
import { authenticate, loginLimiters, requireAppHeader, resetLimiters, studentOnly, tokenLimiter, validate } from '../middleware/index.js';
import { EmailPreference } from '../models/index.js';
import * as auth from '../services/auth.js';
import * as tokens from '../services/passwordTokens.js';
import { audit } from '../services/audit.js';
import { getSettings } from '../services/settings.js';
import { presentUser } from '../services/users.js';
import { storage } from '../storage/index.js';
import { extensionOf, probeDocument } from '../storage/probe.js';
import { invalid } from '../utils/errors.js';
import * as s from './schemas.js';

const COOKIE = 'tcrm_refresh';
const cookieOptions = { httpOnly: true, sameSite: 'strict', secure: env.COOKIE_SECURE, path: '/api/auth' };
const setCookie = (res, token) => token && res.cookie(COOKIE, token, { ...cookieOptions, maxAge: env.REFRESH_TOKEN_DAYS * 86400_000 });
const reply = async (res, r) => {
  setCookie(res, r.refreshToken);
  res.json({ accessToken: r.accessToken, user: presentUser(r.user), platformName: (await getSettings()).platformName });
};

export const authRoutes = Router();
authRoutes.use((_req, res, next) => { res.set('Cache-Control', 'no-store'); next(); });
authRoutes.post('/login', ...loginLimiters, validate({ body: s.loginBody }), async (req, res) => {
  await reply(res, await auth.login(req.body, { ip: req.ip, userAgent: req.get('user-agent') }));
});
authRoutes.post('/refresh', requireAppHeader, async (req, res) => {
  try {
    await reply(res, await auth.refresh(req.cookies[COOKIE], { ip: req.ip }));
  } catch (err) {
    if (err.status === 401) res.clearCookie(COOKIE, cookieOptions);
    throw err;
  }
});
authRoutes.post('/logout', requireAppHeader, async (req, res) => {
  await auth.logout(req.cookies[COOKIE], { ip: req.ip });
  res.clearCookie(COOKIE, cookieOptions).status(204).end();
});

// The answer and the time it takes are the same whether or not the account exists.
const RESET_ANSWER = { message: 'If this email address has an account, we have sent a link to reset the password. It works for 30 minutes.' };
authRoutes.post('/forgot-password', ...resetLimiters, validate({ body: s.forgotPasswordBody }), async (req, res) => {
  const work = tokens.requestReset(req.body.email, { ip: req.ip }).catch((err) => console.error('Password reset request failed', err));
  await Promise.all([work, new Promise((done) => { setTimeout(done, 400); })]);
  res.json(RESET_ANSWER);
});
authRoutes.post('/reset-password/check', tokenLimiter, validate({ body: s.tokenBody }), async (req, res) => res.json(await tokens.checkToken(req.body.token)));
authRoutes.post('/reset-password', tokenLimiter, validate({ body: s.resetWithTokenBody }), async (req, res) => {
  await tokens.useToken(req.body.token, req.body.newPassword, { ip: req.ip });
  res.clearCookie(COOKIE, cookieOptions).json({ message: 'Your password was changed. Sign in with the new password.' });
});

export const profileRoutes = Router();
profileRoutes.use(authenticate);
profileRoutes.get('/', (req, res) => res.json(presentUser(req.user)));
profileRoutes.put('/', validate({ body: s.profileBody }), async (req, res) => {
  await req.user.update(req.body);
  await audit(req.ctx, 'user.profile_updated', 'user', req.user.id);
  res.json(presentUser(req.user));
});
const presentPreferences = (x) => ({ dailyTasks: x?.dailyTasks ?? true, reminders: x?.reminders ?? true, weeklyReport: x?.weeklyReport ?? true });
profileRoutes.get('/email-preferences', studentOnly, async (req, res) => res.json(presentPreferences(await EmailPreference.findByPk(req.user.id))));
profileRoutes.put('/email-preferences', studentOnly, validate({ body: s.emailPreferencesBody }), async (req, res) => {
  await EmailPreference.upsert({ userId: req.user.id, ...req.body });
  await audit(req.ctx, 'user.email_preferences_updated', 'user', req.user.id, req.body);
  res.json(presentPreferences(req.body));
});
profileRoutes.put('/password', ...loginLimiters, validate({ body: s.changePasswordBody }), async (req, res) => {
  const ok = await auth.changePassword(req.user.id, req.sessionId, req.body.currentPassword, req.body.newPassword, req.ctx);
  if (!ok) throw invalid('Your current password is not correct', { currentPassword: 'Not correct' });
  res.status(204).end();
});
profileRoutes.put('/avatar', validate({ query: s.fileQuery }), express.raw({ type: '*/*', limit: '3mb' }), async (req, res) => {
  const ext = extensionOf(req.filters.fileName);
  const body = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
  const check = ['png', 'jpg', 'jpeg'].includes(ext) && body.length ? await probeDocument(ext, async (o, l) => body.subarray(o, o + l), body.length) : { ok: false };
  if (!check.ok) throw invalid('Choose a PNG or JPG image');
  const key = `avatars/${req.user.id}-${crypto.randomUUID()}.${ext}`;
  await storage.put(key, body, ext === 'png' ? 'image/png' : 'image/jpeg');
  const old = req.user.profileImageKey;
  await req.user.update({ profileImageKey: key });
  if (old) await storage.remove(old).catch(() => {});
  res.json(presentUser(req.user));
});
