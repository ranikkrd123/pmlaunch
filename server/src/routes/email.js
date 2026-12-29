import crypto from 'node:crypto';
import { Router } from 'express';
import { Op, fn, col } from 'sequelize';
import { emailTestLimiter, validate } from '../middleware/index.js';
import { EmailMessage, JobRun, User, sequelize } from '../models/index.js';
import { audit } from '../services/audit.js';
import { JOBS, checkSmtp, runJob } from '../services/email/jobs.js';
import { MAX_ATTEMPTS, deliverNow, queueEmail, retryMessages } from '../services/email/queue.js';
import { getEmailSettings, getState, saveEmailSettings } from '../services/email/settings.js';
import { withLogoData } from '../services/email/layout.js';
import { TYPES, preview } from '../services/email/templates.js';
import { hasTransport, sender } from '../services/email/transport.js';
import { dayEnd, dayStart } from '../utils/dates.js';
import { conflict, notFound } from '../utils/errors.js';
import * as s from './schemas.js';

/** Mounted below /api/admin, which already requires a signed-in administrator. */
export const emailRoutes = Router();
const r = emailRoutes;
const byId = validate({ params: s.idParam });
const present = (m) => ({
  id: m.id, type: m.notificationType, typeLabel: TYPES[m.notificationType]?.label ?? m.notificationType, recipient: m.recipient, subject: m.subject,
  user: m.user && { id: m.user.id, fullName: m.user.fullName, isStudent: m.user.roleId === 2 }, status: m.deliveryStatus, attempts: m.attempts, maxAttempts: MAX_ATTEMPTS, error: m.lastError,
  nextAttemptAt: m.deliveryStatus === 'RETRY_SCHEDULED' ? m.nextAttemptAt : null, sentAt: m.sentAt, createdAt: m.createdAt,
});

r.get('/overview', async (_req, res) => {
  const count = async (where) => Object.fromEntries((await EmailMessage.findAll({ where, attributes: ['deliveryStatus', [fn('COUNT', col('id')), 'n']], group: ['deliveryStatus'], raw: true })).map((x) => [x.deliveryStatus, Number(x.n)]));
  const [all, week, smtp, backup] = await Promise.all([count({}), count({ createdAt: { [Op.gt]: new Date(Date.now() - 7 * 86400_000) } }), getState('smtp'), getState('backup')]);
  const jobs = await Promise.all(Object.entries(JOBS).map(async ([name, { label }]) => {
    const last = (source) => JobRun.findOne({ where: { job: name, source }, order: [['id', 'DESC']] });
    const [cron, manual] = await Promise.all([last('cron'), last('manual')]);
    const show = (x) => x && { startedAt: x.startedAt, finishedAt: x.finishedAt, status: x.status, error: x.error };
    return { name, label, cron: show(cron), manual: show(manual) };
  }));
  // No host, port or user name here: the page only needs to know whether it works.
  res.json({ smtp: { configured: hasTransport(), from: sender(), lastCheck: smtp }, counts: { all, week }, jobs, backup });
});
r.post('/check', emailTestLimiter, async (_req, res) => res.json(await checkSmtp()));
r.post('/test', emailTestLimiter, validate({ body: s.emailTestBody }), async (req, res) => {
  if (!hasTransport()) throw conflict('SMTP is not configured on the server, so nothing can be sent yet');
  const key = crypto.randomUUID();
  await queueEmail('test', { email: req.body.to }, { requestedAt: new Date() }, { key });
  const row = await EmailMessage.findOne({ where: { idempotencyKey: `test:${key}:${req.body.to}` } });
  const done = await deliverNow(row.id);
  await audit(req.ctx, 'email.test_sent', 'email', row.id, { status: done.deliveryStatus });
  res.json(present(done));
});
r.post('/jobs/:name/run', emailTestLimiter, async (req, res) => {
  if (!Object.hasOwn(JOBS, req.params.name)) throw notFound('Job');
  const result = await runJob(req.params.name, 'manual');
  await audit(req.ctx, 'email.job_run', 'job', req.params.name, { status: result.status });
  res.json(result);
});

r.get('/messages', validate({ query: s.emailQuery }), async (req, res) => {
  const { page, pageSize, status, type, userId, q, from, to } = req.filters;
  const { rows, count } = await EmailMessage.findAndCountAll({
    where: {
      ...(status && { deliveryStatus: status }), ...(type && { notificationType: type }), ...(userId && { recipientUserId: userId }),
      ...(q && { [Op.or]: [{ recipient: { [Op.like]: `%${q}%` } }, { '$user.full_name$': { [Op.like]: `%${q}%` } }] }),
      ...((from || to) && { createdAt: { ...(from && { [Op.gte]: dayStart(from) }), ...(to && { [Op.lte]: dayEnd(to) }) } }),
    },
    include: { model: User, as: 'user', paranoid: false }, attributes: { exclude: ['data'] }, order: [['id', 'DESC']], limit: pageSize, offset: (page - 1) * pageSize,
  });
  res.json({ items: rows.map(present), total: count, page, pageSize });
});
r.post('/messages/:id/retry', byId, async (req, res) => {
  if (!(await EmailMessage.count({ where: { id: req.ids.id } }))) throw notFound('Email');
  if (!(await retryMessages({ id: req.ids.id }))) throw conflict('Only failed emails can be sent again');
  await audit(req.ctx, 'email.retried', 'email', req.ids.id);
  res.json({ queued: 1 });
});
r.post('/retry-failed', async (req, res) => {
  const queued = await retryMessages({ createdAt: { [Op.gt]: new Date(Date.now() - 7 * 86400_000) } });
  if (queued) await audit(req.ctx, 'email.retried', 'email', null, { queued });
  res.json({ queued });
});

r.get('/types', async (_req, res) => {
  const { disabledTypes } = await getEmailSettings();
  res.json(Object.entries(TYPES).map(([id, t]) => ({ id, label: t.label, group: t.group, mandatory: Boolean(t.mandatory), studentChoice: Boolean(t.preference), adminChoice: Boolean(t.adminChoice), enabled: t.mandatory || !disabledTypes.includes(id) })));
});
r.get('/types/:type/preview', async (req, res) => {
  if (!Object.hasOwn(TYPES, req.params.type)) throw notFound('Email type');
  const mail = preview(req.params.type);
  res.json({ ...mail, html: withLogoData(mail.html) });
});
r.get('/settings', async (_req, res) => res.json(await getEmailSettings()));
r.put('/settings', validate({ body: s.emailSettingsBody }), async (req, res) => {
  await sequelize.transaction(async (transaction) => {
    const before = await getEmailSettings(transaction);
    await saveEmailSettings(req.body, transaction);
    const changed = Object.fromEntries(Object.entries(req.body).filter(([k, v]) => JSON.stringify(before[k]) !== JSON.stringify(v)).map(([k, v]) => [k, { from: before[k], to: v }]));
    await audit(req.ctx, 'email.settings_updated', 'settings', null, changed, transaction);
  });
  res.json(await getEmailSettings());
});
