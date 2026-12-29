# How the 90-day assignment works

1. **Assign.** Users > the student > **Assign Complete 90-Day Program**. Choose the start date (today is filled in). The server first checks that all 90 days have complete, published content and refuses if not.
2. **All rows at once.** One database transaction creates the plan and 90 rows, each with its opening and due time. Either everything is saved or nothing. A second click finds the existing plan and changes nothing.
3. **One day per date.** Day 1 opens on the start date, Day 2 on the next, always at 00:00 Asia/Kolkata unless another time is set. The due time is 23:59 on the same day by default.
4. **Unlocking needs no job.** On every request the server compares the opening time with its own clock. If the computer was off, the right days are open as soon as it starts. The phone's clock has no effect.
5. **Locked means locked.** The student sees that a day exists and when it opens. Its content, start, upload and submit are all refused by the server.
6. **Completed means approved.** Submitting a video does not raise the percentage. Only the admin's approval does.

A small routine runs every minute. It only sends "new task" and deadline notices and marks overdue work.

## Pause and resume
- **Pause:** days that are not open yet are held. Open days, submissions and marks stay. Deadlines and reminders stop, and nothing sent during the pause is late.
- **Resume:** the next locked day opens on the resume date and the rest follow, one per date. Deadlines of days that were open move by the time lost.

Example from the test: paused on 30 December, resumed on 3 January. Day 3 opens on 3 January.

## Changing dates
- **One day:** *Change dates* on the schedule page. That day keeps its date when the plan moves. *Undo* returns it to the plan.
- **The whole plan:** *Change schedule* (start date, time, every day or Monday to Friday). Days already started keep their work.

## What prevents duplicates
`UNIQUE (user_id, program_id)` on the plan, `UNIQUE (user_id, task_id)` on the days, `UNIQUE (user_id, dedupe_key)` on notices, and row locks while a plan is changed.

## Audit
`program.assigned`, `program.paused`, `program.resumed`, `program.schedule_changed` and `assignment.rescheduled` are recorded with the person and the time; date changes also with the old and new values. See Activity logs.

Code: `server/src/services/programs.js`, `schedule.js`, `server/src/utils/dates.js`.
