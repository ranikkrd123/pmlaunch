# Certificates

Last checked: 29 December 2026. Status: built and tested locally, not deployed.

## Issuing

A certificate is never issued automatically. The administrator opens the student's completion page and chooses **Approve and issue**. The button exists only when every condition is met. The server checks all conditions again at that moment, so an incomplete student is refused also when the page is bypassed. Two clicks at the same time give one certificate.

Printed on the certificate: logo and name of PMLaunch, student name, program, start date, completion date (day of the last approval), certificate ID, final score, name of the Super Admin or the name set in the rules, address and QR code for the check.

Final score = training average × (100% − share) + average of the mandatory parts × share. The share is 50% unless changed.

These values are stored when the certificate is issued. Later changes to the student or program do not change it.

There is no picture of a signature: the name is printed above the line.

## Certificate ID

Example of the form: `PML-2027-ABCDEFGHJK`. The last ten characters are random (about 49 bits), so IDs cannot be guessed or counted. The number of checks per address is limited to 60 in 15 minutes.

## Public check

`/verify` and `/verify/<ID>` work without an account.

| Result | What is shown |
|---|---|
| Valid | Name, program, start and completion date, issuer, ID |
| Withdrawn | Only the ID and that it is not valid |
| Unknown | That no certificate has this ID |

Email address, phone number, marks and internal numbers are not shown. The score is on the PDF but not on the public page.

## Withdrawing

The administrator can withdraw a certificate with a reason. Only administrators see the reason. The student can no longer download it, and the public check says "withdrawn". A corrected certificate gets a new ID. Issuing and withdrawing are in the activity log.

## To know before going live

- `APP_URL` must be the public address of the site, because the QR code uses it.
- If the domain changes, QR codes on certificates that were already downloaded point to the old address.

## Main files

`server/src/services/certificates.js`, `client/src/pages/Verify.jsx`, `client/src/pages/admin/Completion.jsx`.
