# Gemini AI: what was built

30 December 2026. Everything is on the local branch `gemini-ai`. Nothing was pushed, deployed or changed in the live database.

**The real Gemini service has not been used yet, because no key was set.** All tests ran against a stand-in for Google. So it is not known how good transcripts, feedback and the real voice conversation are.

## Built and tested with the stand-in

- **Video feedback:** starts after a submission, with transcript, corrections, ratings, task check, strengths, weak areas, exercises and a corrected answer. Each version keeps its own feedback.
- **Speaking coach:** voice in both directions, interrupting, live transcript, mute, voice only, timer, topics by training day, three levels, report after the talk.
- **Student pages:** AI overview, history, feedback, coach, session report, and a card on the dashboard.
- **Administration:** switches per function and per program, limits, connection check, usage per student, all feedback and conversations, failures with retry, advice, and AI feedback next to the official marks.
- **Limits and usage:** enforced and counted by the server.

## Partly done

| Point | What is missing |
|---|---|
| Real voice conversation | Built, but never held with the real Gemini or a real person |
| Quality of transcripts in English and Hindi | Can only be judged with real videos |
| Pronunciation in the conversation report | Not judged, because the sound is not stored. Video feedback does rate it |
| Deleting transcripts | No automatic deletion and no button; a period must be decided |
| Cost | Tokens are shown, but no money |

## Not done

- Live site, Hostinger and live database: not touched
- Test on a real phone

## Limits of the service

- Gemini can mishear and can be wrong. The checks remove some invented corrections, not all errors.
- The voice model closes connections from time to time. The app reconnects, with a short pause.
- Google limits the number of calls per project, more strictly without billing.
- Video feedback takes one video at a time. With many submissions at once, students wait longer.
- Google's terms do not allow use for people under 18.

## Steps to try it

1. Make a new key in a Google project with billing.
2. Put it in `server/.env` as `GEMINI_API_KEY`. Do not send it by chat or email.
3. Run `npm run ai:check` in `server`.
4. Back up the local database and run `npm run db:migrate`.
5. Start the app, open **AI management**, press **Check connection** and switch on one function.
6. Submit a short video and hold a conversation with a test student.

## Before it goes live

1. Decide the points in [Security and privacy](AI_SECURITY_AND_PRIVACY.md).
2. Decide about Phase 4. This work is built on top of it, so both go live together.
3. Back up the live database and the uploads. The migration runs by itself with the deployment.
4. Set the variables in hPanel.
5. Check on Hostinger that the coach's voice arrives without delay and that the app runs as one process. See [How it is built](GEMINI_AI_ARCHITECTURE.md).
6. Start with a small group.

## Found on the way

The review list of Phase 4 ignored its page size and always returned all rows. This is corrected in both branches and has a test.

## Screens

Made with test data and the stand-in for Google.

| Screen | Picture |
|---|---|
| Student AI overview | [1](evidence/screenshots/gemini-ai/1-student-ai-dashboard.png) |
| Video feedback | [2](evidence/screenshots/gemini-ai/2-video-analysis.png) |
| Transcript and corrections | [3a](evidence/screenshots/gemini-ai/3a-transcript.png), [3b](evidence/screenshots/gemini-ai/3b-corrections.png) |
| Weak areas | [4](evidence/screenshots/gemini-ai/4-weakness-report.png) |
| Coach | [5](evidence/screenshots/gemini-ai/5-coach.png) |
| Conversation, **simulated** | [6](evidence/screenshots/gemini-ai/6-conversation.png), [phone size](evidence/screenshots/gemini-ai/6b-conversation-phone.png) |
| Session report | [7](evidence/screenshots/gemini-ai/7-session-report.png) |
| Administration | [8](evidence/screenshots/gemini-ai/8-admin-ai-management.png), [next to the marks](evidence/screenshots/gemini-ai/8b-next-to-official-marks.png) |
| Student history | [9](evidence/screenshots/gemini-ai/9-student-ai-history.png) |

Tests: [AI_TEST_REPORT.md](AI_TEST_REPORT.md)
