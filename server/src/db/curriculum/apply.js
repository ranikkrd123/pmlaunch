import { Op } from 'sequelize';
import { ActivityLog, AssignmentUser, Criterion, Day, Phase, Program, Question, Task } from '../../models/index.js';
import { audit } from '../../services/audit.js';
import { PHASES, PROGRAM } from './index.js';

const ACTION = 'program.curriculum_applied';
const FILLABLE = ['learningObjectives', 'explanation', 'examples', 'activity', 'assignment', 'videoInstructions', 'expectedSubmission', 'passingMarks', 'estimatedMinutes'];

/**
 * Writes the approved 90-day curriculum into a program. Safe to run again.
 * First run: phases, day titles and untouched starter tasks are brought in line with the curriculum.
 * Later runs, tasks an administrator has edited and tasks a student has started: only empty fields are filled.
 */
export async function applyCurriculum(programId, adminId, transaction) {
  const options = { transaction };
  let program = programId ? await Program.findByPk(programId, options) : await Program.findOne({ where: { title: PROGRAM.title }, ...options });
  if (programId && !program) throw new Error(`Program ${programId} does not exist`);
  program ??= await Program.create({ ...PROGRAM, status: 'published', createdBy: adminId }, options);
  const firstRun = !(await ActivityLog.count({ where: { action: ACTION, entityId: String(program.id) }, ...options }));
  const report = { programId: program.id, created: 0, replaced: 0, filled: 0, unchanged: 0, days: 0 };

  if (firstRun) await program.update({ description: PROGRAM.description, durationDays: PROGRAM.durationDays }, options);
  const phases = await Phase.findAll({ where: { programId: program.id }, order: ['sortOrder', 'id'], ...options });
  const days = new Map((await Day.findAll({ where: { programId: program.id }, include: 'tasks', ...options })).map((d) => [d.dayNumber, d]));

  for (const [sortOrder, def] of PHASES.entries()) {
    let phase = phases[sortOrder];
    if (!phase) phase = await Phase.create({ programId: program.id, title: def.title, sortOrder }, options);
    else if (firstRun) await phase.update({ title: def.title, sortOrder }, options);

    for (const { dayNumber, title, task, questions, criteria } of def.days) {
      let day = days.get(dayNumber);
      if (!day) { day = await Day.create({ programId: program.id, phaseId: phase.id, dayNumber, title, status: 'published' }, options); day.tasks = []; report.days += 1; }
      else if (firstRun) await day.update({ phaseId: phase.id, title, status: 'published' }, options);

      const [current] = [...day.tasks].sort((a, b) => a.sortOrder - b.sortOrder || a.id - b.id);
      const started = current && await AssignmentUser.count({ where: { taskId: current.id, startedAt: { [Op.ne]: null } }, ...options });
      const edited = current && +current.updatedAt !== +current.createdAt;
      if (current && (!firstRun || started || edited)) {
        const patch = Object.fromEntries(FILLABLE.filter((k) => current[k] == null && task[k] != null).map((k) => [k, task[k]]));
        if (patch.passingMarks > Number(current.maxMarks)) delete patch.passingMarks;
        if (Object.keys(patch).length) { await current.update(patch, options); report.filled += 1; } else report.unchanged += 1;
        continue;
      }
      const values = { ...task, status: 'published', sortOrder: 0, createdBy: adminId, trainingDayId: day.id };
      if (current) {
        await current.update({ ...values, dueInDays: null }, options);
        await Question.destroy({ where: { taskId: current.id }, ...options });
        await Criterion.destroy({ where: { taskId: current.id }, ...options });
        report.replaced += 1;
      } else report.created += 1;
      const taskId = current?.id ?? (await Task.create(values, options)).id;
      await Question.bulkCreate(questions.map((questionText, n) => ({ taskId, questionText, isRequired: true, sortOrder: n })), options);
      await Criterion.bulkCreate(criteria.map((c, n) => ({ ...c, taskId, sortOrder: n })), options);
    }
  }
  await audit({ userId: adminId }, ACTION, 'program', program.id, report, transaction);
  return report;
}
