// The 90-day automatic assignment, scenarios 1-20. The clock is moved; the database, files and API are real.
import request from 'supertest';
import { syncSchedule, tick } from '../src/services/schedule.js';
import { applyCurriculum } from '../src/db/curriculum/apply.js';
import { ActivityLog, Assignment, AssignmentUser, Enrollment, EnrollmentPause, Notification, Submission, Task, sequelize } from '../src/models/index.js';
import { scheduler } from '../src/utils/dates.js';
import { app, createAdmin, createDay, createStudent, fixture, login, ok, scoresOf, taskInput, upload } from './helpers.js';

const feedback = { didWell: 'Clear voice' };
const go = (iso) => vi.setSystemTime(new Date(iso)); // times below are Indian time (+05:30)
let admin; let adminEmail; let programId;
const again = async (student) => { admin = await login(adminEmail); return student && login(student.user.email); }; // sessions expire as the clock moves
const assign = (student, body = {}) => admin.post(`/admin/programs/${programId}/assign`, { userId: student.user.id, ...body });
const schedule = async (student) => ok(await admin.get(`/admin/users/${student.user.id}/programs/${programId}/schedule`));
const day = async (student, n) => (await schedule(student)).days[n - 1];
const rowsOf = (student) => AssignmentUser.findAll({ where: { userId: student.user.id }, order: ['availableAt', 'id'], raw: true });
const plan = (student, action, body = {}) => admin.post(`/admin/users/${student.user.id}/programs/${programId}/${action}`, body);
// S3 links are absolute and signed with the moved clock, so the storage itself is checked in s3.test.js.
const opens = async (url) => (url.startsWith('http') ? 200 : (await request(app).get(url)).status);
async function submitVideo(student, id, file = 'valid.mp4') {
  ok(await upload(student, id, fixture(file), file));
  return ok(await student.post(`/student/tasks/${id}/submit`, {}), 201).submissionId;
}
async function decide(submissionId, decision, marks = 15) {
  const view = ok(await admin.get(`/admin/submissions/${submissionId}`));
  return ok(await admin.put(`/admin/submissions/${submissionId}/evaluation`, { scores: scoresOf(view, marks), feedback, decision }));
}

beforeAll(async () => {
  vi.useFakeTimers({ toFake: ['Date'], now: new Date('2027-01-04T10:00:00+05:30') });
  admin = await createAdmin();
  adminEmail = admin.user.email;
  ({ programId } = await sequelize.transaction((t) => applyCurriculum(null, admin.user.id, t)));
});
beforeEach(async () => { go('2027-01-04T10:00:00+05:30'); await again(); });
afterAll(() => vi.useRealTimers());

test('the curriculum has 90 complete, published days in nine phases, and can be applied again without changes', async () => {
  expect(ok(await admin.get(`/admin/programs/${programId}/readiness`))).toMatchObject({ ready: true, readyDays: 90, durationDays: 90, problems: [] });
  const program = ok(await admin.get(`/admin/programs/${programId}`));
  expect(program.phases.map((p) => [p.days[0].dayNumber, p.days.at(-1).dayNumber])).toEqual([[1, 20], [21, 30], [31, 40], [41, 50], [51, 60], [61, 70], [71, 78], [79, 86], [87, 90]]);
  const before = await Task.findAll({ raw: true });
  const second = await sequelize.transaction((t) => applyCurriculum(programId, admin.user.id, t));
  expect(second).toMatchObject({ created: 0, replaced: 0, filled: 0, unchanged: 90, days: 0 });
  expect(await Task.findAll({ raw: true })).toEqual(before);
});

