// The final assessment of a program and the rules for finishing it. Its parts are ordinary tasks on a separate assessment day,
// so uploads, revisions, marks, versions and the activity log work exactly as they do for the training days.
import { Op, QueryTypes } from 'sequelize';
import { FINAL_ASSESSMENT, PASS_PERCENT } from '../db/finalAssessment.js';
import { Assignment, AssignmentUser, Certificate, Criterion, Day, Enrollment, Program, Question, Submission, Task, User, sequelize } from '../models/index.js';
import { localDate } from '../utils/dates.js';
import { conflict, invalid, notFound } from '../utils/errors.js';
import { taskTree } from './assignments.js';
import { audit } from './audit.js';
import { queueAdmins, queueEmail } from './email/queue.js';
import { notify, notifyAdmins } from './notifications.js';
import { progressOf } from './programs.js';
import { getSettings, saveSettings } from './settings.js';

const DAY_NUMBER = 1001; // above every number an administrator can give to a training day
const DONE = ['completed', 'approved'];
const round = (n) => Math.round(n * 100) / 100;
const mean = (list) => (list.length ? round(list.reduce((a, b) => a + b, 0) / list.length) : null);

// ---- rules ----
export const RULES = { opensWhen: 'all_approved', minTrainingAverage: 0, minAssessmentAverage: PASS_PERCENT, assessmentWeight: 50, signatoryName: null };
export const getRules = async (programId, transaction) => ({ ...RULES, ...(await getSettings(transaction))[`completion.${programId}`] });
export const saveRules = (programId, patch, ctx) => sequelize.transaction(async (transaction) => {
  if (!(await Program.findByPk(programId, { transaction }))) throw notFound('Program');
  const before = await getRules(programId, transaction);
  const after = { ...before, ...patch };
  await saveSettings({ [`completion.${programId}`]: after }, transaction);
  await audit(ctx, 'assessment.rules_changed', 'program', programId, { before, after }, transaction);
});

// ---- content ----
const assessmentDay = (programId, transaction) => Day.findOne({ where: { programId, kind: 'assessment' }, include: { model: Task, as: 'tasks', include: ['criteria'] }, transaction });
export const createAssessment = (programId, ctx) => sequelize.transaction(async (transaction) => {
  const program = await Program.findByPk(programId, { transaction, lock: transaction.LOCK.UPDATE });
  if (!program) throw notFound('Program');
  if (await assessmentDay(programId, transaction)) throw conflict('This program already has a final assessment');
  const day = await Day.create({ programId, kind: 'assessment', dayNumber: DAY_NUMBER, title: 'Final assessment', status: 'published' }, { transaction });
  for (const [sortOrder, a] of FINAL_ASSESSMENT.entries()) {
    const task = await Task.create({
      trainingDayId: day.id, assessmentKey: a.key, isMandatory: true, title: a.title, submissionType: a.type, learningObjectives: a.objective, instructions: a.instructions,
      expectedSubmission: a.expected ?? 'Written answers to all questions.', estimatedMinutes: a.minutes, expectedDurationMin: a.video ? a.video[0] * 60 : null, expectedDurationMax: a.video ? a.video[1] * 60 : null,
      maxMarks: 100, passingMarks: PASS_PERCENT, status: 'published', sortOrder, createdBy: ctx.userId,
    }, { transaction });
    await Question.bulkCreate(a.questions.map((questionText, i) => ({ taskId: task.id, questionText, isRequired: true, sortOrder: i })), { transaction });
    await Criterion.bulkCreate(a.criteria.map(([name, maxMarks], i) => ({ taskId: task.id, name, maxMarks, sortOrder: i })), { transaction });
  }
  await audit(ctx, 'assessment.created', 'program', programId, { parts: FINAL_ASSESSMENT.length }, transaction);
});
export const updatePart = (taskId, { isMandatory, passingMarks }, ctx) => sequelize.transaction(async (transaction) => {
  const task = await Task.findByPk(taskId, { include: 'day', transaction });
  if (task?.day.kind !== 'assessment') throw notFound('Assessment');
  if (passingMarks > Number(task.maxMarks)) throw invalid('The passing marks are higher than the maximum', { passingMarks: `At most ${Number(task.maxMarks)}` });
  const before = { isMandatory: task.isMandatory, passingMarks: Number(task.passingMarks) };
  await task.update({ isMandatory, passingMarks }, { transaction });
  await audit(ctx, 'assessment.part_changed', 'task', taskId, { before, after: { isMandatory, passingMarks } }, transaction);
});

