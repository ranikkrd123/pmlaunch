// Everything the student and admin pages show about AI.
import { Op, col, fn, literal } from 'sequelize';
import { AiAnalysis, AiEligibility, AiMessage, AiMistake, AiPreference, AiRecommendation, AiSegment, AiSession, AiUsage, Evaluation, Program, Submission, User } from '../../models/index.js';
import { env } from '../../config/env.js';
import { dayEnd, dayStart } from '../../utils/dates.js';
import { notFound } from '../../utils/errors.js';
import { presentTaskRef, taskTree } from '../assignments.js';
import { ROLE } from '../notifications.js';
import { getSettings } from '../settings.js';
import { presentEvaluation } from '../submissionViews.js';
import { currentSession, liveCount } from './coach.js';
import { openTopics, topicTitle } from './curriculum.js';
import { isEligible } from './eligibility.js';
import { errorText } from './errors.js';
import { RETENTION_DAYS } from './retention.js';
import { CATEGORIES, LEVELS } from './shapes.js';
import { canUse, limitsOf, today } from './usage.js';
import { analysisState } from './videoAnalysis.js';

const label = (c) => CATEGORIES[c] ?? c;
const DAYS_30 = () => new Date(Date.now() - 30 * 86400_000);
const within = ({ from, to }) => ((from || to) ? { createdAt: { ...(from && { [Op.gte]: dayStart(from) }), ...(to && { [Op.lte]: dayEnd(to) }) } } : {});
const person = (u) => u && { id: u.id, fullName: u.fullName };
const byId = (a, b) => a.id - b.id;
const presentMistake = (m) => ({ id: m.id, category: m.category, categoryLabel: label(m.category), original: m.original, corrected: m.corrected, explanation: m.explanation, source: m.sourceSeq });
const presentAdvice = (r) => ({ id: r.id, category: r.category, categoryLabel: label(r.category), weakness: r.weakness, recommendation: r.recommendation, practice: r.practice, createdAt: r.createdAt, analysisId: r.analysisId, sessionId: r.sessionId });
const areasOf = (areas) => Object.keys(CATEGORIES).filter((key) => areas?.[key]).map((key) => ({ key, label: label(key), ...areas[key] })); // MySQL does not keep the order

// ---- video analysis ----
const presentAnalysis = (a) => ({ id: a.id, submissionId: a.submissionId, status: a.status, speech: a.speech, requestedAt: a.createdAt, completedAt: a.completedAt, expiresAt: a.status === 'completed' ? a.expiresAt : null, error: errorText(a.errorCode), willRetry: a.status === 'queued' && a.attempts > 0, nextAttemptAt: a.nextAttemptAt });
const SUBMISSION = { model: Submission, as: 'submission', required: true, include: [taskTree({ kind: 'all' })] };
const withSubmission = (a) => ({ ...presentAnalysis(a), attempt: a.submission.submissionNumber, submittedAt: a.submission.submittedAt, task: presentTaskRef(a.submission.task), ...(a.user && { user: person(a.user) }) });

