# AI: deletion after 90 days

AI transcripts and reports are deleted 90 days after they were made. The date is stored in `expires_at` and shown to the student and the administrator.

- Video feedback: 90 days from the moment it was finished
- Conversation: 90 days from its end

## Deleted

| Content | Where |
|---|---|
| Transcript of a video | `ai_transcript_segments` |
| Transcript of a conversation | `ai_coach_messages` |
| Corrections | `ai_mistakes` |
| Weak areas, advice, exercises | `ai_recommendations` |
| Report: summary, ratings, strengths, corrected answer | `result` in `ai_video_analyses`, `report` in `ai_coach_sessions` |
| Recognised language, speech quality, recommended level | the same two tables |

After that, the coach and the overview no longer use this content either.

## Kept

| Content | Why |
|---|---|
| Videos, files and written answers of students | Not AI content |
| Submissions, all attempts, assignments, progress | Not AI content |
| Official marks, evaluations, approvals, feedback of trainers, certificates | Not AI content |
| An empty entry per analysis: which submission, when, which model | So that the same version is not analysed again |
| An empty entry per conversation: date, topic, day, level, length, number of answers and words | History and limits |
| Usage: tokens, seconds, result | Cost control. No text |
| The notice "Your AI feedback is ready" | Contains only the title of the task |

## When it runs

- The app: at every start, before it answers the first request, and then every hour
- The existing daily health job (`verify-email-system.js`). **No new cron job is needed**
- By hand: **Email > Scheduled jobs > Delete AI transcripts and reports after 90 days**, or `scripts/cron/delete-expired-ai-data.js`

It also runs when AI is switched off. Each hourly run is logged with the numbers of deleted entries.

## Copies at Google

- Each video is deleted at Google right after the analysis, also when the analysis fails.
- The name of the copy is saved before use. If the server stops or Google does not answer, the app tries again until it works. After 48 hours Google deletes files by itself.
- **Logs in your Google project:** newer projects record prompts and answers by default and keep them [up to 55 days](https://aistudio.google.com/docs/logs-policy). They can contain transcripts. Switch logging off on the Logs page of AI Studio. The app asks Google not to store requests for videos and reports (`store: false`), but Google's page on logs does not say whether this is enough.
- Google also keeps prompts and answers of paid projects "for a limited period of time" to detect misuse. The terms name no number of days, and it cannot be switched off here.

## Backups

**Database backups made before the deletion still contain the transcripts.** Delete backups older than 90 days as well, or the 90 days do not hold. After restoring an old backup, the app deletes expired content at its next start.

## Proof

`server/tests/ai.test.js`, part "90 days", with a real database:

- One second before the end nothing is deleted; at the end everything in the first table is gone.
- A second student whose content ends one day later keeps everything.
- All rows of all other tables are compared before and after: identical.
- The video file is compared byte by byte: identical. Marks and approval are unchanged.
