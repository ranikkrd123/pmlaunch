import express, { Router } from 'express';
import { aiCheckLimiter, coachAudioLimiter, coachStartLimiter, validate } from '../middleware/index.js';
import { AiPreference, Program, sequelize } from '../models/index.js';
import { audit } from '../services/audit.js';
import { endFor, runningSession, startSession } from '../services/ai/coach.js';
import { getEligibility, removeEligibility, requireAdult, saveEligibility } from '../services/ai/eligibility.js';
import { checkModels } from '../services/ai/gemini.js';
import { kickAi } from '../services/ai/queue.js';
import { requestAnalysis } from '../services/ai/videoAnalysis.js';
import * as views from '../services/ai/views.js';
import { getSettings, saveSettings } from '../services/settings.js';
import { badRequest, invalid, notFound } from '../utils/errors.js';
import * as s from './schemas.js';

const byId = validate({ params: s.idParam });

/** Mounted below /api/student, which already requires a signed-in student. Every query is limited to that student. */
export const studentAiRoutes = Router();
{
  const r = studentAiRoutes;
  const own = (req) => ({ userId: req.user.id });
  r.use((_req, res, next) => { res.set('Cache-Control', 'no-store'); next(); });
  r.get('/overview', async (req, res) => res.json(await views.studentOverview(req.user.id)));
  r.get('/coach', async (req, res) => res.json(await views.coachSetup(req.user.id)));
  r.get('/submissions/:id/analysis', byId, async (req, res) => res.json(await views.getAnalysis(req.ids.id, own(req))));
  // Without a verified age the three answers above contain nothing but that fact. Everything below is refused, on every request.
  r.use(async (req, _res, next) => { await requireAdult(req.user.id); next(); });

  r.get('/analyses', validate({ query: s.pagingQuery }), async (req, res) => res.json(await views.listAnalyses({ ...req.filters, ...own(req) })));
  r.post('/submissions/:id/analysis', byId, async (req, res) => {
    await requestAnalysis(req.ids.id, req.ctx, own(req));
    kickAi();
    res.status(202).json(await views.getAnalysis(req.ids.id, own(req)));
  });

  r.put('/coach/level', validate({ body: s.coachLevelBody }), async (req, res) => {
    if (!(await getSettings()).ai.levels.includes(req.body.level)) throw invalid('This level is not available', { level: 'Choose another level' });
    await AiPreference.upsert({ userId: req.user.id, level: req.body.level });
    res.json(await views.coachSetup(req.user.id));
  });
  r.get('/coach/sessions', validate({ query: s.pagingQuery }), async (req, res) => res.json(await views.listSessions({ ...req.filters, ...own(req) })));
  r.post('/coach/sessions', coachStartLimiter, validate({ body: s.coachStartBody }), async (req, res) => res.status(201).json(await startSession(req.user.id, req.body)));
  r.get('/coach/sessions/:id', byId, async (req, res) => res.json(await views.getSession(req.ids.id, own(req))));
  // One JSON object per line, for as long as the conversation lasts. no-transform keeps proxies and compression from holding it back.
  r.get('/coach/sessions/:id/live', byId, (req, res) => {
    const session = runningSession(req.ids.id, req.user.id);
    res.set({ 'Content-Type': 'application/x-ndjson', 'Cache-Control': 'no-store, no-transform', 'X-Accel-Buffering': 'no' });
    res.flushHeaders();
    session.listen(res);
  });
  r.post('/coach/sessions/:id/audio', coachAudioLimiter, byId, express.raw({ type: 'application/octet-stream', limit: '256kb' }), (req, res) => {
    if (!Buffer.isBuffer(req.body) || !req.body.length || req.body.length % 2) throw badRequest('This is not a sound recording');
    runningSession(req.ids.id, req.user.id).audio(req.body); // passed on, never stored
    res.status(204).end();
  });
  r.post('/coach/sessions/:id/end', byId, async (req, res) => {
    await runningSession(req.ids.id, req.user.id).finish('student');
    res.json(await views.getSession(req.ids.id, own(req)));
  });
}

/** Mounted below /api/admin, which already requires a signed-in administrator. */
export const adminAiRoutes = Router();
{
  const r = adminAiRoutes;
  const list = (path, query, fn) => r.get(path, validate({ query }), async (req, res) => res.json(await fn({ ...req.filters, admin: true })));
  r.get('/overview', async (_req, res) => res.json(await views.adminOverview()));
  r.put('/settings', validate({ body: s.aiSettingsBody }), async (req, res) => {
    await sequelize.transaction(async (transaction) => {
      const before = (await getSettings(transaction)).ai;
      await saveSettings({ ai: { ...before, ...req.body } }, transaction);
      await audit(req.ctx, 'ai.settings_updated', 'setting', 'ai', req.body, transaction);
    });
    kickAi();
    res.json(await views.adminOverview());
  });
  r.put('/programs/:id', validate({ params: s.idParam, body: s.aiProgramBody }), async (req, res) => {
    await sequelize.transaction(async (transaction) => {
      const program = await Program.findByPk(req.ids.id, { transaction });
      if (!program) throw notFound('Program');
      await program.update(req.body, { transaction });
      await audit(req.ctx, 'ai.program_updated', 'program', program.id, req.body, transaction);
    });
    res.json(await views.adminOverview());
  });
  r.get('/eligibility/:id', byId, async (req, res) => res.json(await getEligibility(req.ids.id)));
  r.put('/eligibility/:id', validate({ params: s.idParam, body: s.aiEligibilityBody }), async (req, res) => {
    try { await saveEligibility(req.ids.id, req.body, req.ctx); } catch (e) { await endFor(req.ids.id, 'not_allowed'); throw e; }
    res.json(await getEligibility(req.ids.id));
  });
  r.delete('/eligibility/:id', byId, async (req, res) => {
    await removeEligibility(req.ids.id, req.ctx);
    await endFor(req.ids.id, 'not_allowed');
    res.json(await getEligibility(req.ids.id));
  });
  r.post('/check', aiCheckLimiter, async (_req, res) => res.json(await checkModels()));
  list('/usage', s.aiUsageQuery, views.usageByStudent);
  list('/analyses', s.aiAnalysisQuery, views.listAnalyses);
  list('/sessions', s.aiSessionQuery, views.listSessions);
  list('/failures', s.pagingQuery, views.listFailures);
  list('/recommendations', s.aiAdviceQuery, views.listAdvice);
  r.get('/sessions/:id', byId, async (req, res) => res.json(await views.getSession(req.ids.id)));
  r.get('/submissions/:id/analysis', byId, async (req, res) => res.json(await views.getAnalysis(req.ids.id)));
  r.post('/submissions/:id/analysis', byId, async (req, res) => {
    await requestAnalysis(req.ids.id, req.ctx);
    kickAi();
    res.status(202).json(await views.getAnalysis(req.ids.id));
  });
}
