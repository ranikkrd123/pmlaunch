// One stored report per student, program and calendar week (Monday to Sunday, Indian time).
import { DateTime } from 'luxon';
import { Op } from 'sequelize';
import { AssignmentUser, Evaluation, Program, Submission, User, WeeklyReport } from '../models/index.js';
import { dayText, formatLocal, zone } from '../utils/dates.js';
import { notFound } from '../utils/errors.js';
import { taskTree } from './assignments.js';
import { notify, notifyAdmins } from './notifications.js';
import { LOGO_FILE, csv, drawTable, newPdf, numberPages, plain } from './pdf.js';

const DONE = ['completed', 'approved'];
const OPEN = ['assigned', 'in_progress', 'overdue', 'revision_required'];
const STATUS = { assigned: 'Not started', in_progress: 'In progress', overdue: 'Overdue', revision_required: 'Revision required', submitted: 'Submitted', under_review: 'Under review', completed: 'Approved', approved: 'Approved' };
const mean = (l) => (l.length ? Math.round((l.reduce((a, b) => a + b, 0) / l.length) * 10) / 10 : null);
const WEAK = 75; // a criterion below this average is named as a point to practise

/** The full week before the week of `now`. */
export function lastWeek(now = new Date()) {
  const monday = DateTime.fromJSDate(now, { zone }).startOf('week');
  return { start: monday.minus({ weeks: 1 }), end: monday };
}

/** Every figure comes from stored assignments, submissions and finished evaluations. */
async function measure(userId, programId, { start, end }) {
  const rows = await AssignmentUser.findAll({ where: { userId }, include: [taskTree({ programId, kind: 'all' })] });
  const inWeek = (d) => d && +d >= +start && +d < +end;
  const opened = rows.filter((r) => !r.onHold && +r.availableAt < +end);
  if (!opened.length) return null;
  const sent = await Submission.findAll({ where: { assignmentUserId: rows.map((r) => r.id), submittedAt: { [Op.gte]: start.toJSDate(), [Op.lt]: end.toJSDate() }, status: { [Op.ne]: 'draft' } } });
  const evaluations = await Evaluation.findAll({
    where: { status: 'final', isCurrent: true, finalizedAt: { [Op.gte]: start.toJSDate(), [Op.lt]: end.toJSDate() } }, order: ['finalizedAt', 'id'],
    include: ['scores', 'feedback', { model: Submission, as: 'submission', required: true, where: { assignmentUserId: rows.map((r) => r.id) } }],
  });
  const byId = new Map(rows.map((r) => [r.id, r]));
  const label = (r) => dayText(r.task.day, r.task.title);
  const note = (field) => evaluations.filter((e) => e.feedback?.[field]?.trim()).map((e) => ({ task: label(byId.get(e.submission.assignmentUserId)), text: e.feedback[field].trim() }));

  const approved = rows.filter((r) => DONE.includes(r.status) && inWeek(r.completedAt));
  const sentIds = new Set(sent.map((s) => s.assignmentUserId));
  const pending = opened.filter((r) => OPEN.includes(r.status));
  const criteria = new Map();
  for (const e of evaluations) for (const s of e.scores) if (s.marks != null && Number(s.maxMarks)) criteria.set(s.criterionName, [...(criteria.get(s.criterionName) ?? []), (Number(s.marks) / Number(s.maxMarks)) * 100]);
  const weak = [...criteria].map(([name, list]) => ({ name, average: mean(list) })).filter((c) => c.average < WEAK).sort((a, b) => a.average - b.average).slice(0, 3);
  const names = (list) => `${list.slice(0, 5).map(label).join('; ')}${list.length > 5 ? ` and ${list.length - 5} more` : ''}`;
  const revision = pending.filter((r) => r.status === 'revision_required');
  const overdue = pending.filter((r) => r.status === 'overdue');
  const listed = opened.filter((r) => inWeek(r.availableAt) || sentIds.has(r.id) || inWeek(r.completedAt)).sort((a, b) => a.task.day.dayNumber - b.task.day.dayNumber || a.task.sortOrder - b.task.sortOrder);
  return {
    available: opened.filter((r) => inWeek(r.availableAt)).length, completed: sentIds.size, approved: approved.length, pending: pending.length, overdue: overdue.length, revisions: revision.length,
    averageMarks: mean(approved.filter((r) => r.finalScore != null).map((r) => Number(r.finalScore))),
    improvementAreas: [...note('areasForImprovement'), ...weak.map((c) => ({ task: null, text: `${c.name}: average ${c.average}% this week` }))],
    adminFeedback: note('didWell'),
    recommendedPractice: [
      ...note('nextAttemptInstructions').map((x) => `${x.task}: ${x.text}`),
      ...(revision.length ? [`Send a new version: ${names(revision)}`] : []), ...(overdue.length ? [`Finish the overdue work first: ${names(overdue)}`] : []),
      ...weak.map((c) => `Practise ${c.name} for 15 minutes each day and use it in your next recording or answer.`),
    ],
    tasks: listed.map((r) => ({ title: label(r), status: STATUS[r.status], score: DONE.includes(r.status) && r.finalScore != null ? Number(r.finalScore) : null })),
  };
}

