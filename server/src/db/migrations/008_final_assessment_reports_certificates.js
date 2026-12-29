// Additive: two new tables, four new columns, and phase_id may now be empty. No existing row is changed.
export const up = [
  // An assessment day holds the final assessment of a program. It has no phase and never counts as one of the training days.
  `ALTER TABLE training_days
    MODIFY COLUMN phase_id INT UNSIGNED NULL,
    ADD COLUMN kind ENUM('training','assessment') NOT NULL DEFAULT 'training' AFTER phase_id`,
  `ALTER TABLE tasks
    ADD COLUMN assessment_key VARCHAR(30) NULL,
    ADD COLUMN is_mandatory TINYINT(1) NOT NULL DEFAULT 1`,
  // JSON text { inApp: { reminders: false }, email: { submissions: false } }. Empty = everything on.
  'ALTER TABLE email_preferences ADD COLUMN choices TEXT NULL AFTER weekly_report',
  // A report keeps the figures of its week, so later marks do not change it.
  `CREATE TABLE weekly_reports (
    id INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
    user_id INT UNSIGNED NOT NULL,
    program_id INT UNSIGNED NOT NULL,
    week_start DATE NOT NULL,
    week_end DATE NOT NULL,
    data JSON NOT NULL,
    created_at DATETIME NOT NULL,
    updated_at DATETIME NOT NULL,
    UNIQUE KEY uq_weekly_report (user_id, program_id, week_start),
    KEY ix_weekly_reports_week (week_start),
    CONSTRAINT fk_weekly_reports_user FOREIGN KEY (user_id) REFERENCES users (id),
    CONSTRAINT fk_weekly_reports_program FOREIGN KEY (program_id) REFERENCES training_programs (id)
  )`,
  // Names, dates and score are copied, so a certificate always shows what was issued. active is 1 or empty:
  // the unique key allows one valid certificate per student and program next to any number of withdrawn ones.
  `CREATE TABLE certificates (
    id INT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
    certificate_number VARCHAR(30) NOT NULL,
    user_id INT UNSIGNED NOT NULL,
    program_id INT UNSIGNED NOT NULL,
    active TINYINT(1) NULL DEFAULT 1,
    student_name VARCHAR(120) NOT NULL,
    program_title VARCHAR(200) NOT NULL,
    start_date DATE NOT NULL,
    completion_date DATE NOT NULL,
    final_score DECIMAL(5,2) NOT NULL,
    signatory_name VARCHAR(120) NOT NULL,
    issued_by INT UNSIGNED NOT NULL,
    issued_at DATETIME NOT NULL,
    revoked_by INT UNSIGNED NULL,
    revoked_at DATETIME NULL,
    revoke_reason VARCHAR(500) NULL,
    created_at DATETIME NOT NULL,
    updated_at DATETIME NOT NULL,
    UNIQUE KEY uq_certificate_number (certificate_number),
    UNIQUE KEY uq_certificate_active (user_id, program_id, active),
    CONSTRAINT fk_certificates_user FOREIGN KEY (user_id) REFERENCES users (id),
    CONSTRAINT fk_certificates_program FOREIGN KEY (program_id) REFERENCES training_programs (id),
    CONSTRAINT fk_certificates_issued_by FOREIGN KEY (issued_by) REFERENCES users (id),
    CONSTRAINT fk_certificates_revoked_by FOREIGN KEY (revoked_by) REFERENCES users (id)
  )`,
];
// The first step stops the rollback while a final assessment exists, before anything is removed.
export const down = [
  'ALTER TABLE training_days MODIFY COLUMN phase_id INT UNSIGNED NOT NULL',
  'certificates', 'weekly_reports',
  'ALTER TABLE email_preferences DROP COLUMN choices',
  'ALTER TABLE tasks DROP COLUMN assessment_key, DROP COLUMN is_mandatory',
  'ALTER TABLE training_days DROP COLUMN kind',
];
