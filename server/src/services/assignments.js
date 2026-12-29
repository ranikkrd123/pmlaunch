import { Op } from 'sequelize';
import { Assignment, AssignmentUser, Day, Phase, Program, Submission, Task, User, sequelize } from '../models/index.js';
import { FINAL, computeDueAt, dayNo } from '../utils/dates.js';
import { conflict, invalid, notFound } from '../utils/errors.js';
import { audit } from './audit.js';
import { ROLE } from './notifications.js';
import { syncSchedule } from './schedule.js';
import { getSettings } from './settings.js';
import { EDITABLE } from './submissions.js';

/** Include tree shared by every list of student work; filters are optional. The final assessment is left out unless `kind` is 'assessment' or 'all'. */
export const taskTree = ({ programId, phaseId, dayId, kind = 'training' } = {}, task = {}) => ({
  model: Task, as: 'task', required: true, ...task,
  include: [{
    model: Day, as: 'day', required: true, where: { ...(programId && { programId }), ...(phaseId && { phaseId }), ...(dayId && { id: dayId }), ...(kind !== 'all' && { kind }) },
    include: [{ model: Phase, as: 'phase' }, { model: Program, as: 'program', paranoid: false }],
  }, ...(task.include ?? [])],
});
export const presentTaskRef = (t) => ({
  id: t.id, title: t.title, submissionType: t.submissionType, maxMarks: Number(t.maxMarks), estimatedMinutes: t.estimatedMinutes,
  kind: t.day.kind, dayNumber: dayNo(t.day), dayTitle: t.day.title, phaseId: t.day.phaseId, phaseTitle: t.day.phase?.title ?? FINAL, programId: t.day.programId, programTitle: t.day.program.title,
});
export const presentAssignment = (a) => ({
  id: a.id, status: a.status, isManual: a.isManual, onHold: a.onHold, availableAt: a.availableAt, dueAt: a.dueAt, startedAt: a.startedAt, submittedAt: a.submittedAt,
  completedAt: a.completedAt, score: a.finalScore == null ? null : Number(a.finalScore), task: presentTaskRef(a.task),
  ...(a.user && { user: { id: a.user.id, fullName: a.user.fullName, email: a.user.email } }),
});

export async function listAssignments({ userId, taskId, status, page, pageSize, ...content }) {
  const { rows, count } = await AssignmentUser.findAndCountAll({
    where: { ...(userId && { userId }), ...(taskId && { taskId }), ...(status && { status }) },
    include: [taskTree({ ...content, kind: 'all' }), { model: User, as: 'user', required: true }],
    order: [['availableAt', 'DESC'], ['id', 'DESC']], limit: pageSize, offset: (page - 1) * pageSize,
  });
  return { items: rows.map(presentAssignment), total: count, page, pageSize };
}

/** Manual override: gives any published task to chosen students, whatever their schedule says. */
export const assignManually = ({ taskId, userIds, availableAt, dueAt, note }, ctx) => sequelize.transaction(async (transaction) => {
  const task = await Task.findByPk(taskId, { include: 'day', transaction });
  if (!task) throw notFound('Task');
  if (task.status !== 'published') throw conflict('Publish the task before you assign it');
  if (task.day.kind === 'assessment') throw conflict('The final assessment opens by itself when the student is ready for it');
  const students = await User.findAll({ where: { id: userIds, roleId: ROLE.STUDENT }, transaction });
  if (students.length !== new Set(userIds).size) throw invalid('One of the selected students no longer exists');

  const opens = availableAt ?? new Date();
  const due = dueAt ?? computeDueAt(task, opens, (await getSettings(transaction)).defaultDueDays);
  if (due <= opens) throw invalid('The due date must be after the availability date', { dueAt: 'Must be later' });
  const header = await Assignment.create({ taskId, source: 'manual', assignedBy: ctx.userId, note }, { transaction });
  const skipped = [];
  let assigned = 0;
  for (const s of students) {
    const row = await AssignmentUser.findOne({ where: { userId: s.id, taskId }, transaction, lock: transaction.LOCK.UPDATE });
    if (row && !EDITABLE.includes(row.status)) { skipped.push({ id: s.id, fullName: s.fullName, status: row.status }); continue; }
    if (!row) await AssignmentUser.create({ assignmentId: header.id, taskId, userId: s.id, isManual: true, availableAt: opens, dueAt: due }, { transaction });
    else await reschedule(row, { assignmentId: header.id, opens, due, release: true }, transaction);
    assigned += 1;
  }
  await audit(ctx, 'task.assigned_manually', 'task', taskId, { userIds, availableAt: opens, dueAt: due }, transaction);
  return { assigned, skipped };
});

/** `release` also opens the task while the program is paused; a plain date change stays on hold. */
async function reschedule(row, { assignmentId, opens, due, release }, transaction) {
  const patch = { isManual: true, ...(release && { onHold: false }), dueAt: due, dueRemindedAt: null, ...(assignmentId && { assignmentId }) };
  if (!row.startedAt) Object.assign(patch, { availableAt: opens, unlockNotifiedAt: null });
  if (row.status === 'overdue' && due > new Date()) Object.assign(patch, { status: row.startedAt ? 'in_progress' : 'assigned', overdueNotifiedAt: null });
  await row.update(patch, { transaction });
}

export const updateAssignment = (id, { availableAt, dueAt }, ctx) => sequelize.transaction(async (transaction) => {
  const row = await AssignmentUser.findByPk(id, { transaction, lock: transaction.LOCK.UPDATE });
  if (!row) throw notFound('Assignment');
  if (!EDITABLE.includes(row.status)) throw conflict('This task has been submitted, so its dates cannot change');
  if (availableAt && row.startedAt && +availableAt !== +row.availableAt) throw conflict('The student has already started this task, so only the due date can change');
  const before = { availableAt: row.availableAt, dueAt: row.dueAt };
  const opens = availableAt ?? row.availableAt;
  dueAt ??= computeDueAt(await Task.findByPk(row.taskId, { transaction }), opens, (await getSettings(transaction)).defaultDueDays);
  if (dueAt <= opens) throw invalid('The due date must be after the availability date', { dueAt: 'Must be later' });
  await reschedule(row, { opens, due: dueAt }, transaction);
  await audit(ctx, 'assignment.rescheduled', 'assignment', id, { taskId: row.taskId, userId: row.userId, before, after: { availableAt: opens, dueAt } }, transaction);
});

/** Removes an override. Enrolled students fall back to their normal schedule. */
export const removeAssignment = (id, ctx) => sequelize.transaction(async (transaction) => {
  const row = await AssignmentUser.findByPk(id, { transaction, lock: transaction.LOCK.UPDATE });
  if (!row) throw notFound('Assignment');
  if (!row.isManual) throw conflict('This task comes from the program schedule. Change the enrollment or unpublish the task instead.');
  if (row.startedAt || await Submission.count({ where: { assignmentUserId: id }, transaction })) throw conflict('The student has already started this task');
  await row.destroy({ transaction });
  await syncSchedule({ userId: row.userId }, transaction);
  await audit(ctx, 'assignment.removed', 'assignment', id, { taskId: row.taskId, userId: row.userId }, transaction);
});

export const visibleTo = (userId) => ({ userId, onHold: false, availableAt: { [Op.lte]: new Date() } });
