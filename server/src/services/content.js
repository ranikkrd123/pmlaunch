import { Op } from 'sequelize';
import {
  Assignment, AssignmentUser, Criterion, Day, Phase, Program, Question, Resource, Task, sequelize,
} from '../models/index.js';
import { dayNo } from '../utils/dates.js';
import { badRequest, conflict, invalid, notFound } from '../utils/errors.js';
import { audit } from './audit.js';
import { syncSchedule } from './schedule.js';

const tx = (fn) => sequelize.transaction(fn);
const find = async (Model, id, what, options) => {
  const row = await Model.findByPk(id, options);
  if (!row) throw notFound(what);
  return row;
};
export const TASK_CHILDREN = ['questions', 'resources', 'criteria'];
const DAY_CONTEXT = { model: Day, as: 'day', include: ['phase', 'program'] };
const CHILD_ORDER = TASK_CHILDREN.map((as) => [{ questions: Question, resources: Resource, criteria: Criterion }[as], as]);
const childOrder = [...CHILD_ORDER.filter(([, as]) => as !== 'resources').flatMap((c) => [[{ model: c[0], as: c[1] }, 'sortOrder', 'ASC'], [{ model: c[0], as: c[1] }, 'id', 'ASC']])];

export const presentResource = (r) => ({ id: r.id, title: r.title, type: r.type, url: r.url, originalName: r.originalName, sizeBytes: r.sizeBytes == null ? null : Number(r.sizeBytes) });
export const presentTask = (t) => ({
  id: t.id, title: t.title, description: t.description, learningObjectives: t.learningObjectives, explanation: t.explanation, examples: t.examples,
  instructions: t.instructions, activity: t.activity, assignment: t.assignment, videoInstructions: t.videoInstructions, expectedSubmission: t.expectedSubmission,
  passingMarks: t.passingMarks == null ? null : Number(t.passingMarks),
  submissionType: t.submissionType, expectedDurationMin: t.expectedDurationMin, expectedDurationMax: t.expectedDurationMax,
  maxMarks: Number(t.maxMarks), estimatedMinutes: t.estimatedMinutes, availableFrom: t.availableFrom, dueAt: t.dueAt, dueInDays: t.dueInDays,
  status: t.status, trainingDayId: t.trainingDayId,
  ...(t.day && {
    day: { id: t.day.id, kind: t.day.kind, dayNumber: dayNo(t.day), title: t.day.title, status: t.day.status },
    ...(t.day.phase && { phase: { id: t.day.phase.id, title: t.day.phase.title } }),
    ...(t.day.program && { program: { id: t.day.program.id, title: t.day.program.title, status: t.day.program.status } }),
  }),
  ...(t.questions && { questions: t.questions.map((q) => ({ id: q.id, questionText: q.questionText, isRequired: q.isRequired })) }),
  ...(t.criteria && { criteria: t.criteria.map((c) => ({ id: c.id, name: c.name, maxMarks: Number(c.maxMarks) })) }),
  ...(t.resources && { resources: t.resources.map(presentResource) }),
});

const isTraining = (day) => day.kind === 'training'; // the final assessment is managed on its own page

// ---- programs ----
export async function listPrograms() {
  const programs = await Program.findAll({ order: [['createdAt', 'DESC']], include: ['phases', 'days', 'enrollments'] });
  return programs.map((p) => ({
    id: p.id, title: p.title, description: p.description, durationDays: p.durationDays, status: p.status, createdAt: p.createdAt,
    phaseCount: p.phases.length, dayCount: p.days.filter(isTraining).length, publishedDayCount: p.days.filter((d) => isTraining(d) && d.status === 'published').length, studentCount: p.enrollments.length,
  }));
}

export async function getProgram(id) {
  const program = await find(Program, id, 'Program', {
    include: { model: Phase, as: 'phases', include: { model: Day, as: 'days', include: { model: Task, as: 'tasks', attributes: ['id', 'title', 'status', 'submissionType', 'maxMarks', 'sortOrder'] } } },
    order: [[{ model: Phase, as: 'phases' }, 'sortOrder'], [{ model: Phase, as: 'phases' }, { model: Day, as: 'days' }, 'dayNumber']],
  });
  return program;
}