test('S1 S2 S3: one click assigns all 90 days at once and Day 1 is open', async () => {
  const student = await createStudent(admin);
  const result = ok(await assign(student), 201);
  expect(result).toMatchObject({ alreadyAssigned: false, totalDays: 90, available: 1, locked: 89, currentDay: 1, completionPercent: 0, enrollment: { startDate: '2027-01-04', timezone: 'Asia/Kolkata', status: 'active' } });
  expect(result.nextUnlockAt).toBe('2027-01-04T18:30:00.000Z');
  const rows = await rowsOf(student);
  expect(rows).toHaveLength(90);
  expect(new Set(rows.map((r) => r.taskId)).size).toBe(90);
  // One new day on every calendar date, always at midnight in India (18:30 UTC the day before).
  rows.forEach((r, i) => expect(+r.availableAt).toBe(Date.parse('2027-01-03T18:30:00Z') + i * 86_400_000));
  expect(rows.every((r) => r.dueAt > r.availableAt)).toBe(true);
  const { items, total } = ok(await student.get('/student/tasks'));
  expect([total, items[0].task.dayNumber]).toEqual([1, 1]);
  const detail = ok(await student.get(`/student/tasks/${items[0].id}`));
  expect(detail.task).toMatchObject({ passingMarks: 50, estimatedMinutes: 165, questions: { length: 6 } });
  for (const key of ['explanation', 'examples', 'activity', 'assignment', 'videoInstructions', 'expectedSubmission']) expect(detail.task[key], key).toBeTruthy();
  expect(await Notification.count({ where: { userId: student.user.id, title: 'Training program assigned' } })).toBe(1);
  expect((await ActivityLog.findOne({ where: { action: 'program.assigned', entityId: String(student.user.id) } })).details).toMatchObject({ programId, assignments: 90 });
});

test('S4 S5 S20: locked days cannot be reached through any endpoint', async () => {
  const student = await createStudent(admin);
  ok(await assign(student), 201);
  const { assignmentId, taskId } = await day(student, 2);
  const file = ok(await admin.call('post', `/admin/tasks/${taskId}/files?fileName=a.pdf`).set('Content-Type', 'application/octet-stream').send(Buffer.from('%PDF-1.4\n%%EOF')), 201);
  const calls = [
    student.get(`/student/tasks/${assignmentId}`), student.post(`/student/tasks/${assignmentId}/start`), student.put(`/student/tasks/${assignmentId}/draft`, { studentNotes: 'x' }),
    student.post(`/student/tasks/${assignmentId}/submit`, {}), student.post('/student/uploads', { taskId: assignmentId, kind: 'video', fileName: 'a.mp4', size: 100 }),
    student.get(`/resources/${file.id}/url`),
  ];
  expect((await Promise.all(calls)).map((r) => r.status)).toEqual([404, 404, 404, 404, 404, 404]);
  for (const url of [`/admin/tasks/${taskId}`, `/admin/users/${student.user.id}/programs/${programId}/schedule`]) expect((await student.get(url)).status).toBe(403);
  expect((await student.post(`/admin/programs/${programId}/assign`, { userId: student.user.id })).status).toBe(403);
  expect((await student.put(`/admin/assignments/${assignmentId}`, { availableAt: new Date().toISOString() })).status).toBe(403);
  expect((await request(app).get(`/api/student/programs/${programId}/days/2`)).status).toBe(401);
  // The date and the title are shown; nothing else is.
  expect(ok(await student.get(`/student/programs/${programId}/days/2`))).toEqual({ dayNumber: 2, title: 'Basic Grammar', available: false, reason: 'not_yet_open', availableAt: '2027-01-04T18:30:00.000Z', timezone: 'Asia/Kolkata', tasks: [] });
  const calendar = ok(await student.get(`/student/calendar?programId=${programId}`));
  expect(calendar).toHaveLength(90);
  expect(calendar[1]).toEqual({ id: null, date: '2027-01-05', dayNumber: 2, title: 'Basic Grammar', phaseId: expect.any(Number), phaseTitle: 'English Communication', status: 'locked', dueAt: null, availableAt: '2027-01-04T18:30:00.000Z', onHold: false });
  await AssignmentUser.findByPk(assignmentId).then((r) => expect([r.status, r.startedAt]).toEqual(['assigned', null]));
});

