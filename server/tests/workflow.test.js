import request from 'supertest';
import { ActivityLog, Evaluation, Notification, Submission } from '../src/models/index.js';
import { app, createAdmin, createStudent, fixture, ok, scenario, scoresOf, taskInput, today, upload } from './helpers.js';

let admin;
beforeAll(async () => { admin = await createAdmin(); });
const feedback = { didWell: 'Clear voice', correctedSentences: 'I am from Delhi.' };
async function submitted(extra) {
  const s = await scenario(admin, extra);
  ok(await upload(s.student, s.assignmentId, fixture('valid.mp4')));
  const { submissionId } = ok(await s.student.post(`/student/tasks/${s.assignmentId}/submit`, { studentNotes: 'Hello' }), 201);
  return { ...s, submissionId, view: ok(await admin.get(`/admin/submissions/${submissionId}`)) };
}

test('the complete journey: create, submit, revise, resubmit, approve', async () => {
  const s = await scenario(admin);
  const { student, assignmentId } = s;
  ok(await student.post(`/student/tasks/${assignmentId}/start`));
  const q = s.task.questions[0].id;
  ok(await student.put(`/student/tasks/${assignmentId}/draft`, { answers: [{ questionId: q, answerText: 'My name is Asha' }], studentNotes: 'n1' }));
  let detail = ok(await student.get(`/student/tasks/${assignmentId}`));
  expect(detail).toMatchObject({ status: 'in_progress', draft: { submissionNumber: 1, studentNotes: 'n1' } });
  expect(ok(await admin.get(`/admin/submissions?userId=${student.user.id}`)).total).toBe(0); // drafts stay private

  const noVideo = await student.post(`/student/tasks/${assignmentId}/submit`, {});
  expect([noVideo.status, Boolean(noVideo.body.error.fields.video)]).toEqual([422, true]);
  const file1 = ok(await upload(student, assignmentId, fixture('valid.mp4')));
  const first = ok(await student.post(`/student/tasks/${assignmentId}/submit`, {}), 201);
  expect(await Notification.count({ where: { userId: admin.user.id, type: 'submission', link: `/admin/submissions/${first.submissionId}/review` } })).toBe(1);
  expect(await Notification.count({ where: { userId: student.user.id, type: 'submission_received' } })).toBe(1);

  let review = ok(await admin.post(`/admin/submissions/${first.submissionId}/start-review`));
  expect(review).toMatchObject({ status: 'under_review', answers: [{ answerText: 'My name is Asha' }] });
  expect(ok(await student.get(`/student/tasks/${assignmentId}`)).status).toBe('under_review');
  const media = ok(await admin.get(`/files/${review.files[0].id}/url`));
  expect((await request(app).get(media.url)).status).toBe(200);

  ok(await admin.put(`/admin/submissions/${first.submissionId}/evaluation`, { scores: scoresOf(review, [10, null, 12, 9, 11]), feedback: {} }));
  expect(ok(await student.get(`/student/submissions/${first.submissionId}`)).evaluation).toBeNull(); // no peeking at drafts
  review = ok(await admin.put(`/admin/submissions/${first.submissionId}/evaluation`, { scores: scoresOf(review, [10, 11.5, 12, 9, 11]), feedback, decision: 'revision_required' }));
  expect(review).toMatchObject({ status: 'revision_required', evaluation: { totalMarks: 53.5, maxMarks: 100, reviewer: 'Test Admin' } });
  expect(await Notification.count({ where: { userId: student.user.id, type: 'revision' } })).toBe(1);

  detail = ok(await student.get(`/student/tasks/${assignmentId}`));
  expect(detail).toMatchObject({ status: 'revision_required', revisionOf: first.submissionId, canEdit: true });
  const file2 = ok(await upload(student, assignmentId, fixture('valid.mov'), 'second.mov'));
  const second = ok(await student.post(`/student/tasks/${assignmentId}/submit`, {}), 201);
  expect(second.submissionNumber).toBe(2);
  expect(await Notification.count({ where: { userId: admin.user.id, type: 'resubmission' } })).toBe(1);

  const now = ok(await admin.get(`/admin/submissions/${second.submissionId}`));
  expect(now.history.map((h) => [h.submissionNumber, h.status])).toEqual([[2, 'submitted'], [1, 'revision_required']]);
  expect(now.answers[0].answerText).toBe('My name is Asha'); // carried over
  const old = ok(await student.get(`/student/submissions/${first.submissionId}`));
  expect(old).toMatchObject({ evaluation: { totalMarks: 53.5, feedback: { didWell: 'Clear voice' } }, files: [{ id: file1.id }] });
  for (const id of [file1.id, file2.id]) expect((await request(app).get(ok(await student.get(`/files/${id}/url`)).url)).status).toBe(200);

  ok(await admin.put(`/admin/submissions/${second.submissionId}/evaluation`, { scores: scoresOf(now, 18), feedback, decision: 'approved' }));
  const done = ok(await student.get('/student/tasks?group=completed'));
  expect(done.items[0]).toMatchObject({ id: assignmentId, status: 'completed', score: 90 });
  expect(ok(await student.get('/student/dashboard')).programs[0].progress).toMatchObject({ total: 1, completed: 1, progressPercent: 100, averageScore: 90 });
  const progress = ok(await student.get('/student/progress'));
  expect(progress.improvement.map((i) => i.score)).toEqual([53.5, 90]);
  expect(progress.summary).toMatchObject({ completed: 1, consistencyPercent: 100 });
  expect(ok(await admin.get(`/admin/users/${student.user.id}/analytics`)).summary).toEqual(progress.summary);
});
test('repeated clicks create one submission', async () => {
  const s = await scenario(admin);
  ok(await upload(s.student, s.assignmentId, fixture('valid.mp4')));
  const results = await Promise.all(Array.from({ length: 6 }, () => s.student.post(`/student/tasks/${s.assignmentId}/submit`, {})));
  expect(results.map((r) => r.status).sort()).toEqual([201, 409, 409, 409, 409, 409]);
  expect(await Submission.count({ where: { assignmentUserId: s.assignmentId } })).toBe(1);
  expect((await s.student.put(`/student/tasks/${s.assignmentId}/draft`, { studentNotes: 'late edit' })).status).toBe(409);
  expect((await upload(s.student, s.assignmentId, fixture('valid.mp4'))).status).toBe(409);
});
test('parallel starts create one draft', async () => {
  const s = await scenario(admin);
  const r = await Promise.all(Array.from({ length: 5 }, () => s.student.post(`/student/tasks/${s.assignmentId}/start`)));
  expect(r.every((x) => x.status === 200)).toBe(true);
  expect(await Submission.count({ where: { assignmentUserId: s.assignmentId } })).toBe(1);
});
test('required written answers are enforced', async () => {
  const s = await scenario(admin, { submissionType: 'written' });
  const [a, b] = s.task.questions;
  const send = (answers) => s.student.post(`/student/tasks/${s.assignmentId}/submit`, { answers });
  expect((await send([{ questionId: a.id, answerText: 'x' }, { questionId: b.id, answerText: '   ' }])).body.error.fields.answers).toMatch(/1 left/);
  ok(await send([{ questionId: a.id, answerText: 'x' }, { questionId: b.id, answerText: 'y' }]), 201);
});
test('marks are validated and the total is calculated on the server', async () => {
  const s = await submitted();
  const url = `/admin/submissions/${s.submissionId}/evaluation`;
  const send = (marks, extra) => admin.put(url, { scores: scoresOf(s.view, marks), feedback, decision: 'approved', ...extra });
  expect((await send([21, 20, 20, 20, 20])).status).toBe(422);
  expect((await send([-1, 20, 20, 20, 20])).status).toBe(422);
  expect((await send([null, 20, 20, 20, 20])).status).toBe(422);
  expect((await send(['abc', 20, 20, 20, 20])).status).toBe(422);
  expect((await send(15, { feedback: { didWell: '  ' } })).body.error.fields.feedback).toBeTruthy();
  expect((await admin.put(url, { scores: [{ criterionId: 999999, marks: 1 }], feedback, decision: 'approved' })).status).toBe(422);
  expect(ok(await admin.get(`/admin/submissions/${s.submissionId}`)).status).not.toBe('approved');
  expect(ok(await send([10, 11, 12.5, 13, 14], { totalMarks: 100 })).evaluation.totalMarks).toBe(60.5);
  expect((await send(20)).status).toBe(409);
});
test('two simultaneous decisions: only one wins', async () => {
  const s = await submitted();
  const send = (decision) => admin.put(`/admin/submissions/${s.submissionId}/evaluation`, { scores: scoresOf(s.view, 15), feedback, decision });
  expect((await Promise.all([send('approved'), send('revision_required')])).map((r) => r.status).sort()).toEqual([200, 409]);
  expect(await Evaluation.count({ where: { submissionId: s.submissionId } })).toBe(1);
});
test('students cannot evaluate or change marks', async () => {
  const s = await submitted();
  const body = { scores: scoresOf(s.view, 20), feedback, decision: 'approved' };
  expect((await s.student.put(`/admin/submissions/${s.submissionId}/evaluation`, body)).status).toBe(403);
  expect((await s.student.post(`/admin/submissions/${s.submissionId}/evaluation/amend`, body)).status).toBe(403);
  expect((await s.student.put(`/student/submissions/${s.submissionId}`, { totalMarks: 100 })).status).toBe(404);
  expect(await Evaluation.count({ where: { submissionId: s.submissionId } })).toBe(0);
});
test('changed marks keep the old version and an audit record', async () => {
  const s = await submitted();
  ok(await admin.put(`/admin/submissions/${s.submissionId}/evaluation`, { scores: scoresOf(s.view, 10), feedback, decision: 'approved' }));
  const { evaluation } = ok(await admin.get(`/admin/submissions/${s.submissionId}`));
  const body = { scores: evaluation.scores.map((x) => ({ scoreId: x.id, marks: 12 })), feedback };
  expect((await admin.post(`/admin/submissions/${s.submissionId}/evaluation/amend`, body)).status).toBe(422); // a reason is required
  const after = ok(await admin.post(`/admin/submissions/${s.submissionId}/evaluation/amend`, { ...body, reason: 'Checked again' }));
  expect(after.evaluation).toMatchObject({ version: 2, totalMarks: 60, changeReason: 'Checked again' });
  expect(after.previousEvaluations[0]).toMatchObject({ version: 1, totalMarks: 50 });
  expect(after.previousEvaluations[0].scores[0].marks).toBe(10);
  const log = await ActivityLog.findOne({ where: { action: 'evaluation.marks_changed', entityId: String(s.submissionId) } });
  expect(log.details).toMatchObject({ before: { total: 50 }, after: { total: 60 }, reason: 'Checked again' });
  expect(log.userId).toBe(admin.user.id);
  expect(ok(await s.student.get('/student/tasks')).items[0].score).toBe(60);
});
test('later edits to a task do not change finished evaluations or answers', async () => {
  const s = await submitted({ submissionType: 'video' });
  ok(await admin.put(`/admin/submissions/${s.submissionId}/evaluation`, { scores: scoresOf(s.view, 10), feedback, decision: 'approved' }));
  ok(await admin.put(`/admin/tasks/${s.task.id}`, taskInput(s.dayId, { maxMarks: 10, criteria: [{ name: 'Only one', maxMarks: 10 }], questions: [] })));
  expect(ok(await s.student.get(`/student/submissions/${s.submissionId}`)).evaluation).toMatchObject({ totalMarks: 50, maxMarks: 100, scores: { length: 5 } });
});
test("students cannot read each other's work", async () => {
  const s = await submitted();
  const other = await createStudent(admin, [{ programId: s.programId, startDate: today() }]);
  for (const url of [`/student/submissions/${s.submissionId}`, `/student/tasks/${s.assignmentId}`]) expect((await other.get(url)).status).toBe(404);
  expect((await other.post(`/student/tasks/${s.assignmentId}/submit`, {})).status).toBe(404);
  expect(ok(await other.get(`/student/submissions?userId=${s.student.user.id}`)).total).toBe(0);
  expect((await other.del(`/student/files/${s.view.files[0].id}`)).status).toBe(404);
  const n = ok(await s.student.get('/notifications')).items[0];
  expect((await other.post(`/notifications/${n.id}/read`)).status).toBe(404);
});
test('submitted files cannot be removed', async () => {
  const s = await submitted();
  expect((await s.student.del(`/student/files/${s.view.files[0].id}`)).status).toBe(409);
});
test('a late submission is accepted and flagged', async () => {
  const s = await scenario(admin);
  ok(await admin.put(`/admin/assignments/${s.assignmentId}`, { availableAt: new Date(Date.now() - 9e6).toISOString(), dueAt: new Date(Date.now() - 1000).toISOString() }));
  ok(await upload(s.student, s.assignmentId, fixture('valid.mp4')));
  ok(await s.student.post(`/student/tasks/${s.assignmentId}/submit`, {}), 201);
  expect(ok(await s.student.get('/student/submissions')).items[0].isLate).toBe(true);
  expect(ok(await s.student.get('/student/progress')).summary.consistencyPercent).toBe(0);
});
test('dashboard numbers come from the database and follow the filters', async () => {
  const a = await submitted();
  const b = await submitted();
  ok(await admin.put(`/admin/submissions/${a.submissionId}/evaluation`, { scores: scoresOf(a.view, 16), feedback, decision: 'approved' }));
  const one = ok(await admin.get(`/admin/dashboard?programId=${a.programId}`));
  expect(one.stats).toMatchObject({ assignedTasks: 1, completedTasks: 1, videosSubmitted: 1, videosAwaitingReview: 0, averageScore: 80 });
  const two = ok(await admin.get(`/admin/dashboard?userId=${b.student.user.id}`));
  expect(two.stats).toMatchObject({ assignedTasks: 1, completedTasks: 0, videosAwaitingReview: 1, averageScore: null });
  expect(two.pendingReviews[0].id).toBe(b.submissionId);
  expect(two.activity.at(-1)).toMatchObject({ date: today(), submitted: 1 });
});
test('reports: every type, CSV formula protection and a real PDF', async () => {
  const s = await submitted();
  ok(await admin.put(`/admin/submissions/${s.submissionId}/evaluation`, { scores: scoresOf(s.view, 10), feedback: { didWell: '=HYPERLINK("http://x")' }, decision: 'approved' }));
  const scope = `userId=${s.student.user.id}`;
  for (const type of ['daily', 'weekly', 'monthly', 'student', 'phase', 'task']) {
    const r = ok(await admin.get(`/admin/reports?type=${type}&${scope}`));
    expect(r.rows[0], type).toMatchObject({ marks: 50, status: 'Approved', task: 'Self Introduction' });
    expect(r.summary).toMatchObject({ submissions: 1, approved: 1, averagePercent: 50 });
  }
  expect((await admin.get('/admin/reports?type=student')).status).toBe(422);
  const csv = await admin.get(`/admin/reports?type=student&format=csv&${scope}`);
  expect(csv.headers['content-type']).toMatch(/csv/);
  expect(csv.text).toContain(`"'=HYPERLINK(""http://x"")"`);
  const pdf = await admin.get(`/admin/reports?type=task&format=pdf&${scope}`).buffer(true).parse((res, done) => { const c = []; res.on('data', (d) => c.push(d)); res.on('end', () => done(null, Buffer.concat(c))); });
  expect(pdf.body.subarray(0, 5).toString()).toBe('%PDF-');
  expect(pdf.body.subarray(-10).toString()).toContain('%%EOF');
});
