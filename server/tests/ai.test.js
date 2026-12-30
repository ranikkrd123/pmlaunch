// Gemini AI: video feedback and speaking coach against a stand-in for Google (tests/fakeGemini.js). Real database, API and files.
// What these tests cannot show: how good Gemini's answers are, and a real voice conversation.
import http from 'node:http';
import { DateTime } from 'luxon';
import { ActivityLog, AiAnalysis, AiEligibility, AiMessage, AiMistake, AiRecommendation, AiSegment, AiSession, AiUsage, Evaluation, Notification, Submission, SubmissionFile, sequelize } from '../src/models/index.js';
import { env } from '../src/config/env.js';
import { liveCount, stopCoach } from '../src/services/ai/coach.js';
import { isAdult } from '../src/services/ai/eligibility.js';
import { processAi } from '../src/services/ai/queue.js';
import { purgeExpired } from '../src/services/ai/retention.js';
import { runJob } from '../src/services/email/jobs.js';
import { storageFor } from '../src/storage/index.js';
import { KEY, sessionAnswer, startFake, videoAnswer } from './fakeGemini.js';
import { app, createAdmin, createDay, createStudent, fixture, login, ok, scoresOf, taskInput, today, upload } from './helpers.js';

let fake; let admin; let server; let base; let errors;
const on = (extra) => admin.put('/admin/ai/settings', { videoEnabled: true, coachEnabled: true, videosPerStudentPerDay: 50, videosPerDay: 1000, sessionsPerStudentPerDay: 20, maxVideoMinutes: 15, maxSessionMinutes: 10, sessionsAtOnce: 20, levels: ['beginner', 'intermediate', 'advanced'], ...extra });
beforeAll(async () => {
  fake = await startFake({ speech: 0 });
  Object.assign(env, { GEMINI_API_KEY: KEY, GEMINI_API_URL: fake.url, aiReady: true });
  admin = await createAdmin();
  server = http.createServer(app); await new Promise((next) => { server.listen(0, '127.0.0.1', next); }); base = `http://127.0.0.1:${server.address().port}/api`;
});
afterAll(async () => { await stopCoach(); await new Promise((next) => { server.closeAllConnections(); server.close(next); }); await fake.stop(); });
beforeEach(async () => {
  Object.assign(fake.state, { video: videoAnswer(), report: sessionAnswer(), fail: null, raw: null, finish: null, fileStates: ['PROCESSING', 'ACTIVE'], liveRefuse: 0, keepFiles: false, methods: null, turn: 0 });
  errors = vi.spyOn(console, 'error').mockImplementation(() => {});
  ok(await on());
});
afterEach(async () => {
  await stopCoach(); await processAi();
  const log = errors.mock.calls.flat().join(' ');
  expect(log).not.toContain(KEY); expect(log).not.toContain('secret detail'); // nothing private in the log
  errors.mockRestore();
  expect(fake.state.protocolErrors).toEqual([]);
});

const DAY = 86400_000;
const born = (years, days = 0) => DateTime.now().setZone('Asia/Kolkata').minus({ years }).plus({ days }).toISODate();
const check = (student, dateOfBirth = born(25), extra) => admin.put(`/admin/ai/eligibility/${student.user.id}`, { dateOfBirth, method: 'id_in_person', documentChecked: true, ...extra });
/** A student with days 1 and 7 open and day 25 still locked. */
async function learner(extra, adult = true) {
  const { programId, phaseId, dayId } = await createDay(admin);
  const make = async (id, title, more) => ok(await admin.post('/admin/tasks', taskInput(id, { title, description: 'Tell us who you are', learningObjectives: `Goals of ${title}`, expectedSubmission: 'One video of a minute', ...more })), 201);
  const task = await make(dayId, 'Self Introduction', extra);
  for (const [n, title] of [[7, 'Talking at the office'], [25, 'Leading a standup']]) {
    const day = ok(await admin.post('/admin/days', { programId, phaseId, dayNumber: n, title }), 201);
    await make(day.id, title);
  }
  const start = new Date(Date.now() - 6 * 86400_000).toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
  const student = await createStudent(admin, [{ programId, startDate: start }]);
  if (adult) ok(await check(student));
  const row = ok(await student.get('/student/tasks?pageSize=50')).items.find((x) => x.task.title === 'Self Introduction');
  return { programId, task, student, assignmentId: row.id };
}
const send = async (s, name = 'answer.mp4', file = 'valid.mp4') => { ok(await upload(s.student, s.assignmentId, fixture(file), name)); return ok(await s.student.post(`/student/tasks/${s.assignmentId}/submit`, {}), 201).submissionId; };
const feedback = async (who, id, role = 'student') => ok(await who.get(`/${role}/ai/submissions/${id}/analysis`));
const again = (id) => AiAnalysis.update({ nextAttemptAt: null }, { where: { submissionId: id } });

