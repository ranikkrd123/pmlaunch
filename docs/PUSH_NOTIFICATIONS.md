# Notifications on phones and computers

For administrators and for the person who manages the server.

Every notice in the app (the bell) also goes to each device on which the person switched notifications on, even when the app is closed. This works for students and administrators.

| Event | Who gets it | Title |
|---|---|---|
| A training day opens | Student | New daily task available |
| The deadline is near (Settings > reminder hours, 6 by default) | Student | Reminder: task pending |
| The deadline has passed | Student and administrators | Task pending: the deadline has passed / Assignment overdue |
| Work was sent in | Student | Submission received |
| Work was sent in | Administrators | New submission / Task resubmitted |
| Work was approved | Student | Feedback received: task approved |
| Work has to be sent again | Student | Feedback received: revision required |
| Marks were corrected | Student | Feedback updated |
| Program assigned, paused, continued | Student | The matching text |

## Switching on
1. Open the app and sign in. On **iPhone and iPad** (iOS 16.4 or later) first install it: Share > Add to Home Screen, then open it from there.
2. On the dashboard tap **Turn on**, or open Notifications > *Notifications on this device*.
3. Allow notifications, then tap **Send a test**.

Each device is switched on separately. Signing out stops the notices on that device, also without internet, and removes those still shown.

## Rules
- From 22:00 to 07:00 (India) new tasks and overdue notices wait until 07:00. Reminders before a deadline and feedback are sent at once.
- Someone who heard about a task less than the reminder hours before its deadline is reminded only in the last hour, not together with the announcement.
- Marks are never in the text on the device, because it can show on a locked screen.
- A notice that was already read, or whose task was sent in meanwhile, is not sent. Nothing is sent later than 24 hours.
- Failed deliveries are tried again after 1, 5, 15 and 60 minutes. Devices that no longer exist are removed.

## Server
- Nothing to set up: the key pair is created on first use and kept in `push_keys`. Do not empty that table; devices then stop getting notices until their owner opens the app again.
- Migration 007 adds three tables and the column `notifications.push_due`. Older notices are not sent.
- The existing cron jobs `process-email-queue.js` and `send-daily-task-emails.js` also send these notices while the website sleeps, within about five minutes.
- Delivery uses the push service of the browser (Google, Apple, Mozilla, Microsoft). The content is encrypted for the device.

## Tests
`npm test` covers the rules. `npm run test:e2e:push` uses two real browser profiles and the real push service; the start of the file lists what it needs. Real phones were not tested.
