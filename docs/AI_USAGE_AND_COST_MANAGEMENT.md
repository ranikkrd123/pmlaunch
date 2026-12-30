# AI: usage and cost

## Limits

Set them under **AI management > Settings**.

| Limit | At the start |
|---|---|
| Video feedback on / off | off |
| Speaking coach on / off | off |
| AI per program | on |
| Videos per student and day | 3 |
| Videos per day, all students | 100 |
| Total length of the videos in one submission | 15 minutes |
| Conversations per student and day | 2 |
| Length of a conversation | 10 minutes |
| Conversations at the same time | 5 |
| Levels | all three |

A day ends at midnight Indian time. Failed starts of a conversation do not count.

## What is measured

For every call: student, function, model, result, tokens in and out, seconds of video or conversation, and time taken. **AI management > Usage** shows this per student and period.

- Tokens are the numbers that Google reports. For live conversations the app adds up the reports during the talk. Compare with Google's own billing page, which is the only valid figure.
- After a failed call Google often reports no tokens. The app then shows none.

## What it costs

The app shows tokens, not money, because prices change. Look at [Google's price list](https://aistudio.google.com/docs/pricing).

On 30 December 2026 the list showed these prices per million tokens for the paid tier:

| Model | In | Out |
|---|---|---|
| `gemini-helium` | $1.50 | $7.50 |
| `gemini-live-1`, text | $0.75 | $4.50 |
| `gemini-live-1`, sound | $3.00 | $12.00 |

**No real usage has been measured yet**, because no key was set.

To estimate:

1. Switch the functions on for a small group for one week.
2. Read the tokens per function under **Usage**.
3. Multiply by Google's current prices and by the number of students.

Google counts about [100 tokens per second of video at low resolution and 300 at high](https://aistudio.google.com/docs/video-understanding), and [32 per second of sound](https://aistudio.google.com/docs/audio). Longer videos and conversations cost more in proportion.

## How repeated cost is avoided

- One analysis per submission version
- Two clicks at once make one analysis
- At most 5 tries, with growing pauses
- Wrong key, blocked content and unreadable videos are not tried again
- A conversation ends by itself when the student leaves or stays silent

Also set a budget alert in the Google project. The limits of this app do not know your budget.

## Google's limits

Google limits calls per project. On the free tier the voice model allowed 5 conversations at once and 20 per day when this was written. See [rate limits](https://aistudio.google.com/docs/rate-limits).
