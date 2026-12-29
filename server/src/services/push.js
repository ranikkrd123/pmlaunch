// Sends the notices inside the app also to phones and computers (Web Push), when the app is closed too.
import crypto from 'node:crypto';
import { DateTime } from 'luxon';
import { Op } from 'sequelize';
import { generateVAPIDKeys, sendNotification } from 'web-push';
import { env } from '../config/env.js';
import { AssignmentUser, AuthSession, Notification, PushDelivery, PushKey, PushSubscription, User, sequelize } from '../models/index.js';
import { zone } from '../utils/dates.js';
import { withLock } from './email/lock.js';

const RETRY_MINUTES = [1, 5, 15, 60]; // pause after attempt 1, 2 ...
const USEFUL_MS = 24 * 3600_000;
const MAX_DEVICES = 10; // per person
const QUIET = { from: 22, to: 7 }; // local hours in which phones stay silent for the notices below
const CAN_WAIT = ['task_assigned', 'task_pending', 'overdue'];
const OPEN = ['assigned', 'in_progress', 'overdue', 'revision_required'];

// The browser tells us where to send, so only the known push services are accepted: the server must not call any address it is given.
const SERVICES = /^(fcm\.googleapis\.com|android\.googleapis\.com|updates\.push\.services\.mozilla\.com|([a-z0-9-]+\.)+push\.services\.mozilla\.com|([a-z0-9-]+\.)*push\.apple\.com|([a-z0-9-]+\.)+notify\.windows\.com)$/;
export function isPushService(endpoint) {
  try { const u = new URL(endpoint); return u.protocol === 'https:' && !u.port && !u.username && !u.password && SERVICES.test(u.hostname); } catch { return false; }
}
const hash = (endpoint) => crypto.createHash('sha256').update(endpoint).digest('hex');

let keys = null;
export async function getKeys() {
  if (keys) return keys;
  if (!(await PushKey.count())) {
    const fresh = generateVAPIDKeys();
    await PushKey.bulkCreate([{ id: 1, ...fresh }], { ignoreDuplicates: true }); // two processes: the first one wins
  }
  const { publicKey, privateKey } = await PushKey.findByPk(1);
  keys = { publicKey, privateKey };
  return keys;
}

// ---- devices ----
/** A device belongs to whoever signed in on it last. */
export async function subscribe({ endpoint, keys: { p256dh, auth } }, { userId, sessionId }) {
  await PushSubscription.upsert({ userId, sessionId, endpointHash: hash(endpoint), endpoint, p256dh, auth });
  const extra = await PushSubscription.findAll({ where: { userId }, order: [['updatedAt', 'DESC'], ['id', 'DESC']], offset: MAX_DEVICES, limit: 100, attributes: ['id'] });
  if (extra.length) await PushSubscription.destroy({ where: { id: extra.map((x) => x.id) } });
}
export const unsubscribe = (endpoint, userId) => PushSubscription.destroy({ where: { endpointHash: hash(endpoint), userId } });
export const forgetSession = (sessionId) => PushSubscription.destroy({ where: { sessionId } });

// ---- sending ----
let transport = sendNotification;
/** Tests put their own function here, so that they never reach a real push service. */
export const setPushTransport = (fn) => { transport = fn; };

async function send(device, message) {
  const { publicKey, privateKey } = await getKeys();
  const subject = env.appUrl.startsWith('https://') ? env.appUrl : 'mailto:push@example.com'; // the push services want a contact
  await transport({ endpoint: device.endpoint, keys: { p256dh: device.p256dh, auth: device.auth } }, JSON.stringify(message), { vapidDetails: { subject, publicKey, privateKey }, TTL: USEFUL_MS / 1000, urgency: 'high', timeout: 10_000 });
}
const gone = (err) => [404, 410].includes(err.statusCode);
const reasonOf = (err) => (err.statusCode ? `the push service answered ${err.statusCode}` : err.code ?? err.message); // never the address of the device

export async function sendTest(endpoint, userId) {
  const device = await PushSubscription.findOne({ where: { endpointHash: hash(endpoint), userId } });
  if (!device) return false;
  try {
    await send(device, { title: 'Notifications work', body: 'You will get messages like this one on this device.', link: null, tag: 'test' });
    return true;
  } catch (err) {
    console.error(`Test notification failed: ${reasonOf(err)}`);
    if (gone(err)) await device.destroy();
    return false;
  }
}

