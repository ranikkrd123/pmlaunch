// The schedule runs in one time zone, so every screen shows that zone, whatever the device is set to.
const timeZone = import.meta.env.VITE_TIMEZONE || 'Asia/Kolkata';
const dateFmt = new Intl.DateTimeFormat('en-IN', { timeZone, day: 'numeric', month: 'short', year: 'numeric' });
const timeFmt = new Intl.DateTimeFormat('en-IN', { timeZone, day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' });
const shortFmt = new Intl.DateTimeFormat('en-IN', { timeZone, day: 'numeric', month: 'short' });
const asDate = (v) => (/^\d{4}-\d{2}-\d{2}$/.test(v) ? new Date(`${v}T08:00:00Z`) : new Date(v));

export const date = (v) => (v ? dateFmt.format(asDate(v)) : '–');
export const dateTime = (v) => (v ? timeFmt.format(asDate(v)) : '–');
export const shortDate = (v) => shortFmt.format(asDate(v));
export const isoToday = () => new Date().toLocaleDateString('en-CA', { timeZone });
export function relative(v) {
  if (!v) return '–';
  const s = (new Date(v) - Date.now()) / 1000;
  const f = new Intl.RelativeTimeFormat('en', { numeric: 'auto' });
  for (const [unit, size] of [['day', 86400], ['hour', 3600], ['minute', 60]]) {
    if (Math.abs(s) >= size) return unit === 'day' && Math.abs(s) > 6 * 86400 ? date(v) : f.format(Math.round(s / size), unit);
  }
  return s > 0 ? 'in a moment' : 'just now';
}
export const bytes = (n) => (n >= 1e9 ? `${(n / 1073741824).toFixed(2)} GB` : n >= 1e6 ? `${(n / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);
export const duration = (s) => (s == null ? '–' : `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, '0')}`);
export const durationRange = (min, max) => {
  if (!min && !max) return null;
  const m = (s) => +(s / 60).toFixed(1);
  return min && max && min !== max ? `${m(min)}–${m(max)} min` : `${m(min || max)} min`;
};
export const toLocalInput = (v) => (v ? new Date(v).toLocaleString('sv-SE', { timeZone }).replace(' ', 'T').slice(0, 16) : '');
export function fromLocalInput(v) {
  if (!v) return null;
  const guess = Date.parse(`${v}Z`);
  return new Date(guess - (Date.parse(`${toLocalInput(guess)}Z`) - guess)).toISOString();
}

export const SUBMISSION_TYPES = { video: 'Video', written: 'Written answer', document: 'Document', multiple_files: 'Multiple files', video_written: 'Video + written answer' };
export const FEEDBACK_LABELS = {
  didWell: 'What went well', grammarMistakes: 'Grammar mistakes', pronunciationMistakes: 'Pronunciation mistakes', incorrectSentences: 'Incorrect sentences',
  correctedSentences: 'Corrected sentences', areasForImprovement: 'Areas for improvement', nextAttemptInstructions: 'Instructions for next attempt',
};
/** Name of a task with its place. The final assessment is not a numbered day. */
export const dayText = (t) => `${t.dayNumber == null ? 'Final assessment' : `Day ${t.dayNumber}`}: ${t.title}`;
