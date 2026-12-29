import { DateTime } from 'luxon';
import { env } from '../../config/env.js';
import { zone } from '../../utils/dates.js';
import { button, label, list, p, quote, renderLayout, small, table } from './layout.js';

const link = (path) => `${env.appUrl}${path}`;
const at = (v) => DateTime.fromISO(typeof v === 'string' ? v : new Date(v).toISOString(), { zone });
const date = (v) => (v ? at(v).toFormat('d LLLL yyyy') : null);
const moment = (v) => (v ? `${at(v).toFormat('d LLLL yyyy, h:mm a')} (${zone === 'Asia/Kolkata' ? 'IST' : zone})` : null);
const marks = (d) => (d.totalMarks == null ? null : `${d.totalMarks} out of ${d.maxMarks}`);
const percent = (v) => (v == null ? null : `${v}%`);
const day = (d) => (d.dayNumber ? `Day ${d.dayNumber}` : null);
const FEEDBACK = [
  ['didWell', 'What you did well'], ['grammarMistakes', 'Grammar'], ['pronunciationMistakes', 'Pronunciation'], ['incorrectSentences', 'Sentences to correct'],
  ['correctedSentences', 'Corrected sentences'], ['areasForImprovement', 'What to improve'], ['nextAttemptInstructions', 'For your next attempt'],
];
const feedback = (f = {}) => FEEDBACK.filter(([k]) => f[k]?.trim()).map(([k, title]) => quote(title, f[k].trim()));
const progress = (d) => (d.completedDays == null ? null : `${d.completedDays} of ${d.totalDays} days approved (${d.completionPercent}%)`);
const minutes = (m) => (m % 1440 === 0 ? `${m / 1440} days` : m % 60 === 0 ? `${m / 60} hours` : `${m} minutes`);

/**
 * Every kind of e-mail the platform sends.
 * mandatory: cannot be switched off by anyone. preference: the student may switch it off. hours: how long an unsent message still makes sense.
 * Subjects never contain names, marks or feedback, because they show on lock screens and in server logs.
 */
