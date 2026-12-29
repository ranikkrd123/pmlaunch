// The e-mail system, scenarios 1-20. Real database and API; the mail server is replaced, so real delivery is tested separately
// (docs/EMAIL_DELIVERY_TEST_REPORT.md). The last tests talk to a small SMTP server over a socket.
import net from 'node:net';
import nodemailer from 'nodemailer';
import request from 'supertest';
import { ActivityLog, AssignmentUser, AuthSession, EmailMessage, JobRun, PasswordToken, User } from '../src/models/index.js';
import { queueDailyTasks, queueReminders, queueWeeklyReports, reportBackup, checkStorage, runJob, checkSmtp } from '../src/services/email/jobs.js';
import { MAX_ATTEMPTS, processQueue, queueEmail } from '../src/services/email/queue.js';
import { LOGO } from '../src/services/email/layout.js';
import { TYPES, preview } from '../src/services/email/templates.js';
import { setTransport } from '../src/services/email/transport.js';
import { tick } from '../src/services/schedule.js';
import { PASSWORD, app, createAdmin, createStudent, login, ok, scoresOf, taskInput } from './helpers.js';

const go = (iso) => vi.setSystemTime(new Date(iso)); // Indian time
let outbox = [];
let failWith = null;
const stub = { sendMail: async (m) => { if (failWith) throw failWith; outbox.push(m); return { accepted: [m.to], response: '250 2.0.0 Ok: queued' }; }, verify: async () => { if (failWith) throw failWith; return true; } };
const smtpError = (code, response, responseCode) => Object.assign(new Error(response), { code, response, responseCode });

let admin; let adminEmail; let programId; let tasks;
const real = async (user) => { // the queue refuses reserved test addresses, so these tests use an ordinary-looking one
  const email = user.email.replace('@test.local', '@pmlaunch-tests.in');
  await User.update({ email }, { where: { id: user.id } });
  return email;
};
const refresh = async (student) => { admin = await login(adminEmail); return student && login(student.email); };
async function newStudent({ assign = true, startDate = '2027-01-04', unlockTime = '00:00' } = {}) {
  const s = await createStudent(admin);
  s.id = s.user.id;
  s.email = await real(s.user);
  if (assign) ok(await admin.post(`/admin/programs/${programId}/assign`, { userId: s.id, startDate, unlockTime }), 201);
  return s;
}
const rows = (where) => EmailMessage.findAll({ where, order: ['id'] });
const of = (student, notificationType) => rows({ recipientUserId: student.id, notificationType });
const toAdmin = (notificationType) => rows({ recipientUserId: admin.user.id, notificationType });
const rowOf = (student, n) => AssignmentUser.findOne({ where: { userId: student.id, taskId: tasks[n - 1].id } });
const send = async () => { outbox = []; const r = await processQueue(); return { ...r, mails: outbox }; };
async function submit(client, student, n) {
  const row = await rowOf(student, n);
  return ok(await client.post(`/student/tasks/${row.id}/submit`, { answers: tasks[n - 1].questions.map((q) => ({ questionId: q.id, answerText: 'My answer' })) }), 201).submissionId;
}
async function decide(submissionId, decision, marks = 16, feedback = { didWell: 'Clear <b>voice</b>', nextAttemptInstructions: 'Name four people' }) {
  const view = ok(await admin.get(`/admin/submissions/${submissionId}`));
  return ok(await admin.put(`/admin/submissions/${submissionId}/evaluation`, { scores: scoresOf(view, marks), feedback, decision, ...(decision === 'revision_required' && { revisionDueAt: '2027-01-08T18:00:00+05:30' }) }));
}
const tokenIn = (mail) => /reset-password\?token=([\w-]+)/.exec(mail.text)[1];
const post = (url, body) => request(app).post(`/api/auth/${url}`).send(body);
const forgot = (email) => post('forgot-password', { email });

