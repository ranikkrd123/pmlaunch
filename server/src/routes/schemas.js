import { z } from 'zod';
import { REPORT_TYPES } from '../services/reports.js';
import { TYPES as EMAIL_TYPES } from '../services/email/templates.js';
import { CATEGORIES } from '../services/notificationPreferences.js';
import { CATEGORIES as AI_CATEGORIES, LEVELS as AI_LEVELS } from '../services/ai/shapes.js';
import { isPushService } from '../services/push.js';
import { VIDEO_FORMATS } from '../storage/probe.js';

const emptyTo = (value) => (schema) => z.preprocess((v) => (v === '' || v === undefined ? value : v), schema);
const nullable = emptyTo(null);
const optional = emptyTo(undefined);
export const id = z.coerce.number({ error: 'Choose a value' }).int().positive('Choose a value');
const text = (max, label = 'This field') => z.string({ error: `${label} is required` }).trim().min(1, `${label} is required`).max(max, `Use at most ${max} characters`);
const longText = nullable(z.string().trim().max(20000, 'This text is too long').nullable());
const keptText = z.preprocess((v) => (v === '' ? null : v), z.string().trim().max(20000, 'This text is too long').nullish()); // left out = unchanged
const isoDate = z.iso.date('Enter a valid date');
const dateTime = z.iso.datetime({ offset: true, error: 'Enter a valid date and time' }).transform((v) => new Date(v));
const count = (min, max) => z.coerce.number().int().min(min, `Must be at least ${min}`).max(max, `Must be at most ${max}`);
const marks = z.coerce.number({ error: 'Enter a number' }).min(0.5, 'Must be more than 0').max(1000).multipleOf(0.5, 'Use whole or half marks');
export const password = z.string().min(8, 'Use at least 8 characters').max(72, 'Use at most 72 characters')
  .regex(/[a-zA-Z]/, 'Include a letter').regex(/\d/, 'Include a number');
const email = z.string({ error: 'Email is required' }).trim().toLowerCase().pipe(z.email('Enter a valid email')).pipe(z.string().max(190));
const phone = nullable(z.string().trim().regex(/^[+\d][\d\s()-]{5,28}$/, 'Enter a valid phone number').nullable());

export const idParam = z.object({ id });
export const params = (...names) => z.object(Object.fromEntries(names.map((n) => [n, id])));
export const loginBody = z.object({ email, password: z.string().min(1, 'Password is required').max(200) });
export const changePasswordBody = z.object({ currentPassword: z.string().min(1, 'Enter your current password'), newPassword: password });
export const profileBody = z.object({ fullName: text(120, 'Name'), phone });

const endpoint = z.string().max(1000).refine(isPushService, 'This browser uses an unknown push service');
const encoded = (bytes) => z.string().max(100).regex(/^[\w-]+=*$/).refine((v) => Buffer.from(v, 'base64url').length === bytes, 'Not a valid key');

export const pushDeviceBody = z.object({ endpoint });
export const pushSubscribeBody = z.object({ endpoint, keys: z.object({ p256dh: encoded(65), auth: encoded(16) }) });

const paging = { page: optional(count(1, 100000).default(1)), pageSize: optional(count(1, 100).default(20)) };
const contentFilters = { programId: optional(id.optional()), phaseId: optional(id.optional()), dayId: optional(id.optional()) };
const dates = { from: optional(isoDate.optional()), to: optional(isoDate.optional()) };
const q = optional(z.string().trim().max(100).optional());
const pick = (...v) => optional(z.enum(v).optional());
const ASSIGNMENT_STATUS = ['assigned', 'in_progress', 'submitted', 'under_review', 'revision_required', 'approved', 'completed', 'overdue'];
const SUBMISSION_STATUS = ['submitted', 'under_review', 'revision_required', 'approved'];
const userId = optional(id.optional());
const taskId = optional(id.optional());

