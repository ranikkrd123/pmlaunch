# Gemini AI: tests

30 December 2026, on one Windows computer with Node 24. Nothing was tested on the live site.

**No test used a working key, so nothing is known about real transcripts, corrections or voices.** No key was set. A small stand-in on the same computer answered like Google's service, with prepared answers. The microphone was the test sound of the browser. "Pass" below therefore means: our app does the right thing with such answers. It says nothing about how well Gemini hears, corrects or speaks.

## Results

| Run | Result |
|---|---|
| All server tests on MariaDB 10.4 | 145 passed, 3 skipped ([output](evidence/test-output/ai-api-mariadb-10.4.txt)) |
| The same on MySQL 8.4 | 145 passed, 3 skipped ([output](evidence/test-output/ai-api-mysql-8.4.txt)) |
| AI in Microsoft Edge, computer and phone size | 10 of 10 parts ([output](evidence/test-output/ai-browser.txt)) |
| Older browser suites on the new code | Phase 4, 25 daily work steps, 20 scenarios of the 90-day program, email, installable app, push notifications: all passed, three of them after a repeat, see below |
| Migration 009 up and back on MySQL 8.4 with data | Rows of all other tables identical |

The 3 skipped tests need an S3 storage server. The AI tests are `server/tests/ai.test.js` (26 tests) and `server/tests/e2e/ai.mjs`.

## Against Google's real servers, without a valid key

| Point | Result |
|---|---|
| Our addresses for models, files, answers and voice reach Google | pass |
| Google refuses a wrong key; the app recognises it for all four and shows a safe text | pass |
| Field names of the video and report requests are in Google's [public description](https://generativelanguage.googleapis.com/$discovery/rest?version=v1beta) of 23 December 2026 | pass |

Everything else with the real Gemini is **not run**: transcript, missing answer, corrections, three levels, interrupting, delay, session report, usage, cost. The test for it is ready: `npm run ai:check`. It refuses to run without a key and against anything but Google. Its own mechanics were tried with the stand-in, which does not count as a result.

## Age check

| Point | Result |
|---|---|
| Without a check, every AI address refuses and nothing is sent to Google | pass, server and Edge |
| 18th birthday: closed the day before, open on the day; 29 February | pass |
| A tick without a date, a future date, a student entering it | refused |
| Under 18: refused, date not stored, earlier entry removed | pass, server and Edge |
| Access removed: waiting work stops, a running conversation ends | pass |

## Deletion after 90 days

| Point | Result |
|---|---|
| One second early nothing goes, at the end everything of AI goes | pass |
| Another student's content that ends a day later stays | pass |
| All rows of all other tables identical; video identical byte by byte; marks and approval unchanged | pass |
| Works with AI off and with broken mail | pass |
| Copies at Google deleted after success, failure, failed delete and crash | pass with the stand-in |
| Migration 010 back and up on MySQL 8.4 with data | pass: 2,481 rows in 34 other tables and 147 AI rows identical; every analysis has an expiry date again |

## Video feedback

| Point | Result |
|---|---|
| 1. English video | pass with prepared answer |
| 2. Hindi and English mixed | pass with prepared answer |
| 3. Transcript with times | pass |
| 4. Corrections | pass; invented ones are removed |
| 5. Feedback knows the task | pass: the task is sent, points are shown |
| 6. Weak areas | pass |
| 7. Advice and exercises | pass |
| 8. Unsupported file | pass: refused by the upload, never sent |
| 9. Poor sound | pass: marked unclear, no judgement |
| 10. Silence | pass: no transcript, no judgement |
| 11. Timeout | pass: tried again later |
| 12. Quota reached | pass: tried again later |
| 13. New version | pass: own feedback, old one stays |
| 14. Same version twice | pass: analysed once |
| 15. Other students | pass: refused |

## Speaking coach

| Point | Result |
|---|---|
| 1. Start a conversation | pass |
| 2. Microphone allowed and blocked | pass in Edge |
| 3. Student's voice reaches the service | pass with a test sound |
| 4. Voice of the coach is played | pass with a test sound |
| 5. Several exchanges | pass with prepared answers |
| 6. Interrupting | pass |
| 7. Live transcript | pass with prepared text |
| 8. End and report | pass |
| 9. Levels | pass: each level has its own instructions. The behaviour of the real model is not tested |
| 10. Only English | Instructions and voice setting tested. **The behaviour of the real model is not tested** |
| 11. History | pass |
| 12. Daily and time limits | pass |
| 13. Administrator sees usage | pass |
| 14. Connection lost | pass on both sides |
| 15. Reload during a conversation | pass |

## Older functions

Sign-in, daily tasks, uploads, submissions, evaluation, revisions, progress and notifications are part of the older suites above. A separate test checks that AI never changes marks or status.

## Runs that failed first

- **90-day program:** twice the server needed longer than the 10 seconds allowed by the test, while other suites ran on the same computer. Restarts took about 5 seconds when measured, and the suite then passed. The test now waits up to 30 seconds.
- **Push notifications:** the first run got no connection to the notification service of Edge within 20 seconds. The second stopped at the button **Start new attempt**, which did not come back after the page refreshed. The cause of the second is not known. The next four runs passed all 20 checks. After the last check the script did not close its browsers by itself and was stopped by its time limit; this concerns the test script, not the app.

- **After the age check and deletion were added:** the installable app suite failed once, because the browser did not start the background script of the app within 10 seconds. The push suite failed once, because Edge got no connection to its notification service within 20 seconds. Both ran while other suites were busy on the same computer, which is the likely but not proven cause. The background script was not changed by the AI work. Repeated on the same code, the app suite and the push suite each passed twice.

## Found and fixed

- The coach could greet before the browser was listening, and twice when the greeting came during connecting.
- Ending a conversation could store two usage rows and the wrong reason.
- MySQL 8 returned the ratings in another order.
- The same advice was shown twice on the overview.
- The review list of Phase 4 ignored its page size.

## Not tested

- Real Gemini: hearing, corrections, voice, delay, tokens. Run `npm run ai:check` with a key, then try a real video and a real conversation
- Hostinger, especially whether the coach's voice arrives without delay
- A real phone, Safari, Firefox and Chrome
- Many students at the same time
