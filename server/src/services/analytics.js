import { Op } from 'sequelize';
import { DateTime } from 'luxon';
import { ActivityLog, AssignmentUser, EmailMessage, Enrollment, Evaluation, FEEDBACK_FIELDS, Feedback, Program, Resource, Submission, SubmissionFile, User } from '../models/index.js';
import { dayEnd, dayStart, localDate, localNow, zone } from '../utils/dates.js';
import { allApproved, trainingTotals } from './assessment.js';
import { presentAssignment, presentTaskRef, taskTree } from './assignments.js';
import { getEmailSettings } from './email/settings.js';
import { progressOf } from './programs.js';
import { ROLE } from './notifications.js';

const DONE = ['approved', 'completed'];
const PENDING = ['assigned', 'in_progress', 'overdue', 'revision_required'];
const between = (from, to) => ({ ...(from && { [Op.gte]: dayStart(from) }), ...(to && { [Op.lte]: dayEnd(to) }) });
const mean = (list) => (list.length ? Math.round((list.reduce((a, b) => a + b, 0) / list.length) * 10) / 10 : null);
const is = (...s) => (w) => s.includes(w.status);

/** Assignment rows matching the filters. Dates apply to the day a task opened. */
export function loadWork({ userId, status, from, to, includeLocked, ...content }) {
  const availableAt = { ...between(from, to) };
  if (!includeLocked) availableAt[Op.lte] = to && dayEnd(to) < new Date() ? dayEnd(to) : new Date();
  return AssignmentUser.findAll({
    where: { ...(!includeLocked && { onHold: false }), ...(userId && { userId }), ...(status && { status }), ...((!includeLocked || from || to) && { availableAt }) },
    include: [taskTree(content), { model: User, as: 'user', required: true }],
  });
}

export function summarize(work) {
  // Marks of an attempt that was sent back are shown with that attempt, but do not count as performance.
  const scores = work.filter((w) => DONE.includes(w.status) && w.finalScore != null).map((w) => Number(w.finalScore));
  const count = (...s) => work.filter(is(...s)).length;
  const completed = count('approved', 'completed');
  // Consistency = share of tasks that were due (or done early) and were sent in on time.
  // Lateness is only loaded by studentAnalytics; elsewhere the figure is left out rather than guessed.
  const now = new Date();
  const judged = work.filter((w) => w.wasLate !== undefined).filter((w) => w.submittedAt || w.status === 'overdue' || (w.dueAt && w.dueAt < now));
  const onTime = judged.filter((w) => w.submittedAt && !w.wasLate);
  return {
    total: work.length, completed, pending: count(...PENDING), underReview: count('submitted', 'under_review'), revision: count('revision_required'),
    overdue: count('overdue'), submitted: work.filter((w) => w.submittedAt).length,
    progressPercent: work.length ? Math.round((completed / work.length) * 100) : 0,
    averageScore: mean(scores), bestScore: scores.length ? Math.max(...scores) : null, lowestScore: scores.length ? Math.min(...scores) : null,
    consistencyPercent: judged.length ? Math.round((onTime.length / judged.length) * 100) : null,
  };
}

async function loadSubmissions({ userId, from, to, ...content }, extra = []) {
  return Submission.findAll({
    where: { status: { [Op.ne]: 'draft' }, ...(userId && { userId }), ...((from || to) && { submittedAt: between(from, to) }) },
    include: [taskTree(content), { model: User, as: 'user', required: true, paranoid: false }, { model: Evaluation, as: 'evaluations', where: { isCurrent: true, status: 'final' }, required: false, include: extra }],
    order: [['submittedAt', 'ASC'], ['id', 'ASC']],
  });
}
const scoreOf = (s) => { const e = s.evaluations[0]; return e && Number(e.maxMarks) ? Math.round((e.totalMarks / e.maxMarks) * 1000) / 10 : null; };

function dateSeries({ from, to }, fallbackDays) {
  const end = to ? DateTime.fromISO(to, { zone }) : localNow();
  let start = from ? DateTime.fromISO(from, { zone }) : end.minus({ days: fallbackDays - 1 });
  if (end.diff(start, 'days').days > 92) start = end.minus({ days: 92 });
  const days = [];
  for (let d = start.startOf('day'); d <= end; d = d.plus({ days: 1 })) days.push(d.toISODate());
  return days;
}
const tally = (dates) => dates.reduce((m, d) => m.set(d, (m.get(d) ?? 0) + 1), new Map());

