import crypto from 'node:crypto';
import { Op } from 'sequelize';
import { env } from '../../config/env.js';
import { AssignmentUser, EmailMessage, EmailPreference, User, sequelize } from '../../models/index.js';
import { issueToken } from '../passwordTokens.js';
import { wantEmail } from '../notificationPreferences.js';
import { ROLE } from '../notifications.js';
import { LOGO } from './layout.js';
import { withLock } from './lock.js';
import { getEmailSettings } from './settings.js';
import { TYPES, render } from './templates.js';
import { clean, explain, getTransport, hasTransport, sender } from './transport.js';

export const RETRY_MINUTES = [5, 10, 20, 60, 180, 360, 720]; // pause after attempt 1, 2, 3 ...
export const MAX_ATTEMPTS = RETRY_MINUTES.length + 1;
const STALE_MS = 10 * 60_000;
const WAITING = ['PENDING', 'RETRY_SCHEDULED'];
const minutes = (n) => new Date(Date.now() + n * 60_000);

// ---- adding ----
/**
 * Adds messages in the same transaction as the event, so an event and its e-mail are saved together or not at all.
 * The unique key makes adding the same message twice harmless.
 */
export async function queueEmail(type, users, data, { key, related, transaction, settings }) {
  const t = TYPES[type];
  const { disabledTypes } = settings ?? await getEmailSettings(transaction);
  if (!t.mandatory && disabledTypes.includes(type)) return 0;
  let people = [].concat(users).filter((u) => u?.email);
  if (t.preference && people.length) {
    const off = await EmailPreference.findAll({ where: { userId: people.map((u) => u.id), [t.preference]: false }, attributes: ['userId'], transaction });
    people = people.filter((u) => !off.some((o) => o.userId === u.id));
  }
  if (t.adminChoice && people.length) {
    const wanted = await wantEmail(people.map((u) => u.id), t.adminChoice, transaction);
    people = people.filter((u) => wanted.includes(u.id));
  }
  if (!people.length) return 0;
  const rows = people.map((u) => {
    const own = { ...data, ...(t.group !== 'admin' && u.fullName && { fullName: u.fullName }) };
    return {
      idempotencyKey: `${type}:${key}:${u.id ?? u.email}`.slice(0, 190), notificationType: type, recipient: u.email, recipientUserId: u.id ?? null,
      subject: TYPES[type].subject(own).slice(0, 200), data: own, relatedEntityType: related?.[0] ?? null, relatedEntityId: related ? String(related[1]) : null,
      deliveryStatus: 'PENDING', attempts: 0, priority: t.priority, nextAttemptAt: new Date(), expiresAt: minutes(t.hours * 60),
    };
  });
  const known = await EmailMessage.count({ where: { idempotencyKey: rows.map((m) => m.idempotencyKey) }, transaction });
  if (known === rows.length) return 0;
  await EmailMessage.bulkCreate(rows, { ignoreDuplicates: true, transaction }); // the unique key decides, also between two processes
  if (transaction) transaction.afterCommit(kick); else kick();
  return rows.length - known;
}
export async function queueAdmins(type, data, options) {
  const admins = await User.findAll({ where: { roleId: ROLE.ADMIN, status: 'active' }, attributes: ['id', 'email', 'fullName'], transaction: options.transaction });
  return queueEmail(type, admins, data, options);
}

// ---- sending ----
/** Problems are saved with the message, but an administrator who cannot sign in only has the server log. */
const report = (m, outcome, reason) => console.error(`E-mail ${m.id} (${m.notificationType}) ${outcome}: ${String(reason).replace(/[^\s<>()"']+@[^\s<>()"']+/g, '[address]')}`);
const RESERVED = /(@|\.)(example\.(com|net|org)|test|example|invalid|localhost|local)$/i;
const allowed = () => env.MAIL_ONLY_TO.split(',').map((a) => a.trim().toLowerCase()).filter(Boolean);

/** Why a message must not go out any more, or null. Checked again right before sending. */
async function blockedReason(m, user) {
  const t = TYPES[m.notificationType];
  if (m.expiresAt < new Date()) return 'Not sent in time, so it is no longer useful.';
  if (m.recipientUserId && !user) return 'The account no longer exists.';
  if (user && user.status !== 'active') return 'The account is inactive.';
  if (RESERVED.test(m.recipient)) return 'This is a test address that cannot receive email.';
  if (allowed().length && !allowed().includes(m.recipient.toLowerCase())) return 'This server only sends to its list of test addresses (MAIL_ONLY_TO).';
  if (!t.mandatory && (await getEmailSettings()).disabledTypes.includes(m.notificationType)) return 'This type of email is switched off.';
  if (t.preference && user && await EmailPreference.count({ where: { userId: user.id, [t.preference]: false } })) return 'The student switched this type of email off.';
  if (['deadline_reminder', 'task_unlocked'].includes(m.notificationType) && m.relatedEntityType === 'assignment') {
    const row = await AssignmentUser.findByPk(m.relatedEntityId);
    if (!row || row.onHold || row.availableAt > new Date() || !['assigned', 'in_progress', 'overdue', 'revision_required'].includes(row.status)) return 'The task is no longer open.';
  }
  return null;
}

