// What each person wants to hear about, separately for the app (with its phone notices) and for e-mail.
// Notices about someone's own work, marks, password and certificate cannot be switched off.
import { EmailPreference } from '../models/index.js';

export const CATEGORIES = {
  student: [['dailyTasks', 'New task each day'], ['reminders', 'Deadline reminders'], ['weeklyReport', 'Weekly progress report']],
  admin: [['submissions', 'New submissions'], ['overdue', 'Overdue work'], ['students', 'New students, assignments and completed training']],
};
const IN_APP = {
  task_assigned: 'dailyTasks', deadline: 'reminders', task_pending: 'reminders', weekly_report: 'weeklyReport',
  submission: 'submissions', resubmission: 'submissions', overdue: 'overdue',
};
// The student's e-mail choices have had their own columns since the e-mail system was built.
const COLUMNS = ['dailyTasks', 'reminders', 'weeklyReport'];

const allows = (row, channel, key) => {
  if (channel === 'email' && COLUMNS.includes(key)) return row?.[key] ?? true;
  return row?.choices?.[channel]?.[key] ?? true;
};
async function allowed(ids, channel, key, transaction) {
  if (!key || !ids.length) return ids;
  const rows = new Map((await EmailPreference.findAll({ where: { userId: ids }, transaction })).map((r) => [r.userId, r]));
  return ids.filter((id) => allows(rows.get(id), channel, key));
}
export const wantInApp = (ids, type, transaction) => allowed(ids, 'inApp', IN_APP[type], transaction);
export const wantEmail = (ids, key, transaction) => allowed(ids, 'email', key, transaction);

export async function getPreferences(user) {
  const row = await EmailPreference.findByPk(user.id);
  return CATEGORIES[user.roleId === 1 ? 'admin' : 'student'].map(([key, label]) => ({ key, label, inApp: allows(row, 'inApp', key), email: allows(row, 'email', key) }));
}
export async function savePreference(user, { key, inApp, email }, transaction) {
  const row = await EmailPreference.findByPk(user.id, { transaction, lock: transaction.LOCK.UPDATE })
    ?? await EmailPreference.create({ userId: user.id, dailyTasks: true, reminders: true, weeklyReport: true }, { transaction });
  const choices = { inApp: { ...row.choices?.inApp }, email: { ...row.choices?.email } };
  if (inApp !== undefined) choices.inApp[key] = inApp;
  if (email !== undefined && COLUMNS.includes(key)) row[key] = email;
  else if (email !== undefined) choices.email[key] = email;
  row.choices = choices;
  await row.save({ transaction });
}
