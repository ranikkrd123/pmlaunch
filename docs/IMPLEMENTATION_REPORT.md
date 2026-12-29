# Implementation report

> First delivery. The current state is in [IMPLEMENTATION_EVIDENCE_REPORT.md](IMPLEMENTATION_EVIDENCE_REPORT.md). Correction: at this point only 8 of the 90 days had a task, and the outline did not yet follow the nine phases of the approved PDF.

Date: 29 December 2026. All seven phases of the brief are implemented.

## Verification
| Check | Result |
|---|---|
| API and workflow tests on MySQL 8.4 | 53 of 53 passed |
| Same tests on MariaDB 10.4 (XAMPP) | 53 of 53 passed |
| S3 storage tests against SeaweedFS, an S3-compatible server | 3 of 3 passed |
| 25 acceptance steps in Edge, student on a phone-sized screen | Passed |
| Every page at 1360 px (admin) and 390 px (both roles) | No errors, no sideways scrolling |
| `npm audit` of production packages | 0 known vulnerabilities |

## By phase
1. **Foundation and authentication:** login, logout, two roles, rotating refresh tokens with reuse detection, session revocation, rate limits, migrations.
2. **Users and training:** user management, programs, phases, days, tasks, questions, criteria, reordering, duplication, publishing, scheduling, manual assignment.
3. **Student portal:** dashboard, calendar, programs, tasks, automatic draft saving.
4. **Video submission:** resumable multi-part upload with progress, cancel and retry; content checks for MP4, MOV, M4V and WebM; private storage; numbered submissions.
5. **Review:** playback, marks per criterion, feedback, approval, revision, comparison of attempts, versioned mark changes with audit.
6. **Analytics:** dashboards and charts from database records, notifications, six reports as CSV and PDF.
7. **Hardening:** access tests for every admin endpoint, upload and link security tests, deployment and backup guide.

## Known gaps
- **Not tested on real phones.** Phone checks used an emulated screen in Edge with small sample clips. Try one real recording from the student's phone.
- **iPhone HEVC videos** are accepted and stored, but some browsers cannot play them; the player says so. There is no conversion on the server. On the iPhone, *Settings > Camera > Formats > Most Compatible* avoids the problem.
- **S3** was tested with SeaweedFS, not with AWS or Cloudflare R2.
- **PDF reports** showed Hindi as `?`. Fixed since.
- **No load test.** Analytics are calculated from all matching rows on each request, which suits tens of students.
- **One API process only**, see the deployment guide.
- **Pick lists** show the first 100 students and tasks.
- No e-mail, so a forgotten password is reset by the admin, and the admin's own with `npm run db:admin`.

Left out on purpose, as the brief asks: multiple trainers, AI and speech analysis, attendance, certificates, batches, e-mail and WhatsApp.