export const pagingQuery = z.object(paging);
export const userQuery = z.object({ ...paging, q, status: pick('active', 'inactive') });
export const taskQuery = z.object({ ...paging, ...contentFilters, q, status: pick('draft', 'published') });
export const questionQuery = z.object({ ...paging, q, taskId, programId: contentFilters.programId });
export const assignmentQuery = z.object({ ...paging, ...contentFilters, userId, taskId, status: pick(...ASSIGNMENT_STATUS) });
export const submissionQuery = z.object({ ...paging, ...contentFilters, ...dates, userId, taskId, status: pick(...SUBMISSION_STATUS), evaluated: pick('true'), view: pick('pending', 'revision', 'approved') });
export const dashboardQuery = z.object({ ...contentFilters, ...dates, userId, status: pick(...ASSIGNMENT_STATUS) });
export const analyticsQuery = z.object({ ...dates, programId: contentFilters.programId });
export const logQuery = z.object({ ...paging, ...dates, userId, action: q });
export const evaluationQuery = z.object({ ...paging, userId, decision: pick('approved', 'revision_required') });
export const reportQuery = z.object({ ...contentFilters, ...dates, userId, taskId, type: z.enum(Object.keys(REPORT_TYPES)), format: optional(z.enum(['json', 'csv', 'pdf']).default('json')) });
export const myTaskQuery = z.object({ ...paging, programId: contentFilters.programId, group: pick('pending', 'review', 'completed'), status: pick(...ASSIGNMENT_STATUS) });

export const enrollmentBody = z.object({
  programId: id, startDate: isoDate, unlockMode: z.enum(['daily', 'weekdays', 'all']).default('daily'),
  unlockTime: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Enter a valid time').default('00:00'),
});
const userFields = { fullName: text(120, 'Name'), email, phone, status: z.enum(['active', 'inactive']).default('active') };
export const createUserBody = z.object({ ...userFields, password, enrollments: z.array(enrollmentBody).max(20).default([]) });
export const updateUserBody = z.object(userFields);
export const resetPasswordBody = z.object({ password });

export const programBody = z.object({ title: text(200, 'Title'), description: longText, durationDays: count(1, 1000), status: z.enum(['draft', 'published', 'archived']).optional() });
export const phaseBody = z.object({ programId: id, title: text(200, 'Title'), description: longText });
export const phaseUpdate = phaseBody.omit({ programId: true });
export const dayBody = z.object({
  programId: id, phaseId: id, dayNumber: count(1, 1000), title: text(200, 'Title'), description: longText,
  status: z.enum(['draft', 'published']).optional(), availableOn: nullable(isoDate.nullable()),
});
export const dayUpdate = dayBody.omit({ programId: true }).partial();
export const phaseOrder = z.object({ ids: z.array(id).max(500) });
export const dayOrder = z.object({ days: z.array(z.object({ id, phaseId: id })).max(1000) });
export const duplicateDayBody = z.object({ dayNumber: optional(count(1, 1000).optional()), phaseId: optional(id.optional()) });

const webUrl = z.string().trim().max(1000).pipe(z.url({ protocol: /^https?$/, error: 'Enter a full link starting with http:// or https://' }));
export const taskBody = z.object({
  trainingDayId: id, title: text(200, 'Title'), description: longText, learningObjectives: longText, instructions: longText,
  submissionType: z.enum(['video', 'written', 'document', 'multiple_files', 'video_written']),
  expectedDurationMin: nullable(count(1, 36000).nullable()), expectedDurationMax: nullable(count(1, 36000).nullable()),
  explanation: keptText, examples: keptText, activity: keptText, assignment: keptText, videoInstructions: keptText, expectedSubmission: keptText,
  passingMarks: z.preprocess((v) => (v === '' ? null : v), marks.nullish()),
  maxMarks: marks, estimatedMinutes: nullable(count(1, 10000).nullable()),
  availableFrom: nullable(dateTime.nullable()), dueAt: nullable(dateTime.nullable()), dueInDays: nullable(count(1, 365).nullable()),
  status: z.enum(['draft', 'published']).default('draft'),
  questions: z.array(z.object({ id: id.optional(), questionText: text(2000, 'Question'), isRequired: z.boolean().default(true) })).max(100).default([]),
  criteria: z.array(z.object({ id: id.optional(), name: text(150, 'Criterion'), maxMarks: marks })).max(50).default([]),
  links: z.array(z.object({ id: id.optional(), title: text(200, 'Title'), url: webUrl })).max(50).default([]),
}).superRefine((t, c) => {
  if (t.passingMarks && t.passingMarks > t.maxMarks) c.addIssue({ code: 'custom', path: ['passingMarks'], message: 'Must not be more than the maximum marks' });
  if (t.expectedDurationMin && t.expectedDurationMax && t.expectedDurationMax < t.expectedDurationMin) c.addIssue({ code: 'custom', path: ['expectedDurationMax'], message: 'Must not be less than the minimum' });
  if (t.availableFrom && t.dueAt && t.dueAt <= t.availableFrom) c.addIssue({ code: 'custom', path: ['dueAt'], message: 'Must be after the availability date' });
});
export const statusBody = z.object({ status: z.enum(['draft', 'published']) });
export const questionBody = z.object({ taskId: id, questionText: text(2000, 'Question'), isRequired: z.boolean().default(true) });
export const questionUpdate = questionBody.omit({ taskId: true });
export const fileQuery = z.object({ fileName: text(255, 'File name'), title: optional(z.string().trim().max(200).optional()) });