beforeAll(async () => {
  vi.useFakeTimers({ toFake: ['Date'], now: new Date('2027-01-04T10:00:00+05:30') });
  setTransport(stub);
  admin = await createAdmin();
  adminEmail = await real(admin.user);
  // A small program: three days in two phases.
  programId = ok(await admin.post('/admin/programs', { title: 'Short Program', durationDays: 3, status: 'published' }), 201).id;
  const phases = [];
  for (const title of ['Phase One', 'Phase Two']) phases.push(ok(await admin.post('/admin/phases', { programId, title }), 201).id);
  tasks = [];
  for (const n of [1, 2, 3]) {
    const day = ok(await admin.post('/admin/days', { programId, phaseId: phases[n < 3 ? 0 : 1], dayNumber: n, title: `Day ${n}`, status: 'published' }), 201);
    tasks.push(ok(await admin.post('/admin/tasks', taskInput(day.id, {
      title: `Task ${n}`, submissionType: 'written', learningObjectives: `Objective ${n}`, explanation: 'x', examples: 'x', activity: 'x', assignment: 'x', expectedSubmission: 'x', passingMarks: 50, estimatedMinutes: 30,
    })), 201));
  }
  ok(await admin.put(`/admin/programs/${programId}`, { title: 'Short Program', durationDays: 3, status: 'published' }));
});
beforeEach(async () => { failWith = null; outbox = []; go('2027-01-04T10:00:00+05:30'); await refresh(); await EmailMessage.destroy({ where: {} }); });
afterAll(() => { setTransport(null); vi.useRealTimers(); });

test('1. a new student gets a welcome message with a link to set a password, never a password', async () => {
  const s = await newStudent({ assign: false });
  const { mails } = await send();
  const mail = mails.find((m) => m.to === s.email);
  expect(mail).toMatchObject({ subject: 'Welcome to PMLaunch' });
  expect(mail.text).toContain('https://app.test/login');
  for (const body of [mail.text, mail.html]) expect(body).not.toContain(PASSWORD);
  expect(mails.find((m) => m.to === adminEmail).subject).toBe('A student account was created');
  // The stored copy has no secret, and the token table has only the hash.
  const token = tokenIn(mail);
  expect(JSON.stringify(await rows({}))).not.toContain(token);
  expect(JSON.stringify(await PasswordToken.findAll({ raw: true }))).not.toContain(token);
  // The setup link lasts 72 hours and works once.
  go('2027-01-06T10:00:00+05:30');
  expect(ok(await post('reset-password/check', { token })).purpose).toBe('setup');
  ok(await post('reset-password', { token, newPassword: 'MyOwn1pass' }));
  await login(s.email, 'MyOwn1pass');
});

test('2. assigning the program tells the student and the administrator, once', async () => {
  const s = await newStudent();
  ok(await admin.post(`/admin/programs/${programId}/assign`, { userId: s.id }));
  const [mail, second] = await of(s, 'program_assigned');
  expect(second).toBeUndefined();
  expect(mail.data).toMatchObject({ programTitle: 'Short Program', startDate: '2027-01-04', durationDays: 3, firstTaskAt: '2027-01-03T18:30:00.000Z' });
  expect((await toAdmin('admin_program_assigned')).length).toBe(1);
  expect((await send()).mails.find((m) => m.subject === 'Your training program is ready').text).toContain('One new task opens each day');
});

test('3. the daily message goes out when the task is open and the chosen time has come', async () => {
  const s = await newStudent({ startDate: '2027-01-05' });
  await queueDailyTasks();
  expect(await of(s, 'task_unlocked')).toEqual([]); // locked until tomorrow
  go('2027-01-05T00:05:00+05:30');
  await queueDailyTasks();
  expect(await of(s, 'task_unlocked')).toEqual([]); // open, but it is the middle of the night
  go('2027-01-05T07:00:00+05:30');
  await queueDailyTasks();
  const list = await of(s, 'task_unlocked');
  expect(list.map((m) => m.subject)).toEqual(['Day 1: Task 1']);
  expect(list[0].data).toMatchObject({ dayNumber: 1, objective: 'Objective 1' });
  const mail = (await send()).mails.find((m) => m.subject === 'Day 1: Task 1');
  expect(mail.text).toContain(`https://app.test/my-tasks/${(await rowOf(s, 1)).id}`);

  await refresh();
  // A later opening hour wins over the notification time.
  const late = await newStudent({ startDate: '2027-01-05', unlockTime: '18:00' });
  await queueDailyTasks();
  expect(await of(late, 'task_unlocked')).toEqual([]);
  go('2027-01-05T18:01:00+05:30');
  await queueDailyTasks();
  expect((await of(late, 'task_unlocked')).length).toBe(1);
});

