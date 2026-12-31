# 3dit 0.1.0-beta.2

Thank you for trying 3dit. Read this once first.

## What this is, and what it is not

3dit is a video editor for short videos, made first for weddings and
photography. You cut and arrange your clips, add titles, music, transitions
and captions, or let 3dit build a cut for you, and export a file you can
post.

This is a beta: you will find problems, and that is what we need you for.
It is not signed by Apple or Microsoft, so your computer warns you once when
you first open it (the steps are below). It does not update itself.

Your projects stay on your computer. The app reaches the internet only when
you press something that downloads or sends, with one exception: soon after
it opens, it checks our own downloads.3dit.meme once for a newer version.
You can switch that off (see "Updates").

## New in this version

- **Narration**: **My words, my photos** turns lines you type and your
  photos into posters, on a song or your own voice. **My video** puts
  posters and labels on a video of you talking, and can cut its pauses.
- **Beat sync / Cut to words** cuts videos too, not only photos.
- Cards to choose from for text, colours, looks and clippings; a shadow, a
  glow, a shape or **Printed dots** on a clip; 138 props with sounds.
- **Split vocals and music**, and a volume line you drag on the clip.
- A Settings window with six cards, and a **Notepad** with reminders.
- Many fixes to undo, the timeline, captions, playback and export.

Your older projects open here. A project made here with posters, shapes or
glows needs this version on every computer you open it on.

## Which computers

- **Mac**: a Mac with Apple Silicon (M1 or newer), macOS 14 or newer. There
  is no build for Intel Macs.
- **Windows**: 64-bit Windows 10 or 11 on an Intel or AMD processor. On a
  Windows computer with an Arm processor the app may start, but the AI
  helper says **The AI helper is not available on Windows on Arm yet**.

The app itself is small. The optional downloads are not: the AI helper uses
about 636 MB on a Mac (685 MB on Windows), a speech model 464 MB to 2.9 GB,
and the asset library 52 MB. An 8 GB computer works; more memory helps.

## Download and open

Get the file for your computer from the download page:
https://3dit.meme/download

- Mac: `3dit-0.1.0-beta.2-mac-arm64.dmg`
- Windows: `3dit-0.1.0-beta.2-windows-x64.exe`

**On a Mac**

1. Open the .dmg and drag **3dit** into **Applications**.
2. Open 3dit from Applications. macOS refuses the first time and says
   Apple could not verify that it is free of malware. Press **Done** (on
   macOS 14 the button is **OK**, and Control-click > **Open** may be
   enough there).
3. Open **System Settings > Privacy & Security** and scroll down to the
   Security section. Beside the line about 3dit, press **Open Anyway**.
4. macOS asks once more: press **Open Anyway**, then confirm with your
   password or Touch ID. You do this once; after that, 3dit opens
   normally.

On macOS 15 and later, Control-click > Open no longer skips this. If no
**Open Anyway** appears, or macOS says the app "is damaged", use this as a
last resort: open Terminal (in Applications > Utilities), paste this line,
press Return, then open 3dit again:

    xattr -dr com.apple.quarantine /Applications/3dit.app

The first time you record a voice-over, macOS asks to use the microphone
with the sentence **3dit records voice-overs from your microphone into your
edit.** Allow it if you want to record.

**On Windows**

1. Your browser may first hold the file back as not commonly downloaded.
   In Edge's download list, press the three dots, then **Keep**, then
   **Show more** and **Keep anyway**.
2. Run `3dit-0.1.0-beta.2-windows-x64.exe`.
3. Windows may say **Windows protected your PC**. Press **More info**, then
   **Run anyway**.
4. It asks who it is for: choose **Only for me**.
5. It asks where to install; the folder it suggests is fine. It
   adds 3dit to the Start menu and the desktop.

If the app does not start on Windows, install Microsoft's Visual C++
runtime from https://aka.ms/vs/17/release/vc_redist.x64.exe and try again.

