import { DataTypes as T } from 'sequelize';
import { sequelize } from '../db/sequelize.js';

const str = (n = 255) => T.STRING(n);
const num = T.INTEGER.UNSIGNED;
const dec = T.DECIMAL(10, 2);
const define = (name, tableName, attrs, opts = {}) => sequelize.define(name, attrs, { tableName, ...opts });
const parseJson = (v) => (typeof v === 'string' ? JSON.parse(v) : v);

export const Role = define('Role', 'roles', { name: str(30) });

export const User = define('User', 'users', {
  roleId: num, fullName: str(120), email: str(190), phone: str(30), passwordHash: str(100),
  profileImageKey: str(), status: str(20), lastLoginAt: T.DATE,
}, { paranoid: true, defaultScope: { attributes: { exclude: ['passwordHash'] } }, scopes: { withPassword: {} } });

export const AuthSession = define('AuthSession', 'auth_sessions', {
  id: { type: T.UUID, primaryKey: true }, userId: num, tokenHash: str(64), previousTokenHash: str(64),
  rotatedAt: T.DATE(3), expiresAt: T.DATE, revokedAt: T.DATE, ip: str(45), userAgent: str(),
});

export const Setting = define('Setting', 'settings', { settingKey: { type: str(60), primaryKey: true }, settingValue: T.TEXT });

export const ActivityLog = define('ActivityLog', 'activity_logs', {
  userId: num, action: str(60), entityType: str(40), entityId: str(40),
  // MariaDB returns JSON columns as text, MySQL 8 as objects.
  details: { type: T.JSON, get() { return parseJson(this.getDataValue('details')); } },
  ip: str(45),
}, { updatedAt: false });

export const Notification = define('Notification', 'notifications', {
  userId: num, type: str(40), title: str(200), body: str(500), link: str(), dedupeKey: str(120), readAt: T.DATE,
  pushDue: { type: T.BOOLEAN, defaultValue: false },
});
export const PushKey = define('PushKey', 'push_keys', { id: { type: num, primaryKey: true }, publicKey: str(120), privateKey: str(60) }, { updatedAt: false });
export const PushSubscription = define('PushSubscription', 'push_subscriptions', {
  userId: num, sessionId: T.UUID, endpointHash: str(64), endpoint: str(1000), p256dh: str(100), auth: str(40),
});
export const PushDelivery = define('PushDelivery', 'push_deliveries', {
  notificationId: { type: num, primaryKey: true }, subscriptionId: { type: num, primaryKey: true }, attempts: num, nextAttemptAt: T.DATE,
}, { timestamps: false });

export const EmailMessage = define('EmailMessage', 'email_messages', {
  idempotencyKey: str(190), notificationType: str(40), recipient: str(190), recipientUserId: num, subject: str(),
  data: { type: T.JSON, get() { return parseJson(this.getDataValue('data')); } },
  relatedEntityType: str(40), relatedEntityId: str(40), deliveryStatus: { type: str(20), defaultValue: 'PENDING' }, priority: num,
  attempts: { type: num, defaultValue: 0 }, nextAttemptAt: T.DATE, expiresAt: T.DATE, claimToken: str(36), claimedAt: T.DATE,
  lastError: str(500), smtpResponse: str(), sentAt: T.DATE,
});
export const PasswordToken = define('PasswordToken', 'password_tokens', {
  userId: num, purpose: str(10), tokenHash: str(64), expiresAt: T.DATE, usedAt: T.DATE, revokedAt: T.DATE,
}, { updatedAt: false });
export const EmailPreference = define('EmailPreference', 'email_preferences', {
  userId: { type: num, primaryKey: true }, dailyTasks: T.BOOLEAN, reminders: T.BOOLEAN, weeklyReport: T.BOOLEAN,
  choices: { type: T.TEXT, get() { return parseJson(this.getDataValue('choices')) ?? null; }, set(v) { this.setDataValue('choices', v && JSON.stringify(v)); } },
});
export const JobRun = define('JobRun', 'job_runs', {
  job: str(40), source: str(10), status: str(10), startedAt: T.DATE(3), finishedAt: T.DATE(3),
  summary: { type: T.JSON, get() { return parseJson(this.getDataValue('summary')); } }, error: str(500),
}, { timestamps: false });

export const Program = define('Program', 'training_programs', {
  title: str(200), description: T.TEXT, durationDays: num, status: str(20), createdBy: num, aiEnabled: { type: T.BOOLEAN, defaultValue: true },
}, { paranoid: true });