test('3b. old openings are not announced later, and paused programs stay silent', async () => {
  const s = await newStudent({ startDate: '2027-01-02' }); // days 1-3 are open already
  await queueDailyTasks();
  expect((await of(s, 'task_unlocked')).map((m) => m.data.dayNumber)).toEqual([3]);
  const paused = await newStudent();
  ok(await admin.post(`/admin/users/${paused.id}/programs/${programId}/pause`, { reason: 'Holiday' }));
  await queueDailyTasks();
  await queueReminders(new Date('2027-01-04T19:00:00+05:30'));
  expect(await of(paused, 'task_unlocked')).toEqual([]);
  expect(await of(paused, 'deadline_reminder')).toEqual([]);
  expect((await of(paused, 'program_status')).map((m) => m.subject)).toEqual(['Your training is paused']);
});

test('4-7. submission, approval and revision', async () => {
  const s = await newStudent({ startDate: '2027-01-02' });
  const client = await refresh(s);
  const first = await submit(client, s, 1);
  expect((await of(s, 'submission_received'))[0].data).toMatchObject({ dayNumber: 1, submissionNumber: 1, isLate: true });
  expect((await toAdmin('admin_task_submitted')).length).toBe(1);

  await decide(first, 'approved');
  const approved = (await send()).mails.find((m) => m.subject === 'Day 1 is approved');
  expect(approved.text).toContain('80 out of 100');
  expect(approved.text).toContain('1 of 3 days approved');
  expect(approved.html).toContain('Clear &lt;b&gt;voice&lt;/b&gt;'); // feedback cannot inject markup

  const second = await submit(client, s, 2);
  await decide(second, 'revision_required', 8);
  const revision = (await send()).mails.find((m) => m.subject === 'Day 2: please send a new version');
  expect(revision.text).toContain('Name four people');
  expect(revision.text).toContain('8 January 2027, 6:00 PM (IST)');

  await submit(client, s, 2);
  expect((await toAdmin('admin_task_resubmitted')).length).toBe(1);
});

test('8-9. reminders come once per stage and only for open work', async () => {
  const s = await newStudent(); // day 1 is due today 23:59
  const stages = async () => (await of(s, 'deadline_reminder')).map((m) => `${m.data.dayNumber}:${m.data.stage}`);
  await queueReminders();
  expect(await stages()).toEqual([]); // opened today, so "due soon" would repeat the daily message
  go('2027-01-04T18:05:00+05:30');
  await queueReminders(); await queueReminders();
  expect(await stages()).toEqual(['1:today']);
  go('2027-01-05T00:10:00+05:30');
  await tick(); await queueReminders();
  expect((await rowOf(s, 1)).status).toBe('overdue');
  expect((await toAdmin('admin_task_overdue')).find((m) => m.data.studentId === s.id).data.items).toEqual(['Day 1: Task 1']);
  expect(await stages()).toEqual(['1:today']); // not at midnight
  go('2027-01-05T10:05:00+05:30');
  await queueReminders(); await queueReminders();
  expect(await stages()).toEqual(['1:today', '1:overdue']);

  // A longer deadline gets the 24-hour reminder, and a moved deadline is announced again.
  await AssignmentUser.update({ dueAt: new Date('2027-01-07T12:00:00+05:30') }, { where: { id: (await rowOf(s, 2)).id } });
  go('2027-01-06T12:30:00+05:30');
  await queueReminders(); await queueReminders();
  expect(await stages()).toContain('2:before');
  // No reminder for submitted work or without a deadline.
  await EmailMessage.destroy({ where: {} });
  await AssignmentUser.update({ status: 'submitted' }, { where: { id: (await rowOf(s, 2)).id } });
  await AssignmentUser.update({ dueAt: null }, { where: { id: (await rowOf(s, 3)).id } });
  go('2027-01-06T19:00:00+05:30');
  await queueReminders();
  expect(await stages()).toEqual([]);
});

