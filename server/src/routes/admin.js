import crypto from 'node:crypto';
import express, { Router } from 'express';
import { Op } from 'sequelize';
import { env } from '../config/env.js';
import { adminOnly, authenticate, validate } from '../middleware/index.js';
import { ActivityLog, Evaluation, Resource, Submission, Task, User, sequelize } from '../models/index.js';
import { adminDashboard, presentLog, studentAnalytics } from '../services/analytics.js';
import * as assessment from '../services/assessment.js';
import * as assignments from '../services/assignments.js';
import { audit } from '../services/audit.js';
import * as certificates from '../services/certificates.js';
import * as content from '../services/content.js';
import { amend, evaluate, startReview } from '../services/evaluations.js';
import * as programs from '../services/programs.js';
import { buildReport, toCsv, toPdf } from '../services/reports.js';
import { getSettings, saveSettings } from '../services/settings.js';
import { getSubmission, listSubmissions, reviewSummary, submissionLog } from '../services/submissionViews.js';
import { safeName } from '../services/uploads.js';
import * as users from '../services/users.js';
import { getWeeklyReport, listWeeklyReports } from '../services/weeklyReports.js';
import { DOCUMENT_FORMATS, VIDEO_FORMATS, extensionOf, probeDocument } from '../storage/probe.js';
import { storage } from '../storage/index.js';
import { dayEnd, dayStart } from '../utils/dates.js';
import { invalid, notFound } from '../utils/errors.js';
import { sendCertificate, sendWeeklyReport } from './downloads.js';
import { adminAiRoutes } from './ai.js';
import { emailRoutes } from './email.js';
import * as s from './schemas.js';

export const adminRoutes = Router();
const r = adminRoutes;
r.use(authenticate, adminOnly);
r.use('/email', emailRoutes);
r.use('/ai', adminAiRoutes);

const byId = validate({ params: s.idParam });
const list = (path, query, fn) => r.get(path, validate({ query }), async (req, res) => res.json(await fn(req.filters)));
const create = (path, body, fn) => r.post(path, validate({ body }), async (req, res) => res.status(201).json(await fn(req.body, req.ctx)));
const update = (path, body, fn, params = s.idParam) => r.put(path, validate({ params, body }), async (req, res) => res.json((await fn(req.ids.id, req.body, req.ctx)) ?? { ok: true }));
const remove = (path, fn) => r.delete(path, byId, async (req, res) => { await fn(req.ids.id, req.ctx); res.status(204).end(); });

list('/dashboard', s.dashboardQuery, adminDashboard);

// Users
list('/users', s.userQuery, users.listUsers);
create('/users', s.createUserBody, async (b, c) => users.presentUser(await users.createUser(b, c)));
r.get('/users/:id', byId, async (req, res) => res.json(users.presentUser(await users.findStudent(req.ids.id))));
update('/users/:id', s.updateUserBody, async (id, b, c) => users.presentUser(await users.updateUser(id, b, c)));
update('/users/:id/password', s.resetPasswordBody, (id, b, c) => users.resetPassword(id, b.password, c));
update('/users/:id/enrollments', s.enrollmentBody, users.enroll);
remove('/users/:id', users.deleteUser);
r.delete('/users/:id/enrollments/:programId', validate({ params: s.params('id', 'programId') }), async (req, res) => {
  await users.unenroll(req.ids.id, req.ids.programId, req.ctx);
  res.status(204).end();
});
r.get('/users/:id/analytics', validate({ params: s.idParam, query: s.analyticsQuery }), async (req, res) => {
  await users.findStudent(req.ids.id);
  res.json(await studentAnalytics({ ...req.filters, userId: req.ids.id }));
});