// ---- opening ----
/** Assigned, opened and approved training days per student and program, counted by the database. */
export const trainingTotals = ({ userId, programId } = {}, transaction) => sequelize.query(
  `SELECT au.user_id AS userId, d.program_id AS programId, p.duration_days AS durationDays, COUNT(DISTINCT d.id) AS days, COUNT(*) AS total,
     SUM(au.status IN ('completed','approved')) AS approved, SUM(au.on_hold = 0 AND au.available_at <= :now) AS opened
   FROM task_assignment_users au JOIN tasks t ON t.id = au.task_id JOIN training_days d ON d.id = t.training_day_id JOIN training_programs p ON p.id = d.program_id
   JOIN user_program_enrollments e ON e.user_id = au.user_id AND e.program_id = d.program_id JOIN users u ON u.id = au.user_id AND u.deleted_at IS NULL
   WHERE d.kind = 'training' ${userId ? 'AND au.user_id = :userId' : ''} ${programId ? 'AND d.program_id = :programId' : ''}
   GROUP BY au.user_id, d.program_id, p.duration_days`,
  { type: QueryTypes.SELECT, replacements: { now: new Date().toISOString().slice(0, 19).replace('T', ' '), userId, programId }, transaction },
).then((rows) => rows.map((r) => Object.fromEntries(Object.entries(r).map(([k, v]) => [k, Number(v)]))));
export const allApproved = (t) => t.days >= t.durationDays && t.approved === t.total;

/** Opens the parts for students who reached the end of the training. Can run at any time and as often as wanted. */
export async function openAssessments({ userId, programId } = {}, transaction) {
  if (!transaction) return sequelize.transaction((t) => openAssessments({ userId, programId }, t));
  const days = await Day.findAll({
    where: { kind: 'assessment', status: 'published', ...(programId && { programId }) },
    include: [{ model: Task, as: 'tasks', where: { status: 'published' }, required: true }, { model: Program, as: 'program', required: true, where: { status: 'published' } }], transaction,
  });
  for (const day of days) {
    const rules = await getRules(day.programId, transaction);
    const totals = await trainingTotals({ userId, programId: day.programId }, transaction);
    const ready = totals.filter((t) => (rules.opensWhen === 'all_open' ? t.days >= t.durationDays && t.opened === t.total : allApproved(t))).map((t) => t.userId);
    if (!ready.length) continue;
    const plans = await Enrollment.findAll({ where: { userId: ready, programId: day.programId, status: 'active' }, include: { model: User, as: 'user', required: true, where: { status: 'active' } }, transaction });
    const existing = new Set((await AssignmentUser.findAll({ where: { userId: ready, taskId: day.tasks.map((t) => t.id) }, attributes: ['userId', 'taskId'], transaction })).map((r) => `${r.userId}:${r.taskId}`));
    const missing = plans.flatMap((p) => day.tasks.filter((t) => !existing.has(`${p.userId}:${t.id}`)).map((t) => ({ userId: p.userId, taskId: t.id })));
    if (!missing.length) continue;
    const now = new Date();
    const headers = new Map();
    for (const { id } of day.tasks) {
      if (!missing.some((m) => m.taskId === id)) continue;
      const [header] = await Assignment.findOrCreate({ where: { taskId: id, source: 'schedule' }, transaction });
      headers.set(id, header.id);
    }
    await AssignmentUser.bulkCreate(missing.map((m) => ({ ...m, assignmentId: headers.get(m.taskId), isManual: true, availableAt: now, unlockNotifiedAt: now })), { ignoreDuplicates: true, transaction });
    for (const plan of plans.filter((p) => missing.some((m) => m.userId === p.userId))) {
      const parts = missing.filter((m) => m.userId === plan.userId).length;
      await notify(plan.userId, { type: 'final_assessment', title: 'Final assessment available', body: `${day.program.title}: ${parts} ${parts === 1 ? 'part' : 'parts'} to complete.`, link: '/final-assessment', dedupeKey: `assessment:${plan.id}:${Math.max(...missing.map((m) => m.taskId))}` }, transaction);
      await queueEmail('final_assessment_available', plan.user, { programTitle: day.program.title, parts }, { key: `${plan.id}-${Math.max(...missing.map((m) => m.taskId))}`, related: ['enrollment', plan.id], transaction });
    }
  }
}

