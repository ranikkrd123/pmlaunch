# Phase 4 tests

29 December 2026, on one Windows computer with Node 24. Nothing was tested on the live site.

## Results

| Run | Result |
|---|---|
| All server tests on MariaDB 10.4, real database and files | 119 passed, 3 skipped ([list](evidence/test-output/phase4-api-mariadb-10.4.txt)) |
| The same on MySQL 8.4 | 119 passed, 3 skipped ([list](evidence/test-output/phase4-api-mysql-8.4.txt)) |
| Phase 4 in Microsoft Edge, computer and phone size | 5 of 5 parts ([output](evidence/test-output/phase4-browser.txt)) |
| Older browser suites on the new code | 25 of 25 daily work steps, 20 of 20 scenarios of the 90-day program, email, installable app, push notifications: all passed |
| Upgrade and way back of migration 008 on MySQL 8.4 with data | 1,374 rows in 33 tables identical. With a final assessment the rollback refused and changed nothing |
| Known weaknesses in the server's packages (`npm audit`) | 0 |

The 3 skipped tests need an S3 storage server.

Thirteen tests are new (`server/tests/phase4.test.js`). They move the clock and replace the mail server. The browser test is `server/tests/e2e/phase4.mjs`.

## The points of the task

| Point | Result | Where it was tested |
|---|---|---|
| New daily task notification | pass | Server |
| No duplicates, also with simultaneous runs | pass | Server |
| Reminder times and limits | pass | Server |
| Email delivery | pass with a local mail server; see "Not tested" | Server, Edge with cron scripts |
| Admin notice for a submission | pass | Server |
| Evaluation notification | pass | Server |
| Revision notification | pass | Server |
| Student figures are correct | pass | Server, against known marks; page in Edge |
| Weekly report is correct | pass | Server, figures compared one by one; PDF and CSV in Edge |
| Admin figures are correct | pass | Server; page in Edge |
| Final assessment, whole way | pass | Server, Edge |
| Certificate only when every condition is met | pass | Server: refused with open days, open parts, waiting review, open revision, low average |
| Certificate PDF | pass | Server, Edge; looked at by eye, also with a Hindi name |
| Public check, unknown and withdrawn ID | pass | Server, Edge without sign-in; the QR code of a sample was read by a program and holds the right address |
| Students see only their own data | pass | Server |
| Admin rights | pass | Server: students get 403 |
| Asia/Kolkata | pass | Server: week change at Sunday 23:59, evening reminder at 18:00; Day 2 at midnight in the 90-day suite |
| Repeat after failure | pass | Server |

## Found and fixed on the way

- The weekly chart counted sent assessments but not approved ones.
- The bell kept its number after "Mark all as read".
- A very quick click on "Assign all days" sent no program.
- An older email test failed in the evening because a correct reminder had arrived as well. The test was changed, not the app.

During one double run, one long test passed its time limit of 20 seconds because the computer was busy. Alone it needs 7 seconds. It now has 60 seconds.

## Not tested

- The live site, Hostinger cron jobs and the live database
- Real delivery of the three new emails (final assessment, certificate, certificate ready) through Hostinger. Only a local mail server and replaced mail servers were used
- A real phone; phone sizes were emulated in Edge. The QR code was not scanned with a phone camera
- Safari, Firefox and Chrome
- S3 storage
- Speed with hundreds of students