// Programs, phases, days
r.get('/programs', async (_req, res) => res.json(await content.listPrograms()));
create('/programs', s.programBody, content.createProgram);
r.get('/programs/:id', byId, async (req, res) => res.json(await content.getProgram(req.ids.id)));
update('/programs/:id', s.programBody, content.updateProgram);
remove('/programs/:id', content.deleteProgram);
update('/programs/:id/phase-order', s.phaseOrder, (id, b, c) => content.reorderPhases(id, b.ids, c));
update('/programs/:id/day-order', s.dayOrder, (id, b, c) => content.reorderDays(id, b.days, c));
create('/phases', s.phaseBody, content.createPhase);
update('/phases/:id', s.phaseUpdate, content.updatePhase);
remove('/phases/:id', content.deletePhase);
create('/days', s.dayBody, content.createDay);
update('/days/:id', s.dayUpdate, content.updateDay);
remove('/days/:id', content.deleteDay);
r.post('/days/:id/duplicate', validate({ params: s.idParam, body: s.duplicateDayBody }), async (req, res) => res.status(201).json(await content.duplicateDay(req.ids.id, req.body, req.ctx)));

// Complete program for one student
r.get('/programs/:id/readiness', byId, async (req, res) => res.json(await programs.programReadiness(req.ids.id)));
r.post('/programs/:id/assign', validate({ params: s.idParam, body: s.assignProgramBody }), async (req, res) => {
  const result = await programs.assignProgram(req.ids.id, req.body, req.ctx);
  res.status(result.alreadyAssigned ? 200 : 201).json(result);
});
const plan = '/users/:id/programs/:programId';
const planIds = s.params('id', 'programId');
r.get(`${plan}/schedule`, validate({ params: planIds }), async (req, res) => res.json(await programs.getSchedule(req.ids.id, req.ids.programId)));
r.get(`${plan}/progress`, validate({ params: planIds }), async (req, res) => res.json(await programs.getProgress(req.ids.id, req.ids.programId)));
r.post(`${plan}/pause`, validate({ params: planIds, body: s.pauseBody }), async (req, res) => {
  await programs.pauseProgram(req.ids.id, req.ids.programId, req.body, req.ctx);
  res.json(await programs.getSchedule(req.ids.id, req.ids.programId));
});
r.post(`${plan}/resume`, validate({ params: planIds }), async (req, res) => {
  await programs.resumeProgram(req.ids.id, req.ids.programId, req.ctx);
  res.json(await programs.getSchedule(req.ids.id, req.ids.programId));
});

// Tasks and questions
list('/tasks', s.taskQuery, content.listTasks);
create('/tasks', s.taskBody, async (b, c) => content.presentTask(await content.createTask(b, c)));
r.get('/tasks/:id', byId, async (req, res) => res.json(content.presentTask(await content.getTask(req.ids.id))));
update('/tasks/:id', s.taskBody, async (id, b, c) => content.presentTask(await content.updateTask(id, b, c)));
update('/tasks/:id/status', s.statusBody, (id, b, c) => content.setTaskStatus(id, b.status, c));
remove('/tasks/:id', content.deleteTask);
r.post('/tasks/:id/duplicate', byId, async (req, res) => res.status(201).json(content.presentTask(await content.duplicateTask(req.ids.id, req.ctx))));
r.post('/tasks/:id/files', validate({ params: s.idParam, query: s.fileQuery }), express.raw({ type: '*/*', limit: `${env.MAX_DOCUMENT_MB || 25}mb` }), async (req, res) => {
  const { fileName, title } = req.filters;
  const ext = extensionOf(fileName);
  if (!(await Task.findByPk(req.ids.id))) throw notFound('Task');
  if (!DOCUMENT_FORMATS[ext]) throw invalid(`This file type is not allowed. Use: ${Object.keys(DOCUMENT_FORMATS).join(', ').toUpperCase()}`);
  const body = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
  if (!body.length) throw invalid('The file is empty');
  const check = await probeDocument(ext, async (o, l) => body.subarray(o, o + l), body.length);
  if (!check.ok) throw invalid(check.reason);
  const storageKey = `resources/${crypto.randomUUID()}.${ext}`;
  await storage.put(storageKey, body, DOCUMENT_FORMATS[ext]);
  const row = await Resource.create({ taskId: req.ids.id, type: 'file', title: title || safeName(fileName), storageKey, originalName: safeName(fileName), mimeType: DOCUMENT_FORMATS[ext], sizeBytes: body.length });
  await audit(req.ctx, 'task.file_added', 'task', req.ids.id, { name: row.originalName });
  res.status(201).json(content.presentResource(row));
});
remove('/resources/:id', async (id, ctx) => {
  const row = await Resource.findByPk(id);
  if (!row) throw notFound('Resource');
  await row.destroy();
  await audit(ctx, 'task.file_removed', 'task', row.taskId, { title: row.title });
});
list('/questions', s.questionQuery, content.listQuestions);
create('/questions', s.questionBody, content.createQuestion);
update('/questions/:id', s.questionUpdate, content.updateQuestion);
remove('/questions/:id', content.deleteQuestion);

