// AI transcripts and reports live for 90 days. Then their content is deleted and only an empty entry stays (date, topic, length, usage numbers),
// so that a version is not analysed a second time and the limits and usage figures stay right.
// This file may only touch the AI tables. Submissions, files, evaluations, assignments and users are never changed here.
import { Op } from 'sequelize';
import { AiAnalysis, AiMessage, AiMistake, AiRecommendation, AiSegment, AiSession, sequelize } from '../../models/index.js';
import { deleteFile } from './gemini.js';

export const RETENTION_DAYS = 90;
export const expiryFrom = (date = new Date()) => new Date(+date + RETENTION_DAYS * 86400_000);
const BATCH = 100;
const GOOGLE_KEEPS = 48 * 3600_000; // after that Google has deleted a file by itself

async function inBatches(find, empty) {
  for (let total = 0; ;) {
    const ids = (await find()).map((r) => r.id);
    if (!ids.length) return total;
    await sequelize.transaction((transaction) => empty(ids, transaction));
    total += ids.length;
  }
}
/** Copies at Google that could not be deleted right after the analysis, for example because the server stopped. */
async function deleteLeftCopies(now) {
  const rows = await AiAnalysis.findAll({ where: { remoteFiles: { [Op.ne]: null }, [Op.or]: [{ status: { [Op.ne]: 'processing' } }, { claimedAt: { [Op.lt]: new Date(+now - 30 * 60_000) } }] }, limit: BATCH });
  let deleted = 0;
  for (const row of rows) {
    const left = [];
    for (const file of row.remoteFiles ?? []) {
      if (now - new Date(file.at) > GOOGLE_KEEPS) continue;
      if (await deleteFile(file)) deleted += 1; else left.push(file);
    }
    await AiAnalysis.update({ remoteFiles: left.length ? left : null }, { where: { id: row.id, claimToken: row.claimToken } });
  }
  return deleted;
}

export async function purgeExpired(now = new Date()) {
  const due = { expiresAt: { [Op.lte]: now } };
  const page = { attributes: ['id'], order: [['id', 'ASC']], limit: BATCH };
  const analyses = await inBatches(() => AiAnalysis.findAll({ where: { ...due, status: 'completed' }, ...page }), async (ids, transaction) => {
    const of = { where: { analysisId: ids }, transaction };
    await AiSegment.destroy(of); await AiMistake.destroy(of); await AiRecommendation.destroy(of);
    await AiAnalysis.update({ status: 'expired', result: null, speech: null, primaryLanguage: null }, { where: { id: ids }, transaction });
  });
  const conversations = await inBatches(() => AiSession.findAll({ where: { ...due, status: ['ended', 'failed'], reportStatus: { [Op.ne]: 'expired' } }, ...page }), async (ids, transaction) => {
    const of = { where: { sessionId: ids }, transaction };
    await AiMessage.destroy(of); await AiMistake.destroy(of); await AiRecommendation.destroy(of);
    await AiSession.update({ reportStatus: 'expired', report: null, recommendedLevel: null, claimToken: null, nextAttemptAt: null }, { where: { id: ids }, transaction });
  });
  return { analyses, conversations, googleCopies: await deleteLeftCopies(now) };
}
