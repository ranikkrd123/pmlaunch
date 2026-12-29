import { Setting } from '../models/index.js';
import { env } from '../config/env.js';
import { VIDEO_FORMATS } from '../storage/probe.js';

export const DEFAULTS = {
  platformName: 'Training CRM',
  maxVideoMb: Math.min(500, env.MAX_VIDEO_MB),
  maxDocumentMb: Math.min(20, env.MAX_DOCUMENT_MB),
  allowedVideoFormats: Object.keys(VIDEO_FORMATS),
  defaultDueDays: 1,
  reminderHours: 6,
};

export async function getSettings(transaction) {
  const rows = await Setting.findAll({ transaction });
  const saved = Object.fromEntries(rows.map((r) => [r.settingKey, JSON.parse(r.settingValue)]));
  const all = { ...DEFAULTS, ...saved };
  all.maxVideoMb = Math.min(all.maxVideoMb, env.MAX_VIDEO_MB);
  all.maxDocumentMb = Math.min(all.maxDocumentMb, env.MAX_DOCUMENT_MB);
  return all;
}

export async function saveSettings(patch, transaction) {
  for (const [settingKey, value] of Object.entries(patch)) {
    await Setting.upsert({ settingKey, settingValue: JSON.stringify(value) }, { transaction });
  }
}