test('8b. a reminder that is no longer true is cancelled instead of sent', async () => {
  const s = await newStudent();
  go('2027-01-04T18:05:00+05:30');
  await queueReminders();
  await submit(await refresh(s), s, 1);
  const { mails } = await send();
  expect(mails.some((m) => m.to === s.email && /due today/.test(m.subject))).toBe(false);
  expect((await of(s, 'deadline_reminder'))[0]).toMatchObject({ deliveryStatus: 'CANCELLED', lastError: 'The task is no longer open.' });
});

test('10. one weekly report per week, with figures that match the program', async () => {
  const s = await newStudent({ startDate: '2027-01-02' });
  await decide(await submit(await refresh(s), s, 1), 'approved');
  await queueWeeklyReports(); await queueWeeklyReports();
  const [report, second] = await of(s, 'weekly_report');
  expect(second).toBeUndefined();
  expect(report.data).toMatchObject({ assigned: 3, unlocked: 3, submitted: 1, approved: 1, completionPercent: 33.3, week: { opened: 3, submitted: 1, approved: 1, averageScore: 80 } });
  go('2027-01-11T08:00:00+05:30');
  await queueWeeklyReports();
  expect((await of(s, 'weekly_report')).length).toBe(2);
});

test('11-12. phase and program completion', async () => {
  const s = await newStudent({ startDate: '2027-01-02' });
  const client = await refresh(s);
  await decide(await submit(client, s, 1), 'approved', 14);
  expect(await of(s, 'phase_completed')).toEqual([]);
  await decide(await submit(client, s, 2), 'approved', 18);
  expect((await of(s, 'phase_completed'))[0].data).toMatchObject({ phaseTitle: 'Phase One', completedTasks: 2, averageScore: 80, bestScore: 90, nextPhase: 'Phase Two' });
  expect(await of(s, 'program_completed')).toEqual([]);
  await decide(await submit(client, s, 3), 'approved', 16);
  expect((await of(s, 'phase_completed')).length).toBe(2);
  expect((await of(s, 'program_completed'))[0].data).toMatchObject({ completedTasks: 3, averageScore: 80 });
  expect((await toAdmin('admin_program_completed')).length).toBe(1);
});

