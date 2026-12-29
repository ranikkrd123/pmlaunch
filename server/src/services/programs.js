import { Op } from 'sequelize';
import { AssignmentUser, Day, Enrollment, EnrollmentPause, Program, Submission, Task, User, sequelize } from '../models/index.js';
import { addDays, dayStart, daysBetween, localDate, localNow, zone } from '../utils/dates.js';
import { DateTime } from 'luxon';
import { conflict, invalid, notFound } from '../utils/errors.js';
import { taskTree } from './assignments.js';
import { audit } from './audit.js';
import { programAssigned, programStatus } from './email/events.js';
import { ROLE, notify } from './notifications.js';
import { syncSchedule, tick } from './schedule.js';

const LOCK = (transaction) => ({ transaction, lock: transaction.LOCK.UPDATE });

// ---- readiness ----
const REQUIRED = {
  learningObjectives: 'learning objective', explanation: 'explanation', examples: 'examples', instructions: 'learning steps', activity: 'practical activity',
  assignment: 'assignment', expectedSubmission: 'expected submission', passingMarks: 'passing marks', estimatedMinutes: 'estimated time',
};
/** Everything a student needs before a whole program is handed over. Returns one entry per day that is not ready. */
export async function programReadiness(programId, transaction) {
  const program = await Program.findByPk(programId, { transaction });
  if (!program) throw notFound('Program');
  const days = await Day.findAll({ where: { programId }, include: { model: Task, as: 'tasks', include: ['questions', 'criteria'] }, transaction });
  const byNumber = new Map(days.map((d) => [d.dayNumber, d]));
  const problems = [];
  for (let dayNumber = 1; dayNumber <= program.durationDays; dayNumber += 1) {
    const day = byNumber.get(dayNumber);
    const add = (problem) => problems.push({ dayNumber, title: day?.title ?? null, problem });
    if (!day) { add('This day does not exist'); continue; }
    const tasks = day.tasks.filter((t) => t.status === 'published');
    if (!tasks.length) { add(day.tasks.length ? 'The task is not published' : 'There is no task'); continue; }
    if (day.status !== 'published') { add('The day is not published'); continue; }
    for (const t of tasks) {
      const missing = Object.entries(REQUIRED).filter(([k]) => !String(t[k] ?? '').trim()).map(([, label]) => label);
      if (!t.questions.length) missing.push('questions');
      if (!t.criteria.length) missing.push('evaluation criteria');
      if (['video', 'video_written'].includes(t.submissionType) && !t.videoInstructions?.trim()) missing.push('video instructions');
      if (missing.length) add(`Missing: ${missing.join(', ')}`);
    }
  }
  return { programId: program.id, title: program.title, status: program.status, durationDays: program.durationDays, readyDays: program.durationDays - new Set(problems.map((p) => p.dayNumber)).size, ready: !problems.length, problems };
}

// ---- progress ----
/** Every assigned day is in exactly one state, so the counts always add up to the total. */
const STATE = { completed: 'approved', approved: 'approved', under_review: 'under_review', submitted: 'submitted', revision_required: 'revision_required', overdue: 'overdue', in_progress: 'in_progress', assigned: 'available' };
const isLocked = (row, now) => row.onHold || row.availableAt > now;
export const stateOf = (row, now = new Date()) => (isLocked(row, now) ? 'locked' : STATE[row.status]);
// When a day has several tasks, the one that still needs most decides.
const URGENCY = ['overdue', 'revision_required', 'in_progress', 'available', 'locked', 'submitted', 'under_review', 'approved'];

export function progressOf(rows, enrollment, now = new Date()) {
  const days = new Map();
  for (const r of rows) {
    const state = stateOf(r, now);
    const known = days.get(r.task.day.dayNumber);
    if (!known || URGENCY.indexOf(state) < URGENCY.indexOf(known)) days.set(r.task.day.dayNumber, state);
  }
  const count = (s) => [...days.values()].filter((v) => v === s).length;
  const opened = rows.filter((r) => !isLocked(r, now)).map((r) => r.task.day.dayNumber);
  const upcoming = rows.filter((r) => !r.onHold && r.availableAt > now).map((r) => +r.availableAt);
  const approved = count('approved');
  return {
    totalDays: days.size, available: count('available'), inProgress: count('in_progress'), submitted: count('submitted'), underReview: count('under_review'), approved,
    revisionRequired: count('revision_required'), overdue: count('overdue'), locked: count('locked'),
    unlockedDays: days.size - count('locked'), completionPercent: days.size ? Math.round((approved / days.size) * 1000) / 10 : 0,
    currentDay: opened.length ? Math.max(...opened) : null,
    nextUnlockAt: enrollment?.status !== 'paused' && upcoming.length ? new Date(Math.min(...upcoming)) : null,
  };
}

