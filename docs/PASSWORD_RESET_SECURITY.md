# Password links

For developers and security reviewers.

| Rule | How |
|---|---|
| No hint whether an account exists | Same text and status. The answer takes at least 0.4 seconds, which hides the small difference in work |
| Token | 256 random bits. Only its SHA-256 hash is stored. The queue and logs never contain the link |
| Lifetime | Reset: 30 minutes from sending. First password for a new account: 72 hours |
| One use | The row is locked while it is used; two attempts at once give one success |
| Only the newest link | A new reset link ends all earlier links |
| After a change | All sessions end, open links end, and a confirmation email is sent |
| Limits | 3 reset emails per account and hour, counted in the database. 5 requests per address and account, 20 per IP address, in 15 minutes |
| Inactive accounts | Get no link; old links stop working |
| Address bar | The token is removed as soon as the page opens. `Referrer-Policy: no-referrer` is set. The offline cache does not store it |
| Passwords | Never sent by email, also not in the welcome message |

A signed-in password change keeps the current device signed in and ends the others. When an administrator sets a password, all devices are signed out and the student is told.

**Known limits**
- The per-IP limits live in memory and start again when Hostinger restarts the app. The per-account limit does not.
- Whoever can read the mailbox can reset the password. This is true for every email reset.
- If email does not work at all, the server owner can set the administrator's login with `npm run db:admin -- <email> <password>`.

**API:** `POST /api/auth/forgot-password`, `/reset-password/check`, `/reset-password`. **Tests:** `server/tests/email.test.js`, "13-15" and the four tests after it.
