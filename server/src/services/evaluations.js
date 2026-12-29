import { AssignmentUser, Criterion, Evaluation, EvaluationScore, FEEDBACK_FIELDS, Feedback, Submission, Task, sequelize } from '../models/index.js';
import { conflict, invalid, notFound } from '../utils/errors.js';
import { afterApproval } from './assessment.js';
import { audit } from './audit.js';
import { taskReviewed } from './email/events.js';
import { notify } from './notifications.js';

const round = (n) => Math.round(n * 100) / 100;
const percent = (e) => (Number(e.maxMarks) ? round((Number(e.totalMarks) / Number(e.maxMarks)) * 100) : 0);

async function lockSubmission(id, transaction) {
  const found = await Submission.findByPk(id, { transaction });
  if (!found || found.status === 'draft') throw notFound('Submission');
  const row = await AssignmentUser.findByPk(found.assignmentUserId, { transaction, lock: transaction.LOCK.UPDATE });
  const submission = await Submission.findByPk(id, { transaction, lock: transaction.LOCK.UPDATE });
  return { submission, row };
}

/** Validates marks against the criteria and works out the total. The client never sends a total. */
function scoreRows(criteria, scores, complete) {
  const given = new Map(scores.map((s) => [s.criterionId, s.marks]));
  const fields = {};
  for (const id of given.keys()) if (!criteria.some((c) => c.id === id)) throw invalid('A criterion does not belong to this task. Reload the page.');
  const rows = criteria.map((c) => {
    const marks = given.get(c.id) ?? null;
    if (marks !== null && (marks < 0 || marks > Number(c.maxMarks))) fields[`criterion_${c.id}`] = `${c.name}: marks must be between 0 and ${Number(c.maxMarks)}`;
    if (marks === null && complete) fields[`criterion_${c.id}`] = `${c.name}: enter marks`;
    return { criterionId: c.id, criterionName: c.name, maxMarks: Number(c.maxMarks), marks, sortOrder: c.sortOrder };
  });
  if (Object.keys(fields).length) throw invalid(Object.values(fields)[0], fields);
  return { rows, totalMarks: round(rows.reduce((s, r) => s + (r.marks ?? 0), 0)), maxMarks: round(rows.reduce((s, r) => s + r.maxMarks, 0)) };
}

const cleanFeedback = (f = {}) => Object.fromEntries(FEEDBACK_FIELDS.map((k) => [k, f[k]?.trim() || null]));
const requireFeedback = (f) => {
  if (!Object.values(f).some(Boolean)) throw invalid('Write feedback before you finish the evaluation', { feedback: 'Fill in at least one feedback field' });
};
const loadCriteria = (taskId, transaction) => Criterion.findAll({ where: { taskId }, order: ['sortOrder', 'id'], transaction });
const snapshot = (e, rows) => ({ total: Number(e.totalMarks), max: Number(e.maxMarks), scores: Object.fromEntries(rows.map((r) => [r.criterionName, r.marks == null ? null : Number(r.marks)])) });

async function writeEvaluation(evaluation, { rows, totalMarks, maxMarks }, feedback, reviewerId, transaction) {
  await evaluation.update({ totalMarks, maxMarks, reviewerId }, { transaction });
  await EvaluationScore.destroy({ where: { evaluationId: evaluation.id }, transaction });
  await EvaluationScore.bulkCreate(rows.map((r) => ({ ...r, evaluationId: evaluation.id })), { transaction });
  const [fb, created] = await Feedback.findOrCreate({ where: { evaluationId: evaluation.id }, defaults: feedback, transaction });
  if (!created) await fb.update(feedback, { transaction });
}

export const startReview = (id, ctx) => sequelize.transaction(async (transaction) => {
  const { submission, row } = await lockSubmission(id, transaction);
  if (submission.status !== 'submitted') return;
  await submission.update({ status: 'under_review', reviewStartedAt: new Date() }, { transaction });
  await row.update({ status: 'under_review' }, { transaction });
  await audit(ctx, 'evaluation.review_started', 'submission', id, null, transaction);
});

