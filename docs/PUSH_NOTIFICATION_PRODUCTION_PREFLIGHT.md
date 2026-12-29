# Push notifications: production preflight

29 December 2026. For the owner of pmlaunch.in, to decide about the release. Nothing was committed, merged, pushed, deployed or migrated in production.

**Result: no blocking problem in the push feature.** One FAIL is an older fault in the live code (section 9, item 1). Items that need a real phone, the live site or a restore on Hostinger are NOT VERIFIED.

Names of the hosting account and database user are masked as `USER`, because this repository is public.

## 1. Git and source code

| Check | Result | Evidence |
|---|---|---|
| Branch `main`, equal to GitHub, nothing staged | PASS | `HEAD` = `origin/main` = `7c17d59` |
| Changed files identified | PASS | 21 changed (+247, -28), 8 new, plus this report |
| One migration file | PASS | `server/src/db/migrations/007_push_notifications.js` |
| Three new tables, one new column | PASS | `push_keys`, `push_subscriptions`, `push_deliveries`; `notifications.push_due` (with one index) |
| No secrets, keys, `.env`, database files or videos | PASS | The values of the local secrets do not occur in the changes; no such file types. The VAPID private key is made by the server on first use and is only in its database |
| No unrelated design changes | PASS, with two remarks | See below |
| Known weaknesses in packages | PASS | `npm audit`: 0. One new package, `web-push` 4 |

Remarks on design: the admin dashboard now also shows the existing "install the app" card, because iPhones need the installed app for notifications. On phones the close button of that card moved beside its text; this also applies to the students' card.

| Area | Files |
|---|---|
| Server, new | `services/push.js`, `migrations/007_push_notifications.js` |
| Server, changed | `models/index.js`, `routes/notifications.js`, `routes/schemas.js`, `services/`: `notifications`, `schedule`, `submissions`, `evaluations`, `auth`, `email/jobs`; `jobs.js`, `server.js`, `package.json`, `package-lock.json` |
| Website, new | `components/push.jsx`, `lib/push.js`, `public/icons/badge-96.png` |
| Website, changed | `public/sw.js`, `components/Layout.jsx`, `lib/pwa.js`, `lib/auth.jsx`, `pages/Notifications.jsx`, `pages/admin/Dashboard.jsx`, `styles.css` |
| Tests | `push.test.js`, `e2e/push.mjs` (new), `content.test.js` |
| Documents | `PUSH_NOTIFICATIONS.md`, this report |

## 2. Corrected during this preflight
1. A device of a **deleted student** could stop delivery for everybody.
2. **Signing out without internet** left the phone connected. It now disconnects itself and also hides notices still on the screen.
3. **Marks** were in the text on the device. They are now only inside the app.
4. A task announced in the evening rang twice, as "new" and as "pending". The bell on the live site does this today.

## 3. Notification security

| Check | Result | How |
|---|---|---|
| Subscribing needs a sign-in (401 without) | PASS | Server test |
| A device belongs to the signed-in user and session; the browser cannot choose the user | PASS | Server test, database rows in the Edge test |
| Each device is separate; several devices per user, at most 10 | PASS | Server test |
| Another user cannot remove or test someone's device | PASS | Server test |
| Signing out removes the device on the server and in the browser | PASS | Edge and database |
| Signing out without internet | PASS | Edge |
| Shared phone: the student signs out, the admin signs in, only the admin's notices arrive | PASS | Edge and database |
| Ended session, inactive or deleted account gets nothing | PASS for accounts (server test); ended session by code review | |
| Devices refused by the push service (404, 410) are removed | PASS | Server test |
| A notification link gives no rights: other student 404, student on admin data 403 | PASS | Server test; admin link also in Edge |
| Links open only this website | PASS | Code review |
| The server sends only to Google, Mozilla, Apple and Microsoft push services | PASS | Server test with false addresses |
| No email address, marks, feedback text or device address in messages or logs | PASS | Code review; marks and device address also by test |
| Student and admin roles tested separately | PASS | Two Edge profiles |

What a locked screen can show: task titles and, for admins, the student's name.

## 4. Cron and duplicates

Live, read from Hostinger. Each command is `/opt/alt/alt-nodejs22/root/bin/node --env-file=/home/USER/domains/pmlaunch.in/hbuilds/config/.env /home/USER/domains/pmlaunch.in/hbuilds/current/nodejs/scripts/cron/` followed by:

