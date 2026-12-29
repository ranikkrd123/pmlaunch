import { Router } from 'express';
import { authenticate, validate } from '../middleware/index.js';
import { Notification, sequelize } from '../models/index.js';
import { audit } from '../services/audit.js';
import { getPreferences, savePreference } from '../services/notificationPreferences.js';
import { notFound } from '../utils/errors.js';
import * as push from '../services/push.js';
import { idParam, notificationQuery, preferenceBody, pushDeviceBody, pushSubscribeBody } from './schemas.js';

export const notificationRoutes = Router();
const r = notificationRoutes;
r.use(authenticate);
r.get('/', validate({ query: notificationQuery }), async (req, res) => {
  const { page, pageSize } = req.filters;
  const where = { userId: req.user.id };
  const [{ rows, count }, unread] = await Promise.all([
    Notification.findAndCountAll({ where: { ...where, ...(req.filters.unread && { readAt: null }) }, order: [['createdAt', 'DESC'], ['id', 'DESC']], limit: pageSize, offset: (page - 1) * pageSize }),
    Notification.count({ where: { ...where, readAt: null } }),
  ]);
  res.json({ items: rows.map((n) => ({ id: n.id, type: n.type, title: n.title, body: n.body, link: n.link, readAt: n.readAt, createdAt: n.createdAt })), total: count, unread, page, pageSize });
});
// Notices on the phone or computer itself. A device is added after the person allowed it there.
r.get('/push', async (_req, res) => res.json({ publicKey: (await push.getKeys()).publicKey }));
r.post('/push', validate({ body: pushSubscribeBody }), async (req, res) => {
  await push.subscribe(req.body, { userId: req.user.id, sessionId: req.sessionId });
  res.status(204).end();
});
r.post('/push/remove', validate({ body: pushDeviceBody }), async (req, res) => {
  await push.unsubscribe(req.body.endpoint, req.user.id);
  res.status(204).end();
});
r.post('/push/test', validate({ body: pushDeviceBody }), async (req, res) => res.json({ sent: await push.sendTest(req.body.endpoint, req.user.id) }));

r.get('/preferences', async (req, res) => res.json(await getPreferences(req.user)));
r.put('/preferences', validate({ body: preferenceBody }), async (req, res) => {
  if (!(await getPreferences(req.user)).some((p) => p.key === req.body.key)) throw notFound('Notification type');
  await sequelize.transaction(async (transaction) => {
    await savePreference(req.user, req.body, transaction);
    await audit(req.ctx, 'user.notification_preferences_updated', 'user', req.user.id, req.body, transaction);
  });
  res.json(await getPreferences(req.user));
});
r.post('/read-all', async (req, res) => {
  await Notification.update({ readAt: new Date() }, { where: { userId: req.user.id, readAt: null } });
  res.status(204).end();
});
r.post('/:id/read', validate({ params: idParam }), async (req, res) => {
  const row = await Notification.findOne({ where: { id: req.ids.id, userId: req.user.id } });
  if (!row) throw notFound('Notification');
  if (!row.readAt) await row.update({ readAt: new Date() });
  res.status(204).end();
});
