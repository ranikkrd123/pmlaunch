# Phase 4: what was built

29 December 2026. Everything below is built and tested on a local computer. **Nothing is deployed.** The live site and its database are unchanged.

| Module | State | Details |
|---|---|---|
| 1 Notification center | Done | [Notifications](NOTIFICATION_SYSTEM_REPORT.md) |
| 2 Reminders | Done | [Notifications](NOTIFICATION_SYSTEM_REPORT.md) |
| 3 Student analytics | Done | [Analytics](PERFORMANCE_ANALYTICS_REPORT.md) |
| 4 Review page | Done | [Analytics](PERFORMANCE_ANALYTICS_REPORT.md) |
| 5 Weekly reports | Done | [Analytics](PERFORMANCE_ANALYTICS_REPORT.md) |
| 6 Final assessment | Done; the content needs a check by the trainer | [Final assessment](FINAL_ASSESSMENT_REPORT.md) |
| 7 Certificate | Done; the name is printed, there is no picture of a signature | [Certificates](CERTIFICATE_SYSTEM_REPORT.md) |
| 8 Admin dashboard | Done | [Analytics](PERFORMANCE_ANALYTICS_REPORT.md) |
| 9 Security and reliability | Done | Below |
| 10 Tests | Done, with the limits named there | [Tests](PHASE_4_TEST_REPORT.md) |

## Database

One migration, `008_final_assessment_reports_certificates`. It only adds:

- two tables: `weekly_reports`, `certificates`
- `training_days.kind`; `training_days.phase_id` may be empty for the assessment
- `tasks.assessment_key`, `tasks.is_mandatory`
- `email_preferences.choices`

The final assessment uses the existing tables for tasks, questions, criteria, assignments, submissions, files and evaluations. The rules are in the existing settings table.

It needs `007_push_notifications` before it, which belongs to the separate push notification work.

The way back was tested. Without a final assessment the rollback works and all existing rows stay identical. As soon as a program has a final assessment, the rollback stops without changing anything, so that no student work can be lost.

## What did not change

The 90-day curriculum, the automatic assignment, the opening of days, existing accounts, submissions, videos, marks and the technology. One small package was added: `qrcode-generator` for the QR code (MIT license, no further packages).

## Security

- Every page of the administrator answers students with 403; reports and certificates of another student answer with 404.
- The public check shows no contact data, marks or account numbers, and is limited in speed.
- Issuing and withdrawing certificates, changes of rules, exports by the administrator and changed notification choices are in the activity log.
- CSV cells that would run as a formula in Excel are made harmless.
- Evaluations and attempts are never overwritten.

## Changes in older parts

- An open revision no longer lowers the average of a student. Averages now use approved work only. **Averages of some students will look different after the update.**
- Admin > Submissions opens with the work that waits for a review. All attempts are in the last tab.
- The filters for phase and day appear at once when only one program exists.
- Assigning a program: the button now waits until the program list is loaded. Before, a very quick click gave an error.

## Before it goes live

1. Decide about the push notification work, because Phase 4 is built on top of it.
2. Back up the live database and the uploads.
3. Check that `LOCAL_STORAGE_PATH` is a full path outside the build folder and that `APP_URL` is the public address.
4. Deploy. The migrations run by themselves.
5. Add the final assessment with the button on the program page, after reading its content.
6. Set the name under the certificate.

The five cron jobs stay the same. The weekly job now also creates the stored reports.

## Known limits

- The dashboard calculates from all assignments on each visit. This was not measured with hundreds of students.
- The limits for "students at risk" can only be changed in the code.
- Weekly reports exist only from the first weekly job after the update; earlier weeks are not made afterwards.
