// Shared by the cron scripts. The server code is found relative to this file, so the working directory does not matter.
module.exports = async function run(work) {
  try {
    const { main } = await import('../../server/src/jobs.js');
    await main(work);
  } catch (err) {
    // Usually missing settings: Hostinger cron jobs need  --env-file=<path to .env>  in the command.
    console.error(err.message);
    process.exitCode = 1;
  }
};
