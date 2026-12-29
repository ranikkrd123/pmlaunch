# Known gaps and risks

## Check before relying on the app

| Gap | Risk | What to do |
|---|---|---|
| **Not tested on a real phone** | A phone may record a format or size that behaves differently | Follow [PHONE_TEST_STEPS.md](PHONE_TEST_STEPS.md) before the first real day |
| **iPhone HEVC videos** are stored but may not play in every browser | The trainer cannot watch the video. The player shows a message | On the iPhone: Settings > Camera > Formats > Most Compatible |
| **The app runs only while the computer is on** | The student cannot open it. No day is lost: days are due by date and appear after the next start | Start it after each reboot, see README |
| **Backups are not automatic** | A disk failure loses everything. The backup alert works only if a backup command reports to it | Copy database and `server/storage` regularly: [BACKUP_AND_RESTORE.md](BACKUP_AND_RESTORE.md) |
| **Lesson texts were written for this project.** The PDF gives topics, not lessons | An example or a Hindi sentence may not suit the student | The trainer reads [CURRICULUM_90_DAYS.md](CURRICULUM_90_DAYS.md), at least one week ahead |

## Behaviour to know

- **Editing a task** changes what every student sees for that day, except finished evaluations and answers.
- **Pausing** keeps already open days usable. Only new days wait.
- **Late work** is accepted and marked as late.
- **Marks below the pass mark** do not block approval. The admin gets a warning.
- **No final "reject".** The negative decision is "Revision required".
- **An older API call** (`PUT /admin/users/:id/enrollments`) can still enroll a student in an incomplete program. The screens only use the complete assignment.
- **A draft video** replaced before it is submitted is deleted. Submitted videos never are.

## Technical limits

- S3 was tested with SeaweedFS, not with AWS or Cloudflare R2. The running app stores files locally.
- One server process only; the rate limits and the notice scheduler live inside it.
- No load test. Figures are calculated from all rows on each request, which suits tens of students.
- XAMPP's MariaDB 10.4 is no longer maintained by its makers. Use MySQL 8 in production.
- Without HTTPS, passwords cross the local Wi-Fi unencrypted. Use only a trusted home network. Do not open the port on the router.
- PDF reports print English and Hindi. Other Indian scripts print `?`; use CSV.
- An accepted email is not proof of inbox delivery, and Gmail and Outlook were not tested: [EMAIL_DELIVERY_TEST_REPORT.md](EMAIL_DELIVERY_TEST_REPORT.md).
- On Hostinger, email and overdue marking need the cron jobs from [CRON_EMAIL_SCHEDULING.md](CRON_EMAIL_SCHEDULING.md).
- Undoing migration 006 removes the email history, email choices and open password links.
- Drop-down lists show the first 100 students and tasks.
- Undoing migration 005 removes the pause history and the new lesson fields.

## Left out on purpose

Several trainers, AI and speech analysis, attendance, certificates, batches and WhatsApp.
