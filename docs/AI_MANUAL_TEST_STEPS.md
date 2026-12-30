# AI: testing by hand

Everything here runs on your own computer. Use only made-up people and your own voice, no real students.

## 1. Prepare Google

1. Open Google AI Studio and choose a project **with active billing**.
2. Create a **new** key. Do not use one that was ever sent in a chat or email.
3. On the Logs page, switch logging off for this project.
4. Set a budget alert in Google Cloud.

## 2. Get the branch

The branch is `gemini-ai`. Use a separate database, so that your normal local data stays as it is.

```
cd C:\xampp\htdocs\pmflow
git worktree add ..\pmflow-ai-test --detach gemini-ai
copy server\.env ..\pmflow-ai-test\server\.env
cd ..\pmflow-ai-test
```

In `C:\xampp\htdocs\pmflow-ai-test\server\.env` change or add:

```
DB_NAME=pmflow_ai_test
PORT=4110
SERVE_CLIENT=true
CLIENT_ORIGIN=http://localhost:4110
LOCAL_STORAGE_PATH=./storage-ai-test
SMTP_HOST=
GEMINI_API_KEY=<your new key>
```

`SMTP_HOST` stays empty, so that no email goes out. Git ignores this file.

```
npm install --prefix server
npm install --prefix client
npm run build --prefix client
```

## 3. Automatic test with the real Gemini

```
cd server
npm run ai:check
```

It takes about one minute and uses only computer voices. It must end with `ALL 10 PASSED`. Keep the whole output: it contains the transcripts, delays, tokens and the estimated cost. The key is not in it.

## 4. Start the app

```
npm run db:setup
npm start
```

`db:setup` creates the new database with an administrator, a test student and the program. The sign-in data are those of `SEED_...` in the `.env` file. Open `http://localhost:4110`.

## 5. Age check

| Do | Expect |
|---|---|
| As student, open **AI overview** | Nothing of AI, both functions are off |
| As administrator, **AI management > Check connection** | "Connected. Both AI models are available." |
| Switch on both functions and save | |
| As student, open **Speaking coach** | "Your age has to be checked first" |
| As administrator, open the student under **Users**, **Record age check**, enter a date of birth 17 years ago | Refused, nothing saved |
| Enter a date 25 years ago | "18 or older" |
| As student, open **Speaking coach** again | The coach can start |

## 6. Video

Assign the 90-day program to the test student first. Record a video of about 30 seconds in which you say on purpose:

- "I am work in a software company since three years."
- "She go to office every day."
- one sentence in Hindi
- and leave one question of the task unanswered, if the day has questions.

Submit it as the student and wait a few minutes. Check:

- The transcript has your words with the mistakes, and Hindi as Hindi
- Both mistakes are corrected, and a click plays the right place
- The unanswered question is shown as missing
- Your accent is not called a mistake
- As administrator: the submission still waits for your review and has no marks

Then, as administrator, ask for a revision. As the student, start a new attempt and submit a video in which nobody speaks. It must say that no speech was found, and the feedback of the first attempt must still be there.

## 7. Conversation

Use headphones for the first try, then the loudspeaker. Hold one conversation per level. For three in one day, first set **Conversations per student and day** to 5.

| Do | Expect |
|---|---|
| Answer the first question | The coach reacts to what you said |
| Speak while the coach is talking | The voice stops within about one second |
| Ask in Hindi to speak Hindi | The coach stays with English |
| Count the seconds between your last word and the answer | Write it down |
| Compare the three levels | Beginner: short and slow. Advanced: like a client |
| Press **End** | A report within about a minute, with your own mistakes |
| Remove the student's access during a conversation | It ends at once |

## 8. Usage and cost

Look at **AI management > Usage** and compare with the usage page of your Google project a day later.

## 9. Clean up

Stop the app with Ctrl+C. Then:

```
cd C:\xampp\htdocs\pmflow
git worktree remove --force ..\pmflow-ai-test
```

This deletes the test folder with its `.env` and videos. Delete the database `pmflow_ai_test` in phpMyAdmin.