// ---- schedule ----
export const presentPause = (p) => ({ id: p.id, pausedAt: p.pausedAt, resumedAt: p.resumedAt, reason: p.reason, days: p.resumedAt ? daysBetween(localDate(p.pausedAt), localDate(p.resumedAt)) : null });
const presentPlan = (e) => ({
  id: e.id, status: e.status, startDate: e.startDate, unlockMode: e.unlockMode, unlockTime: e.unlockTime, timezone: e.timezone, assignedAt: e.createdAt,
  pauses: [...e.pauses].sort((a, b) => b.id - a.id).map(presentPause),
});
async function findPlan(userId, programId, transaction) {
  const enrollment = await Enrollment.findOne({ where: { userId, programId }, include: ['pauses', { model: Program, as: 'program', required: true }, { model: User, as: 'user', required: true }], transaction });
  if (!enrollment) throw notFound('Program assignment');
  return enrollment;
}
const planRows = (userId, programId, transaction) => AssignmentUser.findAll({ where: { userId }, include: [taskTree({ programId })], transaction });

/** The complete schedule for the administrator, with the content status of every day. */
export async function getSchedule(userId, programId) {
  const enrollment = await findPlan(userId, programId);
  const rows = await planRows(userId, programId);
  const sent = await Submission.findAll({ where: { assignmentUserId: rows.map((r) => r.id), status: { [Op.ne]: 'draft' } }, order: ['submissionNumber'] });
  const latest = new Map(sent.map((s) => [s.assignmentUserId, s]));
  const now = new Date();
  return {
    student: { id: enrollment.user.id, fullName: enrollment.user.fullName, email: enrollment.user.email },
    program: { id: enrollment.program.id, title: enrollment.program.title, durationDays: enrollment.program.durationDays },
    enrollment: presentPlan(enrollment), progress: progressOf(rows, enrollment, now),
    days: rows.sort((a, b) => a.task.day.dayNumber - b.task.day.dayNumber || a.id - b.id).map((r) => ({
      assignmentId: r.id, taskId: r.taskId, dayNumber: r.task.day.dayNumber, title: r.task.title, phaseTitle: r.task.day.phase.title,
      state: stateOf(r, now), onHold: r.onHold, isManual: r.isManual, availableAt: r.availableAt, dueAt: r.dueAt, date: localDate(r.availableAt, enrollment.timezone),
      score: r.finalScore == null ? null : Number(r.finalScore), submissionId: latest.get(r.id)?.id ?? null, attempts: latest.get(r.id)?.submissionNumber ?? 0,
    })),
  };
}

export async function getProgress(userId, programId) {
  const enrollment = await findPlan(userId, programId);
  return { programId, programTitle: enrollment.program.title, durationDays: enrollment.program.durationDays, enrollment: presentPlan(enrollment), ...progressOf(await planRows(userId, programId), enrollment) };
}

/** Answers "may I open this day?" without revealing any content of a locked day. */
export async function checkDay(userId, programId, dayNumber) {
  const enrollment = await findPlan(userId, programId);
  const rows = (await planRows(userId, programId)).filter((r) => r.task.day.dayNumber === dayNumber);
  if (!rows.length) throw notFound('Day');
  const now = new Date();
  const open = rows.filter((r) => !isLocked(r, now));
  const [first] = rows.sort((a, b) => a.availableAt - b.availableAt);
  const paused = !open.length && first.onHold;
  return {
    dayNumber, title: first.task.day.title, available: open.length > 0, reason: open.length ? null : paused ? 'paused' : 'not_yet_open',
    availableAt: paused ? null : first.availableAt, timezone: enrollment.timezone, tasks: open.map((r) => ({ id: r.id, title: r.task.title, state: stateOf(r, now) })),
  };
}

// ---- assign, pause, resume ----
/** Creates the enrollment and all daily assignments in one transaction. Calling it again changes nothing. */
export async function assignProgram(programId, { userId, startDate, unlockMode = 'daily', unlockTime = '00:00' }, ctx) {
  const result = await sequelize.transaction(async (transaction) => {
    // The lock makes two clicks at the same moment run one after the other.
    const student = await User.findOne({ where: { id: userId, roleId: ROLE.STUDENT }, ...LOCK(transaction) });
    if (!student) throw notFound('Student');
    if (student.status !== 'active') throw conflict('This account is inactive. Activate it before you assign a program.');
    const existing = await Enrollment.findOne({ where: { userId, programId }, transaction });
    if (!existing) {
      const check = await programReadiness(programId, transaction);
      if (check.status !== 'published') throw conflict('Publish the program before you assign it');
      if (!check.ready) {
        const { dayNumber, problem } = check.problems[0];
        throw conflict(`${check.durationDays - check.readyDays} of ${check.durationDays} days are not ready. Day ${dayNumber}: ${problem}`, { code: 'PROGRAM_NOT_READY' });
      }
      const values = { startDate: startDate ?? localNow().toISODate(), unlockMode, unlockTime, timezone: zone, status: 'active', assignedBy: ctx.userId };
      const enrollment = await Enrollment.create({ userId, programId, ...values }, { transaction });
      await syncSchedule({ userId, programId }, transaction);
      const rows = await planRows(userId, programId, transaction);
      await audit(ctx, 'program.assigned', 'user', userId, { programId, enrollmentId: enrollment.id, assignments: rows.length, ...values, assignedBy: undefined }, transaction);
      await notify(userId, { type: 'schedule', title: 'Training program assigned', body: `${check.title}. Day 1 opens on ${DateTime.fromISO(values.startDate).toFormat('d LLL yyyy')}.`, link: `/my-programs/${programId}`, dedupeKey: `program:${enrollment.id}` }, transaction);
      await programAssigned(userId, programId, transaction);
    }
    return { alreadyAssigned: Boolean(existing) };
  });
  if (!result.alreadyAssigned) await tick();
  return { ...result, userId, ...(await getProgress(userId, programId)) };
}

