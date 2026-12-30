# AI database

Migration `009_gemini_ai.js` adds eight tables and one column. It changes no existing row. Submissions, tasks and evaluations keep their tables; the AI tables only point to them.

| Table | One row is | Important |
|---|---|---|
| `ai_video_analyses` | Feedback for one submission version | `submission_id` is unique, so a version cannot be analysed twice. Holds state, tries and result |
| `ai_transcript_segments` | One part of a video transcript | Points to the video file, with times, language and "unclear" |
| `ai_coach_sessions` | One conversation | Topic, day, level, times, reason for the end, report |
| `ai_coach_messages` | One spoken part as text | No sound |
| `ai_mistakes` | One correction | From a video or a conversation |
| `ai_recommendations` | One weak area with advice and exercise | From a video or a conversation |
| `ai_usage` | One call to Gemini or one conversation | Tokens, seconds, result. No text of the student |
| `ai_preferences` | The level a student chose | |

New column: `training_programs.ai_enabled`, on for every program. It has no effect while the functions are off.

Limits and switches are in the existing `settings` table under `ai`.

## Added by migration 010

| Where | What |
|---|---|
| `ai_eligibility` | New table: date of birth, way of checking, who and when. Only for students whose age was checked |
| `ai_video_analyses` | `expires_at`, `remote_files` (copies at Google that still have to be deleted), state `expired` |
| `ai_coach_sessions` | `expires_at`, report state `expired` |

Going back one step removes all age checks and expiry dates.

## Deleting

- After 90 days: see [Deletion after 90 days](AI_DATA_RETENTION.md)
- Deleting an analysis or a conversation also deletes its transcript, corrections and advice. Usage numbers stay.
- A submission or user with AI rows cannot be removed from the database by accident.

## Way back

`npm run db:rollback` removes the tables and the column. **All AI feedback, transcripts and usage numbers are then lost.** Everything else stays. Make a backup first.

The migration was run up and back on MySQL 8.4 with test data. The rows of all other tables were identical before and after. It was not run on the live database.
