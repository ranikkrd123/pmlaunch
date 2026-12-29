// Runs only when TEST_S3_ENDPOINT points at an S3-compatible server.
import request from 'supertest';
import { SubmissionFile } from '../src/models/index.js';
import { app, createAdmin, fixture, ok, paddedMp4, scenario, upload } from './helpers.js';

describe.skipIf(!process.env.TEST_S3_ENDPOINT)('S3-compatible storage', () => {
  let s;
  beforeAll(async () => { s = await scenario(await createAdmin()); });

  test('multipart upload, private object, temporary link, range request', async () => {
    const video = paddedMp4(6 * 1024 * 1024); // two parts of the 5 MB minimum
    const file = ok(await upload(s.student, s.assignmentId, video));
    expect(file.durationSeconds).toBeCloseTo(3, 0);
    const { url } = ok(await s.student.get(`/files/${file.id}/url`));
    expect(url).toMatch(/X-Amz-Signature=/);
    const res = await fetch(url);
    expect(res.headers.get('content-type')).toBe('video/mp4');
    expect(Buffer.from(await res.arrayBuffer()).equals(video)).toBe(true);
    expect((await fetch(url, { headers: { Range: 'bytes=10-19' } })).status).toBe(206);
    expect((await fetch(url.split('?')[0])).status).toBe(403);
    expect((await fetch(url.replace(/X-Amz-Signature=\w{4}/, 'X-Amz-Signature=0000'))).status).toBe(403);
  });
  test('bad content is refused and removed; cancel works', async () => {
    const before = await SubmissionFile.count();
    expect((await upload(s.student, s.assignmentId, fixture('audio-only.mp4'))).status).toBe(422);
    expect(await SubmissionFile.count()).toBe(before);
    const init = ok(await s.student.post('/student/uploads', { taskId: s.assignmentId, kind: 'video', fileName: 'a.mp4', size: 100 }), 201);
    ok(await s.student.del(`/student/uploads/${init.id}`), 204);
  });
  test('avatars stream through the API', async () => {
    const png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(50)]);
    const user = ok(await s.student.raw('put', '/profile/avatar?fileName=me.png', png));
    const res = await request(app).get(user.avatarUrl);
    expect([res.status, res.body.equals(png)]).toEqual([200, true]);
  });
});
