// Started by the scripts in scripts/cron. Does one job, prints one line, and ends.
import { env } from './config/env.js';
import { migrator } from './db/migrator.js';
import { sequelize } from './models/index.js';

export async function main(work) {
  const started = Date.now();
  try {
    const pending = await migrator.pending();
    if (pending.length) throw new Error(`The database is not up to date (${pending.map((m) => m.name).join(', ')}). Start the app once, or run: npm run db:migrate`);
    (await import('./services/email/queue.js')).disableKick();
    (await import('./services/push.js')).disablePushKick();
    const result = await work({ jobs: await import('./services/email/jobs.js'), env });
    console.log(`${new Date().toISOString()} ${JSON.stringify(result)} ${Date.now() - started} ms`);
    if (result?.status === 'failed') process.exitCode = 1;
  } catch (err) {
    console.error(`${new Date().toISOString()} failed: ${err.message}`);
    process.exitCode = 1;
  } finally {
    (await import('./services/email/transport.js')).closeTransport();
    await sequelize.close();
  }
}