/** Next moment at which a notice may make a sound. */
export function afterQuiet(type, now) {
  if (!CAN_WAIT.includes(type)) return now;
  const t = DateTime.fromJSDate(now, { zone });
  if (t.hour < QUIET.from && t.hour >= QUIET.to) return now;
  return t.plus({ days: t.hour >= QUIET.from ? 1 : 0 }).set({ hour: QUIET.to, minute: 0, second: 0, millisecond: 0 }).toJSDate();
}

/** Turns new notices into one delivery per device. */
const plan = (now) => sequelize.transaction(async (transaction) => {
  const rows = await Notification.findAll({ where: { pushDue: true }, order: ['id'], limit: 500, transaction });
  if (!rows.length) return;
  const fresh = rows.filter((n) => now - n.createdAt < USEFUL_MS);
  const devices = await PushSubscription.findAll({ where: { userId: [...new Set(fresh.map((n) => n.userId))] }, attributes: ['id', 'userId'], transaction });
  const deliveries = fresh.flatMap((n) => devices.filter((d) => d.userId === n.userId).map((d) => ({ notificationId: n.id, subscriptionId: d.id, attempts: 0, nextAttemptAt: afterQuiet(n.type, now) })));
  if (deliveries.length) await PushDelivery.bulkCreate(deliveries, { ignoreDuplicates: true, transaction });
  await Notification.update({ pushDue: false }, { where: { id: rows.map((n) => n.id) }, transaction, silent: true });
});

/** A notice that was read, or whose task was sent in meanwhile, would only confuse. A deleted account has no user here. */
async function isUseless({ notification: n, subscription: d }, now) {
  if (n.readAt || now - n.createdAt > USEFUL_MS || n.userId !== d.userId || d.user?.status !== 'active' || d.session.revokedAt) return true;
  const task = ['task_assigned', 'deadline', 'task_pending'].includes(n.type) && /^\/my-tasks\/(\d+)$/.exec(n.link ?? '')?.[1];
  if (!task) return false;
  const row = await AssignmentUser.findByPk(task);
  return !row || row.onHold || !OPEN.includes(row.status);
}

async function deliver(row, now) {
  const { notification: n, subscription: device } = row;
  const where = { notificationId: row.notificationId, subscriptionId: row.subscriptionId };
  if (await isUseless(row, now)) { await PushDelivery.destroy({ where }); return 'skipped'; }
  try {
    await send(device, { id: n.id, title: n.title, body: n.body ?? '', link: n.link, tag: `n${n.id}` });
    await PushDelivery.destroy({ where });
    return 'sent';
  } catch (err) {
    if (gone(err)) { await PushSubscription.destroy({ where: { id: device.id } }); return 'removed'; } // switched off on the device
    const pause = RETRY_MINUTES[row.attempts];
    const again = pause && (!err.statusCode || err.statusCode === 429 || err.statusCode >= 500);
    console.error(`Notification ${n.id} not sent to device ${device.id}: ${reasonOf(err)}${again ? `, next try in ${pause} minutes` : ''}`);
    if (again) await PushDelivery.update({ attempts: row.attempts + 1, nextAttemptAt: new Date(+now + pause * 60_000) }, { where });
    else await PushDelivery.destroy({ where });
    return again ? 'retry' : 'failed';
  }
}

/** Sends everything that is due. Safe to call from several processes at once: only one of them works. */
export const processPush = ({ maxMs = 50_000, now = new Date() } = {}) => withLock('push', async () => {
  await getKeys(); // a problem of our own must not count as a failed attempt
  const end = Date.now() + maxMs;
  const summary = {};
  while (Date.now() < end) {
    await plan(now);
    const rows = await PushDelivery.findAll({
      where: { nextAttemptAt: { [Op.lte]: now } }, order: ['nextAttemptAt', 'notificationId'], limit: 10,
      include: [{ model: Notification, as: 'notification', required: true }, { model: PushSubscription, as: 'subscription', required: true, include: [{ model: User, as: 'user' }, { model: AuthSession, as: 'session' }] }],
    });
    if (!rows.length) break;
    for (const result of await Promise.all(rows.map((r) => deliver(r, now)))) summary[result] = (summary[result] ?? 0) + 1;
  }
  return summary;
});

/** Quick delivery while this process is awake. The minute job and cron are the guarantee. */
let timer = null;
let sending = Promise.resolve();
let stopped = false;
export function kickPush() {
  if (env.isTest || timer || stopped) return;
  timer = setTimeout(() => { timer = null; sending = sending.then(() => processPush()).catch((err) => console.error('Push notifications failed', err)); }, 200);
  timer.unref();
}
export const disablePushKick = () => { stopped = true; };
export async function stopPush() { stopped = true; clearTimeout(timer); await sending; }
