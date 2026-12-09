# The final check list

Written 2026-12-08 by the session, after all the work before the beta was
built. This is the one list. It replaces the list of 2026-12-03 whole: you
tried some of that one on the Mac ("they worked") and none on Windows, and
the session does not know which steps, so what still matters of it is
folded in here.

Nothing in this list has been tried on an installed app by anyone. The
session has seen these screens only in its own test page and test windows,
never in an installed app. (Installers were built once on GitHub's machines
on 2026-12-08, and the Mac one passed its signature check there, but nobody
has installed one.)

You run it once on the Mac and once on the Surface, on the **installed**
app, from the two installers on your own storage:
`3dit-0.1.0-beta.1-mac-arm64.dmg` and `3dit-0.1.0-beta.1-windows-x64.exe`,
downloaded as a tester will download them. Not with `npm run dev`. So the
Surface needs no `npm ci` and no `git pull` for this.

Anything that differs from "You should see" goes back to the session in
your own words, with the step's number ("12 was different"). A screenshot
helps.

## Before you start

**Where everything comes from now (your decision of 2026-12-08).** The app
no longer needs anything of yours on GitHub. The twelve asset packs, the
installers and the small file the update check reads are all on your own
Cloudflare storage, `downloads.3dit.meme`. Before it hands you the
installers, the session checks that each of those addresses answers.

