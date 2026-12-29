# Implementation evidence report

Date: 29 December 2026. Every status below rests on source files that exist, a test that ran, or a database record. Raw outputs are in [evidence/test-output](evidence/test-output), screenshots in [evidence/screenshots](evidence/screenshots).

**COMPLETE** = implemented and covered by a test that passed. **PARTIAL** = usable, with a stated gap. **NOT VERIFIED** = not tested; see [KNOWN_GAPS_AND_RISKS.md](KNOWN_GAPS_AND_RISKS.md).

## Summary

| Check | Result |
|---|---|
| API tests, MariaDB 10.4.32 (the XAMPP version) | 68 passed, 0 failed, 3 skipped (S3) |
| API tests, MySQL 8.4.7 | 68 passed, 0 failed, 3 skipped (S3) |
| S3 storage and 90-day tests, S3-compatible server, computer clock in UTC | 18 passed, 0 failed |
| 20 scenarios of the 90-day program, real browser (Edge) | 20 of 20, on both databases |
| 25 steps of the first acceptance list, real browser | 25 of 25 |
| Curriculum in the running app | 90 of 90 days complete and published |
| Dependency scan | 0 known vulnerabilities, server and client |
| Backup and restore, database and videos | 26 of 26 tables identical, 2 of 2 videos identical and playable |
| Real phone, AWS S3, load | **NOT VERIFIED** |

## What the audit found and what changed

| Finding | Now |
|---|---|
| Only 8 of 90 days had a task. The other days were titles | All 90 days have full content: [CURRICULUM_90_DAYS.md](CURRICULUM_90_DAYS.md) |
| The outline had 7 phases of our own instead of the 9 in the approved PDF. This was an error in the first delivery | Nine phases with the day ranges of the PDF |
| No single action assigned a whole program, and nothing stopped an incomplete one | "Assign Complete 90-Day Program"; refused while a day is missing content |
| No pause and resume | Both, with history kept |
| PDF reports printed Hindi as `?` | Hindi prints correctly (Noto Sans Devanagari, open font licence) |
| Backup and restore were described but never tried | Tried, including video playback from the restored copy |

## File shorthand

Server paths start at `server/src/`, page paths at `client/src/`, test paths at `server/tests/`. Table columns are listed in [DATABASE_AND_API_VERIFICATION.md](DATABASE_AND_API_VERIFICATION.md). API paths start at `/api`. Tests are named as they appear in the output files.

## A. Authentication and security

| Feature | Status | Frontend | Backend | API | Tables: columns | Tests (all passed) | Limitation |
|---|---|---|---|---|---|---|---|
| Admin and student login | COMPLETE | `pages/Login.jsx`, `lib/auth.jsx` | `routes/auth.js`, `services/auth.js` | POST `/auth/login` | `users`: email, password_hash, role_id, status | `auth.test.js`: "admin and student can log in and get their role"; browser steps 1 and 8 | |
| Password hashing | COMPLETE | – | `services/auth.js` (bcrypt) | – | `users`: password_hash | `auth.test.js`: "passwords are hashed and never returned" | |
| Role access | COMPLETE | `App.jsx` | `middleware/index.js`, `routes/admin.js` | all `/admin/*`, `/student/*` | `roles`: name | `auth.test.js`: "every admin endpoint refuses students and guests", "admins cannot act as students" | Two roles by design |
| Unauthorized access | COMPLETE | `lib/api.js` | `middleware/index.js` | all | – | `auth.test.js`: forged token, SQL in search; `workflow.test.js`: "students cannot read each other's work" | |
| Sessions and tokens | COMPLETE | `lib/api.js` (token only in memory) | `services/auth.js` | POST `/auth/refresh`, `/auth/logout` | `auth_sessions`: token_hash, previous_token_hash, revoked_at, expires_at | `auth.test.js`: rotation and reuse, "logout revokes the access token at once" | |
| Password reset | COMPLETE | `pages/Password.jsx`, `pages/admin/Users.jsx`, `pages/Profile.jsx` | `services/passwordTokens.js`, `services/users.js`, `services/auth.js` | POST `/auth/forgot-password`, `/auth/reset-password`, PUT `/admin/users/:id/password`, `/profile/password` | `users`: password_hash; `password_tokens` | `email.test.js`: "13-15"; `auth.test.js` | Added later, with email: [report](EMAIL_DELIVERY_TEST_REPORT.md) |

## B. Training management

