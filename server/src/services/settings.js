import { Setting } from '../models/index.js';
import { env } from '../config/env.js';
import { VIDEO_FORMATS } from '../storage/probe.js';

export const DEFAULTS = {
  platformName: 'Training CRM',
  maxVideoMb: null, // null = no limit
  maxDocumentMb: null,
  allowedVideoFormats: Object.keys(VIDEO_FORMATS),
  defaultDueDays: 1,
  reminderHours: 6,
  // Both functions start switched off, so nothing goes to Google before an administrator decides it.
  ai: {
    videoEnabled: false, coachEnabled: false, videosPerStudentPerDay: 3, videosPerDay: 100, maxVideoMinutes: 15,
    sessionsPerStudentPerDay: 2, maxSessionMinutes: 10, sessionsAtOnce: 5, levels: ['beginner', 'intermediate', 'advanced'],
  },
};

export async function getSettings(transaction) {
  const rows = await Setting.findAll({ transaction });
  const saved = Object.fromEntries(rows.map((r) => [r.settingKey, JSON.parse(r.settingValue)]));
  const all = { ...DEFAULTS, ...saved };
  all.ai = { ...DEFAULTS.ai, ...saved.ai };
  const capped = (own, server) => (own && server ? Math.min(own, server) : own || server || null);
  all.maxVideoMb = capped(all.maxVideoMb, env.MAX_VIDEO_MB);
  all.maxDocumentMb = capped(all.maxDocumentMb, env.MAX_DOCUMENT_MB);
  return all;
}

export async function saveSettings(patch, transaction) {
  for (const [settingKey, value] of Object.entries(patch)) {
    await Setting.upsert({ settingKey, settingValue: JSON.stringify(value) }, { transaction });
  }
}