test('S6 S17: Day 2 opens by itself at midnight in India, not at midnight UTC', async () => {
  let student = await createStudent(admin);
  ok(await assign(student), 201);
  const { assignmentId } = await day(student, 2);
  go('2027-01-04T23:59:59+05:30');
  student = await again(student);
  expect((await student.get(`/student/tasks/${assignmentId}`)).status).toBe(404);
  go('2027-01-05T00:00:00+05:30'); // 18:30 UTC on 4 January; no job has run and nobody signed in again
  expect((await student.get(`/student/tasks/${assignmentId}`)).status).toBe(200);
  expect(ok(await student.get(`/student/programs/${programId}/days/2`))).toMatchObject({ available: true, tasks: [{ id: assignmentId }] });
  // A missed day stays available weeks later.
  go('2027-02-20T12:00:00+05:30');
  await tick();
  student = await again(student);
  const first = await day(student, 1);
  expect(first.state).toBe('overdue');
  expect(ok(await student.get(`/student/tasks/${first.assignmentId}`)).canEdit).toBe(true);
  expect(ok(await student.get('/student/tasks?pageSize=100')).total).toBe(48);
});

test('S7 S8: running the start-up routine and the scheduler repeatedly changes nothing and creates no duplicates', async () => {
  const student = await createStudent(admin);
  const clicks = await Promise.all(Array.from({ length: 5 }, () => assign(student)));
  expect(clicks.map((r) => r.status).sort()).toEqual([200, 200, 200, 200, 201]);
  expect(clicks.find((r) => r.status === 200).body).toMatchObject({ alreadyAssigned: true, totalDays: 90 });
  const before = await rowsOf(student);
  const [headers, notices] = [await Assignment.count(), await Notification.count()];
  await Promise.all([syncSchedule(), tick()]);
  await syncSchedule(); await tick(); await tick();
  ok(await assign(student, { startDate: '2027-03-01' })); // a repeated request never resets the dates
  expect(await rowsOf(student)).toEqual(before);
  expect(before).toHaveLength(90);
  expect([await Assignment.count(), await Notification.count()]).toEqual([headers, notices]);
  expect(await Enrollment.count({ where: { userId: student.user.id } })).toBe(1);
});

test('S9-S13: submit, revise, resubmit, approve; only approval counts and every attempt stays readable', async () => {
  const student = await createStudent(admin);
  ok(await assign(student), 201);
  const id = (await day(student, 1)).assignmentId;
  const progress = async () => ok(await student.get(`/student/programs/${programId}/progress`));
  ok(await student.post(`/student/tasks/${id}/start`));
  expect(await progress()).toMatchObject({ inProgress: 1, available: 0, approved: 0 });
  const first = await submitVideo(student, id);
  expect(await progress()).toMatchObject({ submitted: 1, completionPercent: 0 });
  ok(await admin.post(`/admin/submissions/${first}/start-review`));
  expect(await progress()).toMatchObject({ underReview: 1, submitted: 0 });
  await decide(first, 'revision_required', 8);
  expect(await progress()).toMatchObject({ revisionRequired: 1, approved: 0, completionPercent: 0 });
  const second = await submitVideo(student, id, 'valid.mov');
  await decide(second, 'approved');
  expect(await progress()).toMatchObject({ totalDays: 90, approved: 1, locked: 89, revisionRequired: 0, completionPercent: 1.1 });
  expect(ok(await student.get('/student/calendar'))[0]).toMatchObject({ dayNumber: 1, status: 'completed', score: expect.any(Number) }); // stars on the learning path
  const admins = await schedule(student);
  expect(admins.days[0]).toMatchObject({ state: 'approved', attempts: 2, submissionId: second, score: 75 });
  const other = await createStudent(admin);
  for (const sid of [first, second]) {
    const view = ok(await student.get(`/student/submissions/${sid}`));
    expect(view.files).toHaveLength(1);
    expect(await opens(ok(await student.get(`/files/${view.files[0].id}/url`)).url)).toBe(200);
    expect(await opens(ok(await admin.get(`/files/${view.files[0].id}/url`)).url)).toBe(200);
    expect((await other.get(`/student/submissions/${sid}`)).status).toBe(404);
    expect((await other.get(`/files/${view.files[0].id}/url`)).status).toBe(404);
  }
});

