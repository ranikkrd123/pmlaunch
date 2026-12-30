# Gemini AI: how it is built

Two functions use Google Gemini: feedback on submitted videos, and a speaking coach for live voice conversations. There is no general chatbot. Both are switched off until an administrator switches them on.

## Overview

```
Browser  --HTTPS-->  Training CRM server  --HTTPS-->      Gemini (video, reports)
                                          --WebSocket-->  Gemini Live (voice)
```

The browser never talks to Google. The key stays on the server.

| Part | File |
|---|---|
| Calls to the Gemini HTTP API: upload, wait, answer, delete | `server/src/services/ai/gemini.js` |
| Voice connection to Gemini Live, with reconnecting | `services/ai/live.js` |
| Instructions for the models | `services/ai/prompts.js` |
| Required form of the answers, and checks | `services/ai/shapes.js` |
| Video feedback | `services/ai/videoAnalysis.js` |
| Conversations and their limits | `services/ai/coach.js` |
| Report after a conversation | `services/ai/report.js` |
| Topics and open days | `services/ai/curriculum.js` |
| Queue and repeat after failure | `services/ai/queue.js` |
| Daily limits and usage | `services/ai/usage.js` |
| Error codes and safe texts | `services/ai/errors.js` |
| Age check | `services/ai/eligibility.js` |
| Deletion after 90 days | `services/ai/retention.js` |
| Data for the pages | `services/ai/views.js` |
| Addresses of the API | `server/src/routes/ai.js` |
| Microphone and loudspeaker | `client/src/lib/voice.js`, `client/public/mic-worklet.js` |
| Pages | `client/src/pages/student/Ai.jsx`, `student/Coach.jsx`, `admin/Ai.jsx` |

One package is new: `ws`, for the WebSocket from the server to Google.

## Settings on the server

| Variable | Default | Use |
|---|---|---|
| `GEMINI_API_KEY` | empty | Without it both functions stay off. Everything else works |
| `GEMINI_MODEL` | `gemini-helium` | Video feedback and session reports |
| `GEMINI_LIVE_MODEL` | `gemini-live-1` | Voice conversation |
| `GEMINI_LIVE_VOICE` | `Kore` | Voice of the coach |
| `GEMINI_LIVE_LANGUAGE` | `en-IN` | Only English variants are accepted |
| `GEMINI_API_URL` | Google's address | Changed only for tests. Must be HTTPS in production |

The defaults stand in one place, `server/src/config/env.js`. Restart the server after a change.

## Models

Both names were chosen from Google's [model list](https://aistudio.google.com/docs/models) in December 2026.

| Model | Google's status | API method | No shutdown date announced |
|---|---|---|---|
| [`gemini-helium`](https://aistudio.google.com/docs/models/gemini-helium) | Stable, since 18 December 2026 | `generateContent`, Files API | yes |
| [`gemini-live-1`](https://aistudio.google.com/docs/models/gemini-live-1) | Stable, since 16 December 2026 | `BidiGenerateContent` (WebSocket) | yes |

Checked in Google's documentation on 30 December 2026. Google's pages show `gemini-helium` only with the Interactions API and do not say in words that it works with `generateContent`. **Check connection** therefore asks Google which methods the key may use with each model and reports an error if one is missing.

No Google SDK is used. The newest one is `@google/genai` 3.12.0. The app calls the documented HTTP and WebSocket interfaces directly, with `ws` 8.23.4.

Google now recommends its newer Interactions API. This app uses `generateContent`, which Google still fully supports. All these calls are in one file, so a later change stays small.

## Why the voice goes through our server

Hostinger's web and cloud plans allow WebSockets only from the server to the outside, not from visitors to the server ([Hostinger support](https://www.hostinger.com/support/1583738-are-sockets-supported-at-hostinger/)). So the browser sends short pieces of sound with normal HTTPS requests, about ten per second, and receives voice and text on one long HTTPS answer. The server holds the WebSocket to Google.

This also lets the server enforce time limits and store the transcript itself. The other option, a short-lived Google token in the browser, would have moved both to the browser.

It has two consequences:

- Running conversations live in the memory of one server process. With several processes, a student's requests could reach the wrong one.
- A proxy that holds back long answers would delay the voice. The server asks proxies not to do this, but **it has not been checked on Hostinger**.

## When Gemini fails

| Case | What happens |
|---|---|
| Timeout, overload, unusable answer | Tried again after 2, 10, 30 and 60 minutes, 5 tries in all |
| Quota reached | The same, with pauses three times as long |
| Wrong key, unknown model, blocked content, unreadable video | Stops at once and appears under **AI management > Failures** |
| Server restart during work | Taken up again after 20 minutes |
| Voice connection lost | Up to 3 new connections; the conversation goes on |

A submission is always accepted, whatever Gemini does.

## Check the real service

```
cd server
npm run ai:check
```

This needs `GEMINI_API_KEY` in `server/.env`. It uses the same code as the app, but no database and no student data: all voices are computer voices. It tests a video with mistakes and a missing answer, a video without speech, all three levels, interrupting, delay, a session report and errors. It prints tokens and an estimate of the cost, and refuses to run without a key or against anything but Google. The button **Check connection** under **AI management** only checks key and models and uses none.