export async function listAnalyses({ userId, status, page, pageSize, admin, ...dates }) {
  const { rows, count } = await AiAnalysis.findAndCountAll({
    where: { ...(userId && { userId }), ...(status && { status }), ...within(dates) }, include: [SUBMISSION, ...(admin ? [{ model: User, as: 'user', paranoid: false }] : [])],
    order: [['id', 'DESC']], limit: pageSize, offset: (page - 1) * pageSize,
  });
  return { items: rows.map((a) => ({ ...withSubmission(a), ...(admin && { errorCode: a.errorCode, attempts: a.attempts }) })), total: count, page, pageSize };
}
/** The feedback for one submission version. Students get only their own; administrators also see the official evaluation next to it. */
export async function getAnalysis(submissionId, { userId } = {}) {
  const { submission, row, blocked } = await analysisState(submissionId, userId);
  const versions = await Submission.findAll({ where: { assignmentUserId: submission.assignmentUserId, status: { [Op.ne]: 'draft' } }, include: [{ model: AiAnalysis, as: 'aiAnalysis' }], order: [['submissionNumber', 'DESC']] });
  const hidden = userId && blocked?.code === 'age';
  const base = {
    submission: { id: submission.id, attempt: submission.submissionNumber, submittedAt: submission.submittedAt, status: submission.status }, task: presentTaskRef(submission.task),
    videos: submission.files.filter((f) => f.kind === 'video').sort(byId).map((f) => ({ id: f.id, originalName: f.originalName, durationSeconds: f.durationSeconds == null ? null : Number(f.durationSeconds) })),
    versions: versions.map((v) => ({ id: v.id, attempt: v.submissionNumber, submittedAt: v.submittedAt, aiStatus: hidden ? null : v.aiAnalysis?.status ?? null })), blocked, analysis: null,
  };
  if (!userId) {
    const [student, evaluation] = await Promise.all([
      User.findByPk(submission.userId, { paranoid: false }),
      Evaluation.findOne({ where: { submissionId, isCurrent: true, status: 'final' }, include: ['scores', 'feedback', { model: User, as: 'reviewer', paranoid: false }] }),
    ]);
    Object.assign(base, { user: person(student), evaluation: evaluation && presentEvaluation(evaluation) });
  }
  if (!row) return base;
  base.analysis = { ...presentAnalysis(row), ...(!userId && { errorCode: row.errorCode, attempts: row.attempts, model: row.model }) };
  if (row.status !== 'completed') return base;
  const own = { where: { analysisId: row.id }, order: ['id'] };
  const [segments, mistakes, advice] = await Promise.all([AiSegment.findAll({ ...own, order: ['seq'] }), AiMistake.findAll(own), AiRecommendation.findAll(own)]);
  const place = new Map(segments.map((s) => [s.seq, { fileId: s.fileId, startSeconds: Number(s.startSeconds) }]));
  Object.assign(base.analysis, row.result, {
    areas: areasOf(row.result.areas), primaryLanguage: row.primaryLanguage,
    segments: segments.map((s) => ({ seq: s.seq, fileId: s.fileId, startSeconds: Number(s.startSeconds), endSeconds: Number(s.endSeconds), language: s.language, text: s.text, unclear: s.unclear })),
    mistakes: mistakes.map((m) => ({ ...presentMistake(m), ...place.get(m.sourceSeq) })), weakAreas: advice.map(presentAdvice),
  });
  return base;
}

// ---- conversations ----
const presentSession = (s) => ({
  id: s.id, status: s.status, endReason: s.endReason, topicKey: s.topicKey, topicTitle: topicTitle(s.topicKey), dayNumber: s.dayNumber, level: s.level, startedAt: s.startedAt ?? s.createdAt, endedAt: s.endedAt,
  durationSeconds: s.durationSeconds, responses: s.studentMessages, words: s.studentWords, reportStatus: s.reportStatus, expiresAt: s.reportStatus === 'expired' ? null : s.expiresAt, error: errorText(s.errorCode), ...(s.user && { user: person(s.user) }),
});
export async function listSessions({ userId, status, page, pageSize, admin, ...dates }) {
  const { rows, count } = await AiSession.findAndCountAll({
    // A start that failed is of no interest to the student.
    where: { ...(userId && { userId }), ...(status ? { status } : !admin && { status: { [Op.ne]: 'failed' } }), ...within(dates) },
    attributes: { include: [[literal('(SELECT COUNT(*) FROM ai_mistakes m WHERE m.session_id = `AiSession`.`id`)'), 'mistakeCount']] },
    include: admin ? [{ model: User, as: 'user', paranoid: false }] : [], order: [['id', 'DESC']], limit: pageSize, offset: (page - 1) * pageSize,
  });
  return { items: rows.map((s) => ({ ...presentSession(s), mistakes: Number(s.get('mistakeCount')), ...(admin && { errorCode: s.errorCode }) })), total: count, page, pageSize };
}
export async function getSession(id, { userId } = {}) {
  const s = await AiSession.findOne({ where: { id, ...(userId && { userId }) }, include: [{ model: User, as: 'user', paranoid: false }, { model: Program, as: 'program', paranoid: false }, { model: AiMessage, as: 'messages' }, { model: AiMistake, as: 'mistakes' }, { model: AiRecommendation, as: 'recommendations' }] });
  if (!s) throw notFound('Conversation');
  return {
    ...presentSession(s), programTitle: s.program.title, willRetry: s.reportStatus === 'queued' && s.reportAttempts > 0, ...(!userId && { errorCode: s.errorCode, model: s.model }),
    messages: s.messages.sort((a, b) => a.seq - b.seq).map((m) => ({ seq: m.seq, role: m.role, text: m.text, atSeconds: m.atSeconds })),
    report: s.report && { ...s.report, areas: areasOf(s.report.areas), nextTopicTitle: s.report.nextTopicKey && topicTitle(s.report.nextTopicKey), recommendedLevel: s.recommendedLevel, mistakes: s.mistakes.sort(byId).map(presentMistake), weakAreas: s.recommendations.sort(byId).map(presentAdvice) },
  };
}

