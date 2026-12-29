// Background work: video analyses and reports of conversations, one after the other. State is in the database, so a restart loses nothing.
import crypto from 'node:crypto';
import { Op } from 'sequelize';
import { env } from '../../config/env.js';
import { AiAnalysis, AiSession } from '../../models/index.js';
import { getSettings } from '../settings.js';
import { toAiError } from './errors.js';
import { closeStale, writeReport } from './report.js';
import { analyse } from './videoAnalysis.js';

export const MAX_ATTEMPTS = 5;
const PAUSES = [2, 10, 30, 60]; // minutes before the next try
const STUCK = 20 * 60_000; // longer than any single analysis may take

async function claim(Model, field, tries) {
  const now = new Date();
  const free = {
    [Op.or]: [
      { [field]: 'queued', nextAttemptAt: { [Op.or]: [null, { [Op.lte]: now }] } },
      { [field]: 'processing', claimedAt: { [Op.lt]: new Date(now - STUCK) } }, // the server stopped in the middle
    ],
  };
  const row = await Model.findOne({ where: free, order: [['id', 'ASC']] });
  if (!row) return null;
  if (row[tries] >= MAX_ATTEMPTS) { await row.update({ [field]: 'failed', errorCode: row.errorCode ?? 'INTERNAL', claimToken: null }); return claim(Model, field, tries); }
  const claimToken = crypto.randomUUID();
  const [mine] = await Model.update({ [field]: 'processing', claimToken, claimedAt: now, [tries]: row[tries] + 1 }, { where: { id: row.id, ...free } });
  return mine ? Model.findByPk(row.id) : claim(Model, field, tries);
}
async function work(Model, field, tries, fn, label) {
  const row = await claim(Model, field, tries);
  if (!row) return false;
  try { await fn(row); } catch (err) {
    const e = toAiError(err, `${label} ${row.id}`);
    const again = e.retry && row[tries] < MAX_ATTEMPTS;
    const pause = PAUSES[Math.min(row[tries], PAUSES.length) - 1] * (e.code === 'QUOTA' ? 3 : 1);
    await Model.update({ [field]: again ? 'queued' : 'failed', errorCode: e.code, claimToken: null, nextAttemptAt: again ? new Date(Date.now() + pause * 60_000) : null }, { where: { id: row.id, claimToken: row.claimToken } });
  }
  return true;
}

let stopped = false; let running = null; let timer = null;
async function run() {
  await closeStale();
  if (!env.aiReady) return;
  for (let more = true; more && !stopped;) {
    const { ai } = await getSettings();
    more = Boolean(ai.coachEnabled && await work(AiSession, 'reportStatus', 'reportAttempts', writeReport, 'session report'));
    if (!more) more = Boolean(ai.videoEnabled && await work(AiAnalysis, 'status', 'attempts', analyse, 'video analysis'));
  }
}
export const processAi = () => { running ??= run().catch((e) => { console.error('AI jobs failed', e.message); }).finally(() => { running = null; }); return running; };
export function kickAi() {
  if (env.isTest || timer || stopped) return;
  timer = setTimeout(async () => { await running; timer = null; processAi(); }, 300);
  timer.unref();
}
/** On shutdown: nothing new starts. Work that is cut off is taken up again after the restart. */
export function stopAi() { stopped = true; clearTimeout(timer); }
