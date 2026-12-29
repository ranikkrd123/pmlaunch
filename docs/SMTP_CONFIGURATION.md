# SMTP configuration

For the person who manages the server.

| Variable | Production value |
|---|---|
| `SMTP_HOST` | `smtp.hostinger.com` |
| `SMTP_PORT` | `465` |
| `SMTP_SECURE` | `true` (TLS from the first byte) |
| `SMTP_USER` | the mailbox address |
| `SMTP_PASS` | the mailbox password |
| `MAIL_FROM` | the same mailbox address |
| `MAIL_FROM_NAME` | `PMLaunch Training` |
| `APP_URL` | `https://pmlaunch.in` (used in every link) |
| `MAIL_ONLY_TO` | leave out in production. On a test server: the only addresses that may get mail |

**Where.** Production: hPanel, the website's environment variables. Local: `server/.env`, which Git ignores. Never in code, documents or chat.

**Changing the mailbox password:** change it in hPanel under Emails, update `SMTP_PASS` in the website's environment variables, restart the app, then open Email in the admin area and choose **Check connection**.

**Without these values** the app still runs. Messages wait in the queue and are dropped when they are no longer useful, for example a password link after one hour.

## Limits at Hostinger (read on 29 December 2026)
- A mailbox plan allows a fixed number per day, for example 1,000 on Business Starter: [limits](https://www.hostinger.com/support/4625828-parameters-and-limits-of-hostinger-email/).
- A domain younger than 30 days has a lower limit for all its mailboxes together: [new domains](https://www.hostinger.com/support/hostinger-mail-sending-limit-for-newly-registered-domains/). The queue recognises that answer, stops, and tries later.

## DNS for pmlaunch.in (checked, nothing changed)

| Record | Found | Result |
|---|---|---|
| MX | `mx1.hostinger.com`, `mx2.hostinger.com` | correct |
| SPF | `v=spf1 include:_spf.mail.hostinger.com ~all` | correct |
| DKIM | `hostingermail-a`, `-b`, `-c` | present |
| DMARC | `v=DMARC1; p=none` | present, only observing |

**Recommendation, no hurry.** Change the existing DMARC record, do not add a second one. First collect reports: `v=DMARC1; p=none; rua=mailto:admin@pmlaunch.in`. After two to four weeks without problems use `p=quarantine`. If another service will send for this domain, add it to the existing SPF record.
