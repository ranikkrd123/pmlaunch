import { Op } from 'sequelize';
import { AiAnalysis, AiSession, AiUsage } from '../../models/index.js';
import { env } from '../../config/env.js';
import { dayStart, localDate } from '../../utils/dates.js';
import { getSettings } from '../settings.js';

export const today = () => ({ [Op.gte]: dayStart(localDate(new Date())) });

/** One row per call to Gemini, also for failed calls. */
export const recordUsage = ({ usage, error, startedAt, ...row }, transaction) => AiUsage.create({
  model: env.GEMINI_MODEL, ...row, status: error ? 'failed' : 'ok', errorCode: error?.code ?? null,
  ...(usage ?? error?.usage), durationMs: Date.now() - startedAt,
}, { transaction });

/** What a student has used today and may still use. */
export async function limitsOf(userId, transaction) {
  const { ai } = await getSettings(transaction);
  const [videos, sessions] = await Promise.all([
    AiAnalysis.count({ where: { userId, createdAt: today() }, transaction }),
    // A conversation that could not even start does not count.
    AiSession.count({ where: { userId, createdAt: today(), status: { [Op.ne]: 'failed' } }, transaction }),
  ]);
  return {
    videos: { used: videos, limit: ai.videosPerStudentPerDay }, sessions: { used: sessions, limit: ai.sessionsPerStudentPerDay },
    maxSessionMinutes: ai.maxSessionMinutes, maxVideoMinutes: ai.maxVideoMinutes, levels: ai.levels,
  };
}
export const canUse = async () => {
  const { ai } = await getSettings();
  return { video: env.aiReady && ai.videoEnabled, coach: env.aiReady && ai.coachEnabled };
};