test('13-15. forgotten password: same answer for everyone, 30 minutes, one use, all sessions end', async () => {
  const s = await newStudent({ assign: false });
  const session = await login(s.email);
  await EmailMessage.destroy({ where: {} });
  const known = await forgot(s.email); const unknown = await forgot('nobody@pmlaunch-tests.in');
  expect([known.status, known.body]).toEqual([200, unknown.body]);
  expect((await rows({})).length).toBe(1);

  const token = tokenIn((await send()).mails[0]);
  expect(token.length).toBeGreaterThanOrEqual(43);
  expect(JSON.stringify([await rows({}), await PasswordToken.findAll(), await ActivityLog.findAll()])).not.toContain(token);
  expect((await post('reset-password', { token, newPassword: 'short' })).status).toBe(422);
  ok(await post('reset-password', { token, newPassword: 'Brand9new' }));
  expect((await post('reset-password', { token, newPassword: 'Again9new' })).status).toBe(422); // 15: reused
  expect((await session.get('/profile')).status).toBe(401);
  await expect(login(s.email)).rejects.toThrow();
  await login(s.email, 'Brand9new');
  expect((await send()).mails.map((m) => m.subject)).toEqual(['Your PMLaunch password was changed']);

  await forgot(s.email); // 14: expired
  const old = tokenIn((await send()).mails[0]);
  go('2027-01-04T10:31:00+05:30');
  expect((await post('reset-password/check', { token: old })).status).toBe(422);
  expect((await post('reset-password', { token: old, newPassword: 'Again9new' })).status).toBe(422);
});
test('a new link replaces the old one, inactive accounts get none, and requests are limited per account', async () => {
  const s = await newStudent({ assign: false });
  await EmailMessage.destroy({ where: {} });
  await forgot(s.email); const one = tokenIn((await send()).mails[0]);
  await forgot(s.email); const two = tokenIn((await send()).mails[0]);
  expect((await post('reset-password/check', { token: one })).status).toBe(422);
  ok(await post('reset-password/check', { token: two }));
  await forgot(s.email); await forgot(s.email);
  expect((await of(s, 'password_reset')).length).toBe(3);
  await forgot(s.email);
  expect((await forgot(s.email)).status).toBe(429);
  await User.update({ status: 'inactive' }, { where: { id: s.id } });
  expect((await post('reset-password', { token: two, newPassword: 'Again9new' })).status).toBe(422);
  expect(await AuthSession.count({ where: { userId: s.id, revokedAt: null } })).toBe(1); // nothing was changed
});
test('a welcome message that is sent later does not end a reset link', async () => {
  const s = await newStudent({ assign: false });
  await forgot(s.email);
  const { mails } = await send();
  const own = mails.filter((m) => m.to === s.email);
  expect(own.map((m) => m.subject)).toEqual(['Reset your PMLaunch password', 'Welcome to PMLaunch']);
  for (const m of own) ok(await post('reset-password/check', { token: tokenIn(m) }));
});
test('the server log says why a reset email was not sent, without the address or the link', async () => {
  const s = await newStudent({ assign: false });
  await EmailMessage.destroy({ where: {} });
  const lines = [];
  const spies = ['log', 'warn', 'error'].map((k) => vi.spyOn(console, k).mockImplementation((...a) => lines.push(a.join(' '))));
  try {
    await forgot('nobody@pmlaunch-tests.in');
    await forgot(s.email);
    failWith = smtpError('EAUTH', `535 5.7.8 Error: authentication failed for ${s.email}`, 535);
    await send();
    failWith = null;
    go('2027-01-04T10:06:00+05:30');
    const { mails } = await send();
    const text = lines.join('\n');
    expect(text).toMatch(/no active account uses the address/);
    expect(text).toMatch(/\(password_reset\) failed, next try in 5 minutes: The mail server refused the login/);
    expect(text).toMatch(/\(password_reset\) accepted by the mail server/);
    expect(text).not.toContain('@pmlaunch-tests.in');
    expect(text).not.toContain(tokenIn(mails[0]));
  } finally { spies.forEach((x) => x.mockRestore()); }
});
test('two uses of one link at the same moment: only one succeeds', async () => {
  const s = await newStudent({ assign: false });
  await forgot(s.email);
  const token = tokenIn((await send()).mails.find((m) => /Reset/.test(m.subject)));
  const codes = (await Promise.all(['Aaaaaaa1', 'Bbbbbbb2'].map((newPassword) => post('reset-password', { token, newPassword })))).map((x) => x.status);
  expect(codes.sort()).toEqual([200, 422]);
});

