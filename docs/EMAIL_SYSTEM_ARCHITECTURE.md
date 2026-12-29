# Email system: how it works

For developers who maintain PMLaunch.

```
event (submit, approve, assign ...)      cron scripts (scripts/cron)
        │  same database transaction             │
        ▼                                        ▼
  email_messages  ◄── unique key per message ── daily tasks, reminders, weekly reports
        │
        ▼  one worker at a time (database lock), one message at a time
  Nodemailer ──TLS 465──► smtp.hostinger.com ──► inbox (not visible to us)
```

**Outbox.** A message is a row in `email_messages`, written in the same transaction as the event. If the event is undone, so is the message. If the app stops, the row waits.

**Sending.** The web process tries within a second of the event. Cron does the same work every five minutes, so nothing depends on the web process staying awake. Hostinger stops an idle app after 300 seconds.

**No duplicates.** `idempotency_key` is unique, for example `task_approved:<submission>:<user>`. A worker takes a message with one `UPDATE`, so two workers cannot take the same one.

**One rare exception.** If a process is killed after the mail server accepted a message but before the database recorded it, the message is sent again after ten minutes. No SMTP system can rule this out. Both copies have the same Message-ID, so many mail programs show only one.

## Files (in `server/src`)

| File | Job |
|---|---|
| `services/email/events.js` | Turns events into messages |
| `services/email/templates.js` | All 24 types: subject, content, rules |
| `services/email/layout.js` | Header, footer, button, table, status label. Makes HTML and plain text from the same content |
| `services/email/queue.js` | Adding, claiming, sending, retrying |
| `services/email/transport.js` | SMTP connection; turns errors into safe text |
| `services/email/jobs.js` | Scheduled jobs, health check, storage and backup alerts |
| `services/passwordTokens.js` | Password links |
| `routes/email.js` | Admin API below `/api/admin/email` |

## Tables (migration 006, only additions)

| Table | Content |
|---|---|
| `email_messages` | Queue and history: recipient, type, subject, related record, status, attempts, last error, times |
| `password_tokens` | SHA-256 hash, purpose, expiry, used, revoked |
| `email_preferences` | Optional emails a student switched off |
| `job_runs` | Log of scheduled runs, kept for 60 days |

SMTP settings are never stored in the database. A stored message has no password link; the link is made at sending time.

## Statuses

| Status | Shown as | Meaning |
|---|---|---|
| PENDING, SENDING | Waiting, Sending | In the queue |
| SENT | Accepted | **The mail server accepted it.** This does not prove inbox delivery |
| RETRY_SCHEDULED | Retry planned | Failed for now; tried again after 5, 10, 20, 60, 180, 360 and 720 minutes |
| FAILED | Failed | Rejected for good, or eight attempts used. An administrator can retry |
| CANCELLED | Not sent | Switched off, out of date, task no longer open, inactive account or test address |

If the login fails or Hostinger limits sending, the run stops and the other messages keep waiting.

## Adding a type
Add an entry to `TYPES` in `templates.js` with a `sample`, then call `queueEmail` or `queueAdmins` with a key that is the same whenever the same thing is reported. Preview, on/off switch and history appear by themselves.