describe('video feedback', () => {
  test('1-7: a submitted video gets transcript, task-aware feedback, corrections, weak areas and advice', async () => {
    const s = await learner(); const id = await send(s);
    expect((await feedback(s.student, id)).analysis).toMatchObject({ status: 'queued' });
    await processAi();
    const { analysis: a, videos } = await feedback(s.student, id);
    expect(a).toMatchObject({ status: 'completed', speech: 'clear', primaryLanguage: 'English', task: { rating: 'partly_on_task' } });
    expect(a.segments.map((x) => [x.seq, x.fileId, x.language])).toEqual([[1, videos[0].id, 'English'], [2, videos[0].id, 'English'], [3, videos[0].id, 'Hindi']]);
    expect(a.segments[2].text).toBe('मुझे क्रिकेट पसंद है');
    expect(a.segments[2].endSeconds).toBeLessThanOrEqual(videos[0].durationSeconds); // never outside the video
    expect(a.areas.map((x) => x.key).sort()).toEqual(['delivery', 'fluency', 'grammar', 'pronunciation', 'sentence_formation', 'task_relevance', 'vocabulary']);
    // An invented sentence and one with only a comma changed are gone; a wrong line number is put right.
    expect(a.mistakes.map((m) => [m.original, m.corrected, m.source, m.categoryLabel])).toEqual([['I am work in Pune', 'I work in Pune', 2, 'Grammar'], ['since three years', 'for three years', 2, 'Grammar']]);
    expect(a.mistakes[0].startSeconds).toBe(0.4);
    expect(a.weakAreas).toHaveLength(1); expect(a.weakAreas[0].practice).toContain('five sentences');
    expect(a.sampleAnswer).toContain('for three years');

    const sent = fake.state.generated.at(-1);
    const words = sent.contents[0].parts.at(-1).text;
    for (const part of ['Program: Program', 'Phase: 1. Phase 1', 'Day: 1', 'Self Introduction', 'Tell us who you are', 'Goals of Self Introduction', 'Record a video', '1. What is your name?', 'One video of a minute']) expect(words).toContain(part);
    expect(sent.contents[0].parts[0].fileData).toMatchObject({ mimeType: 'video/mp4' });
    expect(JSON.stringify(sent)).not.toContain(s.student.user.fullName); expect(JSON.stringify(sent)).not.toContain('@test.local');
    expect(fake.state.deleted).toContain(sent.contents[0].parts[0].fileData.fileUri.replace('https://files.example/', '')); // the copy at Google is removed
    expect(await Notification.count({ where: { userId: s.student.user.id, type: 'ai_feedback' } })).toBe(1);
    expect(await AiUsage.findOne({ where: { analysisId: a.id } })).toMatchObject({ status: 'ok', module: 'video', inputTokens: 1200, outputTokens: 350, totalTokens: 1550 });
  });

  test('official marks and status are never touched by AI, and the trainer sees both', async () => {
    const s = await learner(); const id = await send(s); await processAi();
    expect((await Submission.findByPk(id)).status).toBe('submitted');
    expect(await Evaluation.count({ where: { submissionId: id } })).toBe(0);
    const detail = ok(await admin.get(`/admin/submissions/${id}`));
    ok(await admin.put(`/admin/submissions/${id}/evaluation`, { scores: scoresOf(detail, 15), feedback: { didWell: 'Good' }, decision: 'approved' }));
    const both = await feedback(admin, id, 'admin');
    expect(both).toMatchObject({ evaluation: { totalMarks: 75, decision: 'approved' }, analysis: { status: 'completed' }, user: { id: s.student.user.id } });
    expect((await feedback(s.student, id)).evaluation).toBeUndefined();
  });

  test('8: unsupported files never reach AI; written work gets none; MOV is sent under the right name', async () => {
    const s = await learner();
    expect((await upload(s.student, s.assignmentId, Buffer.from('not a video at all, only text'), 'x.mp4')).status).toBe(422);
    expect(await AiAnalysis.count({ where: { userId: s.student.user.id } })).toBe(0);
    const w = await learner({ submissionType: 'written' });
    const { task } = ok(await w.student.get(`/student/tasks/${w.assignmentId}`));
    const id = ok(await w.student.post(`/student/tasks/${w.assignmentId}/submit`, { answers: task.questions.map((q) => ({ questionId: q.id, answerText: 'Ravi' })) }), 201).submissionId;
    expect(await feedback(w.student, id)).toMatchObject({ analysis: null, blocked: { code: 'no_video' } });
    expect((await w.student.post(`/student/ai/submissions/${id}/analysis`)).status).toBe(409);
    await send(s, 'answer.mov', 'valid.mov'); await processAi();
    expect(fake.state.generated.at(-1).contents[0].parts[0].fileData.mimeType).toBe('video/mov');
  });

  test('9-10: poor sound and silence give no invented judgement', async () => {
    const s = await learner(); const id = await send(s);
    fake.state.video = videoAnswer({ speech: 'unclear', segments: [{ video: 1, startSeconds: 0, endSeconds: 1, language: 'English', text: '[unclear]', unclear: true }] });
    await processAi();
    let { analysis: a } = await feedback(s.student, id);
    expect(a).toMatchObject({ speech: 'unclear', mistakes: [], weakAreas: [], strengths: [], sampleAnswer: '', task: { rating: 'insufficient_evidence' } });
    expect(a.areas.every((x) => x.rating === 'insufficient_evidence')).toBe(true);
    const t = await learner(); const other = await send(t);
    fake.state.video = videoAnswer({ speech: 'none', segments: [] });
    await processAi();
    ({ analysis: a } = await feedback(t.student, other));
    expect(a).toMatchObject({ status: 'completed', speech: 'none', segments: [], mistakes: [], primaryLanguage: null });
  });

  test('11-12: timeout, overload, quota and unusable answers are tried again later, others stop', async () => {
    const s = await learner(); const id = await send(s);
    const state = async () => { const x = await AiAnalysis.findOne({ where: { submissionId: id } }); return [x.status, x.errorCode, x.attempts]; };
    fake.state.fail = { status: 504, where: ':generateContent' }; await processAi();
    expect(await state()).toEqual(['queued', 'TIMEOUT', 1]);
    await processAi(); expect(await state()).toEqual(['queued', 'TIMEOUT', 1]); // it waits before the next try
    fake.state.fail = { status: 429, where: ':generateContent' }; await again(id); await processAi();
    expect(await state()).toEqual(['queued', 'QUOTA', 2]);
    const row = await AiAnalysis.findOne({ where: { submissionId: id } });
    expect(row.nextAttemptAt - Date.now()).toBeGreaterThan(25 * 60_000);
    const seen = await feedback(s.student, id);
    expect(seen.analysis).toMatchObject({ status: 'queued', willRetry: true, error: expect.stringContaining('usage limit') });
    expect(JSON.stringify(seen)).not.toMatch(/secret detail|429|errorCode/);
    fake.state.fail = null; fake.state.raw = '{"speech":"clear"'; await again(id); await processAi();
    expect(await state()).toEqual(['queued', 'MALFORMED', 3]);
    fake.state.raw = JSON.stringify({ speech: 'clear', summary: 'incomplete' }); await again(id); await processAi();
    expect(await state()).toEqual(['queued', 'MALFORMED', 4]);
    fake.state.raw = null; fake.state.fail = { status: 503, where: '/upload/' }; await again(id); await processAi();
    expect(await state()).toEqual(['failed', 'UNAVAILABLE', 5]);
    expect(await AiSegment.count({ where: { analysisId: row.id } })).toBe(0); // nothing half saved
    expect((await AiUsage.findAll({ where: { analysisId: row.id }, order: ['id'] })).map((u) => u.errorCode)).toEqual(['TIMEOUT', 'QUOTA', 'MALFORMED', 'MALFORMED', 'UNAVAILABLE']);
    expect(ok(await admin.get('/admin/ai/failures')).items[0]).toMatchObject({ submissionId: id, errorCode: 'UNAVAILABLE' });
    fake.state.fail = null;
    ok(await s.student.post(`/student/ai/submissions/${id}/analysis`), 202); await processAi(); // the student tries again
    expect((await feedback(s.student, id)).analysis.status).toBe('completed');

    for (const [set, code] of [[{ fail: { status: 403, where: ':generateContent' } }, 'BAD_KEY'], [{ fail: { status: 404, where: ':generateContent' } }, 'NO_MODEL'], [{ finish: 'SAFETY' }, 'BLOCKED'], [{ finish: 'MAX_TOKENS' }, 'TOO_LONG'], [{ fileStates: ['FAILED'] }, 'BAD_MEDIA']]) {
      const x = await learner(); const sid = await send(x);
      Object.assign(fake.state, set); await processAi();
      expect(await AiAnalysis.findOne({ where: { submissionId: sid } })).toMatchObject({ status: 'failed', errorCode: code, attempts: 1 });
      Object.assign(fake.state, { fail: null, finish: null, fileStates: ['ACTIVE'] });
    }
  });

  test('13-14: one analysis per version, a new version gets its own, the old one stays', async () => {
    const s = await learner(); const first = await send(s); await processAi();
    const calls = fake.state.generated.length;
    expect((await s.student.post(`/student/ai/submissions/${first}/analysis`)).status).toBe(409);
    await Promise.all([processAi(), processAi()]);
    expect(fake.state.generated).toHaveLength(calls);
    const detail = ok(await admin.get(`/admin/submissions/${first}`));
    ok(await admin.put(`/admin/submissions/${first}/evaluation`, { scores: scoresOf(detail, 8), feedback: { nextAttemptInstructions: 'Again' }, decision: 'revision_required' }));
    const second = await send(s);
    fake.state.video = videoAnswer({ summary: 'Better this time.' });
    await processAi();
    expect((await feedback(s.student, first)).analysis.summary).toContain('introduced yourself');
    const now = await feedback(s.student, second);
    expect(now.analysis.summary).toBe('Better this time.');
    expect(now.versions.map((v) => [v.id, v.attempt, v.aiStatus])).toEqual([[second, 2, 'completed'], [first, 1, 'completed']]);
  });

  test('two requests at once make one analysis; work cut off by a restart is taken up again', async () => {
    ok(await on({ videoEnabled: false }));
    const s = await learner(); const id = await send(s);
    expect(await feedback(s.student, id)).toMatchObject({ analysis: null, blocked: { code: 'off' } });
    ok(await on());
    const results = await Promise.all([1, 2, 3].map(() => s.student.post(`/student/ai/submissions/${id}/analysis`)));
    expect(results.map((r) => r.status).sort()).toEqual([202, 409, 409]);
    await AiAnalysis.update({ status: 'processing', claimToken: 'x', claimedAt: new Date(Date.now() - 60_000) }, { where: { submissionId: id } });
    await processAi(); expect((await feedback(s.student, id)).analysis.status).toBe('processing');
    await AiAnalysis.update({ claimedAt: new Date(Date.now() - 30 * 60_000) }, { where: { submissionId: id } });
    await processAi(); expect((await feedback(s.student, id)).analysis.status).toBe('completed');
  });

  test('15: nobody else can read or start an analysis', async () => {
    const s = await learner(); const id = await send(s); await processAi();
    const other = await createStudent(admin);
    expect((await other.get(`/student/ai/submissions/${id}/analysis`)).status).toBe(404);
    expect((await other.post(`/student/ai/submissions/${id}/analysis`)).status).toBe(403);
    ok(await check(other));
    expect((await other.get(`/student/ai/submissions/${id}/analysis`)).status).toBe(404);
    expect((await other.post(`/student/ai/submissions/${id}/analysis`)).status).toBe(404);
    expect(ok(await other.get('/student/ai/analyses')).items).toEqual([]);
    for (const url of ['overview', 'usage', 'analyses', 'sessions', 'failures', 'recommendations', `submissions/${id}/analysis`]) expect((await s.student.get(`/admin/ai/${url}`)).status).toBe(403);
    expect((await s.student.put('/admin/ai/settings', { coachEnabled: false })).status).toBe(403);
    expect((await admin.get('/student/ai/overview')).status).toBe(403);
  });

  test('a video above the 2 GB that Google takes gets no AI feedback, but is submitted', async () => {
    const s = await learner(); ok(await upload(s.student, s.assignmentId, fixture('valid.mp4'), 'answer.mp4'));
    await SubmissionFile.update({ sizeBytes: 2 * 1024 ** 3 + 1 }, { where: { userId: s.student.user.id } }); // only the noted size, without a real file of 2 GB
    const id = ok(await s.student.post(`/student/tasks/${s.assignmentId}/submit`, {}), 201).submissionId;
    expect(await AiAnalysis.count({ where: { submissionId: id } })).toBe(0);
    const res = await s.student.post(`/student/ai/submissions/${id}/analysis`, {});
    expect([res.status, res.body.error.code]).toEqual([409, 'AI_NOT_POSSIBLE']); expect(res.body.error.message).toContain('2 GB');
  });
  test('limits: videos per day, length, program switch; a submission always goes through', async () => {
    const s = await learner(); ok(await on({ videosPerStudentPerDay: 1 }));
    await send(s); const t = ok(await s.student.get('/student/tasks?pageSize=50')).items.find((x) => x.task.title === 'Talking at the office');
    const second = await send({ ...s, assignmentId: t.id });
    expect(await feedback(s.student, second)).toMatchObject({ analysis: null, blocked: { code: 'own_limit' } });
    ok(await on()); ok(await admin.put(`/admin/ai/programs/${s.programId}`, { aiEnabled: false }));
    expect((await feedback(s.student, second)).blocked.code).toBe('off');
    expect(ok(await s.student.get('/student/ai/coach'))).toMatchObject({ available: false, topics: [] });
    ok(await admin.put(`/admin/ai/programs/${s.programId}`, { aiEnabled: true }));
    ok(await s.student.post(`/student/ai/submissions/${second}/analysis`), 202);
    expect(await ActivityLog.count({ where: { action: 'ai.program_updated', entityId: String(s.programId) } })).toBe(2);
  });
});