test('every assigned day is in exactly one state', async () => {
  let student = await createStudent(admin);
  ok(await assign(student), 201);
  go('2027-01-10T09:00:00+05:30');
  student = await again(student);
  const { days } = await schedule(student);
  await decide(await submitVideo(student, days[0].assignmentId), 'approved');
  await submitVideo(student, days[2].assignmentId);
  ok(await student.post(`/student/tasks/${days[6].assignmentId}/start`));
  await tick();
  const p = ok(await student.get(`/student/programs/${programId}/progress`));
  expect(p).toMatchObject({ approved: 1, submitted: 1, overdue: 4, inProgress: 1, available: 0, locked: 83, unlockedDays: 7, currentDay: 7, nextUnlockAt: '2027-01-10T18:30:00.000Z' });
  expect(p.available + p.inProgress + p.submitted + p.underReview + p.approved + p.revisionRequired + p.overdue + p.locked).toBe(p.totalDays);
});

test('S14 S15: a pause keeps everything, holds new days and shifts the rest of the schedule', async () => {
  let student = await createStudent(admin);
  ok(await assign(student), 201);
  go('2027-01-06T10:00:00+05:30'); // Day 3 is open
  student = await again(student);
  const before = await schedule(student);
  const done = await submitVideo(student, before.days[0].assignmentId);
  await decide(done, 'approved');
  const paused = ok(await plan(student, 'pause', { reason: 'Exam week' }));
  expect(paused).toMatchObject({ enrollment: { status: 'paused', pauses: [{ reason: 'Exam week', resumedAt: null }] }, progress: { totalDays: 90, approved: 1, locked: 87, nextUnlockAt: null } });
  expect((await plan(student, 'pause')).status).toBe(409);

  go('2027-01-11T10:00:00+05:30'); // Day 4 to Day 8 would have opened by now
  student = await again(student);
  await syncSchedule(); await tick(); // a restart during the pause
  expect(ok(await student.get('/student/tasks')).total).toBe(3);
  expect(ok(await student.get(`/student/programs/${programId}/days/4`))).toMatchObject({ available: false, reason: 'paused', availableAt: null });
  expect((await student.get(`/student/tasks/${before.days[3].assignmentId}`)).status).toBe(404);
  expect((await student.post(`/student/tasks/${before.days[3].assignmentId}/start`)).status).toBe(404);
  expect((await day(student, 3)).state).toBe('available'); // its deadline does not run during the pause
  const third = before.days[2].assignmentId;
  const sent = await submitVideo(student, third).catch((e) => e); // Day 3 needs a video; open work can still be sent in
  expect((await Submission.findByPk(sent)).isLate).toBe(false);

  const resumed = ok(await plan(student, 'resume'));
  expect(resumed.enrollment.status).toBe('active');
  expect(resumed.days.map((d) => d.assignmentId)).toEqual(before.days.map((d) => d.assignmentId)); // same 90 rows
  expect(resumed.days.slice(0, 3).map((d) => d.date)).toEqual(['2027-01-04', '2027-01-05', '2027-01-06']);
  expect(resumed.days.slice(3, 6).map((d) => d.date)).toEqual(['2027-01-11', '2027-01-12', '2027-01-13']);
  expect(resumed.days[89].date).toBe('2027-04-07'); // originally 3 April; 7 to 10 January were skipped
  expect(resumed.days[0]).toMatchObject({ state: 'approved', score: 75, submissionId: done });
  expect(resumed.progress).toMatchObject({ approved: 1, currentDay: 4 });
  expect((await student.get(`/student/tasks/${before.days[3].assignmentId}`)).status).toBe(200);
  const stable = await rowsOf(student);
  await syncSchedule(); await tick();
  expect((await rowsOf(student)).map((r) => [r.id, +r.availableAt, +r.dueAt, r.onHold])).toEqual(stable.map((r) => [r.id, +r.availableAt, +r.dueAt, r.onHold]));
  expect(await EnrollmentPause.count({ where: { skippedFrom: '2027-01-07', skippedTo: '2027-01-10' } })).toBe(1);
  const log = await ActivityLog.findAll({ where: { action: ['program.paused', 'program.resumed'], entityId: String(student.user.id) } });
  expect(log.map((l) => [l.action, l.userId])).toEqual([['program.paused', admin.user.id], ['program.resumed', admin.user.id]]);
});