const target = { id: null, email: 'person@pmlaunch-tests.in' };
test('16-17. a failure is recorded, retried with growing pauses, and sent once', async () => {
  await queueEmail('test', target, { requestedAt: new Date() }, { key: 'fail' });
  failWith = smtpError('EMESSAGE', '451 4.3.0 Temporary problem', 451);
  expect(await send()).toMatchObject({ retry: 1, sent: 0 });
  let [m] = await rows({});
  expect(m).toMatchObject({ deliveryStatus: 'RETRY_SCHEDULED', attempts: 1 });
  expect(m.lastError).toMatch(/try again later/);
  failWith = null;
  expect((await send()).sent).toBe(0); // too early
  go('2027-01-04T10:06:00+05:30');
  expect((await send()).mails.length).toBe(1);
  expect((await send()).mails.length).toBe(0);
  [m] = await rows({});
  expect(m).toMatchObject({ deliveryStatus: 'SENT', attempts: 2, lastError: null });
});
test('16b. rejected addresses fail at once, retries end, and an administrator can start again', async () => {
  await queueEmail('test', target, { requestedAt: new Date() }, { key: 'reject' });
  failWith = smtpError('EENVELOPE', '550 5.1.1 User unknown', 550);
  await send();
  const [m] = await rows({});
  expect(m.deliveryStatus).toBe('FAILED');
  expect((await admin.post(`/admin/email/messages/${m.id}/retry`)).status).toBe(200);
  expect((await admin.post(`/admin/email/messages/${m.id}/retry`)).status).toBe(409); // second click
  failWith = null;
  expect((await send()).sent).toBe(1);
  expect((await admin.post(`/admin/email/messages/${m.id}/retry`)).status).toBe(409); // already sent

  await m.update({ deliveryStatus: 'RETRY_SCHEDULED', attempts: MAX_ATTEMPTS - 1, nextAttemptAt: new Date() });
  failWith = smtpError('EMESSAGE', '451 later', 451);
  await send();
  expect((await m.reload()).deliveryStatus).toBe('FAILED');
});
test('16c. when the whole mailbox is blocked, the other messages keep waiting', async () => {
  for (const key of ['a', 'b', 'c']) await queueEmail('test', target, { requestedAt: new Date() }, { key });
  failWith = smtpError('EAUTH', '535 5.7.8 authentication failed', 535);
  expect(await send()).toMatchObject({ retry: 1, failed: 0 });
  expect((await rows({ deliveryStatus: 'PENDING' })).length).toBe(2);
  go('2027-01-04T10:06:00+05:30');
  failWith = smtpError('EMESSAGE', '451 4.7.1 Sender domain is newly registered: rate limited, try again later', 451);
  expect(await send()).toMatchObject({ retry: 1, failed: 0 }); // the first one is tried again, the others still wait
  expect((await rows({ deliveryStatus: 'PENDING' })).length).toBe(2);
  expect((await rows({ deliveryStatus: 'RETRY_SCHEDULED' }))[0].lastError).toMatch(/limits sending/);
});

test('18. the same job twice, or many at once, sends nothing twice', async () => {
  const s = await newStudent();
  await Promise.all([1, 2, 3].map(() => queueDailyTasks()));
  expect((await of(s, 'task_unlocked')).length).toBe(1);
  outbox = [];
  const results = await Promise.all([processQueue(), processQueue(), processQueue()]);
  expect(results.filter((r) => r.skipped).length).toBeGreaterThan(0);
  await processQueue();
  const ids = outbox.map((m) => m.messageId);
  expect(new Set(ids).size).toBe(ids.length);
  expect(outbox.filter((m) => m.subject === 'Day 1: Task 1' && m.to === s.email).length).toBe(1);
  expect((await runJob('daily-tasks')).status).toBe('ok');
  expect(await JobRun.count({ where: { job: 'daily-tasks', status: 'ok', source: 'cron' } })).toBe(1);
});
test('19. waiting messages survive a restart, also one that was interrupted while sending', async () => {
  for (const key of ['waiting', 'interrupted']) await queueEmail('test', target, { requestedAt: new Date() }, { key });
  const [, cut] = await rows({});
  await cut.update({ deliveryStatus: 'SENDING', claimToken: 'x', claimedAt: new Date(), attempts: 1 });
  expect((await send()).mails.length).toBe(1); // the interrupted one may still belong to another process
  go('2027-01-04T10:11:00+05:30');
  expect(await send()).toMatchObject({ recovered: 1, sent: 1 });
});
test('20. every template has text and mobile-ready HTML, and no private detail in the subject', async () => {
  for (const [type, t] of Object.entries(TYPES)) {
    const m = preview(type);
    expect(m.html, type).toContain('width=device-width');
    expect(m.html, type).toContain('max-width:600px');
    expect(m.text, type).toContain('PMLaunch Training');
    expect(m.text + m.html, type).not.toMatch(/undefined|\bnull\b|NaN|Invalid/);
    for (const secret of [t.sample.studentName, t.sample.fullName, t.sample.email, t.sample.totalMarks, t.sample.averageScore].filter(Boolean)) expect(m.subject, type).not.toContain(String(secret));
  }
});

