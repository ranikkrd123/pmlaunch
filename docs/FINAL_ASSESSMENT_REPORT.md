# Final assessment

Last checked: 29 December 2026. Status: built and tested locally, not deployed.

## What it is

Eight parts after the training days. They do not change the 90 days: the assessment is stored separately and is not counted as a day.

| Part | Type |
|---|---|
| IT Fundamentals Assessment | Written answers |
| Project Management Theory Assessment | Written answers |
| Documentation Practical | Files |
| Jira and Excel Practical | Files |
| Agile and Scrum Questions | Written answers |
| Real Project Case Study | Files, with a video |
| Client Meeting Simulation | Video |
| Final Interview Simulation | Video |

The text and questions are a first version. The trainer should read and adapt them before students use them.

## Setting it up

The assessment is not added automatically.

1. Open Programs, choose the program, then **Final assessment**.
2. Choose **Add the final assessment**.
3. Check each part (click its name) and its passing criteria.
4. Check the rules for the certificate and save them.

| Rule | Default |
|---|---|
| The assessment opens | When all training days are approved (other choice: when the last day is open) |
| Passing marks of each part | 60 of 100 |
| Mandatory | All eight parts |
| Lowest assessment average | 60% |
| Lowest training average | 0 = not checked |
| Share of the assessment in the final score | 50% |

Only the Super Admin can change these. Each change is in the activity log.

## How a student passes

- Reaching Day 90 passes nobody. The parts only open.
- Each part is sent in, reviewed, sent back for revision and versioned exactly like a daily task.
- The server refuses the approval of a part below its passing marks. It can only be sent back for revision.
- If the passing marks are raised later, an approval below the new value no longer counts as passed.
- Parts have no deadline.

## Conditions for completion

All must be met at the same time: all training days approved; all mandatory parts passed; nothing waiting for review; no open revision; the averages of the rules reached. The student and the administrator see the same list with the current state of each point.

When the last condition is met, the administrators get one notice. The certificate still needs their approval (see `CERTIFICATE_SYSTEM_REPORT.md`).

## Main files

`server/src/db/finalAssessment.js` (content), `server/src/services/assessment.js` (rules), `client/src/pages/admin/Completion.jsx`, `client/src/pages/student/FinalAssessment.jsx`.