test('an open day keeps its remaining time across a pause, and pausing for a few minutes changes nothing', async () => {
  let student = await createStudent(admin);
  ok(await assign(student), 201);
  const before = await rowsOf(student);
  ok(await plan(student, 'pause')); ok(await plan(student, 'resume'));
  expect((await rowsOf(student)).map((r) => [+r.availableAt, +r.dueAt])).toEqual(before.map((r) => [+r.availableAt, +r.dueAt]));
  ok(await plan(student, 'pause'));
  go('2027-01-07T08:00:00+05:30');
  student = await again(student);
  await tick();
  expect((await day(student, 1)).state).toBe('available');
  ok(await plan(student, 'resume'));
  await tick();
  const [one, two] = (await schedule(student)).days;
  expect([one.state, one.dueAt]).toEqual(['available', '2027-01-07T18:29:59.000Z']);
  expect(two.date).toBe('2027-01-07');
});

test('S16: the admin changes one future date, extends a deadline and moves the whole plan; all of it is audited', async () => {
  let student = await createStudent(admin);
  ok(await assign(student), 201);
  const five = await day(student, 5);
  ok(await admin.put(`/admin/assignments/${five.assignmentId}`, { availableAt: '2027-01-20T09:00:00+05:30' }));
  await syncSchedule();
  expect(await day(student, 5)).toMatchObject({ date: '2027-01-20', isManual: true, dueAt: '2027-01-20T18:29:59.000Z' });
  expect((await day(student, 6)).date).toBe('2027-01-09');
  const log = await ActivityLog.findOne({ where: { action: 'assignment.rescheduled', entityId: String(five.assignmentId) } });
  expect(log).toMatchObject({ userId: admin.user.id, details: { before: { availableAt: five.availableAt }, after: { availableAt: '2027-01-20T03:30:00.000Z' } } });

  go('2027-01-08T10:00:00+05:30');
  student = await again(student);
  expect((await student.get(`/student/tasks/${five.assignmentId}`)).status).toBe(404);
  await tick();
  const one = await day(student, 1);
  expect(one.state).toBe('overdue');
  ok(await admin.put(`/admin/assignments/${one.assignmentId}`, { dueAt: '2027-01-15T18:00:00+05:30' }));
  expect((await day(student, 1)).state).toBe('available');
  expect((await admin.put(`/admin/assignments/${one.assignmentId}`, {})).status).toBe(422);

  const sent = await submitVideo(student, one.assignmentId);
  ok(await admin.put(`/admin/users/${student.user.id}/enrollments`, { programId, startDate: '2027-02-01', unlockMode: 'daily', unlockTime: '06:00' }));
  const moved = await schedule(student);
  expect(moved.days[0]).toMatchObject({ state: 'submitted', submissionId: sent, date: '2027-01-04' });
  expect(moved.days[1]).toMatchObject({ state: 'locked', availableAt: '2027-02-02T00:30:00.000Z' });
  expect(moved.days).toHaveLength(90);
  expect((await ActivityLog.findOne({ where: { action: 'program.schedule_changed', entityId: String(student.user.id) } })).details).toMatchObject({ before: { startDate: '2027-01-04' }, after: { startDate: '2027-02-01', unlockTime: '06:00' } });
});

