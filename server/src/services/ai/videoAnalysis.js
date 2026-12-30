import { Op } from 'sequelize';
import { AiAnalysis, AiMistake, AiRecommendation, AiSegment, Phase, Submission, SubmissionFile, User, sequelize } from '../../models/index.js';
import { env } from '../../config/env.js';
import { storageFor } from '../../storage/index.js';
import { conflict, notFound } from '../../utils/errors.js';
import { taskTree } from '../assignments.js';
import { audit } from '../audit.js';
import { notify } from '../notifications.js';
import { getSettings } from '../settings.js';
import { AGE_TEXT, isEligible } from './eligibility.js';
import { AiError } from './errors.js';
import { deleteFile, generateJson, uploadFile, waitUntilReady } from './gemini.js';
import { VIDEO_SYSTEM, videoTask } from './prompts.js';
import { RETENTION_DAYS, expiryFrom } from './retention.js';
import { groundMistakes, videoShape } from './shapes.js';
import { recordUsage, today } from './usage.js';

const MAX_BYTES = 2 * 1024 ** 3; // per file, limit of the Gemini Files API
const REASONS = {
  age: AGE_TEXT, expired: `This AI feedback was deleted after ${RETENTION_DAYS} days.`,
  off: 'AI feedback is switched off at the moment.', no_video: 'AI feedback is made for videos. This submission has none.',
  too_long: (m) => `AI feedback works for videos of up to ${m} minutes in total.`, own_limit: 'You have reached the AI feedback limit for today. You can ask for it again tomorrow.',
  too_large: 'AI feedback works for videos of up to 2 GB. Your trainer still sees this one.',
  total_limit: 'The AI feedback limit for today is reached. You can ask for it again tomorrow.',
};
const MIME = { 'video/quicktime': 'video/mov' }; // the name Google uses

/** Why a submission cannot be analysed now, or null. */
async function obstacle(submission, transaction) {
  const { ai } = await getSettings(transaction);
  if (!env.aiReady || !ai.videoEnabled || !submission.task.day.program.aiEnabled) return ['off'];
  if (!(await isEligible(submission.userId, transaction))) return ['age'];
  const videos = submission.files.filter((f) => f.kind === 'video');
  if (!videos.length) return ['no_video'];
  if (videos.reduce((n, f) => n + Number(f.durationSeconds ?? 0), 0) > ai.maxVideoMinutes * 60) return ['too_long', ai.maxVideoMinutes];
  if (videos.some((f) => Number(f.sizeBytes) > MAX_BYTES)) return ['too_large'];
  if (await AiAnalysis.count({ where: { userId: submission.userId, createdAt: today() }, transaction }) >= ai.videosPerStudentPerDay) return ['own_limit'];
  if (await AiAnalysis.count({ where: { createdAt: today() }, transaction }) >= ai.videosPerDay) return ['total_limit'];
  return null;
}
const explain = ([code, value]) => ({ code, message: typeof REASONS[code] === 'function' ? REASONS[code](value) : REASONS[code] });
const load = (id, userId, transaction) => Submission.findOne({
  where: { id, status: { [Op.ne]: 'draft' }, ...(userId && { userId }) }, include: [taskTree({ kind: 'all' }, { include: ['questions'] }), 'files'], transaction,
});

