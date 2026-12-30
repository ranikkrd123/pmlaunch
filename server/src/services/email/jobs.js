// The scheduled work. Each job can run at any time, twice, or late: the unique keys decide whether a message is new.
import { DateTime } from 'luxon';
import { Op } from 'sequelize';
import { env } from '../../config/env.js';
import { AssignmentUser, Day, EmailMessage, Enrollment, JobRun, Program, Resource, Submission, SubmissionFile, Task, User } from '../../models/index.js';
import { dayNo, localDate, zone } from '../../utils/dates.js';
import { progressOf } from '../programs.js';
import { purgeExpired } from '../ai/retention.js';
import { processPush } from '../push.js';
import { tick, withoutPaused } from '../schedule.js';
import { announceWeeklyReports, ensureWeeklyReport } from '../weeklyReports.js';
import { planRows, scoresOf } from './events.js';
import { withLock } from './lock.js';
import { processQueue, queueAdmins, queueEmail } from './queue.js';
import { getEmailSettings, getState, setState } from './settings.js';
import { explain, getTransport, hasTransport } from './transport.js';

const OPEN = ['assigned', 'in_progress', 'overdue', 'revision_required'];
const HOUR = 3600_000;
const local = (d) => DateTime.fromJSDate(new Date(d), { zone });
const atTime = (d, time) => { const [hour, minute] = time.split(':').map(Number); return local(d).set({ hour, minute, second: 0, millisecond: 0 }).toJSDate(); };
const student = { model: User, as: 'user', required: true, where: { status: 'active' }, attributes: ['id', 'fullName', 'email', 'status'] };
const withDay = { model: Task, as: 'task', required: true, include: { model: Day, as: 'day' } };
const about = (r) => ({ assignmentId: r.id, dayNumber: dayNo(r.task.day), title: r.task.title, dueAt: r.dueAt });

/** One message per opened task, at the chosen time but never before the task is open. Older openings are not announced late. */
export async function queueDailyTasks(now = new Date()) {
  const settings = await getEmailSettings();
  const rows = await AssignmentUser.findAll({ where: { onHold: false, availableAt: { [Op.lte]: now, [Op.gt]: new Date(+now - 24 * HOUR) } }, include: [{ ...withDay, include: { ...withDay.include, required: true, where: { kind: 'training' } } }, student], order: ['availableAt', 'id'] });
  const groups = new Map();
  for (const r of rows) { const k = `${r.userId}:${localDate(r.availableAt)}`; groups.set(k, [...(groups.get(k) ?? []), r]); }
  let queued = 0;
  for (const [key, all] of groups) {
    if (now < atTime(all[0].availableAt, settings.dailyTaskTime)) continue;
    const open = (await withoutPaused(all)).filter((r) => ['assigned', 'in_progress'].includes(r.status));
    if (!open.length) continue;
    if (all.length > 3) { // a whole program opened at once: one summary instead of ninety messages
      queued += await queueEmail('task_unlocked', open[0].user, { count: open.length, items: open.slice(0, 10).map((r) => `Day ${r.task.day.dayNumber}: ${r.task.title}`) }, { key: `many-${key}`, settings });
    } else {
      for (const r of open) queued += await queueEmail('task_unlocked', r.user, { ...about(r), objective: r.task.learningObjectives?.split('\n')[0].slice(0, 300) }, { key: `${r.id}-${+r.availableAt}`, related: ['assignment', r.id], settings });
    }
  }
  return queued;
}