test('S18 S19: two students keep separate schedules and progress', async () => {
  let a = await createStudent(admin); const b = await createStudent(admin);
  ok(await assign(a), 201); ok(await assign(b, { startDate: '2027-01-10' }), 201);
  expect(ok(await b.get('/student/tasks')).total).toBe(0);
  const before = await rowsOf(b);
  go('2027-01-05T10:00:00+05:30');
  a = await again(a);
  await decide(await submitVideo(a, (await day(a, 1)).assignmentId), 'approved');
  ok(await plan(a, 'pause'));
  await syncSchedule(); await tick();
  expect(await rowsOf(b)).toEqual(before);
  expect((await schedule(b)).progress).toMatchObject({ totalDays: 90, approved: 0, locked: 90, currentDay: null });
  expect((await schedule(a)).progress).toMatchObject({ approved: 1, currentDay: 2 });
  expect((await a.get(`/student/tasks/${before[0].id}`)).status).toBe(404);
});

test('a program with missing days or content cannot be assigned', async () => {
  const student = await createStudent(admin);
  const ids = await createDay(admin);
  const task = ok(await admin.post('/admin/tasks', taskInput(ids.dayId)), 201);
  const res = await admin.post(`/admin/programs/${ids.programId}/assign`, { userId: student.user.id });
  expect([res.status, res.body.error.code]).toEqual([409, 'PROGRAM_NOT_READY']);
  const check = ok(await admin.get(`/admin/programs/${ids.programId}/readiness`));
  expect([check.ready, check.readyDays, check.problems.length]).toEqual([false, 0, 90]);
  expect(check.problems[0].problem).toMatch(/explanation/);
  expect(await rowsOf(student)).toEqual([]);
  expect((await admin.post(`/admin/programs/${programId}/assign`, { userId: admin.user.id })).status).toBe(404);
  // A caller that does not know the new fields does not erase them.
  ok(await admin.put(`/admin/tasks/${task.id}`, taskInput(ids.dayId, { explanation: 'Kept', passingMarks: 60 })));
  expect(ok(await admin.put(`/admin/tasks/${task.id}`, taskInput(ids.dayId)))).toMatchObject({ explanation: 'Kept', passingMarks: 60 });
  expect((await admin.put(`/admin/tasks/${task.id}`, taskInput(ids.dayId, { passingMarks: 101 }))).body.error.fields.passingMarks).toBeTruthy();
});

test('editing a future task keeps assignments and submissions', async () => {
  const student = await createStudent(admin);
  ok(await assign(student), 201);
  const { taskId, assignmentId } = await day(student, 30);
  const t = ok(await admin.get(`/admin/tasks/${taskId}`));
  ok(await admin.put(`/admin/tasks/${taskId}`, { ...t, title: 'Edited later', links: [] }));
  expect(await day(student, 30)).toMatchObject({ assignmentId, title: 'Edited later', state: 'locked' });
  expect((await schedule(student)).days).toHaveLength(90);
});

test('weekday plans skip weekends and paused dates', () => {
  const open = scheduler({ startDate: '2027-01-09', unlockTime: '08:00', unlockMode: 'weekdays', timezone: 'Asia/Kolkata' }, [{ skippedFrom: '2027-01-12', skippedTo: '2027-01-13' }]);
  expect([1, 2, 4].map((dayNumber) => open({ dayNumber }, {}).toISOString())).toEqual(['2027-01-11T02:30:00.000Z', '2027-01-14T02:30:00.000Z', '2027-01-18T02:30:00.000Z']);
});

test('PDF reports print Hindi', async () => {
  const student = await createStudent(admin);
  ok(await assign(student), 201);
  const sid = await submitVideo(student, (await day(student, 1)).assignmentId);
  const view = ok(await admin.get(`/admin/submissions/${sid}`));
  ok(await admin.put(`/admin/submissions/${sid}/evaluation`, { scores: scoresOf(view, 15), feedback: { didWell: 'बहुत अच्छा प्रयास। Good pronunciation.' }, decision: 'approved' }));
  const pdf = await admin.get(`/admin/reports?type=student&format=pdf&userId=${student.user.id}`).buffer(true).parse((res, done) => { const c = []; res.on('data', (d) => c.push(d)); res.on('end', () => done(null, Buffer.concat(c))); });
  expect(pdf.body.includes('NotoSansDevanagari')).toBe(true);
  if (process.env.TEST_PDF_OUT) (await import('node:fs')).writeFileSync(process.env.TEST_PDF_OUT, pdf.body);
});
