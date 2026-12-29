// Phase 4: notices and choices, reminder limits, student and admin figures, weekly reports, final assessment and certificates.
// Real database and API; the clock is moved, the mail server is replaced.
import request from 'supertest';
import { DateTime } from 'luxon';
import { ActivityLog, AssignmentUser, Certificate, Day, EmailMessage, Evaluation, Notification, Submission, User, WeeklyReport } from '../src/models/index.js';
import { queueReminders, queueWeeklyReports, runJob } from '../src/services/email/jobs.js';
import { processQueue } from '../src/services/email/queue.js';
import { setTransport } from '../src/services/email/transport.js';
import { streakOf } from '../src/services/analytics.js';
import { openAssessments, trainingTotals } from '../src/services/assessment.js';
import { certificatePdf } from '../src/services/certificates.js';
import { ensureWeeklyReport, lastWeek } from '../src/services/weeklyReports.js';
import { tick } from '../src/services/schedule.js';
import { app, createAdmin, createStudent, fixture, login, ok, scoresOf, taskInput, upload } from './helpers.js';

const go = (iso) => vi.setSystemTime(new Date(iso)); // Indian time
let outbox = []; let failWith = null;
const stub = { sendMail: async (m) => { if (failWith) throw failWith; outbox.push(m); return { accepted: [m.to], response: '250 ok' }; }, verify: async () => true };
let admin; let adminEmail;
const again = async (s) => { admin = await login(adminEmail); return s && Object.assign(await login(s.email), { id: s.id, email: s.email }); };
const CRITERIA = [{ name: 'Grammar', maxMarks: 50 }, { name: 'Fluency', maxMarks: 50 }];

async function program(days = 2) {
  const programId = ok(await admin.post('/admin/programs', { title: `Program ${Math.random()}`, durationDays: days }), 201).id;
  const phases = [ok(await admin.post('/admin/phases', { programId, title: 'Phase A' }), 201).id, ok(await admin.post('/admin/phases', { programId, title: 'Phase B' }), 201).id];
  const tasks = [];
  for (let n = 1; n <= days; n += 1) {
    const day = ok(await admin.post('/admin/days', { programId, phaseId: phases[n > days / 2 ? 1 : 0], dayNumber: n, title: `Day ${n}` }), 201);
    tasks.push(ok(await admin.post('/admin/tasks', taskInput(day.id, { title: `Topic ${n}`, submissionType: 'written', criteria: CRITERIA, dueInDays: 1 })), 201));
  }
  return { programId, phases, tasks };
}
async function student(programId, { startDate = '2027-01-04', unlockMode = 'daily', unlockTime = '00:00' } = {}) {
  const s = await createStudent(admin, programId ? [{ programId, startDate, unlockMode, unlockTime }] : []);
  s.email = s.user.email.replace('@test.local', '@pmlaunch-tests.in'); s.id = s.user.id;
  await User.update({ email: s.email }, { where: { id: s.id } });
  await tick();
  return s;
}
const mine = (s, kind = 'training') => AssignmentUser.findAll({ where: { userId: s.id }, include: { association: 'task', required: true, include: { association: 'day', required: true, where: { kind } } }, order: ['id'] });
async function send(s, row) {
  const t = ok(await s.get(`/student/tasks/${row.id}`));
  if (['video', 'multiple_files'].includes(t.task.submissionType)) ok(await upload(s, row.id, fixture('valid.mp4')));
  return ok(await s.post(`/student/tasks/${row.id}/submit`, { answers: t.task.questions.map((q) => ({ questionId: q.id, answerText: 'My answer' })) }), 201).submissionId;
}
async function review(id, marks, decision = 'approved', feedback = { didWell: 'Clear voice', areasForImprovement: 'Shorter sentences' }) {
  const sub = ok(await admin.get(`/admin/submissions/${id}`));
  const list = Array.isArray(marks) ? marks : sub.criteria.map((c) => (c.maxMarks * marks) / 100);
  return admin.put(`/admin/submissions/${id}/evaluation`, { scores: scoresOf(sub, list), feedback, decision });
}
const notices = (userId, type) => Notification.findAll({ where: { userId, ...(type && { type }) }, order: ['id'] });
const pdfBytes = (res) => res.buffer().parse((r, done) => { const parts = []; r.on('data', (d) => parts.push(d)); r.on('end', () => done(null, Buffer.concat(parts))); });