test('test addresses, old messages and switched-off types are cancelled, not sent', async () => {
  await queueEmail('test', { email: 'student@example.com' }, { requestedAt: new Date() }, { key: 1 });
  await queueEmail('test', target, { requestedAt: new Date() }, { key: 2 });
  await EmailMessage.update({ expiresAt: new Date('2027-01-04T09:00:00+05:30') }, { where: { recipient: target.email } });
  expect(await send()).toMatchObject({ cancelled: 2, sent: 0 });
  const s = await newStudent({ assign: false });
  ok(await admin.put('/admin/email/settings', { disabledTypes: ['welcome', 'password_reset'] }));
  await EmailMessage.destroy({ where: {} });
  await forgot(s.email);
  expect((await of(s, 'password_reset')).length).toBe(1); // mandatory
  expect(ok(await admin.get('/admin/email/settings'))).toMatchObject({ disabledTypes: ['welcome'], dailyTaskTime: '07:00' });
  const t = await newStudent({ assign: false });
  expect(await of(t, 'welcome')).toEqual([]);
  ok(await admin.put('/admin/email/settings', { disabledTypes: [] }));
});
test('students choose optional e-mails only', async () => {
  const s = await newStudent();
  const client = await refresh(s);
  expect(ok(await client.get('/profile/email-preferences'))).toEqual({ dailyTasks: true, reminders: true, weeklyReport: true });
  ok(await client.put('/profile/email-preferences', { dailyTasks: false, reminders: false, weeklyReport: false }));
  await queueDailyTasks(); await queueReminders(new Date('2027-01-04T18:30:00+05:30')); await queueWeeklyReports();
  for (const type of ['task_unlocked', 'deadline_reminder', 'weekly_report']) expect(await of(s, type)).toEqual([]);
  await submit(client, s, 1);
  expect((await of(s, 'submission_received')).length).toBe(1);
  expect((await admin.get('/profile/email-preferences')).status).toBe(403);
});
test('the admin pages show delivery without connection details; students have no access', async () => {
  const s = await newStudent();
  const client = await refresh(s);
  for (const url of ['overview', 'messages', 'types', 'settings', 'types/welcome/preview']) expect((await client.get(`/admin/email/${url}`)).status).toBe(403);
  await send();
  const view = ok(await admin.get('/admin/email/overview'));
  expect(view.counts.all.SENT).toBeGreaterThan(0);
  expect(JSON.stringify(view)).not.toMatch(/"(host|port|pass|password|auth)"/i);
  const found = ok(await admin.get(`/admin/email/messages?type=welcome&status=SENT&q=${encodeURIComponent(s.user.fullName)}`));
  expect(found.items.map((m) => m.user.id)).toContain(s.id);
  expect(found.items[0]).not.toHaveProperty('data');
  expect(ok(await admin.post('/admin/email/test', { to: target.email })).status).toBe('SENT');
  expect(ok(await admin.post('/admin/email/check')).ok).toBe(true);
  expect((await admin.get('/admin/email/types/nope/preview')).status).toBe(404);
  const shown = ok(await admin.get('/admin/email/types/welcome/preview')).html; // a browser cannot show parts of a message
  expect(shown).toContain('src="data:image/png;base64,');
  expect(shown).not.toContain('cid:');
  expect((await admin.post('/admin/email/jobs/constructor/run')).status).toBe(404);
});
test('storage and backup problems reach the administrator', async () => {
  await reportBackup('ok');
  expect(await toAdmin('admin_backup_failed')).toEqual([]);
  await reportBackup('failed', 'Disk full'); await reportBackup('verification-failed', 'Unreadable');
  expect((await toAdmin('admin_backup_failed'))[0].data.reason).toBe('Disk full');
  expect((await toAdmin('admin_backup_verification_failed')).length).toBe(1);
  ok(await admin.put('/admin/email/settings', { storageAlertPercent: 50 }));
  const { SubmissionFile } = await import('../src/models/index.js');
  const spy = vi.spyOn(SubmissionFile, 'sum').mockResolvedValue(9 * 1024 ** 3);
  ok(await admin.put('/admin/email/settings', { storageLimitGb: 10 }));
  await checkStorage(); await checkStorage();
  spy.mockRestore();
  expect((await toAdmin('admin_storage_critical')).map((m) => m.data.usedPercent)).toEqual([90]);
});