/** Reads the live answer like the browser does. */
async function listen(client, id) {
  const res = await fetch(`${base}/student/ai/coach/sessions/${id}/live`, { headers: { Authorization: `Bearer ${client.token}` } });
  expect(res.status).toBe(200);
  const events = []; const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
  const done = (async () => { let rest = ''; for (;;) { const { value, done: end } = await reader.read(); if (end) return; rest += value; const lines = rest.split('\n'); rest = lines.pop(); events.push(...lines.map((l) => JSON.parse(l))); } })().catch(() => {});
  return { events, done, type: res.headers.get('content-type'), cancel: () => reader.cancel(), until: (test, ms = 5000) => vi.waitFor(() => { const hit = events.find(test); if (!hit) throw new Error('not yet'); return hit; }, { timeout: ms, interval: 10 }) };
}
const second = Buffer.alloc(32_000, 1); // one second of sound
const speak = async (client, id) => { for (let n = 0; n < 4; n += 1) expect((await client.raw('post', `/student/ai/coach/sessions/${id}/audio`, second.subarray(0, 8000))).status).toBe(204); };
const begin = (s, extra) => s.student.post('/student/ai/coach/sessions', { topicKey: 'basics', level: 'beginner', ...extra });

describe('speaking coach', () => {
  test('1, 3-8, 11: start, sound both ways, several exchanges, end, transcript, report, history', async () => {
    const s = await learner();
    const started = ok(await begin(s), 201);
    expect(started).toMatchObject({ status: 'active', topicKey: 'basics', level: 'beginner', limitSeconds: 600 });
    const live = await listen(s.student, started.id);
    expect(live.type).toContain('ndjson');
    await live.until((e) => e.t === 'message' && e.role === 'coach');
    expect(fake.state.hellos.at(-1)).toContain('Greet them'); // the coach speaks first
    await speak(s.student, started.id);
    await live.until((e) => e.t === 'message' && e.role === 'student' && e.text.startsWith('I am work'));
    await live.until((e) => e.t === 'message' && e.text.startsWith('Nice!'));
    await speak(s.student, started.id);
    await live.until((e) => e.t === 'message' && e.text.startsWith('That is a good answer'));
    if (!live.events.some((e) => e.t === 'audio')) expect(live.events[0].t).toBe('state');
    const ended = ok(await s.student.post(`/student/ai/coach/sessions/${started.id}/end`));
    expect(ended).toMatchObject({ status: 'ended', endReason: 'student', responses: 2, reportStatus: 'queued' });
    await live.done; expect(live.events.at(-1)).toMatchObject({ t: 'ended', reason: 'student' });
    expect(ended.messages.map((m) => m.role)).toEqual(['coach', 'student', 'coach', 'student', 'coach']);
    expect((await s.student.raw('post', `/student/ai/coach/sessions/${started.id}/audio`, second)).body.error.code).toBe('SESSION_ENDED');

    await processAi();
    const { report, reportStatus } = ok(await s.student.get(`/student/ai/coach/sessions/${started.id}`));
    expect(reportStatus).toBe('completed');
    expect(report.mistakes.map((m) => [m.original, m.source])).toEqual([['I am work', 2]]); // the invented one is gone
    expect(report.areas.find((a) => a.key === 'pronunciation')).toMatchObject({ rating: 'insufficient_evidence', comment: expect.stringContaining('not stored') });
    expect(report.weakAreas.map((w) => w.category)).toEqual(['grammar']);
    expect(report).toMatchObject({ nextTopicKey: 'basics', recommendedLevel: 'intermediate' });
    const text = fake.state.generated.at(-1).contents[0].parts[0].text;
    expect(text).toContain('2. Learner: I am work'); expect(JSON.stringify(fake.state.generated.at(-1))).not.toContain(s.student.user.fullName);
    expect(ok(await s.student.get('/student/ai/coach/sessions')).items).toMatchObject([{ id: started.id, responses: 2, mistakes: 1 }]);
    expect(await AiUsage.findOne({ where: { sessionId: started.id, module: 'coach' } })).toMatchObject({ status: 'ok', totalTokens: 420 });
    expect(await AiUsage.findOne({ where: { sessionId: started.id, module: 'report' } })).toMatchObject({ status: 'ok' });
  });

  test('9-10: level, English only and the open lessons are in the instructions; locked days are not', async () => {
    const s = await learner();
    const setup = ok(await s.student.get('/student/ai/coach'));
    expect(setup).toMatchObject({ available: true, currentDay: 7, level: 'beginner', suggestedLevel: null });
    expect(setup.topics.filter((t) => t.open).map((t) => t.key)).toEqual(['basics', 'daily_office']);
    expect(JSON.stringify(setup)).not.toContain('Leading a standup');
    expect((await begin(s, { topicKey: 'meetings' })).body.error.code).toBe('TOPIC_LOCKED');
    const locked = 999_999; expect((await begin(s, { taskId: locked })).body.error.code).toBe('TOPIC_LOCKED');
    const text = {};
    for (const level of ['beginner', 'intermediate', 'advanced']) {
      const x = ok(await begin(s, { level, topicKey: 'daily_office' }), 201);
      text[level] = fake.state.setups.at(-1).systemInstruction.parts[0].text;
      ok(await s.student.post(`/student/ai/coach/sessions/${x.id}/end`));
    }
    expect(new Set(Object.values(text)).size).toBe(3);
    expect(text.beginner).toContain('BEGINNER'); expect(text.advanced).toContain('interviewer');
    for (const t of Object.values(text)) {
      expect(t).toContain('Speak only English, always'); expect(t).toContain('Day 7: Talking at the office. Goals: Goals of Talking at the office');
      expect(t).not.toContain('Leading a standup'); expect(t).not.toContain(s.student.user.fullName);
    }
    expect(fake.state.setups.at(-1)).toMatchObject({ generationConfig: { speechConfig: { languageCode: 'en-IN' } }, inputAudioTranscription: {}, outputAudioTranscription: {} });
    expect(ok(await s.student.get('/student/ai/coach')).level).toBe('advanced'); // the last choice is kept
  });

  test('a level is only suggested, never changed', async () => {
    const s = await learner();
    for (let n = 0; n < 2; n += 1) {
      fake.state.turn = 0;
      const { id } = ok(await begin(s), 201); const live = await listen(s.student, id);
      await live.until((e) => e.t === 'turn'); await speak(s.student, id); await live.until((e) => e.t === 'message' && e.role === 'student'); await speak(s.student, id); await live.until((e) => e.t === 'message' && e.role === 'student' && e.seq > 3);
      ok(await s.student.post(`/student/ai/coach/sessions/${id}/end`)); await processAi();
    }
    expect(ok(await s.student.get('/student/ai/coach'))).toMatchObject({ level: 'beginner', suggestedLevel: 'intermediate' });
    expect(ok(await s.student.put('/student/ai/coach/level', { level: 'intermediate' }))).toMatchObject({ level: 'intermediate', suggestedLevel: null });
    ok(await on({ levels: ['beginner'] }));
    expect((await begin(s, { level: 'advanced' })).status).toBe(422);
    expect((await s.student.put('/student/ai/coach/level', { level: 'advanced' })).status).toBe(422);
  });

  test('12-13: limits per day and at once; administrators see sessions and usage', async () => {
    const s = await learner(); ok(await on({ sessionsPerStudentPerDay: 1 }));
    const { id } = ok(await begin(s), 201);
    const live = await listen(s.student, id); await live.until((e) => e.t === 'turn'); await speak(s.student, id); await live.until((e) => e.role === 'student' && e.t === 'message');
    ok(await s.student.post(`/student/ai/coach/sessions/${id}/end`));
    expect((await begin(s)).body.error.code).toBe('AI_LIMIT');
    expect(ok(await admin.get(`/admin/ai/sessions?userId=${s.student.user.id}`)).items).toMatchObject([{ id, user: { id: s.student.user.id } }]);
    expect(ok(await admin.get(`/admin/ai/sessions/${id}`)).messages.length).toBeGreaterThan(1);
    expect(ok(await admin.get(`/admin/ai/usage?userId=${s.student.user.id}`)).items).toMatchObject([{ user: { fullName: s.student.user.fullName }, coach: 1, video: 0 }]);
    const t = await learner(); ok(await on({ sessionsAtOnce: 1 }));
    const own = ok(await begin(s), 201); expect((await begin(t)).body.error.code).toBe('AI_BUSY');
    ok(await s.student.post(`/student/ai/coach/sessions/${own.id}/end`));
    ok(await on({ coachEnabled: false })); expect((await begin(t)).body.error.code).toBe('AI_NOT_POSSIBLE');
  });

  test('private: other students cannot listen, speak, end or read', async () => {
    const s = await learner(); const o = await learner(); const { id } = ok(await begin(s), 201);
    const url = `/student/ai/coach/sessions/${id}`;
    expect((await o.student.get(`${url}/live`)).status).toBe(409);
    expect((await o.student.raw('post', `${url}/audio`, second)).status).toBe(409);
    expect((await o.student.post(`${url}/end`)).status).toBe(409);
    expect((await o.student.get(url)).status).toBe(404);
    expect((await fetch(`${base}${url}/live`)).status).toBe(401);
    expect(liveCount()).toBe(1);
    expect((await s.student.raw('post', `${url}/audio`, Buffer.alloc(3))).status).toBe(400);
  });

  test('sound faster than speech is dropped', async () => {
    const s = await learner(); const { id } = ok(await begin(s), 201);
    const before = fake.state.audioBytes;
    for (let n = 0; n < 40; n += 1) ok(await s.student.raw('post', `/student/ai/coach/sessions/${id}/audio`, second), 204);
    await vi.waitFor(() => expect(fake.state.audioBytes).toBeGreaterThan(before));
    expect(fake.state.audioBytes - before).toBeLessThan(25 * 32_000);
  });

  test('14-15: a lost connection to Google is taken up again; a reload finds the conversation', async () => {
    const s = await learner(); const { id } = ok(await begin(s), 201);
    let live = await listen(s.student, id); await live.until((e) => e.t === 'turn'); await speak(s.student, id); await live.until((e) => e.t === 'message' && e.role === 'student');
    const setups = fake.state.setups.length;
    fake.drop(); await live.until((e) => e.t === 'reconnecting'); await live.until((e, i, all) => e.t === 'ready' && all.slice(0, i).some((x) => x.t === 'reconnecting'));
    expect(fake.state.setups).toHaveLength(setups + 1);
    expect(fake.state.setups.at(-1).sessionResumption.handle).toBeTruthy(); // Google remembers the conversation
    await live.cancel();
    expect(ok(await s.student.get('/student/ai/coach')).running).toMatchObject({ id });
    live = await listen(s.student, id); const first = await live.until((e) => e.t === 'state');
    expect(first.messages.length).toBeGreaterThanOrEqual(2);
    await speak(s.student, id); await live.until((e) => e.t === 'message' && e.text.startsWith('I like to talk'));
    fake.state.liveRefuse = 503; fake.drop(); // now it does not come back
    expect((await live.until((e) => e.t === 'ended')).reason).toBe('connection_lost');
    await vi.waitFor(async () => expect(await AiSession.findByPk(id)).toMatchObject({ status: 'ended', errorCode: 'UNAVAILABLE', reportStatus: 'queued' }));
    expect(await AiMessage.count({ where: { sessionId: id } })).toBeGreaterThanOrEqual(4); // what was said is kept
  });

  test('a start that fails says so, saves the failure and does not use up the daily limit', async () => {
    const s = await learner(); ok(await on({ sessionsPerStudentPerDay: 1 }));
    fake.state.liveRefuse = 429;
    const res = await begin(s);
    expect(res.status).toBe(503); expect(res.body.error).toMatchObject({ code: 'AI_UNAVAILABLE', message: expect.stringContaining('usage limit') });
    expect(await AiSession.findOne({ where: { userId: s.student.user.id } })).toMatchObject({ status: 'failed', errorCode: 'QUOTA' });
    fake.state.liveRefuse = 0; ok(await begin(s), 201);
    expect(ok(await s.student.get('/student/ai/coach/sessions')).items).toHaveLength(1);
  });

  test('time limit, closed page and server restart end a conversation and keep it', async () => {
    const s = await learner(); const { id } = ok(await begin(s), 201);
    const stale = await AiSession.create({ userId: s.student.user.id, programId: s.programId, dayNumber: 7, topicKey: 'basics', level: 'beginner', status: 'active', startedAt: new Date(Date.now() - 600_000), lastSeenAt: new Date(Date.now() - 300_000), studentMessages: 1 });
    await AiMessage.create({ sessionId: stale.id, seq: 1, role: 'student', text: 'I work here', atSeconds: 3 });
    await stopCoach();
    expect(await AiSession.findByPk(id)).toMatchObject({ status: 'ended', endReason: 'server_restart' });
    await processAi();
    expect(await AiSession.findByPk(stale.id)).toMatchObject({ status: 'ended', endReason: 'server_restart', durationSeconds: 300, reportStatus: 'completed', recommendedLevel: null });
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval', 'Date'] });
    try {
      const a = ok(await begin(s), 201); vi.advanceTimersByTime(36_000); // nobody listens
      await vi.waitFor(async () => expect(await AiSession.findByPk(a.id)).toMatchObject({ endReason: 'left' }));
      const b = ok(await begin(s), 201); vi.setSystemTime(Date.now() + 601_000); vi.advanceTimersByTime(5000);
      await vi.waitFor(async () => expect(await AiSession.findByPk(b.id)).toMatchObject({ endReason: 'time_limit' }));
    } finally { vi.useRealTimers(); }
  });
});