## The first screen

The first time 3dit opens it shows **Set up 3dit**: **All of this is
optional, and nothing downloads until you press it. Help > Set Up… brings
this list back.**

It lists **AI helper (Python)**, **Speech model**, **Asset library**, **AI
models** and **Subject finder**; those that download show their size on
their button. **Graphics and effects are built in:
nothing to download.**

Press **Later** to do it from **Settings** (the gear at the top right)
whenever you like. **Downloads keep going after you close this.**

## Your first edit

Press the **Upload** tile at the top left, then its **Upload** button.
Choose your clips and photos, drag them onto the timeline, then press
**Export** in the **EXPORT** strip.

## The AI helper

The AI helper is a Python of the app's own. It runs on your computer
and turns speech into words, finds the beat, cuts people out of photos,
splits voice from music and looks at your photos for the Director. The
editor works without it.

1. Open **Settings** (the gear) and press **AI helper**.
2. Press **Install the AI helper · 166 MB** (on Windows **Install the AI
   helper · 201 MB**). **Its bar and its X are in EXPORT, under this
   window.** EXPORT is the strip at the bottom of the left column.
3. When it is done, the row says **Running**.

It downloads from github.com (which hands the file over from
release-assets.githubusercontent.com) and files.pythonhosted.org. On a
work or school network those must be allowed.

On Windows, if the row says it **needs Microsoft's Visual C++ runtime**,
install it from the link in the row, then press **Check again**. A strict
antivirus may block the helper; please report it if that happens.

## The speech model and the subject finder

These come after the AI helper, each on its own press.

**The speech model** turns speech into words: **For Transcribe, captions
and Best clips from your own videos.** Choose one of three in
**Settings > Voice models**:

- **Small · 464 MB · fastest** (start with this one)
- **Medium · 1.4 GB · more accurate, slower**
- **Large · 2.9 GB · most accurate, slowest**

Press its button, for example **Get the speech model · 464 MB**. The one
you choose says **used by Transcribe**. Until you have one, Transcribe says
it **needs the speech model**.

**The subject finder**: **Cuts people and things out of photos, for
Narration and for depth moves.** Its button is **Get the subject finder ·
109 MB**, in the setup list.

**Each one downloads only when you press for it, from huggingface.co,
storage.googleapis.com or downloads.3dit.meme. If it fails at an office or a
school, their network may be blocking it.** (huggingface.co hands files over
from \*.hf.co. A proxy has to be set in HTTPS_PROXY.) Three small ones (voice
splitter, face finder, person finder) come with the first press that needs
them.

## The library

The **Asset library** adds fonts, transitions, emoji, titles and sounds.
Open the **Library** tile, then the package button at the top, and press
**Get · 52 MB** beside **Asset library**. The sticker packs and the meme
sound effects are listed under it as **Coming soon**: they cannot be
downloaded yet. Packs download from downloads.3dit.meme, which a work or
school network must allow.

Nothing in the editor needs a pack; they add choices.

## Connecting a model

The **Director** plans an ad with a language model that runs on your own
computer. Nothing is paid per use. The route we have tested is LM Studio
with the model google/gemma-4-e2b:

1. Install LM Studio from https://lmstudio.ai
2. In LM Studio, search for and download **google/gemma-4-e2b**.
3. Load the model in LM Studio.
4. In LM Studio's **Developer** tab, start the server. It listens on port
   1234.
5. In 3dit, open **Settings > AI models** and leave it on **Auto** (or press
   **LM Studio**). Under **LM Studio, llama.cpp or another on this computer**
   the **Server** box already reads http://127.0.0.1:1234/v1. With one model
   loaded the app picks it; with more, pick google/gemma-4-e2b from **choose
   a model…** and press **Check again**.
6. The Director's model line, beside its gear, now names **Local server (LM
   Studio, llama.cpp)** and the model.