// ---- completion ----
/** The complete check list for one student. `ready` is true only when every single point is met. */
export async function completionOf(userId, programId, transaction) {
  const plan = await Enrollment.findOne({ where: { userId, programId }, include: [{ model: Program, as: 'program', required: true, paranoid: false }, { model: User, as: 'user', required: true }], transaction });
  if (!plan) throw notFound('Program assignment');
  const [rules, all, day] = [await getRules(programId, transaction), await AssignmentUser.findAll({ where: { userId }, include: [taskTree({ programId, kind: 'all' })], transaction }), await assessmentDay(programId, transaction)];
  const training = all.filter((r) => r.task.day.kind === 'training');
  const exam = new Map(all.filter((r) => r.task.day.kind === 'assessment').map((r) => [r.taskId, r]));
  const latest = new Map((await Submission.findAll({ where: { assignmentUserId: [...exam.values()].map((r) => r.id), status: { [Op.ne]: 'draft' } }, order: ['submissionNumber'], transaction })).map((s) => [s.assignmentUserId, s.id]));
  const progress = progressOf(training, plan);

  const parts = (day?.tasks ?? []).filter((t) => t.status === 'published' || exam.has(t.id)).sort((a, b) => a.sortOrder - b.sortOrder || a.id - b.id).map((t) => {
    const row = exam.get(t.id);
    const passPercent = round((Number(t.passingMarks) / Number(t.maxMarks)) * 100);
    const score = row && DONE.includes(row.status) && row.finalScore != null ? Number(row.finalScore) : null;
    return {
      taskId: t.id, key: t.assessmentKey, title: t.title, submissionType: t.submissionType, estimatedMinutes: t.estimatedMinutes, isMandatory: t.isMandatory, passPercent,
      assignmentId: row?.id ?? null, status: row?.status ?? 'locked', score, passed: score != null && score >= passPercent, submissionId: latest.get(row?.id) ?? null,
    };
  });
  const mandatory = parts.filter((p) => p.isMandatory);
  const waiting = all.filter((r) => ['submitted', 'under_review'].includes(r.status)).length;
  const revisions = all.filter((r) => r.status === 'revision_required').length;
  const scores = (rows) => rows.filter((r) => DONE.includes(r.status) && r.finalScore != null).map((r) => Number(r.finalScore));
  const trainingAverage = mean(scores(training));
  const assessmentAverage = mean(mandatory.filter((p) => p.score != null).map((p) => p.score));
  const passed = mandatory.filter((p) => p.passed).length;
  const needed = plan.program.durationDays;
  const checks = [
    { key: 'training', label: `All ${needed} training days approved`, ok: progress.approved >= needed && progress.approved === progress.totalDays, detail: `${progress.approved} of ${Math.max(needed, progress.totalDays)}` },
    { key: 'assessments', label: 'All mandatory final assessments passed', ok: mandatory.length > 0 && passed === mandatory.length, detail: mandatory.length ? `${passed} of ${mandatory.length}` : 'Not set up yet' },
    { key: 'reviews', label: 'No submission is waiting for review', ok: waiting === 0, detail: `${waiting} waiting` },
    { key: 'revisions', label: 'No revision is open', ok: revisions === 0, detail: `${revisions} open` },
    { key: 'assessment_average', label: `Assessment average of at least ${rules.minAssessmentAverage}%`, ok: assessmentAverage != null && assessmentAverage >= rules.minAssessmentAverage, detail: assessmentAverage == null ? 'No marks yet' : `${assessmentAverage}%` },
    ...(rules.minTrainingAverage ? [{ key: 'training_average', label: `Training average of at least ${rules.minTrainingAverage}%`, ok: trainingAverage != null && trainingAverage >= rules.minTrainingAverage, detail: trainingAverage == null ? 'No marks yet' : `${trainingAverage}%` }] : []),
  ];
  const ready = checks.every((c) => c.ok);
  const finished = all.map((r) => r.completedAt).filter(Boolean);
  const weight = rules.assessmentWeight / 100;
  return {
    plan, rules, checks, ready, parts, trainingAverage, assessmentAverage, trainingApproved: progress.approved, trainingDays: Math.max(needed, progress.totalDays), opened: exam.size > 0,
    finalScore: ready ? round((trainingAverage ?? assessmentAverage) * (1 - weight) + assessmentAverage * weight) : null,
    completionDate: ready ? localDate(new Date(Math.max(...finished))) : null,
  };
}
const presentCertificate = (c) => c && { id: c.id, number: c.certificateNumber, issuedAt: c.issuedAt };
export async function presentCompletion(userId, programId) {
  const { plan, ...c } = await completionOf(userId, programId);
  const certificate = await Certificate.findOne({ where: { userId, programId, active: true } });
  return { userId, studentName: plan.user.fullName, programId, programTitle: plan.program.title, ...c, rules: { ...c.rules, signatoryName: undefined }, certificate: presentCertificate(certificate) };
}
export async function myAssessments(userId) {
  const plans = await Enrollment.findAll({ where: { userId }, include: { model: Program, as: 'program', required: true, where: { status: 'published' } } });
  const list = await Promise.all(plans.map((p) => presentCompletion(userId, p.programId)));
  return list.filter((c) => c.parts.length || c.certificate).map(({ userId: _u, studentName: _s, ...c }) => ({ ...c, parts: c.parts.map(({ key: _k, ...p }) => p) }));
}
/** Overview for the administrator: content, rules and where every student stands. */
export async function assessmentOverview(programId) {
  const program = await Program.findByPk(programId);
  if (!program) throw notFound('Program');
  const [day, rules, totals, plans, certificates] = await Promise.all([
    assessmentDay(programId), getRules(programId), trainingTotals({ programId }),
    Enrollment.findAll({ where: { programId }, include: { model: User, as: 'user', required: true } }), Certificate.findAll({ where: { programId, active: true } }),
  ]);
  const tasks = [...(day?.tasks ?? [])].sort((a, b) => a.sortOrder - b.sortOrder || a.id - b.id);
  const rows = tasks.length ? await AssignmentUser.findAll({ where: { taskId: tasks.map((t) => t.id) } }) : [];
  const needed = tasks.filter((t) => t.isMandatory && t.status === 'published');
  const students = [];
  for (const p of plans) {
    const t = totals.find((x) => x.userId === p.userId);
    const own = rows.filter((r) => r.userId === p.userId);
    const passed = needed.filter((n) => own.some((r) => r.taskId === n.id && DONE.includes(r.status) && Number(r.finalScore) >= (Number(n.passingMarks) / Number(n.maxMarks)) * 100)).length;
    const certificate = presentCertificate(certificates.find((c) => c.userId === p.userId));
    // The full check costs several queries, so it only runs for students who can be ready at all.
    const ready = !certificate && t && allApproved(t) && needed.length > 0 && passed === needed.length ? (await completionOf(p.userId, programId)).ready : false;
    students.push({ userId: p.userId, fullName: p.user.fullName, approvedDays: t?.approved ?? 0, totalDays: t?.total ?? 0, opened: own.length > 0, waiting: own.filter((r) => ['submitted', 'under_review'].includes(r.status)).length, passed, mandatory: needed.length, ready, certificate: certificate ?? null });
  }
  return {
    program: { id: program.id, title: program.title, durationDays: program.durationDays }, exists: Boolean(day), rules, students: students.sort((a, b) => b.ready - a.ready || b.approvedDays - a.approvedDays),
    parts: tasks.map((t) => ({ taskId: t.id, title: t.title, submissionType: t.submissionType, status: t.status, isMandatory: t.isMandatory, maxMarks: Number(t.maxMarks), passingMarks: Number(t.passingMarks) })),
  };
}

/** After an approval: opens the assessment, or tells the administrators once that a certificate can be issued. */
export async function afterApproval(userId, programId, transaction) {
  await openAssessments({ userId, programId }, transaction);
  if (!(await assessmentDay(programId, transaction)) || !(await Enrollment.count({ where: { userId, programId }, transaction }))) return;
  const [totals] = await trainingTotals({ userId, programId }, transaction);
  if (!totals || !allApproved(totals)) return;
  const c = await completionOf(userId, programId, transaction);
  if (!c.ready || await Certificate.count({ where: { userId, programId, active: true }, transaction })) return;
  const data = { studentId: userId, programId, studentName: c.plan.user.fullName, programTitle: c.plan.program.title, finalScore: c.finalScore };
  await notifyAdmins({ type: 'certificate_ready', title: 'Certificate ready to approve', body: `${data.studentName}: ${data.programTitle}`, link: `/admin/users/${userId}/programs/${programId}/completion`, dedupeKey: `certificate-ready:${c.plan.id}` }, transaction);
  await queueAdmins('admin_certificate_ready', data, { key: c.plan.id, related: ['enrollment', c.plan.id], transaction });
}
