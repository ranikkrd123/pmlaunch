import { Op } from 'sequelize';
import { AiEligibility, AssignmentUser, Enrollment, Program, User, sequelize } from '../models/index.js';
import { zone } from '../utils/dates.js';
import { badRequest, conflict, notFound } from '../utils/errors.js';
import { audit } from './audit.js';
import { programAssigned, studentCreated, welcome } from './email/events.js';
import { passwordChanged, revokeTokens } from './passwordTokens.js';
import { hashPassword, revokeSessions } from './auth.js';
import { avatarUrl } from './media.js';
import { ROLE } from './notifications.js';
import { changePlan } from './programs.js';
import { syncSchedule } from './schedule.js';

const roleName = { [ROLE.ADMIN]: 'super_admin', [ROLE.STUDENT]: 'student' };
export const presentUser = (u) => ({
  id: u.id, fullName: u.fullName, email: u.email, phone: u.phone, role: roleName[u.roleId], status: u.status,
  avatarUrl: avatarUrl(u), createdAt: u.createdAt, lastLoginAt: u.lastLoginAt,
  ...(u.enrollments && { enrollments: u.enrollments.filter((e) => e.program).map(presentEnrollment) }),
});
export const presentEnrollment = (e) => ({
  id: e.id, programId: e.programId, programTitle: e.program?.title, startDate: e.startDate, unlockMode: e.unlockMode, unlockTime: e.unlockTime, status: e.status,
});
const withEnrollments = { model: Enrollment, as: 'enrollments', include: { model: Program, as: 'program', attributes: ['id', 'title'] } };

export async function findStudent(id, transaction) {
  const user = await User.findOne({ where: { id, roleId: ROLE.STUDENT }, include: withEnrollments, transaction });
  if (!user) throw notFound('Student');
  return user;
}

export async function listUsers({ q, status, page, pageSize }) {
  const { rows, count } = await User.findAndCountAll({
    where: {
      roleId: ROLE.STUDENT, ...(status && { status }),
      ...(q && { [Op.or]: ['fullName', 'email', 'phone'].map((f) => ({ [f]: { [Op.like]: `%${q}%` } })) }),
    },
    include: withEnrollments, distinct: true, order: [['createdAt', 'DESC'], ['id', 'DESC']], limit: pageSize, offset: (page - 1) * pageSize,
  });
  return { items: rows.map(presentUser), total: count, page, pageSize };
}

async function assertEmailFree(email, ignoreId) {
  const clash = await User.findOne({ where: { email, ...(ignoreId && { id: { [Op.ne]: ignoreId } }) }, paranoid: false });
  if (clash) throw conflict('Another account already uses this email', { fields: { email: 'Already in use' } });
}

export async function createUser({ password, enrollments = [], ...input }, ctx) {
  await assertEmailFree(input.email);
  const passwordHash = await hashPassword(password);
  return sequelize.transaction(async (transaction) => {
    const user = await User.create({ ...input, passwordHash, roleId: ROLE.STUDENT, status: input.status ?? 'active' }, { transaction });
    for (const e of enrollments) await createEnrollment(user.id, e, ctx, transaction);
    if (enrollments.length) await syncSchedule({ userId: user.id }, transaction);
    await audit(ctx, 'user.created', 'user', user.id, { email: user.email }, transaction);
    await studentCreated(user, transaction);
    for (const e of enrollments) await programAssigned(user.id, e.programId, transaction);
    return findStudent(user.id, transaction);
  });
}

export async function updateUser(id, input, ctx) {
  await assertEmailFree(input.email, id);
  return sequelize.transaction(async (transaction) => {
    const user = await findStudent(id, transaction);
    const from = user.status;
    await user.update(input, { transaction });
    if (input.status === 'inactive') { await revokeSessions(id, { transaction }); await revokeTokens(id, transaction); }
    if (from === 'inactive' && !user.lastLoginAt) await welcome(user, transaction);
    await audit(ctx, from !== user.status ? `user.${user.status === 'active' ? 'activated' : 'deactivated'}` : 'user.updated', 'user', id, null, transaction);
    return user;
  });
}

export async function resetPassword(id, password, ctx) {
  const user = await findStudent(id);
  const passwordHash = await hashPassword(password);
  await sequelize.transaction(async (transaction) => {
    await User.update({ passwordHash }, { where: { id }, transaction });
    await revokeSessions(id, { transaction });
    await revokeTokens(id, transaction);
    await passwordChanged(user, { byAdmin: true }, transaction);
    await audit(ctx, 'user.password_reset', 'user', id, null, transaction);
  });
}

export const deleteUser = (id, ctx) => sequelize.transaction(async (transaction) => {
  const user = await findStudent(id, transaction);
  if (await AssignmentUser.count({ where: { userId: id, startedAt: { [Op.ne]: null } }, transaction })) {
    throw conflict('This student has training history. Deactivate the account instead.');
  }
  await AssignmentUser.destroy({ where: { userId: id }, transaction });
  await Enrollment.destroy({ where: { userId: id }, transaction });
  await AiEligibility.destroy({ where: { userId: id }, transaction }); // no reason to keep the date of birth
  await revokeSessions(id, { transaction });
  await audit(ctx, 'user.deleted', 'user', id, { email: user.email }, transaction);
  await user.update({ email: `deleted-${id}-${user.email}`.slice(0, 190) }, { transaction }); // frees the address for reuse
  await user.destroy({ transaction });
});

async function createEnrollment(userId, { programId, ...values }, ctx, transaction) {
  if (!(await Program.findByPk(programId, { transaction }))) throw badRequest('Unknown training program');
  await Enrollment.create({ userId, programId, ...values, status: 'active', timezone: zone, assignedBy: ctx?.userId }, { transaction });
}
/** Adds a program or changes its dates. Pausing has its own operation, because it also moves the schedule. */
export const enroll = (userId, input, ctx) => sequelize.transaction(async (transaction) => {
  await findStudent(userId, transaction);
  if (await Enrollment.count({ where: { userId, programId: input.programId }, transaction })) return changePlan(userId, input.programId, input, ctx, transaction);
  await createEnrollment(userId, input, ctx, transaction);
  await syncSchedule({ userId }, transaction);
  await audit(ctx, 'enrollment.saved', 'user', userId, input, transaction);
  await programAssigned(userId, input.programId, transaction);
  return undefined;
});
export const unenroll = (userId, programId, ctx) => sequelize.transaction(async (transaction) => {
  if (!(await Enrollment.destroy({ where: { userId, programId }, transaction }))) throw notFound('Enrollment');
  await syncSchedule({ userId }, transaction);
  await audit(ctx, 'enrollment.removed', 'user', userId, { programId }, transaction);
});
