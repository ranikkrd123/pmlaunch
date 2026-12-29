import { Op } from 'sequelize';
import { AssignmentUser, Enrollment, Evaluation, Program, Submission, SubmissionAnswer, SubmissionFile, Task, Upload } from '../models/index.js';
import { localDate } from '../utils/dates.js';
import { notFound } from '../utils/errors.js';
import { presentAssignment, taskTree, visibleTo } from './assignments.js';
import { presentTask } from './content.js';
import { progressOf } from './programs.js';
import { presentEnrollment } from './users.js';
import { presentFile } from './uploads.js';
import { getSettings } from './settings.js';
import { loadWork, summarize } from './analytics.js';
import { DOCUMENT_FORMATS } from '../storage/probe.js';

export const OPEN = ['assigned', 'in_progress', 'overdue', 'revision_required'];
const GROUPS = { pending: OPEN, review: ['submitted', 'under_review'], completed: ['approved', 'completed'] };

export async function listMyTasks(userId, { group, status, programId, page, pageSize }) {
  const { rows, count } = await AssignmentUser.findAndCountAll({
    where: { ...visibleTo(userId), ...(group && { status: GROUPS[group] }), ...(status && { status }) },
    include: taskTree({ programId, kind: 'all' }), order: [['availableAt', 'DESC'], ['id', 'DESC']], limit: pageSize, offset: (page - 1) * pageSize,
  });
  return { items: rows.map(presentAssignment), total: count, page, pageSize };
}

export async function getMyTask(userId, id) {
  const row = await AssignmentUser.findOne({ where: { id, ...visibleTo(userId) }, include: taskTree({ kind: 'all' }, { include: ['questions', 'resources', 'criteria'] }) });
  if (!row) throw notFound('Task');
  const submissions = await Submission.findAll({ where: { assignmentUserId: row.id }, order: [['submissionNumber', 'DESC']] });
  const draft = submissions.find((s) => s.status === 'draft');
  const sent = submissions.filter((s) => s.status !== 'draft');
  const settings = await getSettings();
  const byOrder = (list) => [...list].sort((a, b) => a.sortOrder - b.sortOrder || a.id - b.id);
  row.task.questions = byOrder(row.task.questions);
  row.task.criteria = byOrder(row.task.criteria);

  let work = null;
  if (draft) {
    const [answers, files, uploads] = await Promise.all([
      SubmissionAnswer.findAll({ where: { submissionId: draft.id } }),
      SubmissionFile.findAll({ where: { submissionId: draft.id }, order: ['id'] }),
      Upload.findAll({ where: { submissionId: draft.id, status: 'uploading', expiresAt: { [Op.gt]: new Date() } } }),
    ]);
    work = {
      submissionNumber: draft.submissionNumber, studentNotes: draft.studentNotes, savedAt: draft.updatedAt,
      answers: answers.filter((a) => a.questionId).map((a) => ({ questionId: a.questionId, answerText: a.answerText })),
      files: files.map(presentFile),
      pendingUploads: uploads.map((u) => ({ id: u.id, kind: u.kind, originalName: u.originalName, totalSize: Number(u.totalSize) })),
    };
  }
  const revision = row.status === 'revision_required' ? sent[0]?.id ?? null : null;
  return {
    ...presentAssignment(row), task: { ...presentAssignment(row).task, ...presentTask(row.task), status: undefined },
    canEdit: OPEN.includes(row.status), draft: work, revisionOf: revision,
    submissions: sent.map((s) => ({ id: s.id, submissionNumber: s.submissionNumber, status: s.status, submittedAt: s.submittedAt, isLate: s.isLate })),
    limits: { maxVideoMb: settings.maxVideoMb, maxDocumentMb: settings.maxDocumentMb, videoFormats: settings.allowedVideoFormats, documentFormats: Object.keys(DOCUMENT_FORMATS) },
  };
}

export async function myPrograms(userId) {
  const [enrollments, work] = await Promise.all([
    Enrollment.findAll({ where: { userId }, include: { model: Program, as: 'program', required: true, where: { status: { [Op.ne]: 'draft' } } } }),
    loadWork({ userId, includeLocked: true }),
  ]);
  const now = new Date();
  return enrollments.map((e) => {
    const own = work.filter((w) => w.task.day.programId === e.programId);
    return { ...presentEnrollment(e), description: e.program.description, durationDays: e.program.durationDays, progress: { ...summarize(own), ...progressOf(own, e, now), openTasks: own.filter((w) => !w.onHold && w.availableAt <= now && OPEN.includes(w.status)).length } };
  });
}

/** Locked days show their title and opening date only; content stays on the server. */
export async function calendar(userId, programId) {
  const now = new Date();
  const work = await loadWork({ userId, programId, includeLocked: true });
  return work.sort((a, b) => a.task.day.dayNumber - b.task.day.dayNumber || a.id - b.id).map((w) => {
    const locked = w.onHold || w.availableAt > now;
    return {
      id: locked ? null : w.id, date: w.onHold ? null : localDate(w.availableAt), dayNumber: w.task.day.dayNumber, title: locked ? w.task.day.title : w.task.title,
      phaseId: w.task.day.phaseId, phaseTitle: w.task.day.phase.title, status: locked ? 'locked' : w.status, dueAt: locked ? null : w.dueAt, availableAt: w.onHold ? null : w.availableAt, onHold: w.onHold,
      ...(!locked && { score: w.finalScore == null ? null : Number(w.finalScore) }),
    };
  });
}

export async function dashboard(userId) {
  const today = localDate(new Date());
  const [rows, programs, latest] = await Promise.all([
    AssignmentUser.findAll({ where: visibleTo(userId), include: taskTree({ kind: 'all' }), order: [['availableAt', 'DESC'], ['id', 'DESC']] }),
    myPrograms(userId),
    Evaluation.findOne({
      where: { status: 'final', isCurrent: true }, order: [['finalizedAt', 'DESC']],
      include: { model: Submission, as: 'submission', required: true, where: { userId }, include: { model: Task, as: 'task' } },
    }),
  ]);
  const items = rows.map(presentAssignment);
  const open = items.filter((i) => OPEN.includes(i.status));
  const submissions = await Submission.findAll({ where: { userId, status: { [Op.ne]: 'draft' } }, include: { model: Task, as: 'task' }, order: [['submittedAt', 'DESC']], limit: 5 });
  return {
    summary: summarize(rows.filter((r) => r.task.day.kind === 'training')), programs,
    today: items.filter((i) => localDate(i.availableAt) === today),
    pending: open.filter((i) => localDate(i.availableAt) !== today).slice(0, 6),
    completed: items.filter((i) => i.status === 'completed').slice(0, 5),
    deadlines: open.filter((i) => i.dueAt && i.dueAt > new Date()).sort((a, b) => a.dueAt - b.dueAt).slice(0, 5),
    submissions: submissions.map((s) => ({ id: s.id, title: s.task.title, submissionNumber: s.submissionNumber, status: s.status, submittedAt: s.submittedAt })),
    latestEvaluation: latest && {
      submissionId: latest.submissionId, title: latest.submission.task.title, totalMarks: Number(latest.totalMarks), maxMarks: Number(latest.maxMarks), decision: latest.decision, finalizedAt: latest.finalizedAt,
    },
  };
}
