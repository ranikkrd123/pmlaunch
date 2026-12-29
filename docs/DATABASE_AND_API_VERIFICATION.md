# Database and API verification

Read from the running app's database on 29 December 2026, after migration 005.

- **Server:** MariaDB 10.4.32 (XAMPP). The same schema and tests also ran on MySQL 8.4.7.
- **Applied migrations:** 001 to 005, none pending. **Tables:** 26. **Foreign keys:** 40.
- **Content:** 9 phases, 90 days, 90 of 90 complete.
- **Assignments:** 1 student (the sample account), 90 rows, all for different days, first opens 29 Dec 2026 00:00 and last 28 Mar 2027 00:00 Indian time. The work that was started on Day 1 before the update is still there.

## Migration 005

`server/src/db/migrations/005_full_program_assignment.js` only adds. No existing column or row is changed or removed.

| Table | Added |
|---|---|
| tasks | explanation, examples, activity, assignment, video_instructions, expected_submission, passing_marks |
| user_program_enrollments | timezone, assigned_by |
| task_assignment_users | on_hold |
| enrollment_pauses | new table |

Before it touched the live database it was run on a restored copy, together with the curriculum, and rolled back. The schema after the rollback was identical to the one before: [output](evidence/test-output/upgrade-and-rollback-rehearsal.txt). Live run: [output](evidence/test-output/live-upgrade.txt).

The curriculum step (`npm run db:curriculum`) added 82 days, replaced 7 starter tasks nobody had edited or worked on, and only filled the empty fields of Day 1, because the student had started it. A second run changed nothing.

## Tables

| Table | Columns |
|---|---|
| activity_logs | id, user_id, action, entity_type, entity_id, details, ip, created_at |
| auth_sessions | id, user_id, token_hash, previous_token_hash, rotated_at, expires_at, revoked_at, ip, user_agent, created_at, updated_at |
| enrollment_pauses | id, enrollment_id, paused_at, resumed_at, skipped_from, skipped_to, reason, paused_by, resumed_by, created_at, updated_at |
| evaluations | id, submission_id, reviewer_id, version, status, is_current, decision, total_marks, max_marks, change_reason, finalized_at, created_at, updated_at |
| evaluation_criteria | id, task_id, name, max_marks, sort_order, created_at, updated_at |
| evaluation_scores | id, evaluation_id, criterion_id, criterion_name, max_marks, marks, sort_order, created_at, updated_at |
| feedback | id, evaluation_id, did_well, grammar_mistakes, pronunciation_mistakes, incorrect_sentences, corrected_sentences, areas_for_improvement, next_attempt_instructions, created_at, updated_at |
| notifications | id, user_id, type, title, body, link, dedupe_key, read_at, created_at, updated_at |
| questions | id, task_id, question_text, is_required, sort_order, created_at, updated_at |
| roles | id, name, created_at, updated_at |
| schema_migrations | name |
| settings | setting_key, setting_value, created_at, updated_at |
| submissions | id, assignment_user_id, user_id, task_id, submission_number, status, student_notes, is_late, submitted_at, review_started_at, reviewed_at, created_at, updated_at |
| submission_answers | id, submission_id, question_id, question_text, answer_text, created_at, updated_at |
| submission_files | id, submission_id, user_id, kind, storage_driver, storage_key, original_name, mime_type, size_bytes, duration_seconds, created_at, updated_at |
| tasks | id, training_day_id, title, description, learning_objectives, explanation, examples, instructions, activity, assignment, video_instructions, expected_submission, submission_type, expected_duration_min, expected_duration_max, max_marks, passing_marks, estimated_minutes, available_from, due_at, due_in_days, status, sort_order, created_by, created_at, updated_at |
| task_assignments | id, task_id, source, assigned_by, note, created_at, updated_at |
| task_assignment_users | id, assignment_id, task_id, user_id, status, is_manual, on_hold, available_at, due_at, started_at, submitted_at, completed_at, final_score, unlock_notified_at, due_reminded_at, overdue_notified_at, created_at, updated_at |
| task_resources | id, task_id, title, type, url, storage_key, original_name, mime_type, size_bytes, created_at, updated_at |
| training_days | id, program_id, phase_id, day_number, title, description, status, available_on, created_at, updated_at |
| training_phases | id, program_id, title, description, sort_order, created_at, updated_at |
| training_programs | id, title, description, duration_days, status, created_by, created_at, updated_at, deleted_at |
| uploads | id, user_id, submission_id, kind, original_name, mime_type, total_size, chunk_size, storage_key, storage_upload_id, status, error, file_id, expires_at, created_at, updated_at |
| upload_parts | upload_id, part_number, size_bytes, etag, created_at, updated_at |
| users | id, role_id, full_name, email, phone, password_hash, profile_image_key, status, last_login_at, created_at, updated_at, deleted_at |
| user_program_enrollments | id, user_id, program_id, start_date, unlock_mode, unlock_time, timezone, status, assigned_by, created_at, updated_at |

## Unique rules

| Table | One row per |
|---|---|
| evaluations | submission_id, version |
| feedback | evaluation_id |
| notifications | user_id, dedupe_key |
| roles | name |
| submissions | assignment_user_id, submission_number |
| submission_answers | submission_id, question_id |
| submission_files | storage_key |
| task_assignment_users | user_id, task_id |
| training_days | program_id, day_number |
| users | email |
| user_program_enrollments | user_id, program_id |

## API checks

All endpoints are listed in [API.md](API.md). The test files send real HTTP requests to the real server code and database.

| Rule | Result | Test |
|---|---|---|
| Guests get 401, students 403 on every admin endpoint | Pass | `auth.test.js`: every admin endpoint refuses students and guests |
| Another student's data answers 404 | Pass | `workflow.test.js`: students cannot read each other's work |
| Locked day: view, start, draft, submit, upload | Pass, 404. The day check answers only title, `available: false` and the opening time | `program.test.js`: S4 S5 S20 |
| Assign: 201 new, 200 already assigned, 409 not ready | Pass | `program.test.js`: S1 S2 S3; a program with missing days or content cannot be assigned |
| Two decisions at the same time | Pass, one wins | `workflow.test.js`: two simultaneous decisions |
| Invalid input answers 422 with the field | Pass | `workflow.test.js`, `content.test.js` |

## Transactions

Assigning, pausing, resuming, changing dates, submitting and evaluating each run in one transaction with row locks. If a step fails, nothing is saved.

## Added later: email (migration 006)
Four new tables: `email_messages`, `password_tokens`, `email_preferences`, `job_runs`. Details: [EMAIL_SYSTEM_ARCHITECTURE.md](EMAIL_SYSTEM_ARCHITECTURE.md). The counts above are from before this change.