export const TYPES = {
  // ---- students ----
  welcome: {
    label: 'Welcome', group: 'student', priority: 2, hours: 72, token: 'setup',
    sample: { fullName: 'Asha Verma', email: 'student@example.com', programs: ['90-Day IT Project Manager Program'], tokenMinutes: 4320 },
    subject: () => 'Welcome to PMLaunch',
    build: (d) => [
      p('Your PMLaunch training account is ready.'),
      table([['Sign in at', link('/login')], ['Your login', d.email], ['Program', d.programs?.join(', ')]]),
      p('Choose your own password first. After that you can sign in with your email address.'),
      button('Set your password', d.actionUrl),
      small(`This link works once and expires after ${minutes(d.tokenMinutes)}. If it has expired, choose "Forgot password?" on the sign-in page. We never send passwords by email.`),
    ],
  },
  program_assigned: {
    label: 'Program assigned', group: 'student', priority: 3, hours: 72,
    sample: { fullName: 'Asha Verma', programTitle: '90-Day IT Project Manager Program', programId: 1, startDate: '2027-01-04', durationDays: 90, firstTaskAt: '2027-01-03T18:30:00.000Z', unlockMode: 'daily' },
    subject: () => 'Your training program is ready',
    build: (d) => [
      p(`You have been assigned to ${d.programTitle}.`),
      table([['Program', d.programTitle], ['Start date', date(d.startDate)], ['Length', `${d.durationDays} days`], ['First task opens', moment(d.firstTaskAt)]]),
      p(d.unlockMode === 'all' ? 'All tasks open on the start date.' : `One new task opens each ${d.unlockMode === 'weekdays' ? 'weekday' : 'day'}. Later days stay locked until then.`),
      button('Open your program', link(`/my-programs/${d.programId}`)),
    ],
  },
  program_status: {
    label: 'Program paused or continued', group: 'student', mandatory: true, priority: 3, hours: 72,
    sample: { fullName: 'Asha Verma', programTitle: '90-Day IT Project Manager Program', programId: 1, paused: true },
    subject: (d) => (d.paused ? 'Your training is paused' : 'Your training continues'),
    build: (d) => [
      p(d.paused ? `${d.programTitle} is paused. Days that are already open stay available. New days wait, and deadlines do not run.` : `${d.programTitle} continues. New days open again.`),
      table([['Next task opens', d.paused ? null : moment(d.nextTaskAt)]]),
      button('Open your program', link(`/my-programs/${d.programId}`)),
    ],
  },
  task_unlocked: {
    label: 'Daily task available', group: 'student', preference: 'dailyTasks', priority: 4, hours: 20,
    sample: { fullName: 'Asha Verma', assignmentId: 1, dayNumber: 3, title: 'Project stakeholders', objective: 'Name the people who influence a project and explain what each one needs.', dueAt: '2027-01-06T18:29:59.000Z' },
    subject: (d) => (d.count ? `${d.count} new training tasks are available` : `${day(d) ?? 'New task'}: ${d.title}`),
    build: (d) => (d.count ? [
      p(`${d.count} new tasks are open.`), list('Your tasks', d.items), button('See your tasks', link('/my-tasks')),
    ] : [
      p('Your new training task is open.'),
      table([['Day', d.dayNumber], ['Task', d.title], ['You will learn', d.objective], ['Due', moment(d.dueAt)]]),
      button('Start the task', link(`/my-tasks/${d.assignmentId}`)),
    ]),
  },
  submission_received: {
    label: 'Submission confirmation', group: 'student', mandatory: true, priority: 2, hours: 72,
    sample: { fullName: 'Asha Verma', submissionId: 1, dayNumber: 3, title: 'Project stakeholders', submittedAt: '2027-01-06T09:12:00.000Z', submissionNumber: 1 },
    subject: (d) => `${day(d) ?? 'Your task'}: submission received`,
    build: (d) => [
      p('We have received your work.'), label('Waiting for review'),
      table([['Day', d.dayNumber], ['Task', d.title], ['Submitted', moment(d.submittedAt)], ['Attempt', d.submissionNumber], ['Late', d.isLate ? 'Yes, after the deadline' : null]]),
      p('Your trainer will review it. You get an email when the review is finished.'),
      button('See your submission', link(`/my-submissions/${d.submissionId}`)),
    ],
  },
  task_approved: {
    label: 'Task approved', group: 'student', priority: 3, hours: 72,
    sample: { fullName: 'Asha Verma', submissionId: 1, programId: 1, dayNumber: 3, title: 'Project stakeholders', totalMarks: 84, maxMarks: 100, feedback: { didWell: 'Clear voice and a good example from your own work.', areasForImprovement: 'Pause between points.' }, completedDays: 3, totalDays: 90, completionPercent: 3.3, nextTaskAt: '2027-01-06T18:30:00.000Z' },
    subject: (d) => `${day(d) ?? 'Your task'} is approved`,
    build: (d) => [
      p('Well done. Your trainer approved this task.'), label('Approved', 'good'),
      table([['Day', d.dayNumber], ['Task', d.title], ['Marks', marks(d)], ['Your progress', progress(d)], ['Next task opens', moment(d.nextTaskAt)]]),
      ...feedback(d.feedback), button('See the full review', link(`/my-submissions/${d.submissionId}`)),
    ],
  },
  revision_required: {
    label: 'Revision required', group: 'student', priority: 3, hours: 72,
    sample: { fullName: 'Asha Verma', assignmentId: 1, dayNumber: 3, title: 'Project stakeholders', totalMarks: 48, maxMarks: 100, feedback: { didWell: 'Good structure.', areasForImprovement: 'Name at least four stakeholders.', nextAttemptInstructions: 'Record again and explain one need for each person.' }, dueAt: '2027-01-08T18:29:59.000Z' },
    subject: (d) => `${day(d) ?? 'Your task'}: please send a new version`,
    build: (d) => [
      p('Your trainer reviewed this task and asks for a new version.'), label('Revision required', 'warn'),
      table([['Day', d.dayNumber], ['Task', d.title], ['Marks for this attempt', marks(d)], ['New version due', moment(d.dueAt)]]),
      ...feedback(d.feedback),
      p('Open the task, follow the comments above, then submit again. Your earlier submission is kept.'),
      button('Open the task', link(`/my-tasks/${d.assignmentId}`)),
    ],
  },
  deadline_reminder: {
    label: 'Deadline reminder', group: 'student', preference: 'reminders', priority: 4, hours: 12,
    sample: { fullName: 'Asha Verma', assignmentId: 1, dayNumber: 3, title: 'Project stakeholders', dueAt: '2027-01-06T18:29:59.000Z', stage: 'today' },
    subject: (d) => ({ before: `${day(d) ?? 'Your task'} is due soon`, today: `${day(d) ?? 'Your task'} is due today`, overdue: `${day(d) ?? 'Your task'} is overdue` })[d.stage],
    build: (d) => [
      p({ before: 'The deadline for this task is close.', today: 'This task is due today.', overdue: 'The deadline for this task has passed. You can still submit it.' }[d.stage]),
      ...(d.stage === 'overdue' ? [label('Overdue', 'bad')] : []),
      table([['Day', d.dayNumber], ['Task', d.title], [d.stage === 'overdue' ? 'Was due' : 'Due', moment(d.dueAt)]]),
      button('Open the task', link(`/my-tasks/${d.assignmentId}`)),
    ],
  },
  weekly_report: {
    label: 'Weekly progress report', group: 'student', preference: 'weeklyReport', priority: 6, hours: 72,
    sample: { fullName: 'Asha Verma', programTitle: '90-Day IT Project Manager Program', programId: 1, from: '2026-12-28', to: '2027-01-03', assigned: 90, unlocked: 14, submitted: 12, approved: 10, pendingReview: 1, revision: 1, overdue: 1, completionPercent: 11.1, week: { opened: 7, submitted: 6, approved: 5, averageScore: 81 } },
    subject: () => 'Your weekly training report',
    build: (d) => [
      p(`Your progress in ${d.programTitle}.`),
      list(`This week, ${date(d.from)} to ${date(d.to)}`, [
        `${d.week.opened} new ${d.week.opened === 1 ? 'task' : 'tasks'} opened`, `${d.week.submitted} submitted`, `${d.week.approved} approved`,
        ...(d.week.averageScore == null ? [] : [`Average score of approved tasks: ${d.week.averageScore}%`]),
      ]),
      table([['Total days assigned', d.assigned], ['Days unlocked', d.unlocked], ['Tasks submitted', d.submitted], ['Tasks approved', d.approved], ['Waiting for review', d.pendingReview], ['Revision required', d.revision], ['Overdue', d.overdue], ['Completed', percent(d.completionPercent)]]),
      button(d.reportId ? 'Open the full report' : 'See your progress', link(d.reportId ? `/my-reports/${d.reportId}` : '/my-progress')),
    ],
  },
  phase_completed: {
    label: 'Phase completed', group: 'student', priority: 3, hours: 72,
    sample: { fullName: 'Asha Verma', programId: 1, phaseTitle: 'Phase 1: Foundations', completedTasks: 10, averageScore: 82.5, bestScore: 95, nextPhase: 'Phase 2: Planning', programTitle: '90-Day IT Project Manager Program' },
    subject: () => 'You completed a training phase',
    build: (d) => [
      p(`Congratulations. You completed ${d.phaseTitle}.`), label('Phase completed', 'good'),
      table([['Completed tasks', d.completedTasks], ['Average score', percent(d.averageScore)], ['Best score', percent(d.bestScore)], ['Next phase', d.nextPhase]]),
      button('Open your program', link(`/my-programs/${d.programId}`)),
    ],
  },
  program_completed: {
    label: 'Program completed', group: 'student', priority: 3, hours: 72,
    sample: { fullName: 'Asha Verma', programId: 1, programTitle: '90-Day IT Project Manager Program', durationDays: 90, completedAt: '2027-04-03T10:00:00.000Z', completedTasks: 90, averageScore: 84.2, bestScore: 98 },
    subject: () => 'You completed your training program',
    build: (d) => [
      p(`Congratulations, ${d.fullName}. You completed all ${d.durationDays} days of ${d.programTitle}.`), label('Program completed', 'good'),
      table([['Completed on', date(d.completedAt)], ['Completed tasks', d.completedTasks], ['Final score', percent(d.averageScore)], ['Best score', percent(d.bestScore)]]),
      p('Your submissions, marks and feedback stay available in your account.'),
      button('See your results', link('/my-results')),
    ],
  },
  final_assessment_available: {
    label: 'Final assessment available', group: 'student', priority: 3, hours: 72,
    sample: { fullName: 'Asha Verma', programTitle: '90-Day IT Project Manager Program', parts: 8 },
    subject: () => 'Your final assessment is open',
    build: (d) => [
      p(`You reached the final assessment of ${d.programTitle}.`), table([['Parts to complete', d.parts]]),
      p('You can do the parts in any order. Your trainer reviews each one. You get your certificate when all mandatory parts are passed and your trainer approves it.'),
      button('Open the final assessment', link('/final-assessment')),
    ],
  },
  certificate_issued: {
    label: 'Certificate issued', group: 'student', mandatory: true, priority: 2, hours: 72,
    sample: { fullName: 'Asha Verma', programTitle: '90-Day IT Project Manager Program', completionDate: '2027-04-10', number: 'PML-2027-EXAMPLE234' },
    subject: () => 'Your certificate is ready',
    build: (d) => [
      p(`Congratulations, ${d.fullName}. Your certificate for ${d.programTitle} is ready.`), label('Program completed', 'good'),
      table([['Completed on', date(d.completionDate)], ['Certificate ID', d.number]]), p('Sign in to download it as a PDF. Anyone can check it with the certificate ID.'),
      button('Get your certificate', link('/final-assessment')),
    ],
  },
  // ---- account security ----
  password_reset: {
    label: 'Password reset', group: 'security', mandatory: true, priority: 1, hours: 1, token: 'reset',
    sample: { fullName: 'Asha Verma', tokenMinutes: 30 },
    subject: () => 'Reset your PMLaunch password',
    build: (d) => [
      p('We received a request to reset your password.'), button('Choose a new password', d.actionUrl),
      small(`This link works once and expires after ${minutes(d.tokenMinutes)}. If you did not ask for this, ignore this email. Your password stays the same.`),
    ],
  },
  password_changed: {
    label: 'Password changed', group: 'security', mandatory: true, priority: 1, hours: 72,
    sample: { fullName: 'Asha Verma', changedAt: '2027-01-06T09:12:00.000Z', byAdmin: false },
    subject: () => 'Your PMLaunch password was changed',
    build: (d) => [
      p(d.byAdmin ? 'Your trainer set a new password for your account. You were signed out on all devices.' : 'The password of your account was changed. Other devices were signed out.'),
      table([['Changed', moment(d.changedAt)]]),
      p(d.byAdmin ? 'Ask your trainer for it, or choose your own password with "Forgot password?" on the sign-in page.' : 'If this was not you, reset your password now and tell your trainer.'),
      button('Reset password', link('/forgot-password')),
    ],
  },
  // ---- administrators ----
  admin_student_created: {
    label: 'New student account', group: 'admin', adminChoice: 'students', priority: 5, hours: 72,
    sample: { studentId: 2, studentName: 'Asha Verma', email: 'student@example.com' },
    subject: () => 'A student account was created',
    build: (d) => [p('A new student account was created.'), table([['Student', d.studentName], ['Email', d.email]]), button('Open the student', link(`/admin/users/${d.studentId}`))],
  },
  admin_program_assigned: {
    label: 'Program assigned', group: 'admin', adminChoice: 'students', priority: 5, hours: 72,
    sample: { studentId: 2, programId: 1, studentName: 'Asha Verma', programTitle: '90-Day IT Project Manager Program', startDate: '2027-01-04' },
    subject: () => 'A training program was assigned',
    build: (d) => [p('A student was given a complete program.'), table([['Student', d.studentName], ['Program', d.programTitle], ['Start date', date(d.startDate)]]), button('Open the schedule', link(`/admin/users/${d.studentId}/programs/${d.programId}`))],
  },
  admin_task_submitted: {
    label: 'Task submitted', group: 'admin', adminChoice: 'submissions', priority: 4, hours: 72,
    sample: { submissionId: 1, studentName: 'Asha Verma', dayNumber: 3, title: 'Project stakeholders', submittedAt: '2027-01-06T09:12:00.000Z', submissionNumber: 1 },
    subject: () => 'New submission to review',
    build: (d) => [p('A student submitted a task. It is waiting for your review.'), table([['Student', d.studentName], ['Day', d.dayNumber], ['Task', d.title], ['Submitted', moment(d.submittedAt)], ['Late', d.isLate ? 'Yes' : null]]), button('Review it', link(`/admin/submissions/${d.submissionId}/review`))],
  },
  admin_task_resubmitted: {
    label: 'Task resubmitted', group: 'admin', adminChoice: 'submissions', priority: 4, hours: 72,
    sample: { submissionId: 2, studentName: 'Asha Verma', dayNumber: 3, title: 'Project stakeholders', submittedAt: '2027-01-07T09:12:00.000Z', submissionNumber: 2 },
    subject: () => 'A corrected submission is ready to review',
    build: (d) => [p('A student sent a new version after your comments.'), table([['Student', d.studentName], ['Day', d.dayNumber], ['Task', d.title], ['Attempt', d.submissionNumber], ['Submitted', moment(d.submittedAt)]]), button('Review it', link(`/admin/submissions/${d.submissionId}/review`))],
  },
  admin_task_overdue: {
    label: 'Task overdue', group: 'admin', adminChoice: 'overdue', priority: 6, hours: 48,
    sample: { studentId: 2, studentName: 'Asha Verma', items: ['Day 3: Project stakeholders'] },
    subject: () => 'A student has overdue work',
    build: (d) => [p(`${d.studentName} has not submitted in time.`), list('Overdue', d.items.length > 10 ? [...d.items.slice(0, 10), `and ${d.items.length - 10} more`] : d.items), button('See overdue work', link(`/admin/assignments?userId=${d.studentId}&status=overdue`))],
  },
  admin_phase_completed: {
    label: 'Phase completed', group: 'admin', adminChoice: 'students', priority: 6, hours: 72,
    sample: { studentId: 2, programId: 1, studentName: 'Asha Verma', phaseTitle: 'Phase 1: Foundations', averageScore: 82.5 },
    subject: () => 'A student completed a phase',
    build: (d) => [p('A student completed a training phase.'), table([['Student', d.studentName], ['Phase', d.phaseTitle], ['Average score', percent(d.averageScore)]]), button('Open the schedule', link(`/admin/users/${d.studentId}/programs/${d.programId}`))],
  },
  admin_program_completed: {
    label: 'Program completed', group: 'admin', adminChoice: 'students', priority: 5, hours: 72,
    sample: { studentId: 2, programId: 1, studentName: 'Asha Verma', programTitle: '90-Day IT Project Manager Program', averageScore: 84.2 },
    subject: () => 'A student completed the program',
    build: (d) => [p('A student completed the whole program.'), table([['Student', d.studentName], ['Program', d.programTitle], ['Final score', percent(d.averageScore)]]), button('Open the schedule', link(`/admin/users/${d.studentId}/programs/${d.programId}`))],
  },
  admin_certificate_ready: {
    label: 'Certificate ready to approve', group: 'admin', priority: 4, hours: 72,
    sample: { studentId: 2, programId: 1, studentName: 'Asha Verma', programTitle: '90-Day IT Project Manager Program', finalScore: 82.4 },
    subject: () => 'A certificate is ready for your approval',
    build: (d) => [p('A student met every condition for the certificate. It is issued only after you approve it.'), table([['Student', d.studentName], ['Program', d.programTitle], ['Final score', percent(d.finalScore)]]), button('Check and approve', link(`/admin/users/${d.studentId}/programs/${d.programId}/completion`))],
  },
  admin_storage_critical: {
    label: 'Storage almost full', group: 'admin', priority: 2, hours: 48,
    sample: { used: '18.4 GB', limit: '20 GB', usedPercent: 92 },
    subject: () => 'Storage is almost full',
    build: (d) => [p('The space for student uploads is almost full. When it is full, students cannot upload videos.'), label('Action needed', 'bad'), table([['Used', d.used], ['Limit', d.limit], ['In use', percent(d.usedPercent)]]), button('Open the dashboard', link('/admin/dashboard'))],
  },
  admin_backup_failed: {
    label: 'Backup failed', group: 'admin', priority: 2, hours: 48,
    sample: { reason: 'The database copy did not finish.', happenedAt: '2027-01-06T20:30:00.000Z' },
    subject: () => 'A backup failed',
    build: (d) => [p('The last backup did not succeed. Make a new backup soon.'), label('Action needed', 'bad'), table([['Reported', moment(d.happenedAt)], ['Reason', d.reason]]), button('Open the dashboard', link('/admin/dashboard'))],
  },
  admin_backup_verification_failed: {
    label: 'Backup check failed', group: 'admin', priority: 2, hours: 48,
    sample: { reason: 'The backup file could not be read back.', happenedAt: '2027-01-06T20:30:00.000Z' },
    subject: () => 'A backup could not be verified',
    build: (d) => [p('The scheduled backup check failed, so the last backup may not be usable.'), label('Action needed', 'bad'), table([['Reported', moment(d.happenedAt)], ['Reason', d.reason]]), button('Open the dashboard', link('/admin/dashboard'))],
  },
  test: {
    label: 'Test email', group: 'system', mandatory: true, priority: 1, hours: 1,
    sample: { requestedAt: '2027-01-06T09:12:00.000Z' },
    subject: () => 'PMLaunch test email',
    build: (d) => [p('This is a test. If you can read it, PMLaunch can send email to this address.'), table([['Requested', moment(d.requestedAt)]])],
  },
};

const FOOTERS = {
  student: 'You get this email because you are a student at PMLaunch.',
  security: 'You get this email because it concerns the security of your account.',
  admin: 'You get this email because you are a PMLaunch administrator.',
  system: 'Sent from the PMLaunch administration.',
};

/** Returns subject, html and text. Links with a secret are passed in `data.actionUrl` at sending time and are never stored. */
export function render(type, data) {
  const t = TYPES[type];
  const subject = t.subject(data).replace(/\s+/g, ' ').slice(0, 200);
  const footer = FOOTERS[t.group] + (t.preference ? `\nChange which emails you get: ${link('/profile')}` : '');
  const title = type === 'task_unlocked' && !data.count ? data.title : subject;
  return { subject, ...renderLayout({ title, greeting: data.fullName && `Hello ${data.fullName},`, blocks: t.build(data), footer }) };
}
export const preview = (type) => render(type, { ...TYPES[type].sample, ...(TYPES[type].token && { actionUrl: link('/reset-password?token=EXAMPLE') }) });