| Feature | Status | Frontend | Backend | API | Tables: columns | Tests (all passed) | Limitation |
|---|---|---|---|---|---|---|---|
| Create and edit programs, phases, days | COMPLETE | `pages/admin/Training.jsx` | `services/content.js` | `/admin/programs`, `/phases`, `/days` | `training_programs`: status, duration_days; `training_phases`: sort_order; `training_days`: day_number, status | `content.test.js`: reorder and duplicate, editing a day; browser steps 2–4 | |
| Nine phases, 90 days | COMPLETE | same | `db/curriculum/*` | GET `/admin/programs/:id/readiness` | as above, `tasks`: explanation, examples, activity, assignment, video_instructions, expected_submission, passing_marks | `program.test.js`: "the curriculum has 90 complete, published days in nine phases…" | Lesson texts should be read by the trainer once |
| Create, edit, publish, unpublish tasks | COMPLETE | `pages/admin/TaskForm.jsx` | `services/content.js` | `/admin/tasks`, `/admin/tasks/:id/status` | `tasks`: status | `content.test.js`: "admin creates and publishes a task…" (also unpublishes); browser steps 5–7 | |
| Questions, instructions, criteria | COMPLETE | `pages/admin/TaskForm.jsx`, `Lists.jsx` | `services/content.js` | `/admin/questions`, `/admin/tasks/:id` | `questions`, `evaluation_criteria`: max_marks | `content.test.js`: "publishing needs criteria that add up to the maximum" | |
| Assignment and scheduling | COMPLETE | `components/program.jsx`, `pages/admin/Schedule.jsx`, `Assignments.jsx` | `services/programs.js`, `schedule.js`, `assignments.js` | see section H | `task_assignment_users`: available_at, due_at, is_manual, on_hold | `program.test.js` S1–S19 | |

Screenshots: [assign dialog](evidence/screenshots/01-admin-assign-dialog.png), [schedule](evidence/screenshots/02-admin-schedule-new.png).

## C. Student workflow

| Feature | Status | Frontend | Backend | API | Tables: columns | Tests (all passed) | Limitation |
|---|---|---|---|---|---|---|---|
| Dashboard | COMPLETE | `pages/student/Dashboard.jsx` | `services/student.js`, `programs.js` | GET `/student/dashboard`, `/student/programs/:id/progress` | read only | Browser S3, S11, step 25 | |
| Daily visibility | COMPLETE | `pages/student/Work.jsx` | `services/student.js`, `submissions.js` | GET `/student/tasks`, `/student/programs/:id/days/:day` | `task_assignment_users`: available_at, on_hold | `program.test.js` S4 S5 S20, S6 S17 | |
| Instructions and questions | COMPLETE | `pages/student/TaskDetail.jsx` | `services/student.js` | GET `/student/tasks/:id` | `tasks`, `questions`, `submission_answers` | Browser S3; `workflow.test.js`: "required written answers are enforced" | |
| Video upload | COMPLETE | `lib/uploader.js`, `components/work.jsx` | `services/uploads.js` | `/student/uploads…` | `uploads`, `upload_parts` | `uploads.test.js`: resume, cancel; browser step 12 | Real phone recordings NOT VERIFIED |
| Submission history and status | COMPLETE | `pages/student/Work.jsx` | `services/submissionViews.js` | GET `/student/submissions` | `submissions`: submission_number, status | `program.test.js` S9–S13 | |
| Marks and feedback | COMPLETE | `components/work.jsx` | `services/submissionViews.js` | GET `/student/submissions/:id` | `evaluations`, `feedback` | `workflow.test.js`: complete journey; browser step 20 | |
| Revision and new attempt | COMPLETE | `pages/student/TaskDetail.jsx` | `services/submissions.js` | POST `/student/tasks/:id/start`, `/submit` | `submissions` | Browser S12, S13, steps 19–22 | |
| Completion | COMPLETE | `components/program.jsx` | `services/programs.js` | GET `…/progress` | `task_assignment_users`: status, completed_at | `program.test.js` S9–S13: only approval counts | |

Screenshots: [first day](evidence/screenshots/03-student-dashboard-day1.png), [lesson](evidence/screenshots/05-student-day1-lesson.png), [locked day](evidence/screenshots/06-student-locked-url.png), [revision](evidence/screenshots/20-student-revision.png).

## D. Video

| Feature | Status | Backend | Tests (all passed) | Limitation |
|---|---|---|---|---|
| Storage location | COMPLETE | `storage/local.js`: `server/storage/submissions/<user>/<submission>/<random name>`. `storage/s3.js` is ready but not in use | `uploads.test.js`: "path tricks in the file name…"; `s3.test.js` | S3 tested with SeaweedFS, not AWS |
| Private access, authorized playback | COMPLETE | `services/media.js`, `routes/media.js`: temporary link, owner or admin only | `uploads.test.js`: "private videos are closed to guests, other students and stale links" | A signed S3 link stays valid until it expires, even after logout |
| Validation | COMPLETE | `services/uploads.js`, `storage/probe.js`: size, extension and real content | `uploads.test.js`: wrong types, oversized files, admin limit | No virus scan |
| Version history, nothing overwritten | COMPLETE | `submissions` UNIQUE (assignment_user_id, submission_number); `submission_files` UNIQUE (storage_key) | `workflow.test.js`: "submitted files cannot be removed"; browser S13: attempt 1 still plays after attempt 2 was approved | A video replaced *before* it is submitted is deleted |

