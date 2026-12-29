// Run this at the end of a backup command:  report-backup.js ok | failed "reason" | verification-failed "reason"
const [result, reason] = process.argv.slice(2);
if (!['ok', 'failed', 'verification-failed'].includes(result)) {
  console.error('Usage: node scripts/cron/report-backup.js <ok|failed|verification-failed> ["reason"]');
  process.exit(1);
}
require('./run')(async ({ jobs }) => ({ backup: result, queued: await jobs.reportBackup(result, reason), delivery: (await jobs.runJob('email-queue')).summary }));