**Getting the installers.** From your download page,
`https://3dit.meme/download`, once you have made it, or straight from the
two addresses the session gives you
(`https://downloads.3dit.meme/releases/0.1.0-beta.1/` and the file's name).
Use a browser (Safari on the Mac, Edge on the Surface), so that your
computer treats the file as a download, as a tester's will. No sign-in is
needed anywhere.

**The Mac is not a clean machine.** It is the development Mac. That weakens
this much: something you installed for development (a font, a runtime)
could hide a fault a tester would meet. It does not weaken the rest: the
installed app keeps its own data folder, `3dit`, separate from the
development app's `forge` folder and its settings, and it never starts a
Python from your PATH (step 10 checks that it has no AI helper before you
press Install). LM Studio is the same LM Studio either way.

**The Surface.** It is not clean either: the Visual C++ runtime is already
there, so whether 3dit starts without it cannot be seen on it. And if you
set `FORGE_PYTHON` for development, an installed app uses that Python until
you press Install. Before step 10, open Windows' Settings, search for
"environment variables", choose "Edit environment variables for your
account", and if `FORGE_PYTHON` is listed, copy its value into a note, then
delete it (add it back after the list). If the old Forge is still
installed, leave it: 3dit installs beside it.

## Part 1: install and first launch

Both machines, unless a step says Mac or Windows.

| # | Do | You should see |
|---|---|---|
| 1 | Mac: open the .dmg and drag **3dit** into **Applications**. | The window with 3dit and Applications in it. |
| 2 | Mac: open 3dit from Applications. | macOS refuses: it says Apple could not verify that it is free of malware, with **Done**. Copy the words for the session. Press **Done**. |
| 3 | Mac: **System Settings > Privacy & Security**, scroll to the Security section, press **Open Anyway** beside the line about 3dit. Press **Open Anyway** again and confirm with your password or Touch ID. | 3dit opens. If there is no **Open Anyway**, or macOS says the app "is damaged", stop and tell the session before you use the guide's Terminal line. |
| 4 | Windows: download `forge-windows-latest` from the run's page in Edge, then unzip it. | Edge may hold it back as not commonly downloaded: press the three dots, **Keep**, **Show more**, **Keep anyway**. If it does, copy Edge's words for the session. Inside is `3dit-0.1.0-beta.1-windows-x64.exe`. |
| 5 | Windows: run `3dit-0.1.0-beta.1-windows-x64.exe`. | Maybe **Windows protected your PC**: **More info**, then **Run anyway**. |
| 6 | Windows: the installer asks who it is for. Choose **Only for me**, then accept the folder it suggests. | Copy the words of the "who is it for" page for the session. 3dit is in the Start menu and on the desktop. |
| 7 | Look at the icon. Windows: pin 3dit to the taskbar from the Start menu, close it, and start it from the pin. | The blue "3" on a dark rounded tile. Mac: in the Dock, the same size as the icons beside it. Windows: exactly **one** taskbar button. |
| 8 | Look at the first window. | The Mac's first menu is **3dit**; the Windows title bar reads **3dit**. A card **Set up 3dit** opens by itself: "All of this is optional, and nothing downloads until you press it. Help > Set Up… brings this list back." Then five rows in order: **AI helper (Python)**, **Speech model**, **Asset library**, **Model servers**, **Subject finder**. Under them "Graphics, titles and effects are built in: nothing to download.", and at the foot "Downloads keep going after you close this." and **Later**. |
| 9 | Press **Later**. Quit 3dit and open it again. Then Help > Set Up…. | The card does not open by itself the second time. Help > Set Up… brings it back. The end of Settings has **Show the setup list**. |

## Part 2: with nothing downloaded

An installed app that has not pressed Install has no AI helper. That is
this part. Leave LM Studio's server stopped. If Ollama is on this
computer, quit it too (its menu-bar or tray icon > Quit Ollama) and keep it
off until the end of step 33. In every step, a problem is a
plain sentence: you should never see "Error invoking", a code number or a
folder path.

| # | Do | You should see |
|---|---|---|
| 10 | Settings (the gear) > **AI helper (Python)**. | **Not installed**, and **Install the AI helper · 166 MB** (Windows: **Install the AI helper · 201 MB**). Do not press it yet. If it says **Running**, stop and tell the session. |
| 11 | Your first edit: the **Upload** tile, then its **Upload** button. Choose a `.MOV`, an `.mp4`, an upper-case `.JPG`, a `.png` and a song. Drag them onto the timeline and press **Export** in the **EXPORT** strip. Play the file. | Everything shows with thumbnails, plays and scrubs with sound. The exported file plays, with sound. On the Surface this matters most: its video engine is older. |
| 12 | File > New Project…. Import exactly nine photos and a song, and put the song on an audio track. Open the Director and type `Priya & Arjun wedding` as the Product. | The hint under Recipe ends "(an urgent tone is always Energy).". |
| 13 | **More**, then the Length box: type 3, then 0. Press **Direct**. | The box shows 30, never 60. An ad of about 30 seconds, a note that starts "The model's plan could not be used, so the standard cut was built.", and a line of its own: "Cutting on the song's beats needs the AI helper, so the cuts follow the recipe's own tempo. Install it in Settings, then direct again." |
| 14 | Press **Leave out** on one picture, then **Direct again**. Then Undo. | The header reads "8 of 9 in the ad" and the button reads **Put back**. That picture is not in the new ad and is still in Upload. Undo brings it back. |
| 15 | Try **Beat sync / Cut to words**, **One photo**, **Grid split** and **Strip flashes**. Then point at the **Transcribe** button on the song in Upload. | Beat sync / Cut to words and One photo build nothing: "This tool cuts on the song's beats, and reading them needs the AI helper. Install it in Settings, then try again." Grid split and Strip flashes build, with a message ending "Install it in Settings, then try again.". Transcribe is greyed, and its tip reads "needs the AI helper — install it in Settings". |
| 16 | From Finder or Explorer, drop a photo onto the tiles on the left, the OUTPUT strip and Settings; then a link dragged from a browser. Then drop a photo onto Upload, the preview and the timeline, and a folder onto Upload. | The first ones: nothing happens. The photo imports and lands where you dropped it. The folder becomes a project folder. |
| 17 | Press the small red dot on an audio track's header in the timeline (its tip starts "Record a voice-over here"), speak a few seconds, press it again. | Mac: macOS asks once, with "3dit records voice-overs from your microphone into your edit." Allow it. On both, the take plays back **with sound**. A crash or a silent take on the Mac: tell the session. |
| 18 | Open the Help menu. | Exactly **Keyboard Shortcuts**, **Set Up…**, **Show Logs**, **Report a Problem…**. No "Report an Issue". |
| 19 | Make a folder `Wedding 2026` in Documents. File > Save As… into it, named `Bride 5.30pm (take 2)`. File > New Project…. Rename the folder `Wedding 2026` to `Wedding old`. Then File > Open Recent > `Bride 5.30pm (take 2).forge`. | The project does not open: "A file this needs is no longer where it was. If it was moved, renamed or on a drive that was unplugged, put it back and try again." |
| 20 | Help > Show Logs. Open `main.log` and read its newest lines. Search it for your account name, `Bride`, `Wedding` and `take 2`. | Finder or Explorer opens with `main.log` selected, in the `3dit` data folder's `logs`. A newest line with "error ipc project:open failed:" and `[file].forge` in it. None of the four words anywhere; if a folder of yours appears at all, it starts with `~` or reads `[folder]`. The newest line with "started" in it has, after the time, "info app 3dit 0.1.0-beta.1 started (packaged);". |
| 21 | Help > **Report a Problem…**. Switch **Include the last lines of the log** off and on. | The card **Report a problem**: What happened?, the email box, **Version** 0.1.0-beta.1, **System** (Mac: "macOS", its version, "Apple silicon"; Windows: like "Windows 11, x64"), and the log's lines with `~` and `[file]`, as they would be sent. "This is what will be sent. Nothing is sent until you press Send." The lines go and come back with the switch. There is no line about GitHub and no link anywhere on the card. |
| 22 | Type a line such as `check list, Mac` (or `Surface`) and `me@` as the email, press **Send**. Then a real email, press **Copy**, and paste into a note. Then press **Send**. | First: "That email address does not look right. Check it, or leave the box empty." Copy shows "Copied.", and the pasted text has your line, the version, the system and the log lines, and no email. Send: "Sent. Thank you." Tell the session the time: it will confirm the report arrived. |
| 23 | Settings > **Updates**. Press **Check now**. Then turn Wi-Fi off, press **Check now** again, and turn Wi-Fi back on. | "Version 0.1.0-beta.1", the switch "Tell me when a new version is out" on, and "You have the newest version." (the file on your storage names 0.1.0-beta.1; if you see "Could not check for a new version. Try again later." with Wi-Fi on, that file is missing: tell the session). With Wi-Fi off, one plain sentence, one of "The internet could not be reached. Check the connection, then try again.", "It took too long to answer. Try again." or "Could not check for a new version. Try again later.". Copy which for the session. |
| 24 | With clips on the timeline, Help > Set Up…. Press Space, S and the arrow keys. Then Help > Report a Problem… and type in it. Press Escape once, then once more. | With the setup card open, nothing plays, splits or moves. The Report card is on top and takes your typing. The first Escape closes only the Report card; the second closes the setup card. |

## Part 3: after the downloads

| # | Do | You should see |
|---|---|---|
| 25 | Settings > **AI helper (Python)** > **Install the AI helper**. | "Its bar and its X are in EXPORT." The bar runs in EXPORT. The row ends on **Running**. |
| 26 | Under the speech model choose **Small · 464 MB · fastest** and press **Get the speech model · 464 MB**. Then **Transcribe** a clip with speech. | The model says **used by Transcribe**. Transcribe gives the words that were spoken. |
| 27 | Help > Set Up… > **Get the subject finder · 109 MB**. Press **Later** while it runs, then open Help > Set Up… again. | "Getting the subject finder… N%" with an X. After Later the download keeps going; the row ends on "On this computer." |
| 28 | The **Library** tile, then the package button at the top. Look at **Asset library** and press **Get**. | **Get · 52 MB**. If it says 57 MB, the installer was built before the new library: tell the session. It downloads from `downloads.3dit.meme`, and the fonts, transitions and titles appear. If it says "could not be fetched" or that there was no answer, copy the sentence for the session. |
| 29 | On the transcribed clip, OUTPUT › captions: **Pop**, one look, export. Then **Bold centre**, export. Then **Clean**, export. Play all three. | Pop in Anton (tall narrow capitals) and Bold centre in Bebas Neue, as in the preview, not a plain fallback face. Clean in Montserrat, at the preview's size and place, and the caption note ends "Burned in, these captions would come out in another font.". |
| 30 | The **URL** tile: paste a link to a short video and fetch it. | The first time, "downloading yt-dlp (~30MB, first time only)". Then the video imports and plays. |
| 31 | LM Studio: the guide's steps 1 to 6 (`docs/TESTERS.md`, "Connecting a model"): load google/gemma-4-e2b, start the server, in 3dit Settings > **Model servers** on **Auto**, pick the model under **choose a model…**, **Check again**. On the Surface, install LM Studio first if it is not there. | The **Server** box already reads `http://127.0.0.1:1234/v1`. The Director's line names **Local server (LM Studio, llama.cpp)** and google/gemma-4-e2b. |
| 32 | Director: the brief, about nine pictures and a song. Press **Direct** (or **Direct again**). Export the ad and play it. | An ad cut on the song's beats: no line about the AI helper, and no note that the model's plan could not be used. The file plays with sound. If a note appears, copy its words for the session. This is the Director over a real model in an installed app, which nobody has seen yet. |
| 33 | In LM Studio, eject the model but keep the server on, and press **Direct**. Then stop the server. | First a plain note: copy its words for the session. With the server stopped, the Director's line reads "No server answering at 127.0.0.1:1234 — in LM Studio, start the server from the Developer tab". |
| 34 | Open three projects saved before this week, one made on the other machine if you have one. Export each. | Every clip, title, caption and look as it was, nothing newly missing, and the exports look and sound as before. |

## Part 4: only on the Surface

| # | Do | You should see |
|---|---|---|
| 35 | If you have a network share: import a clip through File Explorer's Network pane (a `\\server\share` path). Then map the share to a drive letter and import from there. | First: "This file is on a network share or online, not on this computer. Copy it to this computer, or map the share to a drive letter, then try again." and nothing imports. From the drive letter it imports, plays and exports. |
| 36 | Import clips from an SD card and from a OneDrive folder. | They import and play. |
| 37 | Right-click the desktop shortcut > **Open file location**, then right-click `3dit.exe` > **Properties** > **Details**. | Product name **3dit** and "Copyright © 2026 3dit". Copy the Product version and the File version for the session. |
| 38 | Windows' **Settings > Apps**: find 3dit, **Uninstall**. Then type `%APPDATA%` in File Explorer's address bar. | 3dit was listed once, as **3dit**, and is gone from the list and the Start menu. In `%APPDATA%\3dit` the `python` folder is gone, and `settings.json`, `logs` and `models` are still there. `%APPDATA%\forge` is untouched. |

## Part 5: last

| # | Do | You should see |
|---|---|---|
| 39 | Mac: quit 3dit, drag it from Applications to the Trash, then in Finder **Go > Go to Folder…** `~/Library/Application Support/3dit` and delete that folder. | 3dit is gone from Applications and Launchpad, and the `3dit` folder is gone. `~/Library/Application Support/forge`, the development app's, is untouched. |
| 40 | Mac, in the development checkout (the one step outside the installed app): the 45-minute blind rating, `npm run eval:rate`, then `npm run eval:report`. | The report at the end. Send it to the session. |

An update over an installed copy (the bar "3dit <version> is out." with
**Download** and **Later**) can only be tried once a later beta exists.

## What the session needs from you

1. **Your download page**, `https://3dit.meme/download` (you are designing
   it in another chat). It must be at exactly that address, because the
   app's **Download** button opens it, and it links the two installers.
2. **After a clean pass and its fixes**: your word for the tag
   `v0.1.0-beta.1`. CI then builds the final installers and keeps a
   **draft** on GitHub, which is now only an archive: nobody is told
   anything by it. The session then puts the two installers on your storage
   with `scripts/publish-downloads.mjs` from your Terminal, and the update
   file last. That is the moment the version is out.
3. **Choices that block nothing**, one line each:
   - whether the old asset library, `assets-v1`, comes down from
     `spyki-a/forge-assets` (it is public and holds the fonts the new one
     leaves out). The app no longer names that repository at all, so it can
     go private or come down once no older build of yours is in use;
   - when the two repositories go private: from that day the pushes' runs
     cost minutes (the Mac one most), and the session can no longer read
     their results without you;
   - GitHub > the repository's Settings > Actions > General > Workflow
     permissions set to "Read repository contents";
   - your sticker pick ("some 2, 3 hundred", your words of 2026-12-01);
   - a line about reports and the update check on 3dit.meme's privacy page
     (the session drafts it; deploying needs your word);
   - 3dit.meme serves its own `wrangler.toml` and `README.md` (no secret in
     them): fixing it redeploys the site, so it needs your word;
   - a key is sent only to an https address or to this computer: the
     session's recommendation is to keep that rule, and it stands unless
     you say you want it changed.