If the Director's line says **No server answering at 127.0.0.1:1234 — in LM
Studio, start the server from the Developer tab**, step 4 is not done.

Ollama works in the same place, but we have not tested it.

A hosted model (optional, and it costs money on your own account): press
**Hosted**, put its address in **Server** and your key in **Key**, then press
**Save**. **Your key is sent only to an address that starts with https, or
to a server on this computer. Change the address to use it.**

## What works with nothing installed

Importing, editing, preview, text, **Grid split**, colour and export
all work with no downloads. The Director still builds an ad without a model
or the AI helper: a simpler one, at the recipe's own tempo, and it says so.
**Beat sync / Cut to words**, **Narration** and **One photo** say what to
install when they need it.

Pasting a link (a YouTube video, say) in the **URL** tile needs a small
tool the first time; the app says **downloading yt-dlp (~30MB, first time
only)**.

Photos from an iPhone in HEIC form import on a Mac. Windows cannot read
them: save them as JPEG first.

## Footage on a network share

If a file lives on a network drive, you may see: **This file is on a
network share or online, not on this computer. Copy it to this computer,
or map the share to a drive letter, then try again.** On a Mac, open it
from /Volumes.

## Reporting a problem

Use **Help > Report a Problem…**. The card shows **Report a problem** and
everything that would be sent: **What happened?**, **Email, if you want a
reply (optional)**, the **Version**, the **System**, and, with **Include
the last lines of the log** (on unless you switch it off), up to 200 lines
from the app's log. **This is what will be sent. Nothing is sent until you
press Send.**

Before the log lines reach the card, saved keys become [key], your account's
folders become ~, and most file names become [file] with their ending (so a
clip reads [file].mov). Project and clip titles are not taken out, and a
name with spaces may be only partly caught: read the lines in the card
before you press Send. Your words and your email are sent as you typed
them.

Press **Send**. If it says **The report could not be sent. Press Copy to
keep it, and send it another way.**, press **Copy** (it leaves your email
out) and send it to us another way.

**Help > Show Logs** opens the folder that holds main.log, the app's log.
A screenshot helps.

## Updates

**Settings > Security, updates, logs** shows your **Version**, the switch
**Tell me when a new version is out** (on to begin with) and **Check now**.

When a newer beta is out, a bar at the top says, for example, **3dit
0.1.0-beta.3 is out.** with **Download** and **Later**. Download opens
https://3dit.meme/download in your browser. Nothing installs itself:
download the new file and install it over the old one. On Windows, run the
new installer; on a Mac, replace 3dit in Applications (macOS may ask you to
press **Open Anyway** again). Your settings and downloads are kept.

## Removing 3dit

The app keeps its settings, downloads and log in a data folder of its own:

- Mac: `~/Library/Application Support/3dit`
- Windows: `%APPDATA%\3dit`

**Windows**: open Windows' **Settings > Apps**, find 3dit in the list of
installed apps, and choose **Uninstall**. This removes the app and the AI
helper. Your settings, models and log stay in the data folder; delete that
folder too to remove everything.

**Mac**: quit 3dit, drag it from Applications to the Trash, then delete the
data folder (in Finder, **Go > Go to Folder…**, paste the path above). To
free the AI helper's space but keep the app, use **Remove** in **Settings >
AI helper** instead.

Projects you saved yourself are never touched, on either system.

## Known limits

Already on our list:

- The Director uses your pictures in the order you imported them.
- The Director's brief is not saved with the project, and **Clear** drops
  your own changes to its ad without asking.
- If the AI helper gets stuck, the Director can wait for up to five
  minutes.
- Hindi and Telugu captions are drawn by the app itself. On Windows, a note
  says when they could not be drawn that way.
- **Settings > Telegram**, and **Write it for me** in Narration, come later.
- Cutting a person out of a photo takes about 8 GB of memory for some
  seconds: close other programs first.
- Behaviour behind a proxy, and on managed work computers, has not been
  tried yet.