export async function adminDashboard(filters) {
  const { status, ...rest } = filters;
  const [work, allSubmissions, totalUsers, activeUsers, programs, activities] = await Promise.all([
    loadWork(filters), loadSubmissions({ kind: 'all', ...rest }),
    User.count({ where: { roleId: ROLE.STUDENT } }), User.count({ where: { roleId: ROLE.STUDENT, status: 'active' } }), Program.count(),
    ActivityLog.findAll({ where: filters.userId ? { userId: filters.userId } : {}, include: { model: User, as: 'user', paranoid: false }, order: [['id', 'DESC']], limit: 8 }),
  ]);
  const health = await platformHealth(filters);
  const submissions = status ? allSubmissions.filter((s) => work.some((w) => w.id === s.assignmentUserId)) : allSubmissions;
  const videos = submissions.length ? await SubmissionFile.findAll({ where: { kind: 'video', submissionId: submissions.map((s) => s.id) }, attributes: ['submissionId'] }) : [];
  const waiting = new Set(submissions.filter(is('submitted', 'under_review')).map((s) => s.id));
  const s = summarize(work);

  const days = dateSeries(filters, 14);
  const submitted = tally(submissions.map((x) => localDate(x.submittedAt)));
  const completed = tally(work.filter((w) => w.completedAt).map((w) => localDate(w.completedAt)));
  const users = new Map();
  for (const w of work) users.set(w.userId, [...(users.get(w.userId) ?? []), w]);
  const recent = (x) => ({ id: x.id, status: x.status, submittedAt: x.submittedAt, submissionNumber: x.submissionNumber, userName: x.user.fullName, task: presentTaskRef(x.task) });
  const now = new Date();
  return {
    stats: {
      totalUsers, activeUsers, totalPrograms: programs, assignedTasks: s.total, completedTasks: s.completed, pendingTasks: s.pending,
      videosSubmitted: videos.length, videosAwaitingReview: videos.filter((v) => waiting.has(v.submissionId)).length,
      revisionRequired: s.revision, overdue: s.overdue, averageScore: s.averageScore, ...health.stats,
    },
    atRisk: health.atRisk, weeklyActivity: health.weeklyActivity,
    activity: days.map((date) => ({ date, submitted: submitted.get(date) ?? 0, completed: completed.get(date) ?? 0 })),
    performance: [...users.values()].map((list) => ({ userId: list[0].userId, name: list[0].user.fullName, ...summarize(list) }))
      .filter((u) => u.averageScore != null).sort((a, b) => b.averageScore - a.averageScore).slice(0, 10),
    recentSubmissions: [...submissions].reverse().slice(0, 6).map(recent),
    pendingReviews: submissions.filter((x) => waiting.has(x.id)).slice(0, 6).map(recent),
    deadlines: work.filter((w) => PENDING.includes(w.status) && w.dueAt > now).sort((a, b) => a.dueAt - b.dueAt).slice(0, 6).map(presentAssignment),
    activities: activities.map(presentLog),
  };
}

// ---- people and platform figures of the administrator's dashboard ----
export const RISK = { overdue: 3, averageBelow: 60, minMarks: 3, silentDays: 4 };
/** Why a student needs attention. Every rule reads stored work; nothing is estimated. */
function risksOf(rows, lastSent, now) {
  const reasons = [];
  const s = summarize(rows);
  if (s.overdue >= RISK.overdue) reasons.push(`${s.overdue} tasks are overdue`);
  if (s.averageScore != null && s.averageScore < RISK.averageBelow && s.completed >= RISK.minMarks) reasons.push(`Average score is ${s.averageScore}%`);
  const waiting = rows.filter((w) => PENDING.includes(w.status));
  if (waiting.length) {
    const since = Math.max(lastSent ?? 0, Math.min(...waiting.map((w) => +w.availableAt)));
    const days = Math.floor((now - since) / 86400_000);
    if (days >= RISK.silentDays) reasons.push(`No submission for ${days} days`);
  }
  return reasons;
}
async function platformHealth({ userId, programId }) {
  const now = new Date();
  const today = localNow().startOf('day').toJSDate();
  const weekStart = localNow().startOf('week').minus({ weeks: 7 });
  const [everything, totals, sent, uploads, resources, failed, settings] = await Promise.all([
    loadWork({ userId, programId, kind: 'all' }), trainingTotals({ userId, programId }), loadSubmissions({ userId, programId, kind: 'all' }),
    SubmissionFile.sum('sizeBytes'), Resource.sum('sizeBytes'), EmailMessage.count({ where: { deliveryStatus: 'FAILED' } }), getEmailSettings(),
  ]);
  const work = everything.filter((w) => w.task.day.kind === 'training');
  const lastSent = new Map();
  for (const s of sent) lastSent.set(s.userId, Math.max(lastSent.get(s.userId) ?? 0, +s.submittedAt));
  const byUser = new Map();
  for (const w of work) if (w.user.status === 'active') byUser.set(w.userId, [...(byUser.get(w.userId) ?? []), w]);
  const paused = new Set((await Enrollment.findAll({ where: { status: 'paused' }, attributes: ['userId'] })).map((e) => e.userId));
  const atRisk = [...byUser].filter(([id]) => !paused.has(id)).map(([id, rows]) => ({ userId: id, name: rows[0].user.fullName, reasons: risksOf(rows, lastSent.get(id), now) })).filter((x) => x.reasons.length)
    .sort((a, b) => b.reasons.length - a.reasons.length);
  const weekOf = (d) => DateTime.fromJSDate(d, { zone }).startOf('week').toISODate();
  const sentIn = tally(sent.map((s) => weekOf(s.submittedAt)));
  const approvedIn = tally(everything.filter((w) => w.completedAt).map((w) => weekOf(w.completedAt)));
  const used = Number(uploads) + Number(resources);
  return {
    stats: {
      completedStudents: new Set(totals.filter(allApproved).map((t) => t.userId)).size, studentsAtRisk: atRisk.length,
      unlockedToday: work.filter((w) => w.availableAt >= today).length, storageBytes: used, storageLimitBytes: settings.storageLimitGb ? settings.storageLimitGb * 1024 ** 3 : null, failedNotifications: failed,
    },
    atRisk: atRisk.slice(0, 8),
    weeklyActivity: Array.from({ length: 8 }, (_, i) => weekStart.plus({ weeks: i }).toISODate()).map((week) => ({ week, submitted: sentIn.get(week) ?? 0, approved: approvedIn.get(week) ?? 0 })),
  };
}
export const presentLog = (l) => ({ id: l.id, action: l.action, entityType: l.entityType, entityId: l.entityId, details: l.details, ip: l.ip, createdAt: l.createdAt, userName: l.user?.fullName ?? 'System' });