export const createProgram = (input, ctx) => tx(async (transaction) => {
  const program = await Program.create({ ...input, status: input.status ?? 'draft', createdBy: ctx.userId }, { transaction });
  await audit(ctx, 'program.created', 'program', program.id, { title: program.title }, transaction);
  return program;
});
export const updateProgram = (id, input, ctx) => tx(async (transaction) => {
  const program = await find(Program, id, 'Program', { transaction });
  await program.update(input, { transaction });
  await syncSchedule({ programId: program.id }, transaction);
  await audit(ctx, 'program.updated', 'program', id, input, transaction);
  return program;
});
export const deleteProgram = (id, ctx) => tx(async (transaction) => {
  const program = await find(Program, id, 'Program', { transaction });
  const started = await AssignmentUser.count({
    where: { startedAt: { [Op.ne]: null } },
    include: { model: Task, as: 'task', required: true, include: { model: Day, as: 'day', required: true, where: { programId: id } } }, transaction,
  });
  if (started) throw conflict('Students have already worked on this program. Archive it instead.');
  await program.destroy({ transaction });
  await syncSchedule({ programId: program.id }, transaction);
  await audit(ctx, 'program.deleted', 'program', id, { title: program.title }, transaction);
});

// ---- phases ----
export const createPhase = (input, ctx) => tx(async (transaction) => {
  await find(Program, input.programId, 'Program', { transaction });
  const sortOrder = ((await Phase.max('sortOrder', { where: { programId: input.programId }, transaction })) ?? -1) + 1;
  const phase = await Phase.create({ ...input, sortOrder }, { transaction });
  await audit(ctx, 'phase.created', 'phase', phase.id, { title: phase.title }, transaction);
  return phase;
});
export const updatePhase = (id, { title, description }, ctx) => tx(async (transaction) => {
  const phase = await find(Phase, id, 'Phase', { transaction });
  await phase.update({ title, description }, { transaction });
  await audit(ctx, 'phase.updated', 'phase', id, { title }, transaction);
  return phase;
});
export const deletePhase = (id, ctx) => tx(async (transaction) => {
  const phase = await find(Phase, id, 'Phase', { transaction });
  if (await Day.count({ where: { phaseId: id }, transaction })) throw conflict('Move or delete the days in this phase first');
  await phase.destroy({ transaction });
  await audit(ctx, 'phase.deleted', 'phase', id, { title: phase.title }, transaction);
});
const sameSet = (a, b) => a.length === b.length && new Set([...a, ...b]).size === a.length;
export const reorderPhases = (programId, ids, ctx) => tx(async (transaction) => {
  const phases = await Phase.findAll({ where: { programId }, transaction });
  if (!sameSet(ids, phases.map((p) => p.id))) throw badRequest('The phase list is out of date. Reload the page.');
  for (const p of phases) await p.update({ sortOrder: ids.indexOf(p.id) }, { transaction });
  await audit(ctx, 'phase.reordered', 'program', programId, null, transaction);
});

