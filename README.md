# Training CRM

Daily training tasks, video submissions and evaluation. A Super Admin creates programs and reviews work; students complete daily tasks, upload videos, read feedback and submit again when asked.

**Stack:** React 19, Vite, Bootstrap 5, Recharts · Node.js, Express 5, Sequelize · MySQL 8 · private local or S3-compatible file storage

## Run it locally

You need Node.js 20.12 or newer and MySQL 8. (The MariaDB 10.4 in XAMPP also passes the test suite and is fine for development; use MySQL 8 in production.)

```bash
npm run install:all
cp server/.env.example server/.env      # then fill in the values below
npm run setup                           # creates the database, tables and starter data
npm run dev:server                      # API on http://localhost:4100
npm run dev:client                      # second terminal: http://localhost:5180
```

For daily use one process is enough. Set `SERVE_CLIENT=true` in `server/.env`, then `npm run build` and `npm start`: everything runs on **http://localhost:4100**. MySQL in XAMPP must be running first.

## Assign the 90-day program

Log in as admin, open **Users**, choose the student and click **Assign Complete 90-Day Program**. Day 1 opens at once, then one day per date at midnight Indian time. [How it works](docs/AUTO_ASSIGNMENT.md)

In `server/.env` set the database login and two secrets. Generate each secret with:

```bash
node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"
```

Leave `SEED_ADMIN_PASSWORD` and `SEED_STUDENT_PASSWORD` empty to get random passwords, printed once by `npm run setup`.

> **If the project is inside XAMPP's `htdocs`:** keep the `.htaccess` in the root. It stops Apache from serving `.env` and the videos. Open the app on port 5180, not through Apache.

## Commands (in `server/`)

| Command | Purpose |
|---|---|
| `npm run db:setup` | Create database, migrate and seed. Safe to repeat |
| `npm run db:migrate` / `db:status` / `db:rollback` | Apply / list / undo the last migration. Rollback **drops** that migration's tables |
| `npm run db:seed` | Add starter accounts and the 90-day program if missing |
| `npm run db:curriculum` | Fill the 90 days with the approved curriculum. Keeps edited tasks and tasks with student work |
| `npm run db:admin -- <email> <password>` | Set the Super Admin login, for example after a forgotten password |
| `npm test` | API and workflow tests |
| `npm run test:e2e` | The 25 acceptance steps in a real browser (Edge) |
| `npm run test:e2e:pwa` | Installable app, offline screen and rewards in Edge |
| `npm run test:e2e:email` | Email from click to received message, with a local mail server |
| `npm run test:e2e:program` | The 20 scenarios of the 90-day program in Edge |

## Tests

`npm test` uses a real database and real files. It creates `training_crm_test_1` … `_4`, wipes them on every run, and never touches your own database. Set `TEST_DB_HOST`, `TEST_DB_PORT`, `TEST_DB_USER`, `TEST_DB_PASSWORD` to use another server.

To test S3 storage, also set `TEST_S3_ENDPOINT`, `TEST_S3_BUCKET`, `TEST_S3_KEY`, `TEST_S3_SECRET` and run `npx vitest run tests/s3.test.js`.

The browser test creates its own program and student, so point it at a throw-away database:

```bash
E2E_URL=http://localhost:5180 E2E_ADMIN_EMAIL=... E2E_ADMIN_PASSWORD=... npm run test:e2e
```

## How it behaves

- **Unlocking.** Each enrollment has a start date, an opening time and a mode: every day, Monday to Friday, or all at once. A fixed date on a day or task overrides it, and a manual assignment overrides everything. `APP_TIMEZONE` decides when a day starts.
- **Publishing a task** also publishes its day and program, otherwise students would not see it.
- **Late work** is accepted and marked as late.
- **History.** Submitted videos, answers and evaluations are never changed or deleted. A new attempt gets the next number. Changing marks adds a new version with a reason and an audit entry.
- **Unsent drafts** are the exception: when a student replaces or removes a video *before* submitting, that file is deleted.
- **Unfinished uploads** can be resumed for 48 hours by choosing the same file again.

## Structure

```
client/src     lib (API, auth, uploader) · components · pages/admin · pages/student
server/src     config · db (migrations, seed) · models · middleware · routes · services · storage
server/tests   API, workflow, upload, S3 and browser tests
docs           API · deployment · plan · implementation report
```

Reports: [Evidence](docs/IMPLEMENTATION_EVIDENCE_REPORT.md) · [Tests](docs/TEST_EVIDENCE.md) · [Gaps and risks](docs/KNOWN_GAPS_AND_RISKS.md) · [Database and API](docs/DATABASE_AND_API_VERIFICATION.md)

Guides: [Installable app and design](docs/PWA_AND_LEARNING_DESIGN.md) · [Curriculum](docs/CURRICULUM_90_DAYS.md) · [90-day assignment](docs/AUTO_ASSIGNMENT.md) · [Backup and restore](docs/BACKUP_AND_RESTORE.md) · [Phone test](docs/PHONE_TEST_STEPS.md)

Email: [How it works](docs/EMAIL_SYSTEM_ARCHITECTURE.md) · [Settings](docs/SMTP_CONFIGURATION.md) · [Which email when](docs/EMAIL_NOTIFICATION_MATRIX.md) · [Cron jobs](docs/CRON_EMAIL_SCHEDULING.md) · [Password links](docs/PASSWORD_RESET_SECURITY.md) · [Test report](docs/EMAIL_DELIVERY_TEST_REPORT.md)

Phase 4: [Overview](docs/PHASE_4_IMPLEMENTATION_REPORT.md) · [Notifications](docs/NOTIFICATION_SYSTEM_REPORT.md) · [Analytics, review, weekly reports](docs/PERFORMANCE_ANALYTICS_REPORT.md) · [Final assessment](docs/FINAL_ASSESSMENT_REPORT.md) · [Certificates](docs/CERTIFICATE_SYSTEM_REPORT.md) · [Tests](docs/PHASE_4_TEST_REPORT.md)

Gemini AI: [Overview](docs/AI_IMPLEMENTATION_REPORT.md) · [How it is built](docs/GEMINI_AI_ARCHITECTURE.md) · [Video feedback](docs/AI_VIDEO_ANALYSIS_FLOW.md) · [Speaking coach](docs/AI_SPEAKING_COACH_FLOW.md) · [Database](docs/AI_DATABASE_SCHEMA.md) · [Security and privacy](docs/AI_SECURITY_AND_PRIVACY.md) · [Age check](docs/AI_AGE_ELIGIBILITY.md) · [Deletion after 90 days](docs/AI_DATA_RETENTION.md) · [Usage and cost](docs/AI_USAGE_AND_COST_MANAGEMENT.md) · [Tests](docs/AI_TEST_REPORT.md)

More: [API](docs/API.md) · [Deployment and backups](docs/DEPLOYMENT.md) · [Implementation report](docs/IMPLEMENTATION_REPORT.md)
