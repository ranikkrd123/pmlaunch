import { createApp } from './app.js';
import { env } from './config/env.js';
import { sequelize } from './db/sequelize.js';
import { migrator } from './db/migrator.js';
import { runJob, runWebJobs } from './services/email/jobs.js';
import { stopCoach } from './services/ai/coach.js';
import { processAi, stopAi } from './services/ai/queue.js';
import { stopSending } from './services/email/queue.js';
import { closeTransport } from './services/email/transport.js';
import { processPush, stopPush } from './services/push.js';
import { syncSchedule, tick } from './services/schedule.js';
import { purgeExpiredUploads } from './services/uploads.js';

await sequelize.authenticate();
const pending = await migrator.pending();
if (pending.length) {
  console.error(`The database is not up to date (${pending.map((m) => m.name).join(', ')}). Run: npm run db:migrate`);
  process.exit(1);
}

let running = null;
let cleaned = 0;
function runJobs() {
  running ??= (async () => {
    try {
      await tick();
      await processPush();
      await purgeExpiredUploads();
      // Also at every start, before the first page is served.
      if (Date.now() - cleaned > 3600_000) { cleaned = Date.now(); await runJob('ai-retention', 'web'); }
      processAi(); // not awaited: a long video must not hold up the other jobs
      await runWebJobs(); // cron does the same work on hosts that stop an idle app; see docs/CRON_EMAIL_SCHEDULING.md
    } catch (err) {
      console.error('Scheduled job failed', err);
    } finally {
      running = null;
    }
  })();
  return running;
}
await syncSchedule();
await runJobs();
const timer = setInterval(runJobs, 60_000);

const server = createApp().listen(env.PORT, (err) => {
  if (err) { console.error(err.message); process.exit(1); }
  console.log(`Training CRM API on http://localhost:${env.PORT} (${env.NODE_ENV}, storage: ${env.STORAGE_DRIVER})`);
});
server.requestTimeout = 15 * 60_000; // slow mobile connections need time for one upload part

function shutdown() {
  clearInterval(timer);
  stopAi();
  const talks = stopCoach(); // saves the running conversations and ends their open answers
  server.close(async () => { await Promise.all([running, talks, stopSending(), stopPush()]); closeTransport(); await sequelize.close(); process.exit(0); });
  setTimeout(() => process.exit(1), 10_000).unref();
}
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
