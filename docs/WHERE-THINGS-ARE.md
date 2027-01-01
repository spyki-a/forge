# Where things are

A map of the app. Written because features that exist but cannot be found are
the same as features that do not exist — which is literally what happened twice:
"Put behind the subject" and the whole transition panel were both built, both
working, and both effectively invisible. Both are in the Trimmer dock now, on
any selected clip: **Put behind the subject** below the colour controls, and
**Transition in** as the dock's last section.

This is the window as rebuilt by `docs/WINDOW.md` (steps 0–12, 2026-10-02 to
10-03; step 13 is this map). Every control placed below was checked against
the component that renders it; where you would have to open the code to learn
more, the file is named. `docs/WINDOW.md` §6 has what was measured at each
step.

**Two names.** The user calls the left panel the "sidecar"; the code calls it
the **Shelf** (`components/shelf/`), because `sidecar` in the code is the Python
process — which the screen calls **the AI helper**. (2026-11-27: a third,
the panel beside the picture, is the **Foldout** in the code and has no
name on screen, only its tabs **Clips** and **Transcript**; "sidecar" is
neither it nor the AI helper.)

**Beside this map**: `docs/TESTERS.md` is what a tester reads (the
release's text, its on-screen words held to the source by
`tests/testersGuide.test.ts`), and `docs/CHECKLIST.md` is the list the
owner goes through on both machines.

---

## The window at a glance

```
┌───────────────────────────────────────────────────────────────────────────┐
│ header             project name • path              dev stamp     ⚙ •     │
├─────────────────────────┬─────────────────────────────────────────────────┤
│ SHELF                   │ canvas bar: 16:9 · 9:16 · 1:1   Source|Split|Out│
│  home: 16 tool tiles,   ├──┬───────────────┬──────────────────────────────┤
│  or an icon strip over  │t │ FOLD-OUT      ┆  shrinks beside the panel    │
│  the open tool's panel  │o │ Clips |       ┆                              │
├─────────────────────────┤o │ Transcript    ┆           Preview            │
│ TRIMMER DOCK            │l │ shut: 0 px    ┆                              │
│  only while a clip is   ├──┴───────────────┴──────────────────────────┬───┤
│  selected, or a Library │ Transport                                   │ K │
│  sound is auditioned    │ legend · Mark in · Mark out                 │ e │
├─────────────────────────┤ Tracks │ ruler and lanes                    │ y │
│ ▸ OUTPUT  30 fps · -14… │        │                                    │ s │
│ ▸ EXPORT       [Export] │        │                         Curve tray │   │
└─────────────────────────┴────────┴────────────────────────────────────┴───┘
```

Two columns. The **left column** runs the full height: the Shelf, the Trimmer
dock under it when there is something to trim, and the OUTPUT and EXPORT strips
at its foot. It opens at about 240 px on the default 1400 px window and drags
wider to 45 % (`App.tsx`; 30 % until 2026-11-27). The **right column** is the
picture over the timeline, 64 / 36, with the divider between them draggable.
There is no right-hand column any more: the clip editor that lived there is
the Trimmer dock. Between the tool strip and the picture is **the panel
beside the picture** (since 2026-11-27; below): shut by default, it takes
no width at all; open, the picture shrinks beside it and is never covered.

**Full screen** is View → Toggle Full Screen. The way out is an **Exit full
screen** button across the top of the window, or **Esc** when nothing else — a
menu, a picker, a text edit, Settings, the Notepad, the Report card — is using it.

---

## The header

The project's name in the middle, a blue dot beside it while there are unsaved
changes (from 0.1.0-beta.2 also after **Recover**, since a recovered project is
not yet in its file), and the file's path after it. On the right, the **build stamp** — a
time of day, whose tooltip says the running app is stale if that time is old —
(from 0.1.0-beta.2 in development only: an installed app shows no clock;
0.1.0-beta.1 still shows it), from 0.1.0-beta.2 the **Notepad** button (its own
section, before Settings), and the **gear**, which opens Settings (below). The small dot on the
gear is the AI helper's, the same reading as its row in Settings: green only
when it runs with every helper feature; grey while it starts, installs or is
not installed, and for a pack that runs short of a feature or with a warning;
red for one that will not start.

Above the header, two bars, each only when it has something to say, the
second under the first:
- **The recovery bar**, when there is something to recover: "3dit has
  unsaved work from <name>, autosaved <time>." (the app's name from
  `src/shared/appName.ts` `APP_NAME`), with **Recover** and **Discard**.
  From 0.1.0-beta.2 (Round 1 of `docs/POLISH.md`): **Recover** first asks
  the close question when the project in the window has changes, then loads
  the copy marked unsaved (the dot shows, and closing asks); **Discard**
  deletes that autosave copy, unless its project is the one open now, so the
  bar does not come back; **Don't Save** on the close question deletes the
  copy of the project being closed too. (0.1.0-beta.1 only hides the bar, so
  it is offered again at the next launch.)
- **The update bar** (`UpdateBar.tsx`, since 2026-12-03), only in a
  packaged app, when its one check of the owner's update file,
  `https://downloads.3dit.meme/latest.json`, about 15 s after the window
  shows with the Settings switch on, found a newer version: "3dit
  <version> is out." with **Download** (opens
  `https://3dit.meme/download`, or a page under it that the file names, in
  your browser; drawn for every newer version; the app downloads nothing)
  and **Later** (the bar goes, and comes back only for a still newer
  version). It cannot show yet: the file names `0.1.0-beta.1`, the app's
  own version; a version reaches it when `scripts/publish-downloads.mjs`
  writes a newer one (`docs/BETA.md` R9, "Changed 2026-12-08"). Nothing of
  GitHub's is asked.

On a Mac the window has no title bar of its own, so the system draws its
close, minimise and zoom buttons over the top left of the page: outside
full screen both bars keep 84 px free there, and their words start after
the buttons (`src/shared/windowButtons.ts` `WINDOW_BUTTONS_ROOM`,
`windowButtonsRoom(platform, fullScreen)`, applied as each bar's left
padding; 16 px elsewhere, and on Windows, which keeps its own title bar).
For the same reason the header's name and path are cut with an ellipsis
rather than run under the buttons or the gear.

**The name.** The window's title, the Mac's app menu, the bars and every
sentence that names the app say **3dit** (`src/shared/appName.ts`
`APP_NAME`); the Open and Save dialogs list "3dit project" (the files
keep the `.forge` extension). In the development app the Mac menu's About,
Hide and Quit still say "forge" (`app.name`); an installed one says 3dit
throughout (as built; not yet seen on an installed app, `docs/BETA.md`
R12).

**The Help menu** (`src/main/menu.ts`), in order: **Keyboard Shortcuts**
(⌘/; Ctrl+/ on Windows), the shortcuts sheet (`Shortcuts.tsx`); **Set
Up…**, the setup card (below); **Show Logs**, which shows the app's log
file, `main.log`, selected in Finder or Explorer (made first if there is
none; nothing happens when it cannot be made); **Report a Problem…**, the
Report card (below). One report item; no item and no line anywhere opens
a GitHub page.