/** Creates the report of last week if it does not exist yet, and tells the student once. Returns the row or null. */
export async function ensureWeeklyReport(plan, now = new Date()) {
  const { start, end } = lastWeek(now);
  const key = { userId: plan.userId, programId: plan.programId, weekStart: start.toISODate() };
  let row = await WeeklyReport.findOne({ where: key });
  if (!row) {
    const data = await measure(plan.userId, plan.programId, { start, end });
    if (!data) return null;
    await WeeklyReport.bulkCreate([{ ...key, weekEnd: end.minus({ days: 1 }).toISODate(), data }], { ignoreDuplicates: true });
    row = await WeeklyReport.findOne({ where: key });
  }
  await notify(plan.userId, { type: 'weekly_report', title: 'Your weekly report is ready', body: `${row.data.approved} approved, ${row.data.pending} still open.`, link: `/my-reports/${row.id}`, dedupeKey: `weekly:${row.id}` });
  return row;
}
export const announceWeeklyReports = (count, now = new Date()) => (count
  ? notifyAdmins({ type: 'weekly_report', title: 'Weekly reports are ready', body: `${count} ${count === 1 ? 'student' : 'students'}`, link: '/admin/weekly-reports', dedupeKey: `weekly-all:${lastWeek(now).start.toISODate()}` }) : null);

const present = (r) => ({ id: r.id, userId: r.userId, studentName: r.user.fullName, programId: r.programId, programTitle: r.program.title, weekStart: r.weekStart, weekEnd: r.weekEnd, createdAt: r.createdAt, ...r.data });
const context = [{ model: User, as: 'user', paranoid: false }, { model: Program, as: 'program', paranoid: false }];
export async function listWeeklyReports({ userId, programId, page, pageSize }) {
  const { rows, count } = await WeeklyReport.findAndCountAll({ where: { ...(userId && { userId }), ...(programId && { programId }) }, include: context, order: [['weekStart', 'DESC'], ['id', 'DESC']], limit: pageSize, offset: (page - 1) * pageSize });
  return { items: rows.map(present).map(({ improvementAreas, adminFeedback, recommendedPractice, tasks, ...x }) => x), total: count, page, pageSize };
}
export async function getWeeklyReport(id, userId) {
  const row = await WeeklyReport.findOne({ where: { id, ...(userId && { userId }) }, include: context });
  if (!row) throw notFound('Report');
  return present(row);
}

const FIGURES = [['Tasks available', 'available'], ['Tasks completed (sent in)', 'completed'], ['Tasks approved', 'approved'], ['Tasks pending', 'pending'], ['Overdue', 'overdue'], ['Revision required', 'revisions'], ['Average marks (%)', 'averageMarks']];
const SECTIONS = [['Areas to improve', 'improvementAreas'], ['Feedback from your trainer', 'adminFeedback'], ['Recommended practice', 'recommendedPractice']];
const line = (x) => (typeof x === 'string' ? x : x.task ? `${x.task}: ${x.text}` : x.text);
export const weeklyCsv = (r) => csv([
  ['Section', 'Item', 'Value'],
  ['Report', 'Student', r.studentName], ['Report', 'Program', r.programTitle], ['Report', 'Week', `${r.weekStart} to ${r.weekEnd}`],
  ...FIGURES.map(([label, key]) => ['Figures', label, r[key] ?? '']),
  ...r.tasks.map((t) => ['Tasks', t.title, t.score == null ? t.status : `${t.status}, ${t.score}%`]),
  ...SECTIONS.flatMap(([label, key]) => r[key].map((x) => [label, typeof x === 'string' ? '' : x.task ?? '', typeof x === 'string' ? x : x.text])),
]);
export function weeklyPdf(r, stream) {
  const doc = newPdf({ bufferPages: true, margins: { top: 40, left: 44, right: 44, bottom: 50 }, info: { Title: 'Weekly performance report' } });
  doc.pipe(stream);
  doc.image(LOGO_FILE, 44, 36, { width: 42 });
  doc.font('Strong').fontSize(18).fillColor('#172f3d').text('Weekly performance report', 98, 36);
  doc.font('Body').fontSize(10).fillColor('#5b6870').text(plain(`${r.studentName}   |   ${r.programTitle}`), 98).text(`${r.weekStart} to ${r.weekEnd}   |   Created ${formatLocal(r.createdAt)}`, 98);
  doc.x = 44; doc.moveDown(1.2);
  drawTable(doc, [{ title: 'This week', w: 3, get: (f) => f[0] }, { title: '', w: 1, get: (f) => r[f[1]] ?? '-' }], FIGURES);
  if (r.tasks.length) drawTable(doc, [{ title: 'Task', w: 4, get: (t) => t.title }, { title: 'Status', w: 1.4, get: (t) => t.status }, { title: 'Marks', w: 0.8, get: (t) => (t.score == null ? '-' : `${t.score}%`) }], r.tasks);
  for (const [label, key] of SECTIONS) {
    doc.font('Strong').fontSize(12).fillColor('#172f3d').text(label, 44).moveDown(0.2);
    doc.font('Body').fontSize(10).fillColor('#191919');
    if (!r[key].length) doc.fillColor('#5b6870').text('Nothing recorded this week.');
    for (const x of r[key]) doc.text(`- ${plain(line(x))}`, { indent: 0 }).moveDown(0.25);
    doc.moveDown(0.7);
  }
  numberPages(doc);
  doc.end();
}
