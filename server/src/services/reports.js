import path from 'node:path';
import { DateTime } from 'luxon';
import PDFDocument from 'pdfkit';
import { Op } from 'sequelize';
import { Evaluation, FEEDBACK_FIELDS, Submission, User } from '../models/index.js';
import { dayEnd, dayStart, formatLocal, localNow, zone } from '../utils/dates.js';
import { invalid } from '../utils/errors.js';
import { taskTree } from './assignments.js';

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
      taskTree({ programId, phaseId }), { model: User, as: 'user', required: true, paranoid: false },
      { model: Evaluation, as: 'evaluations', where: { isCurrent: true, status: 'final' }, required: false, include: ['scores', 'feedback'] },
    ],
    order: [['submittedAt', 'ASC'], ['id', 'ASC']],
  });
  const rows = submissions.map((s) => {
    const e = s.evaluations[0];
    return {
      submissionId: s.id, student: s.user.fullName, program: s.task.day.program.title, phase: s.task.day.phase.title, day: s.task.day.dayNumber, task: s.task.title,
      attempt: s.submissionNumber, submittedAt: s.submittedAt, late: s.isLate, status: STATUS[s.status],
      marks: e ? Number(e.totalMarks) : null, maxMarks: e ? Number(e.maxMarks) : null, percent: e && Number(e.maxMarks) ? Math.round((e.totalMarks / e.maxMarks) * 1000) / 10 : null,
      criteria: e ? [...e.scores].sort((a, b) => a.sortOrder - b.sortOrder).map((c) => `${c.criterionName} ${Number(c.marks)}/${Number(c.maxMarks)}`).join('; ') : '',
      feedback: e?.feedback ? FEEDBACK_FIELDS.map((f) => e.feedback[f]).filter(Boolean).join(' | ') : '',
    };
  });
  const groupKey = { phase: 'phase', task: 'task', student: 'phase' }[type] ?? 'student';
  if (['phase', 'task'].includes(type)) rows.sort((a, b) => a.day - b.day || a.submittedAt - b.submittedAt);
  const groups = new Map();
  for (const r of rows) groups.set(r[groupKey], [...(groups.get(r[groupKey]) ?? []), r]);
  const summarize = (l) => ({
    submissions: l.length, approved: l.filter((r) => r.status === STATUS.approved).length, revisions: l.filter((r) => r.status === STATUS.revision_required).length,
    late: l.filter((r) => r.late).length, averagePercent: mean(l.filter((r) => r.percent != null).map((r) => r.percent)),
  });
  return { type, title: REPORT_TYPES[type], from, to, groupBy: groupKey, summary: summarize(rows), groups: [...groups].map(([name, l]) => ({ name, ...summarize(l) })), rows };
}

// A leading = + - @ would run as a formula when the file is opened in a spreadsheet.
const cell = (v) => {
  let text = v == null ? '' : String(v);
  if (typeof v === 'string' && /^[=+\-@\t\r]/.test(text)) text = `'${text}`;
  return /[",\r\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
};
export function toCsv(report) {
  const head = ['Student', 'Program', 'Phase', 'Day', 'Task', 'Attempt', 'Submitted', 'Late', 'Status', 'Marks', 'Maximum', 'Percent', 'Criteria', 'Feedback'];
  const lines = report.rows.map((r) => [r.student, r.program, r.phase, r.day, r.task, r.attempt, formatLocal(r.submittedAt), r.late ? 'Yes' : 'No', r.status, r.marks, r.maxMarks, r.percent, r.criteria, r.feedback]);
  return `\ufeff${[head, ...lines].map((l) => l.map(cell).join(',')).join('\r\n')}\r\n`;
}

// Noto Sans Devanagari covers English and Hindi. Characters of other scripts are shown as "?".
const FONTS = path.join(import.meta.dirname, '../assets/fonts');
const plain = (v) => String(v ?? '').replace(/[\u2018\u2019]/g, "'").replace(/[\u201c\u201d]/g, '"').replace(/[\u2013\u2014]/g, '-').replace(/[^\n\x20-\x7e\u00a0-\u00ff\u0900-\u097f\u200c\u200d\u20b9]/gu, '?');
export function toPdf(report, stream) {
  const doc = new PDFDocument({ size: 'A4', layout: 'landscape', margin: 36, bufferPages: true, info: { Title: report.title } });
  doc.registerFont('Body', path.join(FONTS, 'NotoSansDevanagari-Regular.ttf'));
  doc.registerFont('Strong', path.join(FONTS, 'NotoSansDevanagari-Bold.ttf'));
  doc.pipe(stream);
  const { left } = doc.page.margins;
  const width = doc.page.width - left * 2;
  const bottom = doc.page.height - 50;
  doc.font('Strong').fontSize(18).fillColor('#191919').text(report.title);
  const period = report.from || report.to ? `${report.from ?? 'Start'} to ${report.to ?? 'today'}` : 'All dates';
  doc.font('Body').fontSize(9).fillColor('#666').text(`${period}   |   Generated ${formatLocal(new Date())}`).moveDown();

  const table = (columns, rows) => {
    const total = columns.reduce((s, c) => s + c.w, 0);
    const widths = columns.map((c) => (c.w / total) * width);
    const draw = (values, bold) => {
      doc.font(bold ? 'Strong' : 'Body').fontSize(8);
      const texts = values.map(plain);
      const height = Math.max(...texts.map((t, i) => doc.heightOfString(t, { width: widths[i] - 8 }))) + 8;
      if (doc.y + height > bottom) { doc.addPage(); if (!bold) draw(columns.map((c) => c.title), true); doc.font('Body').fontSize(8); }
      const y = doc.y;
      if (bold) doc.rect(left, y, width, height).fill('#eef1f6');
      doc.fillColor('#191919');
      let x = left;
      texts.forEach((t, i) => { doc.text(t, x + 4, y + 4, { width: widths[i] - 8 }); x += widths[i]; });
      doc.moveTo(left, y + height).lineTo(left + width, y + height).lineWidth(0.5).strokeColor('#dcdfe5').stroke();
      doc.x = left; doc.y = y + height;
    };
    draw(columns.map((c) => c.title), true);
    rows.forEach((r) => draw(columns.map((c) => c.get(r)), false));
    doc.moveDown();
  };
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
  const pages = doc.bufferedPageRange();
  for (let i = 0; i < pages.count; i += 1) {
    doc.switchToPage(i);
    doc.page.margins.bottom = 0; // otherwise text this low starts a new page
    doc.fontSize(8).fillColor('#888').text(`Page ${i + 1} of ${pages.count}`, left, doc.page.height - 30, { width, align: 'right' });
  }
  doc.end();
}
