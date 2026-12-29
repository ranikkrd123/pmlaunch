# Cron jobs on Hostinger

For the person who manages the server. Based on Hostinger's guide [How to run cron jobs for Node.js websites](https://www.hostinger.com/support/how-to-run-cron-jobs-for-node-js-websites-at-hostinger/), read on 29 December 2026.

Without cron, email is sent only while the website is awake. Set up all five jobs after the new version is deployed.

**Where:** hPanel > the pmlaunch.in website > Advanced > Cron Jobs.

**Command**, on one line. Replace `USER` with the hosting user name and `SCRIPT` with the file from the table:

```
/opt/alt/alt-nodejs22/root/bin/node --env-file=/home/USER/domains/pmlaunch.in/hbuilds/config/.env /home/USER/domains/pmlaunch.in/hbuilds/current/nodejs/scripts/cron/SCRIPT
```

Cron on Hostinger runs in **UTC**. India is 5 hours 30 minutes ahead.

| SCRIPT | Schedule | In India | Does |
|---|---|---|---|
| `process-email-queue.js` | `*/5 * * * *` | every 5 minutes | Sends and retries |
| `send-daily-task-emails.js` | `2-59/5 * * * *` | every 5 minutes | Marks overdue work, announces open tasks |
| `send-deadline-reminders.js` | `10 * * * *` | every hour | Reminders |
| `send-weekly-progress-reports.js` | `30 2 * * 1` | Monday 08:00 | Weekly reports |
| `verify-email-system.js` | `0 1 * * *` | daily 06:30 | Checks login, storage and queue |

`--env-file` is needed: Hostinger does not give the website's variables to cron jobs.

## Check
1. Run the `verify-email-system.js` command once and open its output in hPanel. Expected: `"status":"ok"` and `"missingSettings":[]`.
2. After ten minutes open Email in the admin area. "Last cron run" must show a time for the first two jobs.

| Output | Meaning |
|---|---|
| `Invalid environment configuration` | The `--env-file` path is wrong |
| `The database is not up to date` | Open the website once; it updates the database when it starts |
| `"status":"skipped"` | The same job was still running. Normal |

## Backups
There is **no automatic backup job** in the app. If you create one, let it report its result:

```
node scripts/cron/report-backup.js ok
node scripts/cron/report-backup.js failed "The database copy did not finish"
node scripts/cron/report-backup.js verification-failed "The file could not be read back"
```

## Safe by design
- Every script can run twice, late, or at the same time as another. Unique keys and database locks prevent duplicates.
- Daily tasks are announced up to 24 hours late, not later, so an outage does not cause a flood.
- Task times use Asia/Kolkata from the database, not the clock of the cron service.
- Each run ends by itself, writes to `job_runs` and returns exit code 1 on failure.
