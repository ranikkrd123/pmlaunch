import express, { Router } from 'express';
import { env } from '../config/env.js';
import { authenticate, studentOnly, uploadPartLimiter, validate } from '../middleware/index.js';
import { studentAnalytics } from '../services/analytics.js';
import { checkDay, getProgress } from '../services/programs.js';
import * as student from '../services/student.js';
import { saveDraft, startTask, submitTask } from '../services/submissions.js';
import { getSubmission, listSubmissions } from '../services/submissionViews.js';
import * as uploads from '../services/uploads.js';
import * as s from './schemas.js';

export const studentRoutes = Router();
const r = studentRoutes;
r.use(authenticate, studentOnly);
const byId = validate({ params: s.idParam });

r.get('/dashboard', async (req, res) => res.json(await student.dashboard(req.user.id)));
r.get('/programs', async (req, res) => res.json(await student.myPrograms(req.user.id)));
r.get('/programs/:id/progress', byId, async (req, res) => res.json(await getProgress(req.user.id, req.ids.id)));
r.get('/programs/:id/days/:day', validate({ params: s.programDay }), async (req, res) => res.json(await checkDay(req.user.id, req.ids.id, req.ids.day)));
r.get('/calendar', validate({ query: s.analyticsQuery }), async (req, res) => res.json(await student.calendar(req.user.id, req.filters.programId)));
r.get('/progress', validate({ query: s.analyticsQuery }), async (req, res) => res.json(await studentAnalytics({ ...req.filters, userId: req.user.id })));

r.get('/tasks', validate({ query: s.myTaskQuery }), async (req, res) => res.json(await student.listMyTasks(req.user.id, req.filters)));
r.get('/tasks/:id', byId, async (req, res) => res.json(await student.getMyTask(req.user.id, req.ids.id)));
r.post('/tasks/:id/start', byId, async (req, res) => {
  await startTask(req.user.id, req.ids.id, req.ctx);
  res.json(await student.getMyTask(req.user.id, req.ids.id));
});
r.put('/tasks/:id/draft', validate({ params: s.idParam, body: s.draftBody }), async (req, res) => {
  await saveDraft(req.user.id, req.ids.id, req.body, req.ctx);
  res.json({ savedAt: new Date() });
});
r.post('/tasks/:id/submit', validate({ params: s.idParam, body: s.draftBody }), async (req, res) => {
  const submission = await submitTask(req.user.id, req.ids.id, req.body, req.ctx);
  res.status(201).json({ submissionId: submission.id, submissionNumber: submission.submissionNumber });
});

r.get('/submissions', validate({ query: s.submissionQuery }), async (req, res) => res.json(await listSubmissions({ ...req.filters, userId: req.user.id })));
r.get('/submissions/:id', byId, async (req, res) => res.json(await getSubmission(req.ids.id, { userId: req.user.id })));

r.post('/uploads', validate({ body: s.uploadInitBody }), async (req, res) => res.status(201).json(await uploads.initUpload(req.user.id, req.body, req.ctx)));
r.get('/uploads/:id', validate({ params: s.uploadId }), async (req, res) => res.json(await uploads.getUpload(req.user.id, req.ids.id)));
// At least 8 MB, so that uploads which began with larger parts can still be finished.
r.put('/uploads/:id/parts/:part', uploadPartLimiter, validate({ params: s.partParams }), express.raw({ type: '*/*', limit: Math.max(8, env.UPLOAD_CHUNK_MB) * 1024 * 1024 }), async (req, res) => {
  await uploads.putPart(req.user.id, req.ids.id, req.ids.part, req.body);
  res.status(204).end();
});
r.post('/uploads/:id/complete', validate({ params: s.uploadId, body: s.uploadCompleteBody }), async (req, res) => {
  res.json(await uploads.completeUpload(req.user.id, req.ids.id, req.body, req.ctx));
});
r.delete('/uploads/:id', validate({ params: s.uploadId }), async (req, res) => {
  await uploads.cancelUpload(req.user.id, req.ids.id);
  res.status(204).end();
});
r.delete('/files/:id', byId, async (req, res) => {
  await uploads.removeDraftFile(req.user.id, req.ids.id, req.ctx);
  res.status(204).end();
});
