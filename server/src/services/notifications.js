import { Notification, User } from '../models/index.js';

export const ROLE = { ADMIN: 1, STUDENT: 2 };

/** Single entry point for notices inside the app. E-mails have their own list of events in services/email/events.js. */
export async function notify(userIds, { type, title, body, link, dedupeKey }, transaction) {
  const ids = [...new Set([].concat(userIds))];
  if (!ids.length) return;
  await Notification.bulkCreate(
    ids.map((userId) => ({ userId, type, title: title.slice(0, 200), body: body?.slice(0, 500), link, dedupeKey })),
    { ignoreDuplicates: true, transaction },
  );
}

export async function notifyAdmins(message, transaction) {
  const admins = await User.findAll({ where: { roleId: ROLE.ADMIN, status: 'active' }, attributes: ['id'], transaction });
  await notify(admins.map((a) => a.id), message, transaction);
}
