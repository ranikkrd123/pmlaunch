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
| `/settings` | GET, PUT |
| `/email/overview`, `/email/messages`, `/email/types`, `/email/types/:type/preview` | GET |
| `/email/settings` | GET, PUT |
| `/email/check`, `/email/test`, `/email/retry-failed`, `/email/messages/:id/retry`, `/email/jobs/:name/run` | POST; `test` takes `{ to }` |

Feedback fields: `didWell, grammarMistakes, pronunciationMistakes, incorrectSentences, correctedSentences, areasForImprovement, nextAttemptInstructions`. The total is always calculated by the server.