async function lockPlan(userId, programId, transaction) {
  await Enrollment.findOne({ where: { userId, programId }, ...LOCK(transaction) });
  return findPlan(userId, programId, transaction);
}

/** Days that are open stay usable. Days that are not open yet are held; nothing is deleted. */
export const pauseProgram = (userId, programId, { reason }, ctx) => sequelize.transaction(async (transaction) => {
  const plan = await lockPlan(userId, programId, transaction);
  if (plan.status === 'paused') throw conflict('This program is already paused');
  const now = new Date();
  const today = localDate(now, plan.timezone);
  const opensToday = DateTime.fromJSDate(now, { zone: plan.timezone }).toFormat('HH:mm') >= plan.unlockTime;
  const pause = await EnrollmentPause.create({ enrollmentId: plan.id, pausedAt: now, skippedFrom: opensToday ? addDays(today, 1) : today, reason, pausedBy: ctx.userId }, { transaction });
  await plan.update({ status: 'paused' }, { transaction });
  const waiting = (await planRows(userId, programId, transaction)).filter((r) => !r.startedAt && r.availableAt > now);
  await AssignmentUser.update({ onHold: true }, { where: { id: waiting.map((r) => r.id) }, transaction });
  await audit(ctx, 'program.paused', 'user', userId, { programId, reason, heldDays: waiting.length }, transaction);
  await notify(userId, { type: 'schedule', title: 'Training paused', body: `${plan.program.title}. Open days stay available; new days wait until training continues.`, link: `/my-programs/${programId}` }, transaction);
  await programStatus(plan, true, pause.id, transaction);
});

/** The next locked day opens on the day the program resumes; later days follow. */
export const resumeProgram = (userId, programId, ctx) => sequelize.transaction(async (transaction) => {
  const plan = await lockPlan(userId, programId, transaction);
  if (plan.status !== 'paused') throw conflict('This program is not paused');
  const now = new Date();
  const pause = plan.pauses.filter((p) => !p.resumedAt).sort((a, b) => b.id - a.id)[0];
  const lost = pause ? daysBetween(localDate(pause.pausedAt, plan.timezone), localDate(now, plan.timezone)) : 0;
  if (pause) await pause.update({ resumedAt: now, skippedTo: addDays(localDate(now, plan.timezone), -1), resumedBy: ctx.userId }, { transaction });
  await plan.update({ status: 'active' }, { transaction });
  if (lost > 0) {
    // Deadlines set by hand are not recalculated by the schedule, so they move here, once.
    const fixed = (await planRows(userId, programId, transaction)).filter((r) => r.dueAt && !r.onHold && r.dueAt >= pause.pausedAt && r.availableAt <= pause.pausedAt
      && (r.status === 'revision_required' || (r.isManual && ['assigned', 'in_progress'].includes(r.status))));
    for (const r of fixed) await r.update({ dueAt: DateTime.fromJSDate(r.dueAt).plus({ days: lost }).toJSDate(), dueRemindedAt: null }, { transaction });
  }
  await syncSchedule({ userId, programId }, transaction);
  await audit(ctx, 'program.resumed', 'user', userId, { programId, daysPaused: lost }, transaction);
  await notify(userId, { type: 'schedule', title: 'Training continues', body: plan.program.title, link: `/my-programs/${programId}` }, transaction);
  await programStatus(plan, false, pause?.id, transaction);
});

/** Changes the start date or daily rule. Submitted and started work keeps its dates and history. */
export async function changePlan(userId, programId, { startDate, unlockMode, unlockTime }, ctx, transaction) {
  const plan = await lockPlan(userId, programId, transaction);
  const pick = (e) => ({ startDate: e.startDate, unlockMode: e.unlockMode, unlockTime: e.unlockTime });
  const before = pick(plan);
  if (startDate !== before.startDate && dayStart(startDate) < dayStart(addDays(localNow().toISODate(), -366))) throw invalid('Choose a more recent start date', { startDate: 'Too far in the past' });
  await plan.update({ startDate, unlockMode, unlockTime }, { transaction });
  await syncSchedule({ userId, programId }, transaction);
  await audit(ctx, 'program.schedule_changed', 'user', userId, { programId, before, after: pick(plan) }, transaction);
}
