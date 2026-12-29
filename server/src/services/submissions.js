import { Op } from 'sequelize';
import { AssignmentUser, Day, Enrollment, Question, Submission, SubmissionAnswer, SubmissionFile, Task, Upload, User, sequelize } from '../models/index.js';
import { conflict, invalid, notFound } from '../utils/errors.js';
import { audit } from './audit.js';
import { taskSubmitted } from './email/events.js';
import { notify, notifyAdmins } from './notifications.js';

export const EDITABLE = ['assigned', 'in_progress', 'overdue', 'revision_required'];
const NEEDS_VIDEO = ['video', 'video_written'];
const NEEDS_ANSWERS = ['written', 'video_written'];
const latest = [['submissionNumber', 'DESC']];

/** Locks the student's own, already unlocked assignment. Every write to student work goes through this lock. */
export async function lockAssignment(userId, id, transaction) {
  const row = await AssignmentUser.findOne({
    where: { id, userId, onHold: false, availableAt: { [Op.lte]: new Date() } }, transaction, lock: transaction.LOCK.UPDATE,
  });
  if (!row) throw notFound('Task');
  return row;
}

/** Returns the open draft, creating it (and starting the task) when needed. */
export async function ensureDraft(row, ctx, transaction) {
  if (!EDITABLE.includes(row.status)) throw conflict('This task has already been submitted and cannot be changed now', { code: 'NOT_EDITABLE' });
  const last = await Submission.findOne({ where: { assignmentUserId: row.id }, order: latest, transaction });
  if (last?.status === 'draft') return last;

  const draft = await Submission.create({
    assignmentUserId: row.id, userId: row.userId, taskId: row.taskId, submissionNumber: (last?.submissionNumber ?? 0) + 1,
  }, { transaction });
  if (last) {
    // A revision starts from the previous answers; the previous submission itself is not touched.
    const answers = await SubmissionAnswer.findAll({ where: { submissionId: last.id, questionId: { [Op.ne]: null } }, transaction });
    await SubmissionAnswer.bulkCreate(answers.map((a) => ({ submissionId: draft.id, questionId: a.questionId, questionText: a.questionText, answerText: a.answerText })), { transaction });
  }
  if (!row.startedAt) {
    await row.update({ startedAt: new Date(), ...(row.status === 'assigned' && { status: 'in_progress' }) }, { transaction });
  }
  await audit(ctx, 'submission.started', 'submission', draft.id, { taskId: row.taskId, submissionNumber: draft.submissionNumber }, transaction);
  return draft;
}

async function writeDraft(draft, { answers, studentNotes }, transaction) {
  if (studentNotes !== undefined) await draft.update({ studentNotes: studentNotes || null }, { transaction });
  if (!answers?.length) return;
  const questions = new Map((await Question.findAll({ where: { taskId: draft.taskId }, transaction })).map((q) => [q.id, q]));
  for (const { questionId, answerText } of answers) {
    const question = questions.get(questionId);
    if (!question) throw invalid('One of the questions no longer exists. Reload the page.');
    const values = { questionText: question.questionText, answerText };
    const [row, created] = await SubmissionAnswer.findOrCreate({ where: { submissionId: draft.id, questionId }, defaults: values, transaction });
    if (!created) await row.update(values, { transaction });
  }
}

export const startTask = (userId, id, ctx) => sequelize.transaction(async (transaction) => {
  await ensureDraft(await lockAssignment(userId, id, transaction), ctx, transaction);
});

export const saveDraft = (userId, id, input, ctx) => sequelize.transaction(async (transaction) => {
  const draft = await ensureDraft(await lockAssignment(userId, id, transaction), ctx, transaction);
  await writeDraft(draft, input, transaction);
});

async function isPaused(userId, dayId, transaction) {
  const { programId } = await Day.findByPk(dayId, { transaction });
  return Boolean(await Enrollment.count({ where: { userId, programId, status: 'paused' }, transaction }));
}

export const submitTask = (userId, id, input, ctx) => sequelize.transaction(async (transaction) => {
  const row = await lockAssignment(userId, id, transaction);
  if (!EDITABLE.includes(row.status)) throw conflict('This task has already been submitted', { code: 'ALREADY_SUBMITTED' });
  const draft = await ensureDraft(row, ctx, transaction);
  await writeDraft(draft, input, transaction);

  const task = await Task.findByPk(row.taskId, { include: 'questions', transaction });
  const files = await SubmissionFile.findAll({ where: { submissionId: draft.id }, transaction });
  const problems = {};
  if (await Upload.count({ where: { submissionId: draft.id, status: ['uploading', 'completing'], expiresAt: { [Op.gt]: new Date() } }, transaction })) {
    problems.upload = 'An upload has not finished. Wait for it to finish, resume it or cancel it.';
  }
  if (NEEDS_VIDEO.includes(task.submissionType) && !files.some((f) => f.kind === 'video')) problems.video = 'Upload your video before submitting.';
  if (task.submissionType === 'document' && !files.some((f) => f.kind === 'document')) problems.files = 'Upload your document before submitting.';
  if (task.submissionType === 'multiple_files' && !files.length) problems.files = 'Upload at least one file before submitting.';
  if (NEEDS_ANSWERS.includes(task.submissionType)) {
    const answers = await SubmissionAnswer.findAll({ where: { submissionId: draft.id }, transaction });
    const answered = new Set(answers.filter((a) => a.answerText?.trim()).map((a) => a.questionId));
    const missing = task.questions.filter((q) => q.isRequired && !answered.has(q.id));
    if (missing.length) problems.answers = `Answer all required questions (${missing.length} left).`;
    else if (!answered.size) problems.answers = 'Write at least one answer.';
  }
  if (Object.keys(problems).length) throw invalid(Object.values(problems)[0], problems);

  const now = new Date();
  const isLate = Boolean(row.dueAt && now > row.dueAt) && !(await isPaused(userId, task.trainingDayId, transaction));
  await draft.update({ status: 'submitted', submittedAt: now, isLate }, { transaction });
  await row.update({ status: 'submitted', submittedAt: now }, { transaction });

  const student = await User.findByPk(userId, { transaction });
  const again = draft.submissionNumber > 1;
  await notifyAdmins({
    type: again ? 'resubmission' : 'submission', title: again ? 'Task resubmitted' : 'New submission',
    body: `${student.fullName}: ${task.title}`, link: `/admin/submissions/${draft.id}/review`, dedupeKey: `submitted:${draft.id}`,
  }, transaction);
  await notify(userId, {
    type: 'submission_received', title: 'Submission received', body: `${task.title}. Your trainer will review it.`, link: `/my-submissions/${draft.id}`, dedupeKey: `received:${draft.id}`,
  }, transaction);
  await taskSubmitted({ submission: draft, task, student }, transaction);
  await audit(ctx, again ? 'submission.resubmitted' : 'submission.submitted', 'submission', draft.id, { taskId: task.id, submissionNumber: draft.submissionNumber, isLate }, transaction);
  return draft;
});