beforeAll(async () => {
  vi.useFakeTimers({ toFake: ['Date'] });
  go('2027-01-04T09:00:00+05:30');
  setTransport(stub);
  admin = await createAdmin(); adminEmail = admin.user.email;
});
beforeEach(async () => { failWith = null; outbox = []; go('2027-01-04T09:00:00+05:30'); await again(); await EmailMessage.destroy({ where: {} }); });
afterAll(() => { setTransport(null); vi.useRealTimers(); });

// ---- module 1 and 2 ----
test('each event gives one notice with a link; running the jobs again adds none', async () => {
  const { programId } = await program(2);
  const s = await student(programId);
  for (let i = 0; i < 3; i += 1) await tick();
  await Promise.all([tick(), tick()]);
  expect((await notices(s.id, 'task_assigned')).map((n) => n.link)).toEqual([`/my-tasks/${(await mine(s))[0].id}`]);
  const id = await send(s, (await mine(s))[0]);
  expect((await notices(s.id, 'submission_received')).length).toBe(1);
  expect((await notices(admin.user.id, 'submission')).filter((n) => n.link === `/admin/submissions/${id}/review`).length).toBe(1);
  ok(await review(id, 50, 'revision_required'));
  expect((await notices(s.id, 'revision'))[0].link).toBe(`/my-tasks/${(await mine(s))[0].id}`);
  const second = await send(s, (await mine(s))[0]);
  ok(await review(second, 80));
  expect((await notices(s.id, 'approved')).length).toBe(1);
  expect((await notices(s.id, 'evaluated')).length).toBe(2);
});
test('notices: unread filter, history, mark one, mark all, and nobody else can touch them', async () => {
  const { programId } = await program(1);
  const s = await student(programId); const other = await student();
  const { items, unread } = ok(await s.get('/notifications'));
  expect(unread).toBe(items.length);
  expect(items[0]).toMatchObject({ readAt: null, createdAt: expect.any(String), link: expect.any(String) });
  expect((await other.post(`/notifications/${items[0].id}/read`)).status).toBe(404);
  ok(await s.post(`/notifications/${items[0].id}/read`), 204);
  expect(ok(await s.get('/notifications?unread=true')).total).toBe(items.length - 1);
  expect(ok(await s.get('/notifications')).total).toBe(items.length);
  ok(await s.post('/notifications/read-all'), 204);
  expect(ok(await s.get('/notifications')).unread).toBe(0);
  expect((await request(app).get('/api/notifications')).status).toBe(401);
});
test('choices: app and e-mail separately, only for the own role, never for important messages', async () => {
  const { programId } = await program(3);
  let s = await student(programId);
  expect(ok(await s.get('/notifications/preferences')).map((p) => p.key)).toEqual(['dailyTasks', 'reminders', 'weeklyReport']);
  expect((await s.put('/notifications/preferences', { key: 'submissions', email: false })).status).toBe(404);
  ok(await s.put('/notifications/preferences', { key: 'dailyTasks', inApp: false }));
  const saved = ok(await s.put('/notifications/preferences', { key: 'reminders', email: false }));
  expect(saved).toEqual([{ key: 'dailyTasks', label: 'New task each day', inApp: false, email: true }, expect.objectContaining({ key: 'reminders', inApp: true, email: false }), expect.objectContaining({ inApp: true, email: true })]);
  expect(ok(await s.get('/profile/email-preferences'))).toEqual({ dailyTasks: true, reminders: false, weeklyReport: true }); // the older page shows the same choice
  ok(await admin.put('/notifications/preferences', { key: 'submissions', email: false, inApp: false }));
  const before = (await notices(admin.user.id, 'submission')).length;
  go('2027-01-05T09:00:00+05:30'); s = await again(s);
  await tick();
  expect((await notices(s.id, 'task_assigned')).length).toBe(1); // only the one from before the choice
  await send(s, (await mine(s))[1]);
  expect((await notices(admin.user.id, 'submission')).length).toBe(before);
  expect(await EmailMessage.count({ where: { notificationType: 'admin_task_submitted' } })).toBe(0);
  expect((await notices(s.id, 'submission_received')).length).toBe(1);
  ok(await admin.put('/notifications/preferences', { key: 'submissions', email: true, inApp: true }));
});
test('reminders follow Indian time and stop at the limits per task and per day', async () => {
  const { programId } = await program(3);
  let s = await student(programId, { unlockMode: 'all' });
  ok(await admin.put('/admin/email/settings', { overdueDays: [1, 2, 3, 4, 5], maxRemindersPerTask: 2, maxRemindersPerDay: 2 }));
  const count = () => EmailMessage.count({ where: { notificationType: 'deadline_reminder', recipientUserId: s.id } });
  go('2027-01-04T17:59:00+05:30'); await queueReminders(); expect(await count()).toBe(0); // the evening reminder is at 18:00
  go('2027-01-04T18:01:00+05:30'); await queueReminders(); await queueReminders();
  expect(await count()).toBe(2); // three tasks are due, the daily limit is two
  for (const day of ['05', '06', '07', '08']) { go(`2027-01-${day}T10:30:00+05:30`); await tick(); await queueReminders(); await queueReminders(); }
  const perTask = await EmailMessage.findAll({ where: { notificationType: 'deadline_reminder', recipientUserId: s.id } });
  const tally = Object.values(perTask.reduce((m, e) => ({ ...m, [e.relatedEntityId]: (m[e.relatedEntityId] ?? 0) + 1 }), {}));
  expect(tally).toEqual([2, 2, 2]);
  s = await again(s);
  expect((await s.put('/admin/email/settings', { maxRemindersPerDay: 20 })).status).toBe(403);
  ok(await admin.put('/admin/email/settings', { overdueDays: [1], maxRemindersPerTask: 4, maxRemindersPerDay: 5 }));
});
test('a failed e-mail is retried and its state is counted on the dashboard', async () => {
  const s = await student();
  await EmailMessage.destroy({ where: {} });
  await EmailMessage.create({ idempotencyKey: `x:${s.id}`, notificationType: 'test', recipient: s.email, subject: 'x', data: { requestedAt: new Date() }, deliveryStatus: 'PENDING', priority: 1, nextAttemptAt: new Date(), expiresAt: new Date(Date.now() + 86400_000) });
  failWith = Object.assign(new Error('busy'), { responseCode: 451, response: '451 try later' });
  expect(await processQueue()).toMatchObject({ retry: 1 });
  expect((await EmailMessage.findOne()).deliveryStatus).toBe('RETRY_SCHEDULED');
  failWith = null; go('2027-01-04T09:10:00+05:30');
  expect(await processQueue()).toMatchObject({ sent: 1 });
  await EmailMessage.update({ deliveryStatus: 'FAILED' }, { where: {} });
  await again();
  expect(ok(await admin.get('/admin/dashboard')).stats.failedNotifications).toBe(1);
});