export const manualAssignBody = z.object({ taskId: id, userIds: z.array(id).min(1, 'Choose at least one student').max(500), availableAt: nullable(dateTime.nullable()), dueAt: nullable(dateTime.nullable()), note: nullable(z.string().trim().max(500).nullable()) });
export const rescheduleBody = z.object({ availableAt: nullable(dateTime.nullable()), dueAt: nullable(dateTime.nullable()) }).refine((b) => b.availableAt || b.dueAt, { path: ['dueAt'], message: 'Enter a date' });
export const assignProgramBody = z.object({
  userId: id, startDate: optional(isoDate.optional()), unlockMode: z.enum(['daily', 'weekdays']).default('daily'),
  unlockTime: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Enter a valid time').default('00:00'),
});
export const pauseBody = z.object({ reason: nullable(z.string().trim().max(500).nullable()) });
export const programDay = z.object({ id, day: z.coerce.number().int().min(1).max(1000) });

const feedbackText = z.string().max(10000, 'This text is too long').nullish();
const feedback = z.object({
  didWell: feedbackText, grammarMistakes: feedbackText, pronunciationMistakes: feedbackText, incorrectSentences: feedbackText,
  correctedSentences: feedbackText, areasForImprovement: feedbackText, nextAttemptInstructions: feedbackText,
}).default({});
const givenMarks = nullable(z.coerce.number({ error: 'Enter a number' }).multipleOf(0.5, 'Use whole or half marks').nullable());
export const evaluationBody = z.object({
  scores: z.array(z.object({ criterionId: id, marks: givenMarks })).max(50), feedback,
  decision: z.enum(['approved', 'revision_required']).optional(), revisionDueAt: nullable(dateTime.nullable()),
});
export const amendBody = z.object({ scores: z.array(z.object({ scoreId: id, marks: givenMarks })).max(50), feedback, reason: text(500, 'Reason') });

export const draftBody = z.object({
  answers: z.array(z.object({ questionId: id, answerText: z.string().max(50000, 'This answer is too long') })).max(100).optional(),
  studentNotes: z.string().max(5000, 'Notes are too long').nullish(),
});
export const uploadInitBody = z.object({ taskId: id, kind: z.enum(['video', 'document']), fileName: text(255, 'File name'), size: z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER) });
export const uploadCompleteBody = z.object({ durationSeconds: z.number().positive().max(86400).nullish() });
export const uploadId = z.object({ id: z.uuid() });
export const partParams = z.object({ id: z.uuid(), part: z.coerce.number().int().positive() });

export const settingsBody = z.object({
  platformName: text(60, 'Name'), maxVideoMb: nullable(count(1, 10_000_000).nullable()), maxDocumentMb: nullable(count(1, 10_000_000).nullable()),
  allowedVideoFormats: z.array(z.enum(Object.keys(VIDEO_FORMATS))).min(1, 'Choose at least one format'),
  defaultDueDays: count(1, 365), reminderHours: count(1, 168),
});