/** Saves the working evaluation. With a decision it also closes the review. */
export const evaluate = (id, { scores, feedback: input, decision, revisionDueAt }, ctx) => sequelize.transaction(async (transaction) => {
  const { submission, row } = await lockSubmission(id, transaction);
  if (!['submitted', 'under_review'].includes(submission.status)) throw conflict('This submission has already been evaluated. Use "Change marks" to correct it.');
  const scored = scoreRows(await loadCriteria(submission.taskId, transaction), scores, Boolean(decision));
  const feedback = cleanFeedback(input);
  if (decision) requireFeedback(feedback);
  const task = await Task.findByPk(submission.taskId, { include: 'day', transaction });
  if (decision === 'approved' && task.day.kind === 'assessment' && scored.totalMarks < Number(task.passingMarks)) {
    throw conflict(`This final assessment needs at least ${Number(task.passingMarks)} marks to be approved. Request a revision instead.`, { code: 'BELOW_PASSING_MARKS' });
  }

  let evaluation = await Evaluation.findOne({ where: { submissionId: id, status: 'draft' }, include: 'scores', transaction });
  const before = evaluation ? snapshot(evaluation, evaluation.scores) : null;
  evaluation ??= await Evaluation.create({ submissionId: id, reviewerId: ctx.userId, version: 1, status: 'draft', isCurrent: true }, { transaction });
  await writeEvaluation(evaluation, scored, feedback, ctx.userId, transaction);
  const after = snapshot(evaluation, scored.rows);

  const now = new Date();
  if (!decision) {
    const patch = { status: 'under_review', reviewStartedAt: submission.reviewStartedAt ?? now };
    await submission.update(patch, { transaction });
    await row.update({ status: 'under_review' }, { transaction });
    await audit(ctx, 'evaluation.draft_saved', 'submission', id, { before, after }, transaction);
    return;
  }

  await evaluation.update({ status: 'final', decision, finalizedAt: now }, { transaction });
  await submission.update({ status: decision, reviewedAt: now, reviewStartedAt: submission.reviewStartedAt ?? now }, { transaction });
  const approved = decision === 'approved';
  await row.update(approved
    ? { status: 'completed', completedAt: now, finalScore: percent(evaluation) }
    : { status: 'revision_required', finalScore: percent(evaluation), dueAt: revisionDueAt ?? null, dueRemindedAt: null }, { transaction });
  await audit(ctx, approved ? 'evaluation.approved' : 'evaluation.revision_requested', 'submission', id, { version: evaluation.version, before, after }, transaction);

  const link = `/my-submissions/${id}`;
  await notify(submission.userId, {
    type: 'evaluated', title: 'Feedback received', body: `${task.title}: ${after.total} / ${after.max}`, link, dedupeKey: `evaluated:${id}`,
    push: false, // the next notice carries the result, so a phone rings once
  }, transaction);
  // No marks in these texts: they can appear on a locked screen.
  await notify(submission.userId, approved
    ? { type: 'approved', title: 'Feedback received: task approved', body: `${task.title}. Open it to see your marks.`, link, dedupeKey: `approved:${id}` }
    : { type: 'revision', title: 'Feedback received: revision required', body: `${task.title}. Read the feedback and send it again.`, link: `/my-tasks/${row.id}`, dedupeKey: `revision:${id}` }, transaction);
  await taskReviewed({ submission, row, task, evaluation, feedback, approved }, transaction);
  if (approved) await afterApproval(submission.userId, task.day.programId, transaction);
});

/** Corrects a finished evaluation by adding a new version. The decision does not change. */
export const amend = (id, { scores, feedback: input, reason }, ctx) => sequelize.transaction(async (transaction) => {
  const { submission, row } = await lockSubmission(id, transaction);
  const current = await Evaluation.findOne({ where: { submissionId: id, isCurrent: true, status: 'final' }, include: ['scores', 'feedback'], transaction });
  if (!current) throw conflict('This submission has not been evaluated yet');
  const feedback = cleanFeedback(input);
  requireFeedback(feedback);

  // Marks are corrected against the criteria used at the time, even if the task changed since.
  const criteria = current.scores.map((s) => ({ id: s.id, name: s.criterionName, maxMarks: s.maxMarks, sortOrder: s.sortOrder }));
  const { rows, totalMarks, maxMarks } = scoreRows(criteria, scores.map((s) => ({ criterionId: s.scoreId, marks: s.marks })), true);
  const source = new Map(current.scores.map((s) => [s.id, s.criterionId]));
  const linked = rows.map((r) => ({ ...r, criterionId: source.get(r.criterionId) }));

  await current.update({ isCurrent: false }, { transaction });
  const next = await Evaluation.create({
    submissionId: id, reviewerId: ctx.userId, version: current.version + 1, status: 'final', isCurrent: true,
    decision: current.decision, changeReason: reason, finalizedAt: new Date(),
  }, { transaction });
  await writeEvaluation(next, { rows: linked, totalMarks, maxMarks }, feedback, ctx.userId, transaction);

  const last = await Submission.findOne({ where: { assignmentUserId: row.id, status: ['revision_required', 'approved'] }, order: [['submissionNumber', 'DESC']], transaction });
  if (last.id === submission.id) await row.update({ finalScore: percent(next) }, { transaction });
  await audit(ctx, 'evaluation.marks_changed', 'submission', id, { reason, version: next.version, before: snapshot(current, current.scores), after: snapshot(next, linked) }, transaction);
  const task = await Task.findByPk(submission.taskId, { include: 'day', transaction, paranoid: false });
  if (current.decision === 'approved') await afterApproval(submission.userId, task.day.programId, transaction);
  await notify(submission.userId, {
    type: 'evaluated', title: 'Feedback updated', body: `${task.title}. Your marks were corrected.`, link: `/my-submissions/${id}`, dedupeKey: `amended:${id}:${next.version}`,
  }, transaction);
});