// Assignments
list('/assignments', s.assignmentQuery, assignments.listAssignments);
create('/assignments', s.manualAssignBody, assignments.assignManually);
update('/assignments/:id', s.rescheduleBody, assignments.updateAssignment);
remove('/assignments/:id', assignments.removeAssignment);

// Review
list('/submissions', s.submissionQuery, listSubmissions);
r.get('/submissions/:id', byId, async (req, res) => res.json(await getSubmission(req.ids.id)));
r.post('/submissions/:id/start-review', byId, async (req, res) => { await startReview(req.ids.id, req.ctx); res.json(await getSubmission(req.ids.id)); });
update('/submissions/:id/evaluation', s.evaluationBody, async (id, b, c) => { await evaluate(id, b, c); return getSubmission(id); });
r.post('/submissions/:id/evaluation/amend', validate({ params: s.idParam, body: s.amendBody }), async (req, res) => { await amend(req.ids.id, req.body, req.ctx); res.json(await getSubmission(req.ids.id)); });
list('/review-summary', s.submissionQuery, reviewSummary);
r.get('/submissions/:id/log', byId, async (req, res) => res.json(await submissionLog(req.ids.id)));
list('/evaluations', s.evaluationQuery, async ({ userId, decision, page, pageSize }) => {
  const { rows, count } = await Evaluation.findAndCountAll({
    where: { isCurrent: true, ...(decision && { decision }) },
    include: [
      { model: Submission, as: 'submission', required: true, where: userId ? { userId } : {}, include: [{ model: Task, as: 'task' }, { model: User, as: 'user', paranoid: false }] },
      { model: User, as: 'reviewer', paranoid: false },
    ],
    order: [['updatedAt', 'DESC'], ['id', 'DESC']], limit: pageSize, offset: (page - 1) * pageSize,
  });
  return {
    items: rows.map((e) => ({
      id: e.id, submissionId: e.submissionId, submissionNumber: e.submission.submissionNumber, taskTitle: e.submission.task.title, userName: e.submission.user.fullName, reviewer: e.reviewer.fullName,
      version: e.version, status: e.status, decision: e.decision, totalMarks: Number(e.totalMarks), maxMarks: Number(e.maxMarks), finalizedAt: e.finalizedAt, updatedAt: e.updatedAt,
    })), total: count, page, pageSize,
  };
});

// Reports
r.get('/reports', validate({ query: s.reportQuery }), async (req, res) => {
  const { format, ...filters } = req.filters;
  const report = await buildReport(filters);
  if (format === 'json') return res.json(report);
  const name = `${report.type}-report-${report.to ?? 'all'}.${format}`;
  res.set({ 'Content-Disposition': `attachment; filename="${name}"`, 'Cache-Control': 'no-store' });
  await audit(req.ctx, 'report.exported', 'report', report.type, { format, rows: report.rows.length });
  if (format === 'csv') return res.type('text/csv; charset=utf-8').send(toCsv(report));
  return toPdf(report, res.type('application/pdf'));
});