/** Days in a row with at least one submission, counted from the stored sending times. Today may still be open. */
export function streakOf(dates, weekdaysOnly = false, today = localNow().toISODate()) {
  const has = new Set(dates);
  const back = (d) => { let x = d.minus({ days: 1 }); while (weekdaysOnly && x.weekday > 5) x = x.minus({ days: 1 }); return x; };
  const run = (from) => { let n = 0; for (let d = from; has.has(d.toISODate()); d = back(d)) n += 1; return n; };
  const now = DateTime.fromISO(today);
  let longest = 0;
  for (const d of has) longest = Math.max(longest, run(DateTime.fromISO(d)));
  return { current: has.has(today) ? run(now) : run(back(now)), longest };
}

export async function studentAnalytics({ userId, programId, from, to }) {
  const [work, submissions] = await Promise.all([loadWork({ userId, programId, from, to }), loadSubmissions({ userId, programId, from, to }, [{ model: Feedback, as: 'feedback' }])]);
  const [plans, plan, everySent] = await Promise.all([
    Enrollment.findAll({ where: { userId, ...(programId && { programId }) }, include: { model: Program, as: 'program', required: true } }),
    loadWork({ userId, programId, includeLocked: true }), Submission.findAll({ where: { userId, status: { [Op.ne]: 'draft' } }, attributes: ['submittedAt'] }),
  ]);
  const late = new Set(submissions.filter((s) => s.submissionNumber === 1 && s.isLate).map((s) => s.assignmentUserId));
  for (const w of work) w.wasLate = late.has(w.id);

  const days = dateSeries({ from, to }, 30);
  const completed = tally(work.filter((w) => w.completedAt).map((w) => localDate(w.completedAt)));
  const submitted = tally(submissions.map((s) => localDate(s.submittedAt)));
  const scored = submissions.map((s) => ({ s, score: scoreOf(s) })).filter((x) => x.score != null);
  const weeks = new Map();
  for (const { s, score } of scored.filter((x) => x.s.status === 'approved')) {
    const week = DateTime.fromJSDate(s.submittedAt, { zone }).startOf('week').toISODate();
    weeks.set(week, [...(weeks.get(week) ?? []), score]);
  }
  const phases = new Map();
  for (const w of work) phases.set(w.task.day.phaseId, [...(phases.get(w.task.day.phaseId) ?? []), w]);
  return {
    summary: summarize(work),
    // Whole program, whatever dates are chosen: assigned, available and approved days.
    programs: plans.map((e) => ({ programId: e.programId, title: e.program.title, status: e.status, ...progressOf(plan.filter((w) => w.task.day.programId === e.programId), e) })),
    streak: streakOf(everySent.map((s) => localDate(s.submittedAt)), plans.length > 0 && plans.every((e) => e.unlockMode === 'weekdays')),
    recentFeedback: scored.filter(({ s }) => Object.values(FEEDBACK_FIELDS).some((f) => s.evaluations[0].feedback?.[f])).slice(-5).reverse().map(({ s, score }) => ({
      submissionId: s.id, title: s.task.title, dayNumber: s.task.day.dayNumber, decision: s.status, score, finalizedAt: s.evaluations[0].finalizedAt,
      didWell: s.evaluations[0].feedback.didWell, improve: s.evaluations[0].feedback.areasForImprovement ?? s.evaluations[0].feedback.nextAttemptInstructions,
    })),
    daily: days.map((date) => ({ date, completed: completed.get(date) ?? 0, submitted: submitted.get(date) ?? 0 })),
    weekly: [...weeks].map(([week, list]) => ({ week, averageScore: mean(list), count: list.length })),
    phases: [...phases.values()].map((l) => ({ phaseId: l[0].task.day.phaseId, title: l[0].task.day.phase.title, sortOrder: l[0].task.day.phase.sortOrder, ...summarize(l) })).sort((a, b) => a.sortOrder - b.sortOrder),
    improvement: scored.map(({ s, score }) => ({ submissionId: s.id, label: `Day ${s.task.day.dayNumber}${s.submissionNumber > 1 ? ` (#${s.submissionNumber})` : ''}`, title: s.task.title, submittedAt: s.submittedAt, score, decision: s.status })),
  };
}