/** One statement picks and marks the row, so two workers can never take the same message. */
async function claim(id) {
  const claimToken = crypto.randomUUID();
  await sequelize.query(
    `UPDATE email_messages SET delivery_status = 'SENDING', claim_token = :claimToken, claimed_at = :now, attempts = attempts + 1, updated_at = :now
     WHERE ${id ? 'id = :id AND' : ''} delivery_status IN ('PENDING', 'RETRY_SCHEDULED') AND next_attempt_at <= :now ORDER BY priority, id LIMIT 1`,
    // Text in UTC: a Date in a raw query would be written in the server's own time zone.
    { replacements: { claimToken, id, now: new Date().toISOString().slice(0, 19).replace('T', ' ') } },
  );
  return EmailMessage.findOne({ where: { claimToken } });
}

/** Sends one claimed message. SENT means that the mail server accepted it, not that it reached the inbox. */
async function deliver(m) {
  const finish = (values) => m.update({ claimToken: null, recipient: m.recipient, ...values });
  let mail;
  try {
    const user = m.recipientUserId && await User.findByPk(m.recipientUserId);
    if (user) m.recipient = user.email; // the address may have been corrected meanwhile
    const reason = await blockedReason(m, user);
    if (reason) { report(m, 'not sent', reason); await finish({ deliveryStatus: 'CANCELLED', lastError: reason }); return { result: 'cancelled' }; }
    const t = TYPES[m.notificationType];
    const extra = t.token ? await issueToken(m.recipientUserId, t.token) : {}; // created now; only its hash is saved
    mail = render(m.notificationType, { ...m.data, ...extra });
  } catch (err) {
    console.error(`E-mail ${m.id} could not be prepared`, err);
    await finish({ deliveryStatus: 'FAILED', lastError: 'The message could not be prepared. The server log has details.' });
    return { result: 'failed' };
  }
  try {
    const from = sender();
    const info = await getTransport().sendMail({
      from, to: m.recipient, subject: mail.subject, html: mail.html, text: mail.text, attachments: [LOGO],
      messageId: `<pmlaunch-${m.id}-${m.createdAt.getTime()}@${from.address.split('@')[1]}>`, // the same on every retry
      headers: { 'Auto-Submitted': 'auto-generated' },
    });
    if (!info.accepted?.length) throw Object.assign(new Error('not accepted'), { responseCode: 550, response: info.response });
    await finish({ deliveryStatus: 'SENT', sentAt: new Date(), lastError: null, smtpResponse: clean(info.response) });
    if (m.notificationType === 'password_reset') console.log(`E-mail ${m.id} (password_reset) accepted by the mail server`);
    return { result: 'sent' };
  } catch (err) {
    const { message, stop, permanent } = explain(err);
    const pause = RETRY_MINUTES[m.attempts - 1];
    report(m, permanent || !pause ? 'failed' : `failed, next try in ${pause} minutes`, message);
    if (permanent || !pause) { await finish({ deliveryStatus: 'FAILED', lastError: message }); return { result: 'failed', stop }; }
    await finish({ deliveryStatus: 'RETRY_SCHEDULED', nextAttemptAt: minutes(pause), lastError: message });
    return { result: 'retry', stop, message };
  }
}

/** Sends everything that is due. Safe to call from several processes at once: only one of them works. */
export const processQueue = ({ maxMs = 240_000, limit = 200 } = {}) => withLock('email-queue', async () => {
  const summary = { sent: 0, retry: 0, failed: 0, cancelled: 0 };
  // A process that was stopped in the middle of sending leaves its message behind.
  const [recovered] = await EmailMessage.update({ deliveryStatus: 'RETRY_SCHEDULED', claimToken: null, nextAttemptAt: new Date(), lastError: 'Sending was interrupted.' }, { where: { deliveryStatus: 'SENDING', claimedAt: { [Op.lt]: new Date(Date.now() - STALE_MS) } } });
  if (recovered) summary.recovered = recovered;
  if (!hasTransport()) return { ...summary, waiting: await EmailMessage.count({ where: { deliveryStatus: WAITING } }), note: 'SMTP is not configured' };
  const end = Date.now() + maxMs;
  for (let n = 0; n < limit && Date.now() < end && !(stopped && sending); n += 1) {
    const m = await claim();
    if (!m) break;
    const { result, stop, message } = await deliver(m);
    summary[result] += 1;
    if (stop) { summary.note = message; break; }
  }
  return summary;
});

/** Sends one message now, used for the test e-mail. */
export async function deliverNow(id) {
  const m = await claim(id);
  if (m) await deliver(m);
  return EmailMessage.findByPk(id);
}

export async function retryMessages(where) {
  const rows = await EmailMessage.findAll({ where: { ...where, deliveryStatus: 'FAILED' }, limit: 500 });
  for (const m of rows) {
    // The status is repeated so that two clicks cannot queue a message twice.
    await EmailMessage.update({ deliveryStatus: 'PENDING', attempts: 0, nextAttemptAt: new Date(), expiresAt: minutes(TYPES[m.notificationType].hours * 60) }, { where: { id: m.id, deliveryStatus: 'FAILED' } });
  }
  if (rows.length) kick();
  return rows.length;
}

/** Gives quick delivery while the web process is awake. Cron remains the guarantee: a kick that is lost costs only time. */
let timer = null;
let sending = null;
let stopped = false;
export function kick() {
  if (env.isTest || !env.mailReady || timer || stopped) return;
  timer = setTimeout(() => { timer = null; sending = processQueue({ maxMs: 60_000 }).catch((err) => console.error('E-mail queue failed', err)); }, 300);
  timer.unref();
}
/** Cron scripts send by themselves and end; a timer would be cut off in the middle. */
export const disableKick = () => { stopped = true; };
/** Finishes the message that is being sent, so that it is not sent again after a restart. */
export async function stopSending() { stopped = true; clearTimeout(timer); await sending; }
