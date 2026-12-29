import { DateTime } from 'luxon';
import { Op } from 'sequelize';
import { Assignment, AssignmentUser, Day, Enrollment, Program, Task, User, sequelize } from '../models/index.js';
import { computeDueAt, dayText, scheduler, zone } from '../utils/dates.js';
import { getSettings } from './settings.js';
import { notify, notifyAdmins } from './notifications.js';
import { openAssessments } from './assessment.js';
import { tasksOverdue } from './email/events.js';

const same = (a, b) => (a ? +new Date(a) : null) === (b ? +new Date(b) : null);

/**
 * Makes task_assignment_users match the published content and enrollments. Safe to run any number of times.
 * Work a student has already started is never removed. Pausing keeps every row and only holds the days that have not opened.
 */
export async function syncSchedule({ programId, userId } = {}, transaction) {
  if (!transaction) return sequelize.transaction((t) => syncSchedule({ programId, userId }, t));
  const { defaultDueDays } = await getSettings(transaction);
  await withdraw({ programId, userId }, transaction);

  const enrollments = await Enrollment.findAll({
    where: { ...(programId && { programId }), ...(userId && { userId }) },
    include: [
      'pauses',
      { model: Program, as: 'program', required: true, where: { status: 'published' } },
      { model: User, as: 'user', required: true, attributes: ['id'] },
    ],
    transaction,
  });

  const tasksByProgram = new Map();
  for (const e of enrollments) {
    if (!tasksByProgram.has(e.programId)) {
      tasksByProgram.set(e.programId, await Task.findAll({
        where: { status: 'published' },
        include: { model: Day, as: 'day', required: true, where: { programId: e.programId, status: 'published', kind: 'training' } },
        transaction,
      }));
    }
    const tasks = tasksByProgram.get(e.programId);
    if (!tasks.length) continue;
    const rows = await AssignmentUser.findAll({ where: { userId: e.userId, taskId: tasks.map((t) => t.id) }, transaction });
    const existing = new Map(rows.map((r) => [r.taskId, r]));
    const missing = [];
    const paused = e.status === 'paused';
    const tz = e.timezone || zone;
    const opening = scheduler(e, e.pauses);
    const now = new Date();

    for (const task of tasks) {
      const availableAt = opening(task.day, task);
      const row = existing.get(task.id);
      if (!row) {
        missing.push({ taskId: task.id, userId: e.userId, onHold: paused, availableAt, dueAt: computeDueAt(task, availableAt, defaultDueDays, e.pauses, tz) });
        continue;
      }
      if (!paused && row.onHold) await AssignmentUser.update({ onHold: false }, { where: { id: row.id }, transaction });
      if (row.isManual || !['assigned', 'in_progress', 'overdue'].includes(row.status)) continue;
      const opensAt = row.startedAt ? row.availableAt : availableAt;
      const dueAt = computeDueAt(task, opensAt, defaultDueDays, e.pauses, tz);
      const onHold = paused && !row.startedAt && (row.onHold || opensAt > now);
      if (same(row.availableAt, opensAt) && same(row.dueAt, dueAt) && row.onHold === onHold) continue;
      const patch = { availableAt: opensAt, dueAt, onHold, ...(!same(row.dueAt, dueAt) && { dueRemindedAt: null }) };
      if (row.status === 'overdue' && dueAt > now) Object.assign(patch, { status: row.startedAt ? 'in_progress' : 'assigned', overdueNotifiedAt: null });
      // Repeating the status keeps a submission that lands meanwhile from being overwritten.
      await AssignmentUser.update(patch, { where: { id: row.id, status: row.status }, transaction });
    }
    if (missing.length) {
      const headers = await scheduleHeaders(missing.map((m) => m.taskId), transaction);
      await AssignmentUser.bulkCreate(missing.map((m) => ({ ...m, assignmentId: headers.get(m.taskId) })), { ignoreDuplicates: true, transaction });
    }
  }
}

async function scheduleHeaders(taskIds, transaction) {
  const load = async () => new Map((await Assignment.findAll({ where: { taskId: taskIds, source: 'schedule' }, transaction })).map((a) => [a.taskId, a.id]));
  const headers = await load();
  const fresh = taskIds.filter((id) => !headers.has(id));
  if (!fresh.length) return headers;
  await Assignment.bulkCreate(fresh.map((taskId) => ({ taskId, source: 'schedule' })), { transaction });
  return load();
}

/** Removes untouched rows for content that is no longer published or enrollments that ended. */
async function withdraw({ programId, userId }, transaction) {
  const rows = await AssignmentUser.findAll({
    where: { startedAt: null, status: ['assigned', 'overdue'], ...(userId && { userId }) },
    include: {
      model: Task, as: 'task', required: true,
      include: {
        model: Day, as: 'day', required: true, ...(programId && { where: { programId } }),
        include: { model: Program, as: 'program', paranoid: false },
      },
    },
    transaction,
  });
  if (!rows.length) return;
  const enrollments = await Enrollment.findAll({ where: { userId: [...new Set(rows.map((r) => r.userId))] }, transaction });
  const enrolled = new Set(enrollments.map((e) => `${e.userId}:${e.programId}`));
  const stale = rows.filter((r) => {
    const { task } = r;
    const live = task.status === 'published' && task.day.status === 'published'
      && task.day.program.status === 'published' && !task.day.program.deletedAt;
    if (!live) return true;
    return (!r.isManual || task.day.kind === 'assessment') && !enrolled.has(`${r.userId}:${task.day.programId}`);
  });
  if (stale.length) await AssignmentUser.destroy({ where: { id: stale.map((r) => r.id) }, transaction });
}