// ---- days ----
async function assertDaySlot({ programId, phaseId, dayNumber, ignoreId }, transaction) {
  const phase = await find(Phase, phaseId, 'Phase', { transaction });
  if (phase.programId !== programId) throw invalid('The phase belongs to another program', { phaseId: 'Choose a phase of this program' });
  const clash = await Day.findOne({ where: { programId, dayNumber, ...(ignoreId && { id: { [Op.ne]: ignoreId } }) }, transaction });
  if (clash) throw conflict(`Day ${dayNumber} already exists: ${clash.title}`, { fields: { dayNumber: 'Already used' } });
}
export const createDay = (input, ctx) => tx(async (transaction) => {
  await assertDaySlot(input, transaction);
  const day = await Day.create({ ...input, status: input.status ?? 'draft' }, { transaction });
  await audit(ctx, 'day.created', 'day', day.id, { dayNumber: day.dayNumber, title: day.title }, transaction);
  return day;
});
export const updateDay = (id, input, ctx) => tx(async (transaction) => {
  const day = await find(Day, id, 'Day', { transaction });
  if (!isTraining(day)) throw notFound('Day');
  await assertDaySlot({ programId: day.programId, phaseId: input.phaseId ?? day.phaseId, dayNumber: input.dayNumber ?? day.dayNumber, ignoreId: day.id }, transaction);
  const { programId: _ignored, ...patch } = input;
  await day.update(patch, { transaction });
  await syncSchedule({ programId: day.programId }, transaction);
  await audit(ctx, 'day.updated', 'day', id, patch, transaction);
  return day;
});
export const deleteDay = (id, ctx) => tx(async (transaction) => {
  const day = await find(Day, id, 'Day', { include: 'tasks', transaction });
  for (const task of day.tasks) await destroyTask(task, transaction);
  await day.destroy({ transaction });
  await audit(ctx, 'day.deleted', 'day', id, { dayNumber: day.dayNumber, title: day.title }, transaction);
});
/** The existing day numbers are kept and dealt out again in the new order. */
export const reorderDays = (programId, items, ctx) => tx(async (transaction) => {
  const days = await Day.findAll({ where: { programId, kind: 'training' }, transaction });
  if (!sameSet(items.map((i) => i.id), days.map((d) => d.id))) throw badRequest('The day list is out of date. Reload the page.');
  const phases = new Set((await Phase.findAll({ where: { programId }, transaction })).map((p) => p.id));
  if (items.some((i) => !phases.has(i.phaseId))) throw badRequest('Unknown phase');
  const numbers = days.map((d) => d.dayNumber).sort((a, b) => a - b);
  // Park the numbers first so the unique key is never violated half way.
  await sequelize.query('UPDATE training_days SET day_number = day_number + 20000 WHERE program_id = ? AND kind = \'training\'', { replacements: [programId], transaction });
  for (const [index, item] of items.entries()) {
    await Day.update({ dayNumber: numbers[index], phaseId: item.phaseId }, { where: { id: item.id }, transaction });
  }
  await syncSchedule({ programId }, transaction);
  await audit(ctx, 'day.reordered', 'program', programId, null, transaction);
});
export const duplicateDay = (id, { dayNumber, phaseId }, ctx) => tx(async (transaction) => {
  const day = await find(Day, id, 'Day', { include: { model: Task, as: 'tasks', include: TASK_CHILDREN }, transaction });
  if (!isTraining(day)) throw notFound('Day');
  const number = dayNumber ?? (await Day.max('dayNumber', { where: { programId: day.programId, kind: 'training' }, transaction })) + 1;
  const target = { programId: day.programId, phaseId: phaseId ?? day.phaseId, dayNumber: number };
  await assertDaySlot(target, transaction);
  const copy = await Day.create({ ...target, title: `${day.title} (copy)`.slice(0, 200), description: day.description, status: 'draft' }, { transaction });
  for (const task of day.tasks) await copyTask(task, copy.id, task.title, ctx, transaction);
  await audit(ctx, 'day.duplicated', 'day', copy.id, { from: day.id }, transaction);
  return copy;
});

// ---- tasks ----
const sum = (criteria) => Math.round(criteria.reduce((s, c) => s + Number(c.maxMarks), 0) * 100) / 100;

function assertPublishable(task, { questions, criteria }) {
  const fields = {};
  if (task.day?.kind === 'assessment' && !Number(task.passingMarks)) fields.passingMarks = 'A final assessment needs passing marks';
  if (!criteria.length) fields.criteria = 'Add at least one evaluation criterion';
  else if (sum(criteria) !== Number(task.maxMarks)) fields.criteria = `Criteria add up to ${sum(criteria)}, but maximum marks is ${Number(task.maxMarks)}`;
  if (!task.instructions?.trim() && !questions.length) fields.instructions = 'Add instructions or at least one question';
  if (Object.keys(fields).length) throw invalid(Object.values(fields)[0], fields);
}

async function syncChildren(Model, taskId, items, transaction, scope = {}) {
  const existing = await Model.findAll({ where: { taskId, ...scope }, transaction });
  const byId = new Map(existing.map((e) => [e.id, e]));
  const keep = new Set();
  for (const [sortOrder, { id, ...values }] of items.entries()) {
    const row = byId.get(id);
    if (row) { keep.add(id); await row.update({ ...values, sortOrder }, { transaction }); }
    else await Model.create({ ...values, ...scope, taskId, sortOrder }, { transaction });
  }
  const gone = existing.filter((e) => !keep.has(e.id)).map((e) => e.id);
  if (gone.length) await Model.destroy({ where: { id: gone }, transaction });
}

export async function getTask(id, transaction) {
  return find(Task, id, 'Task', { include: [...TASK_CHILDREN, DAY_CONTEXT], order: childOrder, transaction });
}