// ---- module 3 and 8 ----
test('student figures match the stored work; marks of a rejected attempt do not count', async () => {
  const { programId } = await program(4);
  let s = await student(programId);
  const first = (await mine(s))[0];
  ok(await review(await send(s, first), 90));
  go('2027-01-05T09:00:00+05:30'); s = await again(s); await tick();
  ok(await review(await send(s, (await mine(s))[1]), 20, 'revision_required'));
  const a = ok(await s.get(`/student/progress?programId=${programId}`));
  expect(a.programs[0]).toMatchObject({ totalDays: 4, unlockedDays: 2, approved: 1, revisionRequired: 1, overdue: 0, locked: 2, completionPercent: 25 });
  expect(a.summary).toMatchObject({ completed: 1, revision: 1, averageScore: 90, bestScore: 90 }); // the 20% attempt was sent back
  expect(a.streak).toEqual({ current: 2, longest: 2 });
  expect(a.improvement.map((x) => [x.score, x.decision])).toEqual([[90, 'approved'], [20, 'revision_required']]);
  expect(a.weekly).toEqual([{ week: '2027-01-04', averageScore: 90, count: 1 }]);
  expect(a.recentFeedback[0]).toMatchObject({ dayNumber: 2, decision: 'revision_required', improve: 'Shorter sentences' });
  expect(ok(await admin.get(`/admin/users/${s.id}/analytics?programId=${programId}`)).summary).toEqual(a.summary);
  const other = await student();
  expect(ok(await other.get('/student/progress')).summary.total).toBe(0);
  expect((await other.get(`/admin/users/${s.id}/analytics`)).status).toBe(403);
});
test('streaks', () => {
  expect(streakOf([], false, '2027-01-06')).toEqual({ current: 0, longest: 0 });
  expect(streakOf(['2027-01-04', '2027-01-05'], false, '2027-01-06')).toEqual({ current: 2, longest: 2 }); // today is still open
  expect(streakOf(['2027-01-01', '2027-01-02', '2027-01-03', '2027-01-05'], false, '2027-01-07')).toEqual({ current: 0, longest: 3 });
  expect(streakOf(['2027-01-08', '2027-01-11'], true, '2027-01-11')).toEqual({ current: 2, longest: 2 }); // Friday, Monday
});
test('dashboard figures: opened today, at risk with reasons, completed, storage', async () => {
  const { programId } = await program(5);
  let s = await student(programId); const good = await student(programId);
  const at = async () => ok(await admin.get(`/admin/dashboard?programId=${programId}`));
  expect((await at()).stats).toMatchObject({ unlockedToday: 2, studentsAtRisk: 0, completedStudents: 0 });
  go('2027-01-08T09:00:00+05:30'); s = await again(s); await tick();
  const g = await login(good.email); Object.assign(g, { id: good.id });
  for (const row of await mine(g)) ok(await review(await send(g, row), 80));
  const d = await at();
  expect(d.stats).toMatchObject({ unlockedToday: 2, studentsAtRisk: 1, completedStudents: 1, averageScore: 80, storageBytes: expect.any(Number) });
  expect(d.atRisk).toEqual([{ userId: s.id, name: expect.any(String), reasons: ['4 tasks are overdue', 'No submission for 4 days'] }]);
  expect(d.weeklyActivity.at(-1)).toEqual({ week: '2027-01-04', submitted: 5, approved: 5 });
  expect((await g.get('/admin/dashboard')).status).toBe(403);
});

