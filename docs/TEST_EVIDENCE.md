# Test evidence

Run on 29 December 2026, Windows 11, Node.js 24.19. All tests used separate test databases, never the app's own data. Full outputs: [evidence/test-output](evidence/test-output).

| # | Command (in `server/`) | Total | Passed | Failed | Skipped | Output |
|---|---|---|---|---|---|---|
| 1 | `npx vitest run --reporter=verbose`, before the changes | 56 | 53 | 0 | 3 | [file](evidence/test-output/baseline-before-changes.txt) |
| 2 | same, MariaDB 10.4.32, final code | 71 | 68 | 0 | 3 | [file](evidence/test-output/api-mariadb-10.4.txt) |
| 3 | same, MySQL 8.4.7, final code | 71 | 68 | 0 | 3 | [file](evidence/test-output/api-mysql-8.4.txt) |
| 4 | `npx vitest run tests/s3.test.js tests/program.test.js`, S3-compatible server, computer in UTC | 18 | 18 | 0 | 0 | [file](evidence/test-output/api-s3-compatible-and-utc.txt) |
| 5 | `npm run test:e2e:program`, Edge, MySQL 8.4.7 | 20 + layout | all | 0 | 0 | [file](evidence/test-output/browser-90-day-program-mysql8.txt) |
| 6 | same, MariaDB 10.4 | 20 + layout | all | 0 | 0 | [file](evidence/test-output/browser-90-day-program-mariadb.txt) |
| 7 | `npm run test:e2e`, Edge | 25 | 25 | 0 | 0 | [file](evidence/test-output/browser-25-steps.txt) |
| 7b | `npm run test:e2e:pwa`, Edge | 7 | 7 | 0 | 0 | [file](evidence/test-output/browser-pwa.txt) |
| 8 | `npm audit`, server and client | – | 0 vulnerabilities | – | – | [file](evidence/test-output/npm-audit.txt) |
| 9 | Upgrade and rollback on a copy of the live database | – | schema after rollback identical | – | – | [file](evidence/test-output/upgrade-and-rollback-rehearsal.txt) |
| 10 | Backup and restore with videos | 26 tables, 2 videos | all identical | 0 | – | [file](evidence/test-output/backup-and-restore.txt) |

Email was added later and has its own report: [EMAIL_DELIVERY_TEST_REPORT.md](EMAIL_DELIVERY_TEST_REPORT.md). With it the API suite has 95 tests: 92 passed, 3 skipped. Runs 5, 7 and 7b were repeated.

The three skipped tests in runs 2 and 3 need an S3 server. They passed in run 4.

Runs 2, 3, 5, 7 and 7b were repeated after the new design and the installable app were added. Runs 4 and 6 are from before that.

## The 20 scenarios

API test names are in `tests/program.test.js`. The browser run moves the server's clock and restarts the server for real.

| # | Scenario | API | Browser |
|---|---|---|---|
| 1 | One click assigns the full program | Pass | Pass, double-clicked |
| 2 | 90 rows in the database | Pass | Pass, read from the database |
| 3 | Day 1 is open at once | Pass | Pass |
| 4 | Day 2 is not open early | Pass | Pass, address typed by hand |
| 5 | Direct API calls to locked days are refused | Pass | Pass: 404, 404, 404, 404, 404, 403 |
| 6 | Day 2 opens the next day without the admin | Pass | Pass |
| 7 | A restart loses nothing | Pass (start-up routine) | Pass, two real restarts |
| 8 | The scheduler makes no duplicates | Pass | Pass |
| 9 | Student submits a video | Pass | Pass |
| 10 | Admin reviews and gives marks | Pass | Pass |
| 11 | Approval updates progress | Pass | Pass: 1 of 90, 1.1% |
| 12 | "Revision required" does not count as completed | Pass | Pass |
| 13 | A new attempt keeps the old video | Pass | Pass, it still plays |
| 14 | Pause and resume | Pass | Pass |
| 15 | Pausing deletes nothing | Pass | Pass |
| 16 | A changed date is respected and audited | Pass | Pass |
| 17 | Indian midnight, not UTC | Pass | Pass, browser set to New York time |
| 18 | Two students with separate plans | Pass | Pass |
| 19 | One student's changes do not touch the other | Pass | Pass |
| 20 | No access to another student's or a locked task | Pass | Pass |

## Database records

From the browser run on MariaDB, read from the *restored* backup. Times are UTC; 18:30 UTC is midnight in India.

| Student | Rows | Different days | First opens | Last opens | Completed |
|---|---|---|---|---|---|
| 2 (sample) | 90 | 90 | 2026-12-28 18:30 | 2027-03-27 18:30 | 0 |
| 3 (paused, 3 dates skipped) | 90 | 90 | 2026-12-28 18:30 | 2027-03-30 18:30 | 1 |
| 4 (other start date) | 90 | 90 | 2026-12-30 18:30 | 2027-03-29 18:30 | 0 |

| Submission | Student | Attempt | Status |
|---|---|---|---|
| 1 | 3 | 1 | revision_required |
| 2 | 3 | 2 | approved |

## Checks by hand

- App opened through the computer's Wi-Fi address in an emulated 390 px Edge window: login, video upload, playback and reload worked.
- One PDF report rendered and the Hindi text read by eye.
- `.env`, backups, storage and docs through Apache: 403.

## NOT VERIFIED

| Item | Why |
|---|---|
| A real phone, Android or iPhone | None available. Phone screens were emulated in Edge. Steps: [PHONE_TEST_STEPS.md](PHONE_TEST_STEPS.md) |
| Large or HEVC videos from a phone | The test clips are about 20 KB |
| AWS S3 or Cloudflare R2 | Tested only with SeaweedFS, a compatible server |
| Firefox, Safari | Browser tests ran in Edge |
| Many users at once | No load test |
| 90 real days in a row | The clock was moved in tests |
| Lint | ESLint is not set up |

## Run them yourself

```bash
cd server
npm test
```

The browser tests need an empty throw-away database: set `DB_NAME` to a new name, run `npm run db:setup`, then with `SERVE_CLIENT=true`, `PORT=4110`, `E2E_ADMIN_EMAIL` and `E2E_ADMIN_PASSWORD` set run `npm run test:e2e:program`. It starts its own server.
