// Age check for AI, and the end of life of AI content. Additive: no submission, evaluation or user row is changed.
export const up = [
  // Only for students whose age was checked. Without a row a student cannot use AI. No copy or number of a document is kept.
  `CREATE TABLE ai_eligibility (
    user_id INT UNSIGNED NOT NULL PRIMARY KEY,
    date_of_birth DATE NOT NULL,
    method ENUM('id_in_person','id_video_call','official_record') NOT NULL,
    verified_by INT UNSIGNED NOT NULL,
    verified_at DATETIME NOT NULL,
    created_at DATETIME NOT NULL,
    updated_at DATETIME NOT NULL,
    CONSTRAINT fk_ai_eligibility_user FOREIGN KEY (user_id) REFERENCES users (id),
    CONSTRAINT fk_ai_eligibility_verifier FOREIGN KEY (verified_by) REFERENCES users (id)
  )`,
  `ALTER TABLE ai_video_analyses
    MODIFY status ENUM('queued','processing','completed','failed','expired') NOT NULL DEFAULT 'queued',
    ADD COLUMN expires_at DATETIME NULL, ADD COLUMN remote_files JSON NULL, ADD KEY ix_ai_analysis_expiry (expires_at)`,
  `ALTER TABLE ai_coach_sessions
    MODIFY report_status ENUM('none','queued','processing','completed','failed','expired') NOT NULL DEFAULT 'none',
    ADD COLUMN expires_at DATETIME NULL, ADD KEY ix_ai_session_expiry (expires_at)`,
  'UPDATE ai_video_analyses SET expires_at = DATE_ADD(COALESCE(completed_at, created_at), INTERVAL 90 DAY)',
  'UPDATE ai_coach_sessions SET expires_at = DATE_ADD(COALESCE(ended_at, created_at), INTERVAL 90 DAY)',
];
export const down = [
  "UPDATE ai_video_analyses SET status = 'failed' WHERE status = 'expired'",
  "UPDATE ai_coach_sessions SET report_status = 'none' WHERE report_status = 'expired'",
  `ALTER TABLE ai_video_analyses DROP KEY ix_ai_analysis_expiry, DROP COLUMN expires_at, DROP COLUMN remote_files,
    MODIFY status ENUM('queued','processing','completed','failed') NOT NULL DEFAULT 'queued'`,
  `ALTER TABLE ai_coach_sessions DROP KEY ix_ai_session_expiry, DROP COLUMN expires_at,
    MODIFY report_status ENUM('none','queued','processing','completed','failed') NOT NULL DEFAULT 'none'`,
  'ai_eligibility',
];
