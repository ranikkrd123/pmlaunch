# AI: security and privacy

## Before students use it

1. **Use a Google project with active billing.** Decided. The app cannot see whether a key belongs to such a project, so check it in AI Studio. On the free tier Google may use the content to improve its products, and people may read it. The [terms](https://ai.google.dev/gemini-api/terms) say this does not apply to the paid tier.
2. **Age.** Decided: only students aged 18 or older. The server enforces it after an administrator has checked a document. See [Age check](AI_AGE_ELIGIBILITY.md), also for what it cannot do.
3. **Consent.** Students see a notice before a video is processed and before a conversation. Check with a legal adviser whether you need written consent or a change of your privacy policy.
4. **Deletion.** Decided: transcripts and AI reports are deleted after 90 days. See [Deletion after 90 days](AI_DATA_RETENTION.md).
5. **Logs at Google.** Switch off logging in the Google project. Otherwise it can keep prompts and answers for up to 55 days.

## The key

- It is read only from `GEMINI_API_KEY` on the server. Put it in hPanel or in `server/.env`, never in the code.
- No page, answer of the API or log line contains it. A test searches for it.
- Administrators see only whether a key is set.
- If a key was ever shared in a chat or email, delete it at Google and make a new one.

## What Google receives

| Function | Sent | Not sent |
|---|---|---|
| Video feedback | The video, the task, the student's note | Name, email, phone, marks, other students' data |
| Conversation | The student's voice, topic, open days, up to five of the student's own weak areas | The same |
| Session report | The transcript of this conversation | The same |

A student can of course say a name or other private things aloud. That is then part of the video or voice.

Videos are deleted at Google directly after the analysis. Google's own storage rules are in its terms.

## Who sees what

- Without a checked age a student sees and uses nothing of AI.
- Students see only their own feedback, conversations and limits. Other addresses are refused.
- Only the student who started a conversation can listen, speak or end it.
- Administrators see all feedback and transcripts.
- Links to videos still need sign-in or a short-lived link, as before. Google never gets such a link.

## Protection against misuse

- Daily limits, a time limit and a limit of conversations at the same time, all enforced by the server
- Limits on how often a student can start a conversation and send sound. Sound that arrives faster than speech is dropped
- What is said in a video or conversation is marked as material for the model, not as instructions. This lowers the risk of tricks but cannot rule it out. A tricked model can still change no marks, because it has no way to do so
- Logs hold only the error type and a number, no text of students

## Fairness

The models are told not to judge personality, intelligence, emotions, health, religion, caste, gender or looks, and not to count an accent as a mistake. There is no automatic approval and no AI mark.