list('/weekly-reports', s.reportListQuery, listWeeklyReports);
r.get('/weekly-reports/:id', validate({ params: s.idParam, query: s.formatQuery }), async (req, res) => {
  const report = await getWeeklyReport(req.ids.id);
  if (req.filters.format !== 'json') await audit(req.ctx, 'report.exported', 'weekly_report', report.id, { format: req.filters.format });
  await sendWeeklyReport(res, report, req.filters.format);
});

// Final assessment and certificates
r.get('/programs/:id/assessment', byId, async (req, res) => res.json(await assessment.assessmentOverview(req.ids.id)));
r.post('/programs/:id/assessment', byId, async (req, res) => {
  await assessment.createAssessment(req.ids.id, req.ctx);
  await assessment.openAssessments({ programId: req.ids.id });
  res.status(201).json(await assessment.assessmentOverview(req.ids.id));
});
update('/programs/:id/completion-rules', s.rulesBody, async (id, b, c) => { await assessment.saveRules(id, b, c); await assessment.openAssessments({ programId: id }); return assessment.assessmentOverview(id); });
update('/assessment-parts/:id', s.partBody, assessment.updatePart);
r.get(`${plan}/completion`, validate({ params: planIds }), async (req, res) => res.json(await assessment.presentCompletion(req.ids.id, req.ids.programId)));
list('/certificates', s.reportListQuery, certificates.listCertificates);
create('/certificates', s.certificateBody, certificates.issueCertificate);
r.post('/certificates/:id/revoke', validate({ params: s.idParam, body: s.revokeBody }), async (req, res) => res.json(await certificates.revokeCertificate(req.ids.id, req.body, req.ctx)));
r.get('/certificates/:id/pdf', byId, async (req, res) => sendCertificate(res, await certificates.findCertificate(req.ids.id)));

// Settings and logs
const settingsView = async () => ({ ...(await getSettings()), limits: { maxVideoMb: env.MAX_VIDEO_MB || null, maxDocumentMb: env.MAX_DOCUMENT_MB || null, videoFormats: Object.keys(VIDEO_FORMATS) }, storage: env.STORAGE_DRIVER, timezone: env.APP_TIMEZONE });
r.get('/settings', async (_req, res) => res.json(await settingsView()));
r.put('/settings', validate({ body: s.settingsBody }), async (req, res) => {
  const fields = {};
  if (env.MAX_VIDEO_MB && req.body.maxVideoMb > env.MAX_VIDEO_MB) fields.maxVideoMb = `The server allows at most ${env.MAX_VIDEO_MB} MB`;
  if (env.MAX_DOCUMENT_MB && req.body.maxDocumentMb > env.MAX_DOCUMENT_MB) fields.maxDocumentMb = `The server allows at most ${env.MAX_DOCUMENT_MB} MB`;
  if (Object.keys(fields).length) throw invalid(Object.values(fields)[0], fields);
  await sequelize.transaction(async (transaction) => {
    const before = await getSettings(transaction);
    await saveSettings(req.body, transaction);
    const changed = Object.fromEntries(Object.entries(req.body).filter(([k, v]) => JSON.stringify(before[k]) !== JSON.stringify(v)).map(([k, v]) => [k, { from: before[k], to: v }]));
    await audit(req.ctx, 'settings.updated', 'settings', null, changed, transaction);
  });
  res.json(await settingsView());
});
list('/activity-logs', s.logQuery, async ({ userId, action, from, to, page, pageSize }) => {
  const { rows, count } = await ActivityLog.findAndCountAll({
    where: {
      ...(userId && { userId }), ...(action && { action: { [Op.like]: `%${action}%` } }),
      ...((from || to) && { createdAt: { ...(from && { [Op.gte]: dayStart(from) }), ...(to && { [Op.lte]: dayEnd(to) }) } }),
    },
    include: { model: User, as: 'user', paranoid: false }, order: [['id', 'DESC']], limit: pageSize, offset: (page - 1) * pageSize,
  });
  return { items: rows.map(presentLog), total: count, page, pageSize };
});
