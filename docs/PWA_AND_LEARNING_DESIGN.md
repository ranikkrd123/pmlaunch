# Installable app and playful design

## Install it
| Device | How |
|---|---|
| Android, Chrome or Edge | **Install** on the dashboard, or *Install app* in the browser menu |
| iPhone, iPad | Safari: Share, then **Add to Home Screen** |
| Windows, Mac | Chrome or Edge: **Install** on the dashboard or in the address bar |

**Installing needs HTTPS.** The only exception is `http://localhost:4100` on the computer that runs the app. Through a Wi-Fi address such as `http://192.168.1.20:4100` the app works as a normal website, but phones do not offer the installation and there is no offline screen.

Without internet the installed app opens and shows a "No connection" screen, then reconnects by itself. Lessons and uploads need a connection. Only the app's own files are kept on the device. Lessons, answers, videos and sign-in data are never stored there.

## Rewards
All rewards come from the real training data. Nothing extra is stored.

| Reward | Rule |
|---|---|
| Days in a row | Days without a gap for which work was sent in. Today counts as soon as it is sent and does not break the row before that. A pause does not break it |
| Stars | Approved day: 1. From 75%: 2. From 90%: 3 |
| Badges | First step (1 day approved), On a roll (3 in a row), Super week (7 in a row), Top marks (90%), Star collector (50 stars), Phase hero (a whole phase), Halfway there, Graduate |
| Celebration | After sending work, and once per device after a new approval |

Stars and badges do not change marks, progress or reports.

## Motion
All movement stops when the device asks for reduced motion (*Settings > Accessibility*).

## For developers
`client/public/sw.js`, `client/public/manifest.webmanifest`, `client/src/lib/pwa.js`, `client/src/components/play.jsx`. The service worker is active only in a production build. The app name in the manifest is fixed; the platform name in Settings does not change it. Test: `npm run test:e2e:pwa` in `server/`, see the first lines of the file for its settings.