export const Phase = define('Phase', 'training_phases', { programId: num, title: str(200), description: T.TEXT, sortOrder: num });

export const Day = define('Day', 'training_days', {
  programId: num, phaseId: num, kind: { type: str(12), defaultValue: 'training' }, dayNumber: num, title: str(200), description: T.TEXT, status: str(20), availableOn: T.DATEONLY,
});

export const Task = define('Task', 'tasks', {
  trainingDayId: num, title: str(200), description: T.TEXT, learningObjectives: T.TEXT, explanation: T.TEXT, examples: T.TEXT, instructions: T.TEXT,
  activity: T.TEXT, assignment: T.TEXT, videoInstructions: T.TEXT, expectedSubmission: T.TEXT, passingMarks: dec,
  submissionType: str(20), expectedDurationMin: num, expectedDurationMax: num, maxMarks: dec, estimatedMinutes: num,
  availableFrom: T.DATE, dueAt: T.DATE, dueInDays: num, status: str(20), sortOrder: num, createdBy: num,
  assessmentKey: str(30), isMandatory: { type: T.BOOLEAN, defaultValue: true },
});

export const Question = define('Question', 'questions', { taskId: num, questionText: T.TEXT, isRequired: T.BOOLEAN, sortOrder: num });

export const Resource = define('Resource', 'task_resources', {
  taskId: num, title: str(200), type: str(10), url: str(1000), storageKey: str(), originalName: str(), mimeType: str(120), sizeBytes: T.BIGINT.UNSIGNED,
});

export const Criterion = define('Criterion', 'evaluation_criteria', { taskId: num, name: str(150), maxMarks: dec, sortOrder: num });

export const Enrollment = define('Enrollment', 'user_program_enrollments', {
  userId: num, programId: num, startDate: T.DATEONLY, unlockMode: str(10), unlockTime: str(5), timezone: str(40), status: str(10), assignedBy: num,
});

export const EnrollmentPause = define('EnrollmentPause', 'enrollment_pauses', {
  enrollmentId: num, pausedAt: T.DATE, resumedAt: T.DATE, skippedFrom: T.DATEONLY, skippedTo: T.DATEONLY, reason: str(500), pausedBy: num, resumedBy: num,
});

export const Assignment = define('Assignment', 'task_assignments', { taskId: num, source: str(10), assignedBy: num, note: str(500) });

export const AssignmentUser = define('AssignmentUser', 'task_assignment_users', {
  assignmentId: num, taskId: num, userId: num, status: { type: str(20), defaultValue: 'assigned' },
  isManual: { type: T.BOOLEAN, defaultValue: false }, onHold: { type: T.BOOLEAN, defaultValue: false }, availableAt: T.DATE, dueAt: T.DATE, startedAt: T.DATE,
  submittedAt: T.DATE, completedAt: T.DATE, finalScore: dec, unlockNotifiedAt: T.DATE, dueRemindedAt: T.DATE, overdueNotifiedAt: T.DATE,
});

export const Submission = define('Submission', 'submissions', {
  assignmentUserId: num, userId: num, taskId: num, submissionNumber: num, status: { type: str(20), defaultValue: 'draft' },
  studentNotes: T.TEXT, isLate: { type: T.BOOLEAN, defaultValue: false }, submittedAt: T.DATE, reviewStartedAt: T.DATE, reviewedAt: T.DATE,
});

export const SubmissionAnswer = define('SubmissionAnswer', 'submission_answers', {
  submissionId: num, questionId: num, questionText: T.TEXT, answerText: T.TEXT('medium'),
});

export const SubmissionFile = define('SubmissionFile', 'submission_files', {
  submissionId: num, userId: num, kind: str(10), storageDriver: str(10), storageKey: str(), originalName: str(),
  mimeType: str(120), sizeBytes: T.BIGINT.UNSIGNED, durationSeconds: dec,
});

export const Upload = define('Upload', 'uploads', {
  id: { type: T.UUID, primaryKey: true }, userId: num, submissionId: num, kind: str(10), originalName: str(), mimeType: str(120),
  totalSize: T.BIGINT.UNSIGNED, chunkSize: num, storageKey: str(), storageUploadId: str(1024),
  status: { type: str(20), defaultValue: 'uploading' }, error: str(), fileId: num, expiresAt: T.DATE,
});

export const UploadPart = define('UploadPart', 'upload_parts', {
  uploadId: { type: T.UUID, primaryKey: true }, partNumber: { type: num, primaryKey: true }, sizeBytes: num, etag: str(),
});