Frontend: `components/work.jsx`. API: GET `/files/:id/url`, `/media/:token`. Table: `submission_files`: storage_key, size_bytes, mime_type, duration_seconds.

## E. Evaluation

| Feature | Status | API | Tables: columns | Tests (all passed) | Limitation |
|---|---|---|---|---|---|
| Video review | COMPLETE | GET `/admin/submissions/:id`, POST `…/start-review` | `submissions`: review_started_at | Browser S10, steps 15–16 | |
| Criteria and marks | COMPLETE | PUT `…/evaluation` | `evaluation_scores`: marks, max_marks | `workflow.test.js`: "marks are validated and the total is calculated on the server" | |
| Feedback | COMPLETE | same | `feedback` (7 fields) | Browser step 18 | |
| Approve, request revision | COMPLETE | same, `decision` | `evaluations`: decision, finalized_at | "two simultaneous decisions: only one wins" | There is no final "reject": revision is the negative decision. Marks below the pass mark give a warning; the admin decides |
| Audit history | COMPLETE | POST `…/evaluation/amend`, GET `/admin/activity-logs` | `evaluations`: version, change_reason; `activity_logs`: action, details | "changed marks keep the old version and an audit record" | |

Frontend: `pages/admin/Review.jsx`, `Lists.jsx`. Backend: `services/evaluations.js`, `audit.js`. Tests: `workflow.test.js`. Screenshot: [review](evidence/screenshots/08-admin-review-17.png).

## F. Reports and dashboard

| Feature | Status | API | Tests (all passed) | Limitation |
|---|---|---|---|---|
| Student progress, phase and daily completion | COMPLETE | GET `/admin/reports?type=student\|phase\|daily\|…`, `/admin/users/:id/analytics` | `workflow.test.js`: "reports: every type…" | |
| Pending reviews | COMPLETE | GET `/admin/dashboard` | `workflow.test.js`: "dashboard numbers come from the database…" | |
| CSV and PDF | COMPLETE | `format=csv\|pdf` | same, with spreadsheet formula protection | |
| Hindi in PDF | COMPLETE | `format=pdf` | `program.test.js`: "PDF reports print Hindi"; one page rendered and read by eye | Other scripts, such as Tamil, still print `?`. Copying Hindi text *out of* the PDF can lose joined letters. CSV has neither problem |

Frontend: `pages/admin/Dashboard.jsx`, `Reports.jsx`, `components/charts.jsx`. Backend: `services/analytics.js`, `reports.js`. Tables: read only. Screenshots: [dashboard](evidence/screenshots/18-admin-dashboard.png), [reports](evidence/screenshots/21-admin-reports.png).

## G. Technical

| Item | Status | Evidence |
|---|---|---|
| Database in use | VERIFIED | MariaDB 10.4.32 from XAMPP, 26 tables. MySQL 8.4.7 also tested; use MySQL 8 in production |
| Environment settings | VERIFIED | `server/.env` is not in Git; its two secrets were searched for in the commit and not found. Through Apache, `.env`, backups, storage and docs answer 403 |
| Backup and restore | VERIFIED | [backup-and-restore.txt](evidence/test-output/backup-and-restore.txt) |
| Git | VERIFIED | One commit on `main` with a GitHub remote. It was not made as part of this work. Reports and evidence written afterwards are not committed |

## H. 90-day program (new)

| Feature | Status | API | Tests (all passed) |
|---|---|---|---|
| Assign all 90 days with one click | COMPLETE | POST `/admin/programs/:id/assign` | S1, S2, S3 |
| One day per calendar date, Asia/Kolkata, decided on the server | COMPLETE | all student endpoints | S4, S5, S6, S17 |
| Safe with restarts and repeated clicks | COMPLETE | – | S7, S8 |
| Pause and resume | COMPLETE | POST `…/pause`, `…/resume` | S14, S15 |
| Change one date, or the whole plan | COMPLETE | PUT `/admin/assignments/:id`, `/admin/users/:id/enrollments` | S16 |
| Progress figures for admin and student | COMPLETE | GET `…/progress`, `…/schedule` | S11, S12, "every assigned day is in exactly one state" |
| Separate plans per student | COMPLETE | – | S18, S19 |

Frontend: `components/program.jsx`, `pages/admin/Schedule.jsx`, `Users.jsx`. Backend: `services/programs.js`, `schedule.js`, `utils/dates.js`. Tables: `user_program_enrollments`, `task_assignment_users`, `enrollment_pauses`, `activity_logs`. How it works: [AUTO_ASSIGNMENT.md](AUTO_ASSIGNMENT.md).