/** Puts one submission version in the queue. The same version is never analysed twice. */
export const requestAnalysis = (submissionId, ctx, { userId, automatic } = {}) => sequelize.transaction(async (transaction) => {
  const submission = await load(submissionId, userId, transaction);
  if (!submission) throw notFound('Submission');
  await User.findByPk(submission.userId, { transaction, lock: transaction.LOCK.UPDATE }); // two requests at once cannot pass the daily limit
  const old = await AiAnalysis.findOne({ where: { submissionId }, transaction, lock: transaction.LOCK.UPDATE });
  if (old && !['failed', 'expired'].includes(old.status)) { if (automatic) return old; throw conflict('This submission already has AI feedback or is waiting for it', { code: 'AI_EXISTS' }); }
  if (old?.status === 'expired') throw conflict(explain(['expired']).message, { code: 'AI_NOT_POSSIBLE' });
  const problem = await obstacle(submission, transaction);
  // A failed analysis has already used its place in the daily limit.
  if (problem && !(old && ['own_limit', 'total_limit'].includes(problem[0]))) { if (automatic) return null; throw conflict(explain(problem).message, { code: 'AI_NOT_POSSIBLE' }); }
  const fresh = { status: 'queued', attempts: 0, nextAttemptAt: null, claimToken: null, claimedAt: null, errorCode: null };
  const row = old ? await old.update(fresh, { transaction }) : await AiAnalysis.create({ submissionId, userId: submission.userId, expiresAt: expiryFrom() }, { transaction });
  if (!automatic) await audit(ctx, old ? 'ai.analysis_retried' : 'ai.analysis_requested', 'submission', submissionId, null, transaction);
  return row;
});

const clamp = (n, max) => Math.max(0, max ? Math.min(n, max) : n);
const EMPTY = { rating: 'insufficient_evidence', comment: 'There is not enough clear speech to judge this.' };

/** Corrects what a schema cannot: times inside the video, corrections that were really said, no judgement without speech. */
export function tidy(data, videos) {
  const segments = data.segments.filter((s) => s.text && videos[s.video - 1]).map((s, i) => {
    const length = Number(videos[s.video - 1].durationSeconds ?? 0);
    const start = clamp(s.startSeconds, length);
    return { fileId: videos[s.video - 1].id, seq: i + 1, was: data.segments.indexOf(s) + 1, startSeconds: start, endSeconds: Math.max(start, clamp(s.endSeconds, length)), language: s.language, text: s.text, unclear: s.unclear };
  });
  const heard = segments.some((s) => !s.unclear) && data.speech !== 'none';
  const { areas } = data;
  if (!heard) for (const key of Object.keys(areas)) areas[key] = EMPTY;
  const moved = data.mistakes.map((m) => ({ ...m, source: segments.find((s) => s.was === m.source)?.seq }));
  return {
    speech: heard ? data.speech : data.speech === 'none' || !segments.length ? 'none' : 'unclear', primaryLanguage: heard ? data.primaryLanguage : null,
    segments: segments.map(({ was, ...s }) => s), mistakes: heard ? groundMistakes(moved, segments) : [], weakAreas: heard ? data.weakAreas : [],
    result: {
      summary: data.summary, areas, betterWords: heard ? data.betterWords : [], strengths: heard ? data.strengths : [], sampleAnswer: heard ? data.sampleAnswer : '',
      task: heard ? data.task : { rating: 'insufficient_evidence', points: [] },
    },
  };
}
export const rowsOf = (owner, { mistakes, weakAreas }) => [
  mistakes.map(({ source, ...m }) => ({ ...owner, ...m, sourceSeq: source })), weakAreas.map((w) => ({ ...owner, ...w })),
];