// ---- module 4 ----
test('review page: tabs, filters, versions and an unchangeable history', async () => {
  const { programId, phases, tasks } = await program(3);
  const s = await student(programId, { unlockMode: 'all' });
  const [r1, r2, r3] = await mine(s);
  const f = `programId=${programId}`;
  const one = await send(s, r1); const two = await send(s, r2);
  const view = async (v, extra = '') => ok(await admin.get(`/admin/submissions?${f}&view=${v}${extra}`)).items.map((x) => x.id);
  expect(await view('pending')).toEqual([one, two]); // the longest wait first
  expect(await view('pending', '&pageSize=1')).toEqual([one]);
  expect(await view('pending', '&pageSize=1&page=2')).toEqual([two]);
  ok(await review(one, 40, 'revision_required')); ok(await review(two, 90));
  expect(await view('revision')).toEqual([one]);
  const newer = await send(s, r1);
  expect(await view('revision')).toEqual([]); // the replaced version is history now
  expect(await view('pending')).toEqual([newer]);
  expect(await view('approved')).toEqual([two]);
  expect(await view('approved', `&phaseId=${phases[0]}`)).toEqual([]);
  expect(await view('pending', `&dayId=${tasks[0].day.id}&userId=${s.id}`)).toEqual([newer]);
  expect(await view('pending', '&from=2027-01-05')).toEqual([]);
  go('2027-01-05T09:00:00+05:30'); await again(); await tick();
  expect(ok(await admin.get(`/admin/review-summary?${f}`))).toEqual({ pending: 1, revision: 0, approved: 1, overdue: 1 });
  expect(ok(await admin.get(`/admin/assignments?${f}&status=overdue`)).items.map((x) => x.id)).toEqual([r3.id]);

  const old = ok(await admin.get(`/admin/submissions/${one}`));
  expect(old).toMatchObject({ status: 'revision_required', evaluation: { totalMarks: 40 } });
  expect(old.history.map((h) => h.id)).toEqual([newer, one]);
  expect((await review(one, 90)).status).toBe(409); // a finished evaluation cannot be overwritten
  const e = old.evaluation;
  ok(await admin.post(`/admin/submissions/${one}/evaluation/amend`, { scores: e.scores.map((x) => ({ scoreId: x.id, marks: 25 })), feedback: { didWell: 'Better' }, reason: 'Counted wrong' }));
  expect((await Evaluation.findAll({ where: { submissionId: one }, order: ['version'] })).map((x) => [x.version, Number(x.totalMarks), x.isCurrent])).toEqual([[1, 40, false], [2, 50, true]]);
  const log = ok(await admin.get(`/admin/submissions/${newer}/log`));
  expect(log[0]).toMatchObject({ attempt: 1, action: 'evaluation.marks_changed', before: 40, after: 50, reason: 'Counted wrong' });
  expect(new Set(log.map((x) => x.attempt))).toEqual(new Set([1, 2]));
  for (const url of ['review-summary', `submissions/${one}/log`]) expect((await (await login(s.email)).get(`/admin/${url}`)).status).toBe(403);
});

