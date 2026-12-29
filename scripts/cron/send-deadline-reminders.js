// Every hour: reminders before, on and after the deadline.
require('./run')(({ jobs }) => jobs.runJob('deadline-reminders'));