/** Before the deadline, on the day itself, and after it. The deadline is part of the key, so a moved deadline is announced again. */
export async function queueReminders(now = new Date()) {
  const s = await getEmailSettings();
  const longest = Math.max(0, ...s.overdueDays);
  const rows = await withoutPaused(await AssignmentUser.findAll({
    where: { status: OPEN, onHold: false, availableAt: { [Op.lte]: now }, dueAt: { [Op.gt]: new Date(+now - (longest + 2) * 24 * HOUR), [Op.lt]: new Date(+now + Math.max(s.remindBeforeHours, 24) * HOUR) } },
    include: [withDay, student],
  }));
  const today = localDate(now);
  // Reminders already written, so that the limits per task and per day hold across all runs.
  const sent = rows.length ? await EmailMessage.findAll({ where: { notificationType: 'deadline_reminder', recipientUserId: [...new Set(rows.map((r) => r.userId))], createdAt: { [Op.gt]: new Date(+now - 45 * 24 * HOUR) } }, attributes: ['recipientUserId', 'relatedEntityId', 'createdAt', 'idempotencyKey'] }) : [];
  const tally = (m, k) => m.set(k, (m.get(k) ?? 0) + 1);
  const perTask = sent.reduce((m, e) => tally(m, Number(e.relatedEntityId)), new Map());
  const perDay = sent.filter((e) => localDate(e.createdAt) === today).reduce((m, e) => tally(m, e.recipientUserId), new Map());
  let queued = 0;
  for (const r of rows.sort((a, b) => a.dueAt - b.dueAt)) {
    const before = new Date(+r.dueAt - s.remindBeforeHours * HOUR);
    const late = r.dueAt <= now ? Math.round(DateTime.fromISO(today).diff(DateTime.fromISO(localDate(r.dueAt)), 'days').days) : 0;
    let stage = null;
    if (r.dueAt > now && localDate(r.dueAt) === today) {
      // The evening reminder never comes after the deadline itself.
      const time = new Date(Math.min(+atTime(r.dueAt, s.dueDateTime), +r.dueAt - HOUR));
      if (s.remindOnDueDate && now >= time) stage = 'today';
    }
    // A task that opened inside the reminder window was just announced, so an extra "due soon" would only repeat it.
    if (!stage && r.dueAt > now && s.remindBeforeHours && now >= before && r.availableAt <= before) stage = 'before';
    if (!stage && late > 0 && s.overdueDays.includes(late) && now >= atTime(now, s.overdueTime)) stage = 'overdue';
    if (!stage || (perTask.get(r.id) ?? 0) >= s.maxRemindersPerTask || (perDay.get(r.userId) ?? 0) >= s.maxRemindersPerDay) continue;
    const added = await queueEmail('deadline_reminder', r.user, { ...about(r), stage }, { key: `${stage}${stage === 'overdue' ? late : ''}-${r.id}-${+r.dueAt}`, related: ['assignment', r.id], settings: s });
    if (added) { tally(perTask, r.id); tally(perDay, r.userId); }
    queued += added;
  }
  return queued;
}

/** One report per running program and calendar week. */
export async function queueWeeklyReports(now = new Date()) {
  const settings = await getEmailSettings();
  const plans = await Enrollment.findAll({ where: { status: 'active' }, include: [student, { model: Program, as: 'program', required: true, where: { status: 'published' } }] });
  const end = local(now); const start = end.minus({ days: 7 }).startOf('day'); const since = start.toJSDate();
  let queued = 0;
  let reports = 0;
  for (const plan of plans) {
    const rows = await planRows(plan.userId, plan.programId);
    const progress = progressOf(rows, plan, now);
    if (!progress.unlockedDays) continue; // not started
    const finished = rows.filter((r) => ['completed', 'approved'].includes(r.status) && r.completedAt >= since);
    if (progress.approved === progress.totalDays && !finished.length) continue; // finished in an earlier week
    const report = await ensureWeeklyReport(plan, now);
    if (report) reports += 1;
    const sent = await Submission.findAll({ where: { assignmentUserId: rows.map((r) => r.id), status: { [Op.ne]: 'draft' } } });
    queued += await queueEmail('weekly_report', plan.user, {
      programId: plan.programId, programTitle: plan.program.title, reportId: report?.id, from: start.toISODate(), to: end.minus({ days: end.hour < 12 ? 1 : 0 }).toISODate(),
      assigned: progress.totalDays, unlocked: progress.unlockedDays, submitted: new Set(sent.map((x) => x.assignmentUserId)).size, approved: progress.approved,
      pendingReview: progress.submitted + progress.underReview, revision: progress.revisionRequired, overdue: progress.overdue, completionPercent: progress.completionPercent,
      week: {
        opened: rows.filter((r) => !r.onHold && r.availableAt > since && r.availableAt <= now).length, submitted: new Set(sent.filter((x) => x.submittedAt >= since).map((x) => x.assignmentUserId)).size,
        approved: finished.length, averageScore: scoresOf(finished).averageScore,
      },
    }, { key: `${plan.id}-${end.toFormat("kkkk'W'WW")}`, related: ['enrollment', plan.id], settings });
  }
  await announceWeeklyReports(reports, now);
  return queued;
}

