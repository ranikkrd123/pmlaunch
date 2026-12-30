# AI: only for students aged 18 or older

Google's [terms for the Gemini API](https://aistudio.google.com/docs/terms) require users to be 18 or older. They also forbid the API in a service that is "directed towards or is likely to be accessed by individuals under the age of 18". So a tick box is not enough here.

## How a student gets access

There is no public registration. Administrators create all accounts. A new account, and every existing one, starts **without** AI access.

1. The administrator checks an official document: a photo ID in person or in a video call, or an official college or employment record.
2. On the student's page under **Users > Access to AI**, they enter the date of birth from the document, how they checked it, and confirm that they saw it.
3. The server works out the age in Indian time. Only from the 18th birthday on does it save the entry and open AI.

Under 18, the server refuses, stores no date, and removes an earlier entry. A student cannot enter or change anything.

## What the server blocks without a valid entry

The check is on the server and runs on every request, not only on the page.

| Action | Result |
|---|---|
| Start, hear, speak in or end a conversation | Refused (403) |
| Ask for video feedback, also when an administrator asks for it | Refused |
| Automatic feedback after a submission | Not started. The submission counts as normal |
| Open earlier AI feedback or transcripts | Refused |
| Work that was already waiting | Stops before anything is sent to Google |
| A running conversation when access is removed | Ends at once |

Training, submissions and marks work without AI access.

## What is stored

Date of birth, way of checking, who checked and when. No copy and no number of a document. The date is deleted when access is removed or the account is deleted. The activity log records that a check happened, but not the date.

Only administrators can see the date of birth.

## What this cannot do

- The app cannot know whether an administrator really looked at the document.
- It cannot see who sits in front of the screen. Accounts must not be shared.
- **The check covers the AI functions only.** Google's rule speaks of the whole service. If people under 18 use this training app at all, even without AI, ask a legal adviser first. The safest way is to accept only adults into the training.
- Google's terms also say that the API is for "professional or business purposes, not for consumer use". Ask the adviser whether your training fits.
