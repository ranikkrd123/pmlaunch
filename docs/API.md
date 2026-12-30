# API

Base path `/api`. JSON in and out, dates in ISO 8601 (UTC). Send `Authorization: Bearer <accessToken>`.

**Errors:** `{ "error": { "message", "code", "fields" } }`. 401 not signed in, 403 wrong role, 404 missing *or not yours*, 409 conflict, 413 too large, 422 validation, 429 too many attempts.
**Lists:** `?page=1&pageSize=20` (max 100) returns `{ items, total, page, pageSize }`.

## Session
| Method | Path | Notes |
|---|---|---|
| POST | `/auth/login` | `{ email, password }` → `{ accessToken, user }` and an httpOnly refresh cookie |
| POST | `/auth/refresh` | Rotates the cookie. Needs header `X-Requested-With: training-crm` |
| POST | `/auth/logout` | Ends the session, including issued access tokens and video links. Same header |

## Both roles
| Method | Path | Notes |
|---|---|---|
| GET, PUT | `/profile` | `{ fullName, phone }` |
| POST | `/auth/forgot-password` | `{ email }`; the answer is always the same |
| POST | `/auth/reset-password/check`, `/auth/reset-password` | `{ token }`; `{ token, newPassword }` |
| GET, PUT | `/profile/email-preferences` | Students: `{ dailyTasks, reminders, weeklyReport }` |
| PUT | `/profile/password` | `{ currentPassword, newPassword }`; signs out other devices |
| PUT | `/profile/avatar?fileName=` | Raw PNG/JPG body, up to 3 MB |
| GET | `/notifications` | Adds `unread` |
| POST | `/notifications/:id/read`, `/notifications/read-all` | |
| GET | `/files/:id/url`, `/resources/:id/url` | `{ url, expiresAt }`, a temporary link for the owner or the admin |
| GET | `/media/:token` | Streams the file; supports `Range` |

## Student (`/student`)
| Method | Path | Notes |
|---|---|---|
| GET | `/dashboard`, `/programs`, `/calendar`, `/progress` | `progress` takes `programId, from, to` |
| GET | `/programs/:id/progress` | The figures of the 90-day plan |
| GET | `/programs/:id/days/:day` | Whether a day is open. While it is locked: `available: false` and the opening time, no content |
| GET | `/tasks` | `group=pending\|review\|completed`, `status`, `programId` |
| GET | `/tasks/:id` | Task, own draft, attempts and upload limits |
| POST | `/tasks/:id/start` | Opens a draft, also for a new attempt after a revision request |
| PUT | `/tasks/:id/draft` | `{ answers: [{ questionId, answerText }], studentNotes }` |
| POST | `/tasks/:id/submit` | Same body. A second call returns 409 |
| GET | `/submissions`, `/submissions/:id` | `status`, `evaluated=true` |
| DELETE | `/files/:id` | Only while the draft is not submitted |

### Uploads
1. `POST /student/uploads` `{ taskId, kind: "video"|"document", fileName, size }` → `{ id, chunkSize, partCount, receivedParts }`
2. `PUT /student/uploads/:id/parts/:n` raw bytes. Every part is `chunkSize` long except the last. Repeating a part is safe.
3. `POST /student/uploads/:id/complete` `{ durationSeconds? }`. The server checks size and content, then attaches the file.

`GET /student/uploads/:id` lists the received parts for resuming; `DELETE` cancels. Opening an upload for the same video (name and size) again returns the unfinished one with its received parts. On tasks with one video, another file replaces the unfinished one. An upload expires 48 hours after the last part.

