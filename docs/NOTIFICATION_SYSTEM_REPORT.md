# Notification system

Last checked: 29 December 2026. Status: built and tested locally, not deployed.

## How a message travels

1. Something happens (a day opens, work is sent in, marks are given). The notice is written in the same database transaction as the event itself.
2. The person sees it in the app: the bell, and the Notifications page with history.
3. If phone notifications are on, the same notice is also shown on the device. That part is described in `PUSH_NOTIFICATIONS.md`.
4. If an email exists for the event, it is put in the existing email queue. No second email system was built.

Each notice has a unique key per person. The database refuses a second notice with the same key, so repeated or simultaneous job runs cannot create duplicates.

## Events

| Event | Who | In the app | Email | Can be switched off |
|---|---|---|---|---|
| Daily task opened | Student | yes | yes | yes, "New task each day" |
| Due soon, deadline passed | Student | yes | yes | yes, "Deadline reminders" |
| Submission received | Student | yes | yes | no |
| Evaluated, approved, revision requested | Student | yes | yes | no |
| Weekly report ready | Student and administrator | yes | student only | student: yes, "Weekly progress report"; administrator: no |
| Final assessment available | Student | yes | yes | no |
| Certificate issued | Student | yes | yes | no |
| New or repeated submission | Administrator | yes | yes | yes, "New submissions" |
| Task overdue | Administrator | yes | yes | yes, "Overdue work" |
| New student, program assigned, phase or program completed | Administrator | – | yes | yes |
| Certificate ready to approve | Administrator | yes | yes | no |

"No" means that a person cannot switch it off for themselves. The Super Admin can switch most email types off for everybody under Email > Types and templates.

## Reminders

All times are Indian time (Asia/Kolkata). Settings: Email > Schedule.

| Setting | Default |
|---|---|
| Hours before the deadline | 24 |
| Reminder on the day of the deadline | 18:00 |
| After the deadline | 1 day later, 10:00 |
| Reminders for one task, at most | 4 |
| Reminders for one student in a day, at most | 5, most urgent tasks first |

The two limits are new in Phase 4 and apply to reminder emails. The app shows at most one notice per deadline event. The daily opening rule of tasks was not changed.

## Delivery state of emails

Every email has a stored state: waiting, sending, accepted, retry planned, failed or not sent. A failed email is tried again automatically with growing pauses; after the last try the administrator can send it again under Email > History. The dashboard shows the number of failed emails.

"Accepted" means that the mail server took the message. It does not prove that the message reached the inbox.

If no SMTP settings exist, nothing is sent and the Email page says so. The settings exist only as environment variables on the server and are never shown in the app.

## Program interface

| Address | Purpose |
|---|---|
| `GET /api/notifications?unread=true&page=1` | Own notices, with the number of unread ones |
| `POST /api/notifications/:id/read`, `POST /api/notifications/read-all` | Mark as read |
| `GET` and `PUT /api/notifications/preferences` | Own choices, separately for the app and email |

All need a sign-in, and each person reaches only their own notices.

## Main files

`server/src/services/notifications.js`, `notificationPreferences.js`, `email/queue.js`, `email/jobs.js`, `email/templates.js`; `client/src/pages/Notifications.jsx`, `client/src/components/preferences.jsx`.
