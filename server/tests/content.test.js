import { DateTime } from 'luxon';
import { AssignmentUser, Notification } from '../src/models/index.js';
import { syncSchedule, tick } from '../src/services/schedule.js';
import { computeAvailableAt, computeDueAt } from '../src/utils/dates.js';
import { CRITERIA, createAdmin, createDay, createStudent, ok, scenario, taskInput, today } from './helpers.js';

let admin;
beforeAll(async () => { admin = await createAdmin(); });
const iso = (days) => DateTime.now().setZone('Asia/Kolkata').plus({ days }).toISODate();

test('schedule rules', () => {
  const enrollment = { startDate: '2026-01-02', unlockTime: '06:30', unlockMode: 'daily' }; // a Friday
  const local = (d) => DateTime.fromJSDate(d, { zone: 'Asia/Kolkata' }).toFormat('yyyy-MM-dd HH:mm');
  const on = (dayNumber, e = {}, day = {}, task = {}) => local(computeAvailableAt({ ...enrollment, ...e }, { dayNumber, ...day }, task));
  expect(on(1)).toBe('2026-01-02 06:30');
  expect(on(4)).toBe('2026-01-05 06:30');
  expect(on(2, { unlockMode: 'weekdays' })).toBe('2026-01-05 06:30');
  expect(on(7, { unlockMode: 'weekdays' })).toBe('2026-01-12 06:30');
  expect(on(1, { unlockMode: 'weekdays', startDate: '2026-01-03' })).toBe('2026-01-05 06:30');
  expect(on(9, { unlockMode: 'all' })).toBe('2026-01-02 06:30');
  expect(on(9, {}, { availableOn: '2026-03-01' })).toBe('2026-03-01 06:30');
  expect(on(9, {}, { availableOn: '2026-03-01' }, { availableFrom: '2026-02-01T00:00:00Z' })).toBe('2026-02-01 05:30');
  expect(local(computeDueAt({ dueInDays: 1 }, new Date('2026-01-02T01:00:00Z'), 5))).toBe('2026-01-02 23:59');
  expect(local(computeDueAt({}, new Date('2026-01-02T01:00:00Z'), 3))).toBe('2026-01-04 23:59');
});
test('admin creates and publishes a task; the enrolled student sees it', async () => {
  const { dayId, programId } = await createDay(admin);
  const student = await createStudent(admin, [{ programId, startDate: today() }]);
  const task = ok(await admin.post('/admin/tasks', taskInput(dayId, { status: 'draft' })), 201);
  expect(ok(await student.get('/student/tasks')).total).toBe(0);
  ok(await admin.put(`/admin/tasks/${task.id}/status`, { status: 'published' }));
  const { items } = ok(await student.get('/student/tasks'));
  expect(items).toHaveLength(1);
  const detail = ok(await student.get(`/student/tasks/${items[0].id}`));
  expect(detail.task.questions).toHaveLength(2);
  expect(detail.task.criteria.map((c) => c.maxMarks)).toEqual([20, 20, 20, 20, 20]);
  await tick();
  const n = ok(await student.get('/notifications'));
  expect(n.items[0]).toMatchObject({ type: 'task_assigned', link: `/my-tasks/${items[0].id}` });
  await tick();
  expect(ok(await student.get('/notifications')).total).toBe(n.total);
  ok(await admin.put(`/admin/tasks/${task.id}/status`, { status: 'draft' }));
  expect(ok(await student.get('/student/tasks')).total).toBe(0);
});
test('publishing needs criteria that add up to the maximum', async () => {
  const { dayId } = await createDay(admin);
  const bad = await admin.post('/admin/tasks', taskInput(dayId, { criteria: CRITERIA.slice(1) }));
  expect(bad.status).toBe(422);
  expect(bad.body.error.fields.criteria).toMatch(/80/);
  expect(ok(await admin.get(`/admin/tasks?dayId=${dayId}`)).total).toBe(0);
});
test('future days stay locked and hide their content', async () => {
  const { programId, phaseId, dayId } = await createDay(admin);
  const day2 = ok(await admin.post('/admin/days', { programId, phaseId, dayNumber: 2, title: 'Secret day' }), 201);
  ok(await admin.post('/admin/tasks', taskInput(dayId)), 201);
  ok(await admin.post('/admin/tasks', taskInput(day2.id, { title: 'Hidden title' })), 201);
  const student = await createStudent(admin, [{ programId, startDate: today() }]);
  expect(ok(await student.get('/student/tasks')).total).toBe(1);
  const locked = await AssignmentUser.findOne({ where: { userId: student.user.id }, order: [['availableAt', 'DESC']] });
  expect((await student.get(`/student/tasks/${locked.id}`)).status).toBe(404);
  expect((await student.post(`/student/tasks/${locked.id}/start`)).status).toBe(404);
  const calendar = ok(await student.get('/student/calendar'));
  expect(calendar[1]).toMatchObject({ status: 'locked', id: null, dayNumber: 2 });
  expect(JSON.stringify(calendar)).not.toContain('Hidden title');
  expect(ok(await student.get('/student/programs'))[0].progress.total).toBe(2);
});
test('manual assignment opens a future task now and survives a schedule sync', async () => {
  const { programId, phaseId } = await createDay(admin);
  const day = ok(await admin.post('/admin/days', { programId, phaseId, dayNumber: 30, title: 'Day 30' }), 201);
  const task = ok(await admin.post('/admin/tasks', taskInput(day.id)), 201);
  const enrolled = await createStudent(admin, [{ programId, startDate: today() }]);
  const outsider = await createStudent(admin);
  const res = ok(await admin.post('/admin/assignments', { taskId: task.id, userIds: [enrolled.user.id, outsider.user.id] }), 201);
  expect(res.assigned).toBe(2);
  await syncSchedule();
  for (const s of [enrolled, outsider]) expect(ok(await s.get('/student/tasks')).items).toHaveLength(1);
  const row = ok(await admin.get(`/admin/assignments?userId=${enrolled.user.id}`)).items[0];
  ok(await admin.del(`/admin/assignments/${row.id}`), 204);
  expect(ok(await enrolled.get('/student/tasks')).total).toBe(0); // back on the schedule: opens on day 30
});
test('editing a day status keeps the other fields', async () => {
  const { programId, phaseId } = await createDay(admin);
  const day = ok(await admin.post('/admin/days', { programId, phaseId, dayNumber: 7, title: 'Seven', description: 'Keep me', availableOn: iso(3) }), 201);
  const updated = ok(await admin.put(`/admin/days/${day.id}`, { status: 'published' }));
  expect(updated).toMatchObject({ title: 'Seven', description: 'Keep me', availableOn: iso(3), status: 'published' });
});
test('days can be reordered and duplicated without losing content', async () => {
  const { programId, phaseId, dayId } = await createDay(admin);
  ok(await admin.post('/admin/tasks', taskInput(dayId)), 201);
  const b = ok(await admin.post('/admin/days', { programId, phaseId, dayNumber: 5, title: 'B' }), 201);
  expect((await admin.post('/admin/days', { programId, phaseId, dayNumber: 5, title: 'C' })).status).toBe(409);
  ok(await admin.put(`/admin/programs/${programId}/day-order`, { days: [{ id: b.id, phaseId }, { id: dayId, phaseId }] }));
  const days = ok(await admin.get(`/admin/programs/${programId}`)).phases[0].days;
  expect(days.map((d) => [d.id, d.dayNumber])).toEqual([[b.id, 1], [dayId, 5]]);
  const copy = ok(await admin.post(`/admin/days/${dayId}/duplicate`, {}), 201);
  expect(copy).toMatchObject({ dayNumber: 6, status: 'draft' });
  const copied = ok(await admin.get(`/admin/tasks?dayId=${copy.id}`)).items[0];
  const full = ok(await admin.get(`/admin/tasks/${copied.id}`));
  expect([full.questions.length, full.criteria.length, full.status]).toEqual([2, 5, 'draft']);
});
test('overdue is marked once, reported to the admin and cleared by a new deadline', async () => {
  const s = await scenario(admin);
  const row = await AssignmentUser.findByPk(s.assignmentId);
  await row.update({ availableAt: new Date(Date.now() - 86400_000), dueAt: new Date(Date.now() - 1000), isManual: true });
  await tick();
  await tick();
  expect((await row.reload()).status).toBe('overdue');
  expect(await Notification.count({ where: { userId: admin.user.id, type: 'overdue' } })).toBe(1);
  ok(await admin.put(`/admin/assignments/${row.id}`, { dueAt: new Date(Date.now() + 86400_000).toISOString() }));
  expect((await row.reload()).status).toBe('assigned');
});
test('deadline reminder is sent once', async () => {
  const s = await scenario(admin);
  await AssignmentUser.update({ dueAt: new Date(Date.now() + 3600_000), unlockNotifiedAt: new Date(Date.now() - 86400_000), availableAt: new Date(Date.now() - 86400_000) }, { where: { id: s.assignmentId } });
  await tick();
  await tick();
  expect(await Notification.count({ where: { userId: s.student.user.id, type: 'deadline' } })).toBe(1);
});
test('a reminder does not come together with the announcement of the task', async () => {
  const s = await scenario(admin);
  const count = () => Notification.count({ where: { userId: s.student.user.id, type: 'deadline' } });
  const set = (told, due) => AssignmentUser.update({ unlockNotifiedAt: told, availableAt: told, dueAt: due }, { where: { id: s.assignmentId } });
  const t = new Date('2026-06-01T12:30:00Z'); const later = (h) => new Date(+t + h * 3600_000);
  await set(later(0.05), later(6)); // told at 18:03, deadline at 24:00, reminders from 6 hours before
  await tick(later(0.2)); await tick(later(4.9)); expect(await count()).toBe(0);
  await tick(later(5.1)); await tick(later(5.2)); expect(await count()).toBe(1);
});
test('content with student work cannot be deleted', async () => {
  const s = await scenario(admin);
  ok(await s.student.post(`/student/tasks/${s.assignmentId}/start`));
  expect((await admin.del(`/admin/tasks/${s.task.id}`)).status).toBe(409);
  expect((await admin.del(`/admin/days/${s.dayId}`)).status).toBe(409);
  expect((await admin.del(`/admin/programs/${s.programId}`)).status).toBe(409);
  expect((await admin.del(`/admin/users/${s.student.user.id}`)).status).toBe(409);
});
test('unused users, tasks and days can be deleted, and the e-mail can be reused', async () => {
  const s = await scenario(admin);
  ok(await admin.del(`/admin/users/${s.student.user.id}`), 204);
  ok(await admin.post('/admin/users', { fullName: 'Again', email: s.student.user.email, password: 'Passw0rd!' }), 201);
  ok(await admin.del(`/admin/days/${s.dayId}`), 204);
  expect((await admin.get(`/admin/tasks/${s.task.id}`)).status).toBe(404);
});
test('reference links must be web links', async () => {
  const { dayId } = await createDay(admin);
  // eslint-disable-next-line no-script-url
  expect((await admin.post('/admin/tasks', taskInput(dayId, { links: [{ title: 'x', url: 'javascript:alert(1)' }] }))).status).toBe(422);
  const t = ok(await admin.post('/admin/tasks', taskInput(dayId, { links: [{ title: 'Guide', url: 'https://example.com/a' }] })), 201);
  expect(t.resources[0]).toMatchObject({ type: 'link', url: 'https://example.com/a' });
});