export const Evaluation = define('Evaluation', 'evaluations', {
  submissionId: num, reviewerId: num, version: num, status: str(10), isCurrent: T.BOOLEAN, decision: str(20),
  totalMarks: dec, maxMarks: dec, changeReason: str(500), finalizedAt: T.DATE,
});

export const EvaluationScore = define('EvaluationScore', 'evaluation_scores', {
  evaluationId: num, criterionId: num, criterionName: str(150), maxMarks: dec, marks: dec, sortOrder: num,
});

export const FEEDBACK_FIELDS = ['didWell', 'grammarMistakes', 'pronunciationMistakes', 'incorrectSentences', 'correctedSentences', 'areasForImprovement', 'nextAttemptInstructions'];
export const Feedback = define('Feedback', 'feedback', {
  evaluationId: num, ...Object.fromEntries(FEEDBACK_FIELDS.map((f) => [f, T.TEXT])),
}, { freezeTableName: true });

export const WeeklyReport = define('WeeklyReport', 'weekly_reports', {
  userId: num, programId: num, weekStart: T.DATEONLY, weekEnd: T.DATEONLY,
  data: { type: T.JSON, get() { return parseJson(this.getDataValue('data')); } },
});
export const Certificate = define('Certificate', 'certificates', {
  certificateNumber: str(30), userId: num, programId: num, active: { type: T.BOOLEAN, defaultValue: true }, studentName: str(120), programTitle: str(200),
  startDate: T.DATEONLY, completionDate: T.DATEONLY, finalScore: dec, signatoryName: str(120), issuedBy: num, issuedAt: T.DATE,
  revokedBy: num, revokedAt: T.DATE, revokeReason: str(500),
});

// ---- Gemini AI ----
const claim = { nextAttemptAt: T.DATE, claimToken: str(36), claimedAt: T.DATE, errorCode: str(30) };
export const AiAnalysis = define('AiAnalysis', 'ai_video_analyses', {
  submissionId: num, userId: num, status: { type: str(12), defaultValue: 'queued' }, attempts: { type: num, defaultValue: 0 }, ...claim, model: str(80),
  speech: str(12), primaryLanguage: str(60), expiresAt: T.DATE,
  remoteFiles: { type: T.JSON, get() { return parseJson(this.getDataValue('remoteFiles')); } }, result: { type: T.JSON, get() { return parseJson(this.getDataValue('result')); } }, completedAt: T.DATE,
});
export const AiSegment = define('AiSegment', 'ai_transcript_segments', {
  analysisId: num, fileId: num, seq: num, startSeconds: dec, endSeconds: dec, language: str(60), text: T.TEXT, unclear: T.BOOLEAN,
}, { timestamps: false });
export const AiSession = define('AiSession', 'ai_coach_sessions', {
  userId: num, programId: num, taskId: num, dayNumber: num, topicKey: str(40), level: str(12), status: { type: str(12), defaultValue: 'connecting' }, endReason: str(30), model: str(80),
  startedAt: T.DATE, lastSeenAt: T.DATE, endedAt: T.DATE, durationSeconds: { type: num, defaultValue: 0 }, studentMessages: { type: num, defaultValue: 0 }, studentWords: { type: num, defaultValue: 0 },
  reportStatus: { type: str(12), defaultValue: 'none' }, reportAttempts: { type: num, defaultValue: 0 }, ...claim,
  report: { type: T.JSON, get() { return parseJson(this.getDataValue('report')); } }, recommendedLevel: str(12), expiresAt: T.DATE,
});
export const AiEligibility = define('AiEligibility', 'ai_eligibility', { userId: { type: num, primaryKey: true }, dateOfBirth: T.DATEONLY, method: str(20), verifiedBy: num, verifiedAt: T.DATE });
export const AiMessage = define('AiMessage', 'ai_coach_messages', { sessionId: num, seq: num, role: str(10), text: T.TEXT, atSeconds: num }, { timestamps: false });
export const AiMistake = define('AiMistake', 'ai_mistakes', {
  userId: num, analysisId: num, sessionId: num, category: str(30), original: str(1000), corrected: str(1000), explanation: str(1000), sourceSeq: num,
}, { updatedAt: false });
export const AiRecommendation = define('AiRecommendation', 'ai_recommendations', {
  userId: num, analysisId: num, sessionId: num, category: str(30), weakness: str(500), recommendation: str(1000), practice: str(1000),
}, { updatedAt: false });
export const AiUsage = define('AiUsage', 'ai_usage', {
  userId: num, module: str(10), analysisId: num, sessionId: num, model: str(80), status: str(10), errorCode: str(30),
  inputTokens: num, outputTokens: num, totalTokens: num, mediaSeconds: num, durationMs: num,
}, { updatedAt: false });
export const AiPreference = define('AiPreference', 'ai_preferences', { userId: { type: num, primaryKey: true }, level: str(12) });