// ---- module 5 ----
test('weekly report: Monday to Sunday in India, right figures, stored once, private, PDF and CSV', async () => {
  const { programId } = await program(12);
  let s = await student(programId, { startDate: '2027-01-04' });
  const plan = { userId: s.id, programId };
  expect(await ensureWeeklyReport(plan)).toBe(null); // nothing had opened last week
  ok(await review(await send(s, (await mine(s))[0]), [20, 40]));
  go('2027-01-05T09:00:00+05:30'); s = await again(s); await tick();
  ok(await review(await send(s, (await mine(s))[1]), 30, 'revision_required', { didWell: '=Good start', areasForImprovement: 'व्याकरण पर ध्यान दें', nextAttemptInstructions: 'Record it again' }));
  go('2027-01-10T23:59:00+05:30'); expect(lastWeek().start.toISODate()).toBe('2026-12-28'); // still Sunday in India
  go('2027-01-11T08:00:00+05:30'); s = await again(s); await tick();
  expect(await runJob('weekly-reports')).toMatchObject({ status: 'ok' });
  await queueWeeklyReports(); await runJob('weekly-reports');
  expect(await WeeklyReport.count({ where: plan })).toBe(1);
  expect((await notices(s.id, 'weekly_report')).length).toBe(1);
  expect(await EmailMessage.count({ where: { notificationType: 'weekly_report', recipientUserId: s.id } })).toBe(1);
  expect((await notices(admin.user.id, 'weekly_report')).length).toBe(1);
  const [{ id }] = ok(await s.get('/student/weekly-reports')).items;
  const r = ok(await s.get(`/student/weekly-reports/${id}`));
  expect(r).toMatchObject({ weekStart: '2027-01-04', weekEnd: '2027-01-10', available: 7, completed: 2, approved: 1, pending: 6, revisions: 1, overdue: 5, averageMarks: 60 });
  expect(r.improvementAreas).toContainEqual({ task: 'Day 2: Topic 2', text: 'व्याकरण पर ध्यान दें' });
  expect(r.improvementAreas).toContainEqual({ task: null, text: 'Grammar: average 35% this week' });
  expect(r.recommendedPractice[0]).toBe('Day 2: Topic 2: Record it again');
  const other = await student();
  expect((await other.get(`/student/weekly-reports/${id}`)).status).toBe(404);
  expect(ok(await other.get(`/student/weekly-reports?userId=${s.id}`)).total).toBe(0);
  const text = (await s.get(`/student/weekly-reports/${id}?format=csv`)).text;
  expect(text).toContain('व्याकरण'); expect(text).toContain("'=Good start");
  const pdf = await pdfBytes(s.get(`/student/weekly-reports/${id}?format=pdf`));
  expect(pdf.body.subarray(0, 5).toString()).toBe('%PDF-');
  ok(await admin.get(`/admin/weekly-reports/${id}?format=pdf`));
  expect(await ActivityLog.count({ where: { action: 'report.exported', entityType: 'weekly_report' } })).toBe(1);
});

