# Which email is sent when

For the administrator. "Always" means nobody can switch it off. All others can be switched off under Email > Types and templates.

## Students

| Email | When | Can be switched off by |
|---|---|---|
| Welcome, with a link to set a password | An active account is created, or first activated | administrator |
| Program assigned | A program is given to the student | administrator |
| Program paused or continued | Pause, resume | always |
| Daily task available | The task is open **and** it is 07:00 or later | administrator, student |
| Submission confirmation | Each submission | always |
| Task approved | Approval; with marks, feedback, progress, next opening | administrator |
| Revision required | Revision requested; with feedback and new deadline | administrator |
| Deadline reminder | See below | administrator, student |
| Weekly progress report | Once per calendar week, by cron | administrator, student |
| Phase completed | The last task of a phase is approved | administrator |
| Program completed | Every day is approved. No certificate link, because there is no certificate feature | administrator |
| Password reset, password changed | See [PASSWORD_RESET_SECURITY.md](PASSWORD_RESET_SECURITY.md) | always |

**Reminders** go out 24 hours before the deadline, at 18:00 on the day itself, and at 10:00 one day after it. All times can be changed under Email > Schedule. Each is sent once per deadline.
- None for approved, submitted, locked or paused work, or without a deadline.
- Most daily tasks open and end on the same day. They get no "24 hours before" reminder, because the daily email just announced them.

**Many tasks at once.** If more than three tasks open on one day, the student gets one summary.

## Administrators
Every active administrator gets these at the address of their login.

| Email | When |
|---|---|
| New student account, program assigned | At once |
| Task submitted, task resubmitted | At once, with a link to the review. Videos are never attached |
| Task overdue | When the deadline passes, one per student |
| Phase completed, program completed | At once |
| Storage almost full | Daily check, **only after a limit is entered** under Email > Schedule |
| Backup failed, backup check failed | When a backup command reports it: `report-backup.js`, see [CRON_EMAIL_SCHEDULING.md](CRON_EMAIL_SCHEDULING.md) |

Subjects never contain names, marks or feedback.
