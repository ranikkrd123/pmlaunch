import { Op, literal } from 'sequelize';
import { ActivityLog, AssignmentUser, Evaluation, FEEDBACK_FIELDS, Submission, SubmissionFile, User } from '../models/index.js';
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

// The newest version of each piece of work, so that a version that was already replaced does not ask for attention again.
const NEWEST = literal("`Submission`.`submission_number` = (SELECT MAX(x.submission_number) FROM submissions x WHERE x.assignment_user_id = `Submission`.`assignment_user_id` AND x.status <> 'draft')");
const VIEWS = { pending: ['submitted', 'under_review'], revision: ['revision_required'], approved: ['approved'] };

export async function listSubmissions({ userId, taskId, status, evaluated, view, from, to, page, pageSize, ...content }) {
  const submittedAt = { ...(from && { [Op.gte]: dayStart(from) }), ...(to && { [Op.lte]: dayEnd(to) }) };
  const { rows, count } = await Submission.findAndCountAll({
    where: { ...(view && { [Op.and]: NEWEST }), status: VIEWS[view] ?? (status || (evaluated ? ['revision_required', 'approved'] : { [Op.ne]: 'draft' })), ...(userId && { userId }), ...(taskId && { taskId }), ...((from || to) && { submittedAt }) },
    include: [taskTree({ kind: 'all', ...content }), { model: User, as: 'user', required: true, paranoid: false }, { model: Evaluation, as: 'evaluations', where: { isCurrent: true, status: 'final' }, required: false }],
    distinct: true, order: view === 'pending' ? [['submittedAt', 'ASC'], ['id', 'ASC']] : [['submittedAt', 'DESC'], ['id', 'DESC']], // the longest wait comes first
    limit: pageSize, offset: (page - 1) * pageSize,
  });
  const videos = new Set((await SubmissionFile.findAll({ where: { submissionId: rows.map((s) => s.id), kind: 'video' }, attributes: ['submissionId'] })).map((f) => f.submissionId));
  return {
    items: rows.map((s) => ({
      ...summary(s), hasVideo: videos.has(s.id), task: presentTaskRef(s.task), user: { id: s.user.id, fullName: s.user.fullName },
      totalMarks: s.evaluations[0] ? Number(s.evaluations[0].totalMarks) : null, maxMarks: s.evaluations[0] ? Number(s.evaluations[0].maxMarks) : null,
    })),
    total: count, page, pageSize,
  };
}

/** Full submission. Students get only their own rows, never drafts of an evaluation. */
export async function getSubmission(id, { userId } = {}) {
  const s = await Submission.findOne({
    where: { id, status: { [Op.ne]: 'draft' }, ...(userId && { userId }) },
    include: [taskTree({ kind: 'all' }, { include: ['questions', 'criteria'] }), 'answers', 'files', EVALUATION_INCLUDE, { model: User, as: 'user', paranoid: false }],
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

/** How many pieces of work are in each tab of the review page, with the same filters. */
export async function reviewSummary({ userId, from, to, ...content }) {
  const filters = { userId, from, to, ...content, page: 1, pageSize: 1 };
  const [pending, revision, approved, overdue] = await Promise.all([
    ...Object.keys(VIEWS).map(async (view) => (await listSubmissions({ ...filters, view })).total),
    AssignmentUser.count({ where: { status: 'overdue', ...(userId && { userId }) }, include: [taskTree({ kind: 'all', ...content }), { model: User, as: 'user', required: true }] }),
  ]);
  return { pending, revision, approved, overdue };
}
/** Everything that was recorded about all versions of one piece of work, newest first. The log is only ever added to. */
export async function submissionLog(id) {
  const s = await Submission.findByPk(id);
  if (!s) throw notFound('Submission');
  const ids = (await Submission.findAll({ where: { assignmentUserId: s.assignmentUserId }, attributes: ['id', 'submissionNumber'] }));
  const number = new Map(ids.map((x) => [String(x.id), x.submissionNumber]));
  const rows = await ActivityLog.findAll({ where: { entityType: 'submission', entityId: [...number.keys()] }, include: { model: User, as: 'user', paranoid: false }, order: [['id', 'DESC']], limit: 100 });
  return rows.map((l) => ({ id: l.id, attempt: number.get(l.entityId), action: l.action, userName: l.user?.fullName ?? 'System', createdAt: l.createdAt, before: l.details?.before?.total ?? null, after: l.details?.after?.total ?? null, reason: l.details?.reason ?? null }));
}
