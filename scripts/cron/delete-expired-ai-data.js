// Once a day: deletes AI transcripts and reports older than 90 days. The app and the daily health check do the same work,
// so this script is only needed where neither of them runs. Submissions and marks are never touched.
require('./run')(({ jobs }) => jobs.runJob('ai-retention'));