/** Does the work for one claimed row. `claimToken` makes sure that only the newest worker saves. */
export async function analyse(row) {
  const startedAt = Date.now();
  const submission = await load(row.submissionId);
  const files = (submission?.files ?? []).filter((f) => f.kind === 'video').sort((a, b) => a.id - b.id);
  if (!files.length) throw new AiError('FILE_MISSING');
  const seconds = files.reduce((n, f) => n + Number(f.durationSeconds ?? 0), 0);
  if (!(await isEligible(submission.userId))) throw new AiError('NOT_ELIGIBLE'); // it may have changed while waiting
  const sent = [...row.remoteFiles ?? []]; // copies left by a try that was cut off
  const old = sent.length;
  // Written down before use, so that a copy is deleted at Google even if this server stops now.
  const remember = (list) => AiAnalysis.update({ remoteFiles: list.length ? list.map(({ name, at }) => ({ name, at: at ?? new Date() })) : null }, { where: { id: row.id, claimToken: row.claimToken } });
  let answer;
  try {
    for (const f of files) {
      sent.push(await uploadFile({ store: await storageFor(f.storageDriver), key: f.storageKey, size: Number(f.sizeBytes), mimeType: MIME[f.mimeType] ?? f.mimeType }));
      await remember(sent);
    }
    const fresh = sent.slice(old);
    for (const f of fresh) await waitUntilReady(f);
    const questions = [...submission.task.questions].sort((a, b) => a.sortOrder - b.sortOrder || a.id - b.id);
    const { phase } = submission.task.day;
    const phaseNumber = phase && 1 + await Phase.count({ where: { programId: phase.programId, sortOrder: { [Op.lt]: phase.sortOrder } } });
    const text = videoTask({ task: submission.task, phaseNumber, questions, notes: submission.studentNotes, videos: files.map((f) => ({ seconds: Number(f.durationSeconds ?? 0) })) });
    answer = await generateJson({ system: VIDEO_SYSTEM, schema: videoShape, parts: [...fresh.map((f) => ({ fileData: { fileUri: f.uri, mimeType: f.mimeType } })), { text }] });
  } catch (error) {
    await recordUsage({ userId: row.userId, module: 'video', analysisId: row.id, mediaSeconds: Math.round(seconds), startedAt, error: error instanceof AiError ? error : new AiError('INTERNAL') });
    throw error;
  } finally {
    const gone = await Promise.all(sent.map(deleteFile));
    if (sent.length) await remember(sent.filter((_, i) => !gone[i])); // the rest is tried again by retention.js
  }
  const clean = tidy(answer.data, files);
  await sequelize.transaction(async (transaction) => {
    await recordUsage({ userId: row.userId, module: 'video', analysisId: row.id, model: answer.model, mediaSeconds: Math.round(seconds), startedAt, usage: answer.usage }, transaction);
    const [mine] = await AiAnalysis.update({
      status: 'completed', completedAt: new Date(), expiresAt: expiryFrom(), errorCode: null, claimToken: null, model: answer.model, speech: clean.speech, primaryLanguage: clean.primaryLanguage, result: clean.result,
    }, { where: { id: row.id, claimToken: row.claimToken, status: 'processing' }, transaction });
    if (!mine) return;
    const [mistakes, recommendations] = rowsOf({ userId: row.userId, analysisId: row.id }, clean);
    await AiSegment.bulkCreate(clean.segments.map((s) => ({ ...s, analysisId: row.id })), { transaction });
    await AiMistake.bulkCreate(mistakes, { transaction });
    await AiRecommendation.bulkCreate(recommendations, { transaction });
    await notify(row.userId, { type: 'ai_feedback', title: 'Your AI feedback is ready', body: `${submission.task.title}. Your trainer still gives the official marks.`, link: `/student/ai/feedback/${row.submissionId}`, dedupeKey: `ai-feedback:${row.id}` }, transaction);
  });
}

/** State for the page of one submission: the analysis, or why there is none. */
export async function analysisState(submissionId, userId) {
  const submission = await load(submissionId, userId);
  if (!submission) throw notFound('Submission');
  const row = await AiAnalysis.findOne({ where: { submissionId } });
  // A student without a verified age gets no AI content at all, also none from before.
  if (userId && row && !(await isEligible(userId))) return { submission, row: null, blocked: explain(['age']) };
  if (row?.status === 'expired') return { submission, row, blocked: explain(['expired']) };
  const problem = !row || row.status === 'failed' ? await obstacle(submission) : null;
  const blocked = problem && !(row && ['own_limit', 'total_limit'].includes(problem[0])) ? explain(problem) : null;
  return { submission, row, blocked };
}
export const videoFiles = (submissionId) => SubmissionFile.findAll({ where: { submissionId, kind: 'video' }, order: ['id'] });
