import fs from 'node:fs/promises';
import path from 'node:path';
import request from 'supertest';
import jwt from 'jsonwebtoken';
import { SubmissionFile, Upload } from '../src/models/index.js';
import { env } from '../src/config/env.js';
import { local } from '../src/storage/local.js';
import { app, createAdmin, createStudent, fixture, ok, paddedMp4, scenario, taskInput, upload } from './helpers.js';

let admin;
let s;
beforeAll(async () => { admin = await createAdmin(); });
beforeEach(async () => { s = await scenario(admin); });
const storedFiles = async () => (await fs.readdir(env.storageRoot, { recursive: true, withFileTypes: true }).catch(() => [])).filter((f) => f.isFile()).length;
const buffered = (url) => request(app).get(url).buffer(true).parse((res, done) => { const c = []; res.on('data', (d) => c.push(d)); res.on('end', () => done(null, Buffer.concat(c))); });

test.each([['valid.mp4', 'video/mp4'], ['valid.mov', 'video/quicktime'], ['valid.webm', 'video/webm']])('%s is stored and plays back byte for byte', async (name, mime) => {
  const file = ok(await upload(s.student, s.assignmentId, fixture(name), name));
  expect(file).toMatchObject({ mimeType: mime, originalName: name, sizeBytes: fixture(name).length });
  expect(file.durationSeconds).toBeCloseTo(3, 0);
  expect(JSON.stringify(file)).not.toMatch(/storageKey|submissions\//);
  const { url } = ok(await s.student.get(`/files/${file.id}/url`));
  const full = await buffered(url);
  expect(full.headers['content-type']).toBe(mime);
  expect(full.body.equals(fixture(name))).toBe(true);
  const part = await buffered(url).set('Range', 'bytes=10-19');
  expect(part.status).toBe(206);
  expect(part.body.equals(fixture(name).subarray(10, 20))).toBe(true);
  expect((await request(app).get(url).set('Range', 'bytes=99999999-')).status).toBe(416);
});
test('multi-part upload can be interrupted, resumed and completed', async () => {
  const video = paddedMp4(2.5 * 1024 * 1024);
  const init = ok(await s.student.post('/student/uploads', { taskId: s.assignmentId, kind: 'video', fileName: 'big.mp4', size: video.length }), 201);
  expect(init.partCount).toBe(3);
  const put = (n) => s.student.raw('put', `/student/uploads/${init.id}/parts/${n}`, video.subarray((n - 1) * init.chunkSize, n * init.chunkSize));
  ok(await put(3), 204);
  ok(await put(1), 204);
  expect(ok(await s.student.get(`/student/uploads/${init.id}`)).receivedParts).toEqual([1, 3]);
  expect((await s.student.post(`/student/uploads/${init.id}/complete`, {})).body.error.code).toBe('PARTS_MISSING');
  const early = await s.student.post(`/student/tasks/${s.assignmentId}/submit`, {});
  expect(early.body.error.fields.upload).toBeTruthy();
  ok(await put(2), 204);
  ok(await put(2), 204); // a retried part is harmless
  const both = await Promise.all([1, 2].map(() => s.student.post(`/student/uploads/${init.id}/complete`, {})));
  expect(both.some((r) => r.status === 200)).toBe(true);
  expect(await SubmissionFile.count({ where: { userId: s.student.user.id } })).toBe(1);
  const file = ok(await s.student.post(`/student/uploads/${init.id}/complete`, {}));
  const { url } = ok(await s.student.get(`/files/${file.id}/url`));
  expect((await buffered(url)).body.equals(video)).toBe(true);
});
test('wrong types are refused by name and by content', async () => {
  expect((await upload(s.student, s.assignmentId, Buffer.from('MZ'), 'virus.exe')).status).toBe(422);
  const before = await storedFiles();
  for (const [content, name] of [
    [Buffer.from('<?php system($_GET[0]); ?>'.repeat(10)), 'shell.mp4'], [Buffer.from('%PDF-1.4 fake'), 'doc.mov'], [fixture('valid.mp4'), 'really-mp4.webm'],
    [fixture('valid.mp4').subarray(0, 4000), 'truncated.mp4'], [fixture('audio-only.mp4'), 'audio.mp4'],
  ]) expect((await upload(s.student, s.assignmentId, content, name)).status, name).toBe(422);
  expect(await SubmissionFile.count({ where: { userId: s.student.user.id } })).toBe(0);
  expect(await storedFiles()).toBe(before);
});
test('oversized files are refused before and during upload', async () => {
  const init = await s.student.post('/student/uploads', { taskId: s.assignmentId, kind: 'video', fileName: 'a.mp4', size: 21 * 1024 * 1024 });
  expect([init.status, init.body.error.fields.file]).toEqual([422, 'size']);
  // Declaring a small size and sending more does not work either.
  const small = ok(await s.student.post('/student/uploads', { taskId: s.assignmentId, kind: 'video', fileName: 'a.mp4', size: 1000 }), 201);
  expect((await s.student.raw('put', `/student/uploads/${small.id}/parts/1`, fixture('valid.mp4'))).status).toBe(400);
  expect((await s.student.raw('put', `/student/uploads/${small.id}/parts/1`, Buffer.alloc(8.5 * 1024 * 1024))).status).toBe(413);
});
const begin = (fileName, size, kind = 'video') => s.student.post('/student/uploads', { taskId: s.assignmentId, kind, fileName, size });
const part = (init, n, content) => s.student.raw('put', `/student/uploads/${init.id}/parts/${n}`, content.subarray((n - 1) * init.chunkSize, n * init.chunkSize));
test('without a limit in the settings any size is accepted', async () => {
  const { MAX_VIDEO_MB, MAX_DOCUMENT_MB } = env;
  try {
    Object.assign(env, { MAX_VIDEO_MB: 0, MAX_DOCUMENT_MB: 0 });
    const settings = ok(await admin.get('/admin/settings'));
    expect([settings.maxVideoMb, settings.limits.maxVideoMb, settings.maxDocumentMb]).toEqual([null, null, null]);
    expect(ok(await s.student.get(`/student/tasks/${s.assignmentId}`)).limits.maxVideoMb).toBe(null);
    const size = 50 * 1024 ** 3;
    expect(ok(await begin('fifty-gb.mp4', size), 201)).toMatchObject({ totalSize: size, partCount: size / 1024 ** 2 });
    ok(await begin('large.pdf', size, 'document'), 201);
    const { limits, storage, timezone, ...rest } = settings;
    ok(await admin.put('/admin/settings', { ...rest, maxVideoMb: 3 })); expect((await begin('a.mp4', 4 * 1024 ** 2)).status).toBe(422);
    ok(await admin.put('/admin/settings', { ...rest, maxVideoMb: '' })); ok(await begin('a.mp4', 4 * 1024 ** 2), 201); // empty = no limit
  } finally { Object.assign(env, { MAX_VIDEO_MB, MAX_DOCUMENT_MB }); }
});
test('choosing the same video again continues it, another video replaces the unfinished one', async () => {
  const video = paddedMp4(2.5 * 1024 * 1024);
  const first = ok(await begin('phone.mp4', video.length), 201);
  ok(await part(first, 1, video), 204);
  const again = ok(await begin('phone.mp4', video.length), 201);
  expect([again.id, again.receivedParts]).toEqual([first.id, [1]]);
  const other = ok(await begin('other.mp4', video.length), 201);
  expect(other.id).not.toBe(first.id);
  expect((await Upload.findByPk(first.id)).status).toBe('cancelled');
  if (env.STORAGE_DRIVER === 'local') await expect(fs.access(path.join(env.storageRoot, 'tmp', first.id))).rejects.toThrow();
  for (const n of [3, 1, 2]) ok(await part(other, n, video), 204);
  ok(await s.student.post(`/student/uploads/${other.id}/complete`, {}));
  ok(await s.student.post(`/student/tasks/${s.assignmentId}/submit`, {}), 201); // nothing blocks the submission any more
});
test.skipIf(process.env.TEST_S3_ENDPOINT)('uploads that began with the earlier version can be finished', async () => {
  const video = paddedMp4(2.5 * 1024 * 1024);
  const init = ok(await begin('old.mp4', video.length), 201);
  await fs.rm(path.join(env.storageRoot, 'tmp', init.id, 'data')); // the earlier version wrote one file per part
  for (const n of [1, 2, 3]) ok(await part(init, n, video), 204);
  const file = ok(await s.student.post(`/student/uploads/${init.id}/complete`, {}));
  expect((await buffered(ok(await s.student.get(`/files/${file.id}/url`)).url)).body.equals(video)).toBe(true);
});
test.skipIf(process.env.TEST_S3_ENDPOINT)('an upload stays open while parts arrive, and a full disk is named', async () => {
  const video = paddedMp4(1.5 * 1024 * 1024);
  const init = ok(await begin('slow.mp4', video.length), 201);
  await Upload.update({ expiresAt: new Date(Date.now() + 60_000) }, { where: { id: init.id } });
  ok(await part(init, 1, video), 204);
  expect((await Upload.findByPk(init.id)).expiresAt.getTime()).toBeGreaterThan(Date.now() + 47 * 3600_000);
  const quiet = vi.spyOn(console, 'error').mockImplementation(() => {}); const open = fs.open;
  const broken = vi.spyOn(fs, 'open').mockImplementation(async (...a) => { const f = await open(...a); f.write = async () => { throw Object.assign(new Error('full'), { code: 'EDQUOT' }); }; return f; });
  const res = await part(init, 2, video); broken.mockRestore(); quiet.mockRestore();
  expect([res.status, res.body.error.code]).toEqual([507, 'STORAGE_FULL']);
  ok(await part(init, 2, video), 204); ok(await s.student.post(`/student/uploads/${init.id}/complete`, {}));
});
test('the admin limit applies', async () => {
  const settings = ok(await admin.get('/admin/settings'));
  const body = { platformName: 'X', maxVideoMb: 1, maxDocumentMb: 1, allowedVideoFormats: ['mov'], defaultDueDays: 1, reminderHours: 6 };
  ok(await admin.put('/admin/settings', body));
  expect((await s.student.post('/student/uploads', { taskId: s.assignmentId, kind: 'video', fileName: 'a.mov', size: 2 * 1024 * 1024 })).status).toBe(422);
  expect((await upload(s.student, s.assignmentId, fixture('valid.mp4'))).status).toBe(422);
  expect((await admin.put('/admin/settings', { ...body, maxVideoMb: 99999 })).status).toBe(422);
  ok(await admin.put('/admin/settings', { ...body, maxVideoMb: settings.maxVideoMb, allowedVideoFormats: settings.allowedVideoFormats }));
});
test('path tricks in the file name have no effect on storage', async () => {
  const file = ok(await upload(s.student, s.assignmentId, fixture('valid.mp4'), '..\\..\\../../etc/evil.mp4'));
  expect(file.originalName).toBe('evil.mp4');
  const row = await SubmissionFile.findByPk(file.id);
  expect(row.storageKey).toMatch(/^submissions\/\d+\/\d+\/[0-9a-f-]{36}\.mp4$/);
  await expect(local.read('../outside.txt', 0, 1)).rejects.toThrow(/escapes/);
  await expect(local.read(path.resolve('package.json'), 0, 1)).rejects.toThrow(/escapes/);
});
test('private videos are closed to guests, other students and stale links', async () => {
  const file = ok(await upload(s.student, s.assignmentId, fixture('valid.mp4')));
  const other = await createStudent(admin);
  expect((await other.get(`/files/${file.id}/url`)).status).toBe(404);
  expect((await request(app).get(`/api/files/${file.id}/url`)).status).toBe(401);
  ok(await admin.get(`/files/${file.id}/url`));

  const { url } = ok(await s.student.get(`/files/${file.id}/url`));
  const claims = jwt.decode(url.split('/').pop());
  expect(claims.exp - claims.iat).toBe(30 * 60);
  const forged = jwt.sign({ ...claims, u: admin.user.id }, 'wrong-secret');
  expect((await request(app).get(`/api/media/${forged}`)).status).toBe(403);
  const expired = jwt.sign({ ...claims, iat: 1, exp: 2 }, env.MEDIA_URL_SECRET);
  expect((await request(app).get(`/api/media/${expired}`)).status).toBe(403);
  // A signed link for a file its user does not own is refused as well.
  const foreign = jwt.sign({ ...claims, u: other.user.id, s: jwt.decode(other.token).sid }, env.MEDIA_URL_SECRET);
  expect((await request(app).get(`/api/media/${foreign}`)).status).toBe(404);
  // Logging out kills links that were already issued.
  await request(app).post('/api/auth/logout').set('X-Requested-With', 'training-crm').set('Cookie', s.student.cookie);
  expect((await request(app).get(url)).status).toBe(403);
});
test("another student's upload and task cannot be used", async () => {
  const init = ok(await s.student.post('/student/uploads', { taskId: s.assignmentId, kind: 'video', fileName: 'a.mp4', size: 100 }), 201);
  const other = await createStudent(admin);
  expect((await other.get(`/student/uploads/${init.id}`)).status).toBe(404);
  expect((await other.raw('put', `/student/uploads/${init.id}/parts/1`, Buffer.alloc(100))).status).toBe(404);
  expect((await other.del(`/student/uploads/${init.id}`)).status).toBe(404);
  expect((await upload(other, s.assignmentId, fixture('valid.mp4'))).status).toBe(404);
});
test('cancel removes the parts, and a new recording replaces an unsent one', async () => {
  const video = fixture('valid.mp4');
  const init = ok(await s.student.post('/student/uploads', { taskId: s.assignmentId, kind: 'video', fileName: 'a.mp4', size: video.length }), 201);
  ok(await s.student.raw('put', `/student/uploads/${init.id}/parts/1`, video), 204);
  ok(await s.student.del(`/student/uploads/${init.id}`), 204);
  expect((await Upload.findByPk(init.id)).status).toBe('cancelled');
  expect((await s.student.post(`/student/uploads/${init.id}/complete`, {})).status).toBe(409);
  const before = await storedFiles();
  ok(await upload(s.student, s.assignmentId, video));
  const second = ok(await upload(s.student, s.assignmentId, video));
  expect(await storedFiles()).toBe(before + 1);
  const { draft } = ok(await s.student.get(`/student/tasks/${s.assignmentId}`));
  expect(draft.files.map((f) => f.id)).toEqual([second.id]);
});
test('documents are checked and always downloaded, never shown inline', async () => {
  const doc = await scenario(admin, { submissionType: 'document' });
  expect((await upload(doc.student, doc.assignmentId, Buffer.from('<html>'), 'page.pdf', 'document')).status).toBe(422);
  const file = ok(await upload(doc.student, doc.assignmentId, Buffer.from('%PDF-1.4\n%%EOF'), 'work.pdf', 'document'));
  const { url } = ok(await doc.student.get(`/files/${file.id}/url`));
  expect((await request(app).get(url)).headers['content-disposition']).toMatch(/^attachment/);
  ok(await doc.student.post(`/student/tasks/${doc.assignmentId}/submit`, {}), 201);
});
test('reference files reach only students who have the task', async () => {
  const res = ok(await admin.raw('post', `/admin/tasks/${s.task.id}/files?fileName=guide.pdf&title=Guide`, Buffer.from('%PDF-1.4\nhello')), 201);
  expect(ok(await s.student.get(`/student/tasks/${s.assignmentId}`)).task.resources[0].title).toBe('Guide');
  ok(await s.student.get(`/resources/${res.id}/url`));
  expect((await (await createStudent(admin)).get(`/resources/${res.id}/url`)).status).toBe(404);
  // Saving the task form must not drop uploaded files.
  ok(await admin.put(`/admin/tasks/${s.task.id}`, taskInput(s.dayId, { criteria: s.task.criteria, questions: s.task.questions })));
  expect(ok(await admin.get(`/admin/tasks/${s.task.id}`)).resources).toHaveLength(1);
});