/** A suggestion only: the student decides. Two of the last three conversations must agree. */
async function levelAdvice(userId, level, allowed) {
  const last = await AiSession.findAll({ where: { userId, recommendedLevel: { [Op.ne]: null } }, order: [['id', 'DESC']], limit: 3, attributes: ['recommendedLevel'] });
  return LEVELS.find((l) => l !== level && allowed.includes(l) && last.filter((s) => s.recommendedLevel === l).length >= 2) ?? null;
}
/** Choices for the start of a conversation. */
export async function coachSetup(userId) {
  const [eligible, { program, currentDay, topics, switchedOff }, limits, can, saved] = await Promise.all([isEligible(userId), openTopics(userId), limitsOf(userId), canUse(), AiPreference.findByPk(userId)]);
  const wanted = saved?.level ?? 'beginner';
  const level = limits.levels.includes(wanted) ? wanted : limits.levels[0];
  return {
    available: can.coach && !switchedOff && eligible, needsAge: can.coach && !eligible, program: program && { id: program.id, title: program.title }, currentDay, level, suggestedLevel: await levelAdvice(userId, level, limits.levels), levels: LEVELS.filter((l) => limits.levels.includes(l)),
    topics: topics.map((t) => ({ key: t.key, title: t.title, about: t.about, from: t.from, to: t.to, open: t.days.length > 0, days: t.days.map(({ taskId, dayNumber, title }) => ({ taskId, dayNumber, title })) })),
    sessions: limits.sessions, maxSessionMinutes: limits.maxSessionMinutes, running: currentSession(userId),
  };
}
const grouped = async (Model, where) => (await Model.findAll({ where, attributes: ['category', [fn('COUNT', col('id')), 'n']], group: ['category'], raw: true })).map((x) => ({ category: x.category, label: label(x.category), count: Number(x.n) })).sort((a, b) => b.count - a.count);

export async function studentOverview(userId) {
  const allowed = await canUse();
  if (!(await isEligible(userId))) return { needsAge: allowed.video || allowed.coach, can: { video: false, coach: false } };
  const recent = { userId, createdAt: { [Op.gte]: DAYS_30() } };
  const few = { page: 1, pageSize: 5 };
  const can = allowed;
  const [limits, analyses, sessions, mistakeGroups, weakGroups, mistakes, advice, totals] = await Promise.all([
    limitsOf(userId), listAnalyses({ userId, ...few }), listSessions({ userId, ...few }), grouped(AiMistake, recent), grouped(AiRecommendation, recent),
    AiMistake.findAll({ where: { ...recent, category: 'grammar' }, order: [['id', 'DESC']], limit: 5 }), AiRecommendation.findAll({ where: { userId }, order: [['id', 'DESC']], limit: 20 }),
    AiSession.findOne({ where: { userId, status: 'ended' }, attributes: [[fn('COUNT', col('id')), 'n'], [fn('SUM', col('duration_seconds')), 'seconds']], raw: true }),
  ]);
  const newest = [...new Map([...advice].reverse().map((r) => [r.weakness.toLowerCase(), r])).values()].sort((a, b) => b.id - a.id).slice(0, 4); // the same advice only once
  return {
    can, limits, analyses: analyses.items, sessions: sessions.items, mistakeGroups, weakGroups, grammar: mistakes.map(presentMistake), advice: newest.map(presentAdvice),
    totals: { analyses: await AiAnalysis.count({ where: { userId, status: ['completed', 'expired'] } }), sessions: Number(totals.n), minutes: Math.round(Number(totals.seconds ?? 0) / 60) },
  };
}