// ---- health ----
export async function checkSmtp() {
  let result = { ok: false, message: 'SMTP is not configured on the server.' };
  if (hasTransport()) {
    try { await getTransport().verify(); result = { ok: true, message: 'Connection and login work.' }; } catch (err) { result = { ok: false, message: explain(err).message }; }
  }
  result.checkedAt = new Date();
  await setState('smtp', result);
  return result;
}
const gb = (bytes) => `${Math.round((bytes / 1024 ** 3) * 10) / 10} GB`;
export async function checkStorage(now = new Date()) {
  const { storageLimitGb, storageAlertPercent } = await getEmailSettings();
  const used = Number(await SubmissionFile.sum('sizeBytes')) + Number(await Resource.sum('sizeBytes'));
  // Only against the limit an administrator entered: on shared hosting the disk itself belongs to many customers and says nothing.
  const limit = storageLimitGb ? storageLimitGb * 1024 ** 3 : null;
  const usedPercent = limit ? Math.round((used / limit) * 1000) / 10 : null;
  const critical = usedPercent !== null && usedPercent >= storageAlertPercent;
  if (critical) await queueAdmins('admin_storage_critical', { used: gb(used), limit: gb(limit), usedPercent }, { key: localDate(now), related: ['storage', env.STORAGE_DRIVER] });
  return { uploads: gb(used), usedPercent, critical };
}
/** Called by scripts/cron/report-backup.js, which a backup command runs when it ends. */
export async function reportBackup(result, reason) {
  const happenedAt = new Date();
  await setState('backup', { result, reason: reason || null, happenedAt });
  if (result === 'ok') return 0;
  return queueAdmins(result === 'failed' ? 'admin_backup_failed' : 'admin_backup_verification_failed', { reason: (reason || 'No reason was given.').slice(0, 300), happenedAt }, { key: happenedAt.toISOString(), related: ['backup', result] });
}
async function health() {
  const expired = await purgeExpired(); // first: a mail problem must not stop it
  const smtp = await checkSmtp();
  const storage = await checkStorage();
  const oldest = await EmailMessage.min('createdAt', { where: { deliveryStatus: ['PENDING', 'RETRY_SCHEDULED'], nextAttemptAt: { [Op.lt]: new Date(Date.now() - HOUR) } } });
  const backup = await getState('backup');
  await JobRun.destroy({ where: { startedAt: { [Op.lt]: new Date(Date.now() - 60 * 24 * HOUR) } } });
  if (!smtp.ok) throw Object.assign(new Error(smtp.message), { safe: true });
  return { smtp: 'ok', expiredAi: expired, storage, queue: oldest ? 'messages are waiting longer than one hour' : 'ok', lastBackupReport: backup?.happenedAt ?? null };
}

// ---- running ----
const andSend = async (queued) => ({ queued, push: await processPush(), delivery: await processQueue() });
export const JOBS = {
  'email-queue': { label: 'Send waiting emails and phone notifications', run: async () => { const push = await processPush(); return { ...await processQueue(), push }; } },
  // tick() marks overdue work and writes the in-app notices; on hosts that stop an idle app, cron is what keeps it going.
  'daily-tasks': { label: 'Announce new tasks', run: async () => { await tick(); return andSend(await queueDailyTasks()); } },
  'deadline-reminders': { label: 'Deadline reminders', run: async () => { await tick(); return andSend(await queueReminders()); } },
  'weekly-reports': { label: 'Weekly reports', run: async () => andSend(await queueWeeklyReports()) },
  'ai-retention': { label: 'Delete AI transcripts and reports after 90 days', run: () => purgeExpired() },
  health: { label: 'Daily health check', run: health },
};

/** Runs one job, never twice at the same time, and keeps a log of it. */
export async function runJob(name, source = 'cron') {
  const startedAt = new Date();
  const outcome = await withLock(`job:${name}`, async () => {
    const log = await JobRun.create({ job: name, source, status: 'running', startedAt });
    try {
      const summary = await JOBS[name].run();
      await log.update({ status: 'ok', finishedAt: new Date(), summary });
      return { status: 'ok', summary };
    } catch (err) {
      if (!err.safe) console.error(`Job ${name} failed`, err);
      const error = err.safe ? err.message : 'The job stopped with an error. The server log has details.';
      await log.update({ status: 'failed', finishedAt: new Date(), error });
      return { status: 'failed', error };
    }
  });
  return outcome.skipped ? { status: 'skipped' } : outcome;
}

/** For servers without cron, for example a local one. Stands back while cron is working. */
const last = {};
export async function runWebJobs(now = new Date()) {
  if (await JobRun.count({ where: { job: 'email-queue', source: 'cron', startedAt: { [Op.gt]: new Date(Date.now() - 20 * 60_000) } } })) return;
  await queueDailyTasks(now);
  if (!last.hour || now - last.hour > HOUR) { last.hour = now; await queueReminders(now); }
  const t = local(now);
  if (t.weekday === 1 && t.hour >= 8 && last.week !== t.toISODate()) { last.week = t.toISODate(); await queueWeeklyReports(now); }
  await processQueue({ maxMs: 50_000 });
}
