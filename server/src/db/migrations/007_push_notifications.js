// Additive only: three new tables and one new column. Existing notices keep push_due = 0, so nothing old is sent to phones.
export const up = [
  // The key pair that identifies this server to the push services. Created by the app; the private key never leaves the server.
  `CREATE TABLE push_keys (
    id TINYINT UNSIGNED NOT NULL PRIMARY KEY,
    public_key VARCHAR(120) NOT NULL,
    private_key VARCHAR(60) NOT NULL,
    created_at DATETIME NOT NULL
  )`,
  // One row per phone or browser that switched notifications on. It belongs to a sign-in and stops with it.
  `CREATE TABLE push_subscriptions (
    id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
    user_id INT UNSIGNED NOT NULL,
    session_id CHAR(36) NOT NULL,
    endpoint_hash CHAR(64) NOT NULL,
    endpoint VARCHAR(1000) NOT NULL,
    p256dh VARCHAR(100) NOT NULL,
    auth VARCHAR(40) NOT NULL,
    created_at DATETIME NOT NULL,
    updated_at DATETIME NOT NULL,
    UNIQUE KEY uq_push_endpoint (endpoint_hash),
    KEY ix_push_user (user_id),
    CONSTRAINT fk_push_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE,
    CONSTRAINT fk_push_session FOREIGN KEY (session_id) REFERENCES auth_sessions (id) ON DELETE CASCADE
  )`,
  // What still has to be sent to which device. A row is removed when the push service took it or it is given up.
  `CREATE TABLE push_deliveries (
    notification_id BIGINT UNSIGNED NOT NULL,
    subscription_id BIGINT UNSIGNED NOT NULL,
    attempts TINYINT UNSIGNED NOT NULL DEFAULT 0,
    next_attempt_at DATETIME NOT NULL,
    PRIMARY KEY (notification_id, subscription_id),
    KEY ix_push_due (next_attempt_at),
    CONSTRAINT fk_push_notification FOREIGN KEY (notification_id) REFERENCES notifications (id) ON DELETE CASCADE,
    CONSTRAINT fk_push_subscription FOREIGN KEY (subscription_id) REFERENCES push_subscriptions (id) ON DELETE CASCADE
  )`,
  'ALTER TABLE notifications ADD COLUMN push_due TINYINT(1) NOT NULL DEFAULT 0, ADD KEY ix_notifications_push (push_due)',
];
export const down = ['push_deliveries', 'push_subscriptions', 'push_keys', 'ALTER TABLE notifications DROP KEY ix_notifications_push, DROP COLUMN push_due'];
