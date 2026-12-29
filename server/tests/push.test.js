import crypto from 'node:crypto';
import request from 'supertest';
import { AssignmentUser, Notification, PushDelivery, PushSubscription, User } from '../src/models/index.js';
import { afterQuiet, isPushService, processPush, setPushTransport } from '../src/services/push.js';
import { tick } from '../src/services/schedule.js';
import { app, createAdmin, fixture, ok, scenario, scoresOf, upload } from './helpers.js';

const noon = () => { const d = new Date(); d.setUTCHours(6, 30, 0, 0); return d; }; // 12:00 in India
let admin;
let sent = [];
let answer = () => {};
let n = 0;
beforeAll(async () => {
  admin = await createAdmin();
  setPushTransport(async (sub, payload, options) => { answer(sub); sent.push({ to: sub.endpoint, options, ...JSON.parse(payload) }); });
});
beforeEach(() => { sent = []; answer = () => {}; });
const device = () => ({ endpoint: `https://fcm.googleapis.com/fcm/send/device-${(n += 1)}`, keys: { p256dh: crypto.randomBytes(65).toString('base64url'), auth: crypto.randomBytes(16).toString('base64url') } });
const join = async (client) => { const d = device(); ok(await client.post('/notifications/push', d), 204); return d.endpoint; };
const fail = (statusCode) => () => { throw Object.assign(new Error('refused'), { statusCode }); };
/** Clock-independent: the quiet hours have their own test. */
const flush = async () => { await processPush(); await PushDelivery.update({ nextAttemptAt: new Date(Date.now() - 1000) }, { where: {} }); return processPush(); };
const titles = (endpoint) => sent.filter((s) => s.to === endpoint).map((s) => s.title);