describe('age check', () => {
  test('the age is worked out to the day, in Indian time', () => {
    const at = (iso) => DateTime.fromISO(iso, { zone: 'Asia/Kolkata' });
    expect(isAdult('2008-12-30', at('2026-12-30T00:00'))).toBe(true);
    expect(isAdult('2008-12-31', at('2026-12-30T23:59'))).toBe(false);
    expect(isAdult('2008-02-29', at('2026-02-28T23:59'))).toBe(false); expect(isAdult('2008-02-29', at('2026-03-01T00:00'))).toBe(true);
    for (const bad of [null, '', 'x', '2030-01-01']) expect(isAdult(bad, at('2026-12-30'))).toBe(false);
  });

  test('without a check nothing of AI opens and nothing is sent to Google; the training works', async () => {
    const s = await learner({}, false); const before = [fake.state.requests.length, fake.state.setups.length];
    const id = await send(s); await processAi();
    expect((await Submission.findByPk(id)).status).toBe('submitted');
    expect(await feedback(s.student, id)).toMatchObject({ analysis: null, blocked: { code: 'age' } });
    expect(ok(await s.student.get('/student/ai/overview'))).toEqual({ needsAge: true, can: { video: false, coach: false } });
    expect(ok(await s.student.get('/student/ai/coach'))).toMatchObject({ available: false, needsAge: true });
    for (const [method, url, body] of [['get', 'analyses'], ['get', 'coach/sessions'], ['get', 'coach/sessions/1'], ['get', 'coach/sessions/1/live'], ['post', `submissions/${id}/analysis`], ['put', 'coach/level', { level: 'advanced' }], ['post', 'coach/sessions', { topicKey: 'basics', level: 'beginner' }], ['post', 'coach/sessions/1/end']]) {
      const res = await s.student[method](`/student/ai/${url}`, body);
      expect([url, res.status, res.body.error?.code]).toEqual([url, 403, 'AI_AGE_NOT_VERIFIED']);
    }
    expect((await s.student.raw('post', '/student/ai/coach/sessions/1/audio', Buffer.alloc(100))).status).toBe(403);
    expect((await admin.post(`/admin/ai/submissions/${id}/analysis`)).status).toBe(409); // an administrator cannot go around it either
    expect([fake.state.requests.length, fake.state.setups.length]).toEqual(before);
    expect(await AiAnalysis.count({ where: { userId: s.student.user.id } })).toBe(0);
  });

  test('only an administrator with a document opens it; under 18 is refused and not stored', async () => {
    const s = await learner({}, false); const url = `/admin/ai/eligibility/${s.student.user.id}`;
    expect((await s.student.put(url, { dateOfBirth: born(30), method: 'id_in_person', documentChecked: true })).status).toBe(403);
    expect((await admin.put(url, { documentChecked: true })).status).toBe(422); // a tick alone is not enough
    expect((await check(s.student, born(25), { documentChecked: false })).status).toBe(422);
    expect((await check(s.student, born(25), { method: 'student_said_so' })).status).toBe(422);
    expect((await check(s.student, '2099-01-01')).status).toBe(422);
    const young = await check(s.student, born(18, 1)); // 18 tomorrow
    expect(young.status).toBe(422); expect(young.body.error.message).toContain('under 18');
    expect(await AiEligibility.count({ where: { userId: s.student.user.id } })).toBe(0);
    expect(ok(await check(s.student, born(18)))).toMatchObject({ eligible: true, dateOfBirth: born(18), verifiedBy: 'Test Admin' });
    expect(ok(await s.student.get('/student/ai/coach')).available).toBe(true);
    expect((await check(s.student, born(17))).status).toBe(422); // a corrected date closes it again
    expect(ok(await admin.get(url))).toMatchObject({ eligible: false, dateOfBirth: null });
    expect((await begin(s)).status).toBe(403);
    const log = await ActivityLog.findAll({ where: { entityId: String(s.student.user.id), entityType: 'user' } });
    expect(log.map((l) => l.action)).toEqual(expect.arrayContaining(['ai.age_verified', 'ai.age_refused'])); expect(JSON.stringify(log)).not.toContain(born(18));
    expect((await admin.put(`/admin/ai/eligibility/${admin.user.id}`, { dateOfBirth: born(30), method: 'id_in_person', documentChecked: true })).status).toBe(404);
  });

  test('taking access away stops waiting work and a running conversation', async () => {
    const s = await learner(); const id = await send(s); const { id: talk } = ok(await begin(s), 201);
    await AiMessage.create({ sessionId: talk, seq: 1, role: 'student', text: 'I work here', atSeconds: 3 });
    const sent = fake.state.requests.length;
    expect(ok(await admin.del(`/admin/ai/eligibility/${s.student.user.id}`))).toMatchObject({ eligible: false });
    expect(liveCount()).toBe(0);
    expect(await AiSession.findByPk(talk)).toMatchObject({ status: 'ended', endReason: 'not_allowed' });
    await AiSession.update({ reportStatus: 'queued' }, { where: { id: talk } });
    await processAi();
    expect(await AiAnalysis.findOne({ where: { submissionId: id } })).toMatchObject({ status: 'failed', errorCode: 'NOT_ELIGIBLE', attempts: 1 });
    expect(await AiSession.findByPk(talk)).toMatchObject({ reportStatus: 'failed', errorCode: 'NOT_ELIGIBLE' });
    expect(fake.state.requests).toHaveLength(sent);
  });
});

