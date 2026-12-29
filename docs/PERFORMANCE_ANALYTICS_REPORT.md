# Performance analytics, review page and weekly reports

Last checked: 29 December 2026. Status: built and tested locally, not deployed.

All figures are calculated from stored assignments, submissions and evaluations at the moment the page opens. There are no example values: without data a page shows a dash or an empty chart.

## Which marks count

Only approved work counts for averages (total, by week, by phase, in weekly reports and in the final score). Marks of an attempt that was sent back for revision stay visible with that attempt and in the "Score by submission" chart, but do not change an average.

## Student progress page

- Per program: assigned, available, approved, in progress, submitted, under review, revision required, overdue and locked days, and completion in percent (approved days of all days)
- Average, best and lowest score, on-time rate
- Streak: days in a row with at least one submission, from the stored sending times. Today does not break the streak while the day is still running. With a Monday to Friday program the weekend is skipped.
- The last five feedbacks
- Charts: daily activity, score by submission, average by week, average by phase. Each has a table view.

The administrator sees the same figures on the page of the student. The training figures do not include the final assessment, which has its own page.

## Administrator dashboard

| Figure | Meaning |
|---|---|
| Total and active students | Accounts with the role student |
| Finished the program | Every training day of a program is approved |
| Students at risk | See below |
| Opened today | Training tasks that became available today, Indian time |
| Videos awaiting review, overdue | Open work |
| Average score | Approved training work |
| Activity by week | Work sent in and approved in the last 8 weeks, final assessment included |
| Storage used | Size of all stored files; with a percentage if the space is set under Email > Schedule |
| Failed emails | Emails that failed after all tries |

A student is at risk with one or more of these reasons, which are shown with the name: 3 or more overdue tasks; an average below 60% with at least 3 approved tasks; no submission for 4 days while work is open. Paused and inactive students are left out. The limits are fixed in the code (`RISK` in `analytics.js`).

## Review page

Tabs: To review (longest wait first), Revision required, Overdue, Approved, All attempts. Filters: student, program, phase, day, sending date. The video or text can be opened as a preview without starting the review.

The page of one submission shows all attempts, allows a comparison, and has an audit history of everything that happened to it. "Review next" opens the submission that waited longest.

A finished evaluation cannot be overwritten. A correction needs a reason and creates a new version; the earlier version stays. A new attempt never replaces an earlier one.

## Weekly reports

One report per student, program and full week (Monday to Sunday, Indian time). It is made by the weekly job on Monday, stored once, and then not changed any more.

It contains: tasks that opened, were sent in and were approved in the week; average marks of the approved work; areas to improve and trainer feedback from the evaluations of that week; and recommended practice.

"Tasks pending", "overdue" and the state of each task show the situation when the report was made, normally Monday morning.

Recommended practice comes from fixed rules, not from artificial intelligence: the trainer's instructions for the next attempt, open revisions, overdue work, and the evaluation criteria with an average below 75% in that week.

Students see their own reports, the administrator sees all. Both can download PDF and CSV. Hindi text was checked by eye in a PDF and is written correctly. Downloads by the administrator are recorded in the activity log.

## Main files

`server/src/services/analytics.js`, `submissionViews.js`, `weeklyReports.js`, `pdf.js`; `client/src/pages/admin/Dashboard.jsx`, `Submissions.jsx`, `Review.jsx`; `client/src/pages/WeeklyReports.jsx`, `client/src/components/work.jsx`.
