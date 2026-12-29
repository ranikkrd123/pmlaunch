# Test on a real phone

Not done yet. It takes about 15 minutes. The phone and the computer must be on the **same home Wi-Fi**.

## Prepare the computer
1. Start XAMPP's MySQL and the app (see README). Open `http://localhost:4100`.
2. In PowerShell run `ipconfig` and note the *IPv4 Address* of the Wi-Fi, for example `192.168.1.20`.
3. If Windows asks about Node.js and the network, allow it for your current network. Do not change anything on the router.

## On the phone
Open `http://<that address>:4100` in Chrome or Safari and log in as the student.

| # | Do this | Expected | OK? |
|---|---|---|---|
| 1 | Log in | Dashboard with "Day 1 of 90" or the current day | |
| 2 | Look at the 90-day overview | Today's day is open, later days are locked | |
| 3 | Tap a locked day | It shows when it opens, no lesson text | |
| 4 | Open today's task | Hindi and English are readable, no sideways scrolling | |
| 5 | Add a video, record 2 minutes with the camera | Upload shows progress to 100% | |
| 6 | Play the video in the page | Picture and sound | |
| 7 | Start another upload, turn Wi-Fi off for 10 seconds, turn it on, choose the same file again | The upload continues | |
| 8 | Answer the questions and submit | Status "Submitted" | |
| 9 | Computer, as admin: open the submission and play it | Picture and sound | |
| 10 | Admin: give marks and request a revision | Phone shows the feedback and "Revision required" | |
| 11 | Phone: send a second video | Attempt 1 is still there and plays | |
| 12 | Admin: approve | Phone shows one more approved day | |
| 13 | Next morning, without the admin doing anything | The next day is open | |

Write down phone model, browser and the size of the video. If step 9 shows no picture on an iPhone video, set Settings > Camera > Formats > *Most Compatible* and record again.

Installing the app on the phone needs HTTPS, see [PWA_AND_LEARNING_DESIGN.md](PWA_AND_LEARNING_DESIGN.md). It is not part of this Wi-Fi test.

**The page does not open?** Check the address and the Wi-Fi, then whether Windows Firewall blocks Node.js for this network. Some routers also keep guest devices apart.
