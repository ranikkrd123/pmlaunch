import { Router } from 'express';
import { authenticate, validate } from '../middleware/index.js';
import { Notification } from '../models/index.js';
import { notFound } from '../utils/errors.js';
import { idParam, pagingQuery } from './schemas.js';

export const notificationRoutes = Router();
const r = notificationRoutes;
r.use(authenticate);
r.get('/', validate({ query: pagingQuery }), async (req, res) => {
  const { page, pageSize } = req.filters;
  const where = { userId: req.user.id };
  const [{ rows, count }, unread] = await Promise.all([
    Notification.findAndCountAll({ where, order: [['createdAt', 'DESC'], ['id', 'DESC']], limit: pageSize, offset: (page - 1) * pageSize }),
    Notification.count({ where: { ...where, readAt: null } }),
  ]);
  res.json({ items: rows.map((n) => ({ id: n.id, type: n.type, title: n.title, body: n.body, link: n.link, readAt: n.readAt, createdAt: n.createdAt })), total: count, unread, page, pageSize });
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
