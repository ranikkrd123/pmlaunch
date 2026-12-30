// Who may use AI. Google's terms allow the Gemini API only from 18 years on, so an administrator checks a document,
// enters the date of birth from it, and this server works out the age. A student cannot declare it, and no row means no AI.
import { DateTime } from 'luxon';
import { AiEligibility, User, sequelize } from '../../models/index.js';
import { localNow } from '../../utils/dates.js';
import { HttpError, invalid } from '../../utils/errors.js';
import { audit } from '../audit.js';
import { findStudent } from '../users.js';

export const ADULT = 18;
export const METHODS = ['id_in_person', 'id_video_call', 'official_record'];
export const AGE_TEXT = 'AI is only for students aged 18 or older. Your trainer has to check your age first.';

/** Born on 29 February: 18 on 1 March, never a day too early. */
export function isAdult(dateOfBirth, now = localNow()) {
  const born = DateTime.fromISO(dateOfBirth, { zone: now.zone });
  if (!born.isValid) return false;
  let birthday = born.plus({ years: ADULT });
  if (born.month === 2 && born.day === 29 && birthday.day !== 29) birthday = birthday.plus({ days: 1 });
  return now.startOf('day') >= birthday;
}
export async function isEligible(userId, transaction) {
  const row = await AiEligibility.findByPk(userId, { transaction });
  return Boolean(row && isAdult(row.dateOfBirth));
}
export async function requireAdult(userId) {
  if (!(await isEligible(userId))) throw new HttpError(403, AGE_TEXT, { code: 'AI_AGE_NOT_VERIFIED' });
}

/** For administrators only. */
export async function getEligibility(userId) {
  await findStudent(userId);
  const row = await AiEligibility.findByPk(userId, { include: [{ model: User, as: 'verifier', paranoid: false }] });
  return { eligible: Boolean(row && isAdult(row.dateOfBirth)), dateOfBirth: row?.dateOfBirth ?? null, method: row?.method ?? null, verifiedAt: row?.verifiedAt ?? null, verifiedBy: row?.verifier?.fullName ?? null };
}
/** Saves the result of a check. Somebody under 18 is refused, loses an earlier entry, and the date is not kept. */
export async function saveEligibility(userId, { dateOfBirth, method }, ctx) {
  const adult = isAdult(dateOfBirth);
  await sequelize.transaction(async (transaction) => {
    await findStudent(userId, transaction);
    if (adult) await AiEligibility.upsert({ userId, dateOfBirth, method, verifiedBy: ctx.userId, verifiedAt: new Date() }, { transaction });
    else await AiEligibility.destroy({ where: { userId }, transaction });
    await audit(ctx, adult ? 'ai.age_verified' : 'ai.age_refused', 'user', userId, adult ? { method } : null, transaction); // the log never holds the date
  });
  if (!adult) throw invalid('This student is under 18 and cannot use AI. The date was not saved.', { dateOfBirth: 'Under 18' });
}
export const removeEligibility = (userId, ctx) => sequelize.transaction(async (transaction) => {
  await findStudent(userId, transaction);
  if (await AiEligibility.destroy({ where: { userId }, transaction })) await audit(ctx, 'ai.age_removed', 'user', userId, null, transaction);
});
