# 3dit: the app as it stands, section by section

Written 2026-12-08, at commit 4baaa71 (branch docs-product), from the code and the docs at that commit.
While it was written, the update check, the Report card and the asset packs' download addresses were being moved from the owner's GitHub to the owner's Cloudflare (https://downloads.3dit.meme and https://3dit.meme/download). That move is built (commits 528cbea to aeaff11, 2026-12-08). A person sees one difference: the Report card has lost its line "Or write it on the project's GitHub page."
On 2026-12-09 the owner answered "Shall I build the nine?" with "ill go with your recommendation", and the nine small before-launch items of section 7 were built the same day (commits 8614c95 to 9e3d294, then the session's 40479dc). Every sentence below that they made false was changed in place on 2026-12-09, from the code at e56fff9. The nine are done. On 2026-12-10 the owner installed the build that holds them on the Mac and on Windows ("it landed on both win and mac downloaded and but ive tried"); which of the nine they tried is not recorded.

Who this is for: first you, the owner. Then the assistant that builds https://3dit.meme from it. Every section stands on its own. Every line under "The website may say" is true today. *(2026-12-16: one exception, 4.4's, which is written for the day 0.1.0-beta.2 is released: the sticker packs and the meme sounds read Coming soon from that version, and the site changes that day, not before.)* Where a reader's report and the code disagreed, the code decided.

*(2026-12-24: UI Round 1 is in this file: cards to choose from in the Text, Colour cards, Looks, Newspaper clipping and Card ring tiles, mixed colour cards, two tiles off the panel, and props that come inside the app (78 then, 138 since 2026-12-26). Built 2026-12-23 and 2026-12-24 (commits 072cf64, 34a8318, bcbf566, 1a5407a, 16eaaf8, 8cf334b, 0d38951) for 0.1.0-beta.2, not released: the public 0.1.0-beta.1 has none of it. A sentence that starts "From 0.1.0-beta.2" is about that version. In the "website" lines, whatever is marked "from the day 0.1.0-beta.2 is released" waits for that day, as 4.4's does. None of it has been tried in an installed app, nor by hand on Windows.)*

Words used here:
- **the panel**: the column of tiles on the left of the window (in code, "the Shelf").
- **the AI helper**: the optional Python download that does beats, transcription, depth and face finding.
- **a language model**: a chat model the person runs on their own computer (LM Studio or Ollama), used only by the Director, Find graphics (in the transcript) and Best clips.
- **the asset library**: the free 52 MB download of fonts, transitions, emoji, titles, sounds and props. From 0.1.0-beta.2 the app also carries 138 props of its own, which are not part of this download (4.4).
- **CI**: the automatic test machines, one Mac and one Windows, that run all the tests on every push.
- **unit-tested**: tests of the logic, with no video made. **render-checked** (or render-tested): a test that really makes a video file with ffmpeg and measures it. **mutation-checked**: the test was shown to fail when the bug was put back.
- **proxy media**: smaller copies of big videos, used only for playback. **in-point**: where a clip starts inside its file. **LUFS**: the unit for loudness. **AV1**: a video format the older Windows ffmpeg cannot read. **notarised**: checked and stamped by Apple, which costs a paid account.

**Your questions, in one line each** (the detail is in the section named):
- **The panel**: Strip flashes hidden, Narration moved to the end, the 8 built-in transitions in the Transitions drawer: done 2026-12-09; as an update, regroup into four labelled groups (section 5).
- **Library**: the Transitions drawer is never empty (done 2026-12-09); as updates, click to place, emoji found by word, moving previews, then sections (6.1).
- **3D props**: the On/Off switch is gone (done 2026-12-09); it is still six flat pictures on business words; props that pop on wedding words come as an update (6.2). *(2026-12-24: from 0.1.0-beta.2 the tile is gone, the button is in the Library's Props drawer, and it places 138 pictures that come with the app, wedding words among them; still flat, still with no pop: 4.14.)*
- **Transitions**: one list, the 8 built-ins first (done 2026-12-09); the separate tile goes in the regroup (6.2).
- **Strip flashes**: hidden for 0.1 (done 2026-12-09); rebuild it as "Flash accents" inside Beat sync as the first update (6.3).
- **Beat sync and Cut to words**: Add music puts the song on the timeline (done 2026-12-09); word cuts work on English lyrics only (6.4).
- **Depth / Parallax**: the wait lines corrected (done 2026-12-09); a "Bake this photo" button is the first depth update (6.5). *(2026-12-23: from 0.1.0-beta.2 the tile is hidden until that button is built: 4.7.)*
- **Before the launch in all**: the nine code items are built (2026-12-09). The installers were built again from them and put on your storage the same day. The website and its download page went live on 2026-12-09 (`https://3dit.meme`). Left: your one run of the check list on the installed app, about 2 days (section 7).

---

## 1. What 3dit is

3dit is a video editor for Mac and Windows for short videos: reels, shorts, ads. It is aimed first at wedding and photography people. Beside a normal multi-track editor it has tools that build a whole edit for you: an ad from your photos and a song, photos cut to the beat, a reel from one photo, clips from a long talk, captions from your words.

The one promise that holds it together: **it runs on your own computer, and nothing is paid per use.** There is no account, no subscription in the app, no credits, and no watermark.

What that promise does and does not mean:
- It **does** mean: editing, the AI parts and the export all run on your computer. Nobody charges per caption, per export or per minute. The one exception is a person who chooses a **Hosted** model in Settings: that server then receives the Director's photos (for its look at each picture) and brief, the words spoken in clips when graphics are looked for (Direct and Find graphics), and Best clips' transcript text.
- It **does not** mean "never online". The app checks once for a new version about 15 seconds after it starts (you can switch this off). Every optional download (the AI helper, the speech models, the asset library, the link downloader) needs the network once, when you press it; the link downloader is also fetched again inside a link press once it is two weeks old (4.2). A video link needs the network. A problem report is sent only when you press **Send**.
- It **does not** mean "everything is in the installer". The installer holds the editor. Captions, beat finding, depth and the asset library are separate free downloads, each with its size shown before you press.
- The Director's best mode needs a language model that the person installs themselves (LM Studio is the one tested). If they choose a hosted model instead, that costs money on their own account.

---

## 2. Where it stands today, in one screen

Marks: **solid** · **works, with limits** · **thin** · **confusing** · **not built**. "Solid" means solid in the code and in automated tests; see the three sentences under the table.

| part | mark | why, in about five words |
|---|---|---|
| Upload | works, with limits | imports well; no HEIC (on a Mac, HEIC imports from 0.1.0-beta.2), no trim |
| URL | works, with limits | real links ran; refresh built, untried for real |
| Best clips (inside URL) | works, with limits | built end to end; picks unrated |
| Narration | not built | last tile, says "soon" (from 0.1.0-beta.2 it makes posters of your lines, photos and videos, on the beats of your song or on the words of your voice, and puts posters and labels on a video of you talking; writing from a topic is not built) |
| Library | works, with limits | mostly empty until download; clumsy browsing (from 0.1.0-beta.2, 138 props of the app's own need no download, and each lands with a real recorded sound) |
| Transcript | works, with limits | jump, trim, correct; needs helper |
| Director | works, with limits | always builds; quality never rated |
| Depth / Parallax | thin | a switch, cannot bake alone (tile hidden from 0.1.0-beta.2) |
| Beat sync / Cut to words | works, with limits | photos only (videos too from 0.1.0-beta.2); needs the helper |
| Transitions | works, with limits | 8 built in; same as Library's drawer |
| One photo | works, with limits | needs helper; length = song clip |
| Grid split | works, with limits | render-checked; a few seconds only |
| Strip flashes | hidden for 0.1 | wrong moment on video footage |
| Film strip | thin | plain slide, ignores the music |
| 3D props | thin | six flat pictures; not 3D; no switch (from 0.1.0-beta.2 no tile: in the Library's Props drawer, with 138 pictures) |
| Text | solid | one click, deep editor (from 0.1.0-beta.2, opens on 43 cards) |
| Colour cards | thin | black card covers the picture (from 0.1.0-beta.2, under any words already there, with 30 colours, 12 mixed shades and 8 glows to choose from) |
| Grade (Looks from 0.1.0-beta.2) | solid | real adjustment layer, render-tested |
| Newspaper clipping | works, with limits | four looks, drawn pages (from 0.1.0-beta.2, chosen on cards) |
| Card ring | works, with limits | exported once by the owner; no automated export test |
| Timeline, preview, canvas | works, with limits | full editor; no proxies, markers |
| Trimmer dock | works, with limits | rich; no trim before timeline |
| Keys & curves tray | works, with limits | keys for few properties |
| Undo, shortcuts, Edit menu | solid | 100 undo steps |
| OUTPUT and captions | works, with limits | deep; needs about 630 MB downloads |
| EXPORT | solid | mp4/mov, up to 4K, queue |
| Reframing to 9:16 | works, with limits | follows faces; needs helper |
| Settings | works, with limits | two "coming with Narration" rows ("coming later" from 0.1.0-beta.2); from 0.1.0-beta.2 a window with six pages |
| Notepad | from 0.1.0-beta.2 | reminders, a calendar and notes for the whole app; reminders show only while 3dit is open |
| First-run setup card | works, with limits | honest sizes; its lines true |
| Help, Report, log | works, with limits | receiver live; Send never pressed |
| Saving and crash recovery | solid | autosave every minute; from 0.1.0-beta.2, Open, New and Recover ask first |

What has been run for real is little: **you installed 3dit on the Mac and on Windows on 2026-12-10**, from the two installers on the download page ("it landed on both win and mac downloaded and but ive tried", and "it was well"), and the tag v0.1.0-beta.1 was pushed on that word. Those installers were built on 2026-12-09 from the commit that holds the nine (e56fff9), put on your storage and read back by their checksums. Which steps of the check list (docs/CHECKLIST.md) you ran is not recorded, so no step of it counts as passed, and nobody else is known to have installed it. Before that you tried "some" of an earlier list in the development app on the Mac and nothing on Windows. So every "works" above still rests on automated tests (8,183 passing on the Mac at 40479dc, CI green on Windows and macOS at e56fff9) and on a test page with services faked, with your one report from the installed app beside them. No speed, quality or accuracy figure exists for the installed app, and the Director's blind quality rating and Best clips' ten-link rating have never been done.

---

## 3. What it runs on, and what it downloads

**The computers** (docs/TESTERS.md, electron-builder.yml `mac.target` dmg arm64, `win.target` nsis x64):
- Mac with Apple Silicon (M1 or newer), macOS 14 or newer. No Intel build.
- 64-bit Windows 10 or 11 on Intel or AMD. On a Windows Arm computer the app may start, but the AI helper says it is not available.
- Memory: TESTERS.md says 8 GB should be enough; nobody has measured it on any build, so the site should not state a minimum yet.

**The launch**: 0.1.0-beta.1, a public beta, on 25 December 2026, downloaded from https://3dit.meme/download.

**Contact**: inside the app, Help > Report a Problem. Outside the app: not decided yet; you choose an address before the site goes up.

**The app**: version 0.1.0-beta.1, named 3dit [package.json; electron-builder.yml]. Files: `3dit-0.1.0-beta.1-mac-arm64.dmg` and `3dit-0.1.0-beta.1-windows-x64.exe`. Their sizes were not measured in anything read for this file: read them from the built files before writing the download button. The installer carries the editor and two Noto fonts; everything below is optional. From 0.1.0-beta.2 it also carries the 78 props of 4.4, about 5 MB.

**What a person meets on first open**:
1. The system's warning (below), and Open Anyway / Run anyway.
2. The "Set up 3dit" card: every row optional, each with its size; **Later** closes it.
3. Import, editing, text, Grade, Grid split, the 8 built-in transitions and export work at once, with nothing installed. Titles do not: the 50 title templates come with the asset library. From 0.1.0-beta.2 the props in the Library work at once too.
4. Beat sync and One photo build nothing until the AI helper is installed, and say so.
5. Captions need the AI helper and a speech model first.

**Each optional download** (pressed by the person; nothing downloads by itself):

| download | size | unlocks | from |
|---|---|---|---|
| AI helper (Python) | 166 MB download on Mac, 201 MB on Windows; about 636 / 685 MB on disk | transcribing, beats, depth, face following, photo measurements for the Director | github.com, files.pythonhosted.org |
| Speech model | Small 464 MB, Medium 1.4 GB, Large 2.9 GB | transcripts, captions, Cut to the words (also needs the AI helper) | huggingface.co |
| Subject finder | 109 MB ("Get the subject finder · 109 MB") | the cut-out of the person for depth, One photo and text behind a person | huggingface.co |
| Depth model | about 27 MB, fetched at the first depth bake, no row of its own | depth layers | huggingface.co |
| Face finder | 1.1 MB, on first use | Follow the subject, Reframe to 9:16 | storage.googleapis.com |
| Voice splitter | 59 MB, on the first Split vocals and music. From 0.1.0-beta.2 | the Vocals and Music lanes of a clip (also needs the AI helper) | the owner's download host |
| Asset library | 52 MB | 47 fonts, 412 transitions, 1,239 emoji, 50 titles, 23 sounds and 6 props (src/shared/assets/pack.ts:70; props by scripts/stage-library.mjs, `COPIED`). From 0.1.0-beta.2 five of its six props give way to the app's own pictures of the same name (brain, coin, fire, rocket, target); only its holographic badge still shows, under **More** | the owner's download host |
| Ten sticker packs | each its own size, about 215 MB together as the app shows sizes, 636 stickers | meme stickers by category | the owner's download host. Held from 0.1.0-beta.2: they read **Coming soon** until you release them (2026-12-16, `2e72e1b`); 0.1.0-beta.1 still offers them |
| Meme sound effects | 6 MB (as the button shows it) | meme sounds | the owner's download host. Held from 0.1.0-beta.2 like the sticker packs: **Coming soon** until you release it; 0.1.0-beta.1 still offers it |
| yt-dlp (the link downloader) | about 30 MB, on the first link download, and again inside a link press when the copy is over 14 days old or yt-dlp itself fails (4.2) | every URL tile download | github.com/yt-dlp, checked against its published checksum (src/main/ingest/binary.ts, fresh.ts) |
| A language model | not downloaded by 3dit | the Director's planning and copy, Best clips' titles and reasons | the person installs LM Studio or Ollama themselves |

**What the app sends and fetches by itself**: only two things. (1) The update check, once, about 15 seconds after start, switchable off in Settings (src/shared/update.ts, UPDATE_LAUNCH_DELAY_MS). It reads one small file on the owner's own storage, https://downloads.3dit.meme/latest.json, and nothing on GitHub. (2) When the setup card first opens it asks this same computer whether LM Studio or Ollama is running (addresses 127.0.0.1; nothing leaves the computer). **This was not all of it in 0.1.0-beta.1** (found 2026-12-25): inside the AI helper, two of the libraries it is made of reported to their makers by themselves, onnxruntime to Microsoft (the processor, the system, a hashed device number, a model's file name) and mediapipe to Google (seen while faces were being found; what it sends was not read). No picture, sound or word of a person's was in what we know of. Both are off from 0.1.0-beta.2 (`8c9adf9`, `4bc8d0a`; docs/SECURITY.md §27). Everything else happens on a press: the downloads above, a link (which may first fetch a newer yt-dlp, 4.2), a report's **Send** (to https://3dit.meme/api/report, src/shared/report.ts:20), and model servers the person sets up.

**No paid signing**: the Mac build is signed "ad hoc" (no Apple Developer certificate) and not notarised by Apple; the Windows build is not signed. A person meets:
- Mac: "Apple could not verify..." on first open. Fix: System Settings > Privacy & Security > Open Anyway (TESTERS.md). This may come back after each update.
- Windows: the browser may hold the file ("Keep anyway"), then "Windows protected your PC" > More info > Run anyway.
None of this has been seen on a real installed build yet.

**No self-update**: when a newer version exists, a bar says "3dit <version> is out." with **Download** (opens the web page) and **Later**. The person installs the new version over the old one by hand. Today no release exists for it to compare against, so the bar cannot appear until the first one is published.

---

## 4. Section by section

The panel's tiles are listed in the order they had before 2026-12-09 (src/renderer/src/components/shelf/tools.ts). Since then Narration (4.3) is last and Strip flashes (4.12) is hidden for 0.1, so a person sees **eighteen tiles**: Upload, URL, Library, Transcript, Director, Depth / Parallax, Beat sync / Cut to words, Transitions, One photo, Grid split, Film strip, 3D props, Text, Colour cards, Grade, Newspaper clipping, Card ring, Narration. The registry still holds nineteen; one more square in the folded strip is the house icon that goes back to all tiles.

*(2026-12-23: from 0.1.0-beta.2, built and not released, a person sees **sixteen tiles**: Upload, URL, Library, Transcript, Director, Beat sync / Cut to words, Transitions, One photo, Grid split, Film strip, Text, Colour cards, Looks, Newspaper clipping, Card ring, Narration. Depth / Parallax (4.7) and 3D props (4.14) are hidden, as Strip flashes is, and Grade is now called Looks (4.17). The registry still holds nineteen; the hidden three are `HIDDEN_TOOLS` in tools.ts.)*

*(2026-12-23: the five tiles with cards, Text, Colour cards, Looks, Newspaper clipping and Card ring, all work one way from 0.1.0-beta.2. A click on a card only chooses it. The one button at the top adds the chosen card at the playhead, over the picture (a colour card goes under any words already there). A double-click on a card, or Enter on it, adds it at once. The first card is chosen when the tile opens and is what the button always made. Looking through the cards leaves nothing on the timeline and no undo step; an added card is one undo step, and a double-click on the button adds one clip, not two. The choice is not saved: leaving the tile goes back to the first card. [src/renderer/src/components/shelf/CardPanel.tsx, panels.tsx, src/renderer/src/components/ui/CardGrid.tsx])*

### 4.1 Upload

**What it is**: the media pool: an **Upload** button and a grid of every photo, video and sound in the project, with folders that live only in the project.

**How you use it**
1. Press the **Upload** tile, then **Upload**, or drop files or whole folders on the panel.
2. Drag a thumbnail onto the timeline, or double-click it to add it to the first track of its kind.
3. To get words: hover a video or sound and press its captions button; a percent chip shows while it runs.
4. Right-click for **Add to timeline**, **Transcribe**, **Relink…**, **Show in Finder** / **Show in Explorer**, **Move to**, **Remove from project**.
5. **New folder** sits at the right of the MEDIA heading; drag tiles onto a folder.

**How it works**: the file picker accepts common video (mp4, mov, mkv, avi, webm, m4v and more), audio (mp3, wav, aac, flac, m4a, ogg, opus and more) and images (jpg, png, webp, avif, tiff, gif, bmp; a GIF comes in as a still of its first picture, not animated, from 0.1.0-beta.2, where in 0.1.0-beta.1 a GIF on the timeline failed every export). A dropped folder becomes a project folder; nothing on disk moves. Transcribe sends the file to the AI helper's Whisper, which finds the language by itself and gives word timings. [src/renderer/src/components/MediaPool.tsx, src/shared/media.ts, src/main/dropFolder.ts]

**What it needs**: nothing for import and folders. Transcribe needs the AI helper and a speech model.

**Where it stands**: works, with limits. Import, folders, remove and relink have unit tests; transcription runs real Whisper in tests where models are present, and you tried the speech models on the Surface in development ("everything landed as expected"). Never used in an installed app. iPhone HEIC photos are refused in 0.1.0-beta.1 (save as JPEG first); from 0.1.0-beta.2 a Mac converts them with its own image tool, and on Windows they are still refused, with one plain sentence. From 0.1.0-beta.2 the files an import could not take make one notice, not one per file. Selecting a pool item does nothing; there is no trim before the timeline, no sort, no search.

**The website may say**: Bring in photos, video and music with a button or by dropping a whole folder; folders only organise the project and never move your files. Transcribe any clip on your own computer after installing the free AI helper and a speech model.

**The website must not say**: "Imports every photo from your phone" (HEIC is refused on Windows, and on a Mac until 0.1.0-beta.2). "Trim before you add to the timeline" (not built). "Transcription with nothing to install."

### 4.2 URL (with Best clips inside)

**What it is**: paste a video link, or choose a long file of your own, and take it into the project: the whole video, just its sound, a typed stretch, or just the words you pick. Best clips also lives here.

**How you use it**
1. Press the **URL** tile and paste into "Paste a video link". A playlist, channel or feed link is refused.
2. Choose **Video**, **Audio**, **Instrumental** or **Vocal**; for video the chip opens 4K, 1080p, 720p, 480p; for sound, m4a or mp3.
3. Optional "Just a part of it": type From and To, then **Fast cut** or **Exact cut** (the slower one, marked so on screen).
4. Press **Download**. The first time, it fetches the downloader (about 30 MB). Progress shows under EXPORT; when the downloader is fetched again first, the row says so ("getting the newest yt-dlp").
5. Or press **Get transcript**: the video's YouTube captions open beside the picture. Click or shift-click rows, then **Clip download** to download only that stretch, with its words ready for captions. **Add another clip** for the next one.
6. No captions? **Transcribe with Whisper** downloads only the sound and transcribes it on your computer.
7. Or press **Choose** to use your own file: transcribe it, pick words, **Clip it** (nothing is downloaded).

**How it works**: yt-dlp does the download, picking the quality without AV1 (the older Windows ffmpeg cannot read AV1). Exact cuts re-encode at the marks; fast cuts copy and trim on the timeline. YouTube captions are read from YouTube's own caption format; machine-translated tracks are never used. Instrumental and Vocal are split after downloading by a simple centre/sides trick in ffmpeg (Vocal is an emphasis, not a clean isolation), because the AI separator (Demucs) is not in the AI helper download. From 0.1.0-beta.2 the real split is on the timeline instead: right-click any clip with sound, **Split vocals and music** (4.20). [src/renderer/src/components/IngestPanel.tsx, src/shared/ingest/, src/main/ingest/, src/main/stems.ts]

**What it needs**: the network. Download, Get transcript, Clip download and the parts need nothing installed. Transcribe with Whisper needs the AI helper and a speech model.

**Where it stands**: works, with limits. On 2026-10-13 your ten real YouTube links ran through it in development: 8 of 8 caption links landed each clip as exactly its words; both no-caption links said so at once (docs/CLIPS.md §3b.9). Never run in an installed app; the first downloader fetch on a clean Windows machine is untested. **The downloader refreshes itself** (since 2026-12-09, 8614c95, bc39f2f, 9e3d294, 40479dc; src/main/ingest/fresh.ts, binary.ts), only inside a link action the person pressed (2026-12-26: in the development app alone, also inside a link sent from the person's own phone, 4.24), never at launch or in the background: a copy over 14 days old (or whose date cannot be read) is fetched again first, once a run of the app, in one try, so offline a stale copy runs at once; when yt-dlp itself fails (not for want of a network), a newer one is fetched and, if it is another version, the action is tried once more. A release that will not start never replaces a working copy; a copy that is already the newest is not downloaded again; a copy named by FORGE_YTDLP is never touched. On Windows the new copy's rename is tried up to four times, under a second in all, in case a virus scanner holds it; a refresh while another download runs that copy keeps the old one, and the action carries on. Tested with a stand-in, never against a real release in the app, and the Windows rename only on CI's machine, never on the Surface.

**The website may say**: Paste a YouTube link, choose 4K, 1080p, 720p or 480p, or take just the sound as m4a or mp3; it lands on your timeline. Download only the part you need, by times or by picking the words from the video's captions. No captions? Transcribe the sound on your own computer with Whisper (after the free AI helper and a speech model).

**The website must not say**: "Works with any site" (only YouTube was run for real). "AI vocal / instrument separation" (it is a centre/sides split). "Download chapters" or "several clips in one download" (not built). "Downloads always work" (a refresh helps only once yt-dlp itself has caught up with YouTube, and it has never run in an installed app).

**Best clips, the six blocks**
- **What it is**: from a talk's words, finds the stretches most worth posting and gives one card each; **Clip it** puts one on the timeline at the chosen shape with captions.
- **How you use it**: 1. Get the words (**Get transcript** or **Transcribe with Whisper**). 2. Set How many (1 to 4, or Custom up to 10), Duration (1 to 4 min), Size (16:9, 9:16, 1:1), Captions (One look, Smart 2, Smart 3, Custom), Music, Transitions. 3. Press **Analyse**. 4. On a card press **Clip it**.
- **How it works**: the talk is cut into windows on sentence ends and scored by six signals (YouTube's "Most replayed", word density, sentence endings, hooks, quiet); then one question to the language model if one is set up. Times always come from the windows, never from the model. With no model the signals pick, and the card says "Picked from the talk's own signals". [src/shared/bestclips/, src/renderer/src/components/tools/BestClips.tsx]
- **What it needs**: words first. Picking works with nothing; titles and reasons need a language model; following the speaker and music fitting need the AI helper.
- **Where it stands**: works, with limits. Built end to end and render-checked on CI, but its quality test (ten real links rated by you, at least 7 with a card worth posting) has never been done.
- **The website may say**: Paste a YouTube talk or podcast link (one with captions, or any video once the free AI helper and a speech model are installed) and get 1 to 10 suggested clips of 1 to 4 minutes, picked from its words. The picking works without a language model; connect a local one for titles and reasons. **Must not say**: "finds your viral moments" or any hit rate; "adds B-roll" (not built).

### 4.3 Narration

*(2026-12-27, for 0.1.0-beta.2, built and not released: the tile is a tool. It opens on "My words, my photos", which works, and "Write it for me", marked "Coming soon". In the first a person types lines, one for each poster, and adds photos; 3dit cuts the people out (with the free AI helper and the subject finder; without them the photo is printed whole), prints them in dots, and sets each line in one of twenty designs with one word big. Word, picture, design, background, colours, dots and time can be changed for each, before and after Build, and all of it lands as ordinary clips. It never writes or changes a word. Its limits: thirty posters. (2026-12-27, later:) the posters can change on the beats of a song the person adds, or with the words of a recording of their voice, whose words can also be taken as the lines; a song that is too short repeats to the end, and one under a voice is turned down. The photos go to the lines in the order they were added; Match photos, with an AI model that sees pictures, picks one for each line instead, and about one in three still does not fit. For the website that day, the owner's word needed: "Type your lines, drop your photos, and 3dit makes them into printed posters that move, one for each line." The website must still not say that it writes the lines, or that it speaks them.)*

*(2026-12-28, for 0.1.0-beta.2, built and not released: a second card, "My video". A person adds a video of themselves talking; the free AI helper hears it on their own computer, about one line in three becomes a poster while it is said, a few get a label beside the face, and the captions stand in one row under the chin and rest while a poster says the words. They can be the picture on the poster themselves, moving, cut out and printed in dots. A photo's place on any poster can hold a video too. What the page chose can be changed on every line, before and after Build. Its limits: it needs the AI helper, a speech model and one person who is seen; words that were not heard clearly are put on no poster until the person has checked them; the video itself is not cut, but for one press, "Cut them", that takes out its long pauses (where nobody is heard for about .7 seconds or more; one Undo; it leaves a pause rather than cut a quiet word). For the website that day, the owner's word needed: "Drop in a video of you talking. 3dit hears it and puts moving posters on the lines that matter.")*

**What it is**: a placeholder. The tile shows "soon"; pressing it opens two sentences ("Topic and length in, narration and a cut out. …") and a "not built yet" badge.

**How you use it**: you cannot. Its hover text, on the home grid and in the folded strip, reads "Coming soon: give a topic; the edit is written and assembled for you".

**How it works**: nothing behind it. Its panel says the keys "are in Settings", but the Settings rows for **Hosted voice** and **Pexels** are greyed with no fields. [src/renderer/src/components/shelf/panels.tsx:27-37]

**What it needs**: would need a language model, a voice and a Pexels key. The local voice (Kokoro) is not in the AI helper download.

**Where it stands**: not built. Since 2026-12-09 (3a2bea1, bf34748) it is the last tile, marked "soon", so it is no longer one of the first things a new person presses.

**The website may say**: Coming later: Narration. Give a topic and a length, and a narrated cut is assembled for you.

**The website must not say**: anything that implies Narration works in the beta; "local voiceover included".

### 4.4 Library

**What it is**: the box of things you place, in seven drawers: Fonts, Props, Stickers, Transitions, Titles, SFX, Graphics.

**How you use it**
1. Press **Library**. It opens on Stickers. On a fresh install a list headed "Asset packs" opens by itself and the drawer says "Nothing here." (from 0.1.0-beta.2 it says "Emoji come with the asset library.")
2. Press **Get · 52 MB** on "Asset library". The drawers fill. (From 0.1.0-beta.2 the ten sticker packs and Meme sound effects below it are one row, "10 sticker packs and 1 sound pack", with one greyed **Coming soon**, until you release them; 0.1.0-beta.1 still offers Get on them.)
3. Pick a drawer chip; type in "Search the library".
4. Drag a tile onto the timeline or the picture. A transition must be dropped within half a second of a cut.
5. Clicking a sound plays it and opens it in the Trimmer, where "Add at playhead" places it. Clicking a Graphics tile places it. Clicking a built-in transition applies it to the selected clip (4.9). Clicking any other tile does nothing. (From 0.1.0-beta.2 a click on a library transition applies it like a built-in.)
6. From 0.1.0-beta.2, **Props** holds 138 pictures that come with the app, with nothing downloaded, under thirteen headings: Hype (9), Reactions (12), Money (10), Ideas (8), Tech (23), Creator (18), Celebrations (6), Food (10), Style (8), Home and shop (9), Nature (9), Life (8), Travel and sport (8). Any other prop comes last, under **More**. Typing in the search takes the headings away; a group's name finds its pictures ("tech" finds the 23). A prop dragged in lands small, at 0.4 of the picture. Over the pictures is **Place props on spoken words** (4.14).
7. From 0.1.0-beta.2, in Props and Graphics the list of asset packs is under the pictures. The package button at the top brings that list into view first; pressed again with the list in view, it closes it. A double-click on it, or on a pack's **Get**, counts as one press, so Get no longer cancels its own download.

**How it works**: the drawers list what the downloaded packs hold. Search looks at names and tags in the open drawer only. Previews are still pictures. Font tiles are only samples. From 0.1.0-beta.2 the app's own props are always listed, with or without a pack; if they are missing from a copy the drawer says "The props that come with 3dit are missing from this copy. Install 3dit again to bring them back." [src/renderer/src/components/Library.tsx, src/shared/assets/catalog.ts, pack.ts]

**What it needs**: nothing for the 10 Graphics (counter, bars, steps, quote, ring, keyword, lower third, timeline, before and after, versus) and the two Noto fonts, and from 0.1.0-beta.2 the 138 props. Everything else needs one free download. No AI.

**Where it stands**: works, with limits. Pack install, the catalogue scan and the drop routes have tests; pack v2 was fetched from its published address by the session and its checksum matched (docs/ASSETS.md). No pack install from an installed app has been reported. The first screen (Stickers) is empty; the Transitions drawer is not, since 2026-12-09 (4.9); the 1,239 emoji cannot be found by a word (they are named by their code); transitions show as grey mask pictures with names like "twirl 13". *(2026-12-24: the 78 props were made for the app in Blender from plain shapes. No company's logo is among them, on purpose. They are flat pictures of 3D-rendered objects, not 3D, and they do not move. One is render-checked in an export, small and to the upper right, from an ordinary folder and from one with non-Latin letters (tests/integration/appPropRender.int.test.ts). The built app was started in real Electron with an empty library: all 78 were listed from the app's own folder, and those in view loaded. Not tried: an installed app, Windows by hand, and dragging a prop onto the timeline in real Electron.)*

**The website may say**: A free library of 47 fonts, 412 transitions, 1,239 emoji, 50 title templates, 23 sound effects and 6 props, in one 52 MB download inside the app. Ten animated graphics work with nothing downloaded. Sticker packs and meme sound effects: coming soon. *(2026-12-16: this list is written for the day 0.1.0-beta.2 is released, in which the ten sticker packs and the meme sounds read Coming soon until you release them. Until that day the public version is 0.1.0-beta.1, which still offers them, so the site keeps its sentence "Ten sticker packs (636 cut-out meme stickers, including Telugu and Hindi packs) download one by one, so you fetch only what you use." and changes on that day, not before.)* *(2026-12-24: from that same day it may add: "138 props come inside the app, with nothing to download: food, fashion, home, nature, family, travel, money, tech, celebrations and more." Not before.)*

**The website must not say**: from the day 0.1.0-beta.2 is released, that the sticker packs or the meme sounds can be downloaded (they read Coming soon until you release them). "Search thousands of stickers" (emoji cannot be found by word). "Preview transitions before applying" (still pictures only). "Hundreds of fonts" (47). "Everything included" (it is a download). "3D props library" (6 still pictures; from 0.1.0-beta.2, 78, still flat and still not moving). "Music library" (there is none).

### 4.5 Transcript

**What it is**: the words spoken in the selected clip, as rows beside the picture: jump, trim the clip to a run of words, fix misheard words.

**How you use it**
1. Select a clip that has a transcript; press **Transcript**.
2. Click a row to jump; shift-click to extend, or drag Start and End.
3. Press **Cut to these words**. One undo puts it back.
4. Press **Edit** to fix a word; captions follow.
5. At the bottom, "Listen for": names to expect, then **Transcribe again with these words**.

**How it works**: the cut changes only the clip's in-point and length. "Listen for" is passed to Whisper as a hint. [src/renderer/src/components/TranscriptPanel.tsx, src/shared/edit/clipIt.ts]

**What it needs**: reading, cutting and fixing need nothing. Making a transcript needs the AI helper and a speech model (or a YouTube link's captions).

**Where it stands**: works, with limits. Tested; the panel was read on the test page only. The tile itself is only a line and a button; three doors (this tile and two toggles in URL) open the same panel. It keeps one run of words; it cannot delete words in the middle or remove fillers. **Transcribe again** replaces your fixes.

**The website may say**: See every word spoken in a clip and click a word to jump there. Pick a run of words and trim the clip to exactly them, in one press, undoable. Fix a misheard word and the captions follow; give it the names to expect (the couple, the venue) before it listens.

**The website must not say**: "Edit video by editing text" or "like Descript". "Removes filler words and silences."

### 4.6 Director

**What it is**: a brief plus your photos and the song on the timeline become a finished short ad on the timeline in one press, as one undo step.

**How you use it**
1. Put a song on an audio track (optional).
2. Open **Director**; type in **Product** (the only required field). For a wedding, the couple's names go here; the panel does not say so.
3. **Recipe**: Auto, or Wedding highlight, Product reveal, Energy, Trailer, Fashion / perfume.
4. Optional under **More**: Benefit, Audience, Tone, Call to action (its grey hint: "Leave empty for none"), Length (6 to 90 s), Language.
5. Under "Your pictures, in order", **Leave out** any picture.
6. Press **Direct**. On 0.1.0-beta.1 there is no Stop; from 0.1.0-beta.2 an X beside its stage, "Stop directing", ends the wait and places nothing. **Direct again** replaces the ad; **Clear** takes back its own work.

**How it works**: the AI helper finds the song's beats and measures each photo (sharpness, exposure, near-duplicates). A language model, if one is running, picks the recipe and the hero photo, chooses the shots and writes short headlines; its answer is checked and repaired, and if it cannot be used the app builds a "standard cut" from the recipe alone. Never nothing. The app's own code then times every shot to the beat, grades, adds sound design from the library and draws short 3D moments (zoom punch, whip blur, light burn, depth push). At most 12 shots; pictures stay in import order. From 0.1.0-beta.2, with more than twelve pictures and no model, the standard cut takes twelve spread over the whole set, the first and the last always in (before, the first twelve). [src/shared/director/, src/renderer/src/store.ts]

**What it needs**: nothing for a standard cut. Beats and photo measurements need the AI helper. The planning and headlines need a language model (tested: LM Studio with google/gemma-4-e2b; Ollama untested this beta). Sound design needs the asset library.

**Where it stands**: works, with limits. Heavily unit- and render-tested; with nothing installed it still renders a playable ad of the asked length (tests/integration/degraded.int.test.ts). Model runs happened through a test rig, not the app: 10 of 10 plans landed on synthetic media, a median of 11.2 s a plan, and one real four-photo run in 8.5 s on your Mac (docs/EVAL.md). Never run in an installed app or with a model inside the real app; its quality has never been rated. Since 2026-12-09 (de76b36, bc39f2f) an empty Call to action means none: the model is not asked for one, the end card shows the product alone (for a wedding, the couple's names), and a line the model writes on the call-to-action shot anyway is dropped [src/shared/director/run.ts `briefFor`, validate2.ts, apply2.ts `endCardText`]. That guard clears only the shot whose role is the call to action, so a model could still write one on another shot; no ad has been made by a real model with the box empty. The wedding swell sound is not in the library pack (sfxx/cinematic is left out), so a wedding ad has no swell.

**The website may say**: Type one line, add your photos and a song, press Direct: 3dit builds a whole ad on your timeline. With the free AI helper it is cut to the song's beats; without it, to the recipe's own tempo. Five recipes (Wedding highlight, Product reveal, Energy, Trailer, Fashion / perfume) or let the model choose. It works without any AI installed (you get an ad from the recipe alone, and it tells you so); with a model on your own computer it plans the ad and writes the headlines. Everything it builds is ordinary clips, and one Undo takes the whole ad back.

**The website must not say**: "Ads like Apple and Nike" or any quality claim (never rated). "Ready in seconds" (never timed end to end). "Works with Ollama". "Picks your best photo" without saying it needs the AI helper. "Works out of the box with AI" (the person sets up LM Studio and picks the model by hand; from 0.1.0-beta.2 the app picks it only when exactly one is loaded and none is chosen). "Arranges your story" (it never reorders pictures).

### 4.7 Depth / Parallax

**Hidden from 0.1.0-beta.2** since 2026-12-23 (1a5407a), built and not released: no tile on the home grid or in the folded strip. The tile built nothing, so nothing a person could make is lost. Its switch is Beat sync's own **Depth parallax** checkbox (4.8), which says what it takes. What only the tile said is now a note over One photo's button (4.10). **Camera > Depth** and **Put behind the subject** are in the Trimmer as before. Its code stays, for the "Bake this photo" button planned in 6.5. What follows is the tile as 0.1.0-beta.1 has it; the depth itself works the same in both.

**What it is**: a photo cut into 2 to 4 layers by distance, so a slow camera move makes near things travel further than far ones. The tile itself is a pointer: one switch (the same switch as Beat sync's "Depth parallax") and two lines of guidance. It cannot bake a photo on its own.

**How you use it**
1. Open **Depth / Parallax** and tick "Depth parallax". Nothing happens yet.
2. Build a reel in **Beat sync / Cut to words** (or build **One photo**, which always bakes). Each photo is baked the first time.
3. For one clip: select a baked photo; in the Trimmer's Camera section choose **Depth**.
4. With text over a baked photo, the Trimmer's **Put behind the subject** puts the words between the person and the background. Over a photo with no bake it says "Bake depth for that photo first: build a Beat sync reel with Depth parallax ticked, or build One photo from it."; over a video, a sticker or a drawn card, "Only a photo can be split around its subject: put the text over a photo"; over a photo whose bake came out flat, "That photo is too flat to separate into planes, so there is nothing to go behind" [src/shared/automation/sandwich.ts].

**How it works**: the AI helper runs Depth Anything V2 Small to estimate distance, splits the photo into layers, cuts out the main subject with BiRefNet, fills a thin band behind each layer by smearing nearby pixels, and keeps the layers on this computer (the AI helper's cache in the app's folder), not in the project file: opened on another computer, those depth moves play flat until the reel is built again there, and from 0.1.0-beta.2 File > Open says so once. A photo too flat to separate is refused and gets an ordinary move. Moves are kept small so the fill does not show. [the AI helper's capabilities/depth.py, src/renderer/src/components/tools/DepthParallax.tsx, src/shared/render/motion.ts]

**What it needs**: the AI helper, plus the depth model (about 27 MB) and the subject finder (109 MB), fetched the first time.

**Where it stands**: thin. The render pipeline is tested on synthetic layers (near layers move further, flat fallback, text behind subject). No test runs the depth model on a real photo, and nobody has looked at a bake of a real wedding photo (hair, veils, groups). Every bake also runs the subject cut-out: about 11 to 14 s a photo on your Mac in September (docs/PARALLAX.md §5); Windows unmeasured. Since 2026-12-09 (a5282d3) the tile says so: "About 11 to 14 seconds a photo; the first bake on this computer also downloads the depth model and, unless you have it already, the subject finder. The bake is kept with the project.", and Beat sync's Depth parallax checkbox says "Takes about 11 to 14 seconds per photo the first time" with the same downloads.

**The website may say**: 3dit can cut a photo into depth layers on your own computer, so a slow camera move makes near things travel further than far ones. Turn it on and a beat-synced reel gives each photo that separates a depth move. It needs the free AI helper and a one-time download of about 140 MB.

**The website must not say**: "Turn any photo into 3D" (flat photos are refused, moves are small). "Like CapCut's 3D zoom" as an equal. "Great on wedding photos" (never looked at). "Takes a few seconds". "Depth on video" (photos only).

### 4.8 Beat sync / Cut to words

**What it is**: all your imported photos cut to the song on the timeline: a new photo on the beat, gentle camera moves, short transitions. "Cut to the words" is a checkbox inside it, not a separate tool.

**How you use it**
1. Open the tile. It draws on every photo in Upload, in order; you cannot choose. It uses only as many as there are cuts, and from 0.1.0-beta.2 the result says how many.
2. If no song is on an audio track, **Add music** appears. Since 2026-12-09 (a7f1614, 11d7b96, 9e3d294) it imports the song and puts it at the start of the first audio track, as an undo step of its own (one Undo takes it off the timeline and leaves it in Upload). When it cannot, the song is imported only and one line under the button says why, only while that is still true: "The song is in Upload, not on the timeline, as an audio track already holds a clip. Drag it onto an audio track: the sync uses the first clip there that has sound." or "The song is in Upload, not on the timeline: there is no audio track to put it on. Add an audio track in the timeline, then drag the song onto it." [src/shared/edit/addMusic.ts]
3. Drag the two handles on the waveform to use a section of the song.
4. Set **Motion**, **Depth parallax**, **Cut to the words**, **Transitions**.
5. Press **Analyse & build** (there is a **Stop**). Then **Rebuild** or **Clear**.

**How it works**: the AI helper finds beats, bars, drops and sections with librosa. Cuts go on drops and section changes first, then about one per bar (a shot of about 2 s), never closer than 0.12 s. Each shot gets a camera move chosen by loudness, a shake on drops, and about half the cuts get a short transition. Each clip is labelled with its reason ("on the beat", "on the drop"). "Cut to the words" splits the song's centre (voice) from the sides, transcribes the voice, and adds cuts on words that start with a hard sound (p, b, t, d, k, g), judged from the spelling. [src/shared/automation/cutPlan.ts, reel.ts, lyrics.ts; the AI helper's capabilities/beats.py]

**What it needs**: the AI helper; without it nothing is built and it says so. Cut to the words also needs a speech model.

*(2026-12-29, for 0.1.0-beta.2, built and not released: the beats are found by a reader of 3dit's own. Until then a song at 120 could be read as 117, with the cuts up to 77 ms late, and one track was read at two thirds of its speed. On a track whose beats are known exactly, 568 of 568 are now within 2 ms. The first photo is there when the song begins, a drop is cut where it is heard, and a song without a steady beat, a film score, is cut on what comes in. One photo, Grid split, the Director, the posters and Best clips use the same beats.)*

*(2026-12-29, for 0.1.0-beta.2, built and not released: **videos too**. Every photo and video in Upload is a small numbered tile; a press takes one out or puts it last. Choose a pace (Calm, Normal, Fast), press once, and the reel is cut on the song's hits and beats: each video a moment further on each time it comes back, none with a cut of its own inside a piece, the frame filled, only the song heard. In the Trimmer the **Moment** bar shows another moment in the same place. With a video in it, Depth parallax and Cut to the words are not shown. It does not know what is in a video: it does not look for the best moment, and a tall reel shows the middle of a wide video. **Reframe to 9:16** over the picture then follows the person in every piece; **Fill the frame** off shows all of it. An export too large for the computer's memory is made in parts by itself, of any edit.)*

*(For the website on that day, which needs the owner's word: "Drop in your videos, your photos and a song, and 3dit cuts them to the music: a cut on every big hit, a new moment each time, in the order you choose.")*

**Where it stands**: works, with limits. The cutting rules have careful unit tests; in 0.1.0-beta.1 beat finding is measured only on synthetic click tracks (a 120 BPM click comes back as 112 to 128 BPM). Never run in an installed app. Photos only (one video clip and a song is refused). **Cut to the words cannot cut on Telugu or Hindi lyrics**: the spelling test keeps only the letters a to z (src/shared/automation/lyrics.ts:77), so those words never become cuts, and the build says nothing about it.

**The website may say**: Drop in your photos and a song, and 3dit cuts them to the beat for you: a new photo about every bar, gentle camera moves, transitions chosen by how loud the moment is. Pick the part of the song with two handles. Every shot is an ordinary clip labelled with why it is there. Beat finding runs on your own computer through the free AI helper.

**The website must not say**: "Works with your videos" (photos only). "Perfect sync on any song". "Cuts to lyrics in any language". "One click, no setup". "Unique" (CapCut has Auto Cut).

### 4.9 Transitions

**What it is**: the Library again, opened on its Transitions drawer. Not a separate tool. [src/renderer/src/components/shelf/panels.tsx]

**How you use it**
1. Press **Transitions**. At the top, under **Built in**, the 8 built-in transitions as tiles, with or without the asset library (since 2026-12-09, 0076064). On a fresh install, under them, the pack list and "More transitions come with the asset library."
2. Select a clip and click a built-in tile, or drag any tile onto a cut; the notice says "<name> applied". A click with nothing selected says "Select a clip first, then click a transition to apply it." One Undo takes it back.
3. With the asset library: 412 grey mask tiles after the built-ins. These are drag only; a click does nothing. (From 0.1.0-beta.2 a click applies one to the selected clip, as a built-in does.)
4. The full control is in the Trimmer: select a clip, open **Transition in**: **Cut**, a button per family, tag chips (Wipe left, Grid reveal, Blinds), a list and a **Length** slider.
5. On the timeline a striped chip marks the transition; click to edit, double-click to remove.

**How it works**: 8 transitions are built in and need nothing: Dissolve, Quick dissolve, Slide from right, Slide from left, Slide from below, Slide from above, Slide and fade, Zoom in (src/shared/transitions/registry.ts). The drawer's tiles read that same table (src/shared/transitions/builtIn.ts). A tile gives the transition at its **own** default length, which is not always what the Trimmer gives: Quick dissolve from a tile is 7 frames, where choosing it in the Trimmer after its family's button keeps Dissolve's 15. The 412 wipes come from the asset library. The preview draws the same transition the export renders.

**What it needs**: nothing for the 8; the asset library for the 412.

**Where it stands**: works, with limits. Two tiles still show one list. The dissolve renders in a test; the wipe render test skips on CI because CI has no asset library. On a fresh install the drawer also shows a line "Looked in" with the asset folder's full path, known and left for after the beta. The tile's hint still reads "Wipes and blends to drag onto a clip", though a built-in can now be clicked too. (From 0.1.0-beta.2 the "Looked in" line is gone and the hint reads "Wipes and blends: click one for the selected clip, or drag it onto a clip".)

**The website may say**: Eight built-in transitions work with nothing installed, and over 400 wipe patterns come with the free asset library. Drag a transition onto a cut and it snaps to the nearest one. Filter wipes by what they do: wipe left or right, iris, grid reveal, blinds.

**The website must not say**: "420 transitions built in" (412 are a download). "Preview transitions in the library". "Custom transition curves" (not wired).

### 4.10 One photo

**What it is**: one photo, the song on the timeline and an optional caption become a reel: the photo is reframed into wide, medium and close shots that cut on the beat, and the caption becomes text cards that land on the bars. No language model.

**How you use it**
1. Put a song on an audio track (the button is greyed without one).
2. Open **One photo**; pick the photo with **Choose from media** or **Upload a file**.
3. Type the caption, one line per card.
4. Set **Motion** and **Transitions** (shared with Beat sync).
5. Press **Build from one photo**; **Stop** while it runs; **Clear** after. From 0.1.0-beta.2 a double-click on any of the three counts as one press; so it does in Beat sync.
6. From 0.1.0-beta.2 a note over the button says what the build takes: "It cuts the photo into depth layers first, so a close-up lands on a face and not a waist. About 11 to 14 seconds the first time. The first photo on this computer also downloads the depth model and, unless you have it already, the subject finder. The layers are kept on this computer, not in the project file. After that, Camera in the Trimmer offers Depth for that photo when it has layers to move apart." The 11 to 14 seconds is the Mac's figure; Windows has never been timed.

**How it works**: the AI helper reads the beats and bakes the subject and depth to find the person; the shots step from wide to close around them, with depth moves on the wide shots. The reel runs exactly as long as the song clip on the timeline. [src/shared/automation/onePhoto.ts, framing.ts; store.ts:5019-5147]

**What it needs**: the AI helper always (beats and the subject), plus the subject and depth models the first time.

**Where it stands**: works, with limits. Unit-tested; no render check of a built reel and no installed-app run. A 3-minute untrimmed song gives a 3-minute reel of one photo, and the panel does not warn. Without the AI helper it builds nothing.

**The website may say**: One photo and a song become a whole reel: the picture is reframed into wide, medium and close shots that cut on the beat. Type a caption and it is split into cards that land on the music's bars.

**The website must not say**: "Works with nothing installed". "AI writes your caption" (the words are yours). "Choose your reel length" (the song clip sets it).

### 4.11 Grid split

**What it is**: one photo broken into 2 to 36 pieces (squares, circles or interlocking waves) that land one after another, on the beat when the song's beats can be read, until the picture is whole, then hold for 1.2 s. An intro moment of a few seconds.

**How you use it**
1. Open **Grid split**; the "Uses:" line names the photo; **Choose from media** picks another.
2. Set **Pieces**, the shape, **Order** (Left to right, Top to bottom, Out from the middle, Diagonal sweep, Scattered, All at once), **Landing**, **Cadence**, **Gutter**, **Tilt**.
3. Press **Build grid**; then **Rebuild grid** or **Clear**.

**How it works**: pieces are cut from the visible part of the photo and placed on the top video track (from 0.1.0-beta.2, the top one that is not hidden), each on a beat (twice a beat by default), from the first downbeat of the song. [src/shared/automation/grid.ts]

**What it needs**: nothing. Landing on the beat needs the AI helper; without it the pieces come at an even pace and the message says so.

**Where it stands**: works, with limits. The geometry is render-checked with the real ffmpeg (pieces go back where they came from, no seams, waves interlock; tests/integration/grid.int.test.ts). At the default 4 pieces and 120 BPM the picture is whole in under a second. Since 2026-12-09 (a5282d3, 11d7b96) the panel's line begins: "One photo cut into pieces that arrive one after another, as often as Cadence says, until the picture is whole. With a song whose beats can be read, they land on the beat."

**The website may say**: Break one photo into 2 to 36 pieces (squares, circles or interlocking waves) that land on the beat (with the free AI helper) until the picture is whole. Choose the order: left to right, out from the middle, a diagonal sweep, scattered, or all at once.

**The website must not say**: "Turns your photos into a grid video" (one photo, a few seconds). "3D tilt" (flat rotation). "Unique" (the idea is a CapCut template).

### 4.12 Strip flashes

**Hidden for 0.1** since 2026-12-09 (c8425bb): no tile on the home grid or in the folded strip. Its code, its tests and its panel stay. A project that already holds its clips opens, plays and exports as before (by the tests; not yet opened in an installed app, CHECKLIST step 34); they are ordinary clips, and since the one-click **Clear** and **Rebuild flashes** went with the tile, they are removed by hand. What follows is the tool as it was.

**What it is**: hundreds of very short clips laid over one shot: each is a column, band or diagonal slice of that same picture, brightened, lasting a quarter of a beat (a sixteenth note) at the default rate, flashing on and off with the song.

**How you use it**
1. First place a photo or video by hand on a video track, with another video track above it.
2. Open **Strip flashes**. Choose **Columns** / **Bands** / **Diagonal**, **Slices**, **At once**, **Rate**, **Look** (Blown out, Bleached, Crushed), **Stutters**.
3. Press **Add flashes**; then **Rebuild flashes** or **Clear**.

**How it works**: the base is the clip under the playhead, else the longest, but only a photo or video **you** placed: clips made by a tool (Beat sync, One photo, Grid split, the Director), cards, graphics and adjustment layers are all excluded. Flashes go on four subdivisions a beat with gaps and bursts of three, on the topmost video track (from 0.1.0-beta.2, the topmost that is not hidden). Every flash clip starts at the very beginning of its file, so over video each slice shows the first frames of the file, not the moment playing under it. [src/renderer/src/store.ts:6815-6840; src/shared/automation/strips.ts:203; src/shared/render/strips.ts]

**What it needs**: nothing to build; landing on the beat needs the AI helper (without it: an even pace, and the message says so).

**Where it stands**: confusing. The diagonal mask geometry is render-checked; nobody has exported a flash build over footage or checked it on Windows. A 30 s song at 120 BPM makes about 330 clips of 4 frames (counted by the reader from a copy of the planning loop), near the measured Windows limit of about 370 inputs for one export (docs/EFFECTS.md §47). After you build a Beat sync reel, it says "Put a shot on the timeline first", which is the most likely reason it made no sense to you.

**The website may say**: nothing about it in the beta (see section 6.3).

**The website must not say**: "Flash effects over your videos". "Add flashes to your beat-synced reel". "Recreates the CapCut template".

### 4.13 Film strip

**What it is**: all your photos as tall panels in one row that slides across the frame once, over a length you set (default 4 s). It does not use the music.

**How you use it**: open **Film strip**; set **Panels** (2 to 8) and **Length** (1 to 12 s); press **Build strip**.

**How it works**: one clip per photo at the playhead, from 0.1.0-beta.2 on the first video track that is free there for the strip's length, not hidden and not locked, with one added at the top when none is (on 0.1.0-beta.1, the bottom video track, over whatever is on it), all sliding the same distance from off the right edge to off the left. [src/shared/automation/filmstrip.ts]

**What it needs**: nothing.

**Where it stands**: thin. Unit-tested, and one render check that a panel fills its height. Forty photos in 4 s is a blur; the start and end show black; there are no sprockets or film look. The heading says "Filmstrip" on 0.1.0-beta.1, "Film strip" from 0.1.0-beta.2, as the tile does.

**The website may say**: Your photos slide across the frame as one row of tall panels; choose how many show at once and how long it runs.

**The website must not say**: "Synced to your music". "Film strip look".

### 4.14 3D props

**From 0.1.0-beta.2 this is not a tile** (since 2026-12-23, 1a5407a and 16eaaf8, built and not released). The same controls are in the **Library**, in the **Props** drawer, over the pictures, under the heading "Place props on spoken words", and the pictures come with the app. What it is there:
- **How you use it**: 1. Transcribe a clip on a video track. 2. Open **Library**, press **Props**. 3. Set **Frequency** (1 to 20 a minute, 4 to begin with) and press **Place props**. You get "Placed N props" and the "Why these fired" list. The button then reads **Regenerate**, and **Clear** beside it takes them all away. With no words to read, Place props is greyed with "Transcribe a clip on a video track that is showing: props fire on its spoken words." The block is not shown while something is typed in the search.
- **How it works**: 138 pictures answer to 1,183 words in all. "launch" brings the rocket, "money" the money bag, "wedding" the rings, "birthday" the cake, "subscribe" the bell, and the product names (ChatGPT, Claude, Gemini and others) a robot, because no company's logo ships. No word belongs to two pictures. Each prop is a still for up to 1.5 s, small (0.4) in the upper right, not over the speaker as before. 4 a minute means at least 15 s between any two, evenly along the timeline, and the same prop waits at least 12 s. Only clips on video tracks that are showing are read.
- **A prop never makes the video longer**: it is cut at the video's end, and left out when less than half a second of it would show. If that is why nothing was placed, it says "A keyword was spoken, but too close to the end of the video: a prop needs half a second to show."
- **What it needs**: a transcript, as before. The asset library is no longer needed.
- **Where it stands**: works, with limits. Placement is unit-tested and one prop is render-checked in an export. In real Electron, on a made six-second project, "subscribe" placed the bell and the exported file was exactly six seconds long. It was not tried on a real talk, in an installed app or by hand on Windows. English words only. No pop or fade. A form of a word can bring the wrong picture ("wines" brings the trophy, through "win"). [src/renderer/src/components/tools/Props3d.tsx; src/shared/automation/apply.ts, keywords.ts; src/shared/render/dropIntent.ts]

What follows is the tile as 0.1.0-beta.1 has it.

**What it is**: a **Frequency** slider and a **Place props** button. The button reads the transcript of clips on video tracks and places one of six still pictures (fire, rocket, brain, coin, target, holographic badge) where a matching word is spoken. Nothing is 3D or animated: they are pictures of 3D-rendered objects.

**How you use it**
1. Open **3D props**. **Frequency** and **Place props** show at once (the On/Off switch was removed on 2026-12-09, b1f1640). With no transcript, Place props is greyed and "Transcribe a clip first — props fire on spoken words." shows.
2. Press **Place props**. You get "Placed N props", a message that no keyword matched, or "No props found in the asset library", and a "Why these fired" list.

**How it works**: words are matched without a model: fire on flame, burn, hot, lit; rocket on launch, grow, boost; coin on money, price, pay; target on goal, aim; brain on think, idea; badge on award, win, best. 4 a minute by default (**Frequency** sets 1 to 20), and the same prop at most once every 12 s. Each prop is a 1.5 s still clip, full size, with no pop or fade. [store.ts:5170, 5177-5270; Props3d.tsx; src/shared/automation/keywords.ts:44-47, apply.ts]

**What it needs**: a transcript (AI helper and speech model, or a YouTube link's captions) and the asset library (which carries the six props).

**Where it stands**: thin. Word matching and placement are unit-tested; no render check of a placed prop. The words are business talk, nothing for weddings. A voice-over transcribed on an audio track passes the check and then places nothing (from 0.1.0-beta.2 only a clip on a video track counts). English words only.

**The website may say**: Pictures can appear on spoken words: say "launch" and a rocket appears, say "money" and a coin appears; each is an ordinary clip, with the reason it appeared listed. *(2026-12-24: from the day 0.1.0-beta.2 is released, "money" brings a money bag, not a coin, so the site's sentence changes that day. It may then say: "Pictures can appear on spoken words, from 138 that come with the app: say 'launch' and a rocket appears, say 'money' and a money bag appears.")*

**The website must not say**: "3D props" or "3D animations". "Props pop up". "A library of props" (six; from the day 0.1.0-beta.2 is released "138 props" is true). "Works in Telugu or Hindi".

### 4.15 Text

**What it is**: one button that puts a 3-second card of your own words at the playhead, over the picture. All of its settings are in the Trimmer.

**How you use it**: 1. Press **+ Text**; "YOUR TEXT" lands on the top video track and the Trimmer opens. 2. Type the words; pick a layout (Title, Lower third, Impact, Quote, Sticker), a style ("Browse all 42"), an animation (Fade, Rise, Pop, Typewriter, Bounce, Wave, Zoom out, Slide, Drop, None), the font, place, size, outline. 3. Optional: **Put behind the subject** (needs a baked photo, see 4.7).

*(2026-12-23: from 0.1.0-beta.2, built and not released (072cf64), the tile opens on 43 cards: Plain, which is what **+ Text** always made, then the 42 text styles. Each card shows the words in that style. Choose one and press **+ Text**, or double-click it, and the words land in that style from the start, as one undo step. In a tall project (4:5 or 9:16) the five styles that colour one word land smaller, so that both words fit one row; in 16:9 and 1:1 they land at the usual size. The size is worked out for the project's shape at that moment, so changing 16:9 to 9:16 afterwards can break the row. Words, font, style and movement are changed in the Trimmer as before.)*

*(2026-12-26: from 0.1.0-beta.2, built and not released, any word of a text card can have a colour of its own, by its button under the words' box, and the card has a Glow with its own colour. A photo, a video, a sticker, a prop or a Library title can have a soft shadow or a glow round it, in the Trimmer under Rotate.)*

**How it works**: the card is drawn by the app and baked to a picture in the background; the same card also comes from the tool strip's **Text** on the picture's edge. [store.ts:5699-5778; src/shared/render/text*.ts]

**What it needs**: nothing; more fonts come with the asset library.

**Where it stands**: solid. Unit tests and a real-ffmpeg animation render test. Never used in an installed app.

**The website may say**: Add your own words over the picture in one click, then choose from 42 text styles and nine ways for the words to arrive. *(From the day 0.1.0-beta.2 is released: "See each of the 42 styles on a card before you add it. Give any word its own colour, and the words a glow.")*

**The website must not say**: "Hundreds of text templates". "Text that follows the subject" (no tracking).

### 4.16 Colour cards

**What it is**: one button that puts a 3-second full-frame card of flat colour on the top track (from 0.1.0-beta.2, under any words, title, graphic or Library sticker already at that moment, on a track of its own if needed); colour and opacity are set in the Trimmer.

**How you use it**: press **+ Colour**; set its colour and opacity in the Trimmer's "Colour card".

*(2026-12-23: from 0.1.0-beta.2, built and not released (072cf64, 34a8318), the tile opens on two groups of cards. **Colours**: 30 flat colours, Black first, so an untouched **+ Colour** still makes the black card. **Mixed shades**: 12 cards that run from one colour into another: Candlelight, Soft rose, Morning sky, Cotton candy, Amber, Dusk, Nightclub, Electric, Lime pop, Deep sea, Night blue and Dark stage. The chosen card's name stands under the button. In the Trimmer a flat card has Colour, Opacity and **Mix a second colour**; a mixed one has From, To (and Middle, when it has three colours), Direction (four arrows), Opacity and **One colour**, which makes it flat again.)*

*(2026-12-26: from 0.1.0-beta.2, built and not released, a third group, **Glows**: Blue, Purple, Pink, Red, Amber and Green glow, Light from above and Warm light, so 50 cards in all. Any mixed card becomes a glow with a fifth direction, **From the centre out**, and then has Size, Across and Down. A little grain keeps rings out of the exported video.)*

**How it works**: a picture of the colour is made at the canvas size and placed. Default: opaque black. A mix is stretched with the card, so corner to corner stays corner to corner on a wide or a tall picture. [store.ts:6303-6351]

**What it needs**: nothing.

**Where it stands**: thin. The first press looks as if the picture vanished (opaque black). No test named for it. *(2026-12-18: from 0.1.0-beta.2, built and not released, a card added over words lands under them, so the words stay readable on the black card; it is still opaque black, the session's choice (`docs/POLISH.md`, Round 5's record). Its placement has tests, `tests/colourCardSlot.test.ts` and `tests/renderer/colourCardUnder.test.ts`.)* *(2026-12-17: from 0.1.0-beta.2, built and not released, its drag, its redraw and its one undo step have tests, `tests/renderer/cardRedraw.test.ts`.)* *(2026-12-23: from 0.1.0-beta.2 the first press need not be black: choose a colour first. Mixed cards are render-checked in real exports at 16:9 and 9:16 (tests/integration/gradientCard.int.test.ts), and were drawn, changed and previewed in real Electron on the Mac. A project with a mixed card opened in 0.1.0-beta.1 keeps the mix but exports its first colour, by reading that version's code. Not looked at: whether the darkest and the gentlest shades show stripes on a phone.)*

**The website may say**: Add a card of solid colour to write on or to wash between shots. *(From the day 0.1.0-beta.2 is released: "30 colours, 12 mixed shades and 8 glows, or mix your own two.")*

**The website must not say**: "Backgrounds and gradients" (from the day 0.1.0-beta.2 is released, "cards that run from one colour to another" is true; moving or picture backgrounds are not built).

### 4.17 Grade (called Looks from 0.1.0-beta.2)

**What it is**: an adjustment layer: a clip that is never drawn itself but grades every track below it for as long as it runs.

**How you use it**: press **+ Grade**; set Colour, a Look or a .cube LUT in the Trimmer; the tone curve is under **Curves**, on the rail at the right end of the timeline; stretch the clip over the part to grade.

*(2026-12-23: from 0.1.0-beta.2, built and not released (bcbf566), the tile is called **Looks** and its button **+ Look**. It opens on eight cards: No look, which is the empty layer the button always made, then Warm Film, Golden Hour, Teal & Orange, Cool Cine, Faded, Bleach Bypass and Noir, each the same small drawn scene in that look. Choose one and press **+ Look**, or double-click it: a 3-second layer lands with that look on it at 80%, and the Trimmer opens on it with **Intensity**. If the looks could not be made on that computer, only No look shows, with a line that says so.)*

**How it works**: a see-through clip marked as an adjustment; the export grades what is below it. [store.ts:6252-6301]

**What it needs**: nothing.

**Where it stands**: solid. Render tests: it grades the track below, only for its own frames, and is never drawn (tests/integration/adjustment.int.test.ts). It lands 3 s long, so a whole-edit grade means stretching it. *(2026-12-23: three of the seven looks are checked in a real export against their own cards, tests/integration/lookCard.int.test.ts.)*

**The website may say**: Grade everything beneath with one adjustment layer: colour, looks and your own .cube LUTs, for exactly as long as it runs.

**The website must not say**: "One-click colour presets" from this tile (from the day 0.1.0-beta.2 is released, "seven colour looks to choose from" is true of it).

### 4.18 Newspaper clipping

**What it is**: about three seconds of torn newspaper clippings over your footage, each page cutting to the next, with one word highlighted on every page. A hook device. The pages are drawn by the app, not scanned.

**How you use it**: press **+ Newspaper clippings**; a run reading "BREAKING" lands; in the Trimmer type your word and choose the look, pages, pace, tear and headline.

*(2026-12-23: from 0.1.0-beta.2, built and not released (bcbf566), the tile opens on four cards, Newsprint, Tabloid, Aged and Press release, each the corner of a real page in that paper. The run lands in the paper you chose; Newsprint is first and is what the button always made. In the Trimmer the **Marker** swatch now shows the paper's own marker colour; before, it showed Newsprint's yellow for every paper.)*

**How it works**: the pages are laid out and inked by the app, previewed live and baked to a picture sequence for export. [src/shared/render/paper.ts, paperPaint.ts; src/renderer/src/paperCanvas.ts]

**What it needs**: nothing; the display fonts come with the asset library (missing ones fall back).

**Where it stands**: works, with limits. Unit tests and a real-ffmpeg render of the picture sequence. Four looks (Newsprint, Tabloid, Aged, Press release) and three shapes (Clipping, Full page, Column), read on the harness page 2026-12-09; this line said "One look only" until then, which was wrong. The default word is an English news word, and so are the headlines around your word.

**The website may say**: Make a word land again and again across torn newspaper clippings: a hook in one click, with the word, look and pace yours to change.

**The website must not say**: "Real newspaper scans".

### 4.19 Card ring

**What it is**: your photos on a ring of cards turning in real 3D, over the picture, for one full turn (about 5.6 s by default).

**How you use it**: press **+ Card ring**; in the Trimmer set Cards, Radius, Card size, Visible arc, Spin, Tilt, Roll.

*(2026-12-23: from 0.1.0-beta.2, built and not released (bcbf566), the tile shows one card under its button, a sketch of the ring in plain colours, not your photos. There is one design so far, so there is nothing to choose, and the ring it makes is the same as before.)*

**How it works**: the app draws the ring with a 3D graphics library inside the window and bakes it to a picture sequence. It always takes the first twelve photos in Upload. [src/shared/render/carousel.ts, src/renderer/src/carouselCanvas.ts]

**What it needs**: nothing.

**Where it stands**: works, with limits. Geometry unit-tested; no test exports a ring to a file, and docs/CAROUSEL.md says the export is unverified on real hardware. The owner has since exported one: on 2026-12-09 they reported "ive tried the carausal card and exported it and it worked well and it was long back too ive tried with my own photos and also draged into the clip on top and it was good" (which machine and which build, they did not say). On that report the website shows the 3D carousel card. You cannot choose which photos.

**The website may say**: Spin your photos on a 3D ring of cards, and set how many, how big, how far round and how fast.

**The website must not say**: "Choose the photos for your carousel".

### 4.20 The timeline, the picture and the Trimmer

**What it is**: the picture over a multi-track timeline; a tool strip down the picture's left edge (Select, Reframe, Thirds, Safe areas, Text, Mask, Blur, and Paint, greyed); the shape buttons "16:9 Landscape", "9:16 Vertical", "1:1 Square". The **Trimmer** opens under the tiles only while a clip is selected and holds all of that clip's settings: trim handles, size and position, Speed (0.25× to 4×, "Smooth slow motion"), Steady, Follow the subject, Camera, Sound, Mask, Key, Colour (seven Looks, white balance, .cube LUT), Text card, **Transition in**. The **Keys** and **Curves** rail at the right end of the timeline holds keyframes (Zoom, Rotate, Opacity, Volume), a motion path and the tone curve.

**How you use it**: 1. Drag media to the timeline. 2. Space plays, S splits, I and O mark in and out. 3. Click a clip: handles on the picture, its settings in the Trimmer. 4. Track headers: eye, mute, **S** (solo), record a voice-over.

**How it works**: the preview and the export draw the same things (fades, volume lines, crossfades, music ducking under speech). Undo keeps the last 100 states (`HISTORY_LIMIT`, store.ts:2745). Missing files are marked offline and **Relink…** finds them. From 0.1.0-beta.2, a project from the other computer finds its Library sounds, props and transitions in this computer's own app folders, and when voice-overs or downloads are missing the offline bar says to copy the `voiceover` and `downloads` folders from there and press Relink; its titles, colour cards, adjustment layers, built-in looks and emoji are made again here as it opens, when this computer has the asset library (a title may take another typeface). A .cube look of your own still has to be copied: until it is, a title, colour card or adjustment layer that uses it comes up offline, and Export refuses it. [Timeline.tsx, TrimmerDock.tsx, Inspector.tsx, CurveTray.tsx]

**From 0.1.0-beta.2, the sound** (built 2026-12-25, not released):
- **Split vocals and music**, on a clip's right-click menu: a song, or a video's own sound, comes apart into a Vocals lane and a Music lane, on your own computer. It needs the AI helper and a 59 MB file, got once. A 2:36 song took 7 seconds on an M1 Pro; it has not been timed on Windows, where it runs on the processor (57 seconds on the same Mac's).
- **Only a part**: put Mark in and Mark out over a clip and pull its volume line between them, or slide **This part** under Level: only that stretch gets louder or quieter.
- **Level moves a drawn volume line** as a whole, and **Clear line** takes it off.
- **The export keeps what is loud and what is quiet.** Before, it evened a film out by itself, so a part you had lowered came back up.

**What it needs**: nothing, except the microphone permission for a voice-over, and the AI helper for Follow the subject, depth moves and Split vocals and music.

**Where it stands**: works, with limits. Phases A and B of the fix list are all marked done with mutation-checked tests; the ffmpeg render tests pass on both CI machines. You used the development app on the Mac. Never used on Windows or installed. No proxy media (the preview decodes at full size, so 4K may be slow; unmeasured), no markers, no track lock, Paint greyed, masks not tracked, no trim before the timeline.

**The website may say**: A multi-track timeline with mute, solo, meters and voice-over recording onto a track. Cut, copy, paste, ripple delete, multi-select, and a right-click menu on every clip. Fades, volume lines, crossfades and music that ducks under speech sound the same in the preview and the export. Select a clip and its trim, speed with smooth slow motion, stabilising, colour looks, your own .cube LUTs, green-screen key and masks are in one panel.

**The website must not say**: "Smooth 4K editing on any machine". "Tracked masks". "Rotoscoping / paint". "Full keyframing of every property".

### 4.21 Captions and the OUTPUT strip

**What it is**: the strip that says what the file will be: Frame rate (24, 25, 30, 50, 60), Loudness (Off, Social −14, Podcast −16, Broadcast −23 LUFS), Captions, Graphics (seven graphic looks), My look.

**How you use it**
1. Open OUTPUT. Under Captions press **On**, then a preset: Pop, Kinetic, Clean, Bold centre.
2. Choose One look, Smart 2 or Smart 3; or set Style (42), Animation (9), Font, Size, Words, Place, **Smart placement** (keeps captions off faces).
3. My look: **Save this look**; share it as a file.

**How it works**: captions come from a clip's transcript, with the spoken word lit. Plain styles are burned in during the encode; styled, animated, Hindi and Telugu captions are drawn by the app and laid on in the same pass, so their letters join correctly. Loudness is measured on the final mix; from 0.1.0-beta.2 it is measured first and laid on as one gain, so nothing inside the film changes against the rest. [src/shared/captions/, OutputStrip.tsx, src/shared/render/loudness.ts]

**What it needs**: a transcript: the AI helper plus the Small speech model, about 630 MB on a Mac and 665 MB on Windows, or a YouTube link's captions. The presets' fonts (Anton, Bebas Neue, Montserrat) come with the asset library; without it the captions may use another font. Since 2026-12-09 (6287217, 11d7b96) one line says so, under the looks in OUTPUT and under Best clips' captions choice while that list is open: "This look’s font comes with the asset library. Until you get it, captions may use another font." It goes once the library is installed, with no restart. "May": a computer with the face installed as a system font may draw it anyway (not measured) [src/shared/captions/libraryFonts.ts]. Smart placement needs the AI helper and a reframed clip.

**Where it stands**: works, with limits. Render tests pass on both CI machines, including Hindi and Telugu drawn captions and fonts read from the library folder on Windows. Captions landed within one frame of their words on your real links (docs/CLIPS.md §3b.9). Never seen in an installed app (CHECKLIST step 29). Whisper's accuracy on Telugu or Hindi speech has not been measured.

**The website may say**: Word-by-word captions with the spoken word lit up, in four ready presets and 42 styles with 9 animations, burned into your export. Hindi and Telugu captions are drawn by the app with their letters joined (on Windows, if that drawing step fails, the export still finishes and a note says the letters may not be joined). Loudness set for social (−14 LUFS), podcast or broadcast, measured on the final mix.

**The website must not say**: "Auto captions out of the box" or "with no download" (about 630 MB on a Mac, 665 MB on Windows first, and 52 MB more for the presets' fonts). "Accurate Telugu captions" (unmeasured). "Captions never cover faces" (only on reframed clips). "Avoids text already in the video".

### 4.22 EXPORT

**What it is**: the strip with **Export** in its header: Size (720p, 1080p, 4K), Codec (only encoders that worked in a test encode on this computer at start: H.264, H.265 / HEVC, ProRes 422 HQ, and Apple, NVIDIA, Intel or AMD hardware), Quality, Audio AAC 128/192/256k, File .mp4 or .mov, "Only between the marks", saved settings "Reel / TikTok (9:16)", "Feed square (1:1)", "YouTube (16:9)", and the list of exports.

**How you use it**: press **Export** (or ⌘E / Ctrl+E), choose where; watch the bar; "Done" shows the file. A saved setting like "Reel / TikTok (9:16)" exports the same edit in that shape.

**How it works**: exports run in the background, one at a time; another export waits its turn in the list (from 0.1.0-beta.2 with an X that cancels it). From 0.1.0-beta.2: an export first draws its own cards and captions, shown as a "Preparing" row with a count and an X, then writes a file ending `.part` beside the name you chose and puts it in place only when it ended well. So a cancel, a failure or a quit leaves the file that was there as it was. A quit cut short can leave one `.part` file; delete it by hand. A finished export replaces the old file, and when Windows will not let the old file go, the new one is kept beside it as "Name (new).ext". The name the save dialog suggests is the name written, and a second export to a name already being written is refused. A failure names its cause when there is one, or says to try again and then send a report; an export straight to a network share is refused (map the share to a drive letter). In 0.1.0-beta.1 a cancel or a failure over an existing file could delete it, and a saved setting could add its ending to the chosen name a second time. [src/shared/render/encode.ts, exportShape.ts, presets.ts; src/main/queue.ts, render/renderJob.ts, render/exportPrep.ts]

**What it needs**: nothing.

**Where it stands**: solid in code and renders (CI green on both machines). Never run in an installed app. Which hardware encoders appear on Windows has not been read.

**The website may say**: Export H.264, HEVC or ProRes at 720p, 1080p or 4K, as .mp4 or .mov, using your computer's hardware encoder when it works on your computer. Saved settings export the same edit as a 9:16 reel, a 1:1 post or a 16:9 video, one click each. Exports run in the background while you keep editing.

**The website must not say**: "Post straight to Instagram or TikTok". "GPU-accelerated on every computer".

### 4.23 Reframing to 9:16, 1:1 and 16:9

**What it is**: changing the shape re-fits every clip; **Follow the subject** (Trimmer) and **Reframe to 9:16** (a chip over the picture) keep a face in frame shot by shot, and stack two people when they are too far apart.

**How you use it**: put a landscape video on a 9:16 canvas and press **Reframe to 9:16**, or select the clip and press Follow the subject; nudge any shot with Reframe in the tool strip.

**How it works**: ffmpeg finds the shot changes; the AI helper's face finder finds faces; the crop follows them. [ReframePanel.tsx, src/shared/reframe/]

**What it needs**: the AI helper and the 1.1 MB face finder.

**Where it stands**: works, with limits. One real 10-minute 1080p talk was analysed in 43.7 s on your Mac (docs/CLIPS.md §4.10). Faces only; a shot with no face is centred. Not run on Windows; your ten-clip quality rating is not recorded.

**The website may say**: Turn a landscape talk into a vertical video that keeps the speaker in frame, shot by shot, and stacks two people when they are too far apart. Every crop can be nudged by hand.

**The website must not say**: "Follows anything" (faces only). "Instant".

### 4.24 Settings and the first-run setup card

**What it is**: the gear at the top right: Model servers (Auto, Ollama, LM Studio, Hosted; from 0.1.0-beta.2 the third button reads "LM Studio / Hosted" for an address on this computer), the AI helper with the speech model choice, Updates, two greyed "coming with Narration" rows, and "Show the setup list". On first start a card "Set up 3dit" lists the optional downloads with their sizes.

**How you use it**: press **Install the AI helper · 166 MB** (201 MB on Windows); choose Small, Medium or Large and press "Get the speech model"; leave Model servers on Auto and choose a model (from 0.1.0-beta.2, with one model loaded and none chosen, the app picks it); on the setup card press a row's button or **Later** (Help > Set Up… brings it back).

**How it works**: the AI helper installs into the app's own folder, not touching any other Python; each model is fetched only on its own press. A key for a hosted model is sent only to its saved address over https or to this computer. [SettingsPanel.tsx, SetupScreen.tsx, src/shared/setup.ts]

**What it needs**: the network for each press.

**Where it stands**: works, with limits. CI installs the real AI helper download on both machines and runs its tests inside it. Never installed from an installed app. Since 2026-12-09 (a5282d3) the setup card's last line reads "Graphics and effects are built in: nothing to download." (src/shared/setup.ts); "titles" went, because the 50 titles come with the asset library.

**From 0.1.0-beta.2** (built 2026-12-25/26, not released): the gear opens a window in the middle with six cards, **AI models**, **Voice models**, **AI helper**, **Telegram** (it says it is not ready), **Security, updates, logs** and **About 3dit**; a press makes them one row and opens the page under them. LM Studio and Hosted are two choices, and each keeps its own address and model. Security lists **What leaves this computer** and **Files 3dit made**, with a Clear for the working files alone. About has the credits. Beside the gear, the **Notepad**: reminders, a calendar and notes, one for the whole app, kept in a file on the person's computer. [SettingsWindow.tsx, Notepad.tsx; docs/WINDOW.md §9] *(Since 2027-01-01 its pages are names, values and buttons: Telegram says "Coming soon.", what leaves the computer is behind **Privacy**, the credits behind **Licences**, and a contact card with hello@3dit.meme stands under the six cards and on About. §9.6.)*

*(2026-12-25/26: **the phone, in the development app only and in no release.** There the Telegram card connects a person's own phone: they make a Telegram bot, send it a YouTube link, and get back the key points with their times and the exact words, and answers about that video. No clips yet. An installed app still says "Coming soon." and asks Telegram nothing, so what section 3 says of what the app sends stays true of every version a person can have. The website says nothing of it, and says nothing until it is in a release and you say so. [docs/WHERE-THINGS-ARE.md, Settings > Telegram])*

**The website may say**: On first start 3dit lists what you can add, with each download's size, and downloads nothing until you press it. The AI features install with one press into the app's own folder. (From 0.1.0-beta.2, and with the owner's word:) A notepad beside your edit, with reminders, a calendar and notes, kept on your computer.

**The website must not say**: that reminders reach you when 3dit is shut, or that Telegram works.

**The website must not say**: "Everything included". "Voice narration" or "Pexels stock". "AI on Windows on Arm".

### 4.25 Help, reports and the log; saving and recovery

**What it is**: Help > Keyboard Shortcuts, Set Up…, Show Logs, Report a Problem…. Projects are files you save (File > Save, Open, Open Recent; from 0.1.0-beta.2 Open Recent is kept between launches); while there are unsaved changes, a copy is kept every minute and offered back after a crash.

**How you use it**: Help > Report a Problem…: type under "What happened?", optionally an email, read exactly what will be sent, press **Send**. After a crash: **Recover** or **Discard**. Closing with changes asks "Save this project before closing?". From 0.1.0-beta.2: File > Open, Open Recent, New Project and Recover ask the same question when there are changes, and Cancel leaves everything; a recovered project shows the unsaved dot; Discard, and Don't Save on close, delete the kept copy, so it is not offered again; quitting while an export or download runs asks "An export or download is still running. Quit anyway?"; after an interface crash the crash card has a **Save**; a draft typed in Report a Problem survives Escape and the X while the app runs; and the installed app runs as one copy (a second launch brings its window forward).

**How it works**: a report holds your words, the optional email, the version, the system, and up to 200 cleaned lines of the log; it goes to https://3dit.meme/api/report only on **Send**. The receiver keeps reports 180 days (docs/SECURITY.md §15). The log, main.log, has keys, home folders and most file names taken out. Autosave every 60 s (src/shared/project/recovery.ts:85). [src/shared/report.ts, src/main/log.ts, src/shared/logText.ts]

**What it needs**: the network for **Send** only.

**Where it stands**: Report: works, with limits; the receiver is live and answered test requests (SECURITY.md §16(b)), but **Send** has never been pressed from the app. Project titles and some names with spaces still get into the log. Saving and recovery: solid in code and tests, never tried installed; Round 1 of the fine-tuning (`a819484`, 2026-12-16, built for 0.1.0-beta.2, not released) was checked in tests and in real Electron on the Mac, not on Windows (docs/POLISH.md). Media is linked, not copied.

**The website may say**: Report a problem from inside the app: you see every word before anything is sent, and nothing is sent until you press Send. Your projects are files on your own computer; 3dit keeps a copy every minute while you have unsaved changes and offers it back after a crash.

**The website must not say**: "Reports are anonymous". "Nothing personal is ever in the log". "Cloud sync".

---

## 5. The panel as a set

**The tiles, by kind** (the owner and the brief said twenty; the registry has nineteen, the twentieth square is the house icon; since 2026-12-09 a person sees eighteen, Strip flashes being hidden for 0.1) *(from 0.1.0-beta.2 sixteen: Depth / Parallax and 3D props are hidden too, and Grade is called Looks; the table is the set as 0.1.0-beta.1 has it)*:

| kind | tiles |
|---|---|
| bring things in | Upload, URL |
| work on words | Transcript |
| make a whole edit | Director, Beat sync / Cut to words, One photo, Narration (not built) |
| photo effects on the beat | Grid split, Strip flashes (hidden for 0.1) |
| photo layouts | Film strip, Card ring |
| depth | Depth / Parallax (a switch that mirrors Beat sync's) |
| things to place | Library, Transitions (the same Library), 3D props (places Library pictures) |
| one-button inserts | Text, Colour cards, Grade, Newspaper clipping |

Today the order is your sketch's (sheet 20), not grouped, with Narration moved to the end: each row mixes kinds.

**With nothing installed**, these tiles work at once: Upload, Transcript (reading and cutting a transcript you have), Director (a standard cut), Grid split (an even pace), Film strip, Text, Colour cards, Grade, Newspaper clipping, Card ring, Library's ten Graphics, and the 8 built-in transitions in the Transitions drawer. The 50 title templates are not among them: they come with the asset library. From 0.1.0-beta.2 the Library's 78 props and **Place props** (with a transcript) join them.

**The duplication you noticed, exactly**:
- **Library's transitions and the Transitions tile**: the Transitions tile **is** the Library component opened on its Transitions drawer (panels.tsx). Same list, same search, same pack list; you can even switch it to Stickers. Since 2026-12-09 the 8 transitions that work with nothing installed head that list in both, under **Built in**, as well as in the Trimmer's **Transition in**.
- **Library's props and the 3D props tile**: the Library's Props drawer shows the six prop pictures (they arrive with the asset library); the 3D props tile places the same six pictures on spoken words. Its On/Off switch, which turned nothing on, was removed on 2026-12-09. *(2026-12-23: from 0.1.0-beta.2 this one is gone: the button is in the Props drawer and the tile is hidden.)*
- Also: **Depth / Parallax** has no action of its own; it mirrors Beat sync's checkbox. *(2026-12-23: hidden from 0.1.0-beta.2.)* **Text** has a second door in the tool strip. Three tiles open the same panel beside the picture (Transcript tile, URL's two toggles).

**Smallest change before the launch**: all four rows DONE on 2026-12-09 (every row is also an item in section 7):

| before | after | done in |
|---|---|---|
| Narration, third in row 1, "soon" | moved to the last place, hover text "Coming soon: give a topic; the edit is written and assembled for you", in the grid and in the folded strip | 3a2bea1, bf34748 |
| Strip flashes | hidden for 0.1 (code kept); out of CHECKLIST.md step 15 and out of TESTERS.md's list of what works with nothing installed | c8425bb |
| 3D props: Off switch, then button | button and Frequency shown at once | b1f1640 |
| Transitions tile: empty on a fresh install | its drawer starts with the 8 built-in transitions as tiles | 0076064 |

Everything else keeps its place. Reordering by kind is your call (the order is your sketch); it is about 1 to 2 hours and can wait.

**The shape to aim for in an update** (about 3 to 5 days): four labelled groups, 10 tiles (9 until Narration is built), so the folded strip fits one row with room for words.

| group | tiles |
|---|---|
| BRING IN | Upload, URL, Transcript |
| MAKE AN EDIT | Director, Music edit (Beat sync with modes: Many photos, One photo, Grid intro, Flash accents), Narration once built |
| PHOTO EFFECTS | Depth / Parallax (once it can bake a chosen photo), Film strip, Card ring |
| ADD | Library, with sections Graphics, Stickers, Titles and text, Cards (Text, Colour cards, Grade, Newspaper clipping as one-click tiles), Transitions, Sounds, Props (with "Place on spoken words"), Fonts |

Removed as tiles: Transitions (it is a Library section), 3D props (a button in Props), the four inserts (Cards section), One photo, Grid split and Strip flashes (modes of Music edit). This follows your own direction in docs/WINDOW.md §7.6. Cost: a group field and headings (about 0.5 day), moving the inserts into Library sections (about 1 day), props into Props (about 0.5 day), Music edit modes (about 1 day), tests and docs (about 1 to 1.5 days). *(2026-12-24: one part of it is built for 0.1.0-beta.2: 3D props is a button in Props, and its tile is gone. The panel is not regrouped.)*

---

## 6. The five you asked about

### 6.1 The Library

**What you imagined** (sheet ⑨ and sheet ③ in docs/SHEETS.md): tabs for fonts, sounds, stickers, 3D props, memes, meme stickers, transitions; a search box; categories like Telugu, Hindi, trending; a grid. A transition library of preset tiles plus a "custom draw" curve. Later (WINDOW.md §7.6): the families become their own sections.

**What it does today**: seven drawers, opening on Stickers. A fresh install shows "Nothing here." over twelve download rows (from 0.1.0-beta.2 two rows: Asset library and one folded Coming soon row for the ten sticker packs and Meme sound effects, until you release them, and the drawer says "Emoji come with the asset library."; 0.1.0-beta.1 still offers all twelve); only Graphics works at once, and it is the last chip. Search covers one drawer and cannot find emoji by word. Previews are still pictures. The Transitions drawer starts with the 8 built-in transitions (since 2026-12-09). Only sounds, Graphics and the built-in transitions react to a click (from 0.1.0-beta.2 the library's transitions too); everything else must be dragged. Font tiles do nothing. *(2026-12-24: from 0.1.0-beta.2 the Props drawer is full with nothing downloaded: 138 pictures under thirteen headings. A prop still has to be dragged. The Library still opens on Stickers, which is still empty until the download.)*

**The gap**: the first screen (Stickers) is empty; browsing 412 grey masks and 1,239 unnamed emoji is guesswork; no favourites, no recently used, no moving preview.

**How others do it** (sources read by the research reader, not by this writer): CapCut keeps a tabbed column (Media, Audio, Text, Stickers, Effects, Transitions, Filters); its most common complaint is not knowing which items are paid (capcut.com/resource/how-to-use-capcut-on-pc; unstar.app review analysis). Premiere separates "My Templates" (what you have) from the online catalogue (helpx.adobe.com, motion graphics templates).

**The plan**
- Options: (a) small fixes to the current drawer; (b) the sections layout of section 5; (c) both, in order.
- Recommended: (c). Required before the launch: the 8 built-in transitions at the top of the Transitions drawer (section 7, item 4: DONE 2026-12-09). Before the launch only if time allows: open on Graphics while the library is empty and put the Graphics chip first (1 to 2 h). Then as updates: a click places a tile at the playhead (0.5 day); find emoji by word, using the standard Unicode names as tags (0.5 to 1 day); a moving preview on hover for transitions (1 to 1.5 days); group transitions by what they measurably do (Wipe left, Iris, Blinds) and show about 24 picked ones first (1 day); favourites and a recently used row (1 day); Fonts that apply on click (0.5 to 1 day); wedding props with words (ring, heart, champagne, cake, camera, confetti: asset work, 1 to 3 days); then the sections layout (3 to 5 days).
- What a person would see: the Library opens on working graphics; typing "heart" finds hearts; hovering a wipe plays it; a click drops the item where the playhead is.
- **What can be promised today**: a free 52 MB library of 47 fonts, 412 transitions, 1,239 emoji, 50 titles, 23 sounds and 6 props, plus ten sticker packs; ten graphics with nothing downloaded. *(2026-12-16: from 0.1.0-beta.2 the ten sticker packs and the meme sounds are held, reading Coming soon until you release them, so from the day it is released the promise is the library and the graphics, with the sticker packs coming soon; 0.1.0-beta.1 still offers them.)* *(2026-12-24: and from that day, 138 props with nothing downloaded.)*

### 6.2 3D props and Transitions

**What you imagined**: sheet ④ item 5 "3D Props" among the automatic tools; sheet ⑨ "3D props" as a Library kind; sheet ③ a transition library with presets and a custom curve.

**What it does today**: 3D props is a slider and a button (the switch was removed on 2026-12-09); the button places up to six flat still pictures on business words, cut in and out with no motion. Transitions is the Library opened on another drawer, which since 2026-12-09 starts with the 8 built-in transitions. *(2026-12-24: from 0.1.0-beta.2 the props button is in the Library's Props drawer and places any of 78 pictures, wedding and tech words among them, small in the upper right; still flat, still cut in and out with no motion: 4.14.)*

**The gap**: "3D" and "pop up" are not true; the vocabulary has nothing for weddings; two tiles for one transition list.

**How others do it**: tools that put graphics on words do it as part of a caption style, and any overlay can be tapped to replace it (Captions' AI Edit, captions.ai/features/edit-with-ai; Submagic's auto emojis, submagic.co). Vendor writing now calls bare emoji pops cheap (docs/research/graphics-motion-research-2026-10-17.md §3.5). Nobody sells real 3D objects for this.

**The plan**
- 3D props, before the launch: remove the switch so Frequency and Place props show at once (section 7, item 6: DONE 2026-12-09). Optional: rename to "Props on words" with an honest hint; the name is from your sketch, so your call (0.5 h).
- 3D props, as updates: a real pop (scale in and out over a few frames, placed in a corner; 0.5 day); wedding props and words (1 to 3 days); let a person choose the picture for a word (1 day); then move the button into the Library's Props section and drop the tile (with the section 5 regroup). *(2026-12-24: two of these are built for 0.1.0-beta.2, not released: the wedding pictures and words, and the button in Props with the tile gone. The upper right corner is built too; the pop is not, nor choosing the picture for a word.)*
- Transitions, before the launch: the 8 built-ins at the top of the drawer (DONE 2026-12-09). As an update: remove the tile when the panel is regrouped (section 5). Do not build a separate transitions tool. Wiring your custom curve to transition easing is in your sketch and not sized in the code.
- What a person sees: a Transitions drawer that is never empty (now); props that pop on wedding words (an update).
- **What can be promised today**: 8 transitions with nothing installed and 412 more with the asset library; pictures that appear on spoken English words. Not 3D, not animated. *(From the day 0.1.0-beta.2 is released: 138 such pictures, with nothing to download.)*

### 6.3 Strip flashes

**What you imagined**: no sketch. It came from the CapCut template you sent ("look how music sync it was, that was my plan"; docs/REFERENCES.md §1): **one** template in two halves at 112.3 BPM: first a photo assembles as a 4×4 grid on eighths (0 to 7.6 s), then slices of a brightened copy flash over the running picture on sixteenths, in triples (7.6 to 19.8 s), about 3.5 changes a second.

**What it does today**: hidden for 0.1 since 2026-12-09 (4.12). What it did: the app split that one template into two tiles (Grid split and Strip flashes) that cannot be joined: Strip flashes refuses any clip a tool made, so it cannot run over the grid, a Beat sync reel or One photo. Over video it shows the file's first frames instead of the moment underneath. It makes about 330 tiny clips for a 30 s song, about 5.5 flash moments a second.

**The gap**: it does not do what you meant (accents over your edit); it does something hard to use (hundreds of clips over a hand-placed shot).

**How others do it**: CapCut sells this look as ready templates ("strobe", "flash transition") you fill with your photos (capcut.com/explore/strobe-effect-video); by hand, people add a 0.1 to 0.2 s white flash at beat markers (nerdschalk.com guide). No editor found offers it as a tool with settings.

**The designs side by side**

| | A. Flash accents in Beat sync | B. Flashes as a setting on one clip | C. Your template whole ("Photo drop") |
|---|---|---|---|
| what a person does | ticks "Flash accents" in Beat sync | selects any clip, turns on Flashes in the Trimmer | picks a photo and a song, one press |
| what they get | one burst of 3 flashes over the reel's own shot at each drop, section change and end of a build-up | flashes drawn inside the export from that clip's own picture, always the right moment, video included | the grid assembles on eighths, then the flashes run until the next section |
| clips added | about 10 to 30 | none | grid pieces only |
| needs | the moment fix (each flash shows the frame under it) | each ffmpeg filter probed on the 2018 Windows ffmpeg, the preview drawn the same | B first, then Grid split's planner |
| size | about 1 day | 3 to 5 days | 2 to 4 days on top of B |

**Build A first.** It reuses what exists, needs nothing extra from the person, and matches the template's "triples, then a gap". Then B, which makes flashes work on footage. C when templates come (docs/MARKET.md). **Before the launch: hide the tile** (DONE 2026-12-09, c8425bb; a project that already holds its clips keeps them as ordinary clips, which open, play and export as before; the one-click Clear and Rebuild went with the tile, so they are removed by hand). The alternative, fixing the moment and the base choice with render checks, is 4 to 6 hours and still leaves the 330-clip design; not worth it before 25 December.

**What can be promised today**: nothing (the tile is hidden for the beta).

### 6.4 Beat sync and Cut to words

**What you imagined**: sheet ④ item 1 "Beat Sync Reel + Add music", ticked 100%; the CapCut template as the feel. The tile name "Beat Sync / Cut to words" is yours; how cutting to words should work is not written anywhere; the hard-consonant design is the session's.

**What it does today**: Beat sync: see 4.8. Cuts about one per bar, on drops and section changes, with moves and transitions; photos only; needs the AI helper. Cut to the words: extra cuts on hard-consonant words of the song, judged from their spelling, English letters only.

**The gap**:
- (Closed 2026-12-09: **Add music** now puts the song on the first audio track, 4.8.)
- Photos only; every photo, in order; no choosing.
- The start before the first beat can be empty (read from the code: only the end is stretched; not rendered).
- Slow songs hold a photo 3.4 s, or 6.9 s in quiet parts; peaks are not faster than the middle at ordinary tempos.
- Cut to the words: no Telugu or Hindi; no limit on how many word cuts (a wordy verse can change photo several times a second); Whisper on sung voice is unmeasured.
- Beat accuracy on real songs is unmeasured; the docs themselves say librosa's beat tracker is not accurate on changing tempo (docs/STACK.md:214).
- The name "Cut to words" collides with the Transcript's **Cut to these words**, a different feature.

**How others do it**: CapCut desktop's Auto Cut has a "Beat Sync" choice that makes the cuts (capcut.com/help/how-to-use-auto-cut); Final Cut shows a beat grid and leaves cutting to you (support.apple.com, Final Cut beat detection); Canva shows beat points and has "Sync now" (canva.com/help/syncing-audio-with-video). Premiere has no automatic beat detection; the request has been open since 2014 (community.adobe.com). No product found cuts pictures on sung words.

**The plan**
- Before the launch, required: **Add music** places the song on the first audio track at the start (section 7, item 3: DONE 2026-12-09). Only if time allows: stretch the first shot back to the song's start, and keep word cuts at least 0.5 s apart with a message saying how many landed, or that the words are not in English letters (3 h together).
- Updates, in order: choose which photos and their order (1 to 2 days); show the beat points on the music clip so cuts can be checked (1 to 2 days); half-bar cuts on slow songs and denser peaks (0.5 to 1 day); word cuts for Telugu and Hindi from the voice's attacks rather than spelling (2 to 3 days); a more accurate beat finder (Beat This!, MIT licence) measured on 10 real songs against hand-marked beats (3 to 5 days); video clips in the reel (3 to 5 days); rename to "Beat sync" with the checkbox "Cut on the sung words" in the regroup.
- **What can be promised today**: your photos cut to the beat of your song, on your own computer, after the free AI helper download; word cuts for English lyrics as an option. Nothing about accuracy, any song, videos or Indian-language lyrics.

### 6.5 Depth / Parallax

**What you imagined**: sheet ④ item 3 "Depth Parallax"; sheet ③ "3D moment parallax"; docs/PARALLAX.md calls it the "3D zoom" effect CapCut ships and "the single highest-value thing we do not yet have".

**What it does today**: see 4.7. The machinery works (layers, subject cut-out, small moves, text behind the person); the tile is only a switch, so a photo you placed yourself can never be baked, and Camera > Depth and **Put behind the subject** stay out of reach for it. *(2026-12-23: from 0.1.0-beta.2 the tile is hidden, because it built nothing: 4.7. It comes back when it can bake a photo. A photo you placed yourself can be baked by choosing it in One photo, which also builds a reel from it.)*

**The gap**: no way to say "do this photo"; never looked at on a real wedding photo; the fill behind the person is a smear, so moves must stay small.

**How others do it**: CapCut's "3D Zoom" is one effect dropped on a clip (capcut.com/resource/capcut-3d-zoom); Resolve Studio gives a depth matte and leaves the move to you (larryjordan.com article on Resolve 21); Immersity AI does it in the cloud for credits (immersity.ai/faqs). Research names the "cardboard cut-out" look and stretched edges as the usual faults (Eurographics paper, diglib.eg.org).

**The plan**
- Before the launch (both in section 7): correct both wait lines (the Depth tile's and Beat sync's checkbox), and point the "Put behind the subject" refusal at Beat sync or One photo (item 9: DONE 2026-12-09; the lines say "about 11 to 14 seconds", the Mac's measurement, not "about ten", and the refusal has three forms, 4.7); bake three real photos (portrait with hair or veil, a couple, a group) in the installed app on each machine and look (inside item 10, your time, about 1 h). Until that look, the site says nothing about depth on wedding photos.
- First update (still planned, not built; it also brings the tile back): a **Bake this photo** button in the tile for the selected photo, greyed with "needs the AI helper" when absent (3 to 4 h; it could go before the launch only if items 1 to 9 finish early). Then: three named moves (push in, drift left, orbit) on a selected photo in one press (1 day); automatic baking in the background after import (1 to 2 days); a better fill behind the person to allow bigger moves (2 to 4 days); a real 3D camera through the layers (3 to 5 days).
- What a person would see: select a photo, press one button, pick "push in", and the photo moves like a place.
- **What can be promised today**: depth moves on photos inside a beat-synced reel and One photo, on your own computer, after the AI helper and about 140 MB of models. Not "any photo", not "like CapCut's 3D zoom", not quick.

---

## 7. What to do before the launch, and what to ship as updates

### Before the launch (short on purpose; every change must be built, tested and re-checked)

**The order of work**: the code items 1 to 9 first (done, below), then a manual build of the two installers at the commit to be checked, put on your storage (done 2026-12-09, at e56fff9), then the check list on both machines from that download (item 10, 2 days); a fix means a new build over the same two addresses. Item 10 is the most important on the list; it comes last only because it must check the final build.

**Items 1 to 9 are DONE** (2026-12-09, on your "ill go with your recommendation"; commits 8614c95 to 9e3d294, then 40479dc; each piece read by two critics and fixed, then a whole review). What each became, in one line:

1. **yt-dlp refresh**: DONE (8614c95, bc39f2f, 9e3d294, 40479dc). Inside a link press, a copy over 14 days old is fetched again first, once a run, and a failure in yt-dlp itself fetches a newer one and tries once more; a release that will not start never replaces a working copy (4.2).
2. **Director: no "Shop now" when Call to action is empty**: DONE (de76b36, bc39f2f). Empty means none; the end card shows the product alone; the box's hint reads "Leave empty for none". The guard clears only the call-to-action shot, so a model could still write one on another shot (4.6).
3. **Beat sync: Add music puts the song on the first audio track**: DONE (a7f1614, 11d7b96, 9e3d294). One undo step of its own; when it cannot, one line says why, only while true (4.8).
4. **Transitions drawer starts with the 8 built-in transitions**: DONE (0076064). Click with a clip selected, or drag; a tile gives the transition's own default length (4.9).
5. **Hide Strip flashes for 0.1**: DONE (c8425bb, bf34748). Hidden, not removed; out of CHECKLIST.md step 15 and TESTERS.md; old projects keep their clips (4.12).
6. **3D props: remove the On/Off switch**: DONE (b1f1640). Frequency and Place props show at once (4.14). *(2026-12-23: from 0.1.0-beta.2 they are in the Library's Props drawer.)*
7. **Narration to the last place, hover text "Coming soon: …"**: DONE (3a2bea1, bf34748). Last tile, marked "soon", the tip in the grid and in the folded strip (4.3).
8. **Captions: one line when a preset's font needs the asset library**: DONE (6287217, 11d7b96). "…Until you get it, captions may use another font.", in OUTPUT and Best clips, gone once the library is in (4.21).
9. **Wording fixes**: DONE (a5282d3, 11d7b96). The setup card's line without "titles" (4.24); both depth lines "about 11 to 14 seconds", the first bake fetching the models (4.7); "Put behind the subject" with three refusals (4.7); Grid split's line (4.11).
10. **Run docs/CHECKLIST.md on the installed app on both machines** (about 2 days, your time): NOT DONE, the one item left. Skip it and the first visitor is the first person ever to install 3dit. First a manual build of the two installers at the commit to be checked, put on your storage by the session; you download them from your download page (which does not exist yet) or straight from the storage, as a tester will, and run the list on that download. A fix means a new build over the same addresses. Announce only after a clean pass; then, on your word, the tag goes on the checked commit, and CI keeps that build as a draft on GitHub, not put on your storage, so testers get exactly the files you checked. Inside the same run: one Direct with LM Studio on each machine (step 32), the depth bake timed on each machine (step 29a; Windows never timed), and three real photos baked for depth and looked at (a portrait with hair or veil, a couple, a group; about 1 h; until then the site says nothing about depth on wedding photos).

Optional, not built (a code change after the check-list run means running it again): Beat sync's first-shot gap and word-cut cap (3 h); Library opens on Graphics when empty (1 to 2 h); Bake this photo (3 to 4 h). Your time, at any point, no rebuild needed: the ten-link Best clips rating (2 to 3 h) and the 45-minute Director rating; until they are done the site quotes no quality figure for either.

**Left for you by the nine, each a choice; none blocks the launch**:
- The Transitions tile's hint could read "Wipes and blends: drag onto a clip, or click with a clip selected".
- The library's own transition tiles could also apply on a click, like the built-ins.
- Add music could count only a clip with sound as "already holding" a track, so a silent clip on the first audio track would not stop the song from being placed.
- On a Clean caption track with no library, OUTPUT shows two "another font" sentences; they could be merged into one.
- "Put behind the subject"'s refusals end differently (one with a full stop, two without); they could match.
- Its "Bake depth for that photo first" refusal leads to building a whole reel for one bake; it could add that one Undo removes the reel and keeps the depth.
- Beat sync's source line still says to upload a song and drag it onto an audio track; it could point at Add music.
- The setup card's "Graphics and effects are built in" keeps "effects", while the library brings sound effects; "Graphics, text looks and grades are built in" is an option.
- While a stale yt-dlp is being checked, a second link action reads "waiting for yt-dlp to finish downloading" even when nothing downloads; "to be checked" would be truer.
- A person who never quits 3dit gets one refresh after day 14; after it, a failing yt-dlp is not fetched again until the app restarts. "Fetched in this run" could become "fetched within the last N hours".
- With the Call to action empty, the Director's request to the model could say "call to action: none", to close the limit in item 2.
- docs/TESTERS.md could gain one sentence: "When that tool is two weeks old, or a link fails in it, the next link you fetch gets the newest one first and says so." Its present words are still true.

### As updates, most valuable first

1. Strip flashes reborn as Flash accents in Beat sync, with each flash showing its own moment (about 1 day).
2. Bake this photo, plus three named depth moves (about 1.5 days).
3. Library: click to place, emoji by word, moving transition previews, transitions grouped by what they do (about 3 to 4 days).
4. Beat sync: choose the photos and their order (1 to 2 days); show beat points on the music (1 to 2 days).
5. Director: a Stop button (1 to 1.5 days; *2026-12-19: built for 0.1.0-beta.2 in Round 7 of the fine-tuning, `docs/POLISH.md`, not released; it stops the waiting, not the model's work*); save the brief with the project and ask before Clear (1 day); the wedding swell sound in the library (0.5 day once its credits are settled).
6. The panel regrouped into four labelled groups (3 to 5 days).
7. Props that pop, with wedding words and pictures (1.5 to 3.5 days). *(2026-12-24: the words and pictures are built for 0.1.0-beta.2 in UI Round 1, not released, 78 then and 138 since 2026-12-26; the pop is not.)*
8. Word cuts for Telugu and Hindi lyrics (2 to 3 days).
9. A measured, more accurate beat finder (3 to 5 days).
10. HEIC photos (1 to 2 days with measuring; *2026-12-18: on a Mac, built for 0.1.0-beta.2 in Round 6 of the fine-tuning, `docs/POLISH.md`, not released; Windows still refuses them*); proxy media for smooth 4K (3 to 5 days).
11. One photo: a Length box and caption looks (2 days).
12. Transcript: delete words inside a clip, remove fillers (4 to 5 days).
13. Narration (8 to 12 days).
14. Paid signing on both systems, then real auto-update (money, plus days of setup, then 2 to 3 days).
15. Left by the nine for after the beta: the Transitions drawer's "Looked in" line, which shows the asset folder's full path on a fresh install; the depth bake measured on Windows. *(2026-12-19: the "Looked in" line is gone, built for 0.1.0-beta.2 in Round 8 of the fine-tuning, `docs/POLISH.md`, not released; the depth bake on Windows is still not measured.)*

---

## 8. Claims for the website

| the claim, in a visitor's words | true today? | the condition, or the reason | where it is shown |
|---|---|---|---|
| It's free | yes, with this condition | free to download in the beta; no payment, subscription or credit exists in the app; the price after the beta is not decided in anything read | no payment code in src |
| No per-use cost for the AI | yes, with this condition | true for local models and the AI helper; a hosted model, if the person chooses one, costs on their own account | docs/TESTERS.md; src/shared/director/provider.ts |
| No account or sign-in | yes | no sign-in anywhere in the window | no sign-in or login text in src/renderer/src/components |
| No watermark | yes | nothing in the export draws a mark: its inputs are the project's own clips, captions and graphics; no watermark code exists | src/shared/render/plan.ts; grep "watermark" in src: none |
| Runs on your own computer | yes, with this condition | editing, AI and export run locally, unless you choose a Hosted model in Settings, which then receives your photos (for the Director's look), the brief, the words spoken in clips when graphics are looked for, and Best clips' transcript text; downloads, links, reports and the update check use the network | section 3; src/renderer/src/store.ts (`askGraphicsPass`) |
| Works offline | yes, with this condition | editing and export need no network; the AI parts work offline once their downloads are in place; links and first downloads need it | src/shared/update.ts; section 3 |
| Mac and Windows | yes, with this condition | Apple Silicon with macOS 14+, and 64-bit Windows 10/11 on Intel or AMD; installed by the owner on one Mac and one Windows machine (2026-12-10), on no other machine that is known | electron-builder.yml; TESTERS.md |
| Intel Macs / Windows on Arm with AI | no | no Intel build; the AI helper is not available on Windows on Arm | electron-builder.yml (dmg arm64 only) |
| Auto captions | yes, with this condition | after the free AI helper and the Small speech model (about 630 MB on a Mac, 665 MB on Windows, and 52 MB more for the presets' fonts), or from a YouTube link's own captions | 4.21 |
| Captions with no download | no | the first caption needs the downloads above | 4.21 |
| Captions in Hindi and Telugu | yes, with this condition | drawn by the app with their letters joined (render-tested); on Windows, if that drawing step fails, the export still finishes and a note says the letters may not be joined; how well Whisper hears Telugu or Hindi speech is not measured | src/renderer/src/components/ExportStrip.tsx:191-216; docs/CLIPS.md §16.66; 4.21 |
| 42 caption and text styles, 9 animations | yes | the counts on screen | WHERE-THINGS-ARE.md; OutputStrip.tsx |
| Beat sync | yes, with this condition | photos only, needs the AI helper; accuracy on real songs not measured | 4.8 |
| Cut to the words of the song | yes, with this condition | English lyrics only; needs the AI helper and a speech model | src/shared/automation/lyrics.ts:77 |
| AI director that makes an ad | yes, with this condition | always builds an ad; cut to the song's beats only with the AI helper (otherwise to the recipe's own tempo); the AI planning needs a local model the person installs (LM Studio tested); quality never rated, never timed | 4.6; src/shared/director/run.ts |
| Ads as good as big brands | no | the quality rating has never been done | docs/PLAN.md §0; CHECKLIST step 40 |
| Download from YouTube in 4K | yes, with this condition | 4K, 1080p, 720p, 480p, or sound; the downloader refreshes itself inside a link press, which is not known to have run in an installed app, and a refresh helps only once yt-dlp has caught up with YouTube | 4.2; src/main/ingest/fresh.ts, binary.ts |
| Works with any video site | not established | other sites are passed to the downloader but only YouTube was run for real; a real download from each site named would establish it | docs/INGEST.md |
| Finds the best clips in a long video | yes, with this condition | suggestions are made; their quality was never rated | 4.2 |
| Vertical 9:16 that follows the speaker | yes, with this condition | faces only; needs the AI helper and a 1.1 MB face finder | 4.23 |
| 3D depth on photos | yes, with this condition | inside Beat sync and One photo; needs the AI helper and about 140 MB of models; small moves; never seen on real wedding photos | 4.7 |
| Words behind the person in a photo | yes, with this condition | only on a photo that a reel or One photo has already baked | src/shared/automation/sandwich.ts |
| Export in 4K | yes | 720p, 1080p, 4K | src/shared/render/exportShape.ts:24-27 |
| Smooth 4K editing | not established | no proxy media; preview speed never measured with 4K files or in an installed app | 4.20 |
| File formats out | yes | .mp4 or .mov; H.264, HEVC, ProRes; frame rates 24, 25, 30, 50 or 60 | src/shared/render/encode.ts:38; frameRate.ts:26 |
| File formats in | yes, with this condition | common video, audio and image types; iPhone HEIC photos are refused on Windows (and on a Mac in 0.1.0-beta.1; a Mac converts them from 0.1.0-beta.2) | src/shared/media.ts; 4.1 |
| How fast it is | not established | no installed-app speed exists; the only figures are from your Mac through tests (a plan 8 to 13 s, a 10-minute talk reframed in 44 s); timing real runs on both machines would establish it | docs/EVAL.md; CLIPS.md §4.10 |
| Free library of fonts, transitions, stickers, sounds | yes, with this condition | one free 52 MB download, plus sticker packs; not in the installer. From 0.1.0-beta.2 the sticker packs and the meme sounds read Coming soon until you release them (0.1.0-beta.1 still offers them) | src/shared/assets/pack.ts:64-210; HELD_PACK_IDS |
| Props with nothing to download, placed on the words you say | not yet: from the day 0.1.0-beta.2 is released | 138 pictures in the app; English words only; needs a transcript; still pictures, not 3D, no movement | 4.4, 4.14; src/shared/assets/catalog.ts (`APP_PROP_FILES`) |
| Thousands of searchable stickers | no | the 1,239 emoji cannot be found by word | src/shared/assets/scan.ts |
| Narration / AI voiceover | no | not built | 4.3 |
| AI vocal separation | not yet: from the day 0.1.0-beta.2 is released | Split vocals and music on a clip; needs the AI helper and a 59 MB file; good, not perfect. The URL tile's Instrumental and Vocal stay a centre/sides split | 4.20; src/main/split.ts, stems.ts |
| Edit by editing text | no | only trim a clip to one run of words | 4.5 |
| Updates | yes, with this condition | a notice with Download; you install by hand; it does not update itself | src/shared/update.ts |
| Signed / verified by Apple and Microsoft | no | ad hoc on Mac, unsigned on Windows; a warning at first open | SECURITY.md §16(e) |
| Problem reports are private | yes, with this condition | you see everything before Send and nothing is sent without it; kept 180 days; project titles can be in the log lines; not anonymous | src/shared/report.ts; SECURITY.md §15-16 |
| Your projects stay on your computer | yes, with this condition | projects are files you save; nothing uploads them, unless you choose a Hosted model in Settings, which then receives the Director's photos and brief, the words spoken in clips when graphics are looked for (Direct and Find graphics), or Best clips' transcript text | 4.25; src/renderer/src/store.ts (`askGraphicsPass`) |
| Tested by creators | no | only the owner has installed it (2026-12-10, both machines); no tester outside has reported | docs/CHECKLIST.md |