test('a real SMTP conversation: accepted, rejected and wrong password', async () => {
  let reply = '250 2.0.0 Ok: queued as TEST'; let login235 = true; const seen = [];
  const server = net.createServer((c) => {
    let data = false; let buffer = '';
    const say = (t) => c.write(`${t}\r\n`);
    c.on('error', () => {});
    say('220 test');
    c.on('data', (chunk) => {
      buffer += chunk;
      if (data) { if (!buffer.endsWith('\r\n.\r\n')) return; seen.push(buffer); buffer = ''; data = false; say(reply); return; }
      let i;
      while ((i = buffer.indexOf('\r\n')) >= 0) {
        const line = buffer.slice(0, i); buffer = buffer.slice(i + 2);
        if (/^EHLO/i.test(line)) say('250-test\r\n250 AUTH PLAIN');
        else if (/^AUTH/i.test(line)) say(login235 ? '235 ok' : '535 5.7.8 Error: authentication failed');
        else if (/^DATA/i.test(line)) { data = true; say('354 go'); } else if (/^QUIT/i.test(line)) c.end('221 bye\r\n'); else say('250 ok');
      }
    });
  });
  await new Promise((done) => { server.listen(0, '127.0.0.1', done); });
  const connect = () => setTransport(nodemailer.createTransport({ host: '127.0.0.1', port: server.address().port, secure: false, auth: { user: 'u', pass: 'secret-pass' } }));
  connect();
  await queueEmail('test', target, { requestedAt: new Date() }, { key: 'socket-1' });
  expect(await processQueue()).toMatchObject({ sent: 1 });
  expect(seen[0]).toMatch(/Content-Type: multipart\/alternative/);
  expect((await rows({}))[0].smtpResponse).toContain('queued as TEST');
  reply = '554 5.7.1 Message refused';
  await queueEmail('test', target, { requestedAt: new Date() }, { key: 'socket-2' });
  expect(await processQueue()).toMatchObject({ failed: 1 });
  login235 = false; connect();
  const check = await checkSmtp();
  expect(check.ok).toBe(false);
  expect(check.message).toMatch(/refused the login/);
  expect(check.message).not.toContain('secret-pass');
  setTransport(stub);
  await new Promise((done) => { server.close(done); });
});

test('the logo is embedded in every message', async () => {
  const built = await nodemailer.createTransport({ streamTransport: true, buffer: true, disableFileAccess: true }).sendMail({ from: 'a@pmlaunch-tests.in', to: 'b@pmlaunch-tests.in', ...preview('welcome'), attachments: [LOGO] });
  const raw = built.message.toString();
  expect(raw).toContain('multipart/related');
  expect(raw).toMatch(/Content-ID: <logo@pmlaunch>/i);
  for (const type of Object.keys(TYPES)) expect(preview(type).html).toContain(`src="cid:${LOGO.cid}"`);
  await newStudent();
  await send();
  expect(outbox.length).toBeGreaterThan(0);
  for (const m of outbox) expect(m.attachments).toEqual([LOGO]); // nothing else is ever attached
});
