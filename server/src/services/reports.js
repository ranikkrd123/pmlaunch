import { DateTime } from 'luxon';
import { Op } from 'sequelize';
import { Evaluation, FEEDBACK_FIELDS, Submission, User } from '../models/index.js';
import { FINAL, dayEnd, dayNo, dayStart, formatLocal, localNow, zone } from '../utils/dates.js';
import { invalid } from '../utils/errors.js';
import { taskTree } from './assignments.js';
import { csv, drawTable, newPdf, numberPages } from './pdf.js';

export const REPORT_TYPES = {
  daily: 'Daily submission report', weekly: 'Weekly performance report', monthly: 'Monthly progress report',
  student: 'Individual student report', phase: 'Phase-wise report', task: 'Task-wise evaluation report',
};
const STATUS = { submitted: 'Submitted', under_review: 'Under review', revision_required: 'Revision required', approved: 'Approved' };
const mean = (l) => (l.length ? Math.round((l.reduce((a, b) => a + b, 0) / l.length) * 10) / 10 : null);

function resolveRange({ type, from, to }) {
  const anchor = to ? DateTime.fromISO(to, { zone }) : localNow();
  const start = { daily: anchor, weekly: anchor.minus({ days: 6 }), monthly: anchor.minus({ months: 1 }).plus({ days: 1 }) }[type];
  if (start) return { from: from ?? start.toISODate(), to: anchor.toISODate() };
  return { from, to };
}

export async function buildReport(filters) {
  const { type, userId, programId, phaseId, taskId } = filters;
  if (type === 'student' && !userId) throw invalid('Choose a student for this report', { userId: 'Required' });
  const { from, to } = resolveRange(filters);
  const range = { ...(from && { [Op.gte]: dayStart(from) }), ...(to && { [Op.lte]: dayEnd(to) }) };
  const submissions = await Submission.findAll({
    where: { status: { [Op.ne]: 'draft' }, ...(userId && { userId }), ...(taskId && { taskId }), ...((from || to) && { submittedAt: range }) },
    include: [
      taskTree({ programId, phaseId, kind: 'all' }), { model: User, as: 'user', required: true, paranoid: false },
      { model: Evaluation, as: 'evaluations', where: { isCurrent: true, status: 'final' }, required: false, include: ['scores', 'feedback'] },
    ],
    order: [['submittedAt', 'ASC'], ['id', 'ASC']],
  });
  const rows = submissions.map((s) => {
    const e = s.evaluations[0];
    return {
      submissionId: s.id, student: s.user.fullName, program: s.task.day.program.title, phase: s.task.day.phase?.title ?? FINAL, day: dayNo(s.task.day) ?? 'Final', task: s.task.title,
      attempt: s.submissionNumber, submittedAt: s.submittedAt, late: s.isLate, status: STATUS[s.status],
      marks: e ? Number(e.totalMarks) : null, maxMarks: e ? Number(e.maxMarks) : null, percent: e && Number(e.maxMarks) ? Math.round((e.totalMarks / e.maxMarks) * 1000) / 10 : null,
      criteria: e ? [...e.scores].sort((a, b) => a.sortOrder - b.sortOrder).map((c) => `${c.criterionName} ${Number(c.marks)}/${Number(c.maxMarks)}`).join('; ') : '',
      feedback: e?.feedback ? FEEDBACK_FIELDS.map((f) => e.feedback[f]).filter(Boolean).join(' | ') : '',
    };
  });
  const groupKey = { phase: 'phase', task: 'task', student: 'phase' }[type] ?? 'student';
  if (['phase', 'task'].includes(type)) rows.sort((a, b) => (Number(a.day) || 9999) - (Number(b.day) || 9999) || a.submittedAt - b.submittedAt);
  const groups = new Map();
  for (const r of rows) groups.set(r[groupKey], [...(groups.get(r[groupKey]) ?? []), r]);
  const summarize = (l) => ({
    submissions: l.length, approved: l.filter((r) => r.status === STATUS.approved).length, revisions: l.filter((r) => r.status === STATUS.revision_required).length,
    late: l.filter((r) => r.late).length, averagePercent: mean(l.filter((r) => r.percent != null).map((r) => r.percent)),
  });
  return { type, title: REPORT_TYPES[type], from, to, groupBy: groupKey, summary: summarize(rows), groups: [...groups].map(([name, l]) => ({ name, ...summarize(l) })), rows };
}

export function toCsv(report) {
  const head = ['Student', 'Program', 'Phase', 'Day', 'Task', 'Attempt', 'Submitted', 'Late', 'Status', 'Marks', 'Maximum', 'Percent', 'Criteria', 'Feedback'];
  const lines = report.rows.map((r) => [r.student, r.program, r.phase, r.day, r.task, r.attempt, formatLocal(r.submittedAt), r.late ? 'Yes' : 'No', r.status, r.marks, r.maxMarks, r.percent, r.criteria, r.feedback]);
  return csv([head, ...lines]);
}

export function toPdf(report, stream) {
  const doc = newPdf({ layout: 'landscape', bufferPages: true, info: { Title: report.title } });
  doc.pipe(stream);
  doc.font('Strong').fontSize(18).fillColor('#191919').text(report.title);
  const period = report.from || report.to ? `${report.from ?? 'Start'} to ${report.to ?? 'today'}` : 'All dates';
  doc.font('Body').fontSize(9).fillColor('#666').text(`${period}   |   Generated ${formatLocal(new Date())}`).moveDown();

  const table = (columns, rows) => drawTable(doc, columns, rows);
  const label = { phase: 'Phase', task: 'Task', student: 'Student' }[report.groupBy];
  const pct = (v) => (v == null ? '-' : `${v}%`);
  table([
    { title: label, w: 4, get: (r) => r.name }, { title: 'Submissions', w: 1, get: (r) => r.submissions }, { title: 'Approved', w: 1, get: (r) => r.approved },
    { title: 'Revision required', w: 1.2, get: (r) => r.revisions }, { title: 'Late', w: 1, get: (r) => r.late }, { title: 'Average', w: 1, get: (r) => pct(r.averagePercent) },
  ], [...report.groups, { name: 'Total', ...report.summary }]);
  if (!report.rows.length) doc.fontSize(10).fillColor('#666').text('No submissions match these filters.');
  else {
    table([
      { title: 'Student', w: 1.6, get: (r) => r.student }, { title: 'Day', w: 0.5, get: (r) => r.day }, { title: 'Task', w: 2.2, get: (r) => r.task },
      { title: 'Attempt', w: 0.8, get: (r) => r.attempt }, { title: 'Submitted', w: 1.4, get: (r) => formatLocal(r.submittedAt) + (r.late ? ' (late)' : '') },
      { title: 'Status', w: 1.1, get: (r) => r.status }, { title: 'Marks', w: 0.9, get: (r) => (r.marks == null ? '-' : `${r.marks}/${r.maxMarks}`) },
      ...(report.type === 'task' ? [{ title: 'Criteria', w: 2.4, get: (r) => r.criteria || '-' }] : []),
      { title: 'Feedback summary', w: 4, get: (r) => (r.feedback.length > 300 ? `${r.feedback.slice(0, 297)}...` : r.feedback || '-') },
    ], report.rows);
  }
  numberPages(doc);
  doc.end();
}
