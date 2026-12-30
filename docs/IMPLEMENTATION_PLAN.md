# Implementation plan

## Starting point
Empty folder inside XAMPP's `htdocs`; no existing functionality to preserve. Local ports 3306, 5000 and 5173 were
in use, so the API uses **4100** and the Vite client **5180**. Apache is denied access to the folder (`.htaccess`).

## Architecture
```
client/ (React 19, Vite, Bootstrap 5)  --/api-->  server/ (Express 5, REST)
                                                    routes -> services -> Sequelize models -> MySQL 8
                                                    storage/ driver: local private folder | S3-compatible bucket
```
* Routes only validate and authorize. Services own business rules and transactions.
* Migrations are plain SQL (umzug); the models never `sync()`.
* A one-minute scheduler unlocks tasks, sends reminders and marks overdue. All of it is idempotent.

## Key decisions
| Topic | Decision |
|---|---|
| Daily unlock | Enrollment has a start date, unlock time and mode (daily / weekdays / all at once). Precedence: manual assignment > task date > day date > enrollment schedule |
| Draft | A `submissions` row with status `draft`; submitting flips it under a row lock, so double clicks cannot create two |
| Revision | A new `submissions` row with the next number. Submitted rows and files are never changed or deleted |
| Mark changes | A new `evaluations` version plus an activity-log entry with before/after values |
| Score history | Scores snapshot the criterion name and maximum, answers snapshot the question text |
| Uploads | Resumable parts of 2 MB (8 MB with S3) through the API, no size limit unless one is set; content is parsed on completion before the file is accepted |
| Playback | Short-lived signed URL, issued after an ownership check; the local driver re-checks the session on every request |
| Sessions | 15-minute JWT in memory + rotating refresh token in an httpOnly SameSite=Strict cookie |

## Order of work
1. Foundation and auth 2. Users and training content 3. Student portal 4. Video submission
5. Review and evaluation 6. Analytics, notifications, reports 7. Hardening, tests, docs

## Prepared for, not built
Multiple trainers (roles table, `reviewer_id`, `created_by`), batches (assignment header with many users), AI/speech
analysis (files and evaluations are separate rows), e-mail/WhatsApp (single `notify()` entry point), certificates.
