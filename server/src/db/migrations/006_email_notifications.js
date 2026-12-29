// Additive only: four new tables. No existing table, column or row is changed.
export const up = [
  // The outbox and the delivery log in one. A row is written in the same transaction as the event it reports.
  `CREATE TABLE email_messages (
    id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
    idempotency_key VARCHAR(190) NOT NULL,
    notification_type VARCHAR(40) NOT NULL,
    recipient VARCHAR(190) NOT NULL,
    recipient_user_id INT UNSIGNED NULL,
    subject VARCHAR(255) NOT NULL,
    data JSON NULL,
    related_entity_type VARCHAR(40) NULL,
    related_entity_id VARCHAR(40) NULL,
    delivery_status ENUM('PENDING','SENDING','SENT','FAILED','RETRY_SCHEDULED','CANCELLED') NOT NULL DEFAULT 'PENDING',
    priority TINYINT UNSIGNED NOT NULL DEFAULT 5,
    attempts TINYINT UNSIGNED NOT NULL DEFAULT 0,
    next_attempt_at DATETIME NOT NULL,
    expires_at DATETIME NOT NULL,
    claim_token CHAR(36) NULL,
    claimed_at DATETIME NULL,
    last_error VARCHAR(500) NULL,
    smtp_response VARCHAR(255) NULL,
    sent_at DATETIME NULL,
    created_at DATETIME NOT NULL,
    updated_at DATETIME NOT NULL,
    UNIQUE KEY uq_email_idempotency (idempotency_key),
    KEY ix_email_queue (delivery_status, next_attempt_at, priority),
    KEY ix_email_claim (claim_token),
    KEY ix_email_user (recipient_user_id, created_at),
    KEY ix_email_type (notification_type, created_at),
    CONSTRAINT fk_email_user FOREIGN KEY (recipient_user_id) REFERENCES users (id) ON DELETE SET NULL
  )`,
  // Only the hash of a link's secret is stored.
  `CREATE TABLE password_tokens (
    id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
    user_id INT UNSIGNED NOT NULL,
    purpose ENUM('reset','setup') NOT NULL,
    token_hash CHAR(64) NOT NULL,
    expires_at DATETIME NOT NULL,
    used_at DATETIME NULL,
    revoked_at DATETIME NULL,
    created_at DATETIME NOT NULL,
    UNIQUE KEY uq_password_token (token_hash),
    KEY ix_password_token_user (user_id, used_at, revoked_at),
    CONSTRAINT fk_password_token_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
  )`,
  // No row means every optional e-mail is on.
  `CREATE TABLE email_preferences (
    user_id INT UNSIGNED NOT NULL PRIMARY KEY,
    daily_tasks TINYINT(1) NOT NULL DEFAULT 1,
    reminders TINYINT(1) NOT NULL DEFAULT 1,
    weekly_report TINYINT(1) NOT NULL DEFAULT 1,
    created_at DATETIME NOT NULL,
    updated_at DATETIME NOT NULL,
    CONSTRAINT fk_email_preferences_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE
  )`,
  `CREATE TABLE job_runs (
    id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
    job VARCHAR(40) NOT NULL,
    source ENUM('cron','web','manual') NOT NULL,
    status ENUM('running','ok','failed') NOT NULL DEFAULT 'running',
    started_at DATETIME(3) NOT NULL,
    finished_at DATETIME(3) NULL,
    summary JSON NULL,
    error VARCHAR(500) NULL,
    KEY ix_job_runs (job, started_at)
  )`,
];
export const down = ['job_runs', 'email_preferences', 'password_tokens', 'email_messages'];