// ---- e-mail and password links ----
const token = z.string().min(20, 'This link is not complete').max(100);
export const forgotPasswordBody = z.object({ email });
export const tokenBody = z.object({ token });
export const resetWithTokenBody = z.object({ token, newPassword: password });
export const emailPreferencesBody = z.object({ dailyTasks: z.boolean(), reminders: z.boolean(), weeklyReport: z.boolean() });
export const emailTestBody = z.object({ to: email });
export const emailQuery = z.object({ ...paging, ...dates, userId, q, status: pick('PENDING', 'SENDING', 'SENT', 'FAILED', 'RETRY_SCHEDULED', 'CANCELLED'), type: pick(...Object.keys(EMAIL_TYPES)) });
const clock = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Enter a valid time');
export const emailSettingsBody = z.object({
  disabledTypes: z.array(z.enum(Object.keys(EMAIL_TYPES))).max(50).transform((l) => l.filter((t) => !EMAIL_TYPES[t].mandatory)),
  dailyTaskTime: clock, remindBeforeHours: count(0, 168), remindOnDueDate: z.boolean(), dueDateTime: clock,
  overdueDays: z.array(count(1, 30)).max(5, 'Use at most 5 days').transform((l) => [...new Set(l)].sort((a, b) => a - b)), overdueTime: clock,
  maxRemindersPerTask: count(1, 10), maxRemindersPerDay: count(1, 20),
  storageLimitGb: nullable(count(1, 100000).nullable()), storageAlertPercent: count(50, 99),
}).partial();

// ---- Gemini AI ----
const level = z.enum(AI_LEVELS);
export const coachLevelBody = z.object({ level });
export const coachStartBody = z.object({ level, topicKey: z.string().max(40).regex(/^[a-z_]+$/), taskId: nullable(id.nullish()) });
export const aiSettingsBody = z.object({
  videoEnabled: z.boolean(), coachEnabled: z.boolean(), videosPerStudentPerDay: count(1, 50), videosPerDay: count(1, 10000), maxVideoMinutes: count(1, 60),
  sessionsPerStudentPerDay: count(1, 20), maxSessionMinutes: count(2, 30), sessionsAtOnce: count(1, 50),
  levels: z.array(level).min(1, 'Choose at least one level').transform((l) => AI_LEVELS.filter((x) => l.includes(x))),
}).partial();
export const aiEligibilityBody = z.object({
  dateOfBirth: isoDate.refine((v) => v > '1900-01-01' && v <= new Date().toISOString().slice(0, 10), 'Enter a real date of birth'),
  method: z.enum(['id_in_person', 'id_video_call', 'official_record'], { error: 'Choose how the age was checked' }),
  documentChecked: z.literal(true, { error: 'Confirm that you saw the document yourself' }),
});
export const aiProgramBody = z.object({ aiEnabled: z.boolean() });
export const aiUsageQuery = z.object({ ...paging, ...dates, userId });
export const aiAnalysisQuery = z.object({ ...paging, ...dates, userId, status: pick('queued', 'processing', 'completed', 'failed') });
export const aiSessionQuery = z.object({ ...paging, ...dates, userId, status: pick('active', 'ended', 'failed') });
export const aiAdviceQuery = z.object({ ...paging, userId, category: pick(...Object.keys(AI_CATEGORIES)) });

// ---- notifications, final assessment, reports and certificates ----
export const notificationQuery = z.object({ ...paging, unread: pick('true') });
export const preferenceBody = z.object({ key: z.enum(Object.values(CATEGORIES).flat().map(([k]) => k)), inApp: z.boolean().optional(), email: z.boolean().optional() });
const percentage = count(0, 100);
export const rulesBody = z.object({
  opensWhen: z.enum(['all_approved', 'all_open']), minTrainingAverage: percentage, minAssessmentAverage: percentage, assessmentWeight: percentage,
  signatoryName: nullable(z.string().trim().max(120).nullable()),
});
export const partBody = z.object({ isMandatory: z.boolean(), passingMarks: marks });
export const reportListQuery = z.object({ ...paging, userId, programId: contentFilters.programId });
export const formatQuery = z.object({ format: optional(z.enum(['json', 'csv', 'pdf']).default('json')) });
export const certificateBody = z.object({ userId: id, programId: id });
export const revokeBody = z.object({ reason: text(500, 'Reason') });
export const certificateNumber = z.object({ number: z.string().trim().min(8).max(30).regex(/^[A-Za-z0-9-]+$/, 'This is not a certificate ID') });
