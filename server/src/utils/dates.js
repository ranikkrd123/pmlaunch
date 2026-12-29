import { DateTime } from 'luxon';
import { env } from '../config/env.js';

export const zone = env.APP_TIMEZONE;
export const localDate = (date, tz = zone) => DateTime.fromJSDate(new Date(date), { zone: tz }).toISODate();
export const localNow = () => DateTime.now().setZone(zone);
export const dayStart = (iso) => DateTime.fromISO(iso, { zone }).startOf('day').toUTC().toJSDate();
export const dayEnd = (iso) => DateTime.fromISO(iso, { zone }).endOf('day').startOf('second').toUTC().toJSDate();
export const formatLocal = (date) => (date ? DateTime.fromJSDate(new Date(date), { zone }).toFormat('dd LLL yyyy, HH:mm') : '');
/** The final assessment has no day number that people should see. */
export const FINAL = 'Final assessment';
export const dayNo = (day) => (day.kind === 'assessment' ? null : day.dayNumber);
export const dayText = (day, title) => (day.kind === 'assessment' ? `${FINAL}: ${title}` : `Day ${day.dayNumber}: ${title}`);
export const addDays = (iso, days) => DateTime.fromISO(iso, { zone: 'utc' }).plus({ days }).toISODate();
export const daysBetween = (from, to) => Math.round(DateTime.fromISO(to, { zone: 'utc' }).diff(DateTime.fromISO(from, { zone: 'utc' }), 'days').days);

const at = (isoDate, time, tz) => {
  const [hour, minute] = time.split(':').map(Number);
  return DateTime.fromISO(isoDate, { zone: tz }).set({ hour, minute, second: 0, millisecond: 0 }).toUTC().toJSDate();
};

/**
 * Returns (day, task) => opening time for one enrollment. Task date beats day date beats the enrollment schedule.
 * Day N opens on the Nth calendar date that counts; weekends (if chosen) and paused dates do not count.
 * An unfinished pause is ignored here: its days are kept locked with on_hold until the program resumes.
 */
export function scheduler(enrollment, pauses = []) {
  const tz = enrollment.timezone || zone;
  const skipped = pauses.filter((p) => p.skippedTo && p.skippedTo >= p.skippedFrom);
  const counts = (date) => !(enrollment.unlockMode === 'weekdays' && DateTime.fromISO(date).weekday > 5)
    && !skipped.some((p) => date >= p.skippedFrom && date <= p.skippedTo);
  const dates = [];
  const nth = (n) => {
    let next = dates.length ? addDays(dates.at(-1), 1) : enrollment.startDate;
    while (dates.length < n) {
      if (counts(next)) dates.push(next);
      next = addDays(next, 1);
    }
    return dates[n - 1];
  };
  return (day, task) => {
    if (task.availableFrom) return new Date(task.availableFrom);
    if (day.availableOn) return at(day.availableOn, enrollment.unlockTime, tz);
    return at(nth(enrollment.unlockMode === 'all' ? 1 : day.dayNumber), enrollment.unlockTime, tz);
  };
}
export const computeAvailableAt = (enrollment, day, task, pauses) => scheduler(enrollment, pauses)(day, task);

/** dueInDays = 1 means "by the end of the day it opens". A pause while the day was open moves the deadline by the days lost. */
export function computeDueAt(task, availableAt, defaultDueDays, pauses = [], tz = zone) {
  if (task.dueAt && new Date(task.dueAt) > availableAt) return new Date(task.dueAt);
  const days = task.dueInDays || defaultDueDays;
  const due = DateTime.fromJSDate(availableAt, { zone: tz }).plus({ days: days - 1 }).endOf('day').startOf('second').toUTC().toJSDate();
  return extendForPauses(due, availableAt, pauses, tz);
}
export function extendForPauses(due, availableAt, pauses, tz = zone) {
  return [...pauses].filter((p) => p.resumedAt).sort((a, b) => a.pausedAt - b.pausedAt).reduce((end, p) => {
    if (p.pausedAt < availableAt || p.pausedAt > end) return end;
    const lost = daysBetween(localDate(p.pausedAt, tz), localDate(p.resumedAt, tz));
    return DateTime.fromJSDate(end, { zone: tz }).plus({ days: lost }).toUTC().toJSDate();
  }, due);
}
