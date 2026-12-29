// Every 5 minutes: sends waiting messages and retries failed ones.
require('./run')(({ jobs }) => jobs.runJob('email-queue'));
