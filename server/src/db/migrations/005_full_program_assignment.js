// Additive only: no column or row of the earlier schema is changed or removed.
export const up = [
  `ALTER TABLE tasks
    ADD COLUMN explanation TEXT NULL AFTER learning_objectives,
    ADD COLUMN examples TEXT NULL AFTER explanation,
    ADD COLUMN activity TEXT NULL AFTER instructions,
    ADD COLUMN assignment TEXT NULL AFTER activity,
    ADD COLUMN video_instructions TEXT NULL AFTER assignment,
    ADD COLUMN expected_submission TEXT NULL AFTER video_instructions,
    ADD COLUMN passing_marks DECIMAL(7,2) NULL AFTER max_marks`,
  `ALTER TABLE user_program_enrollments
    ADD COLUMN timezone VARCHAR(40) NOT NULL DEFAULT 'Asia/Kolkata' AFTER unlock_time,
    ADD COLUMN assigned_by INT UNSIGNED NULL AFTER status,
    ADD CONSTRAINT fk_enrollment_assigned_by FOREIGN KEY (assigned_by) REFERENCES users (id)`,
  // on_hold: the day had not opened when the program was paused. It stays locked until the program resumes.
  `ALTER TABLE task_assignment_users ADD COLUMN on_hold TINYINT(1) NOT NULL DEFAULT 0 AFTER is_manual`,
  // skipped_from/skipped_to: calendar dates on which no new day opens. skipped_to is empty while paused.
  `CREATE TABLE enrollment_pauses (
    id INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
    enrollment_id INT UNSIGNED NOT NULL,
    paused_at DATETIME NOT NULL,
    resumed_at DATETIME NULL,
    skipped_from DATE NOT NULL,
    skipped_to DATE NULL,
    reason VARCHAR(500) NULL,
    paused_by INT UNSIGNED NULL,
    resumed_by INT UNSIGNED NULL,
    created_at DATETIME NOT NULL,
    updated_at DATETIME NOT NULL,
    KEY ix_pauses_enrollment (enrollment_id, paused_at),
    CONSTRAINT fk_pauses_enrollment FOREIGN KEY (enrollment_id) REFERENCES user_program_enrollments (id) ON DELETE CASCADE,
    CONSTRAINT fk_pauses_paused_by FOREIGN KEY (paused_by) REFERENCES users (id),
    CONSTRAINT fk_pauses_resumed_by FOREIGN KEY (resumed_by) REFERENCES users (id)
  )`,
];
export const down = [
  'enrollment_pauses',
  'ALTER TABLE task_assignment_users DROP COLUMN on_hold',
  'ALTER TABLE user_program_enrollments DROP FOREIGN KEY fk_enrollment_assigned_by, DROP COLUMN assigned_by, DROP COLUMN timezone',
  `ALTER TABLE tasks DROP COLUMN explanation, DROP COLUMN examples, DROP COLUMN activity, DROP COLUMN assignment,
    DROP COLUMN video_instructions, DROP COLUMN expected_submission, DROP COLUMN passing_marks`,
];
