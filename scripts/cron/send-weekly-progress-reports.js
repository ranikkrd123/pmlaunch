// Once a week: progress reports.
require('./run')(({ jobs }) => jobs.runJob('weekly-reports'));
