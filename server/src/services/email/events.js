// Turns things that happen in the platform into e-mails. Every function writes to the queue in the caller's transaction.
import { AssignmentUser, Day, Enrollment, Phase, Program, User } from '../../models/index.js';
import { dayNo, dayText } from '../../utils/dates.js';
import { taskTree } from '../assignments.js';
import { progressOf } from '../programs.js';
import { queueAdmins, queueEmail } from './queue.js';

export const planRows = (userId, programId, transaction) => AssignmentUser.findAll({ where: { userId }, include: [taskTree({ programId })], transaction });
const round = (n) => Math.round(n * 10) / 10;
/** Average and best score in percent of tasks that have marks. */
export function scoresOf(rows) {
  const scores = rows.filter((r) => r.finalScore != null).map((r) => Number(r.finalScore));
  return { averageScore: scores.length ? round(scores.reduce((a, b) => a + b, 0) / scores.length) : null, bestScore: scores.length ? round(Math.max(...scores)) : null };
}
const isDone = (r) => ['completed', 'approved'].includes(r.status);
const taskInfo = async (task, transaction) => ({ title: task.title, day: await Day.findByPk(task.trainingDayId, { transaction }) });

export async function studentCreated(user, transaction) {
  await welcome(user, transaction);
  await queueAdmins('admin_student_created', { studentId: user.id, studentName: user.fullName, email: user.email }, { key: user.id, related: ['user', user.id], transaction });
}
/** Also used when an account that never signed in is activated later. */
export async function welcome(user, transaction) {
  if (user.status !== 'active') return;
  const enrollments = await Enrollment.findAll({ where: { userId: user.id }, include: { model: Program, as: 'program', required: true }, transaction });
  await queueEmail('welcome', user, { email: user.email, programs: enrollments.map((e) => e.program.title) }, { key: user.id, related: ['user', user.id], transaction });
}

export async function programAssigned(userId, programId, transaction) {
  const enrollment = await Enrollment.findOne({ where: { userId, programId }, include: [{ model: Program, as: 'program', required: true }, { model: User, as: 'user', required: true }], transaction });
  const rows = await planRows(userId, programId, transaction);
  if (!enrollment || !rows.length) return; // a program without published tasks has nothing to announce yet
  const { program, user } = enrollment;
  const info = { programId, programTitle: program.title, startDate: enrollment.startDate };
  const options = { key: enrollment.id, related: ['enrollment', enrollment.id], transaction };
  await queueEmail('program_assigned', user, { ...info, durationDays: program.durationDays, unlockMode: enrollment.unlockMode, firstTaskAt: new Date(Math.min(...rows.map((r) => +r.availableAt))) }, options);
  await queueAdmins('admin_program_assigned', { ...info, studentId: userId, studentName: user.fullName }, options);
}

/** `pauseId` makes each pause and each continuation its own message. */
export async function programStatus(plan, paused, pauseId, transaction) {
  const { nextUnlockAt } = progressOf(await planRows(plan.userId, plan.programId, transaction), plan);
  await queueEmail('program_status', plan.user, { programId: plan.programId, programTitle: plan.program.title, paused, nextTaskAt: nextUnlockAt }, { key: `${paused ? 'pause' : 'resume'}-${pauseId ?? Date.now()}`, related: ['enrollment', plan.id], transaction });
}

export async function taskSubmitted({ submission, task, student }, transaction) {
  const { day } = await taskInfo(task, transaction);
  const data = { submissionId: submission.id, dayNumber: dayNo(day), title: task.title, submittedAt: submission.submittedAt, submissionNumber: submission.submissionNumber, isLate: submission.isLate };
  const options = { key: submission.id, related: ['submission', submission.id], transaction };
  await queueEmail('submission_received', student, data, options);
  await queueAdmins(submission.submissionNumber > 1 ? 'admin_task_resubmitted' : 'admin_task_submitted', { ...data, studentName: student.fullName }, options);
}

export async function taskReviewed({ submission, row, task, evaluation, feedback, approved }, transaction) {
  const { day } = await taskInfo(task, transaction);
  const user = await User.findByPk(submission.userId, { transaction });
  const data = { submissionId: submission.id, assignmentId: row.id, programId: day.programId, dayNumber: dayNo(day), title: task.title, totalMarks: Number(evaluation.totalMarks), maxMarks: Number(evaluation.maxMarks), feedback };
  const options = { key: submission.id, related: ['submission', submission.id], transaction };
  if (!approved) { await queueEmail('revision_required', user, { ...data, dueAt: row.dueAt }, options); return; }
  if (day.kind === 'assessment') { await queueEmail('task_approved', user, data, options); return; }

  const enrollment = await Enrollment.findOne({ where: { userId: user.id, programId: day.programId }, include: { model: Program, as: 'program' }, transaction });
  const rows = await planRows(user.id, day.programId, transaction);
  const progress = progressOf(rows, enrollment);
  await queueEmail('task_approved', user, {
    ...data, nextTaskAt: progress.nextUnlockAt, ...(enrollment && { completedDays: progress.approved, totalDays: progress.totalDays, completionPercent: progress.completionPercent }),
  }, options);
  if (enrollment) await milestones({ user, enrollment, rows, phaseId: day.phaseId }, transaction);
}

/** Phase and program completion. The keys make each of them a one-time message, whatever is corrected later. */
async function milestones({ user, enrollment, rows, phaseId }, transaction) {
  const { program, programId } = enrollment;
  const inPhase = rows.filter((r) => r.task.day.phaseId === phaseId);
  if (!inPhase.length || !inPhase.every(isDone)) return;
  const phases = await Phase.findAll({ where: { programId }, order: ['sortOrder', 'id'], transaction });
  const index = phases.findIndex((x) => x.id === phaseId);
  const admin = { studentId: user.id, programId, studentName: user.fullName };
  const phase = { phaseTitle: phases[index].title, ...scoresOf(inPhase) };
  const inPhaseKey = { key: `${enrollment.id}-${phaseId}`, related: ['phase', phaseId], transaction };
  await queueEmail('phase_completed', user, { programId, programTitle: program.title, ...phase, completedTasks: inPhase.length, nextPhase: phases[index + 1]?.title ?? null }, inPhaseKey);
  await queueAdmins('admin_phase_completed', { ...admin, ...phase }, inPhaseKey);

  if (!rows.every(isDone) || new Set(rows.map((r) => r.task.day.dayNumber)).size < program.durationDays) return;
  const whole = { programTitle: program.title, ...scoresOf(rows) };
  const options = { key: enrollment.id, related: ['enrollment', enrollment.id], transaction };
  await queueEmail('program_completed', user, { ...whole, programId, durationDays: program.durationDays, completedAt: new Date(), completedTasks: rows.length }, options);
  await queueAdmins('admin_program_completed', { ...admin, ...whole }, options);
}

/** `rows` are the tasks that became overdue in this run; one message per student. */
export async function tasksOverdue(rows, transaction) {
  const byStudent = Map.groupBy ? Map.groupBy(rows, (r) => r.userId) : rows.reduce((m, r) => m.set(r.userId, [...(m.get(r.userId) ?? []), r]), new Map());
  for (const list of byStudent.values()) {
    await queueAdmins('admin_task_overdue', { studentId: list[0].userId, studentName: list[0].user.fullName, items: list.map((r) => dayText(r.task.day, r.task.title)) },
      { key: `${list[0].id}-${+list[0].dueAt}`, related: ['user', list[0].userId], transaction });
  }
}