## Admin (`/admin`)
| Path | Methods and notes |
|---|---|
| `/dashboard` | GET; `userId, programId, phaseId, dayId, status, from, to` |
| `/users`, `/users/:id` | GET, POST, PUT, DELETE (only without training history) |
| `/users/:id/password` | PUT `{ password }` |
| `/users/:id/enrollments` | PUT `{ programId, startDate, unlockMode: daily\|weekdays\|all, unlockTime }`. Does not change the status, use pause and resume; DELETE `/:programId` |
| `/users/:id/analytics` | GET |
| `/programs/:id/readiness` | GET; which days lack content |
| `/programs/:id/assign` | POST `{ userId, startDate?, unlockMode?, unlockTime? }`. 201 assigned, 200 `alreadyAssigned`, 409 `PROGRAM_NOT_READY` |
| `/users/:id/programs/:programId/schedule`, `/progress` | GET |
| `/users/:id/programs/:programId/pause`, `/resume` | POST; pause takes `{ reason? }` |
| `/programs`, `/programs/:id` | GET, POST, PUT, DELETE |
| `/programs/:id/phase-order`, `/day-order` | PUT `{ ids }` / `{ days: [{ id, phaseId }] }` |
| `/phases`, `/days` | POST; PUT and DELETE `/:id`; POST `/days/:id/duplicate` |
| `/tasks`, `/tasks/:id` | GET, POST, PUT, DELETE. Includes `questions`, `criteria`, `links` |
| `/tasks/:id/status` | PUT `{ status: draft\|published }` |
| `/tasks/:id/duplicate`, `/tasks/:id/files?fileName=` | POST; the file is the raw body |
| `/resources/:id` | DELETE |
| `/questions`, `/questions/:id` | GET, POST, PUT, DELETE |
| `/assignments` | GET; POST `{ taskId, userIds, availableAt?, dueAt?, note? }` |
| `/assignments/:id` | PUT `{ availableAt?, dueAt? }`; DELETE returns a day to the normal plan, or removes a manual task that was not started |
| `/submissions`, `/submissions/:id` | GET |
| `/submissions/:id/start-review` | POST |
| `/submissions/:id/evaluation` | PUT `{ scores: [{ criterionId, marks }], feedback, decision?, revisionDueAt? }`. Without `decision` it saves a draft |
| `/submissions/:id/evaluation/amend` | POST `{ scores: [{ scoreId, marks }], feedback, reason }` |
| `/evaluations`, `/activity-logs` | GET |
| `/reports` | GET; `type=daily\|weekly\|monthly\|student\|phase\|task`, `format=json\|csv\|pdf`, filters |
| `/submissions?view=pending\|revision\|approved`, `/review-summary` | GET; one tab of the review page, and the number in each tab |
| `/submissions/:id/log` | GET; audit history of all attempts of this work |
| `/weekly-reports`, `/weekly-reports/:id?format=json\|csv\|pdf` | GET |
| `/programs/:id/assessment` | GET; POST adds the final assessment, 409 if there is one |
| `/programs/:id/completion-rules` | PUT `{ opensWhen, minTrainingAverage, minAssessmentAverage, assessmentWeight, signatoryName }` |
| `/assessment-parts/:taskId` | PUT `{ isMandatory, passingMarks }` |
| `/users/:id/programs/:programId/completion` | GET; all conditions for the certificate |
| `/certificates` | GET; POST `{ userId, programId }`, 409 `NOT_ELIGIBLE` if a condition is open |
| `/certificates/:id/pdf`, `/certificates/:id/revoke` | GET; POST `{ reason }` |
| `/settings` | GET, PUT |
| `/email/overview`, `/email/messages`, `/email/types`, `/email/types/:type/preview` | GET |
| `/email/settings` | GET, PUT |
| `/email/check`, `/email/test`, `/email/retry-failed`, `/email/messages/:id/retry`, `/email/jobs/:name/run` | POST; `test` takes `{ to }` |

Feedback fields: `didWell, grammarMistakes, pronunciationMistakes, incorrectSentences, correctedSentences, areasForImprovement, nextAttemptInstructions`. The total is always calculated by the server.

## Added in Phase 4

| Address | Who | Method |
|---|---|---|
| `/api/student/assessment`, `/api/student/certificates`, `/api/student/certificates/:id/pdf` | Student, own data | GET |
| `/api/student/weekly-reports`, `/api/student/weekly-reports/:id?format=` | Student, own data | GET |
| `/api/notifications?unread=true`, `/api/notifications/preferences` | Signed in, own data | GET; preferences also PUT `{ key, inApp?, email? }` |
| `/api/certificates/:number` | Everyone, limited to 60 in 15 minutes | GET; no email address, marks or account data |

## Added with Gemini AI

Student, own data only, below `/api/student/ai`:

| Address | Method |
|---|---|
| `/overview`, `/analyses`, `/coach`, `/coach/sessions`, `/coach/sessions/:id` | GET |
| `/submissions/:id/analysis` | GET; POST asks for feedback, 409 if it exists or is not possible |
| `/coach/level` | PUT `{ level }` |
| `/coach/sessions` | POST `{ topicKey, taskId?, level }` starts a conversation; 409 `AI_LIMIT`, `AI_BUSY`, `TOPIC_LOCKED`, `AI_NOT_POSSIBLE`, 503 `AI_UNAVAILABLE` |
| `/coach/sessions/:id/live` | GET; stays open, one JSON object per line |
| `/coach/sessions/:id/audio` | POST; 16 kHz, 16 bit, mono sound |
| `/coach/sessions/:id/end` | POST |

Administrator, below `/api/admin/ai`:

| Address | Method |
|---|---|
| `/overview`, `/usage`, `/analyses`, `/sessions`, `/sessions/:id`, `/failures`, `/recommendations` | GET |
| `/settings`, `/programs/:id` | PUT |
| `/submissions/:id/analysis` | GET, POST |
| `/check` | POST; checks key, models and their methods |
| `/eligibility/:id` | GET, DELETE; PUT `{ dateOfBirth, method, documentChecked: true }`, 422 under 18 |

Without a checked age all student addresses except the first GET answers refuse with 403 `AI_AGE_NOT_VERIFIED`.
