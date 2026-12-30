# AI video feedback

## The way of a video

1. The student uploads and submits as before. A notice says that Google's AI will process the video.
2. After the submission is saved, the server puts it in the queue. If that fails, the submission still counts.
3. The queue takes one video at a time and sends it to Google in pieces of 8 MB.
4. Gemini gets the video and the task: program, phase, day, title, description, goals, instructions, questions, expected submission and the student's note. It gets no name, email address, phone number or mark.
5. The server checks the answer and saves it.
6. The video is deleted at Google, also after a failure. If deleting fails, the app tries again; Google itself removes it after [48 hours](https://aistudio.google.com/docs/files).
7. The student gets a notification.

Each submitted version has its own feedback. A new version gets new feedback, and the older one stays. The same version is never analysed twice, except after a failure.

## What the student sees

| Section | Content |
|---|---|
| Summary | Short text and a rating per area |
| Transcript | Spoken words in English or Hindi with times. A click plays the video from there. Unclear parts are marked |
| Grammar, Sentences, Vocabulary | Own words, better words, reason, place in the video |
| Fluency, Speaking delivery, Pronunciation | Rating and comment |
| The task | Which points were covered |
| What went well | Strengths |
| What to practise | Weak areas, each with advice and an exercise for today |
| Your answer, corrected | The student's own answer in better English |

Ratings are words, not marks: Strong, Good, Getting there, Needs work, Not enough to judge.

## Checks against invented feedback

- A correction is kept only if its original words are in the transcript.
- Corrections that only change commas or capital letters are dropped.
- Times outside the video are moved into it.
- Without understandable speech, all ratings become "Not enough to judge" and corrections are removed.
- An answer in the wrong form is not saved.
- Gemini is told that an accent is not a mistake and that it must not judge personality, intelligence, health or other private qualities.

These checks cannot prove that a transcript or rating is right. Gemini can mishear, so every page says that AI can make mistakes.

## The trainer decides

AI feedback changes no marks, no status and no progress. The trainer sees it on the review page as a separate card, and on a page next to the official evaluation.

## When there is no AI feedback

- The student's age has not been checked. See [Age check](AI_AGE_ELIGIBILITY.md)
- The feedback was [deleted after 90 days](AI_DATA_RETENTION.md)
- The function is off, or off for this program
- The submission has no video
- The videos are longer than the limit (15 minutes in total at the start)
- A video is larger than 2 GB, the [limit of Google](https://aistudio.google.com/docs/files) for one file
- The daily limit is reached. The student can ask for it later on the submission page
