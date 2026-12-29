import { Notification, User } from '../models/index.js';
import { wantInApp } from './notificationPreferences.js';
import { kickPush } from './push.js';

export const ROLE = { ADMIN: 1, STUDENT: 2 };

/**
 * Single entry point for notices inside the app. Each one also goes to the phones and computers of the person,
 * unless push is false because another notice about the same event does that. E-mails have their own list of events in services/email/events.js.
 */
export async function notify(userIds, { type, title, body, link, dedupeKey, push = true }, transaction) {
  const ids = await wantInApp([...new Set([].concat(userIds))], type, transaction);
  if (!ids.length) return;
  await Notification.bulkCreate(
    ids.map((userId) => ({ userId, type, title: title.slice(0, 200), body: body?.slice(0, 500), link, dedupeKey, pushDue: push })),
    { ignoreDuplicates: true, transaction },
  );
  if (!push) return;
  if (transaction) transaction.afterCommit(kickPush); else kickPush();
}

export async function notifyAdmins(message, transaction) {
  const admins = await User.findAll({ where: { roleId: ROLE.ADMIN, status: 'active' }, attributes: ['id'], transaction });
  await notify(admins.map((a) => a.id), message, transaction);
}