**The setup card** (`SetupScreen.tsx`; `src/shared/setup.ts`), "Set up
3dit", over the whole window. It opens by itself once, at a window's first
start (when the window's settings have no `setupSeen`), and again from
Help › Set Up… or **Setup list** in Settings (About 3dit); opening it closes Settings, and opening Settings closes it.
Under the title: "All of this is optional, and nothing downloads until
you press it. Help > Set Up… brings this list back." Then five rows, each
the same one Settings or the Library draws: **AI helper**
(Install, Repair, Update, Remove, as in Settings); **Speech model** ("For
Transcribe, captions and Best clips from your own videos."; the three
models and their presses once the helper can transcribe, else "Comes
after the AI helper." or "Not available on this computer."); **Asset
library** (the Library's row, with its size, bar and X); **Model
servers** (Settings' own, its key field included); **Subject finder**
("Used by depth moves on photos. Getting it now shortens the wait at the
first one."; **Get the subject finder · 109 MB**, then "Getting the
subject finder… N%" with an X, or "On this computer.", or "Could not check
for it just now. Close this list and open it again to try again."). Under
the rows "Graphics and effects are built in: nothing to download." (the
title templates come with the asset library); a failure raised while it is open shows in red above the
foot (e.g. "The subject finder could not be downloaded"); at the foot
"Downloads keep going after you close this." and **Later**. Nothing
downloads until a row's press, and closing it stops nothing. **Later**, its
X ("Close the setup list") and Escape close it, and it does not open by
itself again; a press on the
dimmed window does not. Keyboard Shortcuts, the Report card and New
project open over it and take the keys, and one Escape closes only the
card on top; while it is on top, keys pressed outside it (Space, S, the
arrows) do nothing to the timeline.

**The Report card** (`ReportProblem.tsx`), from Help › Report a Problem…
only, over the whole window: **What happened?** (the cursor starts there),
**Email, if you want a reply (optional)**, the line "This is what will be
sent. Nothing is sent until you press Send.", then the report as it would
go: **Version**, **System** ("macOS 15.5, Apple silicon", "Windows 11,
x64"), the switch **Include the last lines of the log** (on; off takes
the lines out of the box and of the report) and the log's last lines in a
box (at most 200, keys, your folders and most file names already taken
out; "The oldest
<n> lines were left out to keep the report small." when cut; "Nothing in
the log yet." when empty). **Cancel**, **Copy** (the same report on the
clipboard; "Copied.") and **Send** (greyed until the report is read and
words are written; "Sending…" while it goes). **Copy** leaves the email
out; **Send** sends it, to the receiver on 3dit.meme only. Opening the
card sends and fetches nothing. A failure shows its sentence above the
buttons, "The report could not be sent. Press Copy to keep it, and send
it another way." when the receiver did not take it. The card has no link
of any kind. After a success, "Sent. Thank you." and
**Close**. Escape, its X or Cancel close it (Escape does not leave full
screen); a press outside does not. From 0.1.0-beta.2, what was typed (the
message and the email) is kept, while the app runs, when Escape or the X
closes the card, and is back when it opens again; **Cancel** and a report
sent clear it.

**The log file** is not a panel: `main.log` with `main.1.log` and
`main.2.log` beside it, about 1 MB each, in the `logs` folder of the
app's data folder (`userData/logs`). Help › Show Logs is the way to it.
The data folder is `~/Library/Application Support/3dit` or
`%APPDATA%\3dit` for an installed app (as built; not yet seen on an
installed app, `docs/BETA.md` R12), and `…/forge` for the development
app. Keys, your folders and most file names are taken out of every line
(`[file].mov`), not titles (`docs/SECURITY.md` §16).
**File → New Project…** (⌘N; Ctrl+N on Windows) opens the New project screen:
name, shape, frame rate, **Start** or **Cancel**. Nothing else opens it.

**File → Open…** (⌘O; Ctrl+O on Windows) and **File → Open Recent**, and
closing or quitting (`src/renderer/src/projectRoutes.ts`,
`src/main/leaving.ts`, the words in `src/shared/leaveWords.ts`). From
0.1.0-beta.2: when the project in the window has changes, Open (after you
pick the file), Open Recent, New Project's **Start** and the recovery bar's
**Recover** ask the close question first, "Save this project before
closing?" with **Save**, **Don't Save** and **Cancel**. Cancel leaves
everything (the New project screen stays open); a Save that fails or is
cancelled goes no further. With no changes nothing is asked. Opening or
starting a project also empties the clipboard and the Director's brief.
Open Recent keeps up to ten projects between launches (main's settings);
one whose file is gone leaves the list a moment after the window shows;
with none, it reads "Nothing yet". Quitting while an export, a link download
or Clip it runs asks "An export or download is still running. Quit
anyway?", "Quitting stops it and removes the unfinished file.", with
**Quit** and **Cancel** (the default); on a Mac, closing the window alone
asks nothing about it and the work goes on. On a Mac, Cmd+Q quits once the
question allows it, and a window made again from the Dock asks again. The
installed app runs one copy: starting it again brings the open window
forward (the development app takes no such lock). 0.1.0-beta.1 asks none
of this before Open, Open Recent, New Project or Recover, and forgets Open
Recent at each start.

**The Edit menu and text boxes** (since 2026-11-25, `7553972`;
`src/main/menu.ts` `editSubmenu`, `src/shared/textEntry.ts`). With a text
box focused (a text, link, search or number box, a multi-line box, anything
editable in place; not a checkbox, a slider or a button, nor a greyed box),
the menu's **Cut**, **Copy**, **Paste**, **Delete** and **Select All** act on
the box's text, as Electron's own roles, so ⌘V / Ctrl+V pastes a link into
the URL box; anywhere else they act on the clips, as before. **Undo** and
**Redo**: from 0.1.0-beta.2 (Round 3 of `docs/POLISH.md`, `eff991d`), in a
text box they are the text's too, as Electron's roles, so ⌘Z / Ctrl+Z takes
back the typing and leaves the timeline alone (Redo keeps ⌘⇧Z /
Ctrl+Shift+Z there); anywhere else they are the project's. In
0.1.0-beta.1 they are always the project's. The timeline's presses (the
ruler, a clip, the playhead) give a focused text box's focus up first. So
do the other drags that hold the pointer (a caption or a transform in the
Preview, a crop, a fade handle, the volume line, a curve, a range handle):
`releaseFieldFocus` and `releaseFocusedField`,
`src/renderer/src/shortcutKeys.ts`. So ⌘Z after such a drag undoes the
drag, not the typing. In a text box **Duplicate** (Edit) and **Zoom to
Fit** (View, `viewSubmenu`) keep their click and lose their key, so ⌘D /
Ctrl+D duplicates no clip and a capital Z is a letter. Not tried in real
Electron yet. **Right-click** in a text box opens
**Cut**, **Copy**, **Paste** and **Select All**, each greyed as the box
allows; on selected text that cannot be edited, **Copy** alone; anywhere
else no text menu, so the page's own menus (a tile, a clip) are unchanged.
Read on the harness page on the Mac (a click in a text box reports the
text box focused, a click on the viewer not); the menu itself was tried by
the user in the development app on the Mac ("perfect everything is good
landed well"); not read on the Surface.

---

## The left column

### The Shelf, home

With no tool open the Shelf is a grid of sixteen tiles, in the order the user
drew them (sheet 20) but for two changes on the owner's word of 2026-12-09
(Narration, not built then, is last, and Strip flashes is hidden for 0.1) and
one of 2026-12-23 (UI Round 1, for 0.1.0-beta.2): the 3D props and Depth /
Parallax tiles are hidden too, and Grade is called **Looks**. 0.1.0-beta.1
still shows eighteen, with those two and Grade.
`shelf/tools.ts` is the list (`tests/shelfRegistry.test.ts` holds the order
whole): `SHELF_REGISTRY` holds every tool, and
`SHELF_TOOLS`, the registry less `HIDDEN_TOOLS`, is the one list the grid, the
folded strip and the harness read. The order:

Upload · URL · Library · Transcript · Director · Beat sync / Cut to words ·
Transitions · One photo · Grid split · Film strip · Text · Colour cards ·
Looks · Newspaper clipping · Card ring · Narration

On screen it is three to a row in the 240 px column (Upload, URL, Library,
then Transcript, Director, Beat sync…) and four from about 290 px; it is
the same order either way, read row by row. Each tile's tooltip says what the
tool is for. (In 0.1.0-beta.1 Narration's tile says **soon**; since
2026-12-27, for 0.1.0-beta.2, it is a tool like the others.) A tile whose
tool has a run under way wears a small spinning badge — a transcription
(Upload, Transcript), Find graphics (Transcript), a download (URL), the
Director directing, a reel (Beat sync and One photo, which share one; a depth
bake runs only inside a reel, so it shows there too), a grid. So a reel
started in Beat sync can still be seen from anywhere else.

**Where the two tiles went** (2026-12-23). What they held was moved first:

| tile | where it is now |
|---|---|
| 3D props | Library > **Props**: the block **Place props on spoken words**, over the pictures it places |
| Depth / Parallax | It built nothing. Its switch is Beat sync's own **Depth parallax**; how to get depth on one photo is **One photo**, whose note above its build button says how long it takes and what it downloads. After that, **Camera → Depth** in the dock |

Both are hidden, not removed: `HIDDEN_TOOLS` is
`['strip-flashes', 'depth-parallax', 'props-3d']`, and their entries and panels
stay in the code. Depth / Parallax is planned to come back as a real tool,
"Bake this photo" (`docs/PRODUCT.md` 6.5; not built); 3D props probably will not.

**Strip flashes is hidden, not removed.** `HIDDEN_TOOLS`
keeps its tile off the grid and the strip; its entry stays in the registry,
after Grid split, with its panel (`tools/StripFlashes.tsx`), the store's
`buildStrips` and `shared/automation/strips.ts`, so a project that already
holds its clips opens, plays and exports as before. Its section below
describes the panel as it is in the code. Nothing opens a hidden tool: an open
tool's id that is hidden gives no tool (`shelfToolById`), and the Shelf shows
the home grid; which tool is open is never saved in a file. To show it
again, take its id out of `HIDDEN_TOOLS`; no other source line changes. The
tests that say it is hidden change with it: `tests/renderer/shelfTools.test.ts`,
`tests/renderer/censusHomes.test.ts`, `tests/renderer/overlapCheckWiring.test.ts`,
`tests/renderer/shelfRender.test.ts` and `tests/shelfRegistry.test.ts`, whose
order test (it holds the order whole) then lists Strip flashes after Grid
split. The census's home and the overlap check's `tool-strip-flashes` state
come back by themselves, since both read `SHELF_TOOLS`; its 21 census rows,
taken out in `c8425bb`, go back into `tests/fixtures/ui-census.json` by
hand. `docs/TESTERS.md` may name it again: `tests/testersGuide.test.ts`
refuses only a hidden tool.

### The Shelf, with a tool open

Pressing a tile opens its tool, and the grid folds into a **strip** at the top
of the Shelf: a house tile ("All the tools") and then all sixteen tools again
as small icons, seventeen tiles in two rows, ten to a row. The open tool's icon is
**pressed** — a pale blue fill and a blue icon. Click another icon to switch
tools; click the house, or the pressed icon again, to go back to the grid. The
icons carry no words; the tooltip names each one. The five tiles with cards (Text, Colour cards,
Looks, Newspaper clipping, Card ring) are described together below. The
Director and the automation tools open on a header of their own; the other panels open straight onto their controls, and
the pressed icon is what says which tool is open.

The panel takes everything below the strip, and scrolls. Each panel runs inside
its own error boundary: a crash in one tool replaces that panel with the crash
message, not the whole window, and opening another tool starts clean. The
message is a plain line, with no stack. A crash outside a panel shows the
window's own crash card (`App.tsx`'s boundary around the layout) with **Try
again** and, from 0.1.0-beta.2, **Save**: saving, autosave and the menu stay
alive under it, and only the menu's Save, Save As and Stop recording, and
⌘S / Ctrl+S and ⌘⇧S / Ctrl+Shift+S, get through to the project.

### Upload a file, and "Uses:"

Every tool that works on media you bring starts with the same small block
(`tools/SourceLine.tsx`): an **Upload a file** button — the same pick-then-import
as the Upload tile — and a **Uses:** line that says what the tool will take,
read from the project by the same rule its build applies.

| tool | Uses: |
|---|---|
| Beat sync | all N photos in Upload; from 0.1.0-beta.2 the videos too, or "… in the order of their numbers" |
| Film strip | all N photos in Upload |
| Card ring | the first 12 of the N photos in Upload (all of them, when 12 or fewer) |
| One photo, Grid split | *name* — the selected photo, or the first one; or *name* — chosen below |
| Strip flashes (hidden for 0.1) | *name* — the shot under the playhead (or the longest shot, when none is) |
| Director | your pictures below, in order, less any left out |

The three tools that keep time to music — Beat sync, One photo, Grid split — add
a **Music:** line: the first song on an audio track and which track, or "no
music yet — upload a song, then drag it onto an audio track".

**Choose from media** is in One photo and Grid split only, because only their
builds take a photo to build from: the pool's photos with a thumbnail each,
the one the build will use ticked. Pressing the chosen one again goes back to
"the selected photo, or the first one". The choice belongs to the panel and is
forgotten when the tool closes.

A "photo" here is a picture you imported. The text cards, colour cards,
clippings and rings the editor draws are images too, and none of the tools
count them (`shared/edit/photos.ts`); nor the stills the app placed from the
Library (a sticker, a prop, an adjustment layer, a colour card, a title), which
carry `library`.

Folders in Upload (2026-11-20, below) change none of this: "in Upload" is
every photo in the project, in a folder or in none, and no tool takes a
folder as what it uses. A file taken out with Remove from project is no
longer counted.

**Not yet:** placing a song chosen with Upload a file (it only imports — the
song still has to be dragged onto an audio track; Beat sync's **Add music**
places one, below, and Best clips' **Music** chip in the URL tile has a song
laid for you, by Clip it); choosing several photos for the reel or the film
strip; and choosing from a selection made in Upload.

---

## What each tile holds

### Upload

An **Upload** button at the top — the same file dialog as every tool's **Upload
a file** and Beat sync's **Add music**, all of which import into this pool —
then the **media pool**: your imported files as a grid of thumbnails, not a list of
names. A camera gives you IMG_4821 and DSC_0037, so the picture is the only
thing that identifies a shot and the name is a caption over it. Video shows a
frame from 0.5 s in, because the first frame of a clip is very often black.
Each tile has its kind in the top-left corner and, for video and sound, its
length in the top right. Files dropped from the desktop anywhere on the panel
are imported ("Drop to upload"); a dropped folder becomes a folder of the
panel (below). From 0.1.0-beta.2, while an import runs (Upload's, a drop's
once its folders are listed), a line under the Upload button, outside it,
says **Importing 1 file…** or **Importing <n> files…**; the button's own
word is unchanged. An import probes 8 files at a time and converts 4 stills
at a time (`src/main/ffmpeg/probe.ts`, `src/main/imports.ts`). The files it
could not take make ONE notice from 0.1.0-beta.2
(`src/shared/importFailed.ts`): for one file "<name>: <reason>"; for more,
"<n> files could not be imported: <a>, <b> and <c>." (more than three:
"<a>, <b>, <c> and <k> more"), then the shared reason, or "Import one of
them on its own to see why." when the reasons differ. Notices still stay
until you close them. (0.1.0-beta.1 gives one notice per file.) The panel, the picture and the timeline are the only three
places that take a dropped file: a file or a link let go anywhere else in
the window does nothing, and the pointer shows it will not drop
(`src/renderer/src/dropGuard.ts`; words dragged into a box you can type in
still go in). A file on a network share named by its `\\server\share`
path, picked or dropped, is not imported: a toast gives its name and
"This file is on a network share or online, not on this computer. Copy it
to this computer, or map the share to a drive letter, then try again."
(`PLAIN_FILE_NOT_LOCAL`). Copy it here, or map the share to a drive letter
and import from that (a Mac share under `/Volumes` is a local path and
imports).

**Drag a tile onto the timeline** to say which track and when; double-click to
append it to the first track of the right kind. Drag one onto the **picture**
and a chip offers what it should become — see the preview below.

On a video or sound tile, a **captions** button in the bottom-right corner
(shown on hover) transcribes it; it is green once a transcript exists. From
0.1.0-beta.2 it shows only for a file with sound, or one that already has
words: not on a silent recording. When it
cannot, it is greyed and its tooltip says why: "needs the AI helper — install
it in Settings", "needs the speech model" (the one chosen in Settings, below),
or "the AI helper is starting".
While a transcription runs, a percent chip takes its place, and clicking the
chip cancels it.

When the AI helper can transcribe but the **chosen speech model** is not on
this computer, and the pool holds a video or a sound, a bar over the grid
reads **Transcribe needs the speech model** with **Get the speech model ·
464 MB** — that size is Small's, the default; the press names the chosen
model's (Settings, below, has the three); while it downloads, "Getting the
speech model… N%" with an X that stops it. While another model, pressed in
Settings, downloads, the press is greyed with no X, its tooltip "Another
speech model is downloading. Stop it first, or wait for it to finish".

When files have gone missing, a red bar above the grid says how many, with one
**Relink…** for all of them. From 0.1.0-beta.2, when some of them are
voice-overs or downloads from 3dit's own folder, a second line says so: "1
of them is a voice-over or download, which 3dit keeps in its own folder. To
bring it from another computer, copy the voiceover and downloads folders
from there (Help > Show Logs opens the folder next to them), then press
Relink and pick the folder you copied them into." (for more, "{k} of them
are voice-overs or downloads, …" and "To bring them …"). It also shows on
the same computer when such a file was deleted from that folder. A project
from the other computer finds its Library sounds, props and transitions in
this computer's own app folders by itself, and its titles, colour cards,
adjustment layers, built-in looks and emoji are made again here as it opens
(`src/main/openCards.ts`), when this computer has the asset library they
came from. (Since 2026-12-24, for 0.1.0-beta.2: one of the app's own props
needs no library. When it is not where the project says, it is found by its own
name in this copy's own `app_props` folder, never by name in a folder of yours.) A look file of your own (`.cube`) still has to be copied: until
it is, a title, colour card or adjustment layer that uses it shows as
missing. A missing file's tile says Offline. From
0.1.0-beta.2, a video this computer's preview cannot show (its own player
refuses it, and the probe has read the file, so a file that went missing
is never marked) shows the film icon and **No preview** on its thumbnail,
here and in Choose from media; Offline wins over it. It is not saved in
the project, and nothing is said about the export. A file or a
folder picked on a network share by its `\\` path is refused with the
same sentence and nothing is relinked: relink to a copy on this computer or
to the share's drive letter. A project kept on a share does not find the
footage beside it there (open it from a drive letter instead), and a file
that a project from someone else names on a share or by an address shows as
missing, its path kept, and is never looked for (`docs/SECURITY.md` §6).

**AVIF and HEIC** are converted to a PNG in the app's own cache on import (the
bundled ffmpeg cannot read either), and the pool shows the file under its own
name. The project remembers the file you chose, not the copy: move the project,
relink to a folder, or open it on the other machine and the AVIF is found and
converted again there. A HEIC from a phone: sharp has no HEVC decoder, so
in 0.1.0-beta.1 it will not convert. From 0.1.0-beta.2, on a Mac, the
Mac's own image tool (`/usr/bin/sips`) converts it and the picture is
turned upright like any other still; if that fails too, "HEIC photos that
will not convert on this Mac must be saved as JPEG first.". On Windows:
"HEIC photos cannot be opened on Windows. Save them as JPEG first.". Any
other still that will not convert: "This picture could not be converted.
It may be damaged.". The notice puts the file's name in front. From
0.1.0-beta.2 a **GIF** is converted the same way, to a still of its first
picture: it does not animate (in 0.1.0-beta.1 a GIF on the timeline failed
every export).

**Right-click a tile** for its menu (2026-11-20, `bb21eee`, `5b9160a`,
`a0a16af`, `49c836e`; `MediaPool.tsx` `PoolMenu`, in the clip menu's look,
from the same pieces, `ui/Menu.tsx`). It opens at the pointer, inside the
window, over the picture and the Trimmer dock; Escape or a click anywhere
else closes it. Each item is there only when it applies:

- **Add to timeline** — what a double-click on the tile does.
- **Transcribe**, or **Transcribe again** once the file has a transcript — a
  video or sound with sound in it, and not while it is being transcribed
  (the tile's chip is then its cancel); greyed with the same tooltip as the
  tile's own button.
- **Relink…** — a missing file; it asks for that one file (the red bar's
  Relink… asks for a folder).
- **Show in Finder** (**Show in Explorer** on Windows, **Show in folder**
  elsewhere) — a file that is there; it shows the file you imported, so a
  converted AVIF or HEIC shows its original.
- **Move to** — opens on hover: every folder, the file's own ticked;
  **New folder…**; and **No folder** for a file in a folder. The list opens
  upward or downward from its row, by the room there is, and scrolls when
  it is longer than that.
- apart, last: **Remove from project**.

A double-click on an item does the item once: the second press never reaches
the tile or the question that is now under the pointer.

**Remove from project** takes the file out of the project. It never touches
the file on disk. A file no clip plays goes at once. For one that clips
play, the menu turns into a question in its own place: "Used by 3 clips on
the timeline", then **Remove it and its 3 clips** ("Remove it and its clip"
for one) and **Keep it**. A photo that a card ring shows among other photos
is asked about too — "Used by 1 clip on the timeline", **Remove it**, **Keep
it** — and only the photo leaves the ring. Walking away from the question
(Escape, a click elsewhere) is Keep it. Remove is one undo step
(`shared/edit/removeAssets.ts`), and it takes: the file; every clip of it,
as the timeline's Delete removes clips, so a graphic's sounds go with their
graphic; a card ring made only of removed photos, with its own drawn "card
ring" image when no other clip uses that; the file's transcript, depth
planes, what the Director saw in it and its subject track; and the graphic
proposals on its clips or grounded in or anchored on it. A removed clip that was selected
is let go (the Trimmer dock closes), and a transcription or a depth bake of
the file that is running stops. While a reel, the grid or the Director is
being built, Remove from project and the question's remove are greyed, their
tooltip "Wait for the build that is running to finish", and a Remove asked
for anyway says that sentence and changes nothing.

**Folders** (2026-11-20, `a0a16af`, `49c836e`; `shared/edit/folders.ts`).
A folder lives in the **project file**, never on disk: making, renaming or
removing one changes nothing in Finder or Explorer, and no file moves.
One level: a file is in one folder or in none, and a folder holds no
folder. **New folder** sits at the right of the MEDIA heading. The panel
reads top to bottom: the files in no folder, as the grid it always was; then
each folder in its order, a header — the chevron (tooltip "Fold this
folder", or "Open this folder" when folded), its name, how many files are in
it, and **…** (tooltip "Rename or remove this folder") — over its files, or
over "Drag files here to put them in this folder" when it has none. Folding
is not an undo step and is not saved. With no folders the panel looks as it
did before them.

- **Naming in place.** New folder opens a field under the last folder
  ("Folder name", 40 characters at most). Enter makes it, Escape leaves it,
  and clicking away makes it when the name can be used. A name already
  taken, in any case, keeps the field open and says so under it: "There is
  already a folder called “Ceremony”". **Rename**: double-click the name, or
  **…** then Rename; the field holds the old name, and the files follow it.
- **The header's menu** (right-click the header, or **…**): **Rename**, and
  **Remove folder**, tooltip "Its files stay in the project, in no folder" —
  they go back to the top grid.
- **Moving files.** The tile menu's Move to; its **New folder…** names a
  folder in place and makes it with the file in it. Or drag a tile onto a
  folder's header or its files (the folder tints) to put it there, or onto
  the top grid or the space under the folders to put it in none. "Drop to
  upload" does not show for the panel's own tiles; a tile still drags onto
  the timeline and the picture as before.
- Each make, rename, move and removal is one undo step.

**A folder dropped from Finder or Explorer** onto the panel becomes a folder
of the same name, holding every photo, video and sound in it and in its
subfolders, all at one level: the folder's own files first, then each
subfolder's, each in name order (IMG_2 before IMG_10). Main reads it
(`src/main/dropFolder.ts`, which only reads). Hidden files (a name starting
with ".", such as the "._" files a Mac leaves on a card) and anything that is
not media are passed over; a link to a file inside the folder is taken, a
link leading out of it is not, and a linked folder is never opened. One drop
reads at most 2000 media files and 20000 entries of each dropped folder. A
folder of that name already in the panel, in any case, receives the files,
and a file already in the project is not added again (one in no folder goes
into it, one you put in a folder stays): dropping the same
folder twice adds nothing. Files dropped loose go in no folder, as always.
For each dropped folder the panel says at most one of the first four, in
this order, and the fifth beside it ("X" is the folder's name):

1. "“X” could not be opened, so nothing in it was added" — no folder is made.
2. "“X” has too many files to read in one drop: drop the folders inside it
   one at a time" — the bound came before any media; no folder is made.
3. "“X” has more files than one drop can add: only the first N were looked
   at" — the folder is made with those.
4. "“X” has no photos, videos or sounds in it" — no folder is made.
5. "1 folder inside “X” could not be opened, so its files were not added"
   (for more, "N folders inside “X” could not be opened, so their files
   were not added").

**Not there, by the design:** picking a folder with the Upload button;
folders inside folders; sorting or searching; folders made by date on their
own; deleting a file from the disk; folders in the Library drawer; a folder
dropped on the timeline or the picture (it still fails as a file the probe
cannot read); files from Finder or Explorer dropped on a folder's header go
in no folder, not into it; selecting several tiles at once. The tiles cannot
take keyboard focus, so the tile menu is the pointer's (a folder's "…" is a
button, so its menu opens from the keyboard too).

**Not yet:** selecting a pool item does nothing. Trimming a file before it goes
on the timeline — the Trimmer as a source monitor, sheet 21 — and the pool
grouped by kind (sheet 21), image presets (sheet 23) and per-item audio trim
(sheet 24) are all to come.

### URL

Paste a link and press **Download** (`IngestPanel.tsx`; `docs/INGEST.md`),
or press **Choose** and clip a video of your own. Since 2026-11-27 (the clip
maker's layout, `docs/CLIPS.md` §10a, and its follow-up `8c7aff5` on your
answer that evening) the tile's long things — the words' rows and Best
clips' cards — are in the panel beside the picture (below), and Best clips
ends the tile as one row of choices with Analyse last; since 2026-11-28/29
(lane 2 of §10a, source and count) the tile takes your own video as its
source, Best clips' row has How many and Size, and **Transcribe with
Whisper** makes words with the speech model; since 2026-11-29 (lane 3,
captions) the row has a **Captions** chip, and OUTPUT's caption block a
**Looks** row; since 2026-11-30 (lane 4, music and transitions) the row
has **Music** and **Transitions** chips, and Clip it lays your song and
blends your own video's clips. **A choice that is on is
lit** (`ui/lit.ts`): a pale blue tint, deep blue words, a thin blue ring
and a soft glow around it, so what is chosen is told from what is not at a
glance; the solid blue is kept for buttons that act (Download, Analyse, a
card's Clip it, Clip it on your video's words). Top to bottom:

- **The link box** ("Paste a video link"), then **Choose** and
  **Download**, side by side. **Choose** (quiet, a folder icon; its tooltip
  "Choose a video or sound file of your own to clip instead of a link — it
  is added to this project") opens the file picker for ONE file, "Video or
  sound" listed first and "All files" second; the file is imported into the
  project as the Upload tile imports one (one undo step; a file already in
  the project is used as it is) and becomes the tile's source. A picture is
  refused with "Choose a video or a sound file: a picture has no words to
  clip.", a video with no sound with "That video has no sound, so it has no
  words to clip.", and nothing is imported for either. **Download** (its
  tooltip "Download and put it on the timeline"; it read **Get** until
  2026-11-27): while the link's words are shown it reads **Full download**
  and is no longer the blue button — it downloads the whole video, not a
  pick (its tooltip: "Download the whole video and put it on the
  timeline") — and Enter in the link box does not press it. From
  0.1.0-beta.2 a Full download keeps the link in the box and the rows in
  place, and the video lands with the whole transcript and the link's
  credit, so the Transcript tile has its words (not for Instrumental,
  whose voice is taken out); in 0.1.0-beta.1 it empties the box and
  the video lands without words. A link with no words shown still clears
  the box. A second download of a link that is already in the app's
  download cache keeps the video's title from 0.1.0-beta.2 (kept beside the
  cached file); in 0.1.0-beta.1 it lands under the cache file's name. If the box
  would be squeezed under 5.5rem, Choose and Download go under it together.
  A link pastes into the box with ⌘V / Ctrl+V, Edit → Paste, or a
  right-click's **Paste** (since 2026-11-25; the header's note above). What
  is wrong with a link is said under it as it is typed.
- **With your own video as the source**, the box is replaced by **Your
  video** and the file's name (cut with an ellipsis when long; its tooltip
  the whole name), and a small link button ("Paste a link instead — your
  video stays in the project") that goes back to an empty link box (the
  link that was there is not put back; its words come back when it is
  pasted again). Nothing to download, so no Download, no kinds, no Just a
  part of it, no Get transcript and no yt-dlp note. New Project and Open
  clear the source, and so does removing the file from the project.
- **The kinds** (a link only), one row: **Video**, **Audio**,
  **Instrumental**, **Vocal**. The chosen one is lit and says its choice —
  **Video · 1080p** (2160p reads 4K), or **Audio · m4a** (shown upper case)
  — with a small chevron: press it and its list unfolds on a line under the
  row (under the row's last line when the row wraps), pushing what is below
  down: the quality for video (**4K**, **1080p**, **720p**, **480p**) or the
  format for sound (**m4a**, which copies what the site stores, or **mp3**,
  shown upper case). A choice folds it, and so do Escape and pressing
  another kind; only one such list is open in the window at a time. With
  Instrumental or Vocal chosen, **split after downloading** on a line of its
  own.
- **Just a part of it** (a link only; not shown while the link's words
  are), lit while on. It opens **From** and **To** — typed, not dragged,
  because the video's length is unknown until it is fetched — with **Fast
  cut** or **Exact cut — slower**, the chosen one lit.
- **Get transcript** (a link only) and **Transcribe with Whisper** on one
  row, with the **Transcript** toggle at the row's right end once the words
  are ready; under it, what each is doing.
- **Best clips** (below): its heading with the **Clips** toggle at that
  row's right end, then one row of choices read like a check list —
  **How many**, **Duration**, **Size**, **Captions**, **Music**,
  **Transitions**, and **Analyse** last at the row's end — then its
  pointer line.
- While downloads run, a line says how many and that the progress is under
  EXPORT, at the bottom left. The first download fetches yt-dlp (about 30
  MB) and says so beforehand. Since 2026-12-09 a link action you press
  (Download; Get transcript and Transcribe with Whisper, which both read
  the link's details first) also fetches the newest yt-dlp first when the app's own copy is more than
  14 days old, once a run, and once more when yt-dlp itself fails on a
  copy not fetched this run; a download's row then says "getting the
  newest yt-dlp" (or "yt-dlp failed, getting the newest yt-dlp", "trying
  again with the newest yt-dlp"). Get transcript and Transcribe with Whisper
  show no line for that refresh: it happens behind their spinner. From
  0.1.0-beta.2, when yt-dlp is not on this computer at all, their line
  reads **Getting yt-dlp (about 30 MB, only this once), then reading the
  link…** (below), and the first-download note goes once yt-dlp is there,
  without reopening the tile. A copy from
  `FORGE_YTDLP` is never replaced, and a failed refresh keeps the copy there
  was (`src/main/ingest/fresh.ts`; the full rules are `docs/INGEST.md`'s
  note of 2026-12-09 under "yt-dlp is fetched on first use"). Since
  2026-12-26, in the development app, a link sent from the phone does the
  same without a press here (Settings > Telegram, below).

**Get transcript** is greyed until the box holds a link, and while that
link's Whisper press runs (`tools/LinkTranscript.tsx`; `docs/CLIPS.md`
§3b). It reads the video's details and then its own captions — YouTube's
track, no media, no model, no AI helper — saying **Reading the link…** and
**Fetching the captions…** under its row meanwhile. From 0.1.0-beta.2,
when main has said yt-dlp is not there, the first line reads **Getting
yt-dlp (about 30 MB, only this once), then reading the link…**, and an
**X** ("Stop getting the transcript") sits beside the reading and
fetching lines: it stops the waiting only (a first fetch of yt-dlp still
finishes in the background, for the next press), drops the late answer
and puts back what was there before the press, the words or the empty
state. Over words the speech
model made, its tooltip says those words are replaced. When the words
arrive, the panel beside the picture opens on them by itself, on its
Transcript tab (only if the tile still shows what was pressed for); the
**Transcript** toggle ("Show or hide the link’s words, beside the picture";
for your video "Show or hide your video’s words, beside the picture"), lit
while the panel shows them, opens and closes it there. In the Transcript
tab, top to bottom:

- **Chapter chips**, one per chapter the video has, each named by its title;
  pressing one picks the words that start inside that chapter (a link's
  only: your own video has none).
- **The rows** (`tools/TranscriptRows.tsx`): each is `time | text`. Click a
  row's time or any word to pick that row; shift-click another row's time to
  extend the pick over every row between it and the row last clicked; shift-click
  a word to move the pick's end to it. Once the pick has been moved any other
  way — a handle, a key, a shift-clicked word — a shift-click on a row extends
  the pick as it stands, so a start set by hand stays. The picked words are
  shaded blue. In the gutter on the left are the two cut handles, **Start** (an
  arrow down to a line) and **End** (an arrow up to one): drag either up or
  down the rows and it snaps to a word — Start to a word's start, End to a
  word's end — and neither passes the other; with a handle focused, the arrow
  keys move it a word, and it keeps the focus as it moves from row to row
  (those keys stay with the handle — the window's arrows would move the
  playhead). With nothing picked they rest at the first and last word, and a
  line under the rows says how to pick. The rows scroll in their own list
  inside the tab.
- **"0:39.6 selected"**, the picked span's length, and under it **From** and
  **To** as read-only fields with **set by the words you picked** — sheet 12's
  fields, mirroring the run.
- For a link, **Clip download** (Clip it; its tooltip: "Download only the
  words you picked and put them on the timeline") downloads exactly the
  picked words' span (an exact cut) — the video, or with **Audio** chosen
  just its sound; a song's Instrumental or Vocal left chosen is not what it
  takes — and the clip lands at the end of the timeline with those words as
  its transcript — so captions can be switched on in OUTPUT at once — and
  the video's credit (title, channel, page) in its pool tile's tooltip. One
  undo takes the whole clip back. After it, a line says it lands when the
  download is done, and **Add another clip** keeps the rows and clears the
  pick for the next one; each clip is its own download. From 0.1.0-beta.2
  the line follows the link's latest Clip download: **Clipping. It lands
  on the timeline when the download is done.** while it runs; **It is on
  the timeline.** once it lands (while the clip is still there); **The
  clip did not download. Press Clip download to try again.** with the
  reason under it; **The clip download was stopped. Press Clip download to
  start it again.**; or **It finished under another project, so it was not
  placed here.**. After a failure or a stop the button is back. Add another
  clip clears it. (0.1.0-beta.1 keeps saying "Clipping" whatever happens.)
- For your own video, **Clip it** (solid blue; its tooltip "Put just the
  words you picked of your video on the timeline — nothing is downloaded")
  puts that stretch of the file on the timeline, where a link's clip would
  land, in one undo step; then **It is on the timeline.** and **Add another
  clip**. An undo of it offers Clip it again over the same pick.

**Transcribe with Whisper** (quiet, beside Get transcript) makes words with
the speech model chosen in Settings (small, medium or large-v3; its tooltip
names it), listening for the project's Listen for words. Nothing in it ever
downloads a model. For **your own video** its tooltip is "Transcribe your
video’s sound on this computer with the <model> speech model chosen in
Settings, listening for the project’s Listen for words" (with words already
there: "Transcribe your video again … — the words it has now are
replaced"); the words become the project's transcript of the file (one
undo step). For **a link**, with captions or without, the press downloads
the link's SOUND only, the whole video, transcribes it, and removes the
sound however the press ends; nothing is downloaded before the press, and
the tooltip says what will be: "Download this video’s sound (about 58 MB an
hour, the whole video) and transcribe it on this computer with the <model>
speech model chosen in Settings, listening for the project’s Listen for
words. Nothing is downloaded before you press." (over the captions' words:
"… — the captions’ words it has now are replaced"; over words it made
before: "Download this video’s sound again …"). It first reads the link's
details when Get transcript has not. The words land as the link's (as
captions' words do, marked in data as the speech model's) and the panel
opens on them. One press at a time: while a link's press runs, the button
is greyed for any other link and for your own video ("Whisper is already
transcribing another link. Stop it, or wait for it to finish.").

**Under Get transcript's row**, one thing at a time:
- For your video: **Whisper is transcribing your video…** with its per cent
  and an **X** ("Stop transcribing"); **Whisper could not transcribe your
  video. Press Transcribe with Whisper to try again.** after a failed press
  (only while it could be pressed again); with nothing yet, **Your video has
  no words yet. Transcribe with Whisper to pick a clip from them.**
- For a link, first what Get transcript is doing (above), then Whisper's
  line: **Reading the link…** (from 0.1.0-beta.2, with yt-dlp not there,
  **Getting yt-dlp (about 30 MB, only this once), then reading the
  link…**), **Downloading the sound…** or **Transcribing
  with Whisper…**, each with its per cent where known and an **X** ("Stop
  downloading and transcribing"; a Stop is not a failure); **Whisper could
  not transcribe this video.** with the reason after a failed press (only
  while it could be pressed again).
- **Whisper is still transcribing another link.** with its **X**, whenever
  a link's press runs and the box does not hold that link: under another
  link, under your video's row, or under an empty box.
- When Transcribe with Whisper cannot be pressed, why: **Transcribe with
  Whisper needs the AI helper** (the small underlined button opens Settings
  at the AI helper's row), **the AI helper is starting**, or the speech
  model's own press with its size (**Get the speech model · 464 MB** for
  small), the only thing that fetches it. This line shows under every
  pasted link, and under your video, while it holds.

In the tile, under Get transcript's row: when the details name no language,
**Choose the language** offers English, Hindi, Telugu, Tamil and Spanish —
unless the video has no caption track at all, which is said at once
instead. A video with no captions says **This video has no captions** and
**Transcribe with Whisper makes its words from the sound.**; its chapter
chips set From and To instead. If the fetch fails — offline, say — **Could
not get the transcript.** with the reason, and From and To stay typed
fields. (From 0.1.0-beta.2 a private or removed video says that too; before,
it was called one with no captions.)

**What needs the AI helper and the speech model.** Transcribe with Whisper,
for your video and for a link, needs both: the AI helper able to transcribe
(installed in Settings) and the chosen speech model on this computer. With
the helper missing or starting, or the model not downloaded, the button is
greyed and the line above says why; nothing downloads unless you press the
speech model's own press. Without them you can still choose your own video,
see its name, and use Get transcript, Best clips and Clip download on a
link with captions; your video has no words to pick or analyse until it is
transcribed. Pasting a link while the helper can transcribe asks it whether
the speech model is there (status only, never a download).

**Best clips** (sheet 27; `tools/BestClips.tsx`, `docs/CLIPS.md` §7.5 and
§10a; built 2026-11-23 to 25, split in two 2026-11-27, one row since
`8c7aff5`, How many and Size since 2026-11-28, Captions since 2026-11-29,
Music and Transitions since 2026-11-30)
is there whenever the box
holds a link or your own video is the source, the last thing in the tile
before the download lines. **In the tile**, top to bottom:

- The heading **Best clips**, and at that row's right end the **Clips**
  toggle ("Show or hide the clips Analyse found, beside the picture"),
  lit while the Clips tab shows, with the number of clips found on it.
- One row of choices, read left to right like a check list and wrapping
  when the column is narrow. Each choice is a chip reading its name and
  what is chosen, with a chevron (a value too wide for the column ends in
  "…", the whole of it in the chip's tooltip); How many, Duration, Size
  and Captions are always lit, since a value is always chosen, and Music
  and Transitions, which are on or off, are lit only while on, so "Music ·
  Off" reads as not chosen; pressed, its list unfolds on a line of its own under the whole
  row (after Analyse), the chosen one lit, and a choice or Escape folds it
  and puts the keyboard back on that chip:
  - **How many** ("How many · 3"; its tooltip "How many clips Analyse
    finds"): **1 · 2 · 3 · 4 · Custom**. Custom keeps the list open and
    shows a small box holding the count (its tooltip "Type how many clips,
    from 1 to 10"): Enter, or leaving the box, takes a whole number from 1
    to 10; anything else stays in the box, outlined, with **Type a whole
    number from 1 to 10.** beside it; Escape throws it away. A count of 5 to
    10 reads on the chip and lights Custom. Changing the count clears the
    cards.
  - **Duration** ("Duration · 1 min"; its tooltip "How long each clip
    should be"): **1 min · 2 min · 3 min · 4 min**.
  - **Size** ("Size · 9:16"; its tooltip "The shape each clip is made: on
    an empty timeline Clip it sets this project to it; a project of another
    shape with clips on it is asked about first"): **16:9 · 9:16 · 1:1**.
  - **Captions** ("Captions · One look"; its tooltip "How the captions
    look when Clip it turns them on in a new project or on an empty
    timeline: one look, two or three looks in turn, or your own"): **One
    look · Smart 2** ("Two looks in turn, changing every 5 lines") **·
    Smart 3** ("Three looks in turn, changing every 5 lines") **· Custom**
    ("One look of your own: choose the font, the size and the place").
    Custom keeps the list open and shows three controls on its line,
    wrapping as whole groups: **Font** (the system's own list of the
    families the OUTPUT strip's font picker lists, the family shown and
    then the style's own first, its tooltip "The
    captions’ font"), **Size** with a minus ("Make the captions smaller")
    and a plus ("Make the captions larger") either side of the per cent, 2
    to 30, each greyed at its end, and **Place**: **Top**, **Middle**,
    **Bottom**, the chosen one lit. Each shows the project's caption style
    until you change it, and only what you change is kept (put back to the
    style's own, it is not). The choice is not saved anywhere: New Project
    and Open leave it as it is, and an app restart puts it back to One
    look. It is read when a card's Clip it is pressed (or when the size
    question is answered), so changing it later does not change that card.
    While the list is open, a last line on it (after Custom's controls)
    when the look chosen draws a font that comes with the asset library
    and is not here, the families as Clip it would write the choice: "This
    look’s font comes with the asset library. Until you get it, captions
    may use another font." (`CaptionsFontLine`, the OUTPUT strip's line
    below); gone once the library is installed.
  - **Music** ("Music · Off", unlit; with a song "Music · " and its name,
    cut in the middle with "…" past 14 characters, lit; its tooltip "A
    song of yours under the clips Clip it makes, softer while anyone
    speaks", and with a song ": " and the song's whole name after it):
    **Off** ("No song: Clip it leaves the sound as it is") **· Choose a
    song…** ("Choose a sound file of yours from your computer") and, once
    one was chosen, the song (its whole name as its tooltip), so Off and
    back is one press. Choose a song… keeps the list open and opens the
    system's dialog listing sound files only; the file is read where it
    lies and never copied, and joins the project only when Clip it lays
    it. A file with no
    sound to use (a video, a silent or unreadable file) is refused under
    the list, **That file has no sound to play under the clips, so nothing
    was changed.**, until the next choice or the list folds. Not saved
    anywhere: New Project and Open leave it, an app restart puts it back to
    Off; read when a card's Clip it is pressed.
  - **Transitions** ("Transitions · Off", unlit, or "Transitions · On",
    lit; for your own video its tooltip "A short blend between the clips
    Clip it places from your own video, one after another; with a song,
    the song is moved so its beat falls on the blends"): **Off** ("Clip it
    puts each clip straight after the one before") **· On** ("Clip it
    blends each clip into the one before, when that clip has the video to
    spare"). For a link it is greyed, reads Off whatever is set, and its
    tooltip says why: "For your own videos: a clip from a link is one shot,
    so it needs no blend"; what you set comes back on your own video. Not
    saved anywhere, as Music; read at the press.
  - **Analyse**, last, at the row's right end ("Find the stretches of this
    video most worth posting, from its words — nothing is downloaded"), the
    one solid blue button.

  How many and Duration are greyed and folded while Analyse looks; Size,
  Captions, Music and Transitions stay live. The clip maker's later
  choices (`docs/CLIPS.md` §10a) go into this row, before Analyse. With
  all six chips, the row takes five lines with the left column at 231 px
  (the row 207 px): How many | Duration, Size | Captions | Music |
  Transitions, Analyse (read on the harness page on the Mac at 1100×680,
  2026-11-30, in one state). Before Music and Transitions, at the 240 px
  column: three lines, Analyse last, four while Analyse spins (2026-11-29);
  before Captions, at 1100×680 with the Size list unfolded, the row 216 px
  wide: How many 103 px, Duration
  113.5 px, Size 86.4 px, Analyse 61.7 px; How many · 10 was seen only by
  eye.
- Under the row the pointer, one line saying why Analyse is greyed:
  **Best clips reads the video’s words: press Get transcript or Transcribe
  with Whisper first.**, or for a video with no captions **This video has
  no captions: press Transcribe with Whisper to make its words first.**,
  or for your own video **Best clips reads your video’s words: press
  Transcribe with Whisper first.** (none of the three while Whisper is
  making those words), or **Best clips is still looking at another
  video.** while another run goes on (one Analyse at a time: Analyse stays
  greyed until it ends, at most three minutes, after which the talk's own
  signals pick).

Analyse reads the words already there (captions, the speech model's, or
your video's) and downloads nothing; pressed, it folds whichever list of
the row is open and opens the panel beside the picture on its Clips tab.

**In the Clips tab**: **Looking for the best stretches…** while it looks
(or **Best clips is still looking at another video.**), from 0.1.0-beta.2
with an **X** ("Stop waiting for the model") on that line: the cards land
at once from the talk's own signals with the note **You stopped waiting
for the model, so these are picked from the talk's own signals.**, and
Analyse is free again. It stops the waiting only: the model's request runs
to its own end and its answer is dropped. Then as many cards
as How many asked for (fewer when the video has fewer good stretches), in
the video's order, one to a row in a narrow panel and two or more in a
wide one (no card under 15rem). Each card: a tall 9:16 face with the
stretch's length on it (no thumbnail; the face is 9:16 whatever Size is
chosen), the title, the why, the range ("0:01.0 – 1:04.6") and the word
count, who picked it (**Picked by the model** or **Picked from the talk's
own signals**), a note when the model's pick, title or reason was not
used, and **Clip it** ("Download just this stretch and put it on the
timeline, with its words and the link’s credit"; on your own video "Put
just this stretch of your video on the timeline, with its words — nothing
is downloaded"). Under the cards, why there are fewer than asked, and how
the model did (with no model: **Picked without a model, from the talk's
own signals.**). A model is the one set up in Settings; with none, the
talk's own signals pick. With nothing found yet the tab says what to
press, one line: **No clips yet. Paste a video link, or Choose your own
video, in the URL tile to find its best clips.**, **No clips yet. Press
Get transcript or Transcribe with Whisper in the URL tile, then
Analyse.**, for your video **No clips yet. Press Transcribe with Whisper
in the URL tile, then Analyse.**, **No clips yet. Press Analyse in the URL
tile, at the end of Best clips’ row.**, or, for a video with no captions,
the no-captions pointer above.

**Clip it on a card**, for a link, downloads exactly the card's stretch
(an exact cut) with its words and credit, as Clip download does; for your
own video it puts the stretch of the file on the timeline with nothing
downloaded. Where it goes follows **Size**: with nothing on the timeline,
this project is set to that size; with clips already there (or another
card's clip on its way in) and the project already that shape, the clip
is added and nothing is asked; on a project of another shape, the card
asks in place: **This project already has clips on its timeline.**,
**Start a new 9:16 project for this clip** (the size chosen in its words;
under it **Saves this project first, then opens a new 9:16 project with
just this clip.**, or **This project is saved and stays as it is; a new
9:16 project opens with just this clip.**; greyed with **Waits until the
clip downloading now has landed in this project.** while another card's
clip is on its way into it), **Add it to this project** (under it **Adds
it to this timeline as it is. The project keeps its shape, so nothing is
reframed.**, or on a canvas narrower than a landscape video, 9:16 or 1:1,
**Adds it to this timeline and follows faces. The project keeps its
shape.**) and **Not now**. On your own video, Start new takes the file
into the new project and keeps it as the tile's source. Once sent, the
card lists in place of Clip it what ran and what was skipped, and why,
under **Download**, **Shape**, **Follow the subject**, **Captions**,
**Graphics**, **Music** and **Transitions** (for example "on the timeline." or, on your video, "not
needed: placed from your own video.", "this project set to 9:16.",
"skipped: the AI helper is not installed, so the crop is centred.", "on.",
"none found in this stretch."); a failed line is red. **Captions**
follows the Captions chip as it was at the press: One look "on." (or "on,
kept off the faces." with a subject track), leaving a project's looks in
turn as they are; Smart 2 "on, 2 looks in turn." (or "on, 2 looks in turn,
kept off the faces."); Smart 3 "on, 3 looks in turn." (or "on, 3 looks in
turn, kept off the faces."); Custom with something changed "on, in your
own look." (or, with no place chosen and a subject track, "on, in your own
look, kept off the faces."), the looks in turn cleared and, with a place
chosen, Smart placement set back to the style's; Custom with nothing
changed reads as One look. Into an existing edit the captions are left as
they are, whatever was chosen: "already on in this project, left as they
are." or "skipped: this project has captions off, and they are left
off." **Music** follows the Music chip as it was at the press: Off
"skipped: Music is off."; with a song, ONE song under every clip Clip it
placed in this project, on a track named **Music**, from the first clip's
start to the last one's end, softer while anyone speaks, faded in and
out, a short song repeated with a 1 s crossfade: "your song plays under
the clip, softer while anyone speaks.", and for a later card "your song
now runs under every clip, to the new end." (one undo step each). Left
alone: "skipped: this project has music of its own, left as it is." or,
when you changed or locked the song on the timeline, "skipped: the song on
the timeline has changed since it was laid, so it is left as it is.";
failed: "could not be added: there is no room for another track.",
"could not be added: the song could not be read.", "could not be added."
With Transitions On on
your own video and a blend to fit, the song is slid by up to a bar so its
beat falls on the blends: "reading your song’s beat…", then "your song
plays under the clips, softer while anyone speaks, slid so its beat falls
on your blends:" (or "your song now runs under every clip, to the new
end, slid so its beat falls on your blends:") and "every blend is on a
beat." or "the farthest blend is 0.12 s from a beat."; without the AI
helper the plain line and "Its beat is not fitted to your blends: that
needs the AI helper.", and when the beats could not be read "Its beat is
not fitted to your blends: the beats could not be read." **Transitions**:
"skipped: Transitions is off.", on a link "skipped: a clip from a link is
one shot, so it needs none.", and on your own video "blends into the clip
before it." (a third-of-a-second dissolve laid over the end of the clip
before, which plays on into its own file; nothing after it moves; one
undo step), or a reason it stays a cut: "skipped: there is no clip before
this one to blend from yet.", "skipped: the clip before has no more of its
video to blend with, so it stays a cut.", "skipped: the clip before
changes speed as it plays, so it stays a cut.", "skipped: the clip before
is not one Clip it made, so the cut is left as it is.", "skipped: the clip
before does not end where this one starts, so nothing is blended.",
"skipped: this cut already has a transition, left as it is.", "skipped: a
sound has no picture to blend.", or failed: "could not be blended." Either
step says "skipped: the clip is no longer on the timeline." when the clip
has gone. Where two clips overlap only the incoming
clip's captions show. The follow runs only when the canvas is narrower
than the clip's picture. Captions are turned on
only in a new project or on an empty timeline; graphics wait until no face
finding and no beat reading is running, and a beat reading waits for a
graphics run. Every card's Clip it is greyed while a card's question
is open over the words on screen, and a link's card while a download is
being asked for (your video's cards download nothing, so they are not
held). A card whose clip was undone or removed offers Clip it again.

**Not there:** no thumbnail on a card; no button for the face finder on a
card: a missing one is a line pointing at the Trimmer's **Follow the
subject**, which fetches it; no dragging a
pool file onto the tile, and one file at a time. Best clips' row's
choices are not saved: an app restart puts each back to its default, and
no recipe of them can be saved (save as my recipe, the clip maker's lane
5, is held until after the beta, `docs/CLIPS.md` §16.111); no Graphics on /
off choice in the row (a card's Clip it runs graphics as one of its
steps). Picking rows of a clip
already on the timeline is in the panel's Transcript tab, opened from the
Transcript tile (below). **Read where**: the tile's rows and the panel
were read on the harness page on the Mac (lane 1 on 2026-11-27, lanes 2
and 3 on 2026-11-29, lane 4 on 2026-11-30), not in the app or on the
Surface; no real link was pressed for Whisper, no real file went through
Choose and no song through Choose a song….

### Narration

In 0.1.0-beta.1 a tile marked **soon**. Since 2026-12-27 (for 0.1.0-beta.2,
`tools/Narration.tsx`) it opens on a choice: **My words, my photos**, with
three small posters, **My video** (2026-12-28), and **Write it for me** (a
topic, sheet 28), "Coming soon". The first page is the last one used as soon
as the project holds lines; the arrow at its top goes back. One project can
hold both, and each page's **Build** and **Clear** leave the other's posters
alone.

**My words, my photos**, from the top:

1. **The box** "Your lines". One line is one poster; at most 30 are made. It
   is the person's text as typed: nothing in 3dit changes a word of it.
2. **Add photos or videos**, or drop them anywhere on the page. A video on a
   poster moves, cut out and printed in dots like a photo; its row has
   **Begins at**, the moment of it that is shown. Photos are cut out one
   after another ("Cutting out photo 2 of 3") while the person goes on. With
   no subject finder or no AI helper the whole photo is printed, and the page
   says so and offers them. Photos that were moved on the disk are named here:
   drop them again and their posters are mended. They go to the lines in the
   order they were added. **Match photos**, beside them once an AI model that
   sees pictures is running, has the model look at them (at most forty) and
   pick one for each line; an X stops it. A picture the person picked stays,
   and so does the design of a line with a number or an offer, unless a photo
   that suits it is on no other poster.
3. **Look**: three sets of colours (**Print**, **Cobalt**, **Garden**), the
   three colours by themselves, **Dots** fine, medium or large, and the
   **Big word** in CAPITALS or as typed. It is for all the posters.
4. **A small poster beside each line**, drawn while one types. Press a word
   of the line to make it the big one, or drag over two or three. Press the
   small poster to open its row: **Picture** (none, a photo, one of 3dit's own
   138, up to three side by side), **Design** with its **Background** (those
   that do not fit are named under "12 more do not fit here"), how long it
   **Stays**, and once it is built **Make this poster again**. A line that is
   too long has **Divide it**: the AI model says where, else the rule does,
   and only the person's own words are cut apart.
5. **Timing**, a fold above the foot that says beside its name what sets the
   times: **Song** (the posters change on its beats), **Voice** (each is there
   when its line is said, its big word on the word) or **By length** (long
   enough to read). By itself 3dit takes the voice if there is one, else the
   song, else the length. **Add a song** and **Add a voice** choose a file; a
   sound that was dragged onto a track is asked about once, "Is … a song, or
   your voice?". **Use the words I said**, under the box, writes the words of a
   recording into it, a sentence to a line. A song that is too short repeats
   until the last poster or the last word, and one that is too long ends with
   them; **Play it once** in the fold turns the repeating off. Under a voice
   the song is turned down and steps back while somebody speaks.
6. **Build 4 posters**, then **Build again** (only the lines that changed)
   and **Clear** (the posters go, the lines stay). They are ordinary clips
   from there: move, trim, change or delete any part. What was changed by
   hand stays until **Make this poster again**. A poster deleted on the
   timeline stays away until its row's **Make this poster**. One Undo each.

A prop on a poster lands with its own sound (Library > Props, below). Upload
shows the person's own files and not the posters' cards and prints.

**My video** (2026-12-28, `tools/MyVideo.tsx`): somebody talking to the
camera, with posters and labels on top while they talk. From the top:

1. **Add your video, or drop it here**. If there are videos in the project it
   asks "Which one are you talking in?". An upright video in a wide project
   says so, with **Switch to 9:16**, here and over the picture.
2. **Hear what I say**. The AI helper writes down the words, and the person
   finder (249 KB, once) comes with the press. Nothing leaves the computer.
3. **The lines**. About one in three becomes a **Poster** that covers the
   screen while it is said, some get a **Label** beside the face, and the rest
   nothing: they are folded, "4 lines get nothing". Each row has the three
   presses, and on a poster everything My words has: the big word, the picture
   (oneself moving, whole or in dots, a photo, a prop), the design, the time.
   Words that may be misheard are underlined; **Next one** goes to the next of
   them and **Enter** says that a line is right. 3dit puts no doubted word on
   the screen by itself: such a line says "Nothing yet: not heard clearly.",
   and gets its poster or label when it was checked. Words that are typed over
   are what the poster and the captions say. **Hear it again** takes names to
   listen for; what was changed by hand stays.
4. **Look**, as on the other page.
5. **Build 9 posters, 2 labels**, **Build again**, **Clear**. What the person
   says is never cut or moved.

Between the video and **Look**, once the lines are there: "17 long pauses.
Without them your video is 15 seconds shorter." with **Cut them** (one: "Cut
it"). One press, one Undo, before a Build or after it; about a third of a
second stays, half a second after a sentence. Posters, labels, captions and
what lies over the talk go with their words, a song under it is not cut, and a
recorder's sound or a second camera is cut with it. The foot of the page then
says how many went, and what stayed where it was. With no long pause there is
no line. Where the room is as loud as the voice: "It is too loud around you to
find the long pauses." Nothing is cut, and a sentence says why, where the video
or another recording of it is on a locked track or speeds up or slows down.

**Captions of such a talk** (OUTPUT > Captions) are one row that stands under
the chin, and are silent while a poster or a label says the line. OUTPUT's
**Margin** shows the place they have there; moved by hand they stay where the
hand put them. Everything else about them is as it was.

### Library

The shipped assets (`Library.tsx`). Search across the top, with the count, the
**package** button and **Rescan**. Under it the drawers, each with its count:
**Fonts, Props, Stickers, Transitions, Titles, SFX** (and, since 2026-11-15,
**Graphics** after SFX, below). It opens on Stickers;
once more than one sticker category is installed, a row of category chips
appears above the grid.

*(2026-12-24: the Props drawer has pictures of the app's own and places props
on spoken words; see "The Props drawer" below.)*

Drag anything onto the timeline, or onto the picture (on the timeline a graphic
tile goes only onto a video track, since 2026-11-15). Transitions are dropped
on a clip's incoming edge; the eight Built in ones also apply on a click to
the selected clip (from 0.1.0-beta.2 the library's own transitions too)
(Transitions, below). A title template lands as a clip whose words are
edited in the dock (Title text); from 0.1.0-beta.2, placed in a 9:16 or 1:1
project it sits at the edge its template draws at (read from the template's picture: the headers and some others at the top,
the footers and some others at the bottom, the rest centred), and a title placed before stays
where it was. The font drawer is a specimen book: fonts are
chosen in the font pickers, and a font tile cannot be dragged.

A **sound effect** is a row, not a tile: clicking it plays it and opens it in
the **Trimmer dock**, where its handles choose the part you want and **Add at
playhead** places it. Leaving the Library ends the audition. From
0.1.0-beta.2 one sound plays at a time: while it plays its row shows "■"
with the tooltip "Stop"; a click on another sound replaces it, and a click
on the playing row, another drawer, the dock's X or leaving the Library
stops it.

The **package button** opens the **asset packs** — the downloads that put
things in here in the first place. It opens on its own the first time the
library is empty, which in an installed build is the first launch: an installer
ships no assets but the app's own two Noto faces (Hindi's and Telugu's, under
Fonts; `docs/CLIPS.md` §6.20) and, from 0.1.0-beta.2, its own 138 props, none
of which count as a library, so an empty Stickers drawer is where most people
start and the offer has to be in it. An empty drawer in a library that is not empty offers
**Get stickers →** (or whichever drawer it is). From 0.1.0-beta.2 an empty
drawer says where its files come from instead of "Nothing here." ("Emoji
come with the asset library." on Stickers, and the like; **Get sfx →** reads
**Get sounds →**; Props offers nothing to get, below), a search that empties a drawer says `No matches for
"<the words>" in <Drawer>.` with nothing under it, and no line shows a
folder's path. See `docs/ASSETS.md`. Nothing
in the editor needs a pack; they add choices. Each pack's **Get** (or
**Update**) downloads it from the owner's storage,
`https://downloads.3dit.meme/packs/…`, never GitHub, reads no more than
the size the app holds, checks the sha256 it holds and only then unpacks
it; the list's
refresh button reads the owner's release file there,
`https://downloads.3dit.meme/packs/released.json` (since 2026-12-16,
`2e72e1b`; before, it looked for a newer list beside the library's file).
**Coming soon**: from 0.1.0-beta.2, the ten sticker packs and **Meme sound
effects** stay in this list as ONE row (since Round 8 of the fine-tuning,
`PackList.tsx` `HeldRow`), "10 sticker packs and 1 sound pack", their names
under it and one greyed button reading **Coming soon**; pressing does
nothing, and main refuses to install them. **Asset library** above them still offers **Get**. A held
pack already installed keeps a row of its own with **Remove**, with the line "Installed. Once
removed, it cannot be downloaded again until it is released.". From
0.1.0-beta.2 **Remove** asks first, in the row: "Remove this pack? Clips
made from its files may go missing." (for such a held pack "Remove this
pack? It cannot be downloaded again until it is released."), with **Keep
it** and **Remove it**; only Remove it removes. The list's refresh button's
tooltip reads "Check which packs are available". They read
**Get** again once the release file names them, after a press of the
list's refresh, opening the list with the package button, the empty
drawer's **Get … →**, or an install finishing; the list that opens by itself on an empty library does not ask
(`docs/ASSETS.md`, "Holding and releasing packs (2026-12-16)").
0.1.0-beta.1 still offers Get on all twelve.

**Where the pack list stands.** Above the tiles in Fonts, Stickers,
Transitions (there under the Built in ones), Titles and SFX. On **Props** and
**Graphics** it is **under the pictures**, because those are the app's own and
are there with no library (Graphics since 2026-11-15, Props since
2026-12-24). On those two drawers the package button brings a list that is
open but out of sight into view first, and only a press while it is in view
shuts it; opening it brings it into view too. The button takes the first click
of a double-click only, and so does every button on a pack's row, so
double-clicking **Get** no longer cancels the download.

**The Props drawer** (2026-12-23/24, UI Round 1, for 0.1.0-beta.2). The chip's
tooltip is "Props, and placing them on the words you say". First, since
2026-12-27, the switch **Prop sounds** ("Each prop lands with its own sound"),
on unless it is turned off: each of the app's own 138 props brings a real
recorded sound when it is placed, by hand, on a spoken word or on a poster. It
is an ordinary sound clip on a track named **Prop sounds** that moves, is
copied and goes with its prop, and can be turned down or deleted by itself; it
is set as far under a quiet voice as under a loud one. In a video with nothing
else to hear the export makes them louder, all alike, until the highest of them
has no more room, and the OUTPUT strip says "up to -14 LUFS". They have tracks of their own number, two, whatever the
person's twelve. Off takes them all away, on brings them back as they were.
They are not listed in Upload. A
picture of the person's own, an older pack's prop and a prop placed before
this build bring none. Then, from the top:

1. **Place props on spoken words** (`tools/Props3d.tsx`; it was the 3D props
   tile). **Frequency** (1 to 20 a minute, 4 at first), then **Place props**,
   which reads **Regenerate** once props are placed, with **Clear** beside it.
   Placed, it says "3 placed. They are ordinary clips: move, trim or delete
   any of them." and **Why these fired** lists up to twelve reasons
   (`"flame" matched …`). With no transcribed clip on a shown video track the
   button is greyed, with "Transcribe a clip on a video track that is showing:
   props fire on its spoken words."; while another maker builds, "Wait for …
   to finish". The block is not drawn while something is typed in the search.
   It is drawn with no props too, so an old project's can be cleared.
2. **The pictures**, dragged onto the timeline or the picture as any sticker
   is. The app's own 138 (`assets/app_props`, nothing to download) are under
   thirteen headings: **Hype** 9, **Reactions** 12, **Money** 10, **Ideas** 8,
   **Tech** 23, **Creator** 18, **Celebrations** 6, **Food** 10, **Style** 8,
   **Home and shop** 9, **Nature** 9, **Life** 8, **Travel and sport** 8. Any other prop, the asset
   library's or your own, is under **More**, last; a library picture with the
   same name as one of the app's is not shown twice. While something is typed
   the matches are one grid with no headings, and a group's name is a search
   word too.
3. **The pack list**, when it is open.

There is no "Get props". An empty Props drawer can only be a copy of the app
that has lost its own pictures, and says so: "The props that come with 3dit
are missing from this copy. Install 3dit again to bring them back."

A prop placed on a word lands at 40% in the upper right, not over the speaker,
for a second and a half or up to the end of the video. "N a minute" is an even
gap, and two placed props are never on screen together. When nothing is
placed a notice says why: no keyword matched, or "A
keyword was spoken, but too close to the end of the video: a prop needs half a
second to show.". The words are `PROP_TAGS` in `src/shared/automation/keywords.ts`,
the pictures and their groups `APP_PROP_FILES` and `APP_PROP_GROUPS` in
`src/shared/assets/catalog.ts`.

**Graphics** (since 2026-11-15, try-out 1's piece 6; `docs/CLIPS.md` §6.6's
try-out note, `graphics/library.ts`) is the last chip, after SFX, with its
count: the graphics engine's templates as ten tiles in two columns,
**Counter, Bars, Steps, Quote, Ring, Keyword, Lower third, Timeline, Before
and after, Versus** (the last three since 2026-11-25, step 6's 3D templates,
`docs/CLIPS.md` §9), each a face drawn
in the project's look (OUTPUT's Graphics section) with its name under it; a
look or accent change redraws them, and the search filters them by name. A
tile's tooltip is its name and "— click to add at the playhead, or drag onto
the timeline". **Click** a tile: it lands at the playhead on the top
unlocked video track. **Drag** it onto the picture: the same, with no Fill
or Fit chip. **Drag** it onto a video track: on that track, at the dropped
frame; an audio track refuses it with "That belongs on a video track". Each
lands as one undo step, selected, with the dock open on its **Graphic**
panel, in placeholder words to type over ("100" and "Your label here",
"Compared", "Step by step", "Your quote here", "75%", "Your words here",
"Speaker name" and "Their role"; a lower third over a file with a Speaker
takes that name; a timeline "2020" "First moment", "2022" "Second moment",
"2024" "Third moment"; a before-and-after "Before" "10" and "After" "100"; a
versus "This one" "40" and "That one" "60"). It is refused, with a notice, where another graphic or a
Director card is on screen ("another graphic is on screen then"), over a
zoom punch, where no third is free of the captions, and where every video
track is busy then ("No free video track at that time"). It is yours: Clear
graphics, Find again and Direct's Clear leave it, and its sounds follow
**Graphic sounds**. The drawer needs no pack and no catalogue: its tiles
show while the library loads, when it failed and when there is none (the
catalogue's error, "Scanning…" and "No library loaded" are not shown
there), a search that empties it says only "Nothing here." (from 0.1.0-beta.2,
`No matches for "<the words>" in Graphics.`) and it offers
no "Get … →", and on an installer's empty library the asset packs
come after the tiles. The callout is not offered: placed by hand it has no
face to point at, and it would draw nothing over footage with no subject
found or over no footage.

### Transitions

The same Library, opened on its Transitions drawer. At its top, under the
heading **Built in**, the app's eight own transitions as tiles in two
columns, each its name: **Dissolve, Quick dissolve, Slide from right, Slide
from left, Slide from below, Slide from above, Slide and fade, Zoom in**.
They are `TRANSITIONS` (`src/shared/transitions/registry.ts`), the same table
the dock's **Transition in** reads, imported by
`src/shared/transitions/builtIn.ts`, never copied; they need nothing
installed and show with or without the asset library, and the search and
the drawer's count include them (Transitions 8 on an empty library). A
tile's tooltip is its name and "— click to apply it to the selected clip,
or drag onto a clip" (from 0.1.0-beta.2 "<name>: click to apply it to the
selected clip, or drag onto a clip", a library wipe's too). **Click** one with a clip selected: that clip's
transition in becomes it, at the transition's own default length, as one
undo step, and "<name> applied"; with no clip selected, "Select a clip
first, then click a transition to apply it.". **Drag** it onto a clip:
the same drop path as the library's. Under them come the asset packs and
the library's own transitions, which are applied by dragging only (from
0.1.0-beta.2 a click applies one to the selected clip too, with the same
notices); with no
library transitions the drawer says "More transitions come with the asset
library." where it said "Nothing here.", with its way to the library
under it. A transition's family, its length and the tag filter are in the
dock's **Transition in** once its clip is selected, and on the timeline a
transition is a striped chip across the cut — click it to edit,
double-click to remove.

Clip it lays one itself (since 2026-11-30, `docs/CLIPS.md` §10a, lane 4):
with Best clips' **Transitions** chip On, each card of your own video
comes in with a dissolve over the end of the card clip before it, which
plays on into its own file, so nothing after the join moves. Removed by
hand, that dissolve is treated as a rippled one: the later clips move and
the clip before stays longer (undo is the way back).

### Transcript

**The tile** (since 2026-11-27, `TranscriptPanel.tsx` `TranscriptTile`;
`docs/CLIPS.md` §10a) is one line and a toggle. The line is the selected
clip's transcript, its language and word count ("<language> · <N> words"), or
**This clip has no transcript yet. Transcribe it beside the picture.**, or
**Select a clip to see its transcript**; from 0.1.0-beta.2, for a photo, a
card or a silent recording with no transcript, **This clip has no sound to
transcribe**. The toggle, **Transcript** ("Show
or hide this clip’s words, beside the picture"), is lit while the panel
beside the picture shows the clip's words, and greyed with no clip selected
unless the panel already shows the clip's empty face (then it closes it).
Pressing the Transcript tile opens that panel on the selected clip's words
(or, with no clip, on the link's words if there are some, else on **Select
a clip on the timeline to see its words here.**). Everything below — the
rows, Edit, Cut to these words, Graphics with Find graphics, Listen for —
is in the panel's Transcript tab, not the tile.

**A selected graphic** (since 2026-11-27, `8c7aff5`; `src/shared/wordsClip.ts`
`wordsClipOf`): a graphic has no words of its own, so with one selected the
tile and the Transcript tab read the footage clip it sits over (the tile its
language and word count, the tab its words), and the tab says so in one line over the rows: **These are the words of the
clip under the selected graphic.** The rows, Graphics and Find graphics'
list stay; the selection stays on the graphic, so the Trimmer dock still
shows the graphic's settings. The tile's line reads the footage clip's
language and word count and does not say it is the clip under the graphic.
A graphic over no footage, a title or a card shows its own face, as before.
From that face, **Find graphics in this clip** pressed again (which replaces
the clip's graphics, the selected one among them), **Drop** on the selected
graphic's row, **Clear graphics**, or **Cut to these words** leaving the
graphic over nothing select the footage clip instead, so its words and the
run's list stay on screen; a graphic that survives, still over the clip,
stays selected.

The **selected timeline clip's** words — the ones it PLAYS: a clip trimmed to
part of a long talk lists that part — as rows of `time | text`, the same
rows as the link's (`TranscriptPanel.tsx`, `tools/TranscriptRows.tsx`; `docs/CLIPS.md`
§3b.6, sheet 26). A row's time is
where it is on the **timeline**, through the clip's speed (at 2× a word ten
seconds into the source is five seconds into the clip), and the row under the
playhead is tinted.

- **Picking a run**, as in the link's rows: click a row's time or a word to pick
  that row — and the playhead jumps there, as a click always did; shift-click
  another row, or a word, to extend; or drag **Start** and **End** in the
  gutter (the arrow keys move a focused one a word). With nothing picked, a
  line says **Click a row to jump there and pick its words; shift-click another
  row, or a word, to extend. Or drag Start and End.** With a run picked, the
  playhead sits on the cut's first frame and the line says how long the clip
  will be on the timeline, **"0:02.8 selected"**.
- **Cut to these words** (greyed until a run is picked; its tooltip: "Trims
  this clip to the words you picked") trims the clip to the run: its in-point
  and length change, its start and everything else on the track stay, the
  footage it keeps is the footage it showed, and a speed or a ramp is kept (a
  ramp keeps the part of its curve the cut keeps). One undo puts it back. The
  rows then are the run's, and cutting to all of them again changes nothing.
  Not the Beat sync tile's **Cut to the words**, which cuts a reel on a song's
  sung words.
- A **hold** (a frozen frame) has no words of its own: in place of the rows it
  says **this clip has a hold; cut it by hand**. A picture whose sound was
  lifted onto a track of its own (**Detach audio**, or a Director J-cut) says
  **this clip’s sound is on its own track; cut both by hand** — the cut keeps
  the clip's start and moves its footage, so the picture would leave its sound
  behind. A clip that plays a part where nothing is said says **No words are
  spoken in this clip**.

The rows scroll; the line and the cut stay under them, never over **Listen
for** — in a tab too short for both (the panel is the picture's height) the
tab itself scrolls instead (reasoned from the classes; a short picture has
not been read on the page). **Edit** turns the clip's words into
something to click and correct — every word the clip plays any part of, which
is what its captions show (a word its edge cuts through included), or, on a
hold, the whole transcript; it is not offered when the clip plays no word.
Enter keeps it, Esc leaves it, an empty word is taken out — and the captions
follow at once. From 0.1.0-beta.2 a word corrected into two words lights
as two, each for its share of the time (the panel still shows one word),
and on a link's transcript a fix that adds or removes no full stop keeps
the rows as they were. A word the
transcriber was unsure of is underlined. At the bottom, **Listen for** takes
names and words (the couple, the venue, a brand) for the transcriber to expect,
and **Transcribe again with these words** runs it again — which replaces any
corrections. With no transcript yet, the same button says **Transcribe**.
From 0.1.0-beta.2, while it runs the button reads **Transcribing…**, with
the percent beside it once the AI helper says how far, and an **X**
("Stop transcribing") that cancels that file's transcription; for a clip
with no sound and no transcript (a photo, a card, a silent recording) the
panel says **This clip has no sound to transcribe**, with no Listen for
and no Transcribe, and Transcribe asked of such a file anyway gives the
notice "That file has no sound to transcribe". It
is greyed as the Media pool's is, its tooltip saying why, and under it the
way on: **needs the AI helper** (the button to Settings' row), the chosen
speech model's sized press, as over the Media pool (**Get the speech model ·
464 MB** for Small; Settings has the three), or "the AI helper is starting".
Transcribing again — this button, or the pool tile's "Transcribed — click
to redo" — uses the model chosen in Settings at the time.

Between the rows and Listen for, the **Graphics** section
(`TranscriptGraphics.tsx`; `docs/CLIPS.md` §6.6, built 2026-11-11), for
any selected clip that is not itself a graphic (with a graphic selected,
the footage clip's under it, above). **Find graphics in this
clip** asks the model set up for Direct (Ollama, LM Studio or the hosted
route) which moments of the clip's words a graphic would help, and lands
what survives the checks over the clip; it reads **Finding graphics…**
while it asks, and the Shelf's Transcript tile wears its busy badge. From
0.1.0-beta.2, when the model is asked in more than one window, it counts
them ("Finding graphics… 2 of 5"), and an X beside it ("Stop waiting for
the model") ends the wait and places nothing: "Stopped. No graphics were
placed."; the clip's earlier graphics stay. It is
greyed with the tooltip "Transcribe this clip first — graphics are found
in its words" when the clip has no transcript, and with "Graphics are
still being found — wait for that run to finish" while another clip's run
is out. Pressed on a clip that shows no transcribed word, a notice says
"This clip shows no transcribed speech — no graphics were looked for, and
nothing changed". Under it, every graphic over the clip, whoever made it
(Find, Direct, you): its start, its kind ("counter", "lower third"…), the
words it draws, and **Drop**. A number heard from a YouTube track or a
word the transcriber was unsure of is not placed: it waits in the list
with **Keep** and **Drop**, and under it **check the number** beside the
words heard (`heard "40 clients"`); Keep places it, or a notice says why
it cannot ("another graphic is on screen then") and it stays listed. A
run's notes follow, each dropped graphic with its reason, led by "No
model’s answer was used in this run" when none was in any window; if the
clip is removed while its run is out, "The clip was removed while its
graphics were being found — nothing was placed"; a notice sums the run
up ("Graphics: N placed, M to check — K notes"). (2026-11-15, try-out 1:
the dropped graphics are no longer notes; see below.) **Clear graphics**
(shown while any Find graphics graphic is placed or a number of one waits; tooltip: "Removes every graphic
Find graphics placed, in every clip, with its sounds and the numbers
waiting to be checked") takes them, with "Direct's graphics stay;
Direct's Clear takes them" under it. Last, **Speaker**: the name of the
person speaking in this file, saved when you leave the field (Enter
leaves it); with a Speaker, each run puts a lower third with that name on
the first word the clip shows, and renaming redraws every graphic that
drew the old name. For a file from a link the channel shows greyed as the
placeholder, and **Use the channel name** (tooltip: "A lower third shows
the Speaker; a channel may be a brand rather than the person speaking")
fills it. Without a model, only that lower third lands until the
baseline is built (§6.10). (2026-11-14: it is built, lane T4. With no
model set up, or for a window whose answer is rejected, Find graphics
lands the baseline's graphics, rings, counters, steps and short English
keywords, beside that lower third, and the note reads "the baseline's
graphics are used for sentences …: <why>".) Since 2026-11-25 (step 6's 3D
templates, `docs/CLIPS.md` §9) the model may also be offered a **timeline**,
a **before-and-after** or a **versus**, each only for a stretch of the clip
whose words hold what it needs (two years said as dates; two numbers in one
unit with, except in Hindi and Telugu, a word such as "before", "used" or
"than" in a sentence that holds one of them); a clip whose talk holds none of these is offered none of the three, and the baseline makes none of them. The
lists and notes name them "timeline", "before-and-after" and "versus", and
their notes say why one was dropped ("… is not said in the order the
before-and-after draws it in s01", "the timeline's years are not said in
date order in s00"). No model has yet been asked for one.

Since 2026-11-15 (try-out 1, pieces 4 and 5; `docs/CLIPS.md` §6.6's try-out
note): under **Find graphics in this clip**, **Add graphic from these
words** makes a graphic from the rows' pick, the one **Cut to these words**
uses. Click a row for its sentence, read as Find reads it (steps, a ring,
a counter, else, in English only, a keyword of its last words); or drag
Start and End inside a row for a keyword of exactly those words. It is greyed with the tooltip
"Transcribe this clip first — graphics are found in its words" with no
transcript, else "Click a row above for its sentence, or drag Start and End
inside it for a keyword" while nothing is picked, else "Graphics are still
being found — wait for that run to finish" while a run is out; once something is
picked its tooltip is "A graphic for the picked sentence, read as Find
reads it, or a keyword of exactly the picked words". No model is asked.
After the graphics and the numbers to check, each graphic a run (or that
button) dropped is a row of its own: its kind, its words, **Add** when the
drop can be drawn (a sentence off the menu or nothing to draw has none),
and its reason under it; Add places it anyway, past the 6 s gap and the
count, and the row leaves the list while that graphic stands (Undo or Drop brings it
back). Where it still cannot be drawn (another graphic on screen, a zoom
punch, the clip's end…) the reason shows on the row in the accent colour
and as a notice. A row the button listed carries "Not added, for the
reason above — press Add to place it anyway" (or "Not added, for the
reason above" when it cannot be drawn), with the notice "Graphic not
added: <reason> — it is listed under Graphics"; when there is nothing to
draw: "Nothing here to make a graphic of — pick words inside the sentence
for a keyword". The rows last for the session and are not saved; Clear
graphics leaves them.

### Director

An ad from your pictures, your music and a line about the product
(`Director.tsx`; `docs/LLM.md`). Only **Product** is required. Under it,
**Recipe** — Auto (the model chooses) or one of Wedding highlight, Product
reveal, Energy, Trailer and Fashion / perfume, with the chosen one's one-line
description beneath; on Auto the line says how it is chosen: "Chosen for the
brief and the pictures; without a model, by the brief's words, then the tone
(an urgent tone is always Energy)." (`RECIPE_AUTO_HINT`; the words are a
wedding, then a product, then fashion, `recipes/index.ts` `recipeForTone`).
From 0.1.0-beta.2 the line names what Auto would pick, "Auto: <recipe>, from
the brief's words and the tone." (with a model ready, "Auto: the model
chooses. Without a model, <recipe>."), and that sentence is its tip.
**More** folds away the refinements — Benefit, Audience, Tone, Call to action,
Length, Language — and says how many are set. **Call to action**'s grey hint
reads "Leave empty for none": left empty, the ad is not given one: the
prompt carries no call-to-action line, a line the model writes on the
call-to-action shot anyway is dropped (`validate2.ts`), and the end card is
the product's name alone; a call to action the model writes on a shot of
another role is not caught (`docs/LLM.md`, "Built — no call to action of
its own"). Typed, it is used as typed.
**Length** defaults to the
recipe's — sixty seconds for a wedding teaser, thirty otherwise — or the
music, if shorter. It takes what you type when you leave it or press Enter,
held to 6 to 90 whole seconds (its tooltip: "From 6 to 90 seconds"); Escape
puts back the length it had.

Then the source block (**Upload a file**, "Uses: your pictures below, in
order, less any left out") and **Your pictures, in order**, with "N in the ad"
or "N of M in the ad" on its header (from 0.1.0-beta.2, "up to 12 of N in the
ad" when more than twelve are in): the pool in order, each with a field for
what is in it and a **Leave out** button. A row left out is struck through,
its field greyed, and its button reads **Put back**; the file stays in your
project and in the list, and the next Direct is cut from the rest, as one undo
step each way and saved with the project. The Director only: the other tools
still take a picture left out here. With every row left out, Direct is greyed
and a line under the list says why: "Everything in your list is left out of
the ad. Put one back to direct." What the app brought is never in this list: a
Library sticker, prop or picture, an adjustment layer, a colour card or a title
placed on the timeline (`MediaAsset.library`, set by main when it places one,
and on open or recovery for an older project's). Under the list, a line saying which model
would answer now, and a gear that opens **Settings** on **AI models** (Model servers
in 0.1.0-beta.1).

**Direct** asks the model for a plan, checks it, and the recipe times it to the
beat: shots on V1 with the black and the end card after them, the recipe's
grade as an adjustment layer on the lane above, headline cards above that, and
the music trimmed to the ad — as ONE undo. A square or landscape picture in a
tall ad is shown whole over a blurred, darkened copy of itself: the copy sits
on a lane the Director adds UNDER V1 (the same thing the Blurred background
drop makes, so it edits like your own), and goes when the ad is cleared;
nothing else — a double-clicked photo, a reel — is ever built onto that lane.
A blend into or out of such a shot is a cut, and the result box says so.
From 0.1.0-beta.2, while it runs an X beside its stage ("Stop directing")
ends every wait at once and places nothing ("Stopped. Nothing was placed.");
the request already sent to the model runs to its own end in main. With
your clips where the ad would go, it says so and what to do: "V1 has 2 clips
where the ad would go. Move them out of that stretch or onto another video
track, then direct again." While another maker builds, Direct is greyed with
"Wait for … to finish" under it.

The recipe's sounds — a riser and a sub into the hero, hits on the drops, a
whoosh under a whip — land as ordinary audio clips on lanes named **Sound
design** under the audio tracks, each from the asset library (its meme and UI
sounds are never used); the music goes silent for the black and returns on the
end card, drawn as the music clip's own volume envelope. All of it clears with
the ad. With no library installed the ad has no sound design and the result
box says so.

The recipe's **moments** — a zoom punch, a whip blur or a light burn over a
cut, a depth push over a whole shot — land as clips of their own on the lane
just above the shots (under the grade, so they are graded with the pictures
they are drawn from; the headline cards go on a lane above both). A bridge
spans its cut by its kind's own length, 0.4 s for a punch or a whip and 0.55 s
for a burn; a depth push covers the shot it lands on, easing in over two
seconds and holding. Where each lands is the recipe's: the hero reveal, a drop,
a section, the climax. They are drawn by the app's own three.js from the two
shots' pictures, live in the preview and baked to frames for the export, and
their first and last frames ARE the two shots' pictures — with the shots' own
moves and depth planes — so nothing pops at the hand-off. A bridge over footage
draws from the footage's own frames, pulled once through the clip's speed or
ramp and kept in the app's cache; a depth push is a photograph's move, so into
a clip the shot cuts with a note in the result box, and so does a whip between
a picture shown whole and one that fills the frame. They clear with the ad,
lanes and all.

The result box names the recipe and the picture the ad was built around.
From 0.1.0-beta.2 it shows only while the project holds a clip the Director
made: Undo of the run hides it and Redo brings it back, and New Project and
Open clear it with the brief. When
the model's plan cannot be used you get the standard cut of the recipe and a
note saying why, in plain words. When the song gave no beats to cut on, the ad
is still built, cut at the recipe's own tempo, and a line of its own under the
result says which case it was (`data-no-beats-note`; the three sentences are
`run.ts` `BEATS_NOTES`): no beats found in the song, the beats could not be
read (see the AI helper in Settings), or cutting on them needs the AI helper
(install it in Settings). From 0.1.0-beta.2 the result also says when the
ad is shorter than the Length typed by more than a beat (", 15 s long, not
the 30 s asked for", and ": the song is 15 s long" when the song is why).
**Direct again** replaces it; **Clear** takes exactly its own
work back, music included.

### Beat sync / Cut to words

The beat-synced reel: many photos cut to music (`tools/BeatSync.tsx`). The
source block, then the music: once a song is on an audio track, its waveform
with two handles — drag them to use a section rather than the whole track,
**Use all** to go back — and before that, an **Add music** button. It opens
the file picker, imports what you choose, and puts the first song chosen (a
sound file with sound; a video or a photo chosen with it is only imported)
onto the timeline the way the store's own add does: the first audio track
that is not locked, else the first audio track, at its start, whole, as one undo step of its own after
the import's (`addMusic` in the store, `src/shared/edit/addMusic.ts`). When
an audio track already holds a clip (one with no sound: with a song there
Add music is not shown), or there is no audio track, the song is only
imported, and a line under the button says so, only while it is still
true: "The song is in Upload, not on the timeline, as an audio track already
holds a clip. Drag it onto an audio track: the sync uses the first clip there
that has sound." or "The song is in Upload, not on the timeline: there is no
audio track to put it on. Add an audio track in the timeline, then drag the
song onto it." **Motion**, **Depth parallax** (cuts each photo into depth
planes the first time — "Takes about 11 to 14 seconds per photo the first
time, then it is cached; the first photo on this computer also downloads the
depth model and, unless you have it already, the subject finder."; from
0.1.0-beta.2 "then it is kept on this computer, not in the project file" in
place of "then it is cached", and the switch is here only, since the Depth /
Parallax tile is hidden), **Cut to the
words** (splits the song, reads the vocal, and cuts on the words that land
hardest; instrumental tracks fall back to beats), **Transitions**, then
**Analyse & build** (**Rebuild** once there is a reel), **Stop** while it runs
(from 0.1.0-beta.2 at once, also while the beats are read or the song is
split) and **Clear** after. From 0.1.0-beta.2 the button reads **Building** while it
runs, and the reel goes on the first video track from the build track up that
is free under the song, not locked, not hidden and not the Director's, with
one added at the top when none is; the result names that track when it is not
the build track ("Built 9 shots on V2 over 15.0s, 3 of 3 photos used, …"). While another
maker builds, the button is greyed with "Wait for … to finish" under it. Since 2026-12-29 (for 0.1.0-beta.2) the first photo
stands from the song's first frame, not from its first beat, and the cuts before that beat are marked "before the first beat".
When the song's beats cannot be read (no AI helper, or one
that stopped) nothing is built and the toast says so: install the AI helper in
Settings when it is not installed, otherwise try another song or see the AI
helper in Settings.

**With videos** (2026-12-29, for 0.1.0-beta.2). Under the source block, **In your reel**: a small tile for every
photo and video in Upload with its number in the film (`tools/ReelItems.tsx`). A press takes one out, a second
press puts it back as the last; **Take all out**, then pressing them one after the other, makes a whole order;
**Put all in** brings the rest back. A video somebody talks in starts out, and the video whose sound is the song is
not offered. Once a video is in, the tile shows **Pace** (Calm, Normal, Fast: about 3, 2 and 1 second a piece) and
**Fill the frame**, and leaves out Depth parallax and Cut to the words, which videos do not have; Motion and
Transitions are there while a photo is in and count for the photos. Over the build button it says what had
better be known first: which videos are too short, that pictures will come again, how long the first look through
the videos takes, and that clips already on the timeline are heard under the reel, with **Mute them**. **Analyse &
build** reads the song, looks through each video once for cuts of its own, and lays the pieces: each on a hit or
a beat, a clip further on each time it comes back, no piece with a cut inside. Only the song is heard. After it,
**The biggest hit is at 0:22** goes there and selects the piece.

To show another moment of a video, select its piece: the Trimmer has the **Moment** bar over the waveform
(see there). Rebuild starts again, and Undo brings back what was moved. A tall reel
shows the middle of a wide video; **Reframe to 9:16** in the bar over the picture follows the person in every piece,
as it does for any clip. A reel of photos only is what it was.

### One photo

One picture, one song, one caption (`tools/OnePhoto.tsx`). The source block
with **Choose from media**, then the caption — one line per card. It turns the
photograph into several shots by reframing it, wide to close, and splits your
caption into cards sized to the tempo, each landing on a downbeat. It bakes the
subject cut-out first, so a close-up lands on a face. Since 2026-12-23 (for
0.1.0-beta.2) a note over the build button says so, and is **the place to look
for depth on one photo** now that the Depth / Parallax tile is hidden: "About
11 to 14 seconds the first time", the depth model and the subject finder
downloaded with the first photo on this computer, the layers kept on this
computer and not in the project file, and afterwards "Camera in the Trimmer
offers Depth for that photo when it has layers to move apart." **Motion** and
**Transitions** here are Beat sync's own two sliders, mirrored — one setting,
used by both. It runs on the reel's machinery, so on 0.1.0-beta.1 its progress
and **Stop** are Beat sync's too; from 0.1.0-beta.2 each of the two tiles shows
only its own build, and the other is greyed with "Wait for Beat sync to
finish" (or One photo). **Build from one photo** (**Building** while it runs
from 0.1.0-beta.2), then **Rebuild** and **Clear**. It lands on a free track
as Beat sync does, and its result names the track the same way.
Like Beat sync it cuts on nothing but the beats: when they cannot be read it
builds nothing and says the same as Beat sync.

### Grid split

One photo cut into pieces that arrive one after another, as often as
**Cadence** says (twice a beat at first), until the picture is whole; with a
song whose beats can be read, they land on the beat (`tools/GridSplit.tsx`;
sheet 18). The source block with **Choose from media**,
then **Pieces** (the rows × columns it makes are shown before you build),
**Square / Circle / Waves**, **Order**, **Landing**, **Cadence**, **Gutter**,
**Tilt**, and **Build grid**. Without music on the timeline the pieces arrive
on an even cadence, and the panel says so. From 0.1.0-beta.2, with a song and
the AI helper not installed, it says before you build: "Landing on the song’s
beats needs the AI helper, so the pieces will keep an even pace. Install it in
Settings." With a song whose beats were not
found or could not be read, the grid is still built from the music's start on
that even cadence, and the toast says which and, when the AI helper is the way
to the beats, where to get it.

### Strip flashes

**Hidden for 0.1** (since 2026-12-09, the owner's word): no tile on the grid
or in the strip (`HIDDEN_TOOLS`, above), so nobody reaches this panel. It
stays in the code as described here, and a project holding its clips is
untouched; it is to come back as "Flash accents" inside Beat sync.

Slices of a brightened copy flashing over the shot that is already there
(`tools/StripFlashes.tsx`). The source block names the shot. **Columns / Bands /
Diagonal**, **Slices**, **At once**, **Rate**, **Look** (Blown out, Bleached,
Crushed), **Stutters**, then **Add flashes**. The flashes go on the track above
the shot; delete them all and the shot is exactly as it was. With a song whose
beats were not found or could not be read, the flashes are still added at an
even pace, and the toast says so, as Grid split's does.

### Film strip

Your photos as full-height panels in one long row, panning across frame, at
the playhead (`tools/FilmStrip.tsx`). **Panels** (how many across), **Length**,
**Build strip**, **Clear**. From 0.1.0-beta.2 the strip goes on the first video
track free at the playhead for its length (as Beat sync's reel does), and its
heading reads "Film strip" (on 0.1.0-beta.1, "Filmstrip").

### 3D props

**No tile since 2026-12-23** (`HIDDEN_TOOLS`, above; for 0.1.0-beta.2). The
controls are the block at the top of Library > **Props**, and the section
"The Props drawer" under Library above describes them as they are now. What
follows is the tile as 0.1.0-beta.1 has it.

Props that pop up when a matching word is spoken — fire on "flame", a rocket on
"launch" (`tools/Props3d.tsx`). **Frequency** (per minute) and **Place
props** show at once (no On / Off switch since 2026-12-09); Place props needs
a transcript and says so: "Transcribe a clip first — props fire on spoken
words.". Once props
are placed the button reads **Regenerate**, with **Clear** beside it, and **Why
these fired** lists the reasons. The props themselves come from the Library's
Props drawer; with none installed, Place props says so.

### Depth / Parallax

**No tile since 2026-12-23** (`HIDDEN_TOOLS`, above; for 0.1.0-beta.2), so
nobody reaches this panel. For depth on one photo use **One photo**; for a
reel, Beat sync's **Depth parallax**. The panel stays in the code as described
here.

A pointer, not a tool of its own yet (`tools/DepthParallax.tsx`). It holds the
reel's **Depth parallax** switch (ticking it here ticks it in Beat sync; from
0.1.0-beta.2 it says "Beat sync’s depth switch: ticking it here ticks it there.
This tile builds nothing by itself."), shows
a depth bake while one runs, and says where depth comes from: Beat sync bakes
each photo the first time it builds with the switch on, and One photo always
bakes its photo. Then the wait: "About 11 to 14 seconds a photo; the first
bake on this computer also downloads the depth model and, unless you have it
already, the subject finder. The bake is kept on this computer, not in the
project file." (0.1.0-beta.1 ends "The bake is kept with the project."; from
0.1.0-beta.2 File → Open says once when a project's photos have lost their
depth layers on this computer) (the figure
is `docs/PARALLAX.md` §5's, measured on the development Mac). For one clip,
select a baked photo and choose **Camera → Depth** in the dock.

**Not yet:** baking one chosen photo from here.

### Text, Colour cards, Looks, Newspaper clipping, Card ring

The tiles with cards (`shelf/panels.tsx`, on the shared `shelf/CardPanel.tsx`
and `ui/CardGrid.tsx`). Until 2026-12-23 each was one big button; since UI
Round 1 (for 0.1.0-beta.2) the same button stands over a grid of **cards to
choose from**.

**A card** is a small picture, drawn by the app, of what it adds. The five
tiles work the same way:

- **A click chooses the card** (a blue ring) and does nothing else: no clip is
  added, and a selected clip is not changed.
- **The button adds the chosen card.** A **double-click** on a card, or
  **Enter** on it, adds that card at once. With more than one card, the line
  over them says so: "Click a card to choose it, then press the button.
  Double-click adds it at once."
- **The first card is chosen when the tile opens**, and it is what the button
  has always made. So opening the tile and pressing the button does what it
  did before.
- The choice is forgotten when you leave the tile. It is not in the project
  and is not an undo step. Cards cannot be dragged onto the timeline.
- Space still plays. The arrow keys move between cards only when the keyboard
  brought you to them; after a click they stay the playhead's.

What stays the same under the cards: the clip lands at the playhead on the top
unlocked video track, as one ordinary clip and one undo step, and the dock
opens on it, which is where it is edited. To restyle a clip already placed, use
the dock: the cards only add.

| tile | button | the cards | what it makes |
|---|---|---|---|
| Text | `+ Text` | **Plain**, then the 42 text styles of the dock's Style library | A card of your own words over the picture. Its words, font, style and movement are in the dock; title templates are in the Library, under Titles. |
| Colour cards | `+ Colour` | **Colours**: 30 flat ones, black first. **Mixed shades**: 12 that run from one colour to another. **Glows**: 8 with a light in the middle | A card of colour, for text to sit on or as a wash between shots. From 0.1.0-beta.2 it lands under any words, title or graphic already at that moment, and over your footage: to put footage on top of it, drag the footage to a track above (**+V** beside the timeline adds one), which the line under the cards says. |
| Looks (was Grade) | `+ Look` | **No look**, then the seven looks: Warm Film, Golden Hour, Teal & Orange, Cool Cine, Faded, Bleach Bypass, Noir | An adjustment layer. It covers every track **below** it, for as long as it runs. A look lands at 80%; "No look" is the empty layer, for your own colour or `.cube`. |
| Newspaper clipping | `+ Newspaper clippings` | **Newsprint, Tabloid, Aged, Press release** | A word highlighted across a run of torn newspaper clippings, over your footage, on that paper. |
| Card ring | `+ Card ring` | one, a sketch of the ring | Your photographs on a rotating ring, in 3D. Its panel starts with the source block: the first twelve photos. |

**Colour cards**: a flat colour is a small square with no name under it. Its
name is the tooltip, and the chosen one's is written under the button. The
mixed shades are larger, with their names: Candlelight, Soft rose, Morning sky,
Cotton candy, Amber, Dusk, Nightclub, Electric, Lime pop, Deep sea, Night blue,
Dark stage (`src/shared/render/cardColours.ts`). The glows, since 2026-12-26:
Blue, Purple, Pink, Red, Amber and Green glow, Light from above, Warm light. A placed card's colours are
changed in the dock's **Colour card** section, below.

**Looks**: for one clip only, select the clip and use **Looks** under Colour in
the dock. The tile's id in the code is still `grade`. If the looks could not be
made on this computer the tile shows "No look" alone and says so: "The looks
could not be made on this computer. Close the app, open it again and try once
more."

The clippings and the ring draw themselves: both bake to numbered PNG sequences
with alpha and land as ordinary clips, so nothing in the export knows about
either. See `docs/PAPER.md` and `docs/CAROUSEL.md` — and note the rule both of
them cost bugs to learn: **a clip drawn at the canvas size belongs on three
lists** (the preview's readiness gate, `setAspect`'s no-auto-reframe skip, and
`rebakeGenerated`).

Every automation above writes **ordinary clips**, labelled with why they fired.
Clear a rule and exactly its own output goes. Nothing is hidden, and nothing an
automation makes is harder to change than something you made yourself.

---

## The Trimmer dock — everything about the selected clip

The dock appears under the Shelf **only while there is something to trim**: a
clip selected on the timeline, or a Library sound being auditioned (a selected
clip wins). With nothing selected it is not there, and the Shelf has the whole
column. The split between the Shelf and the dock can be dragged.

Its header says **Trimmer** and the clip's name; the tooltip says whether that
is the selected clip or a Library sound not yet on the timeline. The **X**
closes it by letting go of both the selection and the audition. From
0.1.0-beta.2, with two or more clips selected, the first line of the
dock's scroller reads "<count> clips selected. Changes here apply to
<name> only.", the clip named in the header (`TrimmerDock.tsx`).

For a video, first the **Moment** bar (`MomentStrip.tsx`, from 0.1.0-beta.2): the whole video, with a bright
window as wide as the clip. Drag the window, or press Tab to it and use the arrow keys (a frame, with Shift a
second), and the clip shows another moment; its place on the timeline and its length stay, and the picture
follows while you drag. The fine lines on it are the video's own cuts, once a reel's build has looked for them.
A clip that shows its whole video says so. It is not there for a frozen clip, for one whose sound was taken off,
for a printed film, or for the talk of My video. It takes its height from the waveform's.

Under it, the **waveform** with its in and out handles
(`Waveform.tsx`). For a clip it shows the whole source file, the clip's part of
it between the handles and its source timecodes above; dragging a handle trims
in SOURCE time — the clip keeps its place on the timeline and only the part of
the file it shows changes. From 0.1.0-beta.2 the handles read and write
the footage the clip plays at its speed or ramp. So at 2x the clip on the
timeline changes by half as much as a handle moves. The in handle holds
the end where it was, and a handle stops at the next clip on the track.
A picture says it has no audio track. For an
auditioned sound, the handles choose what will be placed, and **Add at
playhead** places it.

Below that, the clip editor (`Inspector.tsx`, which kept its file name). One
scroller for both, so a short dock scrolls the editor up past the waveform.
Top to bottom — a section appears only on the clips it applies to:

**Clip** — the name, start, end, a **Duration** slider (0.2 to 15 s; from
0.1.0-beta.2 its top is the clip's own length when that is longer, and it
stops at the next clip on the track), the source in-point, and the reframe
when there is one.

**Size, Opacity, X, Y, Rotate** — the same values the preview handles change.

**No shadow / Shadow / Glow** (one row of three buttons right under Rotate,
since 2026-12-26, for 0.1.0-beta.2; `components/ShadowPanel.tsx`) — a soft
shadow under the clip or a light round it, in the clip's own shape: a prop's
outline, a rounded window, a turned one. **Shadow** opens Strength, Softness
and Distance; **Glow** opens Glow colour, Strength and Softness. "Seen round a
clip that is smaller than the frame, or cut to a shape." On photos, videos,
stickers, props and Library titles, and on a colour card with room round it.
Not on words (they have their own, below), graphics, clippings, rings or looks.
Going from one to the other and back keeps the numbers while the clip stays
selected.

**Photo / Printed dots** (right under that row, on a photo, a prop or a
sticker that stands still; since 2026-12-27, for 0.1.0-beta.2;
`components/PrintPanel.tsx`): the picture printed in ink dots, as in an old
newspaper. **Dots** Fine, Medium or Large, **Ink**, **Paper**, and **Cut out
the person or thing**, which needs the subject finder (109 MB, the button is
there; the Depth moves use the same one). Without it the whole photo is
printed. **Photo** brings the photo back, and Printed dots after it the same
print again. The outlines stay on the computer that made them: a project
opened on another one shows its photos printed whole, with **Make them again**
in a bar over the files in **Upload**. While a project makes its prints anew, a
line at the window's foot counts them and has a Stop.

**Speed** (video and sound only) — 0.25×, 0.5×, 1×, 1.5×, 2×, 4× as presets,
plus a **Rate** slider. The clip keeps its footage and changes how long it sits
on the timeline, and anything after it on that track moves along with it. Below
1× a **Smooth slow motion** toggle appears, which invents the in-between frames
instead of repeating them — worth it for a hero shot, and roughly forty times
slower to export, so not for a whole reel. Stills have no speed control: a
photograph has no rate to change.

**Steady** (footage, under Speed) — smooths out a handheld shake in the export.
The export analyses the clip's motion first (the start of its progress bar);
the preview shows the clip as it was shot.

**Follow the subject** (video clips, under Steady; `tools/ReframePanel.tsx`) —
keeps the crop on the person, shot by shot, instead of one centred rectangle:
the clip's FILE is analysed once (its shots, then its faces, by the AI
helper) and every clip of that file can follow it. The button reads **Follow
the subject · gets the face finder, 1.1 MB, first time** until the face
finder is on disk — the press fetches it ("Getting the face finder…" with
its percent), then starts the analysis, which is a row in EXPORT's list
while it runs ("Finding the subject…" with its percent here; from
0.1.0-beta.2 with an X beside it, "Stop finding the subject", that cancels the
same job as EXPORT's X, though not while only the face finder downloads). Greyed when the
AI helper cannot find faces, with **needs the AI helper** under it, a small
underlined button that opens Settings with the AI helper's row in view (or
"the AI helper is starting"); a clip that already follows keeps following
without it. On a followed clip:
**3 shots · 1 stacked** (the shots, and how many put two people one over
the other), **Unfollow** (the crop stays where it is at the playhead,
static), **Stack two people** (on by default; off frames the larger face
when two people are too far apart for one crop), and the notes ("shot 3:
two people too far apart, stacked"; at a shape the file already has,
"nothing to follow"). A clip that follows but whose track is missing, or no
longer fits its file, says "No subject track for this file" and offers
Follow again beside Unfollow. On 0.1.0-beta.1, last, **Follow:** with a
phrase field, greyed: following something named ("the cake") is not built
yet; from 0.1.0-beta.2 that field and its line are gone. There is
no button for a subject without a face: such a shot is centred, with a
note. Above, in the clip's fields, **Reframe** reads "Follows the subject ·
3 shots · 1 stacked" in place of a rectangle. To nudge a followed shot, use
**Reframe** in the tool strip (below). When following cannot start, a
notice says why: "Following the subject needs the AI helper", "The face
finder is not downloaded yet", or "This file is not the size it was when it
was imported: import it again".

**Screen card** (video clips, under Follow the subject;
`tools/ScreenCardButton.tsx`, `docs/CLIPS.md` §6.16, built 2026-11-19/20)
— frames a screen recording as a card that moves in and lands flat exactly
where the clip already shows, then hands over to the clip itself. Two
buttons beside the words **Screen card**: **Tilt in** (the card fades in
tilted and turned away, and settles flat over a second) and **Pull back**
(it starts larger than its place, 1.35 times, with a slight tilt, and
shrinks onto it). Either press is one undo step: a graphic clip on a free
lane above, spanning the recording, and two opacity keys on the recording
that hide it until the card has landed. Around the card the picture dims,
with a hole where the recording shows once it lands; under the Neon and
Energetic graphic styles a short highlight runs once round the card's
edge after the landing, six seconds, then stops. Both buttons are greyed,
with the reason under them, on a clip that cannot take one: "It has a
screen card already", "Not on a steadied clip: turn Steady off first",
"Not on a turned or zooming clip", "Not on a clip with a motion path or a
camera move", "Not on a clip with opacity keys of its own", "Not on a clip
with a colour change", "Not under a look", "Too short for the card's
move". The card follows its recording: move, trim or retime the
recording and the card and its keys follow in the same step; deleting the
recording deletes the card; deleting the card takes its two keys with
it. Selecting the card shows only the **Graphic** heading and "It follows
its recording: move or trim the recording to change it", and, when the
recording's frames could not be read, "Its recording's frames could not be
read, so the export leaves this card out" (the export then plays the
recording whole).

**Camera** (photos) — a move across the still: **Move** is a push in, a pull
out or a pan, chosen from the In / Out / Pan rows, with **Amount**; **Shake** is
a hit that settles, with **Rate** and **Settle** (and **Hold** subject-still
when the photo has a depth cut-out); **Depth** runs the move on the photo's
depth planes when they exist. A move and Zoom keyframes both scale the picture,
so choosing one takes the other off and says so. A split keeps one move across
both halves, and the panel says which half this is.

**Clippings** (a newspaper clipping) — the highlighted word, Clipping or
Cut-out letters, the page shape, Typewriter, the look, **Pages** and **Each
page**, and **Customise** for the rest (your own headline and the masthead
among it). From 0.1.0-beta.2 one visit to a text box here is one undo step.

**Card ring** (a ring) — Cards, Radius, Card size, Visible arc, Spin, Tilt,
Roll, and whether the cards face the camera.

**Graphic** (a graphic clip: a counter, bars, steps, a quote, a callout, a
ring, a keyword, a lower third, and since 2026-11-25 a timeline, a
before-and-after or a versus; `GraphicPanel.tsx`, `docs/CLIPS.md` §6.6 and
§9, built 2026-11-11) — the heading with the kind beside it ("before-and-after"
for that one), then its words by
field: **Value**, **Label**, **Title**, **Quote**, **Words**, **Lit word**,
**Row 1 label** / **Row 1 value** and on down, a timeline's row by row
(**Row 1 when**, **Row 1 label**, **Row 2 when** …), a before-and-after's
**Before label**, **Before value**, **After label**, **After value**, a
versus' **Left label**, **Left value**, **Right label**, **Right value**,
a quote's or lower third's
**Speaker** (the file's Speaker, as under Graphics in the panel's Transcript tab: changing it
here renames every graphic that drew it), a lower third's **Role**
(filled in from that file's last lower third), and a social card's
**Name**, **Handle**, **Date**, **Link**. Each text field saves when you
leave it (Enter leaves it) as one undo step; the Connector and Shape
buttons and Back to auto save on press. A word typed that the transcript does
not say gets an amber warning under the field ("'45' is not said in
s00") and is saved anyway (a timeline's when that is not a year: "'45' is
not a year: a timeline's when is one year as said, such as 2019"); a graphic whose transcript is gone says "Its
transcript is not in the project, so these words are not checked", one
tied to nothing said "It is not tied to anything said, so these words
are not checked" (since 2026-11-15, every graphic placed from the
Library's Graphics drawer shows this; a Library lower third over a file
with no Speaker reads "Speaker name", and the first Speaker typed here
replaces it). Steps have
**Connector** (None, Line, Tree), a callout **Shape** (Arrow, Circle).
**Seconds**, within the kind's range shown beside it, warns (never
blocks) when too short to read ("It needs … s for its beats and to be
read"). **Place** reads "Auto · the top third" (or middle, bottom), or
"A box you dragged" with **Back to auto**, greyed when no third is free
of the captions ("No third is free of the captions here") or no footage
is under it ("No footage is under it to place it over"). After an aspect
change or a reframe, an auto graphic with no free third left keeps its
place, with the notice "<graphic> keeps its old place — no free third".
On a counter or a ring, and since 2026-11-25 on a timeline, a
before-and-after or a versus, **Depth** (built 2026-11-18/19, §6.16; the
three §9): **Flat**,
**Tilt**, **Parallax**, **Dolly**, **Focus**, the move it arrives with,
settling flat on its beat (Flat pressed when none is set); on the three the
move plays over their first element's entrance and is flat from its beat,
so later rows and the second side enter flat (and sharp under Focus). One press, one
undo step; the choice is kept as yours. The first counter or ring (never one of
those three) that
Direct or Find graphics lands on a footage clip (not one you Keep or Add)
is that clip's hero, unless that clip already has one or you set its
Depth: it shows Tilt pressed and,
under the Neon or Energetic graphic style, its value or its arc glows;
any other choice, Flat included, takes the hero and its glow away, while
pressing Tilt again changes nothing. When the computer's WebGL did not
start, the panel says "This graphic is drawn flat: 3D needs WebGL, which
did not start on this computer", and the export says so too.

**Sound** (anything with sound) — **Mute**, and a **Level** fader in dB up to
+6. From 0.1.0-beta.2, on a clip with a volume line drawn on it, **Level**
moves the whole line up or down by the same distance ("Level moves the whole
volume line."), and **Clear line** beside it takes every point off in one step
(`LineLevel.tsx`; in 0.1.0-beta.1 the fader does nothing until the line is
cleared). From 0.1.0-beta.2
**Mute** wins over both, the fader and a volume line, in the preview and
the export (`Clip.muted`); moving the fader above 0 clears it. **Crossfade with the clip
before** is here too — see the timeline below for why it is a button.

**Only a part** (under Level, from 0.1.0-beta.2; `PartLevel.tsx`) — one stretch
of a clip louder or quieter. With no marks it says how: put the playhead where
it starts and press **Mark in**, then where it ends and press **Mark out**; both
buttons are there too. With marks over the clip: the two times, a slider **This
part** in dB, and **Clear marks**. The first change turns the marks into a part
of that clip and clears them ("The marks are cleared, so Play and Export use the
whole film."), and it stays there to be moved again until **Done**, another
clip, new marks, or a trim, split or speed change. The same thing by hand: the
timeline, "The volume line" below.

**Mask** — **Add** puts a shape on the picture. Then which shape (ellipse,
rectangle, or a line with everything on one side of it), what happens inside it (**Blur** / **Colour** /
**Show**), blur amount, feather (from the edge inward, on screen as in the
file since 2026-12-26), width, height, angle, and **Invert**. **Edit on
picture** toggles the handles in the preview; **Remove** takes the mask off.
**Animate** makes it move: it puts a key where the shape is, and from then on
moving or resizing the shape — on the picture or with the sliders — at another
moment keys that moment, and the mask glides between. The arrows jump to the
previous and next key; the curves are the Mask X / Y / W / H tabs in the Curve
tray. Turning Animate off keeps the shape as it is at the playhead. It sits
directly above Colour on purpose — in *Colour* mode those sliders apply only
inside the shape, and the Colour heading says so while that is true.

**Key** (footage and photos) — take a green or blue screen out so the track
below shows through. **Add** puts a key on and goes straight to picking: the
preview shows the clip as it arrived, with a *Click the screen colour* banner,
and a click takes the colour under it (Esc cancels; **Pick from picture** picks
again). Then **Range** (how far from that colour still counts as screen),
**Soften** (the edge) and **Despill** (the screen's colour pulled off hair and
edges). It sits above Colour because it happens first: the key is measured on
the ungraded picture.

**Colour** — **Temp** and **Tint** first (white balance: warm a blue cloudy
ceremony, cool an orange tungsten reception), then **Bright**, **Contrast**,
**Saturate**, then **Looks**: seven one-click grades (Warm Film, Golden Hour,
Teal & Orange, Cool Cine, Faded, Bleach Bypass, Noir) with an **Intensity**
slider once one is on. `or load your own .cube…` takes a LUT from any grading
tool on this computer; one picked on a network share is refused with the
share sentence (above, under Upload): copy it here first. A LUT whose name
does not end `.cube` (the picker's "All files") still exports but does not
show in the preview. **Reset** appears once anything is changed. The tone curve is not here:
it is the Curve tray's Curves tab, under Colour, and there is no link to it
from this section yet.

**Text card** (text clips only) — the words, then five layout presets (Title,
Lower third, Impact, Quote, Sticker), then the **Style** library: 42 looks —
gradient, metallic, chrome, neon, glow, two-tone, stacked 3D, highlight block,
struck through, glitch split, hollow, and a handful that style one WORD of the
line differently from the rest. Each tile shows your own words in your own
font. Style and font are separate axes, so any style works with any face. Six
are shown inline; **Browse all 42** opens a full gallery — blurred backdrop,
search, and a big preview over your actual frame that follows the pointer.

Then **Animation** — how the words arrive: Fade, Rise, Pop, Typewriter, Bounce,
Wave, Zoom out, Slide, Drop, or None. A strip above the chips plays the one you
are hovering, in your own font, style and words, so you can try all nine
without choosing any. A third independent axis: any animation works with any
style on any face.

**A word in its own colour** (since 2026-12-26, for 0.1.0-beta.2;
`components/WordColours.tsx`): right under the words' box each word is a small
button. A click gives it a colour, another takes it off, and its dot changes
the colour. The colour stays on its word through typing, on the picture too,
through a split, a copy and a saved project. The first 200 words have a button.
A line that holds Arabic or Hebrew beside English words, our digits or marks
such as a full stop keeps the card's one colour, though the button shows
another. A word of a caption has no colour of its own yet.

**Glow**, under Shadow: a light round the letters, with **Glow colour** and
**Reset**. It starts at what the style has, 0 switches a style's own glow off,
and picking a style brings that style's glow.

Then the font (**Change** opens the full-window picker; from 0.1.0-beta.2
its first row is the face a new text card starts in (sans-serif), tagged "default", and with only the
app's own faces "More fonts come with the asset library." is at its top), top / centre / lower
third, left / centre / right, **Size**, **Tracking**, **Line gap** (how far
apart its lines stand, since 2026-12-27, for 0.1.0-beta.2), **Weight**,
**Shadow**, the colour and **CAPS**, and **Outline** with its edge colour.

Long text wraps inside the title-safe margin rather than running off the edge;
subtitles wrap to the same margin in both the preview and the export.

**Colour card**: its colour and opacity. Since 2026-12-27 (for 0.1.0-beta.2)
the section starts with **Shape**, a row of six: Card, Circle, Bar, Star, Brush
and Dots. The shape takes the card's place at the size that fits; **Card**
brings the card back. After it (since 2026-12-23) stands **Mix a second colour**, which makes a flat card run
from its colour to another. A mixed card, made so or added from the tile's
Mixed shades, has **From**, **Middle** (only on a shade of three colours),
**To**, **Direction** (four arrows: left to right, top to bottom, and the two
corner to corner; and since 2026-12-26 a fifth, **From the centre out**, which
makes it a glow) and **Opacity**, and the button reads **One colour**, which
makes it flat again. The second colour is not remembered after that; undo
brings it back. A glow's colours are called **Centre**, **Between** and
**Around**, and it has **Size**, **Across** and **Down**; **One colour** keeps
the colour of its centre.

**Fill with the picture below** — the trailer look. The clip stops being drawn
and the picture on the track underneath shows only inside its shape. Retype the
word and the fill follows, and if the text is animated the footage arrives with
it — the letters carry the picture they are cut from. It is greyed for a
colour card's shape that is not at full size in the middle.

**Put behind the subject** — splits the photo underneath into background and
subject, with this clip between them. On the cut-out it makes, the button reads
"put the photo back together". It needs the photo's depth bake. When it
cannot split, a note says why (`src/shared/automation/sandwich.ts`): no
photo under the text, "Put the text on a track above a photo first"; a
photo never baked, "Bake depth for that photo first: build a Beat sync reel
with Depth parallax ticked, or build One photo from it."; a video, a
sticker or a drawn card under the text, "Only a photo can be split around
its subject: put the text over a photo"; a bake that came out flat, "That
photo is too flat to separate into planes, so there is nothing to go
behind"; a bake that found no subject, "No subject was found in that photo,
so there is nothing to go behind"; no video track could be added above the
text, "No room for another video track".

**Layout** — **Stacked** and **Side by side** split this clip with the one on
the track below: each takes half the frame and fills it, rather than
letterboxing inside it. Then four picture-in-picture shapes — same shape as the
video, square, circle, tall — which shrink the clip into a corner over whatever
is underneath, with rounded or circular edges so it looks placed rather than
pasted on. A corner grid appears once a clip is inset, and **Full frame** puts
it back. Neither is a mode. Both write a box into the clip's ordinary
transform, so the result stays draggable and resizable in the preview like
anything else.

**Keys and curves are in the tray beside the timeline** — one line, and an
**Open keys** button that opens the Curve tray on this clip's keyframes.

**Reset to full frame** — once the clip has been moved, scaled, turned or faded
(from 0.1.0-beta.2 also when its height alone was pulled).

**Title text** (a title template) — one field per line of the template. The
template keeps its own typography; editing the words re-renders it.

**Transition in** — how this clip arrives, on every clip. It says first what it
blends in FROM: the clip before it on the same track, **a layer below it**, or
nothing — which is a fade in from black. The second case is how a grid reveal
is built, and the panel says so when that is what it is doing. Then the count
of transitions (and "library did not load" if it did not), **Cut** and the
families, the tag chips that filter the masks by what they DO (grid, blinds,
radial…) rather than by name, the transition itself, and its **Length**.
From 0.1.0-beta.2 a tag chip only narrows the list and applies nothing;
with a tag on, the list appears; its first choice is a disabled
"Pick one" when what is applied is not in it. A transition chosen here (or
dropped from the Library) takes its overlap from the clip before's tail
when that clip can play longer. Then the line under the buttons says "The clip before
plays a little longer, so nothing else moves."; otherwise "This clip and
the clips after it on this track move earlier to overlap the clip
before." On such a transition **Cut** gives the frames back and nothing
moves. An automation's transition still closes the track up, and its Cut
still shifts it.

**Not yet:** the dock as a source monitor — selecting a pool item and trimming
it before it reaches the timeline (sheet 21). The six voice presets are on the
clip's right-click menu only, not in the Sound section.

---

## OUTPUT — what the file will be

The first strip at the foot of the left column (`OutputStrip.tsx`). Click its
triangle or its name to open it. **Closed, it still says what the file will be**
in one line: "30 fps · -14 LUFS · captions on".

Open, top to bottom:

**Frame rate** — 24 / 25 / 30 / 50 / 60. Changing it with work in the project
converts every clip, and no cut moves by more than half a frame.

**Loudness** — Off / Social −14 / Podcast −16 / Broadcast −23. Here and not in a
clip's Sound section because it is a property of the export rather than of a
clip: every track and the music measured together after the mix. On by default
at −14 for new projects and off for anything saved before it existed. From
0.1.0-beta.2 the export hears the whole mix first and lays one gain on it, so
what is quiet inside the film stays quiet (EFFECTS.md §74); the first twentieth
of the bar is that. §28 has the two things `loudnorm`, which it falls back on,
does behind your back.

**Captions** — **On / Off** and **Reset edits**, then four presets (Pop,
Kinetic, Clean, Bold centre), then **Looks** (**One look**, **Smart 2**,
**Smart 3**), then the *same* **Style** and **Animation**
libraries the text clips use: all 42 looks and all 9 animations, previewed on
tiles showing a real caption with a word highlighted (from 0.1.0-beta.2,
**None** on Kinetic keeps its words still; another preset does not carry
it). Then the **Font** (from 0.1.0-beta.2 its picker lists the look's own
face first, tagged "default", which takes the font back and keeps the other
caption edits; with only the app's own faces, "More fonts come with the
asset library." at its top),
**Size**, **Words** per line, **Place** (top / middle / bottom) with a
**Margin** off the edge, **Smart placement**, and two colours — the words,
and the word being spoken.

**Looks** (`CaptionLooksRow` in `OutputStrip.tsx`, since 2026-11-29;
`docs/CLIPS.md` §10a, lane 3) sets the captions in one look, or changing
look every 5 lines through two (**Smart 2**) or three (**Smart 3**) looks
made from the style above: each later look another face (Anton, Paytone
One, Bebas Neue in turn), a smaller size, sized so its line is no wider
than look 1's, and other colours; the lines are counted over the clip's
whole file, so a trim never changes which look a line has. The chosen one
is lit; greyed with the presets while captions are off. With Smart 2 or 3
on, one line under it says what changes: "The captions change look every
5 lines: font, size and colour.", under a text style "The captions change
look every 5 lines: font, size and the spoken word’s colour.", on Hindi or
Telugu words "The captions change look every 5 lines: size and colour.
Hindi and Telugu letters keep their own font.", and on both "The captions
change look every 5 lines: size and the spoken word’s colour. Hindi and
Telugu letters keep their own font." The
controls below edit look 1; looks 2 and 3 follow it, look 3's colours
fixed. Best clips' **Captions** chip (the URL tile) sets the same for what
Clip it places.

Under the Looks row, while captions are on, one more line when the look
chosen draws a font that comes with the asset library and is not here (Pop's
and Kinetic's Anton, Clean's Montserrat, Bold centre's Bebas Neue, and the
looks' Paytone One are the pack's): "This look’s font comes with the asset
library. Until you get it, captions may use another font." It is read from
the library's catalogue, so it goes as soon as the library is installed;
a face only the system has never raises it (`LibraryFontLine.tsx`,
`src/shared/captions/libraryFonts.ts`). On a Clean track with no library it
is, from 0.1.0-beta.2, the only note (0.1.0-beta.1 shows it beside the
drawn-captions note's "Burned in, these captions would come out in another
font.").

**Smart placement** (`SmartPlacementToggle` in `OutputStrip.tsx`) is a
switch under Place and Margin that keeps the captions off the speaker's
face: shot by shot, the lines take whichever third of the frame (top,
middle or bottom) the face is not in, counting the chin and mouth, and stay
there for the whole shot. Its tooltip: "keeps captions off faces, one
position per shot". It reads the subject track a reframe makes (**Follow the
subject** in the Trimmer dock, or **Reframe to 9:16** in the canvas bar),
so on a clip that has never been reframed nothing moves; then, if the AI
helper can reframe, the tooltip ends "— reframe a clip first". When nothing
on this machine can make a track, the switch is greyed with **needs the AI
helper** under it, the small underlined button that opens Settings at the
AI helper's row; "the AI helper is starting" while it starts. Greyed but on
(a project saved that way), it can still be switched off. The preview puts
each line where the export will, whether the style is burned in plain or
painted. Text already burned into the footage (a title, a logo) is not
avoided yet (docs/CLIPS.md §5.3).

The word being spoken is lit and slightly larger, and the highlight rides on
top of whatever style is chosen — a chrome caption keeps its chrome and only
the spoken word changes colour.

A plain caption in a face the burn-in finds is burned in during the normal
encode and costs nothing extra.
A styled or animated one is painted first — only the pictures that actually
differ, over only the band of the frame it occupies — and composited in the
same pass, and the strip says so while that is the case. A track whose
words hold Hindi, Telugu or another script whose letters join is painted
too, whatever its style, on both platforms (the Windows build's libass
cannot join them; `docs/CLIPS.md` §16.66 (a), since 2026-10-29): its note
reads "These captions are drawn rather than burned in. The export takes
longer than with burned-in captions." (from 0.1.0-beta.2; 0.1.0-beta.1
still ends "so it costs a little more than burning them in — not a second
render.") and, for Hindi or Telugu, adds that their letters join, which
burned-in captions cannot do on Windows. A track with looks in turn
(Smart 2 or Smart 3) is painted too, whatever its style, so that every look
is drawn in the face and at the size the preview shows; the note shows for
it. So is a one-look track in a face the burn-in cannot find by its name
(since 2026-12-03: the Clean preset's Montserrat and 13 other library
families, `src/shared/captions/libassFaces.ts`, `docs/EFFECTS.md` §66),
which would otherwise come out in another font; from 0.1.0-beta.2 only
when the library's catalogue really has that face, so without the library
Clean is burned in, in a fallback face. The note's sentence
"Burned in, these captions would come out in another font." shows for any
track whose style's face is one of the 14 (from 0.1.0-beta.2, when the
library's catalogue has that face), a track with looks included
(`captionRoute`'s `face` reads the style's face whatever the looks), and
not for a Hindi or Telugu track, whose own sentence stands. On twenty seconds of
1080×1920 that is about six seconds against the thirty-two the old two-pass
path took. With nothing transcribed, the strip says the captions will be
skipped.

**Graphics** (`GraphicsSection` in `OutputStrip.tsx`, since 2026-11-11) —
below the whole captions block, shown whether captions are on or off: the
seven graphic looks as rows of name and face (Clean, Bold, Editorial, Neon,
Mono, Accent, Energetic; the project's lit), an **Accent colour** under the
Accent row, a **Graphic sounds** switch under the looks (since
2026-11-11), a sample tile drawing a counter ("10,00,000 views") in the
chosen look, and a **Style** picker of only the text styles a graphic can
use, whose **None** goes back to the look's own. A change redraws every
graphic clip in the background.

**Graphic sounds** (`GraphicSoundsToggle` in `OutputStrip.tsx`) is the
same kind of switch as Smart placement, on unless the project turned it
off. Off takes every sound that belongs to a graphic (a tick or a whoosh
the app placed on its beat) and the library files only they used; on puts
them back from the sound library for the graphics the app placed, each
under its own Clear, at most three sounds per footage clip. With no sound
library installed, on places nothing and says so. One undo step either
way. Nothing in the app places a graphic yet, by hand or from speech
(only the test harness makes one), so today the switch changes nothing
you can hear; it records the setting (docs/CLIPS.md §6.5, §6.14).
(Wrong since 2026-11-11, when Find graphics and Direct began placing
graphics from speech, and since 2026-11-15 the Library's Graphics drawer
places them by hand: the switch takes and puts back the sounds of all of
them.)

**My look** (`LookSection` in `OutputStrip.tsx`, since 2026-11-25; docs/CLIPS.md
§10) — the strip's last section, after Graphics. A look is the caption style
(preset, edits, Smart placement and the looks in turn) and the graphic style (preset and edits)
kept together under a name, to use again on any project. With nothing
saved, one line: "A look is your caption style and graphic style kept
together, to use again on any project. Set both above, then save them
here." With looks saved: "Click a look to use it on this project.", then
one row per look, its name cut with an ellipsis when long and whole in its
tooltip. **Clicking a row** puts both of its styles on the project as ONE
undo step (and redraws the graphic clips once, only if the graphic style
changed). The row whose styles are the project's is lit, so a look you
just applied stays lit until you change a caption or graphic setting, and
two looks that draw alike are both lit. On each row, always shown: a
download icon, "Export this look to a file you can share" (your Save
dialog, which proposes a name made from the look, "Bride 5:30pm" as
`Bride 530pm.forgelook`), and an X, "Remove this look from the list. To have it
back, save it again or import its file." (no question asked). **Save this
look** (hidden while its form is open; Import a look stays beside the
form) opens three boxes, "Name this look", "Made by (optional)" and
"Licence line (optional)", with **Save** and **Cancel**; Enter saves, Escape
leaves, an empty name keeps the form open with "Type a name to save this
look."; saving under a name already saved replaces that look and adds 1 to
its version. **Import a look** opens your Open dialog for a `.forgelook`
file (it also offers "All files") and adds the look to the list without applying it; a name already
taken gets a number after it. What the last of these said shows in small
lines under the buttons ("Exported as …", a refused file's reason such as
"This file could not be read. It may be damaged: ask for it again, or
choose another file.", a font the look names that this computer lacks)
until the next one replaces it, or New or Open clears it. At most 50 looks:
then "You have 50 saved looks. Remove one to save or import another.",
said by Import before any dialog opens. **Not in a look**: whether
captions are on, Graphic sounds, any text, clip or media. The looks are
kept by the app, in its settings under `creatorLooks`, not in the project,
so every project sees the same list. Code: `src/shared/look.ts` (the look,
its file, every line shown), `src/shared/lookChannels.ts`, `look:export` and
`look:import` in `src/main/ipc.ts`, the store's `savedLooks`; the test
harness keeps the file in memory as `window.__forgeLookFile` and checks the
section with `window.__forgeLookCheck()`. (Not yet run anywhere as of
2026-11-25: the real Save and Open dialogs, a real file written and read,
the real settings file; read only on the test harness page on the Mac, not
in the app and not on the Surface.)

## EXPORT — making the file

The second strip (`ExportStrip.tsx`). **The Export button is in its header**,
so it is there with the strip closed. Beside it, the header says what the
exports are doing: a bar while one runs (or waits), and once nothing is
running, how the last one ended — **Done**, which shows the file in its folder
when clicked, or **Failed**, which opens the strip on the list with the error
in plain words (its tooltip ends "Open EXPORT to see the list.").
From 0.1.0-beta.2 the bar also shows an export being prepared, when nothing
runs (its tooltip "Preparing: <file> · <what is drawn>"), and, closed, the
header reads **marks only** when the marks really cut the export (not when
they cover the whole edit or the box is unticked, and not while the bar is
shown).
**File → Export…** (⌘E) works whether the strip is open or not; from
0.1.0-beta.2 it starts nothing while an export is being prepared.

Open, top to bottom (`ExportSettings.tsx` first):
**Size** 720p / 1080p / 4K on the canvas's shape, with the pixel size beside
it; **Codec**, listing only the encoders this machine test-encoded with at
launch; **Quality** as High / Standard / Small or a fixed **Bitrate** in Mbps,
with an encode-speed row (Fastest, Fast, Balanced, Smallest) for the software
encoders; **Audio** AAC 128 / 192 / 256k; **File** .mp4 or .mov (ProRes
exports .mov and lights it; from 0.1.0-beta.2 your own choice is kept, so
going back to H.264 brings .mp4 back); and, when the timeline has in/out
marks, **Only between the marks**.

**Saved settings** — each is an export in one click, not a load: it opens the
save dialog and exports with its own shape, size, codec, quality, loudness and
captions, for that file only (the panel, the canvas and the project's own
settings stay as they were). Its suffix ends the name the save dialog suggests
(`Wedding-9x16.mp4`), so a reel and a wide cut of the same edit are not
suggested the same name; from 0.1.0-beta.2 the name chosen in the dialog is
the file written, unchanged (0.1.0-beta.1 added the suffix again after it).
The suggestion follows the Windows filename rules (`Bride 5:30pm` suggests
`Bride 530pm-…`). Its tooltip lists what it carries, the container included.
Three are built in — **Reel / TikTok (9:16)**, **Feed square (1:1)** and
**YouTube (16:9)** (`render/presets.ts`) — and **+ Save current** keeps what
the panel shows now: from 0.1.0-beta.2 it opens a name field in the strip
(its label "Name these settings", seeded with a name such as "Landscape 1080p H.264";
Enter or **Save** keeps it, Escape closes it). When a saved setting's shape
is not the edit's and some footage will not fill it, a note after the save
dialog says so ("This edit is 16:9, so clips that do not fill a 9:16 frame
get bars. To fill it, pick 9:16 above the preview first."); the export
still runs. The X that appears on hover beside one of your own forgets it.

**Exports** — the list, downloads from the URL tile included. Each row has its
bar, its status, its speed (from 0.1.0-beta.2 an export's row shows its
percentage instead; a download's still shows its speed, and while part of a
link is cut it reads "cutting" over a moving bar) and, after its first
few seconds, the time left; a
cancel while it runs and **Show in folder** when it is done. **Clear** takes the
finished ones off. From 0.1.0-beta.2: an export being prepared is the first
row, with its file's name, an X (tooltip "Cancel"), a bar, **Preparing** and
"getting ready", "drawing the cards · 3 of 12" or "drawing the captions · 40
of 160"; its X stops the drawing after the card or picture under way, and no
export starts. A waiting export has its X too. An export's row shows its
percentage ("42%"), never ffmpeg's speed. An export kept beside a file Windows
would not let go shows its own name, such as "Final (new).mp4". A failed
export keeps a sentence that names its cause (a file gone, locked, not on
this computer, unreadable, a full disk, a part of the app missing), reads
"This edit has too many pieces for Windows to export in one go. Export it in
parts, using Mark in and Mark out." when the system will not start its
command line, and otherwise "The video engine could not finish this export.
Try again. If it fails again, send a report with Help > Report a Problem.". A
second export to a name already being written is refused with "Another
export is already being saved under this name. Choose another name, or wait
for it to finish."

The subject analyses are rows here too: **Finding the subject · <file>**, with
its bar and its stage (finding the shots, finding faces, keeping the track) in
place of a speed. Its X cancels it while it runs **and while it waits its turn**
(analyses run one at a time, beside the exports), and it has no Show in folder:
the track it keeps is the app's own.

The AI helper's install is a row here too: **Installing the AI helper** (or
**Repairing**, **Updating**), its stage in place of a speed ("downloading · 31
of 166 MB · 4.2 MB/s", "installing libraries · 12 of 46", "checking the AI
helper · beats"), wrapping rather than clipping. Its X cancels it, waiting or
running; a download stopped part-way keeps what it verified, so the next
press says "· N MB left". No Show in folder. While it runs, the Settings row
says its bar and its X are here.

---

## The canvas bar

Over the picture (`CanvasBar.tsx`). The shape — **16:9 Landscape**, **9:16
Vertical**, and a smaller **1:1 Square**, each drawn as well as named. Changing
it re-solves every clip's reframe; drag the rectangle in the preview to correct
one. When most photos in the pool are the other way round from the canvas, a
chip beside the shape says so — "Most photos are portrait" — with **Switch to
9:16** (or 16:9) on it, and its tooltip says why; the rule is
`shared/edit/orientation.ts`. In a narrow window (below 57rem) the shape words
step aside for the chip and the glyphs and tooltips carry them. The shapes'
tooltip says followed clips keep following their subject.

The same slot holds a second chip, and it wins: with **landscape video** on the
timeline of a 9:16 canvas, **Landscape video on a 9:16 canvas** with **Reframe
to 9:16** — follow the subject in every landscape video clip not yet following
(one analysis per file, each a row in EXPORT). It never changes the canvas: the
canvas already has the shape. While it shows, the photo chip does not, since its
"Switch to 16:9" would be the opposite advice; the rule is
`shared/edit/reframeOffer.ts`. Greyed with **needs the AI helper** beside it,
the same button to Settings' row (or "the AI helper is starting"), and while every file it would
follow is already being analysed. It counts only clips ON THE TIMELINE,
landscape by their upright size, not a Director's blurred backdrop or a
strip flash; on a portrait canvas other than 9:16 it reads "Landscape video
on a portrait canvas" with **Reframe to fit**.

At the right end, the view: **Source / Split / Output**. Drag the divider in
the picture to compare; double-click it for an even split. The reframe
rectangle is drawn on the source, so pressing **Reframe** in the Output view
opens the split. A followed clip's drags live there too: on the source, the
rectangle (two, one per person, on a stacked shot) moves the shot under the
playhead; on the Output side of the split, dragging the picture moves it with
the pointer — the lower half of a stacked frame is the bottom person. Choosing
Output alone mid-reframe takes the drags away until the source is back.

---

## The panel beside the picture — Clips and Transcript

Since 2026-11-27 (the clip maker's layout, `docs/CLIPS.md` §10a; in the code
the **Foldout**, `Foldout.tsx`, store `foldout`). It sits between the tool
strip and the picture, the height of the picture, and has no name on
screen: only its two tabs. **Shut by default**, it takes no width and its
border cannot be grabbed. It opens:

- on **Clips** with the **Clips** toggle in the URL tile, and when
  **Analyse** is pressed;
- on **Transcript** with the **Transcript** toggle in the URL tile (the
  link's words, or your own video's) or in the Transcript tile (the
  selected clip's words), when Get transcript's or Transcribe with
  Whisper's words arrive, and when the Transcript tile is pressed.

A toggle is lit while the panel shows what it opens, and pressed then it
closes the panel. Across the top, a bar with the two tabs, **Clips** ("The
best clips found in the link or your video") and **Transcript** ("The words
of the link or your video, or of the selected clip"), the open one blue,
and at its right an **X**
("Close and give the picture its room back"). Under it the open tab, which
scrolls inside the panel:

- **Clips**: Best clips' running line, cards and notes, or the line saying
  what to press (the URL tile's Best clips, above). With your own video as
  the source: before its words, **No clips yet. Press Transcribe with
  Whisper in the URL tile, then Analyse.**; its cards' Clip it downloads
  nothing, and a card's question names the size chosen ("Start a new 1:1
  project for this clip").
- **Transcript**: the link's words (chapter chips, rows, the pick, Clip
  download, Add another clip; the URL tile, above), your own video's words
  (rows, the pick, **Clip it**, then **It is on the timeline.** and **Add
  another clip**) or the selected clip's whole transcript (rows, Edit, Cut
  to these words, Graphics with Find graphics, Listen for; the Transcript
  tile, above; with a graphic selected, the footage clip's under it, with
  its one line). With both there, a switch at the top, **The link** (or
  **Your video**, "The words of your own video, chosen in the URL tile",
  when your video is the source) / **The selected clip**, says whose words
  show, the side showing lit, and changes them. With neither, one line:
  **No words from a link yet. Paste a link in the URL tile and press Get
  transcript or Transcribe with Whisper.**, for your video **Your video has
  no words yet. Press Transcribe with Whisper in the URL tile.** (said even
  while that button is greyed for want of the AI helper; the tile's own
  line says why), or **Select a clip on the timeline to see its words
  here.**

**Its border drags**, between 280 px and 60 % of the row, and the picture
never goes under 35 %: the picture shrinks beside the panel and is never
covered or moved. Dragging the border all the way shut closes the panel. It
opens at 40 % of the row the first time and after a drag shut; closed with
the X or a toggle, it reopens where it was left (for the session; nothing
of it is saved). On a window with no room for 280 px beside 35 % of the
picture it does not open.

**Read where**: on the harness page, on the Mac, 2026-11-27 (open on Clips
at 1440×900: the row 1158 px, the panel 463 px, 40 %, the picture 694 px;
dragged to 280 px and shut by hand); not in the app, not on the Surface, not
with a real video playing; two cards to a row in a wide panel not seen.

---

## Preview — direct manipulation

Select a clip and you can work on it where you can see it.

- **Any clip**: a box with handles. Drag inside to move, the stalk above to
  rotate (hold shift for 15° steps). **Resizing is free-form**: the four corner
  handles move both axes independently and the four edge handles move one —
  drag a side for width, the top for height. Hold shift on a corner to keep the
  proportions.
- **A text clip**: click the words to edit them, drag to move, the corner dot to
  size the type. Enter commits, shift+enter is a new line, escape cancels.
- **A mask**: pick **Mask** or **Blur** in the tool strip and a shape appears on
  the picture. Drag inside it to move, the edge dots to resize along its own
  axes, the dot above to rotate (it snaps to the straight angles). Everything
  outside the shape is dimmed so the region reads at a glance, and the outline
  is drawn feathered, so softness is something you see rather than a number you
  imagine. Pressing the same tool again takes the mask off.

Anything you add — a sticker, a prop, a colour card, text, a title — lands
**under the playhead**, so the thing you just added is the thing on screen with
handles around it. If you later select a clip that sits at a different moment,
the preview says so and offers one click to go to it: a clip is only drawn
while the playhead is over it, and handles can only exist over a frame being
drawn.

**The tool strip** runs down the left of the picture (`Toolbox.tsx`): Select,
Reframe, Thirds, Safe areas, **Text**, Mask, Blur — and, under a rule, Paint,
which is greyed because painting pixels frame by frame is a long way off and
worth being honest about. Reframe, Mask and Blur need a selected clip and say
so when there is none.

**Text** here means words ON this picture: the card lands over whatever is
under the playhead. `+ Text` in the Shelf's Text tile adds a text clip to the
timeline. Both make the same kind of clip; where you reach for it is what says
which you meant.

**Dropping onto the picture.** The canvas takes a drag from the pool or the
library. It lands on the top video track at the playhead, filled to the frame,
and a chip at the top offers the other two readings (from 0.1.0-beta.2, a
Library sticker or 3D prop instead lands whole, under the pointer (held a
little way in from the edges) and selected, at
40% (`LIBRARY_DROP_SCALE`), with its resizing box showing, no fill and no
chip, and the same sticker dragged from the pool does too; a drop on the
timeline lands it the same size in the middle; the box has the frame's
shape, so pull a corner to make a square sticker bigger): a corner **Picture in
picture**, or a **Blurred background** — which is sent underneath everything,
since a blurred copy drawn on top hides the shot it was meant to sit behind.
**Fill the frame** goes back. Each choice writes ordinary transform and mask
values, so none of them is a mode and the result stays draggable. A sound
dropped here is refused: it has no appearance. (Since 2026-11-15 a tile
from the Library's Graphics drawer lands as a graphic at the playhead, with
no fill and no chip.)

An empty project says what to do on the picture itself — drop pictures or a
clip here, or open Director and press Direct.

---

## Timeline

Under the picture: the **transport** first (`Transport.tsx`) — start, play,
end, **Loop**, **Scrub** (hearing the sound while you drag the playhead), split
at the playhead, remove the selected clip, the master meter, the timecode, and
zoom out / in. From 0.1.0-beta.2 play (and Space) at the end starts again
from the in mark, or from the start, and the bin removes the whole
selection as Delete does ("Remove the <count> selected clips (Delete)"). ⇧Z fits the whole project. When the timeline is too narrow for
one line (the left column dragged wide on a small window) the row wraps to a
second line rather than cut the timecode and the zoom off (since
2026-11-27; read on the harness page at 1100×680 with the column at 45 %).

Video tracks are listed **highest first**, like every other editor: the track
at the top of the list draws on top of the picture. Audio sits below.

Clips are **coloured by kind** — video violet, photos teal, text yellow,
graphics (paper clippings, colour cards, the photo ring) green, stickers pink,
music emerald, sound effects amber, voice lime, adjustment layers red. The
legend above the tracks lists only the kinds on this timeline, and clicking one
**dims** that kind on the timeline so the rest are easier to find — they stay in
the export. A selected clip is outlined in its own colour. At the right of the
same row, **Mark in** and **Mark out** (or I and O) set a range at the
playhead, drawn on the ruler; the range's length is a button that clears it.

`+V` and `+A` add tracks. On each track header: the **eye** hides a video
track, picture and sound, from the preview and the export; the **speaker**
mutes a track (on a video track only its own sound — the picture still plays);
**S** solos it. An audio track also has the red **record** button, which
records a voice-over onto it while the edit plays, and **VO**, which marks it
as speech so music ducks under it (Clip it's song, below, is on such a
music track). Then the track's own meter, and last a
bin that removes it (the last video track cannot go), drawn faint and full
under the pointer, so a touch screen sees it too. The header column is
172 px (since 2026-11-20, `b38863b`; 128 before, when an audio row's bin was
pushed out of sight), and the bin is inside it on every V and A row.

**Scrolling** (2026-11-20, `b38863b`). The track names and the lanes are one
stack. With more tracks than fit, the lanes scroll up and down and the names
move with them, row for row: the header column never scrolls on its own, it
is shifted by the lanes' scroll, and a wheel over the names scrolls the
lanes. The ruler, and the playhead's head on it, stay at the top. The
timeline's two scrollbars — along the bottom of the lanes and down their
right side — are always drawn, not only under the pointer as everywhere else
in the window, whenever there is more to scroll to: 12 px, a thumb on a
track, to grab and drag, blue under the pointer. The names end where the
lanes' sideways scrollbar begins. A clip dragged onto a lane, or a marquee,
finds the lane where it is now, scrolled or not (`laneIndexAt`,
`shared/edit/follow.ts`); a pointer on the ruler is over no lane.

**Selecting.** Click a clip; shift-click takes in everything between it and the
first selected clip on the same track, ⌘-click (Ctrl-click) adds or takes away
one, and a drag on an empty lane draws a marquee. Click a
gap to select it — Delete then closes it. Dragging one of several selected
clips moves them all.

**Editing.** Copy, cut, paste (at the playhead, keeping the arrangement) and
duplicate (each copy straight after its original) are on ⌘C, ⌘X, ⌘V and ⌘D (⌘C, ⌘X and ⌘V
only when no text box has the focus; in a text box they edit its text, "The
Edit menu and text boxes" under The header; from 0.1.0-beta.2 ⌘D too does
nothing to the clips while a text box has the focus) and
on the clip's **right-click menu**, which also holds **Speed**, **Voice** (six
presets: Chipmunk, Bright, Deep, Monster, Phone call, Radio; from
0.1.0-beta.2 heard in the preview too, with one grey line in the list,
"Pitch sounds cleaner in the export"), **Look** (the
seven grades), **Split here**, **Detach audio** (and **Restore its own sound**),
**Split vocals and music** (from 0.1.0-beta.2; below),
**Select all**, **Delete** and **Ripple delete** (`ClipMenu.tsx`). From
0.1.0-beta.2 **Split here** cuts the right-clicked clip at the frame under
the pointer, whatever else is selected, and the playhead stays (S and the
scissors still split at the playhead). Delete leaves
the gap and shift-Delete closes it; alt-arrows nudge the selection a frame, ten
with shift. From 0.1.0-beta.2 a held alt-arrow keeps nudging and the whole
hold is one undo step; of the editor's own shortcuts, only the left and
right arrows repeat when held (a held S splits once), and a held ⌘Z or Tab
is as before (`src/renderer/src/shortcutKeys.ts`). The shortcuts sheet (⌘/) has the rest.

**A clip moves in both axes.** Drag it sideways in time and up or down through
the layers in one gesture, onto a lane of the same kind. This did not exist
until recently — the drag only read `clientX`, so a clip could never leave the
track it was born on. That is why picture-in-picture felt pointless: there was
no way to get a second video above a first one for it to be in front OF.

**The waveform is drawn on the clip.** Any clip whose asset has sound shows it:
full height on a sound file, the **lower half** on a video clip, which is what
Premiere and Resolve both do and leaves the top for the name now and
thumbnails later. It stays on video clips because speech lives there — a
one-camera wedding's vows are V1's audio, not a separate track, and "cut just
before he says it" is the cut you would otherwise scrub blind for.

`ClipWaveform.tsx` draws it; `@shared/render/waveBars.ts` decides *what* to
draw and is where the hard part lives. A clip shows a **window** of its source
— trimmed at both ends, and consuming `duration × speed` frames of file per
frame of timeline — while the peaks array spans the whole file. Three things
that are easy to get wrong and impossible to see afterwards, because a waveform
of the wrong part of the sound looks exactly as convincing as the right one:

- index by the peaks' **own** `durationMs`, not the asset's `durationFrames` —
  a video whose container claims ten seconds can carry eight of sound
- **aggregate** buckets per column rather than sampling one, or a snare
  disappears and reappears as you zoom
- ask for buckets **proportional to the source** (`bucketsForSource`, 20/s,
  clamped 200–4000) — a fixed 600 over a ten-minute podcast is one a second, so
  a two-second answer cut out of it gets two bars

The canvas is capped at two pixels per available bucket and stretched with CSS,
so a ten-minute clip at maximum zoom is a few thousand pixels of canvas rather
than two hundred thousand — which a canvas cannot allocate at all.

**The volume line is drawn over it.** Click the line to add a point, drag a
point in time *and* level, double-click one to remove it. They are ordinary
`volume` keyframes — the same ones the Volume curve in the Curve tray shows —
compiled at render into `volume=…:eval=frame`, which is measured to work
(EFFECTS.md §1).

This is the **drawn** kind, the Ableton kind: *quiet here, because I say so*.
It is not ducking, which is automatic and lives on an audio track's `duck`
flag. Both should exist; they answer different questions.

From 0.1.0-beta.2, **with Mark in and Mark out over a clip that is heard**, the
stretch between them is tinted on the clip and its piece of the line is thicker:
pull that piece up or down and only that stretch changes, with a soft edge of
0.2 s outside it and the change in dB beside the pointer. A press without a pull
still adds a point. One pull is one undo step.

**Split vocals and music** (from 0.1.0-beta.2; the clip's right-click menu,
`src/shared/edit/splitVocals.ts`). On any clip with sound: a **Vocals** lane and
a **Music** lane appear, playing as the clip did (its place, length, level, line
and fades), and the clip itself goes quiet, all in one undo step. The first
press gets a 59 MB file, its size on the item; it needs the AI helper, and says
so when there is none. The strip above the tracks shows how far it is, with an
X. A song of up to ten minutes is split whole, so a second clip of it is
instant. When the halves' files are gone (another computer, a cleared folder)
the same item reads "Makes its missing files again".

**The Music track Clip it adds** (since 2026-11-30, `docs/CLIPS.md` §10a,
lane 4): with a song chosen in Best clips' row, Clip it puts it on an
audio track named **Music** at the foot of the audio tracks (or an empty
one already so named), marked to duck, so the song is lowered whenever
anyone speaks in the project's clips, in the preview and the export. It is
ordinary clips at volume 0.35 on the clip's own fader, faded in and out; a
song shorter than the clips is repeated as further clips crossing by 1 s.
A card of your own sound file has its track marked as speech (VO) so the
song ducks under it. Change the song's clips, their volume, or lock the
track, and later cards leave it as you made it.

**Fades are the third thing, and also separate.** Grips at the top corners of
any clip with sound: drag inwards to fade up or down, double-click to remove.
The shaded ramp is always drawn so a fade is visible without hunting; the
grips only appear on hover or when the clip is selected, because an
always-live target eleven pixels into the trim strip would quietly take a
slice of trimming away from every clip nobody is fading. The two fades cannot
pass each other — they meet and stop.

A fade **multiplies** the envelope rather than replacing it, which is what a
DAW does and why they are separate controls: softening an entry should not
mean redrawing a curve you already shaped. `audioFade.ts` has the `qsin`
measurement and EFFECTS.md §26 has the chain-order reasoning, which is the
whole correctness of it.

**Overlap on a track means crossfade**, and that is derived rather than
stored — so it is true of a dropped video transition as much as of a
deliberate crossfade. Until this existed, every dissolve played both
soundtracks at full and measured 3 dB hot. Explicit fades still win.

The one audio control that is *not* on the clip is **Crossfade with the clip
before**, in the dock's Sound section, because it has to CREATE the overlap it
fades across and the drag that would do it is already taken: dragging a clip
onto its neighbour sequences it clear, which is load-bearing for stacked layers
like grids and filmstrips (see `moveClip`'s `stacked` check). So the button
makes the overlap — sliding the incoming clip back and closing the track up
behind it — and the grips on the clip shape it afterwards.

**What an overlay on a clip may take.** The envelope first shipped as a
full-bleed `absolute inset-0 z-10` div with `onPointerDown` on it, which is the
obvious way to make a line clickable — and it made **every clip with sound in
it immovable**: no dragging, no cross-track drag, no trimming, no selecting.
Clicking a clip added a volume point instead of picking it up. So: the
container is `pointer-events-none`, the line takes pointers back through a
transparent fat stroke (`pointerEvents: 'stroke'`), the dots opt in
individually, the trim handles sit at `z-20` above it all, and the waveform
never takes a pointer at all. `tests/clipOverlays.test.ts` guards each of
those against the source — jsdom implements neither stacking contexts nor
hit testing, so a mounted-component test would have certified the bug.

**Missing here, in the order you would notice:** no markers; and no lock on a
track (the model has one, `Track.locked`, and nothing on screen sets it).

---

## The Curve tray — keys and curves

At the right end of the timeline (`CurveTray.tsx`), **closed by default** to a
28 px rail: a **Keys** button, a **Curves** button and the words "Keys &
curves". A dot on Keys says the selected clip has keys (its mask's included)
or a motion path. Nothing opens it but you — not selecting a clip, not keying one; the
dock's **Open keys** button does, on Keys. Open, it is about 320 px and has the
two tabs and a chevron that closes it. Drag its edge to make it wider; drag it
shut and it closes.

**Keys** — the selected clip's keyframe rows (`Keyframes.tsx`): **Zoom**,
**Rotate**, **Opacity**, and **Volume** on a clip with sound. The diamond adds a
key at the playhead and lights up when you are sitting on one; moving a slider
between keys writes a new one there. Each key eases `linear`, `smooth` or
`hold`. One key is a value, two or more animate (from 0.1.0-beta.2 the
exported file has a single Zoom, Rotate or Opacity key's value too; before,
only the preview did). Under the rows, the **Motion
path** (`MotionPathPanel.tsx`): presets (In from left, Across →, Out to right,
Drift up…), **Add point at playhead**, and **Clear**, which clears the path.
Position only.

**Curves** — the graph (`CurvePanel.tsx`), with its own two tabs. **Motion** is
the selected clip's keyframes as a curve: pick **Zoom**, **Rotate**, **Opacity**
or **Volume** on the row under the tabs, click to add a point, drag one,
double-click to remove it, or press **Draw** and sketch the whole shape. Time
runs from *clip start* to *clip end*; the range between them under the graph is
what its height spans. A clip with a mask also gets **Mask X**, **Mask Y**,
**Mask W** and **Mask H**. Zoom, rotation and the mask show a window fitted
round their keys, so a small move fills the graph — drag a point past the top
and the window grows when you let go. Opacity and volume always show their
whole range (volume matches the fader). **Colour** is the tone curve.

---

## The Notepad

From 0.1.0-beta.2 (`Notepad.tsx`, `ReminderCard.tsx`; its file is
`main/notepad.ts`). The button **Notepad**, left of the gear, on every project:
it is one notepad for the whole app, and nothing of it is ever in a project. The
panel hangs from its button; the button again, its X, Escape or a press outside
shuts it. Three names on the left:

- **Reminders**: "Remind me to…", a day, a time, **Add**. The list says Due,
  Coming up and Done. The ring marks one done, a press on its words changes it
  (the caret goes to the words box), and the bin asks before it deletes.
- **Calendar**: a month, a dot under each day with a reminder (grey once all
  are done), **Today** and the two arrows. Under it the pressed day's
  reminders, then the same three boxes, with that day filled in.
- **Notes**: **New note** and the list, the newest first, each named by its
  first line. An open note saves as you type ("Saved"); **All notes** goes back.

**When a reminder is due** a card comes up at the lower right with its words,
**Done** and **In 10 minutes**; its X hides it until 3dit opens again. When 3dit
is behind another program its Dock icon bounces, or its taskbar button flashes:
the words wait in the window. Reminders show while 3dit is open. One that came
due while it was shut shows at the next start, "Missed. It was for yesterday,
20:00". A blue dot on the button says one is due; a red one, that the file could
not be opened or saved, and the panel then says what to do.

Everything is in one file on this computer, `notepad.json` in the app's folder,
written within a second and at the quit. A damaged file is kept beside it and
what could be read is shown. A note that is deleted is gone, but its words stay
in the second copy (`notepad.previous.json`) until a later start.

## Settings

The gear at the top right (`SettingsWindow.tsx`; the pages' names and order are
`shared/settingsPages.ts`). **From 0.1.0-beta.2 it is a window in the middle**
with six cards: **AI models**, **Voice models**, **AI helper**, **Telegram**,
**Security, updates, logs**, **About 3dit**. A press makes all six small, in one
row at the top, and opens that card's page under them; another card changes the
page, and the open one pressed again shuts it. Esc, its X or a press beside it
closes the window. While it is open no key and no Edit menu command reaches the
timeline. The Director's own gear opens AI models, and every "needs the AI
helper" opens AI helper. (0.1.0-beta.1 has one card under the header with the
same rows in one list, from Model servers down.)

### AI models

(In 0.1.0-beta.1: Model servers.) The ones the Director, Best clips and Find
graphics ask: **Auto**, **Ollama**, **LM Studio**, **Hosted**. LM Studio and
Hosted are two servers, each with its own address and model: a press changes
between them and forgets neither. (0.1.0-beta.1 keeps one of the two, and its
button reads LM Studio or Hosted by its address. A settings file written by the
new version opens there with the server in use, its model and its key.) An
Ollama model that runs on Ollama's own servers says so under its box and is
never picked by the app.
From 0.1.0-beta.2, with no model chosen for a row and exactly one chat model
on its server, the app saves that one and the row is ready; with two or more
you still choose. The typed **Model** box saves when you leave it, as the
Server boxes do. Each has its **Server** and **Model**; the
OpenAI-shaped one has a **Key** that is write-only — **Save** sends it, **Clear**
forgets it, and the field only ever says it is saved. **Check again** asks the
servers afresh, and a line under each says why it is not ready when it is not.
On **Auto** the Director asks a ready OpenAI-shaped server on this computer
(LM Studio) before a ready Ollama, and a server on this computer before a
hosted one; the Director's "who answers" line names the one it would ask,
and with nothing ready it gives LM Studio's reason (or the hosted row's,
when a hosted address is set). From 0.1.0-beta.2 Auto also asks an LM Studio
that is kept while Hosted is in use, and never a hosted server that is only
kept; a line on the page says which.

The two **Server** boxes save what you typed when you leave the box, press
Enter, or close the panel (Escape, its X or a press elsewhere, so Escape
saves too), not on every letter; nothing is asked of an address while you
are still typing it (`AddressBox`). An address typed and never left is lost
if the app quits with the panel open. An OpenAI-shaped address with no
`http://` or `https://` is https unless it names this computer
(`localhost`, `127.0.0.1`, `::1`, `0.0.0.0`), which stays http for LM Studio. A saved key
belongs to the address it was saved beside (`docs/SECURITY.md` §8): it is
kept when the address changes and sent only to that address. A server on
this computer needs no key to be asked; a key saved beside its address is
sent to it, and to no other. There is one key: saving another replaces it, and
from 0.1.0-beta.2 the page says so before you do, and **Save** waits until the
server has an address. Such a server shows none of the lines below;
for an address on another computer, the line under the row says which case
it is, word for word:
- "Your key was saved for another server address. Enter it again for this
  one." when the box holds an address on another computer that the key was
  not saved for, or the key is bound to no address (put the old one back
  and the key works again with nothing re-entered);
- "Your key is sent only to an address that starts with https, or to a
  server on this computer. Change the address to use it." when the key's
  address is plain http to another computer;
- "The server tried to send the request on to another address. Your key
  goes only to the address it was saved for, so it was not sent." when the
  server answered by pointing elsewhere (also as the toast of a Direct or
  an Analyse that asked it);
- "Add the address and your key in Settings > AI models." (0.1.0-beta.1:
  "Settings > Model servers") when the box
  is empty, or holds an address on another computer and no key is saved
  (on 0.1.0-beta.1, "Add the endpoint and your key in the Director
  settings").
A server on another computer of your home network over plain http cannot
be used with a key (the second line) and is not set up without one.

An https address in one of the panel's sentences (the AI helper row's
Visual C++ line, say) is a link that opens in your browser; anywhere in the
app a link opens there only when it starts with https, and the editor stays
as it is. The other link that opens your browser is the update bar's and
the Updates row's **Download**; the Report card has none.

*(Since 2027-01-01 each server's name has **Ready** or **Not ready** beside it. Why not is drawn only
under a server chosen by name; on **Auto** it is on the word's title. Under a hosted server's boxes:
"Your words and photos go there." The Pexels row is gone.)*

### AI helper

*(Since 2027-01-01 in short words: **Running · 636 MB**, with the Python version and the pack on its title;
"See EXPORT." while a job runs; what the helper does, its size on disk and the hosts on the title of **Install**;
Remove asks "Remove the AI helper? Frees 636 MB." with the box **Downloaded models too**; the parts are a line
each, "Voice splitter · 59 MB · on first use" or "· installed".)*

**AI helper** — the one place it is installed (`HelperSection`; the
reading is `shared/sidecar/row.ts`, the same one the gear's dot shows). Every
"needs the AI helper" elsewhere in the window is a small underlined button
that opens this page. A dot, a word, what follows it,
then its buttons, small in the Key row's style, each with its size, and the
sentences under them:

- **Not installed** (grey) — **Install the AI helper · 166 MB** on the Mac,
  201 MB on Windows, or "· N MB left" after a stopped download; under it,
  how much it uses on disk, the hosts it downloads from (github.com and the
  host it redirects to, release-assets.githubusercontent.com, and
  files.pythonhosted.org) and that it is its own Python, leaving any other
  alone.
- **Installing**, **Repairing**, **Updating** (grey) — with the stage; "Its
  bar and its X are in EXPORT." Every button waits, its tooltip saying so.
- **Running · Python 3.14.8 · pack 2 · 636 MB** (green) — **Repair · N MB**
  (what it would download) and **Remove**.
- **Running · 8 of 9 helper features · <why>** (grey) — a pack short of a
  feature; **Check again** (no download: after installing Microsoft's Visual
  C++ runtime, say), Repair and Remove, and each reason under them, the
  Visual C++ one with Microsoft's link. A pack whose check found a Python
  path outside it shows the warning the same way, with Repair.
- **Needs an update** (grey) — **Update the AI helper · N MB**; the older pack
  is not used until then.
- **Not running · <why>** (red) — a pack that will not start ("Python is
  missing from the AI helper's folder (removed by antivirus?)", Windows'
  policy blocking programs in the user folder, …); **Repair** first, and
  Remove. Grey with no button when another 3dit window is repairing it.
- **Not available on this computer** (grey) — macOS 13, or Windows on Arm;
  no button.
- **Starting** (grey) — before the helper answers.
- From `FORGE_PYTHON` or the development venv, it names the source and is
  green only with every feature; with `FORGE_PYTHON`, Install stays,
  "used instead of FORGE_PYTHON once installed".

**Remove** asks first: "Remove the AI helper? It frees about 636 MB.", with a
box, off, **also remove the downloaded models · <size>**, then **Remove it**
and **Keep it**. With the box ticked, every downloaded model goes, all the
speech models among them. A refusal ("the AI helper is working…") shows in
red under the buttons.

From 0.1.0-beta.2, under it: what the helper does, in one sentence, and a line
each for the **Voice splitter** (59 MB, "comes with your first split") and the
**Face finder** (1.1 MB, "comes the first time you follow a face"), or "on this
computer". No sentence on this page sends you to Settings: it names the press.

### Voice models

Under a helper that can transcribe: **Speech model**, a choice of three
(since 2026-11-20, `161450a` … `1b366ef`), one line each, a round button
before each, in this order:

- **Small** · 464 MB · fastest
- **Medium** · 1.4 GB · balanced
- **Large** · 2.9 GB · best

A line adds "· installed" when its model's files are here; the chosen one
says "Used by Transcribe" on its title, and each hint what it means. **Choosing downloads nothing.** It sets
the one model every Transcribe uses — the Media pool's, the Transcript
tile's, and every "needs the speech model" follows it — an app-wide setting
kept in the app's settings file, not in the project; Small until you choose.
Each model not on this machine has its own press, at the right, under its
words when the row is too narrow for both: **Get the speech model ·
1.4 GB**, with its own size, tooltip "Fetched once from huggingface.co, then
kept on this computer: Transcribe needs it when it is
chosen". **One download at a time**: while one runs, its line reads "Getting
the speech model… N%" with an X ("Stop getting the speech model"), every
other press is greyed with the tooltip "Another speech model is downloading.
Stop it first, or wait for it to finish", and the same sentence stands under
the list. Changing the choice while a model downloads leaves the download on
its own line. The choice is not shown, and cannot be set, until the AI
helper can transcribe. One model cannot be removed alone: Remove, with its
box, takes them all.

Where each comes from is on its press's title. Without a helper: "Needs the AI
helper." and **Open AI helper**. (The sentence about networks and the Hosted voice row went on 2027-01-01.)
In 0.1.0-beta.1, last, what the helper does on this machine — transcription, beat finding,
depth, stem splitting, the local voice and the Director's look at your
photos — and that the editor works without it. (Beat finding is also what
Clip it's sync reads, since 2026-11-30: without the helper the song is
laid unslid, and the card's Music line ends "Its beat is not fitted to
your blends: that needs the AI helper.")

### Telegram

**In an installed app**: "Coming soon." Its card carries the mark "soon". Telegram is
asked nothing there, whatever is on the disk.

**In the development app** (2026-12-25/26, in no release; `open:
!app.isPackaged`, `src/main/index.ts`) the page connects a person's own phone
through a Telegram bot of their own (`settings/TelegramPage.tsx`; every word on
it is in `shared/phonePageWords.ts`). It has these faces:

- **Connect your phone**: three steps (open Telegram on this computer, make a
  bot in the chat @BotFather, bring its key), the **Key** box and **Connect**.
  BotFather's whole message may be pasted. The box is a password box, emptied
  as it is sent, and the key is never shown again. A key that did not work says
  why under the box. Before Connect it says that a link from the phone is read
  without a press here, and that yt-dlp may come from github.com.
- **One step left**: six digits to send to the bot from the phone. They work for
  10 minutes. **New digits** makes others, also after three wrong numbers from
  one phone or thirty in all; **Cancel** forgets the key.
- **Connected with <name>**, and **Listening** beside a green dot; or, in red,
  what is wrong and what to do. Under it whether it is reading a video, how many
  messages wait, which AI it uses (and, for one not on this computer, that the
  words of the video go there again with each question), or **Open AI models** when none
  answers. Then the switch below, and **Disconnect**, which asks first and
  forgets the key, the phone and the videos.
- **Not fully disconnected**: the file with the key would not go. **Try again**,
  and how to end the key in Telegram.

**Stay reachable while plugged in** is a switch on that page, off at first, on a
Mac only: on Windows it is not drawn until somebody has tried it there. The Mac
then does not fall asleep by itself while it is plugged in and the phone can be
heard (`src/main/phone/awake.ts`). The screen still goes dark; a closed lid,
Sleep, or closing 3dit still stops it.

**On the phone** (every word: `shared/phoneWords.ts`): a YouTube link gets the key
points, as many as the video holds and twenty at most, each with its time and the
exact words, then the parts most replayed and where people laugh most, when the
video has them. When points were left out the message says how many, and "more"
brings them. A question gets the words that
were said and when. Only a key point, and each part of a subject asked after
("did they talk about …"), may carry one sentence of the AI's. "Stop" stops it.
Code decides what a message asks when it is sure (`shared/phoneMessage.ts`,
`shared/talkAsk.ts`), and else the AI does, with one word (since 2026-12-26). How a video is read and asked is in `docs/LLM.md`, "Built:
the phone's asks".

**Main's side** is `src/main/phone/`: `index.ts` (Connect, the digits,
Disconnect), `telegram.ts` (the only file that asks Telegram), `door.ts`
(listening and sending), `desk.ts` (what is done about each message), `store.ts`
and `talks.ts` (the disk), `awake.ts` (the switch), `reader.ts` and `video.ts`
(a video's words, and the AI). The page is told each change (`phone:changed`)
and keeps it in the store as `phoneStatus` (`renderer/src/phone.ts`).

**Its folder** is `userData/phone/`, there only while a phone is connected:
`phone.json` (the key, the bot's name, whose phone it is, and the messages with no
answer yet; readable by this user alone), `talks/` (the words of the last 20 videos
asked about, each gone after 30 days without a question), `.lock` (one copy of 3dit
listens at a time), and `reading-…` while captions are read. Disconnect removes all
of it. **Files** does not list it (`shared/appFiles.ts`). What guards the
key is in `docs/SECURITY.md` §29.

To see every face without a phone: `npm run harness`, then
`__forgePhoneStub.show('<name>')`, with the names in `harness/phoneStates.ts`.

### Security, updates, logs

**Updates** (`UpdatesSection`, since 2026-12-03):
"Version <version>" at the right of the heading; the switch **Tell me
when a new version is out** (on by default; with it on, a packaged app
checks once a run, about 15 s after its window shows, and the update bar
above the header says when a newer version is out); **Check now**, greyed
while it checks (from 0.1.0-beta.2 it reads "Checking…" then), which asks the owner's update file,
`https://downloads.3dit.meme/latest.json`, once, and its line: "You have
the newest version.", or "3dit <version> is out." with **Download**
(`https://3dit.meme/download`, or a page under it that the file names, in
your browser), or a plain sentence when it could not check (also when the
file is missing or not one the app reads): "Could not check for a new version.
Try again later.", "It took too long to answer. Try again." or "The
internet could not be reached. Check the connection, then try again.".
The development app never checks by itself; Check now works there too.
The version reads `Version 0.1.0-beta.1`.

**Privacy** (`shared/whatLeaves.ts`, from 0.1.0-beta.2), one word that opens (`settings/Fold.tsx`): five
rows, the update check, the downloads you press, the links you paste, your AI
and a report, each with what goes and to which address. The AI's row follows the
addresses on AI models: the AI program on this
computer, or the host it goes to and whether your key goes with it. (2026-12-26:
six in the development app, where **Your phone, through Telegram** has its own, and
the rows for links and for the AI speak of the phone too.)

**Files** (`FilesSection.tsx`, from 0.1.0-beta.2): how big the working
files are, the downloads from links, the split vocals and music, the voice
recordings and the pictures made for projects. **Clear** takes the working files
alone (a steadied clip's motion, a moment's frames), asks first and says how much
it frees. Nothing used in the last ten minutes goes, and it waits while an export
or a preview is made. The others only show their size and **Show in Finder** (or
Explorer), because projects use them.

**Report**: **Report a problem** opens the Report card over Settings.

### About 3dit

The version, the site's address, **the contact card** (`settings/ContactCard.tsx`, `shared/contact.ts`):
hello@3dit.meme with **Write**, which opens the person's mail program, and **Copy**. It stands under the six
cards too, while no page is open. Then **Setup list** (it closes Settings and opens the setup card, above, under the
Help menu), and **Licences** (`shared/credits.ts`), one word that opens: names and licences, and nothing of what each does.

---

## Three things worth knowing

**Restart after a main-process change.** The renderer hot-reloads; the main
process and the AI helper (`src/main/sidecar/`) do not.

**Where an error's words come from.** A caught failure's text reaches the
screen only through `src/shared/errorText.ts`: `plainError` turns any failure
into one of its own plain sentences (or main's own sentence, its folders taken
out), `caughtError` does the same in a `catch` and writes the raw text to the
log (`console.error`, which main writes into `userData/logs/main.log`,
`src/main/log.ts`); `tests/renderer/plainErrors.test.ts` holds the
renderer's source to that. Known exceptions, listed in `docs/BETA.md`'s
day-one note after R3 ("Left open"): the Director's problem line (`describeProblem`), main's own
argument-check sentences, shown as written, and the recorder's "kept at"
path. Main's own dialogs, when the window dies, its preload fails or ffmpeg is
missing, take their words from `src/main/crashWords.ts`; the detail goes to
the log. A failed job's raw reason is in main's log (`main/queue.ts`, with
ffmpeg's last 40 lines), the EXPORT strip shows it in plain words. Every
failed channel's message is a line there too, and Help › Report a
Problem… shows the log's last lines before they are sent.

**`npm run harness`** serves the interface as a web page on port 5199, with the
app services stubbed. It exists so the UI can be looked at and clicked without
launching the app. It cannot export, bake depth, or decode real media — those
calls throw with a message saying so rather than pretending. From its console:
`forgeStore` is the editor's store and `forgeCatalog` the asset catalog, to
read and to drive; `forgeMenu('new')` and `forgeFullScreen(true)` stand in for
the menu. **`await __forgeCensus()`** walks every control in
`tests/fixtures/ui-census.json` — each in its own place and the state it needs —
and reports `{ missing, checked, skipped, scenario, ms }` (plus `trace`, every
row's count, when asked for with `{ trace: true }`). `missing` must be `[]`;
each entry in it says why — absent, not rendered, or **ambiguous**, meaning
something else on screen wears the same label, so the control could go
unnoticed. It takes about a minute (64 s at `49c836e`) and must run in the fronted tab
(`harness/census.ts` says why). (2026-12-24, after UI Round 1: 1,449 rows
checked, 15 skipped, none missing, in 147 s. 2026-12-26: 1,679, 15 and
none.) A control added anywhere in the window gets a
row there, or this map and the census drift apart. Since 2026-11-27 (`docs/CLIPS.md`
§10a, `docs/WINDOW.md` §6's last part) the page also has
**`__forgeOverlapCheck()`** — controls that sit on one another, are covered
or cut off, or make a column scroll sideways, read state by state (126
states since 2026-12-08, 166 since 2026-12-24, 202 since 2026-12-26; a card over the whole window, the setup card, the
Report card or the Settings card, is read on its own, and the bars above the header are
read with the Mac's window-button corner kept clear), on a fresh page (after `__forgeTileFileCheck()`
its leftover toasts read as covered); start it with `void`, read
`__forgeOverlapLast` until `running` is false; `{ plant: true }` proves it on made-up faults
first — **`__forgeFoldoutCheck()`** (the panel beside the picture opened,
switched and shut, and the Preview the same element after),
**`__forgeClipsLayout()`** (the URL tile and the Clips tab measured for
anything past their edge, and Best clips' row: each chip's line, Analyse
last, an open list under the row) and, since 2026-11-29,
**`__forgeTileFileCheck()`** (your own video chosen, transcribed, picked,
clipped and analysed, a second card blended in with Transitions On and a
third laid with a song slid to the beat, then a link's Transcribe with
Whisper, pressed through against the bridge's stand-ins; 77 checks in 19
steps since 2026-11-30).