// ---- module 6 and 7 ----
test('final assessment and certificate: every condition is needed, and nothing is given by the calendar', async () => {
  const { programId } = await program(2);
  const s = await student(programId, { unlockMode: 'all' });
  expect(ok(await s.get('/student/assessment'))).toEqual([]);
  const created = ok(await admin.post(`/admin/programs/${programId}/assessment`), 201);
  expect(created.parts.length).toBe(8);
  expect((await admin.post(`/admin/programs/${programId}/assessment`)).status).toBe(409);
  // The training itself is unchanged.
  expect(ok(await admin.get(`/admin/programs/${programId}`)).phases.flatMap((p) => p.days).length).toBe(2);
  expect(ok(await admin.get(`/admin/programs/${programId}/readiness`)).durationDays).toBe(2);
  expect(ok(await s.get('/student/programs')).find((p) => p.programId === programId).progress.totalDays).toBe(2);
  const completion = async () => ok(await admin.get(`/admin/users/${s.id}/programs/${programId}/completion`));
  const issue = () => admin.post('/admin/certificates', { userId: s.id, programId });

  // The last day is open, but that alone gives nothing.
  await tick();
  expect((await mine(s, 'assessment')).length).toBe(0);
  expect(await completion()).toMatchObject({ ready: false, finalScore: null, opened: false });
  expect((await issue()).status).toBe(409);
  const [d1, d2] = await mine(s);
  ok(await review(await send(s, d1), 80));
  expect((await mine(s, 'assessment')).length).toBe(0);
  ok(await review(await send(s, d2), 70));
  const parts = await mine(s, 'assessment');
  expect(parts.length).toBe(8);
  await Promise.all([openAssessments(), tick()]);
  expect((await mine(s, 'assessment')).length).toBe(8);
  expect((await notices(s.id, 'final_assessment')).length).toBe(1);
  expect(await EmailMessage.count({ where: { notificationType: 'final_assessment_available', recipientUserId: s.id } })).toBe(1);
  expect((await trainingTotals({ userId: s.id }))[0]).toMatchObject({ total: 2, approved: 2 });

  for (const row of parts.slice(0, 7)) ok(await review(await send(s, row), 80));
  expect(await completion()).toMatchObject({ ready: false, checks: expect.arrayContaining([expect.objectContaining({ key: 'assessments', ok: false, detail: '7 of 8' })]) });
  const last = await send(s, parts[7]);
  expect((await completion()).checks.find((c) => c.key === 'reviews')).toMatchObject({ ok: false });
  expect((await issue()).status).toBe(409);
  const low = await review(last, 40);
  expect(low.status).toBe(409); // below the passing marks nothing can be approved
  expect(low.body.error.code).toBe('BELOW_PASSING_MARKS');
  ok(await review(last, 40, 'revision_required'));
  expect((await completion()).checks.filter((c) => !c.ok).map((c) => c.key)).toEqual(['assessments', 'revisions']);
  const retry = await send(s, parts[7]);
  ok(await review(retry, 90));
  expect((await Submission.findAll({ where: { assignmentUserId: parts[7].id }, order: ['submissionNumber'] })).map((x) => x.status)).toEqual(['revision_required', 'approved']);

  // Training 75, assessment (7 x 80 + 90) / 8 = 81.25, half each.
  const c = await completion();
  expect(c).toMatchObject({ ready: true, trainingAverage: 75, assessmentAverage: 81.25, finalScore: 78.13, completionDate: '2027-01-04', certificate: null });
  expect((await notices(admin.user.id, 'certificate_ready')).length).toBe(1);
  expect(await Certificate.count({ where: { userId: s.id } })).toBe(0); // it waits for the administrator
  expect((await s.post('/admin/certificates', { userId: s.id, programId })).status).toBe(403);

  // A stricter rule counts at once.
  const rules = { opensWhen: 'all_approved', minTrainingAverage: 76, minAssessmentAverage: 60, assessmentWeight: 50, signatoryName: 'Head Trainer' };
  ok(await admin.put(`/admin/programs/${programId}/completion-rules`, rules));
  expect((await issue()).body.error.code).toBe('NOT_ELIGIBLE');
  ok(await admin.put(`/admin/programs/${programId}/completion-rules`, { ...rules, minTrainingAverage: 0 }));

  const both = await Promise.all([issue(), issue()]);
  expect(both.map((r) => r.status).sort()).toEqual([201, 409]); // two clicks, one certificate
  const cert = both.find((r) => r.status === 201).body;
  expect(cert).toMatchObject({ finalScore: 78.13, signatoryName: 'Head Trainer', startDate: '2027-01-04', completionDate: '2027-01-04' });
  expect(cert.number).toMatch(/^PML-2027-[A-HJKMNP-Z2-9]{10}$/);
  expect((await notices(s.id, 'certificate')).length).toBe(1);

  // Download: only the owner and the administrator.
  const pdf = await pdfBytes(s.get(`/student/certificates/${cert.id}/pdf`));
  expect(pdf.headers['content-disposition']).toContain(`${cert.number}.pdf`);
  expect(pdf.body.subarray(0, 5).toString()).toBe('%PDF-');
  const other = await student();
  expect((await other.get(`/student/certificates/${cert.id}/pdf`)).status).toBe(404);
  expect(ok(await other.get('/student/certificates'))).toEqual([]);
  expect((await other.get('/admin/certificates')).status).toBe(403);
  ok(await admin.get(`/admin/certificates/${cert.id}/pdf`));

  // Public check without an account.
  const check = (n) => request(app).get(`/api/certificates/${n}`);
  const shown = await check(cert.number.toLowerCase());
  expect(shown.body).toEqual({ number: cert.number, status: 'valid', studentName: expect.any(String), programTitle: expect.any(String), startDate: '2027-01-04', completionDate: '2027-01-04', issuedBy: 'PMLaunch' });
  expect(JSON.stringify(shown.body)).not.toMatch(/@|score|78\.13|userId/i);
  expect((await check('PML-2027-AAAAAAAAAA')).status).toBe(404);
  expect((await check("x' OR 1=1")).status).toBe(422);
  ok(await admin.post(`/admin/certificates/${cert.id}/revoke`, { reason: 'Name was wrong' }));
  expect((await check(cert.number)).body).toEqual({ number: cert.number, status: 'withdrawn' });
  expect((await s.get(`/student/certificates/${cert.id}/pdf`)).status).toBe(404);
  ok(await issue(), 201); // a corrected one can be issued
  expect(await ActivityLog.count({ where: { entityType: 'certificate' } })).toBe(3);
}, 60_000);
test('assessment rules: optional parts, own passing marks, opening at the last day, editing the text', async () => {
  const { programId } = await program(1);
  const overview = ok(await admin.post(`/admin/programs/${programId}/assessment`), 201);
  for (const p of overview.parts.slice(1)) ok(await admin.put(`/admin/assessment-parts/${p.taskId}`, { isMandatory: false, passingMarks: 60 }));
  ok(await admin.put(`/admin/assessment-parts/${overview.parts[0].taskId}`, { isMandatory: true, passingMarks: 85 }));
  expect((await admin.put(`/admin/assessment-parts/${overview.parts[0].taskId}`, { isMandatory: true, passingMarks: 101 })).status).toBe(422);
  ok(await admin.put(`/admin/programs/${programId}/completion-rules`, { opensWhen: 'all_open', minTrainingAverage: 0, minAssessmentAverage: 0, assessmentWeight: 100, signatoryName: '' }));
  const s = await student(programId);
  const parts = await mine(s, 'assessment');
  expect(parts.length).toBe(8); // day 1 of 1 is open, not yet approved
  expect((await review(await send(s, parts[0]), 80)).status).toBe(409);
  const [open] = await Submission.findAll({ where: { assignmentUserId: parts[0].id } });
  ok(await review(open.id, 90));
  ok(await review(await send(s, (await mine(s))[0]), 70));
  expect(ok(await admin.get(`/admin/users/${s.id}/programs/${programId}/completion`))).toMatchObject({ ready: true, finalScore: 90 });
  const waiting = await send(s, parts[1]); // an optional part that was sent in must be reviewed first
  expect((await admin.post('/admin/certificates', { userId: s.id, programId })).status).toBe(409);
  ok(await review(waiting, 30, 'revision_required'));
  expect((await admin.post('/admin/certificates', { userId: s.id, programId })).status).toBe(409);

  const t = ok(await admin.get(`/admin/tasks/${overview.parts[1].taskId}`));
  expect(t.day).toMatchObject({ kind: 'assessment', dayNumber: null });
  const body = { ...t, title: 'Theory test', links: [] };
  expect(ok(await admin.put(`/admin/tasks/${t.id}`, body)).title).toBe('Theory test');
  expect((await admin.put(`/admin/tasks/${t.id}`, { ...body, passingMarks: null })).status).toBe(422);
  const training = await Day.findOne({ where: { programId, kind: 'training' } });
  expect((await admin.put(`/admin/tasks/${t.id}`, { ...body, trainingDayId: training.id })).status).toBe(409);
  expect((await admin.post('/admin/assignments', { taskId: t.id, userIds: [s.id] })).status).toBe(409);
  expect(ok(await admin.get(`/admin/tasks?programId=${programId}`)).total).toBe(1);
  expect(ok(await admin.post(`/admin/days/${training.id}/duplicate`, {}), 201).dayNumber).toBe(2);
});
test('certificate PDF accepts long and Hindi names', async () => {
  const { PassThrough } = await import('node:stream');
  for (const studentName of ['आशा वर्मा', 'A'.repeat(120), "Zoë D'Souza"]) {
    const out = new PassThrough(); const parts = [];
    out.on('data', (d) => parts.push(d));
    const done = new Promise((r) => { out.on('end', r); });
    certificatePdf({ certificateNumber: 'PML-2027-ABCDEFGHJK', studentName, programTitle: 'IT Project Manager Training – 90 Days', startDate: '2027-01-04', completionDate: '2027-04-10', finalScore: '82.50', signatoryName: 'Head Trainer' }, out);
    await done;
    const text = Buffer.concat(parts).toString('latin1');
    expect(text.match(/\/Type \/Page\b/g).length).toBe(1);
  }
  expect(DateTime.fromISO('2027-04-10').isValid).toBe(true);
});
