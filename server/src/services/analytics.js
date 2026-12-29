import { Op } from 'sequelize';
import { DateTime } from 'luxon';
import { ActivityLog, AssignmentUser, Evaluation, Program, Submission, SubmissionFile, User } from '../models/index.js';
import { dayEnd, dayStart, localDate, localNow, zone } from '../utils/dates.js';
import { presentAssignment, presentTaskRef, taskTree } from './assignments.js';
import { ROLE } from './notifications.js';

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
  const scores = work.filter((w) => w.finalScore != null).map((w) => Number(w.finalScore));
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

async function loadSubmissions({ userId, from, to, ...content }) {
  return Submission.findAll({
    where: { status: { [Op.ne]: 'draft' }, ...(userId && { userId }), ...((from || to) && { submittedAt: between(from, to) }) },
    include: [taskTree(content), { model: User, as: 'user', required: true, paranoid: false }, { model: Evaluation, as: 'evaluations', where: { isCurrent: true, status: 'final' }, required: false }],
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
    loadWork(filters), loadSubmissions(rest),
    User.count({ where: { roleId: ROLE.STUDENT } }), User.count({ where: { roleId: ROLE.STUDENT, status: 'active' } }), Program.count(),
    ActivityLog.findAll({ where: filters.userId ? { userId: filters.userId } : {}, include: { model: User, as: 'user', paranoid: false }, order: [['id', 'DESC']], limit: 8 }),
  ]);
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
      revisionRequired: s.revision, overdue: s.overdue, averageScore: s.averageScore,
    },
    activity: days.map((date) => ({ date, submitted: submitted.get(date) ?? 0, completed: completed.get(date) ?? 0 })),
    performance: [...users.values()].map((list) => ({ userId: list[0].userId, name: list[0].user.fullName, ...summarize(list) }))
      .filter((u) => u.averageScore != null).sort((a, b) => b.averageScore - a.averageScore).slice(0, 10),
    recentSubmissions: [...submissions].reverse().slice(0, 6).map(recent),
    pendingReviews: submissions.filter((x) => waiting.has(x.id)).slice(0, 6).map(recent),
    deadlines: work.filter((w) => PENDING.includes(w.status) && w.dueAt > now).sort((a, b) => a.dueAt - b.dueAt).slice(0, 6).map(presentAssignment),
    activities: activities.map(presentLog),
  };
}
export const presentLog = (l) => ({ id: l.id, action: l.action, entityType: l.entityType, entityId: l.entityId, details: l.details, ip: l.ip, createdAt: l.createdAt, userName: l.user?.fullName ?? 'System' });

export async function studentAnalytics({ userId, programId, from, to }) {
  const [work, submissions] = await Promise.all([loadWork({ userId, programId, from, to }), loadSubmissions({ userId, programId, from, to })]);
  const late = new Set(submissions.filter((s) => s.submissionNumber === 1 && s.isLate).map((s) => s.assignmentUserId));
  for (const w of work) w.wasLate = late.has(w.id);

  const days = dateSeries({ from, to }, 30);
  const completed = tally(work.filter((w) => w.completedAt).map((w) => localDate(w.completedAt)));
  const submitted = tally(submissions.map((s) => localDate(s.submittedAt)));
  const scored = submissions.map((s) => ({ s, score: scoreOf(s) })).filter((x) => x.score != null);
  const weeks = new Map();
  for (const { s, score } of scored) {
    const week = DateTime.fromJSDate(s.submittedAt, { zone }).startOf('week').toISODate();
    weeks.set(week, [...(weeks.get(week) ?? []), score]);
  }
  const phases = new Map();
  for (const w of work) phases.set(w.task.day.phaseId, [...(phases.get(w.task.day.phaseId) ?? []), w]);
  return {
    summary: summarize(work),
    daily: days.map((date) => ({ date, completed: completed.get(date) ?? 0, submitted: submitted.get(date) ?? 0 })),
    weekly: [...weeks].map(([week, list]) => ({ week, averageScore: mean(list), count: list.length })),
    phases: [...phases.values()].map((l) => ({ phaseId: l[0].task.day.phaseId, title: l[0].task.day.phase.title, sortOrder: l[0].task.day.phase.sortOrder, ...summarize(l) })).sort((a, b) => a.sortOrder - b.sortOrder),
    improvement: scored.map(({ s, score }) => ({ submissionId: s.id, label: `Day ${s.task.day.dayNumber}${s.submissionNumber > 1 ? ` (#${s.submissionNumber})` : ''}`, title: s.task.title, submittedAt: s.submittedAt, score })),
  };
}