| Script | Schedule (UTC) | Last live output | Result |
|---|---|---|---|
| `process-email-queue.js` | `*/5 * * * *` | 12:20:04, status ok | PASS |
| `send-daily-task-emails.js` | `2-59/5 * * * *` | 12:32:03, status ok | PASS |
| `send-deadline-reminders.js` | `10 * * * *` | 12:10:06, status ok | PASS |
| `send-weekly-progress-reports.js` | `30 2 * * 1` | None: not due yet | NOT VERIFIED |
| `verify-email-system.js` | `0 1 * * *` | None: not due yet | NOT VERIFIED |

The live jobs run the current version, so they do not send push messages yet. The commands stay the same.

With the new code, on a local copy with the real cron scripts. Each script was started twice at the same moment and once more:

```
send-daily-task-emails.js  12:28:16.930Z {"status":"skipped"}
send-daily-task-emails.js  12:28:17.623Z {"status":"ok","summary":{"queued":1,"push":{"sent":1}, ...}}
send-daily-task-emails.js  12:28:18.447Z {"status":"ok","summary":{"queued":0,"push":{}, ...}}
send-deadline-reminders.js 12:28:19.383Z {"status":"skipped"}
send-deadline-reminders.js 12:28:20.042Z {"status":"ok","summary":{"queued":1,"push":{"sent":1}, ...}}
send-deadline-reminders.js 12:28:20.817Z {"status":"ok","summary":{"queued":0,"push":{}, ...}}
send-deadline-reminders.js 12:28:22.498Z {"status":"ok","summary":{"queued":0,"push":{"sent":2}, ...}}   (after the deadline: student and admin)

notifications: id 11 user 2 task_assigned  assigned:2:1798633695000
               id 12 user 2 deadline       due:2:1798550898000
               id 14 user 2 task_pending   pending:2:1798547240000
events with more than one notice: []      messages still waiting: 0
```

| Check | Result |
|---|---|
| New task, reminder before and after the deadline, submission, approval, revision, admin new submission and resubmission | PASS |
| No duplicates when cron runs several times or at once | PASS |
| Three senders at once, 20 notices: 20 sent, none twice | PASS |
| Retry after a temporary failure | PASS |
| Quiet hours 22:00 to 07:00, Asia/Kolkata | PASS |

Retry and quiet hours used a stand-in push service and a set clock (times in India):

```
12:00:00 service answers 503  waiting: attempts 1, next 12:01:00
12:01:00 503                  waiting: attempts 2, next 12:06:00
12:06:00 503                  waiting: attempts 3, next 12:21:00
12:21:00 sent                 waiting: none
22:30:05 deadline reminder sent; new task waiting until 30/12/2026 07:00:00
06:59:59 nothing sent
07:00:00 sent
```
After five failed attempts a message is given up; the bell in the app still has it. Quiet hours cover new-task and overdue notices. Reminders before a deadline and feedback are sent at once, also at night.

## 5. Browser tests
Real Microsoft Edge on Windows, two profiles (student in phone size, admin), the real Microsoft push service, a local server.

| Notification or action | Edge | Server tests |
|---|---|---|
| Student and admin subscription, off and on | PASS | PASS |
| Test notification | PASS | PASS |
| New submission, submission received | PASS | PASS |
| Resubmission | PASS | PASS |
| Revision required | PASS | PASS |
| Approval | PASS | PASS |
| New daily task | PASS | PASS |
| Reminder before the deadline, notice after it, overdue for the admin | PASS | PASS |
| Destination of a tap: submission, resubmission, revision, approval, new task | PASS | not applicable |
| Destination of a tap: reminder, overdue | NOT VERIFIED | not applicable |
| Sign out and removal of the device | PASS | PASS |
| "Feedback updated" (corrected marks) arriving | NOT VERIFIED; only tested that it stays away after signing out | NOT VERIFIED |
| Program assigned, paused, continued | NOT VERIFIED | NOT VERIFIED as push; same delivery path |

Two limits of the method: taps were triggered by script inside the browser, not by a hand on the Windows notification, and permission was granted in advance, so the permission question was not seen.

Server tests: 106 of 106 pass on MariaDB 10.4; 105 of 106 on 12.3.4, the version of the live server (section 9, item 1). 3 more tests are for S3 storage and are skipped. The existing PWA test passes.

## 6. Backup