export async function listTasks({ programId, phaseId, dayId, status, q, page, pageSize }) {
  const { rows, count } = await Task.findAndCountAll({
    where: { ...(status && { status }), ...(q && { title: { [Op.like]: `%${q}%` } }), ...(dayId && { trainingDayId: dayId }) },
    include: { ...DAY_CONTEXT, required: true, where: { kind: 'training', ...(programId && { programId }), ...(phaseId && { phaseId }) }, include: ['phase', { model: Program, as: 'program', required: true }] },
    order: [[{ model: Day, as: 'day' }, 'programId'], [{ model: Day, as: 'day' }, 'dayNumber'], 'sortOrder', 'id'],
    limit: pageSize, offset: (page - 1) * pageSize,
  });
  return { items: rows.map(presentTask), total: count, page, pageSize };
}

// Fields a caller leaves out are not touched.
const splitTask = ({ questions, criteria, links, status, ...rest }) => ({
  values: Object.fromEntries(Object.entries(rest).filter(([, v]) => v !== undefined)), questions, criteria, links, status,
});

export const createTask = (input, ctx) => tx(async (transaction) => {
  const { values, questions, criteria, links, status } = splitTask(input);
  const day = await find(Day, values.trainingDayId, 'Day', { transaction });
  const sortOrder = await Task.count({ where: { trainingDayId: day.id }, transaction });
  const task = await Task.create({ ...values, status: 'draft', sortOrder, createdBy: ctx.userId }, { transaction });
  await syncChildren(Question, task.id, questions, transaction);
  await syncChildren(Criterion, task.id, criteria, transaction);
  for (const l of links) await Resource.create({ title: l.title, url: l.url, type: 'link', taskId: task.id }, { transaction });
  await audit(ctx, 'task.created', 'task', task.id, { title: task.title }, transaction);
  if (status === 'published') await publish(task.id, ctx, transaction);
  return getTask(task.id, transaction);
});

export const updateTask = (id, input, ctx) => tx(async (transaction) => {
  const task = await find(Task, id, 'Task', { transaction });
  const { values, questions, criteria, links, status } = splitTask(input);
  const day = await find(Day, values.trainingDayId, 'Day', { transaction });
  const oldDay = await Day.findByPk(task.trainingDayId, { transaction });
  if (day.programId !== oldDay.programId && await hasStudentWork(id, transaction)) throw conflict('Students have started this task, so it cannot move to another program');
  if (day.kind !== oldDay.kind) throw conflict('A task cannot move between the training days and the final assessment');
  await task.update(values, { transaction });
  await syncChildren(Question, id, questions, transaction);
  await syncChildren(Criterion, id, criteria, transaction);
  const keep = links.filter((l) => l.id).map((l) => l.id);
  await Resource.destroy({ where: { taskId: id, type: 'link', id: { [Op.notIn]: keep } }, transaction });
  for (const l of links) {
    if (l.id) await Resource.update({ title: l.title, url: l.url }, { where: { id: l.id, taskId: id, type: 'link' }, transaction });
    else await Resource.create({ title: l.title, url: l.url, type: 'link', taskId: id }, { transaction });
  }
  await audit(ctx, 'task.updated', 'task', id, { title: task.title }, transaction);
  if (status === 'published') await publish(id, ctx, transaction);
  else {
    if (task.status === 'published') await audit(ctx, 'task.unpublished', 'task', id, null, transaction);
    await task.update({ status: 'draft' }, { transaction });
    await syncSchedule({ programId: oldDay.programId }, transaction);
  }
  if (day.programId !== oldDay.programId) await syncSchedule({ programId: oldDay.programId }, transaction);
  return getTask(id, transaction);
});

/** Publishing a task also publishes the day and program that contain it; otherwise students would not see it. */
async function publish(id, ctx, transaction) {
  const task = await getTask(id, transaction);
  assertPublishable(task, task);
  const first = task.status !== 'published';
  await task.update({ status: 'published' }, { transaction });
  if (task.day.status !== 'published') await task.day.update({ status: 'published' }, { transaction });
  if (task.day.program.status !== 'published') await task.day.program.update({ status: 'published' }, { transaction });
  await syncSchedule({ programId: task.day.programId }, transaction);
  if (first) await audit(ctx, 'task.published', 'task', id, { title: task.title }, transaction);
}
export const setTaskStatus = (id, status, ctx) => tx(async (transaction) => {
  if (status === 'published') return publish(id, ctx, transaction);
  const task = await getTask(id, transaction);
  await task.update({ status }, { transaction });
  await syncSchedule({ programId: task.day.programId }, transaction);
  await audit(ctx, 'task.unpublished', 'task', id, { title: task.title }, transaction);
});

