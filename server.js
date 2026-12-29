// Entry file for hosts that start the app from the project root (for example Hostinger).
// CommonJS on purpose: some hosts load the entry file with require(), which cannot load the ES module server directly.
async function start() {
  const { migrator } = await import('./server/src/db/migrator.js');
  const applied = await migrator.up();
  if (applied.length) console.log(`Applied: ${applied.map((m) => m.name).join(', ')}`);

  // First start on an empty database only: create the starter accounts and program.
  const { User } = await import('./server/src/models/index.js');
  if (!(await User.count({ paranoid: false }))) await (await import('./server/src/db/seed.js')).seed();

  await import('./server/src/server.js');
}

start().catch((err) => {
  console.error('Startup failed:', err);
  process.exit(1);
});