| Check | Result | Evidence |
|---|---|---|
| Hostinger backup made | PASS | Requested 12:20:17 UTC (17:50 India), completed 12:32:36 UTC |
| Database file exists, not empty | PASS | `USER_pmlaunch_db.20261229122017.sql.gz`, 340,437 bytes |
| Files of the account | PASS | `USER.20261229122017.tar.gz`, 22,575,624,076 bytes |
| Location | PASS | hPanel > Files > Backups. Archive `c5ca4b928ba5aa6c11862087fea29698`, database snapshot `2eb3d476`, files snapshot `7cfd53cc` |
| Earlier backups kept | PASS | All 602 earlier database backups are still listed |
| The backup can be restored | NOT VERIFIED | Restoring on Hostinger overwrites the live database, so it was not tried |

- **This is the only backup of the PMLaunch database.** The site is from today, so no earlier one contains it.
- It holds the data as of 17:50 India time. Hostinger allows one manual backup in 24 hours. If the release is later, first export the database in phpMyAdmin (Export > Quick > SQL) or use the automatic backup made at about 05:37 India time.

**Restore:** hPanel > Files > Backups > database backups > 29 December 2026 > `USER_pmlaunch_db` > Restore. Everything written after the backup is lost. Restore only the database; the files backup covers all websites of the account. Then open the website and sign in.

## 7. Migration review
Tested on MariaDB 12.3.4, the version that the live server reports, with a database made by the live code.

| Check | Result | Evidence |
|---|---|---|
| Works on the production version | PASS | Applied in about one second; a second run does nothing |
| Indexes and constraints | PASS | Compared in the finished schema: unique device, unique notice per device, automatic removal with user, session or notice |
| Deletes or changes no data | PASS | Only three `CREATE TABLE` and one `ADD COLUMN`; all rows identical before and after (SHA-256) |
| Bell notices kept, old ones not sent to phones | PASS | Same list; 0 marked for sending |
| Users without push continue to work | PASS | Student and admin sign-in and bell |
| Live code works on the new database | PASS | Sign-in, bell and cron script |
| Rollback | PASS | Schema and rows identical to before |
| Restoring a dump | PASS, local only | Schema and rows identical |
| On the production database itself | NOT VERIFIED | Not run, as ordered |

The app applies the migration by itself when the new version starts. A push to `main` therefore also changes the database.

## 8. Rollback
1. **Return to the old version:** `git revert` the release commit and push. The database can stay as it is; the old version works with it and sends nothing to phones.
2. **Only if the database must go back too,** after step 1 is live, in phpMyAdmin:
   ```sql
   DROP TABLE push_deliveries; DROP TABLE push_subscriptions; DROP TABLE push_keys;
   ALTER TABLE notifications DROP KEY ix_notifications_push, DROP COLUMN push_due;
   DELETE FROM schema_migrations WHERE name = '007_push_notifications';
   ```
   Users must then switch notifications on again after a new release.
3. **If the migration stops halfway,** the new version does not start. Do step 1, then those lines of step 2 whose table or column exists.
4. **If data is damaged:** restore the backup, section 6.

## 9. Findings and limits
1. **FAIL, already in the live version, not caused by push:** if two administrators decide on the same submission at the same moment, one decision is saved and the other person gets a general error instead of "already evaluated". No data is damaged. Cause: stricter locking in the live MariaDB version. Not changed here.
2. **NOT VERIFIED:** real Android phone and iPhone, Firefox and Safari. Chrome only connected in a trial, it did not run the full test.
3. **NOT VERIFIED:** sending from the Hostinger server to the push services. Check with "Send a test" right after the release.
4. iPhones need iOS 16.4 and the installed app.
5. If a session runs out after 7 days without use, notices continue until someone signs out, or signs in as another person. This keeps reminders going for absent students. On shared phones, people must sign out.
6. While the site sleeps, daily and deadline notices wait for the next cron run: up to 5 minutes for new tasks, up to 1 hour for some email reminders.
7. If a student hears about a task less than 2 hours before its deadline, there is no reminder before it.

## 10. After an approved release
1. Confirm the start in the Hostinger log: `Applied: 007_push_notifications`.
2. Sign in as admin and as student, turn notifications on, send a test on a real phone.
3. Submit one task as a test student and watch the admin's phone.
4. Check the output of the cron jobs: the summary must contain `"push"`.
