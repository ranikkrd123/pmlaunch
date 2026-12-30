import { Op } from 'sequelize';
import { AiMessage, AiMistake, AiRecommendation, AiSession, sequelize } from '../../models/index.js';
import { TOPICS, openTopics } from './curriculum.js';
import { isEligible } from './eligibility.js';
import { AiError } from './errors.js';
import { generateJson } from './gemini.js';
import { SESSION_SYSTEM, sessionTask } from './prompts.js';
import { groundMistakes, sessionShape } from './shapes.js';
import { recordUsage } from './usage.js';
import { rowsOf } from './videoAnalysis.js';

const FEW_WORDS = 25;
const NOT_ENOUGH = { rating: 'insufficient_evidence', comment: 'The conversation was too short to judge this.' };
export const NO_SOUND = { rating: 'insufficient_evidence', comment: 'Not judged: the report is made from the written transcript. The sound of a conversation is not stored.' };
export const wordsOf = (text) => text.split(/\s+/).filter((w) => /\p{L}|\p{N}/u.test(w)).length;

/** Turns the transcript of a finished conversation into a report. */
export async function writeReport(row) {
  if (!(await isEligible(row.userId))) throw new AiError('NOT_ELIGIBLE');
  const startedAt = Date.now();
  const messages = await AiMessage.findAll({ where: { sessionId: row.id }, order: ['seq'] });
  const topics = (await openTopics(row.userId)).topics.filter((t) => t.days.length);
  const topic = TOPICS.find((t) => t.key === row.topicKey);
  let answer;
  try {
    answer = await generateJson({ system: SESSION_SYSTEM, schema: sessionShape, maxOutputTokens: 12_288, parts: [{ text: sessionTask({ topic, level: row.level, dayNumber: row.dayNumber, topics: topics.length ? topics : [topic], messages }) }] });
  } catch (error) {
    await recordUsage({ userId: row.userId, module: 'report', sessionId: row.id, startedAt, error: error instanceof AiError ? error : new AiError('INTERNAL') });
    throw error;
  }
  const d = answer.data;
  const short = row.studentWords < FEW_WORDS;
  const mistakes = groundMistakes(d.mistakes, messages.filter((m) => m.role === 'student'));
  const weakAreas = d.weakAreas.filter((w) => !['pronunciation', 'delivery'].includes(w.category)); // there was no sound to judge
  const areas = { ...(short ? Object.fromEntries(Object.keys(d.areas).map((k) => [k, NOT_ENOUGH])) : d.areas), pronunciation: NO_SOUND };
  await sequelize.transaction(async (transaction) => {
    await recordUsage({ userId: row.userId, module: 'report', sessionId: row.id, startedAt, usage: answer.usage, model: answer.model }, transaction);
    const [mine] = await AiSession.update({
      reportStatus: 'completed', errorCode: null, claimToken: null, recommendedLevel: short ? null : d.recommendedLevel,
      report: { summary: d.summary, areas, strengths: d.strengths, nextTopicKey: topics.some((t) => t.key === d.nextTopicKey) ? d.nextTopicKey : null, levelReason: short ? null : d.levelReason },
    }, { where: { id: row.id, claimToken: row.claimToken, reportStatus: 'processing' }, transaction });
    if (!mine) return;
    const [m, r] = rowsOf({ userId: row.userId, sessionId: row.id }, { mistakes, weakAreas });
    await AiMistake.bulkCreate(m, { transaction });
    await AiRecommendation.bulkCreate(r, { transaction });
  });
}

const GONE = 2 * 60_000;
/** Closes conversations whose server process is gone. A running one reports every 30 seconds. */
export async function closeStale() {
  const limit = new Date(Date.now() - GONE);
  const rows = await AiSession.findAll({ where: { status: ['connecting', 'active'], [Op.or]: [{ lastSeenAt: { [Op.lt]: limit } }, { lastSeenAt: null, createdAt: { [Op.lt]: limit } }] } });
  for (const s of rows) {
    const talked = s.status === 'active';
    await AiSession.update({
      status: talked ? 'ended' : 'failed', endReason: 'server_restart', endedAt: s.lastSeenAt ?? s.createdAt, durationSeconds: talked ? Math.max(0, Math.round((s.lastSeenAt - s.startedAt) / 1000)) : 0,
      reportStatus: s.studentMessages ? 'queued' : 'none',
    }, { where: { id: s.id, status: s.status } });
  }
}
