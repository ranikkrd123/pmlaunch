// Once a day: checks the SMTP login, the queue, storage and the settings. Prints the names of missing settings, never values.
require('./run')(async ({ jobs, env }) => {
  const missing = ['SMTP_HOST', 'SMTP_USER', 'SMTP_PASS', 'MAIL_FROM', 'APP_URL'].filter((name) => !env[name]);
  return { ...(await jobs.runJob('health')), missingSettings: missing };
});
