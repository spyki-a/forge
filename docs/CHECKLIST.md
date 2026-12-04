# The check list for both machines

Written 2026-12-03 by the session, for you to go through once on the Mac and
once on the Surface. It covers three pieces of work together: beta day one
(R1, R2, R3's rules), the security fixes, and the four pieces of 2026-12-03
(the log file, Report a Problem, the update notice, the Clean captions' font).
The long forms, with every sentence spelled out, are in `docs/BETA.md` ("What
the user is asked to try"). These are tries, not exits: tell the session what
you saw, above all anything that differs from "You should see".

Nothing here has been tried in the real app by anyone yet. The session read it
on the harness page and through probe scripts only.

## Before you start

**Mac.** Nothing to install. Start with `npm run dev`.

**Surface.** Electron and sharp were updated, so after `git pull`:

1. `npm ci`
2. Check that `node_modules\electron\dist\electron.exe` is there. If it is
   not: `node node_modules/electron/install.js`
3. `npm run dev`

## Part 1: without the AI helper and without a model

On the Mac, quit the app and start it with the helper switched off:
`FORGE_PYTHON=/nope npm run dev`. Leave LM Studio's server stopped. On the
Surface the development app has no real Python, so it is already in this state.

In every step of this part, the thing to look for is a plain sentence about
the AI helper. You should never see "Error invoking", "code 9009" or a folder
path.

| # | Do | You should see |
|---|---|---|
| 1 | Import about nine phone clips and a song on an audio track. Open Director and type `Priya & Arjun wedding` as the Product. | The hint under Recipe ends "(an urgent tone is always Energy).". |
| 2 | More, then the Length box: type 3, then 0. Then press Escape. | The box shows 30, never 60. Escape puts the old length back. The tooltip reads "From 6 to 90 seconds". |
| 3 | Press Direct. | An ad of about 30 seconds, and a line of its own saying that cutting on the song's beats needs the AI helper. |
| 4 | Press Leave out on one clip, then Direct again. Then Undo. | The row is struck through and the header reads "8 of 9 in the ad". The clip is not in the new ad and is still in Upload. Undo brings it back. |
| 5 | Drag a Library sticker onto the timeline. | It does not appear under "Your pictures, in order". |
| 6 | Try Beat sync, One photo, Grid split and Strip flashes. | Beat sync and One photo build nothing and say what to install. Grid split and Strip flashes build, with a toast that ends "…then try again.". |
| 7 | Press Transcribe on a clip. | One plain sentence about the AI helper. |
| 8 | Fetch a long link and turn the network off in the middle. | "The internet could not be reached. Check the connection, then try again." |
| 9 | Export the ad and play the file. | The length you asked for, with the cuts in it. On the Surface this is the 2018 ffmpeg. |
| 10 | Work for a minute without saving. Open DevTools and run `process.crash()` in its console. Reopen the app. | A dialog "The window closed unexpectedly". Closing does not ask to save. On reopening, a bar offers the work back, and it sits clear of the Mac's red, yellow and green buttons. |

## Part 2: a normal start, everything switched on

On the Mac start with plain `npm run dev`, with LM Studio's server running and
a model loaded. On the Surface, do the steps that do not need the helper.

| # | Do | You should see |
|---|---|---|
| 11 | Drop a photo from Finder or Explorer onto the Shelf's tiles, the OUTPUT strip and the Settings panel. Then a `.html` file and a link dragged from a browser. | Nothing happens and the editor stays as it was. |
| 12 | Drop a photo onto the Upload panel, the preview and the timeline. Drop a folder onto the Upload panel. | They import and place as before. The folder becomes a project folder. |
| 13 | Record a voice-over. | It records and plays back. On the Mac the microphone prompt appears the first time. |
| 14 | Click each link in Settings and Help › Report an Issue. Use Show in Finder (or Show in Explorer) on a media tile. | Links open in the browser and the editor stays. The folder opens with the file selected. |
| 15 | Open three projects saved before this week, one of them carried from the other machine. Export each. | Every clip, title, caption and look as it was, nothing newly missing, and the exports look and sound the same. |
| 16 | Mac: Direct on a song, Transcribe with Whisper, a depth photo, Find the subject, a Library sticker. | Each works as before. |
| 17 | Import a `.MOV`, an `.mp4`, an upper-case `.JPG`, a `.HEIC`, a `.png` and a song. Grade a photo with the sliders. | Everything shows, plays and scrubs, with thumbnails and sound. The slider moves the picture. |
| 18 | Settings: check that LM Studio (and Ollama, if you use it) answer. Type in a Server box, then click away. | They answer as before, with nothing re-entered. The box saves when you leave it or press Enter. |
| 19 | With LM Studio's server on but **no model loaded**, press Direct. | A plain note. Please copy its exact words for the session. |

## Part 3: the four new pieces

| # | Do | You should see |
|---|---|---|
| 20 | Help › Show Logs. | Finder or Explorer opens with `main.log` selected. Its newest line that says "started" names the version, the system and Electron. |
| 21 | File › Open…, and choose a file that is not a project. Then Help › Show Logs again and open the file. Search it for your account name. | A line that starts with the time and "error ipc project:". Your account name is nowhere: folders read `~`. |
| 22 | Help › Report a Problem…. Read the card. Switch "Include the last lines of the log" off and on. | The version, the system and the log's last lines, exactly as they would be sent. The lines go and come back with the switch. Nothing is sent by opening the card. |
| 23 | Type a line, press Copy, and paste into a text editor. | The same report as text. |
| 24 | Press Send. Then type a bad email address and press Send again. Press Escape. | "The report could not be sent. Press Copy to keep it, and send it another way." (expected for now: the receiver is not online). Then "That email address does not look right…". Escape closes the card. |
| 25 | Settings › Updates. Press Check now. Then again with Wi-Fi off. | "Version 1.0.0", the switch on, and "You have the newest version.". With Wi-Fi off, one plain sentence. No bar appears at the top in the development app. |
| 26 | OUTPUT › captions: choose Clean, one look. Export a clip with a transcript. | The captions are in Montserrat, at the preview's size and place (they came out in Helvetica before). The caption note ends "Burned in, these captions would come out in another font.". |
| 27 | Export the same clip with Pop, then with Bold centre. | They look as they did before. |

## Part 4: only on the Surface

| # | Do | You should see |
|---|---|---|
| 28 | In step 20's `main.log`, search for `Users\` followed by your name, `Users/` followed by your name, and `%20`. | None of them. The Report card's System line reads like "Windows 11, x64". |
| 29 | Import a clip through File Explorer's Network pane (a `\\server\share` path). Then map the share to a drive letter and import from there. | First: "This file is on a network share or online, not on this computer. Copy it to this computer, or map the share to a drive letter, then try again." and nothing imports. From the drive letter it imports, plays and exports. |
| 30 | Import clips from an SD card and from a OneDrive folder. | They import and play. |
| 31 | If an export fails at any point, open `main.log` afterwards. | A line "job failed after … s; ffmpeg's last N lines follow", then lines that begin "ffmpeg:", with temp folders written as `~\AppData\Local\Temp\…`. |

## Part 5: last, on the Mac

The 45-minute blind rating that R3 asks for: `npm run eval:rate`, then
`npm run eval:report`.

## What the session needs you to decide

These are answers, not tries.

1. **The Report a Problem receiver on your Cloudflare.** Send cannot work
   until it is there. It would add one file to the 3dit.meme site
   (`functions/api/report.js`), one new storage namespace (`REPORTS`), an
   optional secret, and a redeploy. It keeps each report for 180 days: the
   person's words, their email if they gave one, the version, the system and
   up to 200 log lines. Nothing can be read back over the web. The steps are
   in `cloud/report/README.md`. The session deploys nothing without your word.
2. **File names in the log.** The log leaves out keys and the home folder,
   but it keeps media file names ("Bride 5.30pm.mp4"), because they help find
   a fault. A report shows them to the person before it is sent. Keep them, or
   take them out?
3. **A model server on another computer at home.** Since the security fixes,
   a key is only sent over https or to this computer. A model server on
   another home computer over plain http can no longer be used with a key.
   Keep that rule, or allow it?
4. **Two Help items.** Help now has both "Report a Problem…" (the new card)
   and "Report an Issue" (the GitHub page). Keep both, or only the card?