describe('90 days', () => {
  /** Every row of every table that is not about AI, so that any change is seen. */
  async function everythingElse() {
    const [tables] = await sequelize.query("SELECT table_name AS t FROM information_schema.tables WHERE table_schema = DATABASE() AND table_name NOT LIKE 'ai\\_%' AND table_name <> 'job_runs' ORDER BY t");
    const all = {};
    for (const { t } of tables) all[t] = (await sequelize.query(`SELECT * FROM \`${t}\``))[0].map((r) => JSON.stringify(r)).sort();
    return all;
  }
  const content = async (analysisId, sessionId) => Promise.all([AiSegment.count({ where: { analysisId } }), AiMistake.count({ where: { analysisId } }), AiRecommendation.count({ where: { analysisId } }), AiMessage.count({ where: { sessionId } }), AiMistake.count({ where: { sessionId } }), AiRecommendation.count({ where: { sessionId } })]);
  async function used() {
    const s = await learner(); const id = await send(s); const { id: talk } = ok(await begin(s), 201);
    const words = 'I am work in a software company and I like to talk with clients about their projects because every day I learn something new about their business and team';
    await stopCoach(); await AiMessage.bulkCreate([['coach', 'Hello'], ['student', words]].map(([role, text], i) => ({ sessionId: talk, seq: i + 1, role, text, atSeconds: i })));
    await AiSession.update({ reportStatus: 'queued', studentMessages: 1, studentWords: 30 }, { where: { id: talk } }); await processAi();
    return { ...s, submissionId: id, talk, analysis: await AiAnalysis.findOne({ where: { submissionId: id } }) };
  }

  test('content goes after exactly 90 days; submissions, videos, marks and all other tables stay as they are', async () => {
    const old = await used(); const recent = await used();
    const detail = ok(await admin.get(`/admin/submissions/${old.submissionId}`));
    ok(await admin.put(`/admin/submissions/${old.submissionId}/evaluation`, { scores: scoresOf(detail, 16), feedback: { didWell: 'Good' }, decision: 'approved' }));
    const conversation = await AiSession.findByPk(old.talk);
    expect(Math.round((old.analysis.expiresAt - old.analysis.completedAt) / DAY)).toBe(90); expect(Math.round((conversation.expiresAt - conversation.endedAt) / DAY)).toBe(90);
    expect(await content(old.analysis.id, old.talk)).toEqual([3, 2, 1, 2, 1, 1]);
    // The second student is one day behind.
    await AiAnalysis.update({ expiresAt: new Date(+old.analysis.expiresAt + DAY) }, { where: { id: recent.analysis.id } }); await AiSession.update({ expiresAt: new Date(+conversation.expiresAt + DAY) }, { where: { id: recent.talk } });
    const usage = await AiUsage.count(); const before = await everythingElse();
    const end = Math.max(+old.analysis.expiresAt, +conversation.expiresAt);

    await purgeExpired(new Date(Math.min(+old.analysis.expiresAt, +conversation.expiresAt) - 1000)); // one second early
    expect(await content(old.analysis.id, old.talk)).toEqual([3, 2, 1, 2, 1, 1]);
    const done = await purgeExpired(new Date(end));
    expect(done.analyses).toBeGreaterThanOrEqual(1); expect(done.conversations).toBeGreaterThanOrEqual(1);
    expect(await content(old.analysis.id, old.talk)).toEqual([0, 0, 0, 0, 0, 0]);
    expect(await content(recent.analysis.id, recent.talk)).toEqual([3, 2, 1, 2, 1, 1]);
    expect(await AiAnalysis.findByPk(old.analysis.id)).toMatchObject({ status: 'expired', result: null, speech: null, primaryLanguage: null });
    expect(await AiSession.findByPk(old.talk)).toMatchObject({ status: 'ended', reportStatus: 'expired', report: null, recommendedLevel: null });
    expect(await everythingElse()).toEqual(before); expect(await AiUsage.count()).toBe(usage);
    const file = await SubmissionFile.findOne({ where: { submissionId: old.submissionId } });
    expect(await (await storageFor(file.storageDriver)).read(file.storageKey, 0, Number(file.sizeBytes))).toEqual(fixture('valid.mp4')); // the video itself
    expect(ok(await admin.get(`/admin/submissions/${old.submissionId}`))).toMatchObject({ status: 'approved' });
    expect(await purgeExpired(new Date(end))).toMatchObject({ analyses: 0, conversations: 0 });

    // What people see afterwards, and that it is not analysed again.
    expect(await feedback(old.student, old.submissionId)).toMatchObject({ blocked: { code: 'expired' }, analysis: { status: 'expired' } });
    expect((await feedback(admin, old.submissionId, 'admin')).evaluation).toMatchObject({ totalMarks: 80, decision: 'approved' });
    expect((await old.student.post(`/student/ai/submissions/${old.submissionId}/analysis`)).status).toBe(409);
    expect(ok(await old.student.get(`/student/ai/coach/sessions/${old.talk}`))).toMatchObject({ reportStatus: 'expired', messages: [] });
    expect(ok(await old.student.get('/student/ai/overview'))).toMatchObject({ advice: [], grammar: [], totals: { analyses: 1, sessions: 1 } });
  });

  test('the daily job deletes also when mail is broken or AI is switched off', async () => {
    const s = await used(); ok(await on({ videoEnabled: false, coachEnabled: false }));
    await AiAnalysis.update({ expiresAt: new Date(Date.now() - 1000) }, { where: { id: s.analysis.id } });
    expect((await runJob('health', 'manual')).status).toBe('failed'); // no mail server in tests
    expect((await AiAnalysis.findByPk(s.analysis.id)).status).toBe('expired');
    await AiSession.update({ expiresAt: new Date(Date.now() - 1000) }, { where: { id: s.talk } });
    expect(await runJob('ai-retention', 'manual')).toMatchObject({ status: 'ok', summary: { conversations: 1 } });
  });

  test('copies at Google are deleted after use, also after a failed delete, a failed analysis or a crash', async () => {
    const s = await learner(); const id = await send(s); const row = () => AiAnalysis.findOne({ where: { submissionId: id } });
    fake.state.keepFiles = true; await processAi();
    const [left] = (await row()).remoteFiles; expect((await row()).status).toBe('completed'); expect(fake.state.deleted).not.toContain(left.name);
    expect((await purgeExpired()).googleCopies).toBe(0); expect((await row()).remoteFiles).toHaveLength(1);
    fake.state.keepFiles = false;
    expect((await purgeExpired()).googleCopies).toBe(1); expect(fake.state.deleted).toContain(left.name); expect((await row()).remoteFiles).toBe(null);
    const t = await learner(); const other = await send(t); fake.state.fail = { status: 503, where: ':generateContent' }; const had = fake.state.deleted.length;
    await processAi(); expect(fake.state.deleted.length).toBe(had + 1); expect((await AiAnalysis.findOne({ where: { submissionId: other } })).remoteFiles).toBe(null);
    // The server stopped between sending and deleting: the next try cleans up first-hand.
    fake.state.fail = null; await AiAnalysis.update({ nextAttemptAt: null, remoteFiles: [{ name: 'files/crash', at: new Date() }] }, { where: { submissionId: other } });
    await processAi(); expect(fake.state.deleted).toContain('files/crash');
    expect(fake.state.generated.at(-1).contents[0].parts.filter((p) => p.fileData)).toHaveLength(1);
    await AiAnalysis.update({ remoteFiles: [{ name: 'files/old', at: new Date(Date.now() - 3 * DAY) }] }, { where: { submissionId: other } });
    expect((await purgeExpired()).googleCopies).toBe(0); expect((await AiAnalysis.findOne({ where: { submissionId: other } })).remoteFiles).toBe(null); // Google has done it
  });
});

