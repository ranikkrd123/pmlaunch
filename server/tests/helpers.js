import fs from 'node:fs';
import path from 'node:path';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { User } from '../src/models/index.js';
import { hashPassword } from '../src/services/auth.js';
import { localNow } from '../src/utils/dates.js';

export const app = createApp();
export const PASSWORD = 'Passw0rd!';
export const fixture = (name) => fs.readFileSync(path.join(import.meta.dirname, 'fixtures', name));
let counter = 0;

export class Client {
  constructor(token) { this.token = token; }
  call(method, url, body) {
    const req = request(app)[method](`/api${url}`);
    if (this.token) req.set('Authorization', `Bearer ${this.token}`);
    return body === undefined ? req : req.send(body);
  }
  get(url) { return this.call('get', url); }
  post(url, body) { return this.call('post', url, body); }
  put(url, body) { return this.call('put', url, body); }
  del(url) { return this.call('delete', url); }
  raw(method, url, buffer) { return this.call(method, url).set('Content-Type', 'application/octet-stream').send(buffer); }
}
export const login = async (email, password = PASSWORD) => {
  const res = await request(app).post('/api/auth/login').send({ email, password });
  if (res.status !== 200) throw new Error(`Login failed: ${JSON.stringify(res.body)}`);
  const client = new Client(res.body.accessToken);
  client.user = res.body.user;
  client.cookie = res.headers['set-cookie'][0].split(';')[0];
  return client;
};
export async function createAdmin() {
  const email = `admin${(counter += 1)}@test.local`;
  await User.create({ roleId: 1, fullName: 'Test Admin', email, passwordHash: await hashPassword(PASSWORD), status: 'active' });
  return login(email);
}
export const ok = (res, status = 200) => {
  if (res.status !== status) throw new Error(`Expected ${status}, got ${res.status}: ${JSON.stringify(res.body)}`);
  return res.body;
};
export async function createStudent(admin, enrollments = []) {
  const email = `student${(counter += 1)}@test.local`;
  ok(await admin.post('/admin/users', { fullName: `Student ${counter}`, email, password: PASSWORD, enrollments }), 201);
  return login(email);
}
export const CRITERIA = ['Pronunciation', 'Grammar', 'Sentence Formation', 'Confidence', 'Fluency'].map((name) => ({ name, maxMarks: 20 }));
export const taskInput = (trainingDayId, extra = {}) => ({
  trainingDayId, title: 'Self Introduction', instructions: 'Record a video', submissionType: 'video', maxMarks: 100,
  questions: [{ questionText: 'What is your name?' }, { questionText: 'Where are you from?' }], criteria: CRITERIA, status: 'published', ...extra,
});
export async function createDay(admin, { programId, phaseId, dayNumber = 1 } = {}) {
  programId ??= ok(await admin.post('/admin/programs', { title: `Program ${(counter += 1)}`, durationDays: 90 }), 201).id;
  phaseId ??= ok(await admin.post('/admin/phases', { programId, title: 'Phase 1' }), 201).id;
  const day = ok(await admin.post('/admin/days', { programId, phaseId, dayNumber, title: `Day ${dayNumber}` }), 201);
  return { programId, phaseId, dayId: day.id };
}
export const today = () => localNow().toISODate();
/** Published one-day program with an enrolled student; returns the student's assignment id. */
export async function scenario(admin, extra) {
  const ids = await createDay(admin);
  const task = ok(await admin.post('/admin/tasks', taskInput(ids.dayId, extra)), 201);
  const student = await createStudent(admin, [{ programId: ids.programId, startDate: today() }]);
  const { items } = ok(await student.get('/student/tasks'));
  return { ...ids, task, student, assignmentId: items[0].id };
}
export async function upload(client, taskId, buffer, fileName = 'my video.mp4', kind = 'video') {
  const init = await client.post('/student/uploads', { taskId, kind, fileName, size: buffer.length });
  if (init.status !== 201) return init;
  const { id, chunkSize, partCount } = init.body;
  for (let n = 1; n <= partCount; n += 1) {
    const res = await client.raw('put', `/student/uploads/${id}/parts/${n}`, buffer.subarray((n - 1) * chunkSize, n * chunkSize));
    if (res.status !== 204) return res;
  }
  return client.post(`/student/uploads/${id}/complete`, {});
}
/** Valid MP4 padded with a "free" box, to exercise multi-part uploads. */
export function paddedMp4(bytes) {
  const pad = Buffer.alloc(bytes);
  pad.writeUInt32BE(bytes, 0);
  pad.write('free', 4, 'latin1');
  return Buffer.concat([fixture('valid.mp4'), pad]);
}
export const scoresOf = (submission, marks) => submission.criteria.map((c, i) => ({ criterionId: c.id, marks: Array.isArray(marks) ? marks[i] : marks }));
