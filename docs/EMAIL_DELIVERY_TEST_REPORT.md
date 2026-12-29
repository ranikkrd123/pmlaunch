# Email test report

Run on 29 December 2026. Three levels, kept apart on purpose.

| Level | What it proves | Result |
|---|---|---|
| **A. Real Hostinger SMTP** | Login, TLS on port 465, acceptance of every template | **24 of 24 types accepted**, first attempt, about one per second: [list with receipt IDs](evidence/test-output/email-real-smtp-hostinger.txt) |
| **B. Real app, browser and cron scripts** with a local TLS mail server | The complete way from click to received message | 9 of 9 steps: [output](evidence/test-output/email-browser-and-cron.txt) |
| **C. API tests** with a replaced or small local mail server | Rules, errors, times | 24 email tests in the suite of 92, all passed on [MariaDB 10.4](evidence/test-output/email-api-mariadb-10.4.txt) and [MySQL 8.4](evidence/test-output/email-api-mysql-8.4.txt) |

In level A the welcome, assignment, daily task and reset messages came from real events. The other 20 were sent with sample data. All went only to the project's own mailbox.

## Not proven yet
- **Inbox delivery.** "Accepted" is not "arrived". Nobody has opened the mailbox yet. Please check it, including the spam folder.
- **Gmail and Outlook.** No test accounts were available.
- **Production.** Nothing was deployed; no cron job was created on Hostinger.
- **Real phones and mail programs.** Widths of 360 and 390 px were emulated in Edge.

## The 20 scenarios

| # | Scenario | Result | Levels |
|---|---|---|---|
| 1 | Welcome email | pass | A B C |
| 2 | Program assigned | pass | A B C |
| 3 | Daily task when open | pass | A C |
| 4 | Submission confirmation to the student | pass | C; template A |
| 5 | Submission notice to the administrator | pass | C; template A |
| 6 | Approval with marks | pass | C; template A |
| 7 | Revision with feedback | pass | C; template A |
| 8 | Reminder sent once | pass | C; template A |
| 9 | Overdue as configured | pass | C; template A |
| 10 | Weekly figures correct | pass | C; template A |
| 11 | Phase completion | pass | C; template A |
| 12 | Program completion | pass, with a 3-day program instead of 90 days | C; template A |
| 13 | Forgotten password | pass | A B C |
| 14 | Expired link refused | pass | C |
| 15 | Used link refused | pass | B C |
| 16 | SMTP failure recorded | pass, failure simulated | B C |
| 17 | Failed email retried safely | pass | C |
| 18 | Cron twice, no duplicates | pass, 8 more runs, 7 at once | B C |
| 19 | Restart loses nothing | pass, app killed before sending; cron delivered | B C |
| 20 | Templates on a phone | pass, all 24 at 360 px, emulated | B |

## Found and fixed by these tests
1. Retries ran hours too early when the server's clock is not in UTC.
2. A welcome email sent after a reset email ended the reset link.
3. The storage alert measured the whole disk, which is wrong on shared hosting. It now needs a limit.

Older suites repeated afterwards: 90-day program 20/20, acceptance 25/25, installable app 7/7. While five suites ran at the same time, one test and one page step timed out; both passed when run again alone. Undoing migration 006 restores the earlier schema exactly: [output](evidence/test-output/email-migration-rollback.txt).

## Repeat
In `server/`: `npm test` never contacts a real mail server. `npm run test:e2e:email` needs an empty database and `openssl`. For a real test, use Email > Send test email in the admin area.