test('overview pages, settings and their history', async () => {
  const s = await learner(); await send(s); await processAi();
  const me = ok(await s.student.get('/student/ai/overview'));
  expect(me).toMatchObject({ can: { video: true, coach: true }, totals: { analyses: 1, sessions: 0 }, mistakeGroups: [{ category: 'grammar', count: 2 }], limits: { videos: { used: 1, limit: 50 } } });
  expect(me.grammar[0]).toMatchObject({ corrected: 'for three years' });
  const all = ok(await admin.get('/admin/ai/overview'));
  expect(all).toMatchObject({ configured: true, settings: { videoEnabled: true } });
  expect(all.programs.find((p) => p.id === s.programId)).toMatchObject({ aiEnabled: true });
  expect(JSON.stringify(all)).not.toContain(KEY);
  expect(ok(await admin.get(`/admin/ai/recommendations?userId=${s.student.user.id}&category=grammar`)).items).toHaveLength(1);
  expect(ok(await admin.post('/admin/ai/check'))).toMatchObject({ video: { ok: true }, coach: { ok: true } });
  fake.state.methods = ['embedContent']; expect(ok(await admin.post('/admin/ai/check'))).toMatchObject({ video: { ok: false, code: 'NO_MODEL' }, coach: { ok: false } }); fake.state.methods = null;
  expect((await admin.put('/admin/ai/settings', { maxSessionMinutes: 500 })).status).toBe(422);
  expect((await admin.put('/admin/ai/settings', { levels: [] })).status).toBe(422);
  expect(ok(await on({ videosPerDay: 77 })).settings).toMatchObject({ videosPerDay: 77, coachEnabled: true });
  env.aiReady = false;
  try {
    const id = await send(await learner().then((x) => Object.assign(s, x)));
    expect(await feedback(s.student, id)).toMatchObject({ analysis: null, blocked: { code: 'off' } }); // without a key everything else works
    expect(ok(await admin.post('/admin/ai/check'))).toMatchObject({ video: { ok: false, code: 'NOT_CONFIGURED' } });
  } finally { env.aiReady = true; }
  expect(await AiMistake.count({ where: { userId: s.student.user.id } })).toBe(0);
  expect(today()).toMatch(/^\d{4}/); await login(admin.user.email);
});
