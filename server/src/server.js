import { createApp } from './app.js';
import { env } from './config/env.js';
import { sequelize } from './db/sequelize.js';
import { migrator } from './db/migrator.js';
import { runWebJobs } from './services/email/jobs.js';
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
function runJobs() {
  running ??= (async () => {
    try {
      await tick();
      await processPush();
      await purgeExpiredUploads();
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
  server.close(async () => { await Promise.all([running, stopSending(), stopPush()]); closeTransport(); await sequelize.close(); process.exit(0); });
  setTimeout(() => process.exit(1), 10_000).unref();
}
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
