import { env } from '../config/env.js';
import { createDatabase, migrator } from './migrator.js';
import { sequelize } from './sequelize.js';

const migrate = async () => {
  const done = await migrator.up();
  console.log(done.length ? `Applied: ${done.map((m) => m.name).join(', ')}` : 'Database schema is up to date');
};
const seed = async () => (await import('./seed.js')).seed();

const commands = {
  create: createDatabase,
  migrate,
  seed,
  async rollback() {
    const done = await migrator.down();
    console.log(`Rolled back: ${done.map((m) => m.name).join(', ') || 'nothing'}`);
  },
  async status() {
    console.log('Applied:', (await migrator.executed()).map((m) => m.name));
    console.log('Pending:', (await migrator.pending()).map((m) => m.name));
  },
  /** Brings an existing program in line with the approved 90-day curriculum: db:curriculum [programId] */
  async curriculum() {
    const { User } = await import('../models/index.js');
    const { applyCurriculum } = await import('./curriculum/apply.js');
    const { syncSchedule } = await import('../services/schedule.js');
    const { programReadiness } = await import('../services/programs.js');
    const admin = await User.findOne({ where: { roleId: 1 }, order: ['id'] });
    if (!admin) throw new Error('No Super Admin yet. Run: npm run db:seed');
    const report = await sequelize.transaction(async (t) => {
      const r = await applyCurriculum(Number(process.argv[3]) || null, admin.id, t);
      await syncSchedule({ programId: r.programId }, t);
      return r;
    });
    const { readyDays, durationDays, problems } = await programReadiness(report.programId);
    console.log(report);
    console.log(`Ready: ${readyDays} of ${durationDays} days`, problems);
  },
  // Recovery for when e-mail does not work: the server owner can set the admin login here.
  async admin() {
    const { User } = await import('../models/index.js');
    const { hashPassword, revokeSessions } = await import('../services/auth.js');
    const { loginBody, password: rule } = await import('../routes/schemas.js');
    const { email, password } = loginBody.parse({ email: process.argv[3], password: process.argv[4] });
    rule.parse(password);
    const admin = await User.findOne({ where: { roleId: 1 }, order: ['id'] });
    if (!admin) throw new Error('No Super Admin yet. Run: npm run db:seed');
    await admin.update({ email, passwordHash: await hashPassword(password), status: 'active' });
    await revokeSessions(admin.id);
    console.log(`Super Admin login is now ${email}`);
  },
  async setup() {
    await createDatabase();
    console.log(`Database "${env.DB_NAME}" is ready`);
    await migrate();
    await seed();
  },
};

const command = commands[process.argv[2]];
if (!command) {
  console.error(`Usage: node src/db/cli.js <${Object.keys(commands).join('|')}>`);
  process.exit(1);
}
try {
  await command();
} catch (err) {
  console.error(err.issues ? `Usage: npm run db:admin -- <email> <password>\n${err.issues.map((i) => i.message).join('\n')}` : err.message);
  process.exitCode = 1;
} finally {
  await sequelize.close();
}