test('every event of the training reaches the right device once', async () => {
  const s = await scenario(admin);
  const [phone, desk] = [await join(s.student), await join(admin)];
  await tick(); await tick(); await flush();
  expect(titles(phone)).toEqual(['New daily task available']);
  expect(sent[0]).toMatchObject({ body: 'Day 1: Self Introduction', link: `/my-tasks/${s.assignmentId}` });

  sent = [];
  const submit = async () => { ok(await upload(s.student, s.assignmentId, fixture('valid.mp4'))); const r = ok(await s.student.post(`/student/tasks/${s.assignmentId}/submit`, {}), 201); await flush(); return r; };
  await submit();
  expect(titles(phone)).toEqual(['Submission received']);
  expect(titles(desk)).toEqual(['New submission']);

  const review = async (decision) => {
    sent = [];
    const { items: [{ id }] } = ok(await admin.get('/admin/submissions'));
    const view = ok(await admin.get(`/admin/submissions/${id}`));
    const { criteria } = ok(await admin.get(`/admin/tasks/${s.task.id}`));
    ok(await admin.put(`/admin/submissions/${view.id}/evaluation`, { scores: scoresOf({ criteria }, 15), feedback: { didWell: 'Clear', areasForImprovement: 'Slower' }, decision }));
    await flush();
  };
  await review('revision_required');
  expect(titles(phone)).toEqual(['Feedback received: revision required']);
  expect(titles(desk)).toEqual([]);
  // Both notices are still listed inside the app.
  expect(ok(await s.student.get('/notifications')).items.slice(0, 2).map((x) => x.type).sort()).toEqual(['evaluated', 'revision']);
  sent = []; await submit();
  expect(titles(desk)).toEqual(['Task resubmitted']);
  await review('approved');
  expect(titles(phone)).toEqual(['Feedback received: task approved']);
});
test('pending tasks: a reminder before the deadline and one after it, not for work that was sent in', async () => {
  const s = await scenario(admin);
  const phone = await join(s.student);
  await tick(); await flush(); sent = [];
  const row = await AssignmentUser.findByPk(s.assignmentId);
  await row.update({ dueAt: new Date(Date.now() + 3600_000), unlockNotifiedAt: new Date(Date.now() - 86400_000), availableAt: new Date(Date.now() - 86400_000), isManual: true });
  await tick(); await tick(); await flush();
  expect(titles(phone)).toEqual(['Reminder: task pending']);
  sent = [];
  await row.update({ dueAt: new Date(Date.now() - 1000), availableAt: new Date(Date.now() - 7200_000) });
  await tick(); await tick();
  await processPush({ now: noon() });
  expect(await Notification.count({ where: { userId: s.student.user.id, type: 'task_pending' } })).toBe(1);
  await flush();
  expect(titles(phone)).toEqual(['Task pending: the deadline has passed']);

  const other = await scenario(admin);
  const second = await join(other.student);
  await tick();
  await AssignmentUser.update({ status: 'submitted' }, { where: { id: other.assignmentId } });
  await flush();
  expect(titles(second)).toEqual([]);
});
test('a device follows the person who is signed in on it', async () => {
  const a = await scenario(admin); const b = await scenario(admin);
  const shared = device();
  ok(await a.student.post('/notifications/push', shared), 204);
  ok(await b.student.post('/notifications/push', shared), 204);
  expect((await PushSubscription.findAll({ where: { endpoint: shared.endpoint } })).map((x) => x.userId)).toEqual([b.student.user.id]);
  ok(await a.student.post('/notifications/push/remove', { endpoint: shared.endpoint }), 204); // not their device any more
  expect(await PushSubscription.count({ where: { endpoint: shared.endpoint } })).toBe(1);
  expect(ok(await a.student.post('/notifications/push/test', { endpoint: shared.endpoint })).sent).toBe(false);
  expect(ok(await b.student.post('/notifications/push/test', { endpoint: shared.endpoint })).sent).toBe(true);
  await request(app).post('/api/auth/logout').set('X-Requested-With', 'training-crm').set('Cookie', b.student.cookie);
  expect(await PushSubscription.count({ where: { endpoint: shared.endpoint } })).toBe(0);
});
test('no message to an ended session or an inactive account', async () => {
  const s = await scenario(admin);
  const phone = await join(s.student);
  await User.update({ status: 'inactive' }, { where: { id: s.student.user.id } });
  await Notification.create({ userId: s.student.user.id, type: 'evaluated', title: 'x', pushDue: true });
  await flush();
  expect(titles(phone)).toEqual([]);
});
test('a deleted account gets nothing and does not hold up the others', async () => {
  const s = await scenario(admin); const other = await scenario(admin);
  const [gone, phone] = [await join(s.student), await join(other.student)];
  ok(await admin.del(`/admin/users/${s.student.user.id}`), 204);
  for (const c of [s.student, other.student]) await Notification.create({ userId: c.user.id, type: 'evaluated', title: 'after delete', pushDue: true });
  await processPush();
  expect(titles(gone)).toEqual([]);
  expect(titles(phone)).toContain('after delete');
});
test('one person, several devices: all get it, one can be switched off alone', async () => {
  const s = await scenario(admin);
  const [a, b] = [await join(s.student), await join(s.student)];
  const note = () => Notification.create({ userId: s.student.user.id, type: 'evaluated', title: 'both', pushDue: true });
  await note(); await processPush();
  expect([titles(a), titles(b)]).toEqual([['both'], ['both']]);
  ok(await s.student.post('/notifications/push/remove', { endpoint: a }), 204);
  sent = []; await note(); await processPush();
  expect([titles(a), titles(b)]).toEqual([[], ['both']]);
  for (let i = 0; i < 12; i += 1) await join(s.student);
  expect(await PushSubscription.count({ where: { userId: s.student.user.id } })).toBe(10);
});
test('a link from a notification gives no access by itself', async () => {
  const a = await scenario(admin); const b = await scenario(admin);
  ok(await upload(a.student, a.assignmentId, fixture('valid.mp4')));
  const { id } = ok(await a.student.post(`/student/tasks/${a.assignmentId}/submit`, {}), 201);
  const { items: [{ id: submissionId }] } = ok(await admin.get('/admin/submissions'));
  expect(id ?? submissionId).toBeTruthy();
  expect((await b.student.get(`/student/tasks/${a.assignmentId}`)).status).toBe(404);
  expect((await b.student.get(`/student/submissions/${submissionId}`)).status).toBe(404);
  expect((await b.student.get(`/admin/submissions/${submissionId}`)).status).toBe(403);
  const n = await Notification.findOne({ where: { userId: a.student.user.id } });
  expect((await b.student.post(`/notifications/${n.id}/read`)).status).toBe(404);
});
test('refused devices are removed, short failures are tried again, read notices are not sent', async () => {
  const s = await scenario(admin);
  const phone = await join(s.student);
  const note = (extra) => Notification.create({ userId: s.student.user.id, type: 'evaluated', title: 'x', pushDue: true, ...extra });
  const log = vi.spyOn(console, 'error').mockImplementation(() => {});
  await flush(); // nothing left from earlier tests
  answer = fail(503); await note(); expect(await processPush()).toEqual({ retry: 1 });
  expect(log.mock.calls.flat().join()).not.toContain(phone);
  expect(await processPush()).toEqual({}); // waits first
  answer = () => {}; expect(await flush()).toEqual({ sent: 1 });
  await note({ readAt: new Date() }); expect(await processPush()).toEqual({ skipped: 1 });
  answer = fail(410); await note(); expect(await processPush()).toEqual({ removed: 1 });
  expect(await PushSubscription.count({ where: { userId: s.student.user.id } })).toBe(0);
  expect(await PushDelivery.count()).toBe(0);
  log.mockRestore();
});
test('two processes at once send one message', async () => {
  const s = await scenario(admin);
  await join(s.student);
  await Notification.create({ userId: s.student.user.id, type: 'evaluated', title: 'once', pushDue: true });
  await Promise.all([processPush(), processPush(), processPush()]);
  expect(sent.filter((x) => x.title === 'once')).toHaveLength(1);
});
test('phones stay silent at night, except for deadlines and feedback', () => {
  const at = (type, utc) => afterQuiet(type, new Date(utc)).toISOString();
  expect(at('task_pending', '2026-01-01T18:30:00.000Z')).toBe('2026-01-02T01:30:00.000Z'); // 00:00 -> 07:00
  expect(at('task_assigned', '2026-01-01T17:00:00.000Z')).toBe('2026-01-02T01:30:00.000Z'); // 22:30 -> 07:00
  expect(at('task_assigned', '2026-01-01T06:30:00.000Z')).toBe('2026-01-01T06:30:00.000Z');
  expect(at('deadline', '2026-01-01T17:00:00.000Z')).toBe('2026-01-01T17:00:00.000Z');
});
test('only real push services are accepted, and the private key stays on the server', async () => {
  for (const url of ['https://fcm.googleapis.com/fcm/send/x', 'https://updates.push.services.mozilla.com/wpush/v2/x', 'https://web.push.apple.com/x', 'https://wns2-pn1p.notify.windows.com/w/?token=x']) expect(isPushService(url)).toBe(true);
  for (const url of ['http://fcm.googleapis.com/x', 'https://127.0.0.1/x', 'https://fcm.googleapis.com.evil.test/x', 'https://evil.test/fcm.googleapis.com', 'https://fcm.googleapis.com:8443/x', 'https://a@fcm.googleapis.com/x', 'https://evilnotify.windows.com/x', 'nonsense']) expect(isPushService(url)).toBe(false);
  expect((await admin.post('/notifications/push', { ...device(), endpoint: 'https://localhost/x' })).status).toBe(422);
  expect((await admin.post('/notifications/push', { ...device(), keys: { p256dh: 'abc', auth: 'abc' } })).status).toBe(422);
  expect((await request(app).get('/api/notifications/push')).status).toBe(401);
  const body = ok(await admin.get('/notifications/push'));
  expect(Object.keys(body)).toEqual(['publicKey']);
  expect(Buffer.from(body.publicKey, 'base64url')).toHaveLength(65);
});
