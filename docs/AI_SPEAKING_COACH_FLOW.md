# AI speaking coach

Address: `/student/ai-speaking-coach`

## A conversation

0. The student needs a [checked age of 18 or older](AI_AGE_ELIGIBILITY.md).
1. The student chooses topic, day and level, and taps **Start talking**. The browser asks for the microphone.
2. The server checks limits, topic and level, then connects to Gemini Live.
3. The coach greets and asks the first question. The student answers by voice.
4. The student can interrupt. The coach's voice stops at once.
5. The page shows who is speaking, the microphone, the time and the live transcript. The student can mute or hide the text.
6. After the end the server writes a report from the transcript.

This is a real voice connection, not typed text that is read aloud: Gemini Live receives sound and answers with sound.

## Topics

| Days | Topic |
|---|---|
| 1–5 | Introducing yourself |
| 6–20 | Daily and office conversation |
| 21–30 | Meetings |
| 31–40 | Talking about software |
| 41–50 | Project planning |
| 51–60 | Project documents |
| 61–70 | Reports and tools |
| 71–78 | Agile and Scrum |
| 79–86 | Running a project |
| 87–90 | Job interviews |

A topic opens with its first open day. The coach receives the titles and goals of open days only, at most the latest eight of the topic. Locked days are never sent. It also gets up to five weak areas of this student from earlier feedback.

## Levels

| Level | The coach |
|---|---|
| Beginner | Short sentences, slow, easy questions, helps with first words |
| Intermediate | Normal workplace English, follow-up questions |
| Advanced | Speaks like a client, manager or interviewer |

Students start as beginners. When two of the last three reports recommend another level, the page suggests it. Only the student changes it.

## English only

The coach is told to speak only English, also when the student speaks Hindi or asks for another language. The voice is set to English. These are instructions to a model, not a technical block.

## How a conversation ends

- The student ends it
- The time limit is reached (10 minutes at the start)
- The page is closed or offline for 30 seconds
- Nobody speaks for 4 minutes
- The connection to Google cannot be restored
- The student starts another one, or the server restarts
- An administrator removes the student's access to AI

After a reload within 30 seconds the student can continue. The transcript is saved in every case.

## Report

Date, time, topic, level, length, number of answers, summary, ratings, corrections, strengths, weak areas with exercises, next topic, and a level suggestion.

- Fewer than 25 spoken words give no ratings.
- Pronunciation is never rated, because the sound is not stored and the report uses only the text.

## What is stored

Sound is passed on and never saved in the app. Transcripts and reports are [deleted after 90 days](AI_DATA_RETENTION.md).
