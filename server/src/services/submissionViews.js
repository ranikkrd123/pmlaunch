import { Op } from 'sequelize';
import { Evaluation, FEEDBACK_FIELDS, Submission, User } from '../models/index.js';
import { dayEnd, dayStart } from '../utils/dates.js';
import { notFound } from '../utils/errors.js';
import { presentTaskRef, taskTree } from './assignments.js';
import { presentFile } from './uploads.js';

const EVALUATION_INCLUDE = { model: Evaluation, as: 'evaluations', include: ['scores', 'feedback', { model: User, as: 'reviewer', paranoid: false }] };

export const presentEvaluation = (e) => ({
  id: e.id, version: e.version, status: e.status, isCurrent: e.isCurrent, decision: e.decision, totalMarks: Number(e.totalMarks), maxMarks: Number(e.maxMarks),
  changeReason: e.changeReason, finalizedAt: e.finalizedAt, reviewer: e.reviewer?.fullName,
  scores: [...(e.scores ?? [])].sort((a, b) => a.sortOrder - b.sortOrder || a.id - b.id)
    .map((s) => ({ id: s.id, criterionId: s.criterionId, name: s.criterionName, maxMarks: Number(s.maxMarks), marks: s.marks == null ? null : Number(s.marks) })),
  feedback: e.feedback ? Object.fromEntries(FEEDBACK_FIELDS.map((f) => [f, e.feedback[f]])) : null,
});
const summary = (s) => ({
  id: s.id, assignmentId: s.assignmentUserId, submissionNumber: s.submissionNumber, status: s.status, isLate: s.isLate, submittedAt: s.submittedAt, reviewedAt: s.reviewedAt,
});

export async function listSubmissions({ userId, taskId, status, evaluated, from, to, page, pageSize, ...content }) {
  const submittedAt = { ...(from && { [Op.gte]: dayStart(from) }), ...(to && { [Op.lte]: dayEnd(to) }) };
  const { rows, count } = await Submission.findAndCountAll({
    where: { status: status || (evaluated ? ['revision_required', 'approved'] : { [Op.ne]: 'draft' }), ...(userId && { userId }), ...(taskId && { taskId }), ...((from || to) && { submittedAt }) },
    include: [taskTree(content), { model: User, as: 'user', required: true, paranoid: false }, { model: Evaluation, as: 'evaluations', where: { isCurrent: true, status: 'final' }, required: false }],
    distinct: true, order: [['submittedAt', 'DESC'], ['id', 'DESC']], limit: pageSize, offset: (page - 1) * pageSize,
  });
  return {
    items: rows.map((s) => ({
      ...summary(s), task: presentTaskRef(s.task), user: { id: s.user.id, fullName: s.user.fullName },
      totalMarks: s.evaluations[0] ? Number(s.evaluations[0].totalMarks) : null, maxMarks: s.evaluations[0] ? Number(s.evaluations[0].maxMarks) : null,
    })),
    total: count, page, pageSize,
  };
}

/** Full submission. Students get only their own rows, never drafts of an evaluation. */
export async function getSubmission(id, { userId } = {}) {
  const s = await Submission.findOne({
    where: { id, status: { [Op.ne]: 'draft' }, ...(userId && { userId }) },
    include: [taskTree({}, { include: ['questions', 'criteria'] }), 'answers', 'files', EVALUATION_INCLUDE, { model: User, as: 'user', paranoid: false }],
  });
  if (!s) throw notFound('Submission');
  const history = await Submission.findAll({
    where: { assignmentUserId: s.assignmentUserId, status: { [Op.ne]: 'draft' } },
    include: [{ model: Evaluation, as: 'evaluations', where: { isCurrent: true, status: 'final' }, required: false }], order: [['submissionNumber', 'DESC']],
  });
  const evaluations = s.evaluations.filter((e) => !userId || e.status === 'final').sort((a, b) => b.version - a.version).map(presentEvaluation);
  return {
    ...summary(s), studentNotes: s.studentNotes, task: { ...presentTaskRef(s.task), instructions: s.task.instructions, assignment: s.task.assignment, expectedSubmission: s.task.expectedSubmission, passingMarks: s.task.passingMarks == null ? null : Number(s.task.passingMarks), expectedDurationMin: s.task.expectedDurationMin, expectedDurationMax: s.task.expectedDurationMax },
    criteria: [...s.task.criteria].sort((a, b) => a.sortOrder - b.sortOrder || a.id - b.id).map((c) => ({ id: c.id, name: c.name, maxMarks: Number(c.maxMarks) })),
    user: { id: s.user.id, fullName: s.user.fullName, email: s.user.email },
    answers: [...s.answers].sort((a, b) => a.id - b.id).map((a) => ({ id: a.id, questionText: a.questionText, answerText: a.answerText })),
    files: s.files.map(presentFile),
    evaluation: evaluations.find((e) => e.isCurrent) ?? null,
    previousEvaluations: evaluations.filter((e) => !e.isCurrent),
    history: history.map((h) => ({ ...summary(h), totalMarks: h.evaluations[0] ? Number(h.evaluations[0].totalMarks) : null, maxMarks: h.evaluations[0] ? Number(h.evaluations[0].maxMarks) : null })),
  };
}
