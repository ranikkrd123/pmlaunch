import { getSettings, saveSettings } from '../settings.js';

export const EMAIL_DEFAULTS = {
  disabledTypes: [],
  dailyTaskTime: '07:00', // never earlier than the task really opens
  remindBeforeHours: 24, // 0 = off
  remindOnDueDate: true, dueDateTime: '18:00',
  overdueDays: [1], overdueTime: '10:00', // days after the deadline
  storageLimitGb: null, storageAlertPercent: 90,
};
export const getEmailSettings = async (transaction) => ({ ...EMAIL_DEFAULTS, ...(await getSettings(transaction)).email });
export const saveEmailSettings = async (patch, transaction) => saveSettings({ email: { ...(await getEmailSettings(transaction)), ...patch } }, transaction);

/** Small facts about the system itself, such as the result of the last connection check. */
export const getState = async (name, transaction) => (await getSettings(transaction))[`state.${name}`] ?? null;
export const setState = (name, value, transaction) => saveSettings({ [`state.${name}`]: value }, transaction);