const byUser = (rows) => {
  const map = new Map();
  for (const r of rows) map.set(r.userId, [...(map.get(r.userId) ?? []), r]);
  return map;
};
const withTask = { model: Task, as: 'task', required: true, attributes: ['id', 'title'], include: { model: Day, as: 'day', attributes: ['id', 'programId', 'dayNumber', 'kind'] } };
const activeUser = { model: User, as: 'user', required: true, where: { status: 'active' }, attributes: ['id', 'fullName'] };

/** Deadlines do not run while the student's program is paused. */
export async function withoutPaused(rows, transaction) {
  if (!rows.length) return rows;
  const paused = await Enrollment.findAll({ where: { status: 'paused', userId: [...new Set(rows.map((r) => r.userId))] }, transaction });
  const keys = new Set(paused.map((e) => `${e.userId}:${e.programId}`));
  return rows.filter((r) => !keys.has(`${r.userId}:${r.task.day.programId}`));
}

const day = (r) => dayText(r.task.day, r.task.title);
const until = (d) => DateTime.fromJSDate(d, { zone }).toFormat('d LLL, h:mm a');

/** Sends one message per task, or a single summary when many change at once. */
async function announce(rows, key, single, summary, send) {
  for (const list of byUser(rows).values()) {
    if (list.length > 3) await send(list[0].userId, { ...summary(list), dedupeKey: `${key}:bulk:${list[0].id}` });
    else for (const r of list) await send(r.userId, { ...single(r), dedupeKey: `${key}:${r.id}:${+(r.dueAt ?? 0)}` });
  }
}

/** A student who heard about the task only recently is not reminded in the same breath, but in the last hour before the deadline. */
function reminderIsDue(r, now, reminderHours) {
  const told = Math.max(+r.availableAt, +(r.unlockNotifiedAt ?? now));
  const hours = (n) => +r.dueAt - n * 3600_000;
  return told <= hours(reminderHours) || (+now >= hours(1) && told <= hours(2));
}

/** Runs every minute: unlock notices, deadline reminders, overdue marking. */
export async function tick(now = new Date()) {
  const { reminderHours } = await getSettings();

  await sequelize.transaction(async (transaction) => {
    const unlocked = await AssignmentUser.findAll({ where: { unlockNotifiedAt: null, onHold: false, availableAt: { [Op.lte]: now } }, include: [withTask, activeUser], transaction });
    if (!unlocked.length) return;
    await announce(unlocked, 'assigned',
      (r) => ({ type: 'task_assigned', title: 'New daily task available', body: day(r), link: `/my-tasks/${r.id}` }),
      (l) => ({ type: 'task_assigned', title: `${l.length} new tasks available`, body: 'Open your task list to see them.', link: '/my-tasks' }),
      (u, m) => notify(u, m, transaction));
    await AssignmentUser.update({ unlockNotifiedAt: now }, { where: { id: unlocked.map((r) => r.id) }, transaction });
  });

  await sequelize.transaction(async (transaction) => {
    const due = (await withoutPaused(await AssignmentUser.findAll({
      where: {
        status: ['assigned', 'in_progress', 'revision_required'], dueRemindedAt: null, onHold: false, availableAt: { [Op.lte]: now },
        dueAt: { [Op.gt]: now, [Op.lte]: new Date(+now + reminderHours * 3600_000) },
      },
      include: [withTask, activeUser], transaction,
    }), transaction)).filter((r) => reminderIsDue(r, now, reminderHours));
    if (!due.length) return;
    await announce(due, 'due',
      (r) => ({ type: 'deadline', title: 'Reminder: task pending', body: `${day(r)}. Send it before ${until(r.dueAt)}.`, link: `/my-tasks/${r.id}` }),
      (l) => ({ type: 'deadline', title: `Reminder: ${l.length} tasks pending`, body: 'Their deadlines are close.', link: '/my-tasks' }),
      (u, m) => notify(u, m, transaction));
    await AssignmentUser.update({ dueRemindedAt: now }, { where: { id: due.map((r) => r.id) }, transaction });
  });

  await sequelize.transaction(async (transaction) => {
    const late = await withoutPaused(await AssignmentUser.findAll({
      where: { status: ['assigned', 'in_progress'], onHold: false, dueAt: { [Op.lt]: now }, availableAt: { [Op.lte]: now } },
      include: [withTask, activeUser], transaction,
    }), transaction);
    if (!late.length) return;
    // The status condition is repeated so a submission that lands meanwhile is not overwritten.
    await AssignmentUser.update({ status: 'overdue', overdueNotifiedAt: now }, { where: { id: late.map((r) => r.id), status: ['assigned', 'in_progress'] }, transaction });
    await announce(late, 'overdue',
      (r) => ({ type: 'overdue', title: 'Assignment overdue', body: `${r.user.fullName}: ${r.task.title}`, link: `/admin/assignments?userId=${r.userId}&status=overdue` }),
      (l) => ({ type: 'overdue', title: `${l.length} assignments overdue`, body: l[0].user.fullName, link: `/admin/assignments?userId=${l[0].userId}&status=overdue` }),
      (_, m) => notifyAdmins(m, transaction));
    await announce(late, 'pending',
      (r) => ({ type: 'task_pending', title: 'Task pending: the deadline has passed', body: `${day(r)}. You can still send it.`, link: `/my-tasks/${r.id}` }),
      (l) => ({ type: 'task_pending', title: `${l.length} tasks are pending`, body: 'Their deadlines have passed. You can still send them.', link: '/my-tasks' }),
      (u, m) => notify(u, m, transaction));
    await tasksOverdue(late, transaction);
  });
  await openAssessments();
}