const link = (parent, child, foreignKey, as, many) => {
  child.belongsTo(parent, { foreignKey, as });
  if (many) parent.hasMany(child, { foreignKey, as: many });
};
link(Role, User, 'roleId', 'role', 'users');
link(User, AuthSession, 'userId', 'user', 'sessions');
link(User, PushSubscription, 'userId', 'user');
link(AuthSession, PushSubscription, 'sessionId', 'session');
link(Notification, PushDelivery, 'notificationId', 'notification');
link(PushSubscription, PushDelivery, 'subscriptionId', 'subscription');
link(User, ActivityLog, 'userId', 'user');
link(User, EmailMessage, 'recipientUserId', 'user');
link(Program, Phase, 'programId', 'program', 'phases');
link(Program, Day, 'programId', 'program', 'days');
link(Phase, Day, 'phaseId', 'phase', 'days');
link(Day, Task, 'trainingDayId', 'day', 'tasks');
link(Task, Question, 'taskId', 'task', 'questions');
link(Task, Resource, 'taskId', 'task', 'resources');
link(Task, Criterion, 'taskId', 'task', 'criteria');
link(User, Enrollment, 'userId', 'user', 'enrollments');
link(Program, Enrollment, 'programId', 'program', 'enrollments');
link(Enrollment, EnrollmentPause, 'enrollmentId', 'enrollment', 'pauses');
link(Task, Assignment, 'taskId', 'task');
link(User, Assignment, 'assignedBy', 'assigner');
link(Assignment, AssignmentUser, 'assignmentId', 'assignment', 'recipients');
link(Task, AssignmentUser, 'taskId', 'task', 'recipients');
link(User, AssignmentUser, 'userId', 'user', 'assignments');
link(AssignmentUser, Submission, 'assignmentUserId', 'assignmentUser', 'submissions');
link(User, Submission, 'userId', 'user', 'submissions');
link(Task, Submission, 'taskId', 'task', 'submissions');
link(Submission, SubmissionAnswer, 'submissionId', 'submission', 'answers');
link(Submission, SubmissionFile, 'submissionId', 'submission', 'files');
link(Submission, Evaluation, 'submissionId', 'submission', 'evaluations');
link(User, Evaluation, 'reviewerId', 'reviewer');
link(Evaluation, EvaluationScore, 'evaluationId', 'evaluation', 'scores');
Feedback.belongsTo(Evaluation, { foreignKey: 'evaluationId', as: 'evaluation' });
link(User, WeeklyReport, 'userId', 'user');
link(Program, WeeklyReport, 'programId', 'program');
link(Submission, AiAnalysis, 'submissionId', 'submission');
Submission.hasOne(AiAnalysis, { foreignKey: 'submissionId', as: 'aiAnalysis' });
link(User, AiAnalysis, 'userId', 'user');
link(AiAnalysis, AiSegment, 'analysisId', 'analysis', 'segments');
link(User, AiSession, 'userId', 'user');
link(Program, AiSession, 'programId', 'program');
link(Task, AiSession, 'taskId', 'task');
link(AiSession, AiMessage, 'sessionId', 'session', 'messages');
link(AiAnalysis, AiMistake, 'analysisId', 'analysis', 'mistakes');
link(AiSession, AiMistake, 'sessionId', 'session', 'mistakes');
link(AiAnalysis, AiRecommendation, 'analysisId', 'analysis', 'recommendations');
link(AiSession, AiRecommendation, 'sessionId', 'session', 'recommendations');
link(User, AiRecommendation, 'userId', 'user');
link(User, AiUsage, 'userId', 'user');
link(User, AiEligibility, 'userId', 'user');
link(User, AiEligibility, 'verifiedBy', 'verifier');
link(User, Certificate, 'userId', 'user');
link(User, Certificate, 'issuedBy', 'issuer');
Evaluation.hasOne(Feedback, { foreignKey: 'evaluationId', as: 'feedback' });

export { sequelize };