// ---- administration ----
const sums = [[fn('COUNT', col('AiUsage.id')), 'calls'], [literal("SUM(`AiUsage`.`status` = 'failed')"), 'failed'], [fn('SUM', col('total_tokens')), 'tokens'], [fn('SUM', col('input_tokens')), 'inputTokens'], [fn('SUM', col('output_tokens')), 'outputTokens'], [fn('SUM', col('media_seconds')), 'seconds']];
const numbers = (x) => Object.fromEntries(['calls', 'failed', 'tokens', 'inputTokens', 'outputTokens', 'seconds'].map((k) => [k, Number(x?.[k] ?? 0)]));
const byModule = async (where) => {
  const rows = await AiUsage.findAll({ where, attributes: ['module', ...sums], group: ['module'], raw: true });
  return ['video', 'coach', 'report'].map((module) => ({ module, ...numbers(rows.find((r) => r.module === module)) }));
};
export async function adminOverview() {
  const { ai } = await getSettings();
  const students = { model: User, as: 'user', required: true, where: { status: 'active', roleId: ROLE.STUDENT } };
  const [day, month, waiting, failures, programs, weak, verified, active] = await Promise.all([
    byModule({ createdAt: today() }), byModule({ createdAt: { [Op.gte]: DAYS_30() } }), AiAnalysis.count({ where: { status: ['queued', 'processing'] } }),
    AiAnalysis.count({ where: { status: 'failed' } }), Program.findAll({ order: [['id', 'ASC']] }), grouped(AiRecommendation, { createdAt: { [Op.gte]: DAYS_30() } }), AiEligibility.count({ include: [students] }), User.count({ where: students.where }),
  ]);
  return { students: { verified, active }, retentionDays: RETENTION_DAYS, configured: env.aiReady, models: { video: env.GEMINI_MODEL, coach: env.GEMINI_LIVE_MODEL }, settings: ai, day, month, waiting, failures, talking: liveCount(), programs: programs.map((p) => ({ id: p.id, title: p.title, aiEnabled: p.aiEnabled })), weakAreas: weak };
}
export async function usageByStudent({ page, pageSize, userId, ...dates }) {
  const where = { ...within(dates), ...(userId && { userId }) };
  const total = await AiUsage.count({ where, distinct: true, col: 'userId' });
  const rows = await AiUsage.findAll({
    where, include: [{ model: User, as: 'user', attributes: ['id', 'fullName'], paranoid: false }], group: ['AiUsage.user_id', 'user.id', 'user.full_name'], order: [[literal('tokens'), 'DESC'], ['userId', 'ASC']], subQuery: false,
    attributes: ['userId', ...sums, ...['video', 'coach', 'report'].map((m) => [literal(`SUM(\`AiUsage\`.\`module\` = '${m}')`), m])], limit: pageSize, offset: (page - 1) * pageSize, raw: true, nest: true,
  });
  return { items: rows.map((r) => ({ id: r.userId, user: r.user, ...numbers(r), video: Number(r.video), coach: Number(r.coach), report: Number(r.report) })), total, page, pageSize };
}
/** Work that did not succeed, newest first. */
export async function listFailures({ page, pageSize }) {
  const { rows, count } = await AiUsage.findAndCountAll({ where: { status: 'failed' }, include: [{ model: User, as: 'user', paranoid: false }], order: [['id', 'DESC']], limit: pageSize, offset: (page - 1) * pageSize });
  const analyses = new Map((await AiAnalysis.findAll({ where: { id: rows.flatMap((r) => r.analysisId ?? []) } })).map((a) => [a.id, a]));
  return { items: rows.map((r) => { const a = analyses.get(r.analysisId); return { id: r.id, module: r.module, user: person(r.user), errorCode: r.errorCode, error: errorText(r.errorCode), createdAt: r.createdAt, submissionId: a?.submissionId ?? null, analysisStatus: a?.status ?? null, sessionId: r.sessionId }; }), total: count, page, pageSize };
}
export async function listAdvice({ page, pageSize, userId, category }) {
  const { rows, count } = await AiRecommendation.findAndCountAll({ where: { ...(userId && { userId }), ...(category && { category }) }, include: [{ model: User, as: 'user', paranoid: false }, { model: AiAnalysis, as: 'analysis' }], order: [['id', 'DESC']], limit: pageSize, offset: (page - 1) * pageSize });
  return { items: rows.map((r) => ({ ...presentAdvice(r), submissionId: r.analysis?.submissionId ?? null, user: person(r.user) })), total: count, page, pageSize };
}