const hasStudentWork = (taskId, transaction) => AssignmentUser.count({ where: { taskId, startedAt: { [Op.ne]: null } }, transaction });
async function destroyTask(task, transaction) {
  if (await hasStudentWork(task.id, transaction)) throw conflict(`Students have already worked on "${task.title}". Unpublish it instead.`);
  await AssignmentUser.destroy({ where: { taskId: task.id }, transaction });
  await Assignment.destroy({ where: { taskId: task.id }, transaction });
  await task.destroy({ transaction });
}
export const deleteTask = (id, ctx) => tx(async (transaction) => {
  const task = await find(Task, id, 'Task', { transaction });
  await destroyTask(task, transaction);
  await audit(ctx, 'task.deleted', 'task', id, { title: task.title }, transaction);
});

async function copyTask(task, trainingDayId, title, ctx, transaction) {
  const plain = (row, ...drop) => {
    const { id, taskId, createdAt, updatedAt, ...rest } = row.get({ plain: true });
    for (const k of drop) delete rest[k];
    return rest;
  };
  const copy = await Task.create({
    ...plain(task, 'day', ...TASK_CHILDREN), trainingDayId, title: title.slice(0, 200), status: 'draft', availableFrom: null, dueAt: null, createdBy: ctx.userId,
  }, { transaction });
  // Uploaded reference files are shared by key; stored files are never deleted, so copies stay valid.
  for (const [Model, as] of CHILD_ORDER) await Model.bulkCreate(task[as].map((c) => ({ ...plain(c), taskId: copy.id })), { transaction });
  return copy;
}
export const duplicateTask = (id, ctx) => tx(async (transaction) => {
  const task = await getTask(id, transaction);
  const copy = await copyTask(task, task.trainingDayId, `${task.title} (copy)`, ctx, transaction);
  await audit(ctx, 'task.duplicated', 'task', copy.id, { from: id }, transaction);
  return getTask(copy.id, transaction);
});

// ---- single questions (Questions page) ----
export async function listQuestions({ taskId, programId, q, page, pageSize }) {
  const { rows, count } = await Question.findAndCountAll({
    where: { ...(taskId && { taskId }), ...(q && { questionText: { [Op.like]: `%${q}%` } }) },
    include: { model: Task, as: 'task', required: true, include: { model: Day, as: 'day', required: true, where: { kind: 'training', ...(programId && { programId }) }, include: { model: Program, as: 'program', required: true } } },
    order: [['taskId', 'ASC'], ['sortOrder', 'ASC']], limit: pageSize, offset: (page - 1) * pageSize,
  });
  return {
    items: rows.map((r) => ({ id: r.id, taskId: r.taskId, questionText: r.questionText, isRequired: r.isRequired, taskTitle: r.task.title, dayNumber: r.task.day.dayNumber, programTitle: r.task.day.program.title })),
    total: count, page, pageSize,
  };
}
export const createQuestion = (input, ctx) => tx(async (transaction) => {
  await find(Task, input.taskId, 'Task', { transaction });
  const sortOrder = ((await Question.max('sortOrder', { where: { taskId: input.taskId }, transaction })) ?? -1) + 1;
  const row = await Question.create({ ...input, sortOrder }, { transaction });
  await audit(ctx, 'question.created', 'task', input.taskId, { questionId: row.id }, transaction);
  return row;
});
export const updateQuestion = (id, { questionText, isRequired }, ctx) => tx(async (transaction) => {
  const row = await find(Question, id, 'Question', { transaction });
  await row.update({ questionText, isRequired }, { transaction });
  await audit(ctx, 'question.updated', 'task', row.taskId, { questionId: id }, transaction);
  return row;
});
export const deleteQuestion = (id, ctx) => tx(async (transaction) => {
  const row = await find(Question, id, 'Question', { transaction });
  await row.destroy({ transaction });
  await audit(ctx, 'question.deleted', 'task', row.taskId, { questionText: row.questionText }, transaction);
});
