# The fine-tuning list

Written 2026-12-16, when the owner took the deadline away: "now we have no
deadline so we need work on the finetuning the exiting without adding the
features ... you tell me what we need to do so". This file is that answer:
what needs fine-tuning in the app as it stands, in the order to do it.

**The rule for every round: fixes only.** No new feature, no new panel, no
rewording of things that are not part of a fix.

## How the list was made

A read-only audit of the whole app at `ec46270` (sixteen agents): seven
parts of the app each audited and then read a second time by another agent,
a pass for what falls between the parts, and one ranking. Nothing was run in
the installed app for it, so every item below is a reading of the code that
a second reader agreed with, and each round checks its own items against
the code again before building (Round 1 did: all sixteen were real).

132 merged items from about 152 findings in 9 rounds: 18 break or lose work, 17 stop a first-time person, 58 get in the way, 13 look unfinished, 26 minor. About 25 items need the running app to confirm. Rounds 1 to 8 take about 26 days. Round 9 takes about 3.5 days more, plus several days if the Windows long-timeline fix (one input per media file) is taken on. Roughly 29 to 31 working days in all. Most single fixes are under an hour. Six take a day or two; the rest of the larger ones are about half a day. One item, opening the Library on Graphics instead of Stickers, reverses the owner's own earlier choice and needs their word first. *(2026-12-21: the Windows long-timeline fix was never one of Round 9's items, and it was not taken on. It stays on the list for after the beta update, on your word.)*

(The ranker's own count above says 132; counted in this file, the nine rounds hold 136 items.)

## The rounds

| round | what it is | days | items | state |
|---|---|---|---|---|
| 1 | nothing is lost when opening, quitting or recovering | 3 | 16 | BUILT 2026-12-16 (`a819484`), see the record at the end of its section |
| 2 | exports you can trust | 3 | 17 | BUILT 2026-12-17 (`76db1bc`; follow-up `8583167`, `5be5313`), see the record at the end of its section |
| 3 | undo and the keyboard | 2.5 | 12 | BUILT 2026-12-17 (`eff991d`, for 0.1.0-beta.2, not released), see the record at the end of its section |
| 4 | the timeline does what you drag | 3.5 | 17 | BUILT 2026-12-18 (`f6a44ed`, for 0.1.0-beta.2, not released), see the record at the end of its section |
| 5 | captions and text match the export | 3.5 | 14 | BUILT 2026-12-18 (`5af282f`, for 0.1.0-beta.2, not released), see the record at the end of its section |
| 6 | getting media in | 3.5 | 13 | BUILT 2026-12-18 (`8c483ec`, for 0.1.0-beta.2, not released), see the record at the end of its section |
| 7 | the automatic makers | 4 | 23 | BUILT 2026-12-19 (`4577b36`, for 0.1.0-beta.2, not released), see the record at the end of its section |
| 8 | the Library, the window and the app's folder | 3 | 21 | BUILT 2026-12-19 (`3b8b1b6`, for 0.1.0-beta.2, not released), see the record at the end of its section |
| 9 | heavier work: smooth playback and honest previews | 3.5 (plus several days if the Windows long-timeline real fix is taken on) *(2026-12-21: never one of the round's items, and not taken on)* | 3 | BUILT 2026-12-21 (`eac881c`, for 0.1.0-beta.2, not released), see the record at the end of its section |
| 10 | the leftovers: what the nine rounds found and left | 7 | 22 | BUILT 2026-12-22 (`0d60f11`, for 0.1.0-beta.2, not released), see the record at the end of its section |

All ten rounds are built (2026-12-22); none is released. *(The first nine were built by 2026-12-21. Later that day you asked for a plan for a Round 10. The list had none, so it is made of what the nine rounds found and left. It was built on 2026-12-22, `0d60f11`, on your word.)*

An item marked "needs the running app" could not be settled from the code
alone. "Where it was seen" gives file and line at `ec46270`; lines move, so
search for the names.

## Round 1: nothing is lost when opening, quitting or recovering

About 3 days. What the owner will notice: Open, New and Recover now ask before throwing anything away. Cmd+Q on the Mac really quits. Quitting during an export or download asks first and leaves no broken file. The recovery bar goes away for good after Discard. Open Recent remembers projects across launches. A project copied to the other computer finds its Library items.
*(2026-12-16: built for 0.1.0-beta.2, not released. The other computer finds Library sounds, props and transitions, not Library stickers or titles: see the record.)*

### 1.1 A recovered project looks saved, so closing it asks nothing

- How bad: breaks or loses work. Size of the fix: under an hour. **BUILT**
- What a person meets: You press Recover and the work comes back with no unsaved dot. Closing asks nothing, so the project file on disk never gets the recovered work. It lives only in a hidden copy.
- Where: Recovery bar at launch, then Recover
- The fix: After a successful recover, mark the project unsaved so the header dot, autosave and the close question all apply.
- Where it was seen: App.tsx:604-613 recover then loadProject; store.ts:8429 loadProject sets dirty:false; App.tsx:387-388 autosave runs only while dirty; menu.ts:83-85 close asks only when dirty or recording.

### 1.2 Opening another project during a build drops the build into it, broken

- How bad: breaks or loses work. Size of the fix: under an hour. **BUILT**
- What a person meets: You start Beat sync, One photo or Director, then open or start another project while it works. When it finishes, its clips land in the new project, pointing at media that project does not have. Such a project can save and then fail to reopen.
- Where: Beat sync, One photo, Director, during File > Open, New or Recover
- The fix: After each wait, check that the media and track still exist in the current project (as the Grid split already does), or cancel builds in newProject and loadProject.
- Where it was seen: store.ts buildReel (images and videoTrack captured before the awaits, update ~5011), buildOnePhotoReel ~5110-5157, direct ~4700-4715; newProject/loadProject 8383-8463 never reset the builds; Grid split's re-check ~6761-6780.

### 1.3 Open, Open Recent and New Project throw away unsaved work without asking

- How bad: breaks or loses work. Size of the fix: half a day. **BUILT**
- What a person meets: You edit without saving, then open another project or start a new one. Your edits are replaced at once, with no question, and undo is cleared. Only the hidden autosave copy (up to a minute old) remains, and it is offered only at the next launch.
- Where: File > Open, Open Recent, New Project, Cmd+O, opening a project from Finder
- The fix: When the project is unsaved, ask Save / Don't Save / Cancel first, through one helper used by every open and new path.
- Where it was seen: App.tsx:363-375 openNow, App.tsx:663-668 NewProject onStart; store.ts:8383-8463 set dirty:false, past:[], future:[] and never check dirty; the only guard is the close dialog main/index.ts:244-275.

### 1.4 Quitting while an export or download runs asks nothing and can leave a broken file

- How bad: breaks or loses work. Size of the fix: half a day. Needs the running app to confirm. **BUILT**
- What a person meets: An export, link download or Clip it is running and the project is saved. Closing or quitting asks nothing. The export can leave a half-written, unplayable video under the real file name. The download is silently dropped, nothing says so at the next launch, and the engine may keep running in the background.
- Where: Cmd+Q or closing the window while EXPORT or a URL download runs
- The fix: Report running jobs in the menu state and ask 'An export or download is still running. Quit anyway?'. In before-quit, cancel the render and download queues so the processes are killed and the partial files removed.
- Where it was seen: menu.ts:50-59, 83-85 (no jobs in the close state); index.ts:397-425 before-quit cancels neither the render queue (queue.ts:104 cancelAll is never called) nor the downloads queue (ipc.ts:303); renderJob.ts:121 writes straight to the final path; run.ts:136-138; download.ts:255 runs detached on macOS.

### 1.5 After an interface crash, Save does nothing and the window will not close

- How bad: breaks or loses work. Size of the fix: half a day. **BUILT**
- What a person meets: The crash card says your project is still loaded, but Save and Cmd+S do nothing and autosave has stopped. Closing asks 'Save?', and Save waits 20 seconds and then does nothing. The only way out is Don't Save.
- Where: The 'Something in the interface crashed' screen
- The fix: Put the crash boundary inside the app around the panels, so save, autosave and the menu listener stay mounted. Or give the crash card a Save button, and let the close guard's timeout fall back to asking again.
- Where it was seen: main.tsx:26-31 wraps all of App; App.tsx:385-391 autosave and 440-470 menu listener unmount with it; index.ts:261-271 20 s save wait, then returns without closing.

### 1.6 A project opened on the other computer loses its Library items, voice-overs and downloads

- How bad: breaks or loses work. Size of the fix: half a day. Needs the running app to confirm. **PARTLY (Library sounds, props and transitions are found; voice-overs and downloads come back by copying their folders and Relink; titles, colour cards, adjustment layers, emoji, Library stickers and Library titles this computer has not placed itself, and depth bakes, still come up offline: see the record)**
- What a person meets: You copy a project from the Mac to the Surface, which has the same asset library. Every Library sticker, sound and emoji, every voice-over and every downloaded link comes up as 'Media offline'. Relink cannot find them, because the voice-overs and downloads were in the app's hidden folder on the first computer.
- Where: Open, Open Recent, the Media pool's Relink
- The fix: For Library items, also try the path after the library root, joined to this computer's library folder. Search this computer's voice-over and download folders by file name. Have the offline bar say these files live in the app's folder on the other computer.
- Where it was seen: ipc.ts:822-823 stores absolute library paths; relink.ts:90-104 candidatePaths has no library-root rebase; libraryMark.ts:22-36; imports.ts:191-233 locateAsset; ipc.ts:713 voice-overs and download.ts:63-65 downloads under userData; ipc.ts:1942-1956 relink searches one level deep; CHECKLIST.md:143 step 34.

### 1.7 The recovery bar comes back at every launch, even after Discard or Don't Save

- How bad: gets in the way. Size of the fix: under an hour. **BUILT**
- What a person meets: You press Discard and the same 'unsaved work' bar is back at the next launch, every launch. If you close with Don't Save after a minute of edits, the next launch offers back the work you chose to throw away.
- Where: Recovery bar at launch; the close question's Don't Save
- The fix: Discard deletes that project's autosave. Don't Save deletes it in main before closing.
- Where it was seen: App.tsx:584-587 comment promises 'dismissed for good'; App.tsx:619-621 Discard only hides the bar; clearAutosave is called only after a save (App.tsx:353, store.ts:2979); index.ts:244-274 Don't Save; recovery.ts:46-53.

### 1.8 On a Mac, Cmd+Q with unsaved work closes the window but leaves the app running

- How bad: gets in the way. Size of the fix: under an hour. **BUILT**
- What a person meets: You press Cmd+Q and answer the save question. The window closes, but 3dit stays in the Dock, and you must press Cmd+Q again.
- Where: Quit on macOS with unsaved changes
- The fix: Remember that a quit was asked for, and call app.quit() again once the close guard has its answer.
- Where it was seen: index.ts:407-410 before-quit prevents the quit and closes the window; the close handler 219-276 never calls app.quit; window-all-closed 393-395 skips darwin.

### 1.9 A reopened Mac window never asks to save when closed or quit

- How bad: gets in the way. Size of the fix: under an hour. Needs the running app to confirm. **BUILT**
- What a person meets: You close the window, click the Dock icon to get a new one and keep editing. Closing or quitting now asks nothing, so the last minute of edits is lost, and the menus do nothing while no window is open.
- Where: macOS: close the window, reopen from the Dock
- The fix: Reset the closing flag and the menu state when a window is created. Clear the window reference when it closes, and guard menu sends against a destroyed window.
- Where it was seen: index.ts:124 closing is set at 240/273 and never reset; createWindow 157-170; guards at 220 and 407; menu.ts:222-224 send captures the old window; activate 385-387.

### 1.10 Two copies of 3dit can run and overwrite each other's settings

- How bad: gets in the way. Size of the fix: under an hour. **BUILT**
- What a person meets: Double-clicking the shortcut again while the app starts (mostly on Windows) opens a second full app. A setting saved in one copy is wiped when the other saves, and both can save the same project.
- Where: Launching the app a second time
- The fix: Ask for the single-instance lock; on a second launch, focus the existing window and quit the new copy.
- Where it was seen: No requestSingleInstanceLock or second-instance in src/main (grep); store.ts:33 cached settings, written whole at 199-210.

### 1.11 Open Recent is empty every time the app starts

- How bad: gets in the way. Size of the fix: under an hour. **BUILT**
- What a person meets: You save or open a few projects, quit and reopen, and File > Open Recent says 'Nothing yet'.
- Where: File > Open Recent
- The fix: Keep the list in main's settings file, load it at start, and drop paths that no longer exist.
- Where it was seen: index.ts:122 in-memory list, filled at 377-381, never saved; menu.ts:237-238.

### 1.12 The Director's brief and last result follow you into another project and survive Undo

- How bad: gets in the way. Size of the fix: under an hour. **BUILT**
- What a person meets: After you Direct in one project and open another, the second shows the first one's product, recipe and result box. After you undo a Direct, the result box still describes an ad that is gone. After a restart the brief is gone.
- Where: Director
- The fix: Reset the brief and the last result in new and open. Hide the result box when nothing was made.
- Where it was seen: store.ts:8383-8463 never reset directBrief or lastDirection; Director.tsx:459 shows the box whenever a last result exists.

### 1.13 Depth moves turn flat on another computer with no message, and the tile claims the bake stays with the project

- How bad: gets in the way. Size of the fix: under an hour. **BUILT**
- What a person meets: The Depth tile says the bake is kept with the project. On another computer, or after the cache is cleared, every depth move quietly becomes a flat move and the export looks different. Nothing says why.
- Where: Depth / Parallax tile; Trimmer > Camera > Depth; Open
- The fix: Reword to 'The bake is kept on this computer'. Return a count of dropped bakes at open and show one notice telling the person to build again.
- Where it was seen: DepthParallax.tsx:70-76; depth.py:109-117, 398 cache under userData; ipc.ts:1835-1858 drops missing bakes silently; PRODUCT.md:278.

### 1.14 Pasting after opening another project makes 'missing' clips

- How bad: minor. Size of the fix: under an hour. **BUILT**
- What a person meets: You copy clips, open another project and paste. The clips land as empty 'missing' boxes, and nothing says why.
- Where: Copy, then File > Open or New, then Paste
- The fix: Empty the clipboard when a project is opened or started.
- Where it was seen: store.ts:8392-8463 do not reset the clipboard; recipes.ts:298-306.

### 1.15 Closing a never-saved project: a slow Save dialog leaves the window open

- How bad: minor. Size of the fix: under an hour. **BUILT**
- What a person meets: You choose Save on close and take more than 20 seconds in the Save dialog. The project saves, but the window stays open and nothing says why.
- Where: Close or quit on an untitled project, then Save
- The fix: Wait for the save reply without a timer, or close when a late reply arrives.
- Where it was seen: index.ts:261-271 the 20 s timer starts before the dialog opens (App.tsx:343-358, ipc.ts:1795-1800).

### 1.16 Escape on Report a Problem throws away a typed report

- How bad: minor. Size of the fix: under an hour. **BUILT**
- What a person meets: You type a long report and press Escape by habit. The card closes and the words are gone.
- Where: Help > Report a Problem
- The fix: Keep the draft until it is sent, or ask before closing when the message is not empty.
- Where it was seen: ReportProblem.tsx:227-237 Escape closes unconditionally; draft is component state at 206-213.

### Round 1: the record (2026-12-16)

Commit `a819484`, pushed to main 2026-12-16. Built for the next version,
0.1.0-beta.2: the public 0.1.0-beta.1 has none of it, and nothing is
released. Where what was built differs from an item's "The fix", or is
partial:

- 1.2: no build is cancelled. A project number (`projectGeneration`) is
  raised by New and Open, and Direct, Beat sync, One photo, the prop rule,
  Grid, Strips and Direct's detached bakes (headline card, colour card,
  moment) stop quietly after a wait if the project changed. Each build's
  busy flag is still cleared by its own end, not by New or Open.
- 1.3: the helper is `src/renderer/src/projectRoutes.ts`, and the question
  is main's own close question, asked through one new channel,
  `project:askSave`. It covers File > Open, Open Recent, Cmd/Ctrl+O, New
  Project's Start and Recover. Open reads the chosen file first, then asks,
  and after a Save reads it again. A Save that fails or is cancelled goes no
  further. Don't Save deletes the autosave copy of the project being left. A
  take being recorded is stopped first. Nothing was built for opening a
  project from Finder or Explorer: that route does not exist in the app.
- 1.4: the question is asked only when the app is really going to quit (on
  a Mac, closing the window alone asks nothing and the export goes on). On
  Quit both queues are cancelled and their clean-up awaited, at most 5 s.
  How an export writes its file is unchanged: that is Round 2 (2.3).
- 1.5: both halves. The crash boundary sits inside the app around the
  layout, so saving, autosave and the menu stay alive, and the crash card has
  a **Save**. Under the card only the menu's Save, Save As and Stop
  recording, and Cmd/Ctrl+S and Cmd/Ctrl+Shift+S, get through. The card's
  existing line was not reworded. The close guard has no timer now (1.15).
- 1.6: PARTLY. A file in one of the app's own folders on the other computer
  is looked for in this computer's same folder (`appFolderRebased` in
  `src/shared/project/relink.ts`): the asset library, and under the app's
  folder assets, raster, voiceover, downloads, url, stems and voice. So
  Library sounds, props and transitions are found. Voice-overs and downloads are
  looked for in this computer's own voiceover and downloads folders, where
  they are not unless copied there; the offline bar's new second line says
  to copy those folders from the other computer and press Relink. Still
  offline: titles,
  colour cards and adjustment layers (the app's `titles` folder), and emoji,
  Library stickers and Library titles this computer has not placed itself
  (they are drawn into the app's `raster` folder), and Export refuses them; depth bakes; a
  project of the development app opened in the installed one; a Library item
  from a pack not installed there. *(2026-12-22: closed by Round 10's 10.6
  and 10.7, `0d60f11`, for titles, colour cards, adjustment layers and
  emoji. The rest of this list stands, and so does a title whose template
  is not in this computer's Library.)*
- 1.7: Discard deletes that autosave copy, unless its project is the one
  open now. Don't Save on close deletes it in main, and an autosave already
  being written for that project is refused until a window is made again.
- 1.10: the lock is taken only by a packaged app; the development app takes
  none. A second launch restores and focuses the first window, or makes one.
- 1.11: the list keeps at most 10 projects, each a local path. Missing files
  are dropped one at a time after the window shows, not at start.
- 1.12: the result box shows only while the project holds a clip the
  Director made, so Undo hides it and Redo brings it back.
- 1.13: the tile says "The bake is kept on this computer, not in the
  project file." The notice after File > Open is never shown after Recover.
- 1.15: the wait has no timer. It is given up when the page is gone or does
  not answer, and a second close press while it waits asks again.
- 1.16: the draft is kept while the app runs (not between launches); Cancel
  and a sent report clear it.

**Known edges, left on purpose.** On a Mac, Cmd+Q while the close guard
waits for a Save does not ask again: it waits for the save and then quits
(only a close press asks again; if the page is hung, Cmd+Q seems to do
nothing until a close press). The page's own Don't Save (Open, New,
Recover) does not refuse an autosave already being written, so very rarely
a recovery offer comes back for a project you chose not to save; no work is
lost. A stale Direct still finishes looking at the closed project's photos
(it writes nothing). The prop rule replaces edits made inside one project
while it waits, as before (Undo brings them back). A second copy of a
packaged app still runs its module-level set-up before it quits (no log
line, no window). The offline bar's second line also shows on the same
computer when a voice-over or download was deleted from 3dit's own folder.
The depth notice says "depth move" for a shake or a behind-the-subject
clip.

**Not checked.** Nothing on Windows, and nothing on the installed app on
either machine. In real Electron: the busy question, the single-instance
lock and a second launch, a page that was really dirty, a real crash of the
page. The overlap check at three sizes was not run; the offline line was
measured by hand at 1324x882 and 1100x680.

**Your steps** are in `docs/CHECKLIST.md`, rows 9a, 11a, 11b, 19a to 19g,
24a, 29a (its new sentence), 30b, 34 (brought up to date) and 34a to 34b.

## Round 2: exports you can trust

About 3 days. What the owner will notice: A GIF no longer breaks the export. Two exports in a row both come out right. A failed or cancelled export never deletes the old file. Saved settings name files once and do not overwrite earlier exports. + Save current works. Waiting exports can be cancelled. A Preparing row with a count shows before the bar, and failures say what to do.

### 2.1 A GIF on the timeline makes every export fail

- How bad: breaks or loses work. Size of the fix: under an hour.
- What a person meets: You import a GIF (Upload offers it) and put it on the timeline. The preview shows it, but every export fails with a sentence that does not mention the GIF.
- Where: Upload tile, then timeline, then EXPORT
- The fix: Convert a GIF to a PNG of its first frame on import (as AVIF is), or leave the loop option off for a .gif. Add a render test with a GIF.
- Where it was seen: plan.ts:1159 '-loop 1' on every still; imports.ts:46 CONVERT_EXT has no gif, imports.ts:96; media.ts:5 lists gif; bundled ffmpeg measured: 'Option loop not found.', exit 1. The Windows 2018 build was not checked.

### 2.2 Starting a second export while one renders can break or corrupt the first

- How bad: breaks or loses work. Size of the fix: half a day.
- What a person meets: While an export with text cards or styled captions renders, you press Export or a saved setting again. The first export fails ('a file this needs is no longer where it was') or comes out with the second export's captions or cards.
- Where: EXPORT strip, Saved settings, File > Export
- The fix: Give each export its own preparation folder (an export id in the caption and card paths), removed when that job ends.
- Where it was seen: ExportStrip.tsx:236-238 re-enables Export once the job is queued; ipc.ts:276-280 one-at-a-time queue; captions.ts:33-62 one shared caption folder removed whole; captionBake.ts:119; exportBake.ts:103 fixed '-export' key; textCanvas.ts:214.

### 2.3 Replacing an existing file, then a failure or cancel, leaves neither file

- How bad: breaks or loses work. Size of the fix: half a day.
- What a person meets: You export over Final.mp4 and accept Replace. The export fails, or you press X. Your earlier good Final.mp4 is deleted, and no new one was made.
- Where: EXPORT to a name that already exists
- The fix: Render to a temporary name in the same folder and rename it over the target only on success.
- Where it was seen: run.ts:136 '-y' writes straight to the output; run.ts ~181-198 discard() deletes the output on cancel and failure.

### 2.4 On Windows, a Steady export may fail when the user name has non-Latin letters

- How bad: breaks or loses work. Size of the fix: under an hour. Needs the running app to confirm.
- What a person meets: On a Windows account named in Telugu or Hindi script, an export with Steady on may fail with the generic engine sentence.
- Where: EXPORT with Steady on, Windows
- The fix: Probe on the Surface first. If it fails, run the transform step from the steady folder with a bare file name, as the detect step already does.
- Where it was seen: steady.ts:41-49 detect uses a bare name; steady.ts:57 transform gets the full userData path (ipc.ts:1385). The fopen claim about the 2018 ffmpeg was not probed.

### 2.5 Very long cut timelines fail on Windows with 'Something went wrong… restart'

- How bad: breaks or loses work. Size of the fix: under an hour for a plain refusal now; several days for the real fix (one input per media file, round 9). Needs the running app to confirm.
- What a person meets: On Windows, an edit with several hundred cuts fails before it starts and tells you to try again or restart. Neither helps, and the Mac exports the same project.
- Where: EXPORT on Windows, several hundred clips
- The fix: Check the command length before starting and refuse with a plain sentence. Later, open each media file once.
- Where it was seen: EFFECTS.md:4350-4353 (about 370 inputs ceiling); run.ts:138 spawn throws ENAMETOOLONG; errorText.ts INTERNAL gives SOMETHING_WENT_WRONG. Not run on Windows.

### 2.6 Saved-setting exports double the name ending and overwrite earlier exports unasked

- How bad: gets in the way. Size of the fix: under an hour.
- What a person meets: You click Reel / TikTok and the dialog offers Wedding-9x16.mp4, but the app writes Wedding-9x16-9x16.mp4. The next identical export overwrites that file without asking.
- Where: EXPORT > Saved settings
- The fix: Put the setting's ending and the right extension into the suggested name before the dialog, and never change the chosen path afterwards.
- Where it was seen: ExportStrip.tsx:145-150; presets.ts:153, 230-238 pathForPreset; exportShape.ts:94-99; plan.ts:1110 and run.ts:136 '-y'.

### 2.7 + Save current under Saved settings does nothing

- How bad: gets in the way. Size of the fix: under an hour. Needs the running app to confirm.
- What a person meets: You click + Save current. No name box appears, nothing is saved and nothing is said.
- Where: EXPORT > Saved settings > + Save current
- The fix: Replace the browser prompt with a small name field in the strip.
- Where it was seen: ExportStrip.tsx:362-384 uses window.prompt, which Electron does not provide; no handling in src (grep).

### 2.8 An export waiting in the queue cannot be cancelled

- How bad: gets in the way. Size of the fix: under an hour.
- What a person meets: A second export sits on 'Queued' with no X. You must wait for it to start before you can cancel it.
- Where: EXPORT > Exports list
- The fix: Allow the X on queued exports; the queue already cancels them cleanly.
- Where it was seen: ExportStrip.tsx:66-68; queue.ts:98-101.

### 2.9 Before an export appears there is a silent wait with no progress and no stop

- How bad: gets in the way. Size of the fix: half a day. Needs the running app to confirm.
- What a person meets: After you choose the file, nothing shows but a pressed Export button while every card and caption picture is redrawn. There is no row, no count and no cancel.
- Where: EXPORT, after the save dialog, on edits with cards, graphics or styled captions
- The fix: Show a 'Preparing: drawing captions n of N' row with an X that stops the drawing.
- Where it was seen: ExportStrip.tsx:68, 136-220 (bakes awaited before startRender); captionBake.ts per-picture loop; exportBake.ts:121-129; EFFECTS.md:12036-12037. How long it takes was not measured.

### 2.10 A failed export usually says to check your files, even when no file is at fault

- How bad: gets in the way. Size of the fix: under an hour.
- What a person meets: An export that fails inside the engine says to check that the files are still in place. Trying again fails the same way, and nothing suggests sending a report.
- Where: EXPORT > Exports list
- The fix: For exports, end with 'if it fails again, send a report with Help > Report a Problem'. Keep the file wording for a missing file only.
- Where it was seen: errorText.ts ENGINE_FAILED / PLAIN_ENGINE_FAILED; queue.ts:178-187; ExportStrip.tsx:491.

### 2.11 Forgotten in and out marks silently export only part of the edit

- How bad: gets in the way. Size of the fix: under an hour.
- What a person meets: You marked a section earlier, then press Export in the header. Only the marked part is exported. The only hint is '-range' in the file name.
- Where: EXPORT button with the strip closed
- The fix: When marks exist, say so beside the header Export button.
- Where it was seen: ExportStrip.tsx:80 (on by default), 124, 146.

### 2.12 A 9:16 or square setting on a landscape edit exports with bars and no warning

- How bad: looks unfinished. Size of the fix: under an hour. Needs the running app to confirm.
- What a person meets: On a 16:9 edit, clicking Reel / TikTok makes a tall file with black bands above and below each clip that was not reframed.
- Where: EXPORT > Saved settings, Reel / TikTok or Feed square
- The fix: When the setting's shape differs from the edit's, say before the dialog that landscape clips will have bars.
- Where it was seen: ExportStrip.tsx:143-144; plan.ts:492 fit defaults to contain.

### 2.13 The export row shows '1.23x' instead of a percentage

- How bad: minor. Size of the fix: under an hour.
- What a person meets: While rendering, the row shows an unlabelled speed number, not how far along it is.
- Where: EXPORT > Exports list
- The fix: Show the percentage for exports, and label or drop the speed.
- Where it was seen: ExportStrip.tsx:477-479.

### 2.14 A project name with ':' or '/' goes into the suggested export name unfiltered

- How bad: minor. Size of the fix: under an hour. Needs the running app to confirm.
- What a person meets: A project named 'Bride 5:30pm' suggests 'Bride 5:30pm-9x16.mp4', which Windows does not allow.
- Where: EXPORT save dialog
- The fix: Filter the project name with the same character rules as the ending.
- Where it was seen: ExportStrip.tsx:145-147; ipc.ts:1568-1580; presets.ts:217-219. What each dialog does with it was not checked.

### 2.15 After trying ProRes, the file type stays .mov for H.264

- How bad: minor. Size of the fix: under an hour.
- What a person meets: Switching back from ProRes to H.264 keeps .mov until you change the File row yourself.
- Where: EXPORT > Codec and File
- The fix: Keep the person's own container choice and pick the codec's container only when building the export.
- Where it was seen: presets.ts:89-103; ExportSettings.tsx:219-222.

### 2.16 Export copies of cards stay in the app's folder

- How bad: minor. Size of the fix: half a day.
- What a person meets: Each card's export-size pictures stay on disk after the export, and after the clip is deleted.
- Where: The app's hidden folder
- The fix: Remove a clip's export copies when the export job ends.
- Where it was seen: exportBake.ts:103; titles.ts:93-95, 211-222; no sweep of titles in src/main (grep).

### 2.17 The product text says exports run four at once and never leave a half-written file

- How bad: minor. Size of the fix: under an hour.
- What a person meets: The website's source says up to four exports at once and no half-written file on cancel. Exports run one at a time, and a quit or a failure after Replace does leave or delete files.
- Where: The EXPORT section of the product text
- The fix: Say exports wait their turn. Limit the half-written sentence to the X button, or fix the quit path first (round 1).
- Where it was seen: PRODUCT.md:546; ipc.ts:276-280 concurrency 1; index.ts:397-425; run.ts discard().
- *(2026-12-16: Round 1 (1.4) changed the quit path: quitting while an export or download runs now asks first, then cancels both queues and waits for their clean-up, at most 5 s. A failure after Replace, and how an export writes its file, are unchanged (2.3). Built for 0.1.0-beta.2, not released.)*

### Round 2: the record (2026-12-17)

Commit `76db1bc`, pushed to main 2026-12-17 (58 files, 3,278 lines added,
249 removed). Built for the next version, 0.1.0-beta.2: the public
0.1.0-beta.1 has none of it, and nothing is released. A read-only plan run
found all seventeen items real, 2.4 only partly (nobody had seen the 2018
Windows ffmpeg fail on a non-Latin path). Where what was built differs from
an item's "The fix", goes further, or is partial:

- 2.1: the fix's first route, plus a route of its own for a project that
  already holds a `.gif` (not "leave the loop option off"). At import `gif` is one of `CONVERT_EXT`
  (`src/main/imports.ts`): the file becomes a PNG of its first picture, as
  AVIF and HEIC do. A `.gif` already in a project is read through
  `stillInputArgs` (`src/shared/render/plan.ts`): `-f image2 -pattern_type
  none -c:v gif`, at a still on the timeline and a transition's mask; every
  other still gets the arguments it had. `-pattern_type none` because image2
  reads a path as a numbered pattern: a GIF in a folder named "100% wedding"
  was refused without it. No animated GIF: that would be a feature. Windows
  CI's 2018 build runs it (`tests/integration/importGif.int.test.ts`).
- 2.2 and 2.16: each export has an id of its own, 12 lowercase hex
  characters made by the page at the press (`src/shared/render/exportId.ts`)
  and checked by main wherever it becomes part of a file name. Its cards are
  `titles/e-<id>-<n>.png` (or `.seq`), its caption pictures and their list
  `caption-bake/<id>/`. Three removals (`src/main/render/exportPrep.ts`): an
  export's own files when its job ends in any way, or when render:start
  refuses it; at render:start, those of every id not queued or running (a
  preparation stopped, a start that failed); at launch, those older than
  seven days, and the plain files 0.1.0-beta.1 left at the top of
  `caption-bake/`. An edit's own cards (`titles/<clip id>.png`) never match.
  0.1.0-beta.1's `<clip>-export` cards are left where they are (a clip id
  could end in `-export`). A failed export keeps its graph script and its
  `.ass` for a week as before, but no longer its cards and caption pictures.
  render:start accepts a caption list only when it is the one main wrote for
  that export's id.
- 2.3: the temporary is `<chosen name>.<8 hex>.part` beside the chosen file,
  moved over it only when ffmpeg ended well (`partialOutputPath`,
  `keepRender` in `src/main/render/renderJob.ts`); the chosen file is never
  opened before that. When it cannot be replaced (on Windows, another app
  holding it), the export is kept as "Name (new).ext", then "Name (new
  2).ext", and the row shows that name; no new sentence. The move is tried
  5 times on Windows (about a second), then up to about nine seconds toward
  the "(new)" name. Further than the fix: a second export to a name a
  waiting or running export is writing is refused (`outputInUse`, case
  ignored on Windows and the Mac), and render:start refuses an output path
  that is not a local absolute path, so exporting straight to a network
  share (`\\NAS\share\x.mp4`), which worked in 0.1.0-beta.1, is refused with
  the existing network-share sentence. Two cases have no temporary and write
  straight to the chosen name as before: a file name of 242 characters or
  more, and on Windows a whole path past 259 characters.
- 2.4: PARTLY. Only Steady was changed: the transform is named by its bare
  file name and the render runs from the steady folder (`steadyFilter` in
  `src/shared/render/steady.ts`, `renderCwd`), proven on Windows CI under a
  folder with Cyrillic and Greek letters. The caption file (`ass=`), a look
  (`lut3d`) and the fonts folder still take full paths;
  `tests/integration/nonLatinPath.int.test.ts` measures them on Windows CI.
  The one reading that reached the run's notes: a look by its full path
  under such a folder cannot be opened on the Windows build. Not fixed, and
  so in 0.1.0-beta.1 too. *(2026-12-17, later: measured in full by
  `tests/integration/nonLatinExport.int.test.ts` (`1579a11`, run
  50044481872). Under such a folder on the Windows build a look fails the
  export, and so do captions burned in by libass ("Invalid argument"); a
  plain export, a photo, drawn captions and Steady work. Named relative to
  a working folder, the caption file and the look open; the fonts folder
  does not open by either name. The fix is not built: held on your word.
  `docs/EFFECTS.md`, the Steady section, has the readings.)* *(2026-12-17,
  later: built on your word, "im back, go ahead with the fixes": `8583167`
  for the look and the caption file, `5be5313` for the fonts folder. A path
  with a character outside printable ASCII is given to its filter by its
  name relative to the export's working folder, and a look with no such
  name is first copied into the temporaries folder under a hex name
  (at most 64 MiB; a larger look goes by its own path as before)
  (`src/main/render/filterNames.ts`). On Windows, when libass burns the
  captions and the fonts folder has such a character, the app asks cmd.exe
  for the folder's short (8.3) path and hands libass that
  (`src/main/render/shortPath.ts`). Proven on Windows CI: run 50069442597
  at `8583167` gives "ok" for every export under such a folder, and run
  50082322695 at `5be5313`, green on both runners, shows the captions drawn
  exactly as from a plain fonts folder (0 differing pixels, asserted). The
  known edge: on a disk that keeps no short names the captions still come
  out in a fallback face, and the log says so. Built for 0.1.0-beta.2, not
  released.)*
- 2.5: no length is checked beforehand. The system's refusal (Windows'
  ENAMETOOLONG, POSIX's E2BIG) is named: the export reads "This edit has too
  many pieces for Windows to export in one go. Export it in parts, using
  Mark in and Mark out.", and the log names the refusal instead of the
  command. The real fix, one input per media file, is still Round 9's.
  *(2026-12-21: Round 9 did not take it on. It is still not built.)*
- 2.6 and 2.14: `exportFileName` (`src/shared/render/exportShape.ts`) builds
  only the suggestion: the project's name held to the Windows filename rules
  (`/` and `\` become `-`, the illegal characters go, a reserved name gets
  `_`, an empty name is "Untitled"), the setting's suffix or the shape,
  `-range`, the container. The path the dialog returns is written as it is.
  `pathForPreset` and `withContainerExtension` are gone. A name typed with
  another extension keeps it and still holds the right container (`-f`).
- 2.9: the Preparing row shows "getting ready", "drawing the cards · n of N"
  or "drawing the captions · n of N"; with the strip closed, the header's
  bar shows it when no job is under way. File > Export cannot start a second
  preparation. The X stops after the card or picture under way. The
  session's own addition: an X pressed in the moment while main is queueing
  the export cancels that export too.
- 2.10: `exportFailure` (`src/shared/errorText.ts`) around the export
  queue's executor (`withExportFailure`, `src/main/queue.ts`) keeps a
  sentence that names a real cause (a file gone, locked, not on this
  computer, unreadable, a full disk, a part of the app missing, too many
  pieces); anything else, a raw ffmpeg line included, reads "The video
  engine could not finish this export. Try again. If it fails again, send a
  report with Help > Report a Problem.", with ffmpeg's last lines still in
  the log. Further: the spawn error's cause keeps only the system's code,
  never Node's `spawnargs`.
- 2.11: the closed header reads "marks only", only when the marks really cut
  the export, and not while the header's bar is shown. The session's
  wording: the builders' "only between the marks" needed 118 px where the
  header has 69 beside Export, and read "only betwee…"; "marks only" is 54.
- 2.12: kept small, and shown after the save dialog, not before: a clip
  moved or scaled by hand is not followed. The export still runs.
- 2.15: the File row and a saved setting's tooltip show the container the
  export will use.
- 2.17: docs only. Exports run one at a time (the export queue's
  concurrency is 1, `src/main/ipc.ts`); `docs/PRODUCT.md` now says so, and
  that a cancel, a failure or a quit leaves the file that was there, and a
  finished export replaces it.

**The session's own changes**, after the build run: the late X (2.9);
"marks only", and not while the bar is shown (2.11); a test for the plain
Export at the edit's own shape (the session's mutation showed no test
caught the bars note there); `queue.int`'s replace-cancel case waits for
the `.part` file instead of a fixed 700 ms; the non-Latin Steady case
asserts the build has vidstab instead of passing empty; the census rows for
`ExportStrip.tsx` point at their real lines.

**Known edges, left on purpose.** A `.part` file can be left beside an
export after a quit cut short, or when Windows will not delete it at that
moment; the app never sweeps your export folder. If both the chosen name
and the "(new)" name cannot be written, the export fails and its finished
`.part` stays. Two exports could in theory fall back to the same "(new)"
name; not guarded. In a folder where you may not create files but may
overwrite one, the export now fails safely (the old file untouched) where
it used to overwrite in place. A Preparing row's X leaves that export's
cards until the next export starts, or a week; so does a quit during a
preparation, which asks nothing (it is not work for Round 1's busy
question). The too-many-pieces sentence says "for Windows"; the Mac's limit
is about a megabyte. The export's own "missing its render settings" error
also reads the new failure sentence. 0.1.0-beta.1's `<clip>-export` cards
are not swept. A stop with the X is not instant. In development only, a
relative `FORGE_ASSETS_DIR` would resolve a transition mask against the
steady folder in an export with a Steady clip. A reviewer's note not acted
on: `removePreparation`'s own id check is redundant and no test holds it.
*(2026-12-17, later, for 2.4's follow-up: on a disk that keeps no short
names (Windows turns them on for the system drive by default; a profile moved
to another drive, or a machine where an administrator turned them off, has
none), burned-in captions under such an account still come out in a
fallback face, and main logs one line that says so. The wait for cmd.exe's
answer is at most five seconds, and a cancel in that moment is answered
when it ends. A look's copy stays in the temporaries folder until the
launch sweep takes it after a week, a failed export's too.)*

**Not checked.** Nothing run on Windows by the session (what Windows CI
showed is above and in `docs/BETA.md`'s block of 2026-12-17; three of its
four notes did not reach the run's annotations, which keep ten notices per
step); nothing on the
installed app; a quit during an export in real Electron; a file held open
by a real player or by Defender (CI holds it with a hidden PowerShell
process); what each save dialog does with a name typed without an
extension, or with another; hardware encoders other than the Mac's; a real
edit of about 400 cuts on Windows; the bars note against every way a clip
can be placed. *(2026-12-17, later: 2.4's follow-up was not run on a real
Windows account named in such letters, nor on the installed app. Windows
CI proved it on Windows. A run of the real app on the Mac with its data
folder under such a name checked the Mac side. The notes' helper that lost three of four lines
is gone: the readings now go out as three warnings, one a file.)*

**Your steps** are in `docs/CHECKLIST.md`, rows 11c to 11n, 29b to 29g and
35a to 35d, with a note in 11a.

## Round 3: undo and the keyboard

About 2.5 days. What the owner will notice: Dragging a slider is now one undo step, so Cmd+Z reaches real edits again. Space, S and the arrows keep working after touching a slider. Holding an arrow rolls the playhead. Cmd+Z in a text box undoes the typing. Title boxes and colour cards keep up with typing and dragging.
*(2026-12-17: built for 0.1.0-beta.2, not released. Space, S and the arrows are the editor's after a slider is clicked; a slider reached with Tab keeps them: see the record.)*

### 3.1 Each slider movement is its own undo step, so one drag wipes the undo history

- How bad: breaks or loses work. Size of the fix: half a day.
- What a person meets: You drag the Level, Size or a caption slider, or a colour well, from end to end. Every tiny step becomes an undo step. Undo holds only 100, so one or two drags push your cuts and moves out of reach.
- Where: Every slider: Trimmer, OUTPUT captions, colour card, clippings, Card ring, volume line points, Curve tray
- The fix: Open one undo step when a slider or point drag starts and close it on release, keyup or blur. Debounce the colour-card render and the clippings and Card ring rebakes.
- Where it was seen: Slider.tsx:30-60 onChange per input; store.ts:3637-3644 one entry per update outside begin/commit; store.ts:2459 HISTORY_LIMIT 100; no begin/commit in Inspector, SpeedPanel, Keyframes, VolumeEnvelope (67, 90), CurveEditor, OutputStrip:894-967, CarouselPanel:38-106; setPaper 5459-5472, setSolid 5969-5987.

### 3.2 Background redraws land as invisible undo steps

- How bad: gets in the way. Size of the fix: under an hour.
- What a person meets: After changing the shape or frame rate, adding a Card ring, or a depth bake, the first presses of Cmd+Z seem to do nothing. A redraw that lands after an undo also wipes Redo.
- Where: Shape buttons, OUTPUT > Frame rate, Card ring, depth bakes
- The fix: Land redraws and bake results without an undo entry, as followed-subject rebakes already do.
- Where it was seen: store.ts:4088-4271 rebakeGenerated repoints through update(); rebakeCarousel ~5760-5779; bakeParallax ~8273; compare rebakeFollowed's set() at 4309-4318.

### 3.3 Undo after One photo takes back a caption card's words, not the reel

- How bad: gets in the way. Size of the fix: under an hour.
- What a person meets: After Build from one photo, it takes about ten presses of Undo through half-made states to remove the build. Stop pressed while the beats are being read is only honoured later.
- Where: One photo
- The fix: Make the whole build one undo step, and check for Stop right after the beats are read.
- Where it was seen: store.ts buildOnePhotoReel ~5082-5182 (cards added by addTextClip, update and setText separately); update() 3637-3643.

### 3.4 Undoing a Pages change leaves the clipping run cut short

- How bad: minor. Size of the fix: under an hour.
- What a person meets: After raising Pages, one Undo puts back the old length but keeps the new page count, so the run stops partway.
- Where: Trimmer > Clippings > Pages
- The fix: Write the pages and the length in one step.
- Where it was seen: PaperPanel.tsx:37-43; store.ts:5459-5465 and setClipDuration.

### 3.5 After touching a slider or checkbox, Space, S and the arrow keys stop working

- How bad: gets in the way. Size of the fix: under an hour.
- What a person meets: You drag a slider, then press Space and nothing plays. The arrows move the slider (changing the clip) instead of the playhead, and S does not split, until you click the timeline.
- Where: Editor shortcuts after any slider, checkbox or select
- The fix: Give the shortcut handler its own ignore rule that skips only real text boxes, using the app's text-entry check.
- Where it was seen: tinykeys.mjs:52-55 ignores any input, select or textarea; App.tsx:486 no ignore option; Slider.tsx:41-48; Timeline.tsx:204, 221 preventDefault keeps the focus.

### 3.6 Holding an arrow key moves the playhead or a nudge only once

- How bad: gets in the way. Size of the fix: under an hour.
- What a person meets: Holding the right arrow moves one frame and stops. Holding Option+arrow moves a clip once. Every step needs its own press.
- Where: Arrows, Cmd/Ctrl+arrows, Option/Alt+arrows
- The fix: In the same ignore rule, let key repeats through for the arrow and nudge keys.
- Where it was seen: tinykeys.mjs:54 ignores event.repeat; App.tsx:492-495, 544-559.

### 3.7 In a text box, Cmd+Z undoes a timeline edit instead of the typing

- How bad: gets in the way. Size of the fix: under an hour.
- What a person meets: You make a typo in the link box or a brief and press Cmd+Z. The box does not change; a timeline edit is undone out of sight.
- Where: Every text box
- The fix: When a real text box has focus, use the system undo and redo for those menu items.
- Where it was seen: menu.ts:118-129; menu.ts:107-108; App.tsx:437.

### 3.8 Typing a capital Z in a text box can zoom the timeline

- How bad: gets in the way. Size of the fix: under an hour. Needs the running app to confirm.
- What a person meets: Typing 'Z' in a caption or brief may make the timeline jump to fit, and the letter may not appear.
- Where: View > Zoom to Fit while typing
- The fix: Drop the Shift+Z menu shortcut while a text box has focus, as was done for Delete.
- Where it was seen: menu.ts:291; menu.ts:154-162 (Delete's fix); App.tsx:448.

### 3.9 Cmd+V on the timeline probably pastes twice

- How bad: gets in the way. Size of the fix: under an hour. Needs the running app to confirm.
- What a person meets: One paste probably drops the copied clips twice, once at the playhead and again just after, and Copy says 'Copied' twice.
- Where: Timeline: Cmd/Ctrl+C, X, V
- The fix: Mark the copy, cut and paste keys as handled on the page (or leave them to the menu). Check one press on both machines.
- Where it was seen: App.tsx:527-529 no preventDefault (z, a and d have it); menu.ts:131-147 same accelerators; menu.ts:99-105.

### 3.10 Option+X (clear the marked range) does nothing on a Mac

- How bad: minor. Size of the fix: under an hour.
- What a person meets: The Shortcuts sheet lists Option+X, but on a Mac it does nothing.
- Where: Keyboard, macOS
- The fix: Bind the physical key (Alt+KeyX).
- Where it was seen: App.tsx:521; tinykeys.mjs:100-103; Shortcuts.tsx:29.

### 3.11 The colour card's Colour and Opacity snap back while you drag

- How bad: gets in the way. Size of the fix: under an hour. Needs the running app to confirm.
- What a person meets: Dragging the Opacity slider or the colour picker keeps jumping back to the old value until each redraw lands, and the preview can show an older colour.
- Where: Trimmer > Colour card
- The fix: Store the new value at once (inside one undo step) and redraw the picture afterwards from the latest value.
- Where it was seen: Inspector.tsx:680-696; store.ts:5969-5987 awaits the render before storing; titles.ts:225-238 one file per clip.

### 3.12 Typing in a title's text boxes loses letters and jumps the caret

- How bad: gets in the way. Size of the fix: under an hour.
- What a person meets: Letters typed in a Library title's text drop out and the caret jumps to the end, because each key waits for a full redraw. Each key is also its own undo step.
- Where: Trimmer > Title text
- The fix: Keep the text being typed in the box itself, store it as one undo step, and redraw after a short pause.
- Where it was seen: Inspector.tsx:803-808; store.ts:6041-6066; titles.ts:143.

### Round 3: the record (2026-12-17)

Commit `eff991d`, pushed to main 2026-12-17 (34 files: 24 changed, 10 new;
three new source files, `src/renderer/src/oneStep.ts`,
`src/renderer/src/shortcutKeys.ts` and `src/renderer/src/titleLine.ts`, and
seven new test files). Built for the next version, 0.1.0-beta.2: the public
0.1.0-beta.1 has none of it, and nothing is released. No on-screen words
changed; no new IPC channel, `menu:state` field, host or log line. Your
word: "go ahead with round 3 after this". Item by item, with where what was
built differs from "The fix":

- 3.1: a drag of any slider (the shared `Slider.tsx`), the Duration,
  transition Length and Keyframes ranges, the colour wells, the volume
  line's points, the colour curve, the Curve tray's points and a caption's
  move and resize in the Preview is ONE undo step. Not by holding a step
  open as the fix said: each control's writes go through the store's run,
  `inOneStep` (`store.ts`), under a key the control makes fresh on a press,
  on a key press that is not a repeat, and when the selected clip changes
  (`stepStarts` and `writeInStep`, `oneStep.ts`). Nothing is held open, so
  a lost release or a closed panel loses nothing, an edit elsewhere or an
  undo ends the step, and at a full history a run pushes out no more than
  its one step. The timeline's own drags keep `begin()`/`commit()`: a
  second `begin()` while a group is open changes nothing, only the opener
  commits, and Cmd/Ctrl+Z during a held drag makes the drag so far a step of
  its own. The colour card, Clippings and Card ring redraws, and the OUTPUT
  accent colour's, wait for the control to rest (150 ms) and draw from the
  latest value.
- 3.2: a redraw after a shape or frame-rate change, a Card ring's frames
  and a depth bake land through `landDrawing` (`store.ts`): no undo step, Redo
  kept, a run not ended, and only if the project, the canvas, the asset and
  (for text, colour cards and titles) the drawn spec are still the same.
  Adding a Card ring is one step, a Beat sync build with depth is one step,
  not one per photo, and a shape change is one Undo and one Redo. Further:
  after an undo or a redo, the colour cards and titles whose picture on
  disk may not match are drawn again (`redrawRestoredCards`), with a
  picture version never issued twice (`nextPictureVersion`).
- 3.3: the whole build is one undo step (`buildOnePhotoReel`, `store.ts`),
  and Stop is read right after the beats, so no depth bake starts after a
  Stop. A stopped or failed build is rolled back whole (the session's
  decision; before, it was left half built). A depth bake that already
  landed stays, as a cache. If you are holding a drag when the build is
  ready to write, it waits for the release, and the two are separate steps.
- 3.4: Pages and Each page change the clip's length in the same step
  (`setPaper`, through `withClipDuration`, setClipDuration's own clamp). Any
  other Clippings control leaves a trimmed length alone.
- 3.5: one rule, `shortcutIgnored` (`shortcutKeys.ts`), passed to tinykeys
  as its ignore; App records how the focus arrived (`focusArrival`,
  `App.tsx`), because `:focus-visible` was measured unable to tell. A text
  box, a select and an open input method keep their keys. A slider,
  checkbox, radio or colour well reached with Tab keeps them; one the
  pointer clicked gives Space, S, the arrows, Home, End, I, O and the rest
  to the editor, and the control does not also move or toggle
  (`runShortcut`). A select the pointer opened gives the focus back once a
  value is picked. The trade: after clicking a slider, the arrows move the
  playhead; to fine-tune a slider with keys, Tab to it.
- 3.6: only the left and right arrows repeat when held (the playhead,
  Cmd/Ctrl+arrow, the nudges). A held S splits once; a held Space toggles
  play once and cannot press the focused thing on release; a held Home or
  End on a clicked slider moves the playhead once and does not jump the
  slider. A held Cmd/Ctrl+Z, Tab or list key behaves as before. A held
  Option/Alt+arrow nudge is one undo step (`heldNudge`).
- 3.7: in a text box, Edit > Undo and Redo are the text's, as Electron's
  roles (`editSubmenu`, `src/main/menu.ts`); Redo is given Cmd/Ctrl+Shift+Z
  itself (the role's own key on Windows is Ctrl+Y), meant so that
  Ctrl+Shift+Z works on Windows too; not tried on Windows. Outside a
  text box they are the project's, as before. The presses that hold the
  pointer (the timeline's ruler, clips and playhead; a caption, transform or
  mask in the Preview; a crop; a fade handle; the volume line; the colour
  curve; the Curve tray; the MusicRange and Waveform handles) give a
  focused text box's focus up first (`releaseFieldFocus`,
  `releaseFocusedField`), so typing, then a drag, then Cmd/Ctrl+Z undoes
  the drag. A box that saves its words on blur saves them.
- 3.8: in a text box View > Zoom to Fit has no key (`viewSubmenu`,
  `menu.ts`), so a capital Z is a letter. Further, the session's decision:
  Edit > Duplicate has no key there either, so Cmd/Ctrl+D while typing
  duplicates no clip. Both items keep their click. Still not confirmed in
  the running app.
- 3.9: Cmd/Ctrl+C, X, V and the forward Delete cancel the key's default on
  the page (`App.tsx`), as Z, A and D already did. In a text box nothing
  changed. Whether one press really pasted twice before was not measured.
- 3.10: bound by the key's place, `Alt+KeyX` (`App.tsx`). The Shortcuts
  sheet is unchanged.
- 3.11: the Colour well and the Opacity slider write the store at once,
  inside the control's step (`setSolid`, `store.ts`), so nothing snaps back.
  The picture is drawn once the control rests, one draw per card at a time
  (`drawCard`), from the latest colour, with no undo step. A change that
  changes nothing writes nothing. Pasting or duplicating a colour card is
  one step (it was two).
- 3.12: each line box keeps its own draft (`titleLineStep`, `titleLine.ts`;
  `TitleLine` in `Inspector.tsx`). It writes on each key, never inside an
  input method's composition (once when it ends), and takes the store's
  words only on an undo, a redo or a change made elsewhere. So the caret
  stays and no letter is lost. A run of typing in one line is one undo step
  (`setTitleText`); the picture is drawn once typing rests.

Also built: a pasted caption is one undo step (it was two). A Waveform
handle drag with no clip selected no longer leaves the undo group open for
good. A second press during a held drag (a second finger or a pen on the
Surface) no longer does either. A link download that finishes during a held
drag lands after the release, as its own step.

**The session's decisions.** Only the left and right arrows repeat; a held
Cmd/Ctrl+Z, Tab and list keys are as before; a held Space has its default
cancelled. A held nudge is one undo step. Cmd/Ctrl+D in a text box no
longer duplicates clips. A select keeps its keys however it was focused (on
Windows its open list is steered by key events); one the pointer focused
gives the focus back once its value changes. After an undo or redo only
colour cards and titles are drawn again (their picture is one file per
clip, overwritten in place); the other drawn kinds are drawn from their
spec in the preview and again on export. A stopped or failed One photo
build is rolled back whole.

**How it was built and checked.** A read-only plan run of five Opus agents
(four readers, a critic who found 13 holes in the first plan). Before the
build the session measured in the harness page, with a real pointer and
keys: a clicked checkbox has `:focus-visible` false, and true already on the
next key press, so the app keeps its own record of how the focus came; with
a clicked checkbox or slider focused, the arrows and Space went to the
control and nothing played; with the cursor in the URL box, a click on the
ruler or a clip left the focus in the box (a click on an empty lane did
not); `preventDefault()` on keydown stops Space toggling a checkbox. Then a
build run of nine Opus agents: three builders one after another, four
reviewers, a mutation checker and a fixer, who handled 30 points (13 fixed,
2 judged not real with the reason, 15 left as notes). The session's own
checks, on the tree that became `eff991d`: typecheck exit 0; the round's 12
test files, 162 tests, exit 0; 102 planted bugs of its own, each anchor's
matches counted first and the files restored and checksummed after. The
first pass planted 94: 89 caught, 5 missed. Four of the five got a test and
are now caught (a redo that redraws nothing; a pasted caption costing two
steps; a One photo build going on after Stop was pressed while it waited on
a held drag; the Clippings panel retiming in a second call). The fifth is
defensive code with no visible effect today (a landing's second wait when
another group opened in the same release; each of its three callers checks
again itself). The second pass planted 8 for the session's own three
fixes: all caught. The full suite, nothing else running: exit 0; 542 files
passed, 6 skipped; 8,663 tests passed, 69 skipped; 444 s. `npm run build`
exit 0. In the harness page, with a real pointer and keys: a slider drag is
one undo step; after a clicked slider Space plays, S splits, the right
arrow and End move the playhead and the slider does not move; a slider
reached with Tab keeps its keys; Option+X clears the marks; a title line
typed and edited mid-line keeps every letter and its caret; a click on the
ruler takes the focus out of a text box and Cmd+Z is then the project's;
the colour card's Opacity drag is one step with no snap back. CI for
`eff991d` (run 50125498031): `macos-15` green; `windows-latest` red on two
cases of one new test, `tests/renderer/undoGroupCallers.test.ts`, which
named source files with the backslashes Windows joins paths with and
looked for them with forward slashes. The test's fault, not the app's:
fixed in `36ae75e` (that test only), and its run (50131017471) is green on
both runners.

**The session's own three fixes**, on top of the build run. (1) A colour
card or title that comes back (a delete undone, a paste redone) is drawn
again too; the build redrew only cards whose spec had changed. (2) A
control reached with Tab and then pressed with the pointer becomes the
pointer's (no new focus event follows such a press, so the press itself is
read). (3) The same control focused again with nothing focused in between
(the window coming back from another app) keeps its record. (3) was not
measured in a real window switch.

**Known edges, left on purpose.** After clicking a slider, the arrow keys
move the playhead, not the slider: Tab to it to fine-tune with keys. In a
text box Cmd/Ctrl+Z is now the box's, so after typing a number and pressing
Enter with the cursor still in the box, Cmd/Ctrl+Z undoes the typing, not
the edit: click anywhere on the timeline first. On the Mac, with the colour
panel left open, two picks are one undo step today. A select picked with
the pointer but changed with keys loses the focus after the first change,
and a select clicked and closed without a change keeps the keys. If
Electron fires menu keys on a key's repeats, a held Cmd/Ctrl+Z still steps
back through the history, and a held Cmd/Ctrl+V or Cmd/Ctrl+D may repeat
(not measured). A background result that lands during a timeline drag held
open by `begin()` is not written into that group's snapshot (as before the
round). One photo's group stays safe only while nothing it waits on gives
the page a turn; the code comment says so. Not held by a test of its own:
the TitleLine box's wiring to its events (the pure step is), the
MusicRange and Waveform groups closed on unmount, a track landing that
waits on a drag when the same file is reopened, and each of the Trimmer's
colour wells and raw ranges (held by a source guard, `oneStepSites`, and
the shared Slider's test). The fixer left a tighter `oneStepSites` census
unbuilt.

**Not checked by the session** (you then tried some of it on the Mac, see
"What you tried yourself" below). Nothing in real Electron: the Edit
menu's Undo and Redo by role in a text box; a capital Z and Cmd/Ctrl+D in
a text box; whether a page's `preventDefault` stops the menu's own key,
which 3.9 rests on, so "one Cmd/Ctrl+V, one paste" is still unproven on
Windows; Ctrl+Y and Ctrl+Shift+Z on Windows. No real held key (the browser
tool sends separate presses): a held arrow, a held Space, a held nudge;
the unit tests drive tinykeys' own handler with repeat events. An input method's composition in
a title line (Hindi, Telugu). The Mac colour panel left open across two
picks. A select's open list on Windows. One photo's build with a real song.
Two fingers, or a pen and a finger, on the Surface. Nothing on Windows by
hand, and not the installed app on either machine. Nor, by anyone:
Cmd/Ctrl+Z during a held timeline drag; a download landing during a held
drag; a clicked checkbox or a select picked with the mouse, then Space; a
held S or a held End; Redo in a text box; Alt+X on Windows; pasting a
colour card; the accent colour's single redraw.

**What you tried yourself.** After your words "ill do the real clicks just
open it and tell me if that passes the test ? your call", the session
opened the development app for you on the Mac (your Terminal,
`npm run dev`, the tree at `eff991d`; not the installed app) with six
things to try: Cmd+Z in the link box takes back only the typing; a capital
Z there types a Z and the zoom stays; Cmd+D there duplicates nothing; a
clip copied, then one Cmd+V, gives one copy; a held right arrow keeps the
playhead moving, and a held Option+right arrow slides a clip that one Cmd+Z
puts back whole; a slider dragged goes back with one Cmd+Z, and Space plays
after a slider is clicked. Your words: "all six worked fine". So on the
Mac, in the development app, the menu's side of 3.7, 3.8 and 3.9 and a
real held key have now been seen by a person. Windows by hand and the
installed app on either machine are still to do.

**Only a person can check**: your steps are in `docs/CHECKLIST.md`, rows
24b to 24r, 29h to 29l, and 35e and 35f.

**Found, not built** (siblings, not faults of the round):

- The Clippings panel's text boxes still take an undo step per key, and its
  keyword box's caret is left as it was; Cmd/Ctrl+Z inside that box will likely
  do nothing, because the box rewrites its own value. *(2026-12-22: the
  undo steps and the caret are built, Round 10's 10.22, `0d60f11`.)*
- A pasted title points at its source's picture file until something draws
  it again (`placeCopies` has no title branch).
- `placeLibraryAsset` still makes two undo steps. *(2026-12-22: one now,
  Round 10's 10.12, `0d60f11`.)*
- I and O on a non-Latin keyboard layout.
- An em dash in the title note in the Trimmer (`Inspector.tsx`; on-screen
  words, and the round changes none).
- An undo across a shape change leaves Card ring, Clippings and moment
  picture files in the new shape; only colour cards and titles are drawn
  again, and the export draws all of them again.
- A save or a close inside a colour card's or title's rest and draw leaves
  its picture on disk behind its spec until the next edit; the export is
  right. *(2026-12-22: closed at the next open, Round 10's 10.8,
  `0d60f11`.)*
- The rest timers of the redraws are not cleared when another project is
  opened; what they draw is that project's own spec.
- Background results with no spec to check (a transcript, the Director's
  graphics) still join a held drag's undo step, as before the round.
- On a select, the menu's Delete and Shift+Z still fire (before the round
  too).
- After a stopped or failed One photo build, the selection can stay on a
  card that no longer exists, as after any undo of a build.
- `rebakePaper` still bakes 20 seconds of frames, while the shape-change
  redraw bakes the clip's own length.
- `collapsesIntoBurst` (`src/shared/edit/coalesce.ts`) is no longer called
  by the store; it and its tests are kept, for the session to decide.
- `tests/sidecarClient.test.ts`, "idle() waits for the work in flight",
  failed once in a loaded full run and passes alone (a 350 ms wall-clock
  wait).

## Round 4: the timeline does what you drag

About 3.5 days. What the owner will notice: A photo can be held as long as you like. Ripple delete and trims no longer pile clips on top of each other. Slow drags move smoothly, and short clips can be picked up. Copies of colour cards and titles keep their own look. The preview and the export agree on opacity keys and ramped sound.
*(2026-12-18: built for 0.1.0-beta.2, not released. A transition put on by hand moves nothing when the clip before can play longer, and Mute wins over a volume line: both are the session's choices, see the record.)*

### 4.1 A photo cannot be dragged past 5 seconds, and the Duration slider stops at 15

- How bad: breaks or loses work. Size of the fix: under an hour.
- What a person meets: A dropped photo is 5 s, and dragging its edge outwards stops there. A longer photo snaps back to 5 s the moment its edge is touched. The Duration slider goes only to 15 s, and touching it on a 40 s clip cuts the clip to 15 s.
- Where: Timeline trim handles on photos, text and cards; Trimmer > Duration
- The fix: Give photos and self-drawn clips no length ceiling when trimming, and let a photo's start move earlier. Set the slider's top to at least the clip's own length. Add a test that extends a photo past 5 s.
- Where it was seen: store.ts:3950-3961; timeline.ts:1487, 1508-1526; main/assets.ts:8, 19; Inspector.tsx:139-146 (max 15 s); setClipDuration store.ts:7018-7032.

### 4.2 Ripple delete stacks a later clip on top of a transition

- How bad: breaks or loses work. Size of the fix: under an hour.
- What a person meets: On a track with a transition, ripple-deleting an earlier clip leaves a gap and slides the clip after the transition on top of it. The picture and sound now overlap.
- Where: Timeline, Shift+Delete or right-click > Ripple delete
- The fix: Treat clips joined by a transition as part of the sequence and move them together; leave only true stacks in place.
- Where it was seen: recipes.ts:128-161 (any same-track overlap is a 'layer' and stays).

### 4.3 A copied or split colour card, title or clipping shows or exports the wrong picture

- How bad: gets in the way. Size of the fix: half a day.
- What a person meets: A copied colour card set to red still shows the original colour. After a split, changing one half makes the export show whichever half was drawn last on both. Split clippings share one run.
- Where: Duplicate, copy-paste and split on colour cards, titles, text and clippings
- The fix: Point a card at its own new picture after each redraw. Draw titles for copies. Give the right half of a split its own media record.
- Where it was seen: recipes.ts:298-305; store.ts:5969-5989, 8003-8009, 3985-3990; Preview.tsx:1238-1252; exportBake.ts:150-232.

### 4.4 Edge trims, Duration and nudges silently overlap the next clip

- How bad: gets in the way. Size of the fix: half a day.
- What a person meets: Dragging an edge past the next clip, raising Duration or nudging into a neighbour is not stopped. The clips overlap, with an unwanted sound blend and one covering the other.
- Where: Timeline trims and nudges, Trimmer > Duration and waveform handles, group drags
- The fix: Stop trims, Duration, the waveform's out handle, nudges and group moves at the neighbour's edge.
- Where it was seen: store.ts:3933-3964, 7018-7032, 7142-7157; recipes.ts:80-99, 146-155.

### 4.5 Slow, careful clip drags and trims jump in big steps

- How bad: gets in the way. Size of the fix: under an hour. Needs the running app to confirm.
- What a person meets: Dragging a clip slowly makes it stick, then jump about 12 frames. It cannot be placed between those steps.
- Where: Timeline, dragging clips and edges
- The fix: Leave the dragged clip out of the snap targets during a drag.
- Where it was seen: Timeline.tsx:39, 41-47, 174-190, 276; store.ts:2567.

### 4.6 Short clips can only be trimmed, not moved, at the normal zoom

- How bad: gets in the way. Size of the fix: under an hour.
- What a person meets: A half-second photo is almost all trim handle, so pressing it trims instead of moving it. You must zoom in first.
- Where: Timeline, clips under about 1 second
- The fix: Shrink the handles on narrow clips and hide them below about 16 pixels.
- Where it was seen: Timeline.tsx:986, 1067-1080; store.ts:2567.

### 4.7 The Trimmer's waveform handles are wrong on a sped-up or slowed clip

- How bad: gets in the way. Size of the fix: under an hour.
- What a person meets: At 2x the kept region is drawn half as long. Dragging a handle doubles the clip's length on the timeline, so it runs over what follows.
- Where: Trimmer waveform, clips not at 1x
- The fix: Draw and set the range with the clip's speed taken into account.
- Where it was seen: Waveform.tsx:173, 209-210, 225-229; store.ts:7142-7157.

### 4.8 Changing the shape, or re-clicking the current one, throws away hand reframes

- How bad: gets in the way. Size of the fix: under an hour.
- What a person meets: After reframing ten shots, clicking the shape button that is already lit snaps them all back to centre without a word.
- Where: Canvas bar shape buttons and the 'Switch to' chip
- The fix: Do nothing when the shape is unchanged.
- Where it was seen: store.ts:4034-4073 no same-shape check, solveCrop at 4068; CanvasBar.tsx:152.

### 4.9 With opacity keys, the export ignores the Opacity slider while the preview uses it

- How bad: gets in the way. Size of the fix: under an hour.
- What a person meets: Opacity set to 50% plus a key at 100% shows 50% in the preview and 100% in the export.
- Where: Trimmer > Opacity with Keys > Opacity
- The fix: Use one rule in both: multiply the slider into the keys in the export.
- Where it was seen: Preview.tsx:1148-1152, 1621; plan.ts:707-741.

### 4.10 A speed-ramped clip plays its sound in the preview but is silent in the export

- How bad: gets in the way. Size of the fix: under an hour.
- What a person meets: A ramped clip with talking plays in the preview, but the exported file has no sound for it, and nothing says so.
- Where: Speed ramp, then EXPORT
- The fix: Silence ramped clips in the preview too, and say in the speed panel that a ramp has no sound.
- Where it was seen: plan.ts:2267-2268; Preview.tsx:864-883, 964-981.

### 4.11 A transition added by hand moves only its own track, leaving titles and music behind

- How bad: gets in the way. Size of the fix: half a day.
- What a person meets: Adding a dissolve pulls every later clip on that track earlier, but titles, captions and music on other tracks stay put, so the rest drifts off the beat. Each step of the Length slider moves it again.
- Where: Trimmer > Transition in
- The fix: Use the non-shifting transition for hand edits when the clip has spare footage, or at least say the other tracks do not move.
- Where it was seen: store.ts:7162-7168; anchorTransition only in automations (store.ts:5008, 5155); Inspector.tsx:946-953, 962-964.

### 4.12 With several clips selected, the Trimmer changes one and does not say so

- How bad: gets in the way. Size of the fix: under an hour.
- What a person meets: With twelve clips selected, a Look applies to one. Right-click Speed, Voice and Look act on one while Cut and Delete act on all. The transport's bin removes one while Delete removes all.
- Where: Trimmer, right-click menu, transport bin
- The fix: Show 'N clips selected, changes apply to <name>' in the dock, and make the bin delete the whole selection.
- Where it was seen: Inspector.tsx:91; TrimmerDock.tsx:40-42; ClipMenu.tsx:105-201; Transport.tsx:125.

### 4.13 Mute says 'Muted' but the clip is still heard when it has a volume line

- How bad: minor. Size of the fix: under an hour.
- What a person meets: With a point on the volume line, Mute lights up but the clip still plays at the line's level.
- Where: Trimmer > Sound > Mute
- The fix: Disable Mute while a volume line exists, or make mute win.
- Where it was seen: Inspector.tsx:260-270, 293-296; audibility.ts:172-180; plan.ts:2151.

### 4.14 Pressing Play at the end of the edit does nothing

- How bad: minor. Size of the fix: under an hour.
- What a person meets: After playback ends, Space does nothing until you press Home.
- Where: Space / Play
- The fix: When at the end (or past the out mark), jump to the start (or the in mark) and play.
- Where it was seen: clock.ts:103; store.ts:7576; Preview.tsx:2018-2034.

### 4.15 'Split here' splits at the playhead, not where you right-clicked

- How bad: minor. Size of the fix: under an hour.
- What a person meets: You right-click where you want the cut; it lands at the playhead, or a message tells you to move the playhead.
- Where: Clip right-click menu
- The fix: Move the playhead to the clicked spot first, or rename it 'Split at playhead'.
- Where it was seen: ClipMenu.tsx:186; Timeline.tsx:987-996; store.ts:3966-3980.

### 4.16 Clicking a filter tag in Transition in applies a wipe and shifts the timeline

- How bad: minor. Size of the fix: under an hour.
- What a person meets: A tag chip meant to narrow the list applies the first wipe with that tag and moves the rest of the track.
- Where: Trimmer > Transition in, tag chips
- The fix: Make the chip only filter.
- Where it was seen: Inspector.tsx:902-907.

### 4.17 A project saved from the first session still reads 'Untitled'

- How bad: minor. Size of the fix: under an hour.
- What a person meets: After Save As 'Priya wedding', the header, export names and recovery bar still say 'Untitled', and there is no rename.
- Where: Header, export names, recovery bar
- The fix: When an Untitled project is saved to a new file, take the file's name.
- Where it was seen: App.tsx:127, 343-354; store.ts:8465; ExportStrip.tsx:146; ipc.ts:1798.

### Round 4: the record (2026-12-18)

Commit `f6a44ed`, pushed to main 2026-12-18 (52 files: 25 source files,
one of them new, `src/shared/edit/snap.ts`; 27 test files, 11 of them
new). Built for the next version, 0.1.0-beta.2: the public 0.1.0-beta.1
has none of it, and nothing is released. No new IPC channel, no new
request to the network, no new link, no new log line. Your words: "go
ahead with round 4 after this" (2026-12-17, after trying Round 3). During
the build you said "hey can you hold the work will continue in a bit?",
and the session stopped it at once. Later you said "hey hi how are you lets
continue now, sry was little late", and the same run was resumed from
its saved parts. At night: "can you hold thaat for tom ill sleep sry". And
on 2026-12-18 "good morning  im back, continue with round 4". You have not
tried anything of this round yourself: nothing of it has been tried on the
installed app or on Windows by a person.

Item by item:

- 4.1: a photo, and every clip that draws itself (its asset is a picture:
  text, a colour card, a title, clippings, a Card ring, a moment, a
  graphic), trims past its asset's length at the tail, and at the head down
  to the timeline's frame 0, with its in-point left alone (`trimClipStart`
  and `trimClipEnd` in `store.ts`, `trimStart(clip, newStart, still)` in
  `src/shared/timeline.ts`). The Duration slider's top is the larger of
  15 s and the clip's own length (`Inspector.tsx`). A video or a sound
  still stops at its footage. An imported GIF is a still from import, and a
  run of drawn frames holds its last frame, so nothing runs out.
- 4.2: ripple delete (`rippleDelete`, `src/shared/edit/recipes.ts`) moves
  a transition pair with the sequence, one shift per hole. A clip whose
  transition is left with nothing to blend from becomes a cut, and only a
  true stack stays put. The hole's lead is the frames the pair really
  shared (the session's own edit, below), so the clips after meet a tail
  trimmed in by hand.
- 4.3: the right half of a split clip that draws itself gets an asset
  record of its own in the same undo step (`ownAssetFor` in `recipes.ts`,
  `splitAt` in `store.ts`), and a colour card's or a title's right half is
  drawn under its own id. A pasted or duplicated title is drawn too. The
  export's copy gives each drawn clip its own asset when several share one
  record (`bakeForExport`, `src/shared/render/exportBake.ts`). In an OLD
  project whose split card's halves still share a record, redrawing one
  half now gives that half a record of its own (`drawCardNow`, `store.ts`),
  so the preview agrees with the export.
- 4.4: a hand edit stops at the neighbouring clip on its track
  (`roomAround`, `src/shared/timeline.ts`): both trims, the Duration
  slider, the waveform's handles, a nudge and a group move. An overlap that
  already exists never blocks. A blocked edit writes no undo step. The
  single-clip drag keeps its own rule: it finds a free slot. Not clamped:
  Pages on clippings (`setPaper`'s retime), and the automations.
- 4.5: during a drag the dragged clips, and a dragged graphic's own
  sounds, are not snap targets (`snapTargets`, `src/shared/edit/snap.ts`).
  The playhead, frame 0 and other clips' edges still are; the in and out
  marks are not.
- 4.6: a trim handle is 8 px, but never more than a quarter of the clip's
  width, and there is none under 2 px (`trimHandlePx`, `snap.ts`). A very
  short clip moves when pressed, and zooming in brings its handles back.
- 4.7: the Trimmer's waveform and Beat sync's music range read and write
  the footage the clip plays at its speed or ramp (`sourceFramesFor`, and
  `durationForSource` in `src/shared/render/speed.ts`), not its timeline
  length. The fixer's correction: the in handle holds the range's end from
  the press, so the out point no longer slides at 2x. At 1x nothing
  changes.
- 4.8: the lit shape pressed again does nothing: no undo step, no unsaved
  mark, no reframe solved again (`setAspect`'s guard, `store.ts`: the
  shape AND the project's size already match). Hand reframes are still
  lost on a real change of shape.
- 4.9: the EXPORT multiplies the Opacity slider into keyed opacity
  (`opacityFilter`, `src/shared/render/plan.ts`), as the preview draws it.
  At 100% the filter text is what it was. Rendered with the Mac's bundled
  ffmpeg in `tests/integration/opacityMute.int.test.ts`. So an existing
  project's keyed clip below 100% now exports as its preview shows it, not
  at full. A graphic is one such clip: its exit fade is opacity keys.
- 4.10: a ramped clip is silent in the preview as it is in the file
  (`playsOwnSound`, `src/shared/render/audibility.ts`, asked by both), and
  the speed panel says so, on a ramped clip only (`SpeedPanel.tsx`).
- 4.11: a transition put on by hand (`handTransition`,
  `clearHandTransition`, `canAnchor` and `tailRoom` in `recipes.ts`): where
  the clip before can play longer (a photo, a colour card, a title, plain
  words, a held frame; footage with frames left in its file; never a ramp
  or a run of drawn frames) it takes its overlap from that clip's tail, and
  nothing on any track moves. Such a transition is marked
  `transitionIn.anchored`; its Length stops where the footage does, and Cut
  gives the frames back. Otherwise it closes the track up as before. An
  unmarked transition (an automation's, an older project's, a rippled one)
  behaves as it always did. Dropping a transition from the Library onto a
  clip goes the same way.
- 4.12: with several clips selected, one line at the top of the Trimmer
  dock's scroller says how many and which one the Trimmer changes
  (`TrimmerDock.tsx`), and the transport's bin removes the whole selection
  as the Delete key does (`Transport.tsx`). With ONE clip selected the bin
  now also does what Delete does, so a graphic's own sounds go with it.
- 4.13: Mute is a flag that wins (`Clip.muted`, `toggleClipMute` in
  `store.ts`, `clipMuted` and `clipLevelAt` in `audibility.ts`): over the
  fader and a drawn volume line, in the preview and the export. Moving the
  fader above 0 clears it. Unmuting a clip that is at 0 with no line sets
  it to 1, as before. `detachAudio` carries the flag to the lifted sound.
- 4.14: Space and the transport's Play button at the end start again from
  the in mark, or from the start (`playFrom` in
  `src/shared/render/clock.ts`, the store's `togglePlay`). Anywhere else
  Play starts where the playhead is.
- 4.15: "Split here" in the clip menu splits the clicked clip at the frame
  under the pointer (`splitAt` in `store.ts`, `splitFrameAt` in
  `snap.ts`), whatever else is selected; the playhead does not move. S and
  the scissors are unchanged. It is not offered on a clip under two frames.
- 4.16: a tag chip in Transition in only narrows the list; it applies
  nothing and writes no undo step. With a tag on, the list appears; its
  first choice is a disabled "Pick one" when what is applied is not in the
  narrowed list (`Inspector.tsx`).
- 4.17: a project left at the default name takes the file's name when
  saved (`nameAfterSave`, `src/shared/project/newProject.ts`), in the file
  (main's `project:save`) and on screen (`markSaved`, `store.ts`). Undo and
  redo keep the current name. A name chosen in New Project is kept. (There
  is no control that renames a project, so nothing else is lost by undo
  keeping the name.)

**The on-screen words**, exactly:

- the speed panel, on a ramped clip only: "This clip has a speed ramp, so
  it plays without its own sound."
- Transition in, where the clip before can play longer: "The clip before
  plays a little longer, so nothing else moves."
- Transition in, otherwise: "This clip and the clips after it on this
  track move earlier to overlap the clip before." (The session reworded
  it, below.)
- These two replace "A transition consumes time from both clips rather
  than adding any, so the timeline shortens."
- the Trimmer dock, two or more clips selected: "<count> clips selected.
  Changes here apply to <name> only."
- the transport bin's tip, two or more selected: "Remove the <count>
  selected clips (Delete)"
- the transition list's disabled first choice, when a tag is on and the
  applied transition is not in the narrowed list: "Pick one"

**The project file.** Two optional fields are new, both through the
sanitizer's whitelist (`src/shared/project/sanitize.ts`): `Clip.muted` and
`transitionIn.anchored`. A project without them loads and behaves as
before. The public 0.1.0-beta.1, opening a project saved with them, drops
them (its sanitizer does not know them): there a muted clip plays at its
fader or its line, and an anchored transition's Cut shifts the track as
an unmarked one does.

**The session's decisions.** Two were put to you in plain words on
2026-12-17, with "say if you want either the other way", and you did not
answer on them, so they stand as the session's, built as described:
**Mute wins** (over the fader and a volume line, 4.13), and **a transition
added by hand no longer shifts the track** where the clip before can play
longer (4.11).

Other rules, as built:

- The stop at a neighbour (4.4) never blocks an overlap that already
  exists, and writes no undo step when blocked. The single-clip drag's own
  free-slot rule, Pages and the automations are left as they were.
- The bin does what Delete does, also with one clip (4.12).
- Undo and redo keep the current name (4.17).
- "Split here" is not offered on a clip under two frames (4.15).
- The in and out marks stay out of the snap targets, as before (4.5).

**How it was built and checked.** A read-only plan run first (workflow
`wf_649f2d8a-9c5`, five Opus agents: four readers and a critic). All 17
items were confirmed against the code (4.3 and 4.13 "partly"); the critic
found ten holes in the first designs, which the session folded into the
build's decisions. Then the build (workflow `wf_21dee5d4-ec6`, ten Opus
agents): five builders one after another, three read-only reviewers, one
reviewer who planted bugs, one fixer; stopped once on your word and
resumed from the saved run. Each builder's full suite exited 0 (8,699;
8,726; 8,754; 8,794; 8,824 tests in turn). The three reviewers raised 19
points. Two of them were real faults, and the fixer fixed both, with a
test each: the waveform's in handle sliding the out point at a speed other than 1x,
and an old project's split card showing one picture in the preview and
another in the export after a recolour. The reviewer's planted bugs: 91,
each anchor counted (each matched once), 88 caught. Not caught: one real
gap (Pages cut short by a neighbour would have passed; the fixer added the
test), and two that change nothing that can be seen (the export's
picture-sound site, covered by a second check; ripple delete's floor at
frame 0, which looks unreachable). The fixer's suite: exit 0, 553 files,
8,829 tests; typecheck 0.

The session's own checks, 2026-12-18: it read the whole source diff and
found nothing lost or corrupted. Typecheck exit 0; `npm run build` exit 0.
71 planted bugs of its own, ALL caught (the same 34 test files pass with
nothing planted: 671 tests); every file restored, checksums equal. The
full suite, nothing else running: exit 0; 553 files passed, 6 skipped;
8,830 tests passed, 69 skipped; 225.68 s. In the harness page: the census
missing none, 1,355 strings checked, 13 skipped; the overlap check, 130
states at 1100x680, 1440x900 and 1920x1080, nothing overlapping, covered,
cut off or sideways; the reworded sentence fits its dock in a 1019-wide
window. With a real pointer and keys there, these all passed: a hand
transition, its Length and its Cut; a photo dragged past 5 s; the stop at a
neighbour; Split here with two clips selected; the bin on two clips; a
blocked nudge; Play at the end; a slow drag; Mute on a clip with a volume
line. CI for `f6a44ed` (run 50326476434): green on `windows-latest` and on
`macos-15`, at the first attempt. Both run the full suite, so Windows' 2018
ffmpeg has now rendered the opacity multiply too
(`tests/integration/opacityMute.int.test.ts`).

**The session's own two edits**, on top of the build. (1) Ripple delete's
lead is the frames the pair really shared, not the transition's length,
so the clips after meet a tail trimmed in by hand (a test in
`tests/editRecipes.test.ts`). (2) The closing-up sentence was reworded:
the built one began "The clip before cannot play any longer", which was
false on an automation's transition. It also put the six new census rows'
line numbers right.

**Known edges, left on purpose.**

- A tag chosen on one clip stays chosen when the next clip is selected,
  so the narrowed list and "Pick one" can show on a clip with no
  transition.
- On an automation's transition (Beat sync, the Director, Best clips) Cut
  and Length still shift the track, as before: those transitions carry no
  mark.
- An overlap that already exists can be grown across its partner by hand
  (a transition pair's first clip trimmed across the second), up to the
  next clip clear of it.
- A group drag stops at a clip in its way; it does not hop over it.
- A Card ring butted against a neighbour: its Spin slider can leave the
  clip shorter than one full turn, and nothing says so.
- A short clip with no handles (under 8 px wide) can be moved but not
  trimmed until you zoom in.
- The fade grips on narrow sound clips are as they were.
- Before any transition exists, the sentence is chosen at the longest
  default length; when the clip before has footage for a short transition
  only, it can say the track closes up where a short one would not.
- The ramp sentence also shows on a ramped clip whose sound was detached;
  that detached sound still plays, out of step with the ramped picture
  (old).
- `togglePlay` holds the end at the last frame; with an out mark past the
  last frame, a press at the last frame restarts.
- With a missing asset name the dock's line reads "apply to  only." (the
  header's own fallback).
- An edit made while the Save dialog is open is marked saved (old).
  *(2026-12-22: built, Round 10's 10.2, `0d60f11`.)*
- The Director's own "quiet before" reading does not see a hand-muted clip
  as quiet.

**Not checked by the session.** Nothing in real Electron, on the
installed app, or on Windows by hand. Sound by ear or by meter (a muted
clip, a ramped clip in the preview): the rule and its call sites are
tested, the sound was not heard. A real held key against a neighbour; the
waveform's handles at a speed with a real pointer; snapping to a
neighbour's edge with a real pointer; short clips' handles at several
zooms. The real Save dialog (main's `project:save` is held by a source pin
only). An export of a split colour card's two halves read as pixels (the
export's copy and its plan are tested). An anchored hand transition whose
clip before is a colour card, a title or plain words, rendered. (Windows'
2018 ffmpeg rendering the opacity multiply was open until CI's run for
`f6a44ed`, which passed there: see the CI line above.)

**Only a person can check**: your steps are in `docs/CHECKLIST.md`, rows
11o, 15e to 15i, 16a to 16s, 17a to 17f, 19h and 19i, 24s to 24u, 29m to
29o, and 32a and 32b.

**Found, not built** (siblings for a later round):

- Ripple delete leaves a graphic's own sounds behind, where plain Delete
  takes them. *(2026-12-22: built, Round 10's 10.3, `0d60f11`.)*
- Ripple delete next to a same-track sticker over a pair's second half can
  still leave an overlap (old).
- A ramped clip's tail trim is sized at speed 1, so a fast ramp can be
  trimmed past its footage (old).
- The Duration slider on a graphic does not move its beats. *(2026-12-22:
  it takes the edge drag's path now, Round 10's 10.4, `0d60f11`.)*
- A lone rotation key, and a lone opacity key: the export ignores a single
  key, the preview applies it. *(2026-12-22: the export applies it too, and
  a lone zoom key, Round 10's 10.20, `0d60f11`.)*
- Hand reframes are lost on a REAL change of shape (keeping them would be
  a feature).
- The clip menu's Speed, Voice and Look act on the right-clicked clip
  only, with several selected.
- The census fixture's line numbers for older rows have drifted (no test
  reads them).

## Round 5: captions and text match the export

About 3.5 days. What the owner will notice: The default Pop captions export at the size the preview shows. Fonts work right after the library install, without a restart. Captions stay in sync on sped-up clips. Library titles sit at the top or bottom of a tall frame. + Colour no longer blacks out the picture.
*(2026-12-18: built for 0.1.0-beta.2, not released. + Colour after + Text puts the card under the words, but the card is still solid black, so it still hides the picture under it: the session's choice, see the record. Library titles move to their edge only when placed from now on.)*

### 5.1 Caption fonts stay in a fallback face after the asset library is installed, until a restart

- How bad: breaks or loses work. Size of the fix: under an hour.
- What a person meets: On a fresh install the captions draw in a system face. After you install the library, they still do, and the note that explained it disappears. Fonts asked for earlier show 'cannot load'. Quitting and reopening fixes it.
- Where: Preview captions, OUTPUT captions, Library > Fonts
- The fix: When a new catalogue arrives, forget the 'not in the catalogue' failures and ask for the caption font again.
- Where it was seen: catalog.ts:162, 182-184, 201 (failedFonts never cleared), 119-131; packs.ts:60-66; App.tsx:332-334; style.ts:61 Anton; only 4 files under assets/ in git. Whether the drawn export also uses the fallback was not run.

### 5.2 Captions on a sped-up or slowed clip drift in the export only

- How bad: breaks or loses work. Size of the fix: a day or two.
- What a person meets: At 2x the preview stays in sync, but the exported captions come late and the second half of the speech has none. At half speed they run ahead. Nothing warns.
- Where: Trimmer > Speed, ramp or hold with captions on, then EXPORT
- The fix: Map word times through the clip's speed in both export routes. Until then, show a warning line on the captions block.
- Where it was seen: captionPreview.ts:83; speed.ts:85-93; captions/timeline.ts:127-152; placement.ts:54, 71; fromTimeline.ts:236-246.

### 5.3 The default Pop captions export about half the size the preview shows

- How bad: stops a first-time person. Size of the fix: half a day.
- What a person meets: With the default Pop (or Bold centre), the exported captions come out at about 0.57 of the preview's height (Bebas Neue about 0.77). You size them against a preview that does not match the file.
- Where: OUTPUT > Captions, then EXPORT
- The fix: Scale the burned-in size by each measured font's ratio (Anton 0.577, Bebas Neue 0.768, Paytone One 0.614), and add a render check comparing the two.
- Where it was seen: ass.ts:133-144; line.ts:61; fromTimeline.ts:84-95, 106-120; style.ts:57-128; timeline.ts:1959 Pop default; EFFECTS.md:8413-8426 ('not fixed here'), 12046-12048. Windows' ratio was not measured.
*(2026-12-18: built as a factor read from each face's own file, not a table of measured ratios. Windows' 2018 libass was then measured by CI with the Noto Sans Devanagari digits only; no library face was burned on Windows. See the record.)*

### 5.4 + Colour after + Text covers the text and blacks out the picture

- How bad: stops a first-time person. Size of the fix: under an hour.
- What a person meets: The tile says the card is for text to sit on, but it lands above the text as solid black, hiding text and footage. There is no Send to back.
- Where: Colour cards tile
- The fix: Place the card under any overlay already there, and start it partly see-through.
*(2026-12-18: the card is placed under the overlay, and it still starts solid black: the session dropped the see-through start. See the record.)*
- Where it was seen: panels.tsx:59-63, 114-121; timeline.ts:1282-1305; store.ts:821-843, 5926; sendToBack has no caller.

### 5.5 Without the library, the font picker shows only two Indian-script fonts and no way back

- How bad: stops a first-time person. Size of the fix: under an hour.
- What a person meets: The picker lists only Noto Sans Devanagari and Telugu, says nothing about the library, and has no row for the default face, so only Undo gets it back.
- Where: Text card > Font, OUTPUT > Captions > Font
- The fix: Show the library line at the top when it is not installed, and list the default face first.
- Where it was seen: electron-builder.yml:107-110; FontPicker.tsx:27, 86-96; catalog.ts:260-289.

### 5.6 Correcting a word into two words shifts the lit word

- How bad: gets in the way. Size of the fix: under an hour.
- What a person meets: After correcting 'gonna' to 'going to', the highlighted word runs one ahead of the voice for the rest of that line in the preview and drawn export.
- Where: Transcript > Edit, captions on
- The fix: Split a multi-word correction into separate words sharing the original time.
- Where it was seen: transcript.ts:323-331; line.ts:64; textPaint.ts:116, 161; ass.ts:236-250.

### 5.7 A selected text card shows a flat copy over its styled words

- How bad: looks unfinished. Size of the fix: under an hour. Needs the running app to confirm.
- What a person meets: While a text card is selected, a plain flat copy sits over the gradient, glow or animation you picked, and can wrap differently.
- Where: The picture, with a text card selected
- The fix: Draw the editing copy invisible (keep the box and handles) and give it the same width rule.
- Where it was seen: Preview.tsx:2177-2184; TextOverlay.tsx:141-152, 165, 213-230.

### 5.8 Library titles shrink into a band across the middle in tall and square projects

- How bad: looks unfinished. Size of the fix: half a day.
- What a person meets: In 9:16 every title becomes a small strip in the middle, so Header and Footer titles are not at the top or bottom. You move and scale each by hand.
- Where: Library > Titles on 9:16 or 1:1
- The fix: Draw at the frame's width and pin the band to the edge the title names.
- Where it was seen: titles.ts:143-147 fit 'contain'; assets/titles all 1920x1080.

### 5.9 Kinetic captions cannot be made still

- How bad: minor. Size of the fix: under an hour.
- What a person meets: Pressing None for Kinetic's animation does nothing; the words keep popping.
- Where: OUTPUT > Captions > Kinetic > Animation
- The fix: Store None as an explicit 'no animation'.
- Where it was seen: style.ts:76-92; line.ts:99; store.ts:7276-7290; OutputStrip.tsx:843-845.

### 5.10 Fixing one word in a link's transcript merges its rows into long paragraphs

- How bad: minor. Size of the fix: under an hour.
- What a person meets: After one correction, the short rows become long paragraphs and caption line grouping shifts.
- Where: Transcript > Edit on a link's captions
- The fix: Keep the existing rows when no sentence end changed, or reuse the length cap.
- Where it was seen: ingest/captions.ts:318; transcript.ts:216-241, 330.

### 5.11 On a trimmed clip, the drawn export shows fewer words of a cut line than the preview

- How bad: minor. Size of the fix: under an hour.
- What a person meets: Where a trim cuts a caption line, the preview shows the whole line and the export only part of it.
- Where: Captions on trimmed clips
- The fix: Use one rule (visible words only) everywhere.
- Where it was seen: fromTimeline.ts:251-268; ass.ts:243-250; captionPreview.ts:87-97.

### 5.12 The drawn-captions note says 'a little more' time; it was measured at about four times

- How bad: minor. Size of the fix: under an hour.
- What a person meets: The note promises a small cost, but exports with styled or Clean captions are noticeably slower.
- Where: OUTPUT > Captions note
- The fix: Say 'The export takes longer than with burned-in captions.' (This is the owner's open wording choice.)
*(2026-12-18: built with these words. The choice is the session's, told to you that day; you have not answered on it. See the record.)*
- Where it was seen: OutputStrip.tsx:997-999; EFFECTS.md:12033-12055; BETA.md:3598-3604.

### 5.13 Clean captions without the library show two clashing font notes

- How bad: minor. Size of the fix: under an hour.
- What a person meets: One note says the font may be replaced, the other implies the slower route keeps the right font; neither has it, and the slower route is used anyway.
- Where: OUTPUT > Captions > Clean, no library
- The fix: Take the slower route and its note only when the font is actually installed.
- Where it was seen: OutputStrip.tsx:118, 822-824, 1001-1006; LibraryFontLine.tsx:17-26; fromTimeline.ts:113.

### 5.14 Sticker layout's hover says it sits in a corner; it lands top-centre

- How bad: minor. Size of the fix: under an hour.
- What a person meets: The hover text promises a corner, and the header says 'one line' above a two-line box.
- Where: Text card > Sticker
- The fix: Say 'at the top like a label' and drop 'one line'.
- Where it was seen: textPresets.ts:96-111; Inspector.tsx:458-467, 484.

### Round 5: the record (2026-12-18)

Commit `5af282f`, pushed to main 2026-12-18 (65 files: 35 source files,
two of them new, `src/shared/captions/fontMetrics.ts` and
`src/shared/render/titleEdge.ts`; 30 under `tests/`, 20 of them new, two of
those helpers rather than test files, `tests/madeUpFont.ts` and
`tests/renderer/captionRoutes.ts`). Built for the next version,
0.1.0-beta.2: the public 0.1.0-beta.1 has none of it, and nothing is
released. No new IPC channel (the existing `titles:render` payload gained
one boolean, read as `=== true`), no new request to the network, no new
link, no new log line. Main reads font files from its own fonts folder
only (the folder it already hands libass), whole, once per export, with
no cache and no path from the page. Your words: "go ahead with round 5"
(2026-12-18). You have not tried anything of this round yourself: nothing
of it has been tried on the installed app or on Windows by a person.

Item by item:

- 5.1: a new catalogue (the library's install, or a rescan) forgets every
  recorded font failure and moves `fontsEpoch` (`src/renderer/src/catalog.ts`).
  App's caption-font effect and both of Preview's font effects list the
  epoch, and a text card's and a graphic's cached preview carry it, so a
  picture drawn in a fallback face is drawn again. A load asked while one
  runs is run once more after it. `ensureFont` no longer leaves an answered
  "not in the catalog" in its pending map (found by the new test). The
  burned-in route already read the folder at every export.
- 5.2: one mapping, the preview's (`captionPlayedWindowMs`,
  `captionFrameAt` and `captionRetimed` in
  `src/shared/captions/placement.ts`), used by the drawn export, the
  burned-in export and Smart placement's lookups, ONLY for a retimed clip.
  A clip at normal speed keeps its old expressions, so its caption files
  are byte for byte what they were (apart from 5.11's cut edges). A held
  clip (a freeze frame) shows no captions on all three routes; the preview
  used to show a frozen line. A ramped clip keeps its captions, mapped
  through the ramp; under a transition the mapping goes through the WHOLE
  clip and stops at the overlap. `captionWindowMs` keeps its old meaning
  for the Director and the graphics grounding.
- 5.3: `libassSizeFactor` (`src/shared/captions/fontMetrics.ts`) reads
  (OS/2 usWinAscent + usWinDescent) / unitsPerEm from the face's own file
  (hhea when the win sum is 0; held to 0.25 to 4; 1 when unreadable).
  Main's `prepareCaptions` (`src/main/captions.ts`, `libassFontFaces`)
  reads it for each family libass finds in its fonts folder, taking the
  file whose weight is nearest the style's, and `buildAss` multiplies ONLY
  the Style's Fontsize. A family with no file there, one libass does not
  find by name, and the fallback face keep factor 1, the old size.
- The rows, a follow-up build inside the same commit: at the true size a
  line near the wrap width changed between one and two rows as its words
  lit, because libass lays the lit word out at its pop scale (measured:
  Anton "WE ARE DANCING" at 1080x1920 burned 1, 2, 2 rows). The build
  measured it and reported it; the session decided not to ship it, and a
  follow-up build fixed it before the commit. Now `advanceReader`
  (`fontMetrics.ts`, cmap formats 4 and 12, hmtx) measures each word from
  the same file, `buildAss` decides each line's rows once with the
  canvas's own rule (`wrapRows` in `src/shared/render/textLayout.ts`, which
  the canvas now calls too) and writes them on every event of the line
  (`\q2` with `\N`). After: 1, 1, 1. A line it cannot measure (no file, a
  character the face lacks, a shaped script, a word holding a backslash)
  is written as before.
- 5.4: `cardSlot` (`src/shared/edit/recipes.ts`) puts a new colour card on
  a free, unlocked, shown lane between the footage and the lowest overlay
  at that moment (text, a title, a graphic, clippings, a Card ring, a
  moment, a Library sticker or prop), and makes a track directly under that
  overlay when none is free (`addTrack(..., { below })`,
  `src/shared/timeline.ts`). With no overlay there, or at the track limit,
  the card lands as it always did. One undo step. The card is still black
  and solid (opacity 1).
- 5.5: the font picker (`FontPicker.tsx`) lists the default face first,
  tagged "default"; when the catalogue holds only the app's own two faces,
  one line at the top says where more fonts come from. The two empty-state
  strings no one could reach are gone, and a face that failed shows a
  fallback specimen instead of pulsing. Picking the default row in the
  captions block removes the font override and keeps the other caption
  edits.
- 5.6: `groupWords` (`src/shared/captions/ass.ts`) splits a word corrected
  into two words into its tokens while captions are built, each an even
  share of the word's time, on all three routes. The stored transcript is
  unchanged, and the Transcript panel still shows one word.
- 5.7: on a selected text card (`TextOverlay.tsx`) the box's own copy of
  the words is invisible, so the styled words under it are what you see.
  The box and the typing box wrap at the canvas's own width.
- 5.8: a Library title PLACED from now on carries `title.pin`, and main's
  `renderTitle` (`src/main/titles.ts`, `templateEdge`, with `titleEdge` in
  `src/shared/render/titleEdge.ts`) draws it at the edge its template draws
  at: top third, the top; bottom third, the bottom; anything else, centred.
  A title already in a project has no pin and is drawn where it was. The
  size does not change. Over the 50 local templates: top for Header_1, 2
  and 3, Gold_Top, Gray_Box_1, Gray_Box_2, Ribbon_2, TV_Rating, Bubbles_1
  and Smoke_1; bottom for Footer_1, 2 and 3, Gold_Bottom, Bar_3,
  Gray_Box_3, Gray_Box_4, Bubbles_2 and Flames; the rest centred.
- 5.9: the store's `setCaptionOverride` writes `animated: false` when None
  is picked on a preset that moves by itself; a picked animation removes
  it, and it is not carried to another preset. A still Kinetic is burned
  in by libass, so its size depends on 5.3.
- 5.10: `withWordText` (`src/shared/transcript.ts`) keeps the rows when a
  correction adds or removes no sentence end, and refreshes only that
  row's text.
- 5.11: on a line a trim or an overlap cuts, the preview and the burned-in
  export show only the words the clip plays, lit among those, as the drawn
  export already did. No burned-in cue starts before its clip or runs past
  it. The preview's window ends where the next clip takes the captions over
  (`captionEndOf`, `src/shared/captions/timeline.ts`).
- 5.12: the drawn-captions note's second sentence (`CAPTIONS_DRAWN_COST`,
  `OutputStrip.tsx`). So the wording asked about in `docs/CLIPS.md`
  §16.151 (your dated record, left as it was) has changed: the note no
  longer says "a little more".
- 5.13: `captionRoute(project, families)`
  (`src/shared/graphics/fromTimeline.ts`) sends a track to the canvas for
  the face reason only when the catalogue really has the face
  (`catalogFamilies`, passed by ExportStrip, Preview and OutputStrip).
  Without the library, Clean is burned in by libass in its fallback face
  (factor 1; measured on the Mac: Helvetica Bold, about 0.86 of the
  preview's height) and shows one note, the library line.
- 5.14: the Sticker layout's hover and the text card's header (two
  strings, below).

**The on-screen words**, exactly:

- New: "The export takes longer than with burned-in captions." It follows
  "These captions are drawn rather than burned in.", which is kept.
- New: "More fonts come with the asset library." and the tag "default", in
  the font picker.
- Changed: "Small, outlined, sits at the top like a label." (was "Small,
  outlined, sits in a corner like a label."); "placed by you" (was "one
  line, placed by you").
- Removed: "No font library found." and "Expected a fonts folder under the
  assets directory."; the old cost sentence ("They are painted once before
  the export and composited in the same pass, so it costs a little more
  than burning them in" with its tail).
- Nothing else on screen changed.

**The project file.** One optional field is new, through the sanitizer's
whitelist (`src/shared/project/sanitize.ts`): `title.pin` (only ever
`true`), written only when a title is placed. A project without it loads,
shows and exports as before. The public 0.1.0-beta.1, opening a project
saved with it, drops it: the title is drawn centred there. A caption
override `animated: false` (5.9) is not a new field: the loader already
kept it.

**The session's decisions.** Three were told to you in plain words on
2026-12-18, with "you can change any of them", and you have not answered
on them, so they stand as the session's, built as described:
**a colour card added after text lands under the words and stays solid
black** (5.4; the session dropped its earlier idea of a see-through card);
**a freeze frame shows no captions**, in the preview or the export (5.2);
and **the drawn-captions note's words**, "The export takes longer than
with burned-in captions." (5.12). Also the session's: the row jump was not
shipped but fixed before the commit (above).

Other rules, as built:

- Only a retimed clip takes the new mapping; a clip at normal speed keeps
  its old expressions (5.2).
- Only a title placed from now on is pinned; an older title stays where
  it was (5.8).
- The default row in the captions' font picker removes the override
  rather than writing the preset's face (5.5).
- A line the rows cannot be measured for is written as before (5.3).

**How it was built and checked.** A read-only plan first (four readers and
a critic, Opus): all fourteen findings real (5.5 and 5.10 partly); the
critic found 16 holes in the first designs, folded into the build. Then
the build (nine Opus agents: four builders in turn, three reviewers, a
mutation reviewer, a fixer). The reviewers raised 21 points. The real
faults, fixed with tests: a ramped clip under a transition was mapped
through its cut part on both exports; the preview ignored the overlap's
end when filtering a line; a colour card could land on a hidden lane. The
mutation reviewer planted 68 bugs and more; three gaps were closed. The
row jump's follow-up build had five Opus agents (a builder, two
reviewers, a mutation reviewer, a fixer). The caption baseline
(`tests/fixtures/captionLooksBaseline.json`) was re-taken ONCE, after a
full dump of its eight cases before any source edit and after: only lines
a clip's cut edge cuts changed; every header, every other event and every
drawn layer is identical.

The session's own checks, 2026-12-18: typecheck exit 0; the full suite
alone exit 0, 569 files passed, 6 skipped; 8,992 tests passed, 69 skipped;
`npm run build` exit 0. 50 planted bugs of its own, 49 caught, and one
that cannot change behaviour (the card taking a busy lane: no lane
strictly between the footage and the lowest overlay holds a clip at that
moment). In the harness page: the census 1,358 strings checked, none
missing, 13 skipped; the overlap check clean in 130 states at 1100x680,
1440x900 and 1920x1080. On the real page: + Text then + Colour put the
card under the text in one step, and one undo removed it; a selected text
card's box copy is invisible, with the outline on the drawn words; the
captions' font picker shows the library line and the default row; None on
Kinetic wrote `animated: false` in one step, and Pop after it left no
override.

CI for `5af282f`: run 50367301389 was green on windows-latest and on macos-15 at the first attempt.

What that run measured: on the Windows runner, whose libass is the
December 2018 build, the size test burned Noto Sans Devanagari's digit at
Fontsize 142 (factor 1.9060) as rows 669-722, 54 rows against an em-sized
53.5, the same rows as on the macOS runner; without the factor it was 28
rows. The near-wrap line burned 1, 1, 1 rows and the two-row line 2, 2, 2
on both runners, so that build honours `\q2` with `\N`. Clean without the
library fell back to Arial Bold on Windows (about 0.91 of the preview's
cap height) and Helvetica Bold on the Mac (about 0.86). The Anton case was
skipped on both runners (no library there). Windows' job carried its
three usual warning annotations, which are readings, not failures.

**The measurements that matter** (on the development Mac's bundled
libass unless said):

- The factors: Anton 1.7334, Bebas Neue 1.300, Paytone One 1.630, Noto
  Sans Devanagari 1.906. With them those four faces come out within 0.4 px
  of the em-sized height. Anton, Bebas Neue and Paytone One are measured
  on the development Mac only.
- A bottom-placed line's lowest ink row moves up against the old burn by
  15 to 39 px at 1080x1920. That brings Anton, Bebas Neue and Paytone One
  to within 4 px of the canvas's baseline (they were 17 to 25 px off).
  Noto Sans Devanagari lands about 30 px above it; that face is burned in
  only when the drawn route fails (Hindi and Telugu captions are drawn by
  the app).
- The rows: Anton "WE ARE DANCING" at 1080x1920, 1, 2, 2 before, 1, 1, 1
  after. `docs/EFFECTS.md` §67 has the rest.

**Known edges, left on purpose.**

- The burned-in rows are decided on widths WITHOUT kerning; the preview's
  canvas kerns. So a line within about 2 percent of the wrap width can
  burn one more row than the preview shows. The rows never change while
  the words light.
- A single word wider than about 800 px at 1080x1920 runs past the frame
  when lit, on both routes (older than this round).
- A two-row burned-in line moves up or down by 9 to 17 px as the lit word
  changes row (older; libass lays out the pop).
- A face libass finds outside its fonts folder (a font installed on the
  computer, with no library) keeps the old smaller size.
- libass balances nothing now where rows are decided, but a line it
  cannot measure still wraps its own way.
- At normal speed the drawn export can start a line one frame earlier than
  the preview and the burned-in export when a word's time is not on a
  frame (older, kept on purpose so 1x files stay as they were).
- Splitting a corrected word can change how a sentence regroups into
  lines, and so which look a later line takes when looks alternate (the
  same on all three routes).
- A text card with Size or Position set in the Inspector: the dashed box
  sits where the unmoved words would be (older; the flat copy used to sit
  there too).
- A pinned header is still small on 9:16; an older title stays centred
  until placed again; the edge is read from the template before its words
  are filled in; an inserted track reads V1, V3, V2.
- Removing a pack leaves its faces drawable in the preview while the
  burned-in route falls back; a Library font card whose file is really
  broken pulses after a second catalogue; clippings cache their first
  draw before their faces load (all older or siblings, not built).
- A correction that changes a sentence end on a link's transcript still
  rebuilds the rows; removing a word can shift the Edit rows by one
  (older).

**Not checked by the session.** Nothing in real Electron, on the
installed app, or on Windows by hand. A library install with no restart
(the development app always has the library; the harness has none). A
real export watched by eye: the timing, the size, the rows and the titles
were read from renders by scripts and from pure tests. The real canvas's
measured widths against the advance sums. On Windows, only what CI
measured with the committed Noto digits (above); no library face was
burned there.

**Only a person can check**: your steps are in `docs/CHECKLIST.md`, rows
24v to 24y, 26b to 26i, 28b, 29p to 29v and 30c, and the new words in row
29. The check list has no row for a freeze frame: `freezeFrame` in
`src/shared/timeline.ts` has no caller in the renderer, and no control
that makes one by hand was found, so that rule is held by
`tests/renderer/captionSpeed.test.ts` only. Nor for a text card already
in a library font before the library is installed: without the library
the picker cannot choose one, so 26b and 28b watch the captions only.

**Found, not built** (siblings for a later round):

- Kerning in the row measure (GPOS and kern), so rows near the wrap width
  match the kerned preview.
- The over-wide lit word that runs past the frame, on both routes.
- The 9 to 17 px move of a two-row burned-in line as the lit word changes
  row.
- Removing a pack leaves its faces drawable in the preview.
- A Library font card whose file is broken pulses after a second
  catalogue.
- Clippings cache their first draw before their faces load.
- A pinned header is still small on 9:16.
- An inserted track's name reads V1, V3, V2.
- A text card with Size or Position set: its dashed box is offset from
  the drawn words. *(2026-12-22: built, Round 10's 10.13, `0d60f11`.)*

## Round 6: getting media in

About 3.5 days. What the owner will notice: iPhone photos import on the Mac. A failed batch makes one notice, not one per file, and notices clear themselves. Dropping a big folder shows progress. YouTube refusals say what happened. Long waits (transcribing, fetching the link tool, Best clips) show progress and a Stop.
*(2026-12-18: built for 0.1.0-beta.2, not released. Notices still do not clear themselves: a failed import makes one notice, which stays until you close it. Get transcript's and Analyse's Stops stop the waiting, not the work behind it. A video the preview cannot show gets a card and a badge, with nothing said about the export and no pop-up. The first three are the session's choices, told to you that day; you have not answered on them. The link refusals' words and the yt-dlp line differ from the fixes' wording below: the record has the words as built.)*

### 6.1 A video the preview cannot play imports and then shows black with no message

- How bad: breaks or loses work. Size of the fix: half a day. Needs the running app to confirm.
- What a person meets: Some camera or broadcast files import with a duration, but the thumbnail is blank and the picture black, with no message, though the export may work.
- Where: Upload pool, the picture
- The fix: When the preview still fails after its retry, mark the clip, badge it and say once that it will export but cannot be previewed; suggest converting to MP4.
- Where it was seen: Preview.tsx:223-234 silent retry; MediaPool.tsx:75-83; probe.ts:105 videoCodec unused. Which formats fail needs the app.

### 6.2 iPhone HEIC photos are offered by Upload, then each one is refused

- How bad: stops a first-time person. Size of the fix: half a day.
- What a person meets: Every .heic photo fails with a jargon sentence about an HEVC decoder, the file name printed twice, one notice per photo. For wedding photographers this is an everyday file.
- Where: Upload tile
- The fix: On the Mac, convert with the system's own image tool when the usual converter fails. On Windows, give a plain sentence.
- Where it was seen: media.ts:5; imports.ts:46, 126-133; installed sharp reads only .avif for heif; store.ts:3698, 3884. Whether sips handles every HEIC was not run.

### 6.3 Failed imports make one sticky notice per file, each with the name twice

- How bad: gets in the way. Size of the fix: under an hour.
- What a person meets: A batch of unreadable files adds one red notice per file, four at a time, each saying the name twice, and none goes away by itself. 150 failures take 150 clicks.
- Where: Upload and drop; the notices at the bottom
- The fix: One notice per import ('12 files could not be imported: …'), the name once, and info notices that close after a few seconds.
- Where it was seen: store.ts:3589-3595, 3698, 3884; App.tsx:70-98; imports.ts:108, 133, 135.

### 6.4 YouTube's bot check and age gate say 'Something went wrong… restart the app'

- How bad: stops a first-time person. Size of the fix: under an hour.
- What a person meets: When YouTube asks for a sign-in, you are told to try again or restart, which does nothing. When a quality is not offered, you see command-line advice.
- Where: URL tile: Download, Get transcript, Whisper, Clip download, Clip it
- The fix: Map the sign-in lines to 'This video needs a YouTube sign-in that 3dit cannot do; try another link', and the format line to 'that quality is not offered, choose a lower one'.
- Where it was seen: args.ts:595-623; errorText.ts:216, 256, 311 (over 240 characters becomes the generic line); ran plainError on both lines.

### 6.5 Dropping a big folder shows no progress and starts a probe per file at once

- How bad: gets in the way. Size of the fix: half a day.
- What a person meets: Dropping several hundred wedding files gives a long silent wait. Upload shows a busy button; dropping shows nothing.
- Where: Upload tile, drop
- The fix: Probe about eight at a time and show 'Importing N files…' on drop too.
- Where it was seen: probe.ts:112-115 unbounded; imports.ts:155-170; MediaPool.tsx:598-623 vs 636-644.

### 6.6 After Clip download the panel keeps saying 'Clipping…' even after it lands or fails

- How bad: gets in the way. Size of the fix: under an hour.
- What a person meets: The 'Clipping' line never changes, whether the clip arrived or the download failed. Nothing says how to retry.
- Where: Fold-out Transcript tab on a link's words
- The fix: Follow the job and show 'It is on the timeline', or bring the button back with the reason.
- Where it was seen: LinkTranscript.tsx:229-232; store.ts:3131-3133; nothing clears it on settle.

### 6.7 Full download clears the link's words from the tile, and the video lands without them

- How bad: gets in the way. Size of the fix: half a day.
- What a person meets: After Get transcript, Full download empties the box, so the rows and Best clips cards vanish, and the video arrives without its words, so the Transcript tile asks you to run Whisper.
- Where: URL tile, Full download
- The fix: Pass the fetched words with a plain download, and keep the box filled while it has words.
- Where it was seen: store.ts:2740, 713-716, 2736-2738.

### 6.8 Fetching the link tool shows only 'Reading the link…' with no Stop

- How bad: gets in the way. Size of the fix: half a day.
- What a person meets: On first use, or every two weeks, Get transcript downloads about 30 MB with only 'Reading the link…' and no Stop. The tile still says the download is needed after it is done.
- Where: URL tile: Get transcript, Whisper for a link
- The fix: Show 'Getting the link tool…', add a Stop, and re-read the status after the fetch.
- Where it was seen: meta.ts:454-486; listen.ts:139; LinkTranscript.tsx:367-391, 448; IngestPanel.tsx:391-398, 521-525.

### 6.9 The Transcript tile's Transcribe shows no percent and has no Stop

- How bad: gets in the way. Size of the fix: under an hour.
- What a person meets: On a long clip the button reads 'Transcribing…' for minutes, greyed, with no percent and no way to stop.
- Where: Transcript tile > Transcribe
- The fix: Show the percent and an X, as the Upload pool tile already does.
- Where it was seen: TranscriptPanel.tsx:437-453; MediaPool.tsx:715-720.

### 6.10 With a slow model, Best clips' Analyse can spin for three minutes with no Stop

- How bad: gets in the way. Size of the fix: under an hour.
- What a person meets: Analyse spins up to 180 seconds, and pressing again only says one runs at a time.
- Where: URL tile > Best clips > Analyse
- The fix: A Stop that drops the model's answer and shows the cards from the signals.
- Where it was seen: session.ts:52; store.ts:2775-2840.

### 6.11 A second download of the same link lands named after its cache file

- How bad: looks unfinished. Size of the fix: under an hour.
- What a person meets: Downloading the same link again gives a pool item named like 'dQw4w9WgXcQ.video-1080p.r60000-90000.mp4'.
- Where: Upload pool after a URL download
- The fix: Save the title next to the cached file and read it back.
- Where it was seen: download.ts:183-202; collect.ts:133.

### 6.12 Transcribe is offered on photo clips and silent videos

- How bad: minor. Size of the fix: under an hour.
- What a person meets: With a photo selected, the Transcript tile offers Transcribe, which then says images have no audio. The pool shows the captions button on silent videos.
- Where: Transcript tile; Upload pool hover button
- The fix: Offer it only for clips that have sound, and say so otherwise.
- Where it was seen: wordsClip.ts:21-26; TranscriptPanel.tsx:182, 195; store.ts:8308-8311; MediaPool.tsx:722 vs 292.

### 6.13 Instrumental and Vocal always say 'Demucs is not installed'

- How bad: minor. Size of the fix: under an hour.
- What a person meets: Every Instrumental or Vocal download names a tool you cannot install from the app.
- Where: URL tile > Instrumental / Vocal
- The fix: Say it is a quick centre/sides split, or drop the line.
- Where it was seen: store.ts:8218-8221.

### Round 6: the record (2026-12-18)

Commit `8c483ec`, pushed to main 2026-12-18 (45 files: 19 source files,
three of them new, `src/shared/importFailed.ts`, `src/shared/mapLimit.ts`
and `src/renderer/src/previewPlayable.ts`; 26 under `tests/`, 13 of them
new: twelve test files and one helper that is not a test file,
`tests/integration/sipsCannotWrite.ts`). A second commit the same day,
`a4140c0`, changes one test file only (below). Built for the next
version, 0.1.0-beta.2: the public 0.1.0-beta.1 has none of it, and
nothing is released. Your words: "go ahead with round 6 after this"
(2026-12-18); while the build ran, "hey can you hold the work will
continue in few? pleaseeeeeee", and the build was stopped at once (its
three builders had finished, its reviewers had not; nothing was lost);
later, "im back, continue with round 6", and the same run was resumed
from where it stopped. You have not tried anything of this round
yourself: nothing of it has been tried on the installed app or on Windows
by a person.

Item by item:

- 6.1: a video the preview cannot play is marked from its own element's
  two signals only: an error with MediaError code 3 or 4 after the one
  plain retry (the first error, and codes 1 and 2, never mark), or
  loadedmetadata with videoWidth 0 on a file whose probe saw a picture
  (`src/renderer/src/previewPlayable.ts`, the store's `unplayable` map and
  `markUnplayable`). The mark is set only after the existing probe
  (`media:probe`) has read that one file, so a file that went missing is
  never marked; one probe per file per session, one at a time. Marked,
  the preview draws a card in the clip's frame, only while its element
  shows no picture (`Preview.tsx`), and the pool's thumbnail, and Choose
  from media's, shows the film icon and "No preview" (`MediaPool.tsx`);
  Offline wins over it. The mark is keyed by the asset's id and path, so a
  relink drops it. The card is drawn on the preview canvas only, which no
  export, thumbnail or still reads (the style gallery's backdrop and the
  chroma-key eyedropper read it, as they read "Media offline"). No codec
  list, no notice, no conversion, nothing about export.
- 6.2: a HEIC on a Mac (`readableStill`, `src/main/imports.ts`): when sharp
  fails on a `.heic` or `.heif` (it reads the header but has no HEVC
  decoder), main runs `/usr/bin/sips` to a `.sips.png` beside the cache
  name, then the same `sharp().rotate().png()` into the existing `.part`
  and the same rename, under the same cache key; the `.sips.png` is
  removed in a `finally`. On Windows a HEIC says one plain sentence. Any
  other still that will not convert says it may be damaged. A write the
  disk refuses while the copy is made (ENOSPC, EACCES, EPERM, EBUSY,
  EROFS, EISDIR, ENOTDIR, EMFILE) keeps the disk's own sentence (a full
  disk or a locked folder), never "damaged". None of these sentences names
  the file: the notice puts the name in front. `.heic` is still offered by
  the picker on Windows; `.heif` is unchanged (converted when dropped
  loose, never offered by the picker).
- 6.3: one notice for an import (`importFailedText`,
  `src/shared/importFailed.ts`), at the store's three sites: Upload's
  `importAssets`, a drop's `importDropped` and the URL tile's Choose. Each
  name once. Notices still do not close by themselves.
- 6.4: yt-dlp's refusals say why (`LINK_REFUSED` in
  `src/shared/errorText.ts`, read by `plainError` after the file rules and
  before the general link rule and the length rule; never for a line that
  carries ffmpeg's own marks, never for the app's own "Ollama returned NNN…"
  or "The voice endpoint returned NNN…", `APP_SERVER_REFUSAL`). Six
  sentences: a bot check or captcha; an age gate; a sign-in (private,
  members-only, registered users, a login page, Instagram's empty answer,
  "Login details are needed", and yt-dlp's fixed login hint after any
  site's own message: X, TikTok, Vimeo, Instagram); a rate limit (HTTP 429,
  Too Many Requests, YouTube's session limit); no format the app can take;
  DRM. "Private video" alone is not matched (it is a file's name as
  often). The sentences come from reading yt-dlp 2026.08.19's source, not
  from a real refused link.
- 6.5: a big drop (`src/shared/mapLimit.ts`): `probeMany`
  (`src/main/ffmpeg/probe.ts`) runs 8 ffprobes at a time (`PROBE_LIMIT`),
  and `src/main/imports.ts` converts 4 stills at a time (`STILL_LIMIT`);
  every sips conversion in main waits its turn at 4, whoever asked (an
  import, a project's open remaking lost cache copies, a relink, two
  imports in flight). Assets and failures come back in the order the files
  were given. The store's session-only `importing` count drives a line
  under the Upload button, outside it, while an import runs
  (`MediaPool.tsx`; a drop's line appears once its folders are listed).
  The Upload button's own word is unchanged. There is still no probe
  timeout.
- 6.6: the Clip download line follows its job (`UrlSource.clipJob`, set
  only by Clip download; `linkClipView`, `settleLinkClip` in the store;
  `tools/LinkTranscript.tsx`): running; landed (while the clip is still on
  the timeline: after an undo the button is back); failed (the plain
  reason under the line, the button back, the notice still said once);
  stopped (the button back); finished under another project. Add another
  clip clears it. Only the link's latest Clip download is followed; a Full
  download never is. Get transcript's Stop puts the record back as a Clip
  download that ended meanwhile left it.
- 6.7: Full download with the words shown (`startIngest`, and ONE builder
  for Clip it and for this, `linkClipFor` / `wholeLinkClip`): the box
  keeps the link, the rows stay, and the job carries the whole transcript
  (run 0 to the last word, range 0 to the end, no head offset) and the
  link's credit, so the video lands with its words on the Transcript tile.
  Not for an Instrumental (the voice is taken out). A link with no words
  shown still clears the box and sends none. Nothing changed in main.
- 6.8: yt-dlp's fetch, in the renderer only (the session cut the plan
  back: no change to main, the preload or the harness bridge). The store's
  `linkTool` and `readLinkTool` ask main whether yt-dlp is there when the
  URL tile opens and after Get transcript, Whisper for a link and a
  download's end (a failed or stopped one too, once per job), only while
  it is not known to be there, so the first-download note goes once it is
  there, without reopening the tile. While a link's details are read and
  main has said yt-dlp is not there, Get transcript's line and Whisper's
  first stage say so; not known, they read "Reading the link…". An X
  beside the reading and fetching-captions lines drops the late answer and
  puts back what was there before the press (the words, or the empty
  state; never a record that was itself still reading), and a stopped
  press's late answer opens nothing. Nothing in main is aborted.
- 6.9: Transcribe's percent and Stop (`TranscriptPanel.tsx`, Vocabulary):
  the button keeps its words ("Transcribing…" while it runs); beside it
  the percent once the AI helper says how far (nothing before), and an X
  that cancels that file's transcription (the existing cancel). The
  helper's own message is never shown. `setTranscribeProgress` writes only
  while a job exists, so a progress message after the end no longer brings
  a finished job back (in the pool too).
- 6.10: Analyse's Stop (`src/shared/bestclips/run.ts`, `options.signal`,
  fallback `'stopped'`; the store's `stopBestClips`;
  `tools/BestClips.tsx`): an X on the Clips tab's running line, here and
  for another video. The cards land at once from the talk's own signals
  with a note; Analyse is free again. Stopped during the status check,
  nothing is asked. The request in main is not aborted: it runs to its own
  end and its answer is dropped, as with the timeout. The eval counts
  `'stopped'` as an answer not used.
- 6.11: the title on a second download (`src/main/ingest/download.ts`,
  `titleFile`, `keepTitle`, `readTitle`, `cleanTitle`): after a run that
  printed a title, it is written to `<stem>.title.txt` beside the cached
  file (the NAME from the stem only, never the title); a cache hit reads
  it back as one line (control characters and line breaks as spaces,
  trimmed, at most 300 characters). A failed write never fails the
  download and is not logged. A cache made by 0.1.0-beta.1 has no title
  file and still lands under the file's name.
- 6.12: no sound, no Transcribe (`hasSound`, `src/shared/timeline.ts`: not
  a picture, and ffprobe found an audio stream). A photo, a card or a
  silent recording with no transcript: the Transcript tile and the panel
  say so, with no Listen for and no Transcribe; the pool's caption button
  shows for a file with sound, or one that already has words. Transcribe
  asked anyway gives an info notice and sends nothing.
- 6.13: the split's notice (`QUICK_SPLIT_NOTICE` in the store) no longer
  names Demucs. The asset names "(instrumental, mid/side)" and "(voice,
  emphasised)" are unchanged.

**The on-screen words**, exactly (… is the one ellipsis character):

- The import's notice: one file "<name>: <reason>"; more, "<n> files
  could not be imported: <a>, <b> and <c>." (two: "<a> and <b>"; more than
  three: "<a>, <b>, <c> and <k> more"), then the shared reason, or "Import
  one of them on its own to see why." when the reasons differ.
- "HEIC photos that will not convert on this Mac must be saved as JPEG
  first."; "HEIC photos cannot be opened on Windows. Save them as JPEG
  first."; "This picture could not be converted. It may be damaged."
- "Importing 1 file…" / "Importing <n> files…"
- The link refusals: "The site asked to check that a person is watching,
  which the app cannot do. Try again later, or try another link."; "This
  video is age-restricted and needs a sign-in, which the app cannot do.
  Try another link."; "This video needs a sign-in, which the app cannot
  do. Try another link."; "The site is turning requests away for now. Wait
  a while, then try again."; "This video is not offered in a form the app
  can download. Try another link."; "This video is copy-protected, so the
  app cannot download it. Try another link."
- "Instrumental and Vocal use a quick split, so a little of the other part
  may still be heard."
- Clip download: "Clipping. It lands on the timeline when the download is
  done." (was "Clipping — it lands…"); "It is on the timeline." (reused
  for a landed Clip download); "The clip did not download. Press Clip
  download to try again." (the plain reason under it); "The clip download
  was stopped. Press Clip download to start it again."; "It finished under
  another project, so it was not placed here."
- "Getting yt-dlp (about 30 MB, only this once), then reading the link…"
- The X buttons' titles (also their accessible names): "Stop getting the
  transcript", "Stop transcribing", "Stop waiting for the model".
- "You stopped waiting for the model, so these are picked from the talk's
  own signals."
- "This clip has no sound to transcribe" (the tile and the panel) and the
  notice "That file has no sound to transcribe".
- On the preview canvas: "Cannot preview this video" with the file's name
  under it. On a thumbnail: "No preview".
- Removed: "Demucs is not installed, so that is a mid/side split."; "Images
  have no audio to transcribe"; "<name> could not be converted — HEIC
  needs an HEVC decoder this build does not have; save it as JPEG or PNG
  first"; "<name> could not be converted: <sharp's text>"; "<name> could
  not be read".

**The project file, the disk and main.** No new field in the project
file. Everything the round keeps is session state, never saved and never
in undo: the importing count, the "cannot preview" marks, yt-dlp's status
and the Clip download record. One new file kind on disk: `<stem>.title.txt`
beside a cached download in `userData/downloads` (6.11), never served,
never logged. No new IPC channel, `ipcMain.handle`, preload method, host,
request to the network, link or console line (a reviewer counted
`src/main` against `f163aaf`: 92 `ipcMain.handle`, 4 `ipcMain.on`, 12
`console.error`, 10 `console.warn`, 5 `console.log`, unchanged). `src/main`
changed only in `imports.ts`, `ffmpeg/probe.ts` and `ingest/download.ts`.
One new program main starts: `/usr/bin/sips`, the Mac's own image tool
(6.2), the second system program besides `taskkill` (the first is cmd.exe
for a fonts folder's short path). It is started by its absolute path with
`execFile` (no shell), `windowsHide: true`, a 120 s timeout, the file's
path as its own argument, only on a Mac, only after `isLocalAbsolutePath`,
and at most four at once whoever asked. Nothing of its output, the path or
sharp's text is logged or shown (`docs/SECURITY.md` §21).

**The session's decisions.** Five were told to you in plain words on
2026-12-18 ("tell me if you want any of them the other way"), and you have
not answered on them, so they stand as the session's, built as described:
**a video the preview cannot show gets a card on the clip and a badge on
its thumbnail**, no pop-up notice, and nothing is said about whether it
will export (6.1); **the new Stops on Get transcript and on Best clips'
Analyse stop the waiting, not the work behind it** (a first fetch of
yt-dlp still finishes in the background; the model's request runs to its
own end) (6.8, 6.10); **a Full download with the link's words shown keeps
the link and its words in the tile and lands with its transcript**, and
so carries the link's credit, as Clip it does (6.7); **notices still stay
until you close them** (a failed import now makes one notice, not one per
file) (6.3); and **HEIC photos convert on a Mac through the Mac's own
converter; on Windows the app says one plain sentence** (6.2). Also the
session's: 6.8 was cut back to the renderer (no line for a refresh of
yt-dlp, nothing aborted in main), and the "No preview" mark waits for the
probe (below).

**How it was built and checked.** A read-only plan first (five Opus
agents: four readers and a critic): all 13 findings real; the critic found
11 holes in the proposed fixes, and its corrections went into the build's
decisions. Before the build the session measured `/usr/bin/sips` itself
from your Terminal (the agent sandbox cannot run a sips write: exit 13):
sips's HEIC to PNG keeps the stored pixels and carries the orientation, and
sharp's `rotate()` gives the upright picture for orientations 1, 6, 8 and
3; 105 to 108 ms for a 60x30 picture; the system's 6016x6016 HEIC took
2,238 ms and left a 57,665,186-byte PNG in between; sharp cannot decode
the sips-written HEIC (`docs/EFFECTS.md` §31). Then the build, one
workflow of eight Opus agents (three builders in turn, three reviewers, a
mutation reviewer running 78 named mutations, a fixer). It was stopped on
your word after the builders and resumed later the same day from that
point. The reviewers found 2 must-fix (both tests that did not catch their
bug) and 8 should-fix; the fixer closed all but two, which it left to the
session. A follow-up, one workflow of three Opus agents (a builder, an
adversarial reviewer with mutations, a fixer), took the things left to the
session: a missing file is never marked "No preview" (the probe check);
the real HEIC test fails, never skips, on CI's Mac when sips cannot write;
yt-dlp's fixed login hint gets the sign-in sentence, and the app's own
Ollama and voice-endpoint refusals keep the sentence they had. Its
reviewer's findings were all notes.

The session's own checks, 2026-12-18: typecheck exit 0; the full suite
alone exit 0, 581 files passed, 6 skipped; 9,157 tests passed, 70
skipped; 63 of the session's 63 planted bugs caught, each by a real test
failure, every file restored; the real HEIC test run from your Terminal:
passed (a sideways 60x30 HEIC landed 30x60, red on top, blue at the foot,
120 ms, no part file left), and mutation-checked there (no turn after
sips: caught; no sips branch: caught); `npm run build` exit 0. In the
harness page at 1440x900: the census 1,378 strings checked, none missing,
13 skipped; the overlap check: 140 states, no overlap, nothing covered,
cut off or sideways at 1100x680, 1440x900 and 1920x1080. On the real page,
through the store's own actions and the real buttons: every new line and
button. Measured on the harness page's Chromium: a pool video whose file
is not there errors with MediaError code 4, the same code as a file the
decoder refuses. That is why the mark waits for the probe.

CI: run 50412256429 (the commit 8c483ec) and run 50414269410 (the tests-only commit a4140c0) were green on windows-latest and on macos-15, each at the first attempt.

What those runs showed: `a4140c0` changes only
`tests/integration/importHeic.int.test.ts`. That test printed what it
measured as a notice, and GitHub keeps ten notices a step while the suite
prints more, so on run 50412256429 it was dropped; the commit prints it as
a warning instead (a reading, not a fault, as the non-Latin tests'
readings are). No source change. On run 50414269410 the macos-15 job
carries that warning, "importHeic: the reading": the HEIC heif 30x60 hevc,
no failure, the copy 30x60, top rgb(255,0,0), foot rgb(0,0,255),
`converted/` holding only the PNG, 133 ms. So the real sips conversion ran
on GitHub's Mac and the picture came out upright. The windows-latest job's
suite holds the test that a `.heic` there gets the Windows sentence
(`tests/integration/importAvif.int.test.ts`, a made-up 16-byte `.heic`,
not a real photo); its three warnings are the usual readings of earlier
rounds (nonLatinPath, the queue's held-file rename, nonLatinExport), not
faults. The installer and draft-release jobs were skipped on both runs, as
on every push: nothing was built to install, and nothing is released. The
job's log needs a sign-in, so a run's own test totals were not read; only
the conclusions and the annotations were.

**Known edges, left on purpose.**

- 6.1: an audio `.mp4` or `.mov` with cover art (the probe sees a picture
  stream, Chromium shows none) is marked and says "Cannot preview this
  video"; before the round it was a black preview. A marked clip whose
  element can in fact play may show the card briefly while it seeks. A
  file that went missing in the session is not marked and still shows the
  black preview and empty thumbnail it showed before (nothing sets
  "offline" in the middle of a session; that was so before the round
  too). The one-at-a-time probe queue has no timeout: if one ffprobe never
  returns (a device that hangs mid-read), no later video is marked for the
  rest of the session; nothing wrong is shown.
- 6.2: a quit or a crash during sips leaves `<name>.sips.png` (up to about
  57 MB for a 36-megapixel photo) in `userData/converted` for good; nothing
  sweeps that folder (a stray `.part` was already possible the same way).
  A full disk during sips itself, or while sips's PNG goes through sharp,
  still says "HEIC photos that will not convert on this Mac must be saved
  as JPEG first.". `.heif` is converted only when dropped loose, never
  offered by the picker. `src/shared/logText.ts`'s comment still names
  main's old sentences (old log lines still carry them).
- 6.3: notices never close by themselves (the session's choice, above).
- 6.4: main's own sentence naming a file whose NAME holds a trigger phrase
  (for example "Error opening input file …/members-only content.mp4.")
  still gets a link sentence; ffmpeg's own failures do not. A 429 the AI
  helper passes on ("HTTP Error 429: Too Many Requests") now says "The site
  is turning requests away for now…" where it said "That link could not be
  read…" before; telling it from yt-dlp's own needs main. A login hint with
  its first word cut off (one extractor does that) still says "Something
  went wrong", as before. Under yt-dlp's `--ignore-no-formats-error`, Get
  transcript may still say "no captions" for a refused video. A refused
  link still costs one refetch check of yt-dlp per run. No 403 mapping.
- 6.5: no probe timeout: one ffprobe that never returns still holds the
  import, as before. Two imports of the same file at once still give
  duplicate assets (as before). A drop's line appears only once its
  folders are listed.
- 6.6: a collect that places no clip says "The clip did not download…"
  although the file landed in the pool; a collect that throws after main
  read the file leaves "Clipping…" until Add another clip (both follow the
  Best clips card's existing pattern). After another run is picked, an
  earlier job's failed or stopped line can show under the new run's words.
  The record is session state: lost on a reload.
- 6.7: a Full download carries the link's credit only when the words were
  shown at the press. If the speech model's words were replaced by Get
  transcript before the video lands, the notice says "That clip landed
  without its words: …" for a whole download.
- 6.8: the first 30 MB fetch of yt-dlp cannot be stopped; the X only stops
  the waiting, and the fetch lands for the next press. The details' read
  ends by its own 60 s bound. No line for a refresh of yt-dlp (cut back).
- 6.9: after a reload in the middle of a transcription, the helper's
  progress no longer brings the row back, so Transcribe is offered again
  for a file the helper is still working on.
- 6.10: the model's request is not aborted in main, so a model server may
  still be working and a second Analyse can queue behind it.
- 6.12: a silent file that already has a transcript (a link's words on a
  silent video) still shows the caption button titled "Transcribed — click
  to redo" and "Transcribe again with these words", and both end in "That
  file has no sound to transcribe". A stream that is there but silent
  still counts as sound.
- 6.13: the asset names still say "mid/side" and "emphasised".
- Two mutations no test can catch, being equivalent (said so by the
  follow-up's reviewer): `stopTranscript`'s sequence match, and
  `settleLinkClip`'s outer job-id check.

**Not checked by the session.** Nothing in real Electron, on the
installed app, or on Windows by hand. A real iPhone photo (portrait,
landscape, HDR, a Live Photo's still): the test's picture is synthetic. A
real refused link (age-gated, private, members-only, a 429, a bot check)
through the app's own yt-dlp, and whether a newer managed yt-dlp words its
refusals the same way. Which real files Electron 44's Chromium refuses
(ProRes, DNxHD, MPEG-2, wmv, avi, 10-bit 4:2:2, HEVC on the Surface), and
the card's look in the real app at different canvas sizes. A drop of 300
to 500 files on the Surface (the line, responsiveness, the time at 8 and 4
at once). A project with many HEIC photos opened where the converted
cache is missing (four sips at a time). Get transcript with yt-dlp truly
absent; a slow local model with Analyse's Stop; a real faster-whisper
run's percent and Stop. Keyboard reach of the new X buttons with Tab
(measured only: after a click on one, focus is on the page body, so no
dead button holds it).

**Only a person can check**: your steps are in `docs/CHECKLIST.md`, rows
11p to 11t, 16t, 26j, 26k, 30d to 30l and 31a, the corrected words in
30a and the note in 34b. 11p is for the Mac only, 11q and 11r for Windows
only.

**Found, not built** (siblings for a later round):

- A sweep of `userData/converted` for a `.sips.png` (or `.part`) a quit
  left behind.
- A timeout for ffprobe, at import and in the "No preview" probe queue.
- An audio file with cover art marked "Cannot preview this video".
- A file that goes missing in the middle of a session still shows a black
  preview and an empty thumbnail.
- A full disk during sips says the HEIC will not convert, not that the
  disk is full.
- `.heif` is never offered by the picker.
- `src/shared/logText.ts`'s comment still names main's old import
  sentences.
- Notices that close by themselves.
- A trigger phrase in a file's NAME still gets a link sentence from main's
  own file sentence; a 429 from the AI helper reads as the site turning
  requests away; a login hint with its first word cut off; no 403 mapping.
  *(2026-12-22: the 403 is mapped, Round 10's 10.18, `0d60f11`.)*
- Two imports of the same file at once still give duplicate assets.
  *(2026-12-22: one of each now, Round 10's 10.15, `0d60f11`.)*
- Clip download: a collect that places no clip says it did not download;
  one that throws leaves "Clipping…"; an earlier job's line can show under
  a newly picked run's words; the record is lost on a reload.
- A Full download whose speech-model words were replaced by Get
  transcript before it lands.
- A Stop for the first fetch of yt-dlp itself, and a line for its
  refresh.
- After a reload mid-transcription, Transcribe is offered again for a file
  the helper is still working on.
- Aborting the model's request in main when Analyse is stopped.
- A silent file that already has a transcript still offers Transcribe
  again; a silent stream still counts as sound.
- The split's asset names still say "mid/side" and "emphasised".
  *(2026-12-22: plain names now, Round 10's 10.19, `0d60f11`.)*

## Round 7: the automatic makers

About 4 days. What the owner will notice: Beat sync and One photo stay on the beat even when the track already holds something, and tools no longer run over each other. The Director picks up a loaded model by itself, gives a wedding brief the wedding recipe, and says honestly how many photos were used. Every long build has a Stop that really stops.
*(2026-12-19: built for 0.1.0-beta.2, not released. The Director picks up a model by itself only when exactly one is loaded and none is chosen. The new Stops stop the waiting, not the work behind it: a request already sent to a model server runs to its own end. Cut to the words still reads the whole song, Find graphics' Stop keeps nothing it found, and the Depth / Parallax tile got clearer words, no buttons: see the record.)*

### 7.1 Beat sync and One photo slide their shots off the beat when the track holds anything

- How bad: breaks or loses work. Size of the fix: half a day.
- What a person meets: After a Director ad, another reel or your own clip on the main track, a new Beat sync or One photo build starts after that material, so it is no longer cut to the music and runs past the song. Nothing says so.
- Where: Beat sync / Cut to words, One photo
- The fix: Check the track over the song first; build on a free track, or refuse with a line naming what is in the way, as the Director does.
- Where it was seen: reel.ts reelClips and onePhoto.ts:264 use findFreeSlot; timeline.ts:1250-1265, 1320; Director refusal store.ts ~4597-4606; Grid comment ~6685-6696.

### 7.2 Direct can run during Beat sync, One photo or Grid split, and they collide

- How bad: gets in the way. Size of the fix: under an hour.
- What a person meets: Starting Direct while a reel builds (or the other way round) leaves the second one overlapping or pushed off the beat.
- Where: Director against the reel tools
- The fix: Disable each while another build runs, with a line naming it.
- Where it was seen: Director.tsx:225; BeatSync.tsx:180; OnePhoto.tsx:126.

### 7.3 Film strip lands at the playhead on top of whatever is on the footage track

- How bad: gets in the way. Size of the fix: under an hour.
- What a person meets: Build strip with the playhead inside a reel puts every panel on top of the reel's shots. The heading says 'Filmstrip' while the tile says 'Film strip'.
- Where: Film strip
- The fix: Build on an overlay track as the Grid does, or refuse when busy; fix the heading.
- Where it was seen: store.ts buildFilmstrip ~6604-6622; filmstrip.ts:92-121; FilmStrip.tsx:32.

### 7.4 With a model loaded, the Director still waits for you to pick it, and its line goes stale

- How bad: stops a first-time person. Size of the fix: under an hour.
- What a person meets: With LM Studio or Ollama running one model, the Director says 'Choose a model… X is available' (cut off in the narrow panel) and builds the standard cut until you pick it in Settings. Starting the server after opening the panel leaves 'No server answering' showing.
- Where: Director's model line; Settings > Model servers
- The fix: Use the suggested model when none is chosen and save it. Refresh before Direct and on window focus. Put the full line in a tooltip.
- Where it was seen: provider.ts:80, 83; director.ts:248-255, 317-324, 337-346; Director.tsx:183-185, ~419; BETA.md:3887 R14.

### 7.5 A wedding brief with Auto and no model gets the fast Energy recipe

- How bad: stops a first-time person. Size of the fix: under an hour.
- What a person meets: You type the couple's names as Product and leave Recipe on Auto. You get fast Energy cuts instead of Wedding highlight, and nothing before Direct says which recipe Auto picked.
- Where: Director, Recipe Auto
- The fix: Show 'Auto: <recipe>' under the list, and mention the couple in the Product placeholder.
- Where it was seen: recipes/index.ts:164-207; store.ts ~4422-4426; run.ts:109-111; Director.tsx:207, 259; PRODUCT.md:252.

### 7.6 The Director says 'N in the ad' but an ad holds at most twelve

- How bad: gets in the way. Size of the fix: under an hour.
- What a person meets: With 30 photos it says '30 in the ad'. With no model it uses the first twelve in import order (often all getting-ready shots) and says nothing about the rest.
- Where: Director
- The fix: Say 'up to 12 of 30', and spread the twelve across the set.
- Where it was seen: baseline2.ts:32-33; schema.ts MAX_SEGMENTS; gate.ts; Director.tsx ~100.

### 7.7 Pressing Stop while Beat sync bakes depth still builds a new reel

- How bad: gets in the way. Size of the fix: under an hour.
- What a person meets: You press Stop during 'depth k of n', and the reel still gets replaced with a new one and the message says it was built. Undo brings the old one back.
- Where: Beat sync with Depth parallax
- The fix: Return right after the depth loop when Stop was pressed.
- Where it was seen: store.ts depth loop ~4945, then clearGenerated ~4957 and update ~5011 with no check; cancelReel 4411-4415.

### 7.8 Beat sync says it uses all photos but uses only as many as there are cuts, and bakes depth for all

- How bad: gets in the way. Size of the fix: under an hour.
- What a person meets: With 40 photos, the line says all 40, but only as many as there are cuts appear, and depth is baked for every one first. With few photos they repeat in a cycle without a word.
- Where: Beat sync
- The fix: Bake only the photos that will be used, and say 'N of M photos used' in the result.
- Where it was seen: reel.ts:173; store.ts depth loop over all images; SourceLine.tsx usesOf 'beat-sync'.

### 7.9 Depth in Beat sync piles up a notice per photo, then blames the photos for failed bakes

- How bad: gets in the way. Size of the fix: under an hour.
- What a person meets: Each flat or failed photo makes its own notice, so 20 clicks to clear. When every bake failed, the result says no photo had enough depth.
- Where: Beat sync with Depth parallax
- The fix: One summary notice with counts and the real reason, and stop after the first real error.
- Where it was seen: store.ts bakeParallax ~8270-8283, depthNote ~5018-5022, notify 3589-3594; App.tsx:69-97.

### 7.10 Cut to the words reads the whole song, shows no progress and Stop cannot end it

- How bad: gets in the way. Size of the fix: half a day.
- What a person meets: For a 20-second section of a 4-minute song, the whole song is transcribed, the bar only pulses, Stop does not stop it, and a failure gives no reason.
- Where: Beat sync, Cut to the words
- The fix: Make Stop cancel the transcription, show its progress, keep the reason, and transcribe only the section.
- Where it was seen: store.ts lyrics block ~4900-4933, cancelReel 4411-4415; BeatSync.tsx ~204-222.

### 7.11 The Director has no Stop; the first Direct with a model can take minutes

- How bad: gets in the way. Size of the fix: half a day.
- What a person meets: With many new photos and a slow model, Direct looks at each picture in turn with no way to stop.
- Where: Director
- The fix: A Stop checked between pictures and stages that ends with nothing placed or the standard cut, and aborts the request in flight.
- Where it was seen: Director.tsx ~443-457, 225; store.ts seeSlots ~4505-4553; provider.ts:331; BETA.md R14.

### 7.12 Find graphics waits on the model with no count and no Stop

- How bad: gets in the way. Size of the fix: half a day.
- What a person meets: 'Finding graphics…' can sit for minutes on a long clip with a slow model, with no count and no way to stop.
- Where: Transcript tile > Graphics > Find
- The fix: Show 'window k of n' and a Stop that keeps what was found.
- Where it was seen: store.ts:1154-1167, 7388-7440; provider.ts:331; TranscriptGraphics.tsx.

### 7.13 Follow the subject's 'Finding the subject…' has no Stop where it is shown

- How bad: gets in the way. Size of the fix: under an hour.
- What a person meets: The button sits greyed with a percent for the whole analysis. The only X is in the Exports list, and nothing points there.
- Where: Trimmer > Follow the subject
- The fix: Put an X beside the busy button, or at least the 'Its bar and X are in EXPORT' line.
- Where it was seen: ReframePanel.tsx:128-154; ExportStrip.tsx:59-68, 422-446; row.ts:103.

### 7.14 The model name box saves and asks the servers on every keystroke

- How bad: gets in the way. Size of the fix: under an hour. Needs the running app to confirm.
- What a person meets: Typing a model name can drop letters and jump the caret, and each letter re-asks the servers (with a hosted key, each letter sends it).
- Where: Settings > Model servers > Model
- The fix: Save on blur or Enter, as the Server box already does.
- Where it was seen: SettingsPanel.tsx:656-666 vs AddressBox 80-124; store.ts:4468-4476.

### 7.15 The Director's notes show internal picture codes

- How bad: looks unfinished. Size of the fix: under an hour.
- What a person meets: Notes read 'shots: slot_07 left out' and 'shots[3]: …', and you cannot tell which picture is meant.
- Where: Director, the folded notes
- The fix: Replace codes with the picture's name and drop the path prefix.
- Where it was seen: store.ts:1206-1209, 1224-1227; compose.ts:104; rhythm.ts:548, 596; menu.ts:134.

### 7.16 Beat sync's progress repeats the same words three times, and the depth count lags

- How bad: looks unfinished. Size of the fix: under an hour.
- What a person meets: The stage words appear in the button and twice in the progress row, and the counter reads one behind the photo being baked.
- Where: Beat sync, One photo
- The fix: Show the stage once, and set the count before each bake.
- Where it was seen: BeatSync.tsx:184, ~204-214; OnePhoto.tsx:130, 152-162.

### 7.17 Follow the subject shows a greyed 'Follow:' box saying 'not built yet'

- How bad: looks unfinished. Size of the fix: under an hour.
- What a person meets: Every video clip's dock shows a disabled box and a line saying part of the control is unfinished.
- Where: Trimmer > Follow the subject
- The fix: Hide the box and its line.
- Where it was seen: ReframePanel.tsx:87, 219-236.

### 7.18 The Depth / Parallax tile does nothing by itself

- How bad: looks unfinished. Size of the fix: under an hour.
- What a person meets: The tile has one checkbox that does nothing until you go to another tile, plus two paragraphs of directions.
- Where: Shelf > Depth / Parallax
- The fix: Say plainly it is a switch for Beat sync and One photo, and add buttons that open those tiles.
- Where it was seen: DepthParallax.tsx:6-18, 39-56; PRODUCT.md:57, 270-273.
- *(2026-12-16: Round 1 (1.13) changed only the tile's last sentence, to "The bake is kept on this computer, not in the project file." The rest of this item stands.)*

### 7.19 The Director's ad can be shorter than the Length typed, with no word

- How bad: minor. Size of the fix: under an hour.
- What a person meets: You type 60 with a 20-second song and get a 20-second ad; the box still says 60.
- Where: Director > More > Length
- The fix: Put the real length in the result line.
- Where it was seen: rhythm.ts:161; Director.tsx:351.

### 7.20 Grid split promises beats when the AI helper is missing, and forgets the chosen photo

- How bad: minor. Size of the fix: under an hour.
- What a person meets: The line says pieces land on the beats, but without the helper they come at an even pace. A photo picked from media is forgotten when the tile reopens.
- Where: Grid split, One photo
- The fix: Word the line from the helper's status, and keep the chosen photo in the store.
- Where it was seen: GridSplit.tsx:38, 229-233; OnePhoto.tsx:29; store.ts ~6786-6792.

### 7.21 3D props says 'No props found' without saying they come with the library

- How bad: minor. Size of the fix: under an hour.
- What a person meets: On a fresh install, Place props says no props were found, not that they are a download.
- Where: 3D props
- The fix: Say they come with the asset library, and enable the button only when a video clip has a transcript.
- Where it was seen: store.ts applyPropRule ~5211-5235; Props3d.tsx:27; apply.ts:50.

### 7.22 No 'Hosted' choice until an address is typed, and messages name a screen that does not exist

- How bad: minor. Size of the fix: under an hour.
- What a person meets: The buttons read Auto, Ollama and LM Studio, with no Hosted option. Failures say 'Director settings', a name no screen uses.
- Where: Settings > Model servers; Director failure lines
- The fix: Label it 'LM Studio / Hosted' and say 'Settings > Model servers'.
- Where it was seen: SettingsPanel.tsx:648, 705; errorText.ts:81, 83, 87; director.ts:253-255, 273, 298, 322-324.

### 7.23 The Director tells people to lock a track, and nothing can

- How bad: minor. Size of the fix: under an hour.
- What a person meets: A message says to lock the track and add another; there is no track lock in the app.
- Where: Director > Direct with clips on V1
- The fix: Say 'add a video track and move them onto it'.
- Where it was seen: store.ts:4598-4602; no setter of Track.locked.

### Round 7: the record (2026-12-19)

Commit `4577b36`, pushed to main 2026-12-19 (56 files, 4,428 lines added,
412 removed: 25 source files changed, none new, and 31 under `tests/`,
seven of them new test files: `tests/freeVideoLane.test.ts`,
`tests/integration/reelLane.int.test.ts`,
`tests/renderer/buildInterlock.test.ts`,
`tests/renderer/buildWaitsTiles.test.tsx`,
`tests/renderer/directStop.test.ts`, `tests/renderer/reelLane.test.ts` and
`tests/renderer/reelTiles.test.tsx`; `tests/fixtures/ui-census.json` is
among the changed). Its parent is `67de5d0`, Round 6's docs record. Built
for the next version, 0.1.0-beta.2: the public 0.1.0-beta.1 has none of
it, and nothing is released. Your words: "go ahead with round 7 after
this please" (2026-12-18). The round was built on 2026-12-18 and committed
on 2026-12-19. You have not tried anything of this round yourself: nothing
of it has been tried on the installed app or on Windows by a person.

Item by item:

- 7.1: Beat sync and One photo lay their shots on the first free video
  track from the build track upward (`freeVideoLane`,
  `src/shared/automation/apply.ts`): not locked, not hidden, not a
  Director lane, and with nothing over the song's span. With none free,
  one track is added at the top; at the track ceiling the build says so
  and writes nothing. So a clip of yours under the song no longer pushes
  the reel off the beat. The result names the track when it is not the
  build track. A rebuild clears the maker's own shots first, so it lands
  on the same lane and adds nothing. One photo's caption cards and every
  other overlay also never land on a hidden track (`overlayTrackFor` in
  `apply.ts`, and the climb of `stackedSlot` in `src/shared/timeline.ts`);
  a hidden track asked for by name is still used.
- 7.2: one build at a time (`buildRunning` and `buildWaitsLine` in
  `src/renderer/src/store.ts`). While the Director, Beat sync, One photo,
  Grid split or Strip flashes builds, every other maker's button (Beat
  sync, One photo, Grid split, Film strip, 3D props' Place props, Direct,
  and the hidden Strip flashes) is greyed with one line under it
  (`data-build-waits`). For the six makers (Direct, Beat sync, One photo,
  Grid split, Film strip, Strip flashes) a press that reaches the store
  says the same and writes nothing; 3D props' Place props is only greyed
  with the line. Each reel tile shows only its own build: while Beat
  sync builds, One photo's button keeps its idle words, greyed, with no
  Stop and no progress row, only the wait line; and the other way round.
- 7.3: Film strip uses the same free lane over the strip's length at the
  playhead (`buildFilmstrip`), with its own ceiling line. The heading
  reads "Film strip" (`tools/FilmStrip.tsx`).
- 7.4: with no model chosen for a row and exactly one chat model listed
  by that row's server, main saves that model once and the row answers
  ready (`adoptOnlyModel` and `onlyModelPatch` in `src/main/director.ts`,
  `onlyChatModel` in `src/shared/director/provider.ts`). Two or more: you
  still choose. `complete()` reads the saved choice after the status. The
  Director tile asks the status first and the settings after; it asks
  again at Direct's press, and on window focus only while the chosen row
  is not ready, at most once in 10 s (`Director.tsx`). The who-answers
  line has a tip equal to its own text.
- 7.5: the line under Recipe on Auto names the recipe, from the same
  function Direct's standard cut uses (`fallbackRecipe`,
  `src/shared/director/run.ts`); the old hint is its tip. "weds" is a
  wedding word (`src/shared/director/recipes/index.ts`).
- 7.6: with more than twelve pictures and no model, the standard cut takes
  twelve spread evenly over the set, the first and the last always in
  (`spreadSlots`, `src/shared/director/baseline2.ts`). A set of twelve or
  fewer is unchanged, and a model still chooses among all of them. The
  header says "up to 12 of N in the ad" above twelve.
- 7.7: Stop during Beat sync's depth keeps the old reel and says one line.
  It cancels only the bakes the reel itself started, never one the Depth
  tile started (`buildReel`, `cancelReel`).
- 7.8: depth is baked only for the photos the reel will use (`reelPhotos`,
  `src/shared/automation/reel.ts`), and the result says how many of the
  photos were used.
- 7.9: one line about depth per build: why it could not be baked (the
  first real failure stops the loop, and the reel still builds with the
  ordinary move), or how many photos were too flat (`depthFlatLine`). The
  result's depth words say "without depth" only for a bake that failed or
  did not run, and nothing when every bake worked but no shot moves with
  depth. The reel's own bakes say nothing themselves when a used photo is
  gone (`bakeParallax` with its report); the Depth tile's bake still says
  "Parallax works on photos".
- 7.10: Stop during "reading the words" cancels the song's transcription
  (the existing cancel); a failed read says so with the plain reason; the
  words' progress moves Beat sync's bar. Not built: transcribing only the
  song's section, a Stop for the stems split, a Stop while the beats are
  read.
- 7.11: Direct has a Stop: an X beside the stage (`stopDirect`,
  `Director.tsx`). Every wait ends at once (`WaitStopped`, `untilStopped`
  in `run.ts`; `stoppableComplete` in the store) and nothing is placed: no
  undo step, the earlier result kept, one line (not said if another
  project was opened meanwhile). Stopped during the graphics pass, the ad
  stays and a note says the graphics were skipped. Main is not told (there
  is no channel for it): a request already sent runs to its own end there
  and its answer is dropped.
- 7.12: Find graphics counts the model's windows while it asks, with an X
  beside it (`findGraphics`, `stopFindGraphics`,
  `TranscriptGraphics.tsx`). Stopped, no further window and no "asking
  again" is sent, nothing lands, the clip's earlier graphics stay, and one
  notice says so. Inside a clip card's chain, a Stop marks the graphics
  step skipped (`STEP_TEXT.graphicsStopped`,
  `src/shared/bestclips/cardClip.ts`; `cardGraphicsStep`); a real failure
  still reads "could not be found.".
- 7.13: Follow the subject has an X while its analysis is queued or runs
  (`cancelReframe`, `tools/ReframePanel.tsx`): it cancels the same job as
  EXPORT's X. There is no X while only the face finder downloads.
- 7.14: the Model box in Settings > Model servers saves when it is left
  or on Enter, not on every letter (`SettingsPanel.tsx`, the same
  `AddressBox` as the Server boxes). Typing twelve letters is one save and
  one status (it was twelve of each).
- 7.15: a note never quotes the model's own text for a picture it
  invented (`src/shared/director/validate2.ts`), and the Director's notes
  show a picture by its file's name, not its code, without the field path
  (`noteFor` in the store). Every other older message in `validate2.ts`
  keeps its wording, em dashes included, on purpose.
- 7.16: the build button reads "Building" (Beat sync, One photo); the
  stage shows once; the depth count is set before each bake.
- 7.17: the greyed "Follow:" row and its "not built yet" line are no
  longer drawn (`tools/ReframePanel.tsx`).
- 7.18: the Depth / Parallax tile has clearer words only, no new button
  (`tools/DepthParallax.tsx`).
- 7.19: Direct's result says when the ad is shorter than the Length typed,
  and when the song is the reason (`directResultLine`,
  `beatSecondsAtEnd`): only when it is short by more than one beat of its
  grid where it ends, or by more than a second with no grid, so an ad that
  ends on the last beat before the Length says nothing of length. The
  notes count follows a comma, not a dash.
- 7.20: Grid split names the AI helper only when the helper is not
  installed and a song is on the timeline (`tools/GridSplit.tsx`). The
  photo chosen in One photo and in Grid split is kept per tool for the
  session (`setChosenPhoto`), survives the tile closing, and is forgotten
  with its file and on New and Open.
- 7.21: 3D props says what it needs (`PROPS_WITH_LIBRARY`,
  `PROPS_NEED_WORDS` in `apply.ts`; `tools/Props3d.tsx`). Place props is
  greyed beforehand; both lines can show; while the catalogue loads the
  library line is not shown. A transcript counts only for a clip on a
  video track (`hasTranscribedClip`). 3D props now place onto the project
  as it is after their own waits.
- 7.22: "the Director settings" reads "Settings > Model servers" and
  "endpoint" reads "address" in main's status lines
  (`src/main/director.ts`) and in `src/shared/errorText.ts`; the third
  provider button reads "LM Studio / Hosted" for an address on this
  computer, "Hosted" otherwise, as before.
- 7.23: the Director's refusal no longer offers a lock (no control sets
  one) and says what to do (`adInTheWayLine` in the store).

**The on-screen words**, exactly (… is the one ellipsis character):

- "Wait for the Director to finish", "Wait for Beat sync to finish",
  "Wait for One photo to finish", "Wait for Grid split to finish", "Wait
  for Strip flashes to finish".
- "Stopped. Nothing was placed." (Beat sync, One photo, Direct).
- "Every video track has clips under the song, and no more tracks can be
  added. Move some, then build again." and "Every video track has clips
  at the playhead, and no more tracks can be added. Move some, then build
  again."
- Beat sync's result, for example "Built 9 shots on V2 over 15.0s, 3 of 3
  photos used, 5 with transitions, 120 BPM" (" on V2" only off the build
  track; was "Built … — … with transitions…"); its depth words ", <k>
  with depth", ", without depth", ", no photo had enough depth to
  separate", or none. One photo's, for example "9 shots from one photo on
  V4, 2 framings, 120 BPM" (its em dash went).
- "Could not read the words, so the reel is cut on the beats alone." and
  the plain reason (was "Could not read the words — building on beats
  alone").
- "Depth could not be baked, so the photos keep the ordinary move." and
  the plain reason; "<flat> of <n> photos are too flat to separate, so
  they keep the ordinary move."
- The build buttons while they build: "Building" (were "Analysing" and
  "Working"). Film strip's heading: "Film strip" (was "Filmstrip").
- "Landing on the song’s beats needs the AI helper, so the pieces will
  keep an even pace. Install it in Settings."
- The Director: "Auto: <recipe>, from the brief's words and the tone."
  with no model, "Auto: the model chooses. Without a model, <recipe>."
  with one; "up to 12 of 30 in the ad"; the X's tip "Stop directing";
  "The graphics were skipped: you stopped waiting for the model."; the
  result's ", 15 s long, not the 30 s asked for" and ": the song is 15 s
  long", and ", N notes" (was " — N notes"); "V1 has 2 clips where the ad
  would go. Move them out of that stretch or onto another video track,
  then direct again." (one clip: "V1 has 1 clip … Move it out …").
- The notes: "A picture the model named is not in your list, so its shot
  was dropped." and "The model's hero is not a hero candidate, so
  <picture's name> is the hero."
- Find graphics: "Finding graphics… 2 of 5" (one window: "Finding
  graphics…"); the X's tip "Stop waiting for the model"; "Stopped. No
  graphics were placed."; in a clip card, "stopped: none were placed.".
- Follow the subject's X: "Stop finding the subject". Removed: "Follow:",
  "a face", and the line "following something named is not built yet".
- Depth / Parallax: "Beat sync’s depth switch: ticking it here ticks it
  there. This tile builds nothing by itself." and "For one clip: select a
  photo on the timeline, and in the Trimmer below choose Camera → Depth,
  offered once that photo has been baked into planes."
- 3D props: "3D props come with the asset library. Get it in the Library
  tile." (replaces the notice "No props found in the asset library") and
  "Transcribe a clip on the timeline first: props fire on its spoken
  words." (replaces "Transcribe a clip first — props fire on spoken
  words.").
- Model servers: "Choose a model in Settings > Model servers. <model> is
  on this machine." (Ollama) and "… <model> is available." (the other
  row), or "Choose a model in Settings > Model servers."; "Add the
  address and your key in Settings > Model servers."; "Add the server
  address in Settings > Model servers. LM Studio uses
  http://127.0.0.1:1234/v1"; "The server did not accept the key. Check
  the key in Settings > Model servers, then try again."; "The server has
  no such address or model. Check the address and the model in Settings >
  Model servers."; "The server refused the request. Check the address,
  the model and the key in Settings > Model servers."; the button "LM
  Studio / Hosted".
- Removed from the log: the warning "No lyrics for this track; building
  on beats alone" (a console line, never on screen).

**The project file, the settings and main.** No new field in the project
file and none in the settings file. Everything the round keeps is session
state, never saved and never in undo: which maker is building
(`reelMaker`), the words' progress (`reelProgress`), the chosen photo of
One photo and Grid split (`chosenPhoto`), and which window Find graphics
is on (`findingGraphicsPart`); a test now holds these out of the project.
No new IPC channel, `ipcMain.handle`, preload method, host, link, console
line or program started; the page uses no bridge method that did not
exist. `src/main` changed only in `director.ts`. ONE change in what main
does by itself: `directorStatus` may now save a setting, the single
listed chat model of a row with none chosen (7.4). The patch names the
model only, never the key (`setDirectorSettings` keeps the key and its
binding for a patch without one); nothing is saved when a model is
already chosen, when two or more are listed, or when the row's address
changed while the list was being asked. Only the address is compared,
never anything of the key. Requests to a model server, counted by a
reviewer against `67de5d0`: opening the Director tile, one status, as
before; pressing Direct, one status more than before; the window
regaining focus while the chosen row is ready, none; while it is not
ready, at most one in 10 s. Each status asks both rows, so a saved hosted
key goes to its own saved host on such a focus even when the chosen row
is Ollama (`docs/SECURITY.md` §22).

**The session's decisions.** Eight were told to you in plain words on
2026-12-18 and 2026-12-19, and you have not answered on them, so they
stand as the session's, built as described: **Beat sync, One photo and
Film strip build on the next free video track above your clips, adding
one if needed**, instead of refusing or sliding the shots later (7.1,
7.3); **with exactly one model loaded and none chosen, the app uses that
model and saves it**, and with two or more it still asks (7.4); **the
new Stops on Direct and Find graphics stop the waiting and place
nothing**, and the model server may go on working for a while (7.11,
7.12); **the Depth / Parallax tile gets clearer words only, no new
button** (7.18); **with more than twelve photos and no model, the
Director spreads its twelve across the whole set** (7.6); **a reel is
never built on a hidden track** (7.1); **the length words appear only
when the ad is really shorter than asked** (7.19); and **stopping Find
graphics inside a clip card reads "stopped", not "could not be found"**
(7.12). The decisions behind every item, D1 to D26, are in the build's
script, `tests/output/_session-keep/round7-build.js`.

**How it was built and checked.** One build workflow of eight Opus
agents (three builders in turn, four reviewers, one of them a mutation
reviewer running 74 named mutations, and a fixer), then a follow-up of
three Opus agents (a builder, a reviewer with 13 more mutations, a
fixer). What the mutation reviewers found
uncaught was either fixed with a new test or shown equivalent (a raced
wait rejects at the Stop before any later check runs). The follow-up
took what the build had left to the session: a hidden track is skipped
(by the reels and by every overlay); One photo's result names its lane,
without its em dash; the reel's own bakes say nothing for a photo that
is gone; a Stop inside a clip card reads "stopped"; the length words wait
for more than a beat; the one-model save checks the address; Strip
flashes waits like its siblings; and ", without depth" is only for a
bake that failed or did not run.

The session's own checks, 2026-12-19: typecheck exit 0; the full suite
alone exit 0, 588 files passed, 6 skipped; 9,322 tests passed, 70
skipped, 264.56 s; 30 planted bugs of the session's own, 29 caught by a
real test failure, every file restored, and the one not caught is
equivalent (`addTrack` already refuses at the track ceiling); `npm run
build` exit 0. In the harness page at 1440x900: the census 1,388 rows
checked, none missing, 15 skipped, the size held; the overlap check: 147
states, nothing overlapping, covered, cut off or sideways at 1100x680,
1440x900 and 1920x1080. On the real page, through the store's own
actions and the real buttons: the lanes (V2; a hidden V2 skipped for a
new V3; no fourth track on a rebuild; One photo on V4; Film strip on V5),
the Director's words with 30 photos, the wait lines, the tiles' words,
the reframe X cancelling its job, and the Model box (no save while
typing, one on leaving, no key in the patch).

CI run 50437746358 for `4577b36` went green at the first attempt on both runners, windows-latest and macos-15.

What that run showed: it started 2026-12-19T03:28:05Z and ended
03:43:35Z. The windows-latest job (155626381421) and the macos-15 job
(155626381680) both succeeded; the installer and draft-release jobs were
skipped, as on every push (they run on a manual run or a tag): nothing
was built to install, and nothing is released. The Windows job carries 17
annotations, three of them warnings that are readings, not failures
("nonLatinPath: the readings by full path", "queue:
export-held-file-rename", "nonLatinExport: the readings"), the same three
as in Rounds 5 and 6. The Mac job carries 16, one a warning that is Round
6's reading ("importHeic: the reading": the copy 30x60, red on top, blue
at the foot, 186 ms). No failure annotation on either. The new render
check, `tests/integration/reelLane.int.test.ts`, is in the suite both
runners ran. The jobs' logs need a sign-in, so the run's own test totals
were not read; the totals above are the session's local run.

**Known edges, left on purpose.**

- 7.1: Beat sync's reel and One photo's reel are two makers, so building
  both under one song stacks them, and the upper one covers the lower.
- 7.4: the one-model pick trusts the name filter: a server whose only
  model is, say, a speech or moderation model with an unusual name would
  have it picked, and Direct then fails with the server's own refusal.
  Only the address is compared before the save. A focus refresh while the
  chosen row is not ready asks both rows, so a saved hosted key goes to
  its own saved host, at most once in 10 s.
- 7.5: the Auto line's "Without a model, <recipe>" can differ from what
  Direct falls back to when a model is ready and the eyes see people only
  during Direct.
- 7.10: transcribing only the song's section, a Stop for the stems split
  and a Stop while the beats are read are not built (the last is older
  than this round: the tile waits for main's answer, then says its one
  line).
- 7.11, 7.12: main is not told of a Stop. A request already sent runs to
  its own end there (up to 180 s a post, and a post can be sent twice), so
  a local model server may stay busy and a Direct or Find pressed again
  right away can wait behind it.
- 7.12: a Stop keeps none of the graphics already found.
- 7.13: no X while the face finder downloads (main has no cancel for that
  download).
- 7.15: `validate2.ts`'s other older messages keep their wording, em
  dashes included.
- 7.19: the length line's allowance is the gap between the grid's beats
  where the ad ends, which can be wider than one beat where no beat was
  detected.
- Strip flashes' wait line is built but its tile is hidden for 0.1.

**Not checked by the session.** Nothing in real Electron, on the
installed app, or on Windows by hand. No real model server: the one-model
save, the focus refresh and an address changed while a list is out are
the tests'. No real Stop of Direct or of Find graphics against a slow
model (in the harness a Direct ends within a frame, so its Stop could not
be pressed in flight; it is the tests'). No real depth bake failing. No
real transcription of a song stopped half way. Strip flashes' wait line
on screen (the tile is hidden for 0.1).

**Only a person can check**: your steps are in `docs/CHECKLIST.md`, rows
14a, 15j, 27a, 29w to 29y, 31b, 31c and 32c to 32g, and the new words in
12, 15, 15a, 29a, 29l and 31.

**Found, not built** (siblings for a later round):

- Transcribing only the song's section for Cut to the words.
- A Stop for the stems split.
- A Stop while the beats are read (older than this round). *(2026-12-22:
  both end the build's wait at once, Round 10's 10.21, `0d60f11`; the work
  in main still runs to its end.)*
- A Stop while the face finder downloads.
- Keeping the graphics already found when Find graphics is stopped.
- A one-model pick that does not trust the name filter alone.
- An Auto line that matches Direct's fallback when the eyes see people
  only during Direct.
- Comparing more than the address before the one-model save.
- A length allowance of one beat where no beat was detected.
- Two makers under one song that do not stack.

## Round 8: the Library, the window and the app's folder

About 3 days. What the owner will notice: Stickers and props drop at sticker size and are not copied each time. Sounds stop when another is clicked. An empty search says so plainly, with no folder paths. Remove asks first. The window fits a small Windows laptop. The developer clock and developer tools are gone from the public build. The app's hidden folder stops growing forever. *(2026-12-19: not what was built. Only the View menu's Toggle Developer Tools item and its shortcut are gone from the installed app; the tools are not locked, and the public 0.1.0-beta.1 still has both. A sticker or prop dropped on the picture now lands whole, at its own size (scale 1), not at a smaller sticker size: the app has no sticker size, and a smaller one waits on your answer. And the folder does not stop growing: the launch clean-up takes only three kinds of file the app rebuilds by itself, so downloads, split songs, card pictures, voice-overs and converted stills still pile up. See the record at the end of this section.)* *(2026-12-21: you answered, "your question land smaller ( visible resizing box)", and Round 9 built it: a sticker or prop from the Library now lands at 40%, the session's size, on the picture and on the timeline, with its resizing box showing.)*

### 8.1 An emoji or prop dropped on the picture covers the whole frame, cropped

- How bad: stops a first-time person. Size of the fix: half a day.
- What a person meets: A dropped sticker is blown up to fill the tall frame and cropped, wherever you dropped it.
- Where: Library, dragged onto the picture
- The fix: Land stickers and props at sticker size, ideally where they were dropped.
- Where it was seen: dropHandlers.ts dropOnCanvas applies 'fill'; dropIntent.ts.

### 8.2 Library opens on Stickers, now the drawer with the least in it

- How bad: stops a first-time person. Size of the fix: under an hour.
- What a person meets: A new person opens the Library onto twelve pack rows (eleven 'Coming soon'), then 'Nothing here' and a folder path. Graphics, the drawer that works with nothing downloaded, is last. Hints still promise sticker downloads.
- Where: Library, first open
- The fix: Open on Graphics while the library is empty, and take 'stickers' out of the hints while packs are held. This reverses the owner's own choice, so ask first.
- Where it was seen: Library.tsx initialKind and DRAWERS; panels.tsx:39-41; tools.ts:142; pack.ts:298-311; WINDOW.md §7.6.

### 8.3 After installing the library, the new tiles sit below twelve pack rows

- How bad: stops a first-time person. Size of the fix: under an hour. Needs the running app to confirm.
- What a person meets: The pack list stays open after the install, so the new tiles are probably below the fold and the install looks like it did nothing.
- Where: Library after Get on Asset library
- The fix: Fold the held rows into one line, or close the list after a successful install.
- Where it was seen: Library.tsx auto-open latch; PackList.tsx:58-65; pack.ts 12 entries.

### 8.4 On a small Windows laptop the window opens taller than the screen

- How bad: stops a first-time person. Size of the fix: under an hour. Needs the running app to confirm.
- What a person meets: Every launch opens at a fixed large size, with the timeline and EXPORT strip under the taskbar until you maximise.
- Where: Window at launch, Windows
- The fix: Fit the first size to the screen's work area, or maximise when it is smaller.
- Where it was seen: index.ts:158-163; no screen code (grep).

### 8.5 Each emoji or prop drop adds another copy to the Media pool, named by a code

- How bad: gets in the way. Size of the fix: under an hour.
- What a person meets: Dropping the same emoji three times adds three pool items named like '2764'. A pool file with the same name as a Library item can be placed instead.
- Where: Library stickers and props; Media pool
- The fix: Reuse by the library file, and store the Library's own name.
- Where it was seen: store.ts placeLibraryAsset name match; ipc.ts assets:place; place.ts placeableName; scan.ts:352.

### 8.6 Clicking sounds plays them on top of each other with no way to stop

- How bad: gets in the way. Size of the fix: under an hour.
- What a person meets: Clicking down the SFX list stacks sounds, and a long one keeps playing after the Library closes.
- Where: Library > SFX
- The fix: One shared player: a new click replaces the sound, a second click on the same row stops it.
- Where it was seen: Library.tsx sfx Tile onClick creates a new Audio each time; unmount clears only the audition.

### 8.7 An empty search says 'Nothing here.' and offers a download or a folder path

- How bad: gets in the way. Size of the fix: under an hour.
- What a person meets: Searching 'heart' in Stickers finds nothing and offers a download of Coming soon packs, or shows a raw folder path. The Transitions drawer on a fresh install also ends with a folder path, and its hint says drag where a click works.
- Where: Library drawers; Shelf > Transitions
- The fix: Say 'No matches for "heart" in Stickers', drop the folder-path line everywhere, write 'sounds' and fix the hint.
- Where it was seen: Library.tsx empty block; scan.ts:168-179, 346-355; catalog.ts searchCatalog; tools.ts:194.

### 8.8 Remove deletes a pack at once, with no question

- How bad: gets in the way. Size of the fix: under an hour.
- What a person meets: One press deletes the pack. A held sticker or sound pack cannot be downloaded again, and the project's stickers and wipes from it go missing.
- Where: Library > Asset packs > Remove
- The fix: Ask before removing, and say when a held pack cannot be fetched again yet.
- Where it was seen: PackList.tsx:118-122; packs.ts:141-153; ipc.ts:919-927; pack.ts:311; plan.ts:1197-1204, 1291.

### 8.9 The app's folder grows forever

- How bad: gets in the way. Size of the fix: half a day.
- What a person meets: Over weeks, downloads, split songs, card pictures, steady data and converted stills pile up in a hidden folder that nothing shows or cleans, and a laptop disk fills with no visible cause.
- Where: The whole app's hidden folder
- The fix: At launch, sweep files untouched for 30 days from the caches that are rebuilt on demand. Keep downloads and voice-overs.
- Where it was seen: Sweeps only at ipc.ts:263, 1537 and momentFrames.ts:118; none in titles.ts:93, 107, stems.ts:76-78, steady.ts, place.ts, imports.ts:81, download.ts:63-65.
- *(2026-12-17: Round 2 (2.2, 2.16) settled one part: an export's own copies of cards (`titles/e-<id>-<n>`) and its caption pictures (`caption-bake/<id>/`) are removed when the export ends, at the next export for a stopped one, and at launch after a week (`src/main/render/exportPrep.ts`). An edit's own cards, 0.1.0-beta.1's `<clip>-export` cards, downloads, split songs, steady data and converted stills are unchanged. Built for 0.1.0-beta.2, not released.)*

### 8.10 Steady shows nothing in the preview, then the export comes out zoomed in

- How bad: gets in the way. Size of the fix: under an hour.
- What a person meets: The preview still shakes, and the export is framed tighter than anything you saw, which can crop a title or face at the edge.
- Where: Trimmer > Steady
- The fix: Say by the switch that the export smooths the clip and zooms in slightly.
- Where it was seen: SteadyToggle.tsx:21-26; no steady in Preview.tsx; steady.ts:55-58 optzoom=1.

### 8.11 The pack row keeps a Cancel button after the install finished

- How bad: looks unfinished. Size of the fix: under an hour.
- What a person meets: After the library installs, the row stays busy with a full bar and a Cancel that does nothing, for a few seconds.
- Where: Library > Asset packs
- The fix: Clear the busy state as soon as the install reports done.
- Where it was seen: packs.ts:106-133; ipc.ts:895-910; maskTags.ts.

### 8.12 A developer build clock sits in the title bar

- How bad: minor. Size of the fix: under an hour.
- What a person meets: Every build shows a bare time like '14:32:07' in the header, with a tooltip meant for a developer.
- Where: Header
- The fix: Show it only in development, or move it to Settings > About.
- Where it was seen: App.tsx:131-136, 201; electron.vite.config.ts:13.

### 8.13 The View menu offers Toggle Developer Tools in the public build

- How bad: minor. Size of the fix: under an hour.
- What a person meets: A stray shortcut opens a confusing inspector panel over the editor.
- Where: View menu
- The fix: Add it only in development.
- Where it was seen: menu.ts:293-296.

### 8.14 Mask transitions ignore a click while the built-ins apply on click; two fonts are listed twice

- How bad: minor. Size of the fix: under an hour.
- What a person meets: The built-in transitions apply on a click; the 412 that look the same below them do nothing. Kanit and Poppins each appear twice.
- Where: Library > Transitions, Fonts
- The fix: Apply a mask on click like a built-in, and list each font family once.
- Where it was seen: Library.tsx Tile vs BuiltInTransitionTile; packFonts.ts; catalog.ts:195-207.

### 8.15 An offline pack download shows a sentence about model servers

- How bad: minor. Size of the fix: under an hour.
- What a person meets: Offline, Get fails with a line about checking a model's server.
- Where: Library > Asset packs
- The fix: Say the pack could not be downloaded; check the internet connection.
- Where it was seen: main/assets/packs.ts download(); errorText.ts NO_ANSWER; packs.ts:125.

### 8.16 A stalled pack download freezes for minutes, then likely fails with a bare word

- How bad: minor. Size of the fix: under an hour. Needs the running app to confirm.
- What a person meets: The bar stops for about five minutes, then probably shows just 'terminated'.
- Where: Library > Asset packs during Get
- The fix: Abort after about 60 seconds with no data, saying the download stopped responding.
- Where it was seen: packs.ts:42 DOWNLOAD_TIMEOUT_MS, single timer; no 'terminated' rule in errorText.ts. Undici's timeout was not measured.

### 8.17 The pack refresh button says 'Check for newer packs' but cannot find any

- How bad: minor. Size of the fix: under an hour.
- What a person meets: The tooltip promises newer packs; it only checks whether a held pack was released.
- Where: Library > Asset packs header
- The fix: Retitle 'Check which packs are available'.
- Where it was seen: PackList.tsx:37-43; packs.ts listPacks.

### 8.18 A failed catalogue scan retries in an endless loop while the Library is open

- How bad: minor. Size of the fix: under an hour.
- What a person meets: The error flickers with the spinner without end, and each failure is written to the log.
- Where: Library
- The fix: Do not retry on its own after an error; Rescan stays the retry.
- Where it was seen: Library.tsx load effect; catalog.ts:119-131; errorText.ts:320-324.

### 8.19 The crash dialog says the window closed, but it stays open and blank

- How bad: minor. Size of the fix: under an hour.
- What a person meets: After the page dies, a dialog says the window closed; after OK the empty window is still there.
- Where: Renderer crash dialog
- The fix: Reload the window after the dialog (the recovery bar then offers the autosave), and word the dialog to match.
- Where it was seen: index.ts:285-294; crashWords.ts:15.

### 8.20 'Check now' gives no sign that it is checking

- How bad: minor. Size of the fix: under an hour.
- What a person meets: The button only greys out for up to ten seconds.
- Where: Settings > Updates
- The fix: Show 'Checking…' while it runs.
- Where it was seen: SettingsPanel.tsx:493-495; update.ts:46.

### 8.21 Some buttons appear only on mouse hover, so touch cannot reach them

- How bad: minor. Size of the fix: under an hour. Needs the running app to confirm.
- What a person meets: On the Surface's touch screen, the pool's Transcribe button, the X on a saved export setting and fade grips stay invisible.
- Where: Media pool, EXPORT saved settings, timeline fades
- The fix: Show them on keyboard focus too, and faintly on touch devices.
- Where it was seen: MediaPool.tsx:736; ExportStrip.tsx:406; FadeHandles.tsx:135.

### Round 8: the record (2026-12-19)

Commit `3b8b1b6`, pushed to main 2026-12-19 (51 files, 3,561 lines added,
233 removed: 26 source files, 24 changed and two new,
`src/main/cacheSweep.ts` and `src/main/windowFit.ts`; and 25 under
`tests/`, 15 changed, `tests/fixtures/ui-census.json` among them, and ten
new test files: `tests/assetPackFailures.test.ts`,
`tests/cacheSweep.test.ts`, `tests/placedName.test.ts`,
`tests/windowFit.test.ts`, `tests/renderer/buildClockDevOnly.test.ts`,
`tests/renderer/hoverOnly.test.ts`, `tests/renderer/libraryRound8.test.tsx`,
`tests/renderer/packInstallRow.test.ts`,
`tests/renderer/packRowRemoveAsks.test.tsx` and
`tests/renderer/placeLibraryAssetStore.test.ts`). Its parent is `5a4eec1`,
Round 7's docs record. Built for the next version, 0.1.0-beta.2: the
public 0.1.0-beta.1 has none of it, and nothing is released. Your words:
"go ahead with the round 8 please" (2026-12-19). The round was
authorised, built and committed on 2026-12-19. You have not tried
anything of this round yourself: nothing of it has been tried on the
installed app or on Windows by a person.

Nineteen items were built, 8.9 only partly; 8.2 changed only its words,
and 8.10 was already done.
Item by item:

- 8.1: a Library sticker or 3D prop dropped on the picture lands the way a
  drop on the timeline does: whole (contained), centred, scale 1, at the
  playhead, on the top unlocked video track, with no fill and no
  Fill the frame / Picture in picture / Blurred background chip
  (`canvasDropRoute` answers a new route, `'overlay'`, and
  `canvasDropChip('overlay')` is false, `src/shared/dragPayload.ts`;
  `dropOnCanvas` in `src/renderer/src/dropHandlers.ts` changed only its
  comment). On a tall frame an emoji is as wide as the frame. A pool
  photo, a pool video, a title and any other Library file still fill and
  get the chip. Not built: a smaller default size, and landing where it
  was dropped. A Library sticker that is already in the Media pool and is
  dragged from the pool onto the picture still goes the pool's way
  (filled, with the chip). *(2026-12-21: scale 1 is superseded. You
  answered "your question land smaller ( visible resizing box)", and
  Round 9 (`eac881c`) lands it at 40%, the session's size, on the picture
  and on the timeline.)*
- 8.2: the drawer did NOT change: the Library still opens on Stickers.
  The session asked whether to open on Graphics; you did not answer that,
  and said you will hand-pick the stickers ("i know we have done it before
  but now direct me to sticker pack folder ill hand pick them after the 8
  round plan"), so your earlier choice stands. Only words changed: the
  Library tile's hint (`src/renderer/src/components/shelf/tools.ts`) and
  the package button's tooltip (`ASSET_PACKS_TITLE`, `Library.tsx`).
- 8.3: in the pack list, every held pack that is not on disk folds into
  ONE row (`HeldRow`, `src/renderer/src/components/PackList.tsx`). Its name
  is counted from the packs (`heldPacksName`, `src/shared/assets/pack.ts`);
  under it the names, joined by commas and cut to two lines (all of them in
  its tooltip), and one greyed "Coming soon". An installed held pack keeps
  its own row with Remove, and a released pack is no longer held. So
  today's list is two rows: the Asset library and the folded row. The list
  is not closed after an install.
- 8.4: the first window is fitted to the primary screen's work area (the
  screen less the taskbar) by a new pure function, `fitFirstWindow`
  (`src/main/windowFit.ts`), called from `createWindow` in
  `src/main/index.ts` with the design (1400 x 900, floor 1100 x 680) and
  `screen.getPrimaryDisplay().workArea`. A work area that fits gets the
  design back unchanged with no place set, so every screen that fitted
  before opens exactly as before. Otherwise the size and the floor are cut
  to the work area, the window is centred in it, and it is maximised
  before it is shown when the work area is smaller than the floor either
  way. Pinned by tests: 1536 x 816 (1920 x 1080 at 125%) gives 1400 x 816;
  1368 x 864 gives 1368 x 864; 1280 x 672 (1920 x 1080 at 150%) gives
  1280 x 672, with the floor cut to 672, maximised. No size or place is
  remembered, and only the primary display is read.
- 8.5: one pool item per Library file. Main's `assets:place`
  (`src/main/ipc.ts`) names the placed file by its catalogue entry
  (`placedName`, `src/main/assets/place.ts`): an emoji by its character
  instead of its code (it was, for example, "1F525"), a prop by its word, a
  sound by its title; a file with no entry keeps its file's name. The
  store's `placeLibraryAsset` (`src/renderer/src/store.ts`) always asks
  main, then reuses a pool item only when it is marked as a Library item,
  of the same kind and at the SAME PATH; the name is never matched. So
  three drops make one pool item, and a file of yours with the same name
  is never placed instead. An older project's item named by a code is
  found by its path and keeps its name.
- 8.6: one sound at a time (`Library.tsx` holds one player). A click plays
  a sound and its row shows "■" with the tooltip "Stop"; a click on
  another sound replaces it; a click on the playing row stops it;
  switching drawer, the audition ending (the dock's X) and leaving the
  Library stop it. The row's highlight follows the file's path, not its
  name. The Trimmer dock's own waveform play is a second player and did
  not change.
- 8.7: a search that empties a drawer says so with nothing under it, and
  an empty drawer with no search says where its files come from, with
  "Get <noun> →" under it while the pack list is closed (`Library.tsx`).
  "Nothing here." and every "Looked in <folder>" line are gone. The
  Transitions tile's hint says a click applies one (`shelf/tools.ts`).
  Not traced for every folder shape: the catalogue's own error line and a
  font tile's error tooltip.
- 8.8: Remove asks first, in the row (`PackRow`, `PackList.tsx`). Only
  "Remove it" removes. The first-run setup card draws the same row, so it
  asks there too (proven by its source, not by a state of its own in the
  overlap check).
- 8.9: ONLY PARTLY ANSWERED. A new launch clean-up,
  `src/main/cacheSweep.ts`, is started once at launch from
  `src/main/ipc.ts` (`sweepIdleCaches(userData, IDLE_CACHE_MS)`, 30 days).
  It removes only three things, each when not modified for 30 days:
  (a) `steady/<24 hex>.trf`, a steadied clip's motion analysis: a missing
  one is analysed again at the next export, and `src/main/render/steady.ts`
  now touches a file's times when it reuses it, so 30 days means unused;
  (b) `moments/<24 hex>/`, a moment's pulled frames: renamed first to a
  `.pulling-` name, then removed; a folder that will not rename is left
  whole, and a missing one is pulled again; (c) in `converted/`, only a
  stray `.part` that a quit left mid-write
  (`<copy>.jpg|png.<digits>-<1 to 6 letters or digits>.part`), never a
  converted copy. An export waits for the steady sweep before it analyses,
  a moment's pull waits for the moments sweep, nothing waits for the
  converted one, and the window never waits. Not swept, on purpose:
  titles, raster, stems (split songs), voice, voiceover, downloads, url,
  the converted copies, the `.sips.png` leftover, helper-cache, models,
  python, assets, tools, autosave and `~/.cache/forge`. So the folder
  still grows from everything a project points at, and nothing shows you
  how big it is. (`moments/` was already kept under 2 GB by its own rule;
  thumbnails, waveforms and proxies are not written to disk by main.)
- 8.10: ALREADY DONE before this round (since `5653bad`): while Steady is
  on, `SteadyToggle.tsx` says under the switch that it is applied when you
  export and zooms in. Nothing changed.
- 8.11: while main finishes an install, the pack's button is greyed and
  reads "Finishing…", with no Cancel that does nothing (`packButton`,
  `src/shared/assets/pack.ts`). The page's install
  (`src/renderer/src/packs.ts`) clears the row's busy state in the same
  step that writes main's answer, before the catalogue's rescan, so the
  row shows Remove at once. The download itself never reports "done"
  (`src/main/assets/packs.ts` sends no fraction at its last piece), so
  "Finishing…" cannot show before the checksum and the unpack.
- 8.12: the header's build clock and its tooltip are drawn only in
  development (`App.tsx`, `import.meta.env.DEV`). The production build's
  files do not contain the tooltip's words (checked).
- 8.13: View > Toggle Developer Tools is in the menu only when the app is
  not packaged (`viewSubmenu(state, send, developer)` in
  `src/main/menu.ts`, called with `!app.isPackaged`).
- 8.14: every transition tile, a library wipe's too, applies on a click
  to the selected clip through one handler (`applyBuiltInTransition`), or
  says "Select a clip first, then click a transition to apply it."; both
  tiles have the same tooltip, with no em dash. The Fonts drawer shows one
  tile per family (the catalogue keeps every file), and the Fonts chip
  counts families. A library wipe's tile is not reachable by keyboard.
- 8.15: a failed pack download says which pack and what to do, in main's
  own words (`src/shared/assets/pack.ts`, thrown by `download` in
  `src/main/assets/packs.ts`): one sentence when the network failed,
  another when the storage refused or sent no body.
- 8.16: a minute with no bytes (before the answer or between two pieces)
  ends the download, and each piece restarts that minute, so a slow
  download that keeps moving is not stopped. The whole download's own
  30-minute limit has its own sentence. Nothing retries by itself.
  `src/shared/errorText.ts` reads a WHOLE message "terminated" or "other
  side closed" as its existing no-answer sentence, for every caller.
- 8.17: the pack list's refresh button reads "Check which packs are
  available", as its tooltip and its accessible name.
- 8.18: the Library asks for the catalogue by itself only while there is
  none, none is being read and the last read did not fail
  (`scansOnItsOwn`, `Library.tsx`). After a failure the error stays, and
  Rescan asks again.
- 8.19: the crash dialog (`src/main/crashWords.ts`) says the window
  "stopped", and after it the window's page is loaded again
  (`render-process-gone` in `src/main/index.ts`): the window leaves full
  screen first, because the fresh page would not know it is in it. Not
  for a clean exit, and not within 60 seconds of the last reload
  (`afterCrash`): then the dialog says to quit and reopen, and nothing is
  reloaded. The fresh page lists the exports main still runs, and its
  recovery bar offers the autosave.
- 8.20: Settings > Updates' button reads "Checking…" while a check runs
  (`UPDATE_CHECKING`, `src/shared/update.ts`), "Check now" otherwise.
- 8.21: the Media pool's Transcribe button (on a file with no transcript,
  `MediaPool.tsx`) and the X on a saved export setting (`ExportStrip.tsx`)
  show on keyboard focus and, faintly (60%), on a device with no hover:
  classes only, `focus-visible:opacity-100 [@media(hover:none)]:opacity-60`.
  The fade grips did not change. A test walks the page's source and
  requires both classes on every such hover-only control.

**The on-screen words**, exactly (… is the one ellipsis character):

- A sticker dropped on the picture: no words; the chip is not shown.
- Library tile's hint: "Stickers, props, transitions, titles, sounds,
  fonts and graphics" (was "Stickers, props, transitions, titles, sounds
  and fonts — and packs of more"). Package button's tooltip: "Asset packs:
  get or remove the asset library" (was "Asset packs — download more
  fonts, transitions and stickers"). Transitions tile's hint: "Wipes and
  blends: click one for the selected clip, or drag it onto a clip" (was
  "Wipes and blends to drag onto a clip").
- A search that empties a drawer: `No matches for "<the words>" in
  <Drawer>.`, the drawer as its chip reads (Fonts, Props, Stickers,
  Transitions, Titles, SFX, Graphics). An empty drawer: "Emoji come with
  the asset library." (Stickers), "3D props come with the asset library."
  (Props), "Titles come with the asset library." (Titles), "Sounds come
  with the asset library." (SFX), "More fonts come with the asset
  library." (Fonts), "More transitions come with the asset library."
  (Transitions, unchanged), and under it "Get <noun> →" ("Get sfx →" now
  reads "Get sounds →"). Removed: "Nothing here." and "Looked in
  <folder>".
- A sound's row: "■" with the tooltip "Stop" while it plays; otherwise
  "▶" and "Play and show in the trimmer".
- A transition tile's tooltip: "<name>: click to apply it to the selected
  clip, or drag onto a clip" (the built-ins' was "<name> — click to apply
  it to the selected clip, or drag onto a clip", a library wipe's "<name>
  — drag onto a clip to apply it").
- A placed Library file's name in the pool: an emoji's character (was its
  code), a prop's word ("fire", was "fire 3d"), a sound's title.
- The pack list: the folded row "10 sticker packs and 1 sound pack", the
  eleven names under it and one greyed "Coming soon"; Remove's question
  "Remove this pack? Clips made from its files may go missing." (for an
  installed held pack "Remove this pack? It cannot be downloaded again
  until it is released."), with "Keep it" and "Remove it"; "Finishing…";
  the refresh "Check which packs are available" (was "Check for newer
  packs").
- A failed download: "<name> could not be downloaded. Check the internet
  connection, then try again." (the network); "<name> could not be
  downloaded right now. Try again later." (a refusal or no body); "<name>
  stopped downloading: nothing arrived for a minute. Check the internet
  connection, then try again." (a stall); "<name> took too long to
  download. Check the internet connection, then try again." (the
  30-minute limit). They read "Nothing answered. If a model on this
  computer was asked, …" and "Something went wrong. …" before.
- The crash dialog's title: "The window stopped unexpectedly" (was "The
  window closed unexpectedly"). Its body when the window opens again: "The
  window will open again when you press OK. While a project has unsaved
  changes, the app keeps a copy of it every minute, and the window offers
  to bring that copy back. Changes from the last minute may be missing."
  When it does not: "Quit and reopen the app. While a project has unsaved
  changes, the app keeps a copy of it every minute, and when it next opens
  it offers to bring that copy back. Changes from the last minute may be
  missing."
- Settings > Updates: "Checking…".
- Gone from the installed app only: the header's clock (a time such as
  "14:32:07") with its tooltip, and View > "Toggle Developer Tools" with
  its shortcut. Both are still there in development.

**The project file, the settings and main.** No new field in the project
file and none in the settings file. No new IPC channel, preload method,
host, link, log line (no console line added anywhere in `src`) or
program. `src/main` changed in `assets/packs.ts`, `assets/place.ts`,
`crashWords.ts`, `index.ts`, `ipc.ts`, `menu.ts` and `render/steady.ts`;
`cacheSweep.ts` and `windowFit.ts` are new. Main imports `screen` from
Electron for the first time (`index.ts`, read once for the primary
display's work area) and `app` in `menu.ts` (for `app.isPackaged`). What
main now does by itself that it did not:

- the launch clean-up's three removals (8.9), the only new deletions in
  main, and the touch of a reused motion file's times;
- the first window read against the primary screen's work area (8.4);
- the window's page loaded again after its process is gone (8.19), once,
  not within a minute, never for a clean exit, out of full screen first;
- a pack download ended after a minute with no bytes (8.16).

**The session's decisions.** Ten choices are the session's. The first
five were told to you in plain words on 2026-12-19, and you have not
answered on them; the other five are told to you with this record:

1. A sticker or prop dropped on the picture lands WHOLE at scale 1, not at
   a smaller sticker size: the app has no sticker size anywhere, and a
   smaller default is a look the session left to you. Landing at the drop
   point is not built either. *(2026-12-21: you answered "your question
   land smaller ( visible resizing box)"; Round 9 built it at 40%, the
   session's size, on the picture and on the timeline.)*
2. The Library keeps opening on Stickers; only its hints changed.
3. The held packs that are not installed fold into one row that still
   reads "Coming soon".
4. The launch clean-up takes only three kinds of file that the app
   rebuilds by itself, after 30 days unused. Everything a project can
   point at is left alone, so the folder still grows.
5. After a crash the window opens again by itself on OK, once, and not
   again within a minute.
6. Before that reload the window leaves full screen.
7. The clean-up does not take the `.sips.png` leftover of a HEIC
   conversion (a real converted copy of an oddly named photo can have the
   same shape of name), and does not read a cache folder that is itself a
   link.
8. The pack list is not closed after an install: the fold is the whole
   answer to 8.3.
9. The fade grips on the timeline are unchanged (8.21).
10. Nothing retries a failed download by itself, and a failed Library
    scan is not asked again by itself.

**The one question that waits on you**: do you want stickers to land
smaller, and roughly how big? Not answered yet. *(2026-12-21: answered:
"your question land smaller ( visible resizing box)". Round 9 built it at
40%, the session's size, on the picture and on the timeline.)* The decisions behind every
item, D1 to D24, are in the build's script,
`tests/output/_session-keep/round8-build.js`.

**How it was built and checked.** A plan workflow of five Opus agents
(four readers and a critic, read-only), then a build workflow of eight
Opus agents (three builders one after another, three reviewers, a
reviewer who planted bugs, and a fixer; 0 errors). The fixer handled 21
reviewer points: 4 fixed (three with a mutation-checked test; the
full-screen exit before a reload with none, and the real-Electron probe
checked it), 3 not real, 14 left as notes: two were then closed by the
session's own edits (1 and 2 below), and the rest are in the known edges
below or were about these docs. No follow-up
workflow was needed.

The session's own five edits on top of the build, all in `3b8b1b6`:

1. `cacheSweep.ts`: a `steady/`, `moments/` or `converted/` folder that is
   itself a link is not read (with a test).
2. `src/main/assets/packs.ts`: the download never reports progress exactly
   1 (with a test), so "Finishing…" cannot show early.
3. `tests/windowFit.test.ts`: the 1536 x 816 case, found by a planted bug
   the build's tests missed.
4. `tests/fixtures/ui-census.json`: one row's count corrected (the library
   transition tile's row counts 1), found by the census on the real page.
5. `PackList.tsx`: the folded row's name wraps instead of being cut
   ("10 sticker packs and…").

The session's own checks, 2026-12-19: typecheck exit 0; the full suite
alone on the final tree exit 0, 598 files passed, 6 skipped; 9,427 tests
passed, 70 skipped. 66 planted bugs of the session's own: 65 caught at the
first run, every file restored (checksums equal before and after); the one
not caught was a real gap in the tests (the first window's height not
checked when the width fits), the session added the 1536 x 816 case, and
it is caught since: 66 of 66. `npm run build` exit 0, and in the built
files: no header-clock tooltip words, the touch rule and the focus rule in
the stylesheet, the menu's developer switch in main.

A real-Electron probe (Electron 44.12.1, macOS, the built main, a temp
data folder, run from your Terminal): the first window unchanged on this
Mac (1400 x 900 inside a 1920 x 968 work area); the launch clean-up on
real files removed exactly the old steady file, the old moments folder and
the old stray `.part`, and kept every other file it was given (fresh ones,
near names, a converted copy, the `.sips.png` leftover, and files under
titles, raster, stems, voice, voiceover, downloads and url); a forced
crash showed the reload words and the page came back with its recovery
bar; a second crash within the minute showed the stay words and did not
reload; after the minute, a crash in full screen left full screen and
reloaded; the app then quit without asking.

The harness page: the census missing [] of 1,402 rows (15 skipped) at
1440x900; the overlap check clean on 154 states at 1440x900, 1100x680 and
1920x1080, the seven new states among them. On the real page with real
clicks and keys: the folded row with the app's real pack list, Remove
asking, the no-matches line in all seven drawers, one sound at a time and
every way it stops, one pool item for three drops, and a library
transition applied by a click.

CI run 50562592832 for `3b8b1b6` went green at the first attempt on both runners, windows-latest and macos-15.

What that run showed, read through `api.github.com` without signing in:
the windows-latest job (156016299736) and the macos-15 job (156016299595)
both succeeded; the installer and draft-release jobs were skipped, as on
every push: nothing was built to install, and nothing is released. The
Windows job's three warning annotations are the usual readings, not
failures ("nonLatinPath: the readings by full path", "queue:
export-held-file-rename", "nonLatinExport: the readings"); the Mac job's
one is the usual "importHeic: the reading". No other warning and no
failure annotation on either job. The jobs' logs need a sign-in and were
not read, so the run's own test totals are not known; the totals above
are the session's local run. A green Windows job shows that the
clean-up's tests (the junction cases, the linked-folder case), the window
fit's, the pack download's and the Library's ran there. It does not show
the window on a real small screen, a packaged app's menu, or a crash on
Windows.

**Known edges, left on purpose.**

- 8.1: a Library sticker dragged from the Media pool onto the picture
  still fills, with the chip. *(2026-12-22: it lands small and whole now,
  with no chip, Round 10's 10.11, `0d60f11`.)*
- 8.5: on Windows, a project whose Library path differs only in letter
  case, or that came from another machine, gets one extra pool copy once
  (the path match is case-sensitive); nothing is lost. No test races two
  drops (the code reads as safe).
- 8.6: the Library's player has no `error` listener, so a row could stay
  on "■" after a media error (unlikely for local files).
- 8.8: the row's question is hidden, not reset, when the row stops being
  a Remove; no way was found to see it again without a press.
- 8.3: `heldPacksName` could write "library pack(s)" if a library pack
  were ever held (none is).
- 8.9: a Windows program holding a file in a moments folder keeps that
  folder until a later launch (the refusal is a unit test only). Two
  development copies of the app share a data folder with no lock (does
  not reach an installed app).
- 8.14: a library wipe's tile is not reachable by keyboard.
- 8.19: the update notice, the recent list's clean-up and the autosave
  gate are not run again on a reload; a page that keeps crashing reloads
  once a minute, each time after OK; a close question that was open when
  the page died and is answered Save afterwards saves the NEW page's
  project (nothing is lost: only Don't Save discards the autosave); a pack
  install in flight keeps running in main, and the reloaded page does not
  show its progress.

**Not checked by the session.** The installed app, and Windows by hand:
the window on a real laptop at 125% and 150% and on the Surface; the
packaged app's View menu; the faint buttons on the Surface's touch screen
and Tab focus. A real drag of a sticker or prop onto the picture in the
running app (the route is the tests' and the render check's: the check in
`tests/integration/reframeFill.int.test.ts` builds the clip's transform
from the shared route and chip functions, not by calling `dropOnCanvas`).
A real failed, refused or stalled download (no request was made; how the
network layer behaves on an abort in Electron 44 is not measured), and a
real install of the asset library ("Finishing…", then Remove). A crash
while an export runs, while a close question is open, or while a pack
installs; a crash on Windows. The real size and age of anybody's app
folder (the app's real data folders were never read). Which weight of
Kanit and Poppins shows as the family's one tile on each system. The
catalogue's own error line with a folder in it.

**Only a person can check**: your steps are in `docs/CHECKLIST.md`, rows
9b to 9d, 27b, 28c to 28j, 34d, 35g and 35h, and the corrected words in
15b, 23, 28 and 28a.

**Found, not built** (for a later round):

- A smaller default size for a dropped sticker (you were asked; not
  answered), and landing it where it was dropped. *(2026-12-21: the smaller
  size is built in Round 9, on your answer; the drop point is not.)*
  *(2026-12-22: the drop point is built too, on the picture, Round 10's
  10.10, `0d60f11`.)*
- The Library opening on Graphics while the library is empty: your choice
  stands.
- Closing the pack list after an install.
- A remembered window size and place; reading a screen other than the
  primary one.
- A real answer to the growing folder: downloads, split songs, card
  pictures, voice-overs and converted copies are never removed, and
  nothing shows the folder's size. A "storage" view with its own buttons
  would be a new feature, so it is for after the fine-tuning. The
  `.sips.png` leftover is also left.
- The fade grips on a touch screen.
- A keyboard path to a library wipe's tile.
- A Library sticker dragged from the Media pool onto the picture landing
  whole. *(2026-12-22: built, Round 10's 10.11, `0d60f11`.)*
- After a crash reload, the update notice sent again and a pack install's
  progress shown again.
- Resetting the pack row's question when the row stops being a Remove.
- `heldPacksName`'s wording for a held library pack.
- A lock for two development copies sharing a data folder.

## Round 9: heavier work: smooth playback and honest previews

About 3.5 (plus several days if the Windows long-timeline real fix is taken on) days. What the owner will notice: Long edits play smoothly, especially on the Surface. Voice effects are heard in the preview. Clip downloads show real progress. Very long timelines export on Windows. *(2026-12-21: not that last one. The Windows long-timeline fix was never one of the round's items and was not taken on: a very long edit on Windows still says to export it in parts. And "smoothly" was measured only in the session's test page, never on the Surface. See the record at the end of this section.)*

### 9.1 Playback redraws the whole timeline every frame, and each clip keeps its own video player

- How bad: gets in the way. Size of the fix: a day or two. Needs the running app to confirm.
- What a person meets: On long edits (hundreds of clips, one 4K file cut into many pieces), playback probably drops frames and memory grows, especially on the Surface.
- Where: Preview playback on long edits
- The fix: Move the playhead line into a small part of its own and stop clip rows redrawing every frame. Share video players per file and release far-away ones.
- Where it was seen: Preview.tsx:633-744, 2035-2038, 2046; Timeline.tsx:43, 52, 967-1102. Real cost not measured.

### 9.2 Voice effects (Chipmunk, Deep, Phone…) are not heard in the preview

- How bad: gets in the way. Size of the fix: a day or two.
- What a person meets: Picking a voice effect changes nothing when you play; only the export has it, so the menu seems broken.
- Where: Clip right-click > Voice
- The fix: Apply the same effects in the preview's sound mixer: pitch through playback rate, filters for Phone and Radio.
- Where it was seen: ClipMenu.tsx:129-155; voice.ts and plan.ts; no clip.voice in Preview.tsx or audioGraph.ts.

### 9.3 Clip download and Clip it sit at 0% for the whole cut

- How bad: gets in the way. Size of the fix: a day or two (the wording alone is under an hour). Needs the running app to confirm.
- What a person meets: An exact cut can take minutes with the row stuck at 0% and the words 'cutting with ffmpeg', so a slow cut looks stuck.
- Where: EXPORT list rows for range downloads
- The fix: Feed the engine's progress into the bar, or at least show elapsed time; say 'cutting'.
- Where it was seen: download.ts:258-268; store.ts:646.

### Round 9: the record (2026-12-21)

Commit `eac881c`, pushed to main 2026-12-21 (29 files, 2,104 lines added,
151 removed: 15 source files, 13 changed and two new,
`src/shared/render/players.ts` and `src/renderer/src/voiceGraph.ts`; and
14 under `tests/`, nine changed and five new: `tests/players.test.ts`,
`tests/previewVoice.test.ts`, `tests/renderer/inspectorSize.test.tsx`,
`tests/renderer/previewMixer.test.ts` and
`tests/renderer/timelinePlayhead.test.tsx`). Its parent is `277c33e`,
Round 8's docs record. Built for the next version, 0.1.0-beta.2: the
public 0.1.0-beta.1 has none of it, and nothing is released. This was the
last round of this list: all nine are built, none is released. Your words
(2026-12-21): "hey hi how are you? your question land smaller ( visible
resizing box) the packs are not in yet im jsut being lazy ill do it now
lets continue the round 9". They did two things: they authorised the round,
which ended the hold of 2026-12-19, and they answered the one question
Round 8 left with you. The round was authorised, built and committed on
2026-12-21. You have not tried anything of it yourself: nothing of it has
been tried on the installed app or on Windows by a person.

All three items were built, 9.1 in two halves with three faults of the
preview's sound found on the way, and your answer was built as a fourth.

**Measured before building.** The audit had said of 9.1 "Real cost not
measured", so the session measured it first, in its own test page (a
development build, so slower than the installed app; the files are small,
640 x 360). The edit: 300 clips on three tracks, 150 s at 30 frames a
second. It played at about 19 to 20 animation frames a second, where an
edit of 9 clips played at 60. Every clip box on the timeline was redrawn on
every playhead frame. The speed was the same with 2 video players mounted
and with 200, so in that page the redraw was the cost, not the players. The
same script was run again after the build:

| run | clip redraws a second | playhead moves a second | animation frames in 5 s | middle gap | over 33 ms | over 50 ms | worst gap | video players | sound players |
|---|---|---|---|---|---|---|---|---|---|
| before, from the start | 5,760 | 19 | 97 | 50 ms | 83 | 20 | 167 ms | 2 | 100 |
| before, after stepping through the edit | 6,060 | 20 | 102 | 50 ms | 88 | 18 | 117 ms | 200 | 100 |
| before, 9 clips | 270 | 29.8 | 301 | 16.7 ms | 0 | 0 | 17.7 ms | 6 | 3 |
| after, from the start | 0 | 29.8 | 272 | 16.7 ms | 8 | 0 | 34.6 ms | 12 | 24 |
| after, after stepping through the edit | 0 | 30 | 285 | 16.7 ms | 7 | 0 | 35.4 ms | 12 | 24 |

So about 20 frames a second became about 54 to 57. These are the test
page's numbers. They are not the installed app's, and they promise nothing
about the Surface.

Item by item:

- 9.1, the timeline: `Timeline()`
  (`src/renderer/src/components/Timeline.tsx`) no longer reads the playhead
  or whether the edit is playing. A small `Playhead` component in the same
  file holds what moves with it: the line, its head, the drag of the head,
  and the scroll that turns the page. **Mark in** and **Mark out** read the
  playhead at the click. No clip or row component was added, nothing is
  memoised, and the timeline is not virtualised.
- 9.1, the players: still one player for each clip, never one for each
  file. A new pure file, `src/shared/render/players.ts`, says which clips
  keep theirs: the 48 nearest video clips and the 24 nearest sound clips,
  and also any clip that covers the frame, starts within 3 seconds, or
  shapes a clip that is kept (a matte). With **Loop** on, each is counted
  from the loop's start as well. `Preview.tsx` asks twice a second, lets
  the other videos go (pause, take the source away, load, remove) and makes
  one again when it is needed. A sound clip's player is made only while the
  clip is kept; before, every sound clip of the edit had one at once.
  Measured in the page:

  | players (video / sound) | before | after |
  |---|---|---|
  | at the start of the edit | 2 / 100 | 2 / 24 |
  | after stepping through all of it | 200 / 100 | never more than 48 / 24 |
  | back near the start, until that clip's video is ready | 49 ms (its player was kept) | 82 ms (it was made again) |

  An edit of 48 video clips and 24 sound clips or fewer keeps every player,
  as before (held by tests).
- 9.1, opening ahead: while playing, at most 4 of the videos that start
  within 3 seconds are opened early, at their in-point. It is one small
  effect of its own in `Preview.tsx`, marked as removable alone, built last
  and kept because it was measured. Over 10 s of the 300-clip edit, played
  for the first time:

  | | animation frames | frames with a clip under the playhead and no picture ready | frames over 25 ms |
  |---|---|---|---|
  | with it (as built) | 569 | 1 | 32 |
  | with it switched off | 548 | 32 | 54 |

- 9.1, three faults in the preview's sound mixer
  (`src/renderer/src/audioGraph.ts`), found by reading during the plan. All
  three were in the preview only:
  1. A video clip with sound that was deleted and brought back by Undo
     played outside the mix at full volume. Its level, mute, solo, fades
     and ducking did nothing, because the mixer took any player for a clip
     it already knew. Now it knows the player itself, and a clip that is
     deleted or let go is forgotten (`dropPooled`, `Preview.tsx`).
  2. A clip dragged to another track kept its old track's mute, solo and
     duck. Now its level feeds the new track.
  3. A quiet or fading clip began with a very short loud start each time
     its player was made. Now its first level is set at once.

  Seen in the page with a real sound context: after delete and Undo, one
  new source was made (before the fix there was none); after a move to the
  other sound track, the clip's level was disconnected once and the clip is
  on that track.
- 9.2: a clip's voice is heard in the preview, before its level as in the
  export (`setClipVoice` in `audioGraph.ts`, `connectVoice` in the new
  `src/renderer/src/voiceGraph.ts`, the numbers in
  `src/shared/render/voice.ts`).
  - **Phone call** and **Radio** are two filters, a highpass and then a
    lowpass, with the corners the export uses, read from the same preset.
    One constant, `BAND_Q_DB`, sets their width: ffmpeg's default is a q of
    0.707, and Web Audio reads that number in decibels. Read from the
    browser's own nodes, both corners stand at -3.0 dB, as ffmpeg's do.
  - **Chipmunk**, **Bright**, **Deep** and **Monster** are a two-tap delay
    shifter made only of the browser's own nodes. A 440 Hz tone rendered
    through each, in the page, at 48000 (44100 reads the same):

    | voice | wanted | read | off |
    |---|---|---|---|
    | Chipmunk | 682.0 Hz | 678.3 Hz | -0.5% |
    | Bright | 519.2 Hz | 517.8 Hz | -0.3% |
    | Deep | 369.6 Hz | 370.6 Hz | +0.3% |
    | Monster | 290.4 Hz | 292.9 Hz | +0.9% |

    The limit was 3%. A 1000 Hz tone was exact.
  - What stays different from the export for those four: a rougher, slightly
    shaky edge on held notes and music; the sound up to about 35 ms late;
    and on a loud steady tone, where the two taps meet in phase, a rise of
    about 3 dB for 10 ms, so the preview can clip there for a moment. All
    of this is read from numbers: nobody has listened to any voice.
  - A clip with no voice gets no extra node (none was made in the page). A
    voice not asked for in half a second is taken down, so a long talk cut
    into many pieces does not keep one running for each.
  - **The export's sound is unchanged.** It is made by ffmpeg exactly as
    before: the export's voice filters and its plan were not touched, and a
    new test pins the export's text for no voice and for all six.

  The readings are in `docs/EFFECTS.md` §68.
- 9.3: part of a link, and Clip it from a link, now show how far the cut
  is. yt-dlp says nothing while its ffmpeg cuts, but that ffmpeg writes to
  the same pipe, so for a cut only the downloader's arguments now ask it
  for its progress (`-progress pipe:1 -nostats` beside `-loglevel error`,
  `src/shared/ingest/args.ts`). `src/main/ingest/download.ts` reads it with
  the parser every export already uses, against the length really fetched
  (`fetchMs`, `src/shared/ingest/section.ts`: the marked length for an
  exact cut, the padded one for a fast cut). The bar never falls across the
  tries of one download, and it stops at 99% until the file has been
  checked. What the builder read on the Mac, with no network:

  | run | what the row was told |
  |---|---|
  | exact cut, a stand-in yt-dlp with the real ffmpeg | 0, 0.20, 0.46, 0.71, 0.99, then 1 |
  | the same, the first try refused | 0, 0.125, 0.25, 0.25, 0.45, 0.70, 0.99, then 1 |
  | the exact-cut test, the real yt-dlp on local files | 0, 0.99, 1 |

- Your answer: stickers land smaller. A sticker or prop dropped from
  the Library lands at 40% (`LIBRARY_DROP_SCALE`,
  `src/shared/render/dropIntent.ts`), centred and selected, so its resizing
  box shows at once. It is the same on the picture and on a track of the
  timeline. At full size the box lay on the picture's own edge and could
  not be seen. The store's `placeLibraryAsset` writes the size in the same
  step that makes the clip, so it is one Undo; a Library sound has no size
  and keeps 1. Read in the page: the box is 0.4 of the frame each way,
  centred, with all nine handles inside the picture, at 16:9, 9:16 and 1:1;
  the Trimmer's **Size** reads 40%; the tool in hand did not change. You
  asked for smaller, with the box showing. **The 40% is the session's**,
  because you gave no size: it makes a square sticker 432 px wide on a
  1080-wide frame. Unchanged: a photo or video from the Media pool, a
  title, a graphic, everything the makers place, every existing project,
  and a Library sticker dragged again from the Media pool onto the picture
  (it still fills, with the chip). Two small faults the smaller landing
  would have made common were fixed in
  `src/renderer/src/components/Inspector.tsx`: after a free corner pull the
  **Size** slider changed the width alone (now the height goes by the same
  ratio), and **Reset to full frame** left the height behind (now it gives
  it back too).

**Two of the audit's own fixes were rejected.** "Share video players per
file": two clips of one file can be on screen at once, each at its own
moment, speed and level, so each needs its own player. "Pitch through
playback rate": it would change the clip's speed and its picture.

**The on-screen words**, exactly:

- The clip's right-click menu > **Voice**, one small grey line under None:
  "Pitch sounds cleaner in the export".
- Two hints there lost their dash: Chipmunk's is "Way up, the meme one" and
  Radio's is "Broadcast, no deep bass, no air".
- A cut's row in the EXPORT list: "cutting" at every step, with the row's
  own time left after it, for example "cutting · 45 s left". Gone: "cutting
  with ffmpeg" and "cutting and re-encoding".
- Playback and the sticker: no words changed.

**The project file, the settings and main.** No new IPC channel, preload
method, host, link, log line, setting, project field, dependency, program,
worker or worklet. The one file of `src/main` that changed is
`src/main/ingest/download.ts`. ffmpeg's progress lines never reach an error
message or the log.

**The session's decisions.** Ten choices are the session's, not yours:

1. 9.1 was split in two and measured before it was built, and sharing
   players per file was rejected.
2. The three mixer faults were fixed in this round: they are faults of an
   honest preview, and letting players go would have made the first one
   common.
3. Far players are let go, with 48 video and 24 sound kept, so a short edit
   behaves as before.
4. Opening ahead was built last, and kept only because the measurement
   showed it helps.
5. The two band voices exact; the four pitch voices by the browser's own
   nodes, with the menu's line; no worklet.
6. The menu's line shortened: the built "Pitch voices sound cleaner in the
   export" took two lines and made the Voice list scroll.
7. The one word "cutting", with no percentage in the words.
8. On Windows the exact-cut test gives a reading instead of failing,
   because that case had never been measured.
9. Stickers at 40%, on the timeline drop too, and the box left in the
   frame's shape.
10. The **Size** slider and **Reset to full frame** fixed; the rule for when
    that button shows left as it was, and recorded below.

The decisions behind them, D1 to D12, are in the build's script,
`tests/output/_session-keep/round9-build.js`.

**How it was built and checked.** A plan workflow of five Opus agents (four
readers and a critic, read-only: 21 holes, all ruled on), then a build
workflow of seven Opus agents (three builders one after another, three
reviewers, and a reviewer who planted 50 bugs). The reviewers found nothing
that had to be fixed (8 notes), so no fixer ran.

The session's own edits on top of the build, all in `eac881c`:

1. The menu's line shortened (decision 6), in `ClipMenu.tsx` and its test.
2. Three tests tightened after the reviewers' notes, each checked with its
   bug put back: the test that only a person's two drops place a Library
   file small now also sees a bare call; a placed title is asserted to land
   at full size; opening ahead is asserted to open a clip sticker's cut-out
   with its clip.

The session's own checks, 2026-12-21, on the final tree: typecheck exit 0;
the full suite alone exit 0, 603 files passed, 6 skipped; 9,522 tests
passed, 70 skipped (run twice: as built, and after the session's edits). 56
planted bugs of the session's own, each anchor counted first: 56 caught,
and every source file byte for byte the same afterwards. `npm run build`
exit 0, and the built files hold the menu's line and the progress flags and
neither old "cutting" sentence.

The harness page: playback before and after, opening ahead with and
without, a loop, the mixer and the voices with a real sound context, the
Voice menu, the sticker's box at three shapes, and the cut's row (from a
made-up job at 42%). The census missing [] of 1,402 rows; the overlap check
clean on 154 states at 1440x900, 1100x680 and 1920x1080. No real-Electron
probe this round: nothing at launch, in the window or in the app's own
menus changed.

CI run 50969703063 for eac881c is green on both machines, windows-latest and macos-15. No job failed and no failure annotation was written. The Windows job carries its three usual readings and one new one, the cut's progress: in all eight test cuts, from a file and over http, one progress figure arrived between 0 and 1. So ffmpeg's progress does come through yt-dlp.exe on Windows.

What stands behind that last sentence: the reading's title is "cutProgress:
the reading", and it says "1 between 0 and 1" for each of the eight cuts.
The session then measured on the Mac what that one figure is. The same test
with the real yt-dlp reports 0, 0.99, 1 as built, and only 0, 1 with the
two progress flags taken out (a temporary edit, restored). So the figure is
ffmpeg's own. **The limit**: those cuts are 1 and 2 seconds long, so each
gives one figure. Nobody has seen a long cut's bar move steadily on
Windows. (The commit's own message says the Windows case is not measured:
it was written before this run.) The Mac job carries its one usual reading,
the HEIC import. The installer and draft-release jobs were skipped, as on
every push. The results were read through `api.github.com`; a job's log
needs a sign-in and was not read, so the run's own test totals are not
known, and the totals above are the session's local run.

**Known edges, left on purpose.**

- 9.1: 48, 24, 3 seconds and 4 are chosen, not measured. The page's files
  are 640 x 360: nobody has measured a camera's 4K files, a slow disk or
  the Surface. A jump back to a clip more than about 48 clips away opens
  its file again (82 ms in the page).
- 9.1: a loop's first return opens the clips at its start for the first
  time (about a quarter of a second in the page), as before this round.
  Later returns took 2 to 3 frames.
- 9.1: when the window or a pane is resized while playing, the bottom
  margin of the track names is put right at the next scroll, zoom or edit
  (it was put right on every frame). At most one scrollbar's height.
- 9.2: the four pitch voices' roughness, lateness and 3 dB joins, above.
  When the browser gives the preview no sound graph (a fallback that has no
  fades either), a voice is still not heard.
- 9.2: the Voice list is 317 px high against a limit of 320 on this Mac. On
  Windows, with another font, nobody has looked.
- 9.3: a fast cut near the end of a video stops short of full and then
  completes, because less arrives than was asked for. Before ffmpeg's first
  figure the row reads "cutting" over an empty bar. If a cut fails for good
  and a newer yt-dlp is fetched and tried, that new run starts its bar from
  0, as whole downloads already did.
- The sticker's box has the FRAME's shape, not the sticker's. On a tall
  frame it stands above and below a square emoji, so the top and bottom
  handles do not make it bigger: pull a corner.
- **Reset to full frame** is not shown for a clip whose height alone was
  pulled. *(2026-12-22: it is, since Round 10's 10.14, `0d60f11`.)*
- `tests/integration/m0Exit.int.test.ts` (a live-network suite, skipped by
  default) keeps its own old copy of the downloader's arguments.

**Not checked by the session.** Anything on the installed app, and anything
by hand on Windows. A real long edit of your own, and whether memory and
decoders are really freed. Anybody's ears on any voice, on real speech or
music; lips against the sound; a voiced clip at another speed. A real link:
the moving bar on a long cut, on either machine. A real drag of a sticker
with a pointer, and a real pull of its corner. In the page, a transition
between two cuts of one file and a clip sticker's cut-out were not looked
at: only the tests hold them.

**Only a person can check**: your steps are in `docs/CHECKLIST.md`, rows
17g to 17l, 28k, 28l, 29z, 30m, 30n, 34e to 34g, 35i and 35j, and the
corrected 28c.

**Found, not built** (for a later round):

- **The Windows long-timeline fix** (one input for each media file). It was
  never one of this round's three items, and it was not taken on. A very
  long edit on Windows still meets Round 2's plain sentence instead of
  exporting. It stays on the list for after the beta update, on your word.
- Sharing one player between clips of one file (rejected, above).
- Virtualising or memoising the timeline, or a render counter in the app.
- The preview's own work on every frame (it must follow the playhead), and
  the small playhead readers in the tool strip and the One photo tile.
- Opening a loop's start early.
- A pitch shifter in an AudioWorklet (the next step if you dislike how the
  pitch voices sound), or rendering a voiced clip with ffmpeg for the
  preview.
- A notice when the preview has no sound graph.
- A box that hugs the sticker, landing at the drop point, and a Library
  sticker dragged from the Media pool landing small (it cannot be told from
  a title or a colour card without a new project field). *(2026-12-22:
  Round 10 built the last two, `0d60f11`: 10.10, under the pointer, and
  10.11, small from Upload, with no new project field. The box that hugs
  the sticker is not built.)*
- The rule for when **Reset to full frame** shows. *(2026-12-22: built,
  Round 10's 10.14, `0d60f11`.)*
- After Relink, a clip may keep the player made from its old file (by
  reading only, not confirmed). *(2026-12-22: built, Round 10's 10.9,
  `0d60f11`.)*
- Two scratch pictures that a dropped clip never frees (a clip sticker's
  cut-out and a depth plane's grade), there before this round.

## Round 10: the leftovers: what the nine rounds found and left

PLANNED 2026-12-21, NOT STARTED. It waits on your word. *(2026-12-22: BUILT on your word, all 22 items, `0d60f11`, for 0.1.0-beta.2, not released. See the record at the end of this section.)* Your words: "thank you, can you plan for the round 10 please?" The list of 2026-12-16 had nine rounds, so the session decided what Round 10 is: every "Found, not built", known edge and held item of Rounds 1 to 9, checked against the code as it is now, plus a look at the seams where two rounds meet. Fixes only, no new feature.

About 7 days (56 hours of building). What you will notice: Emoji stay whole when you change the shape, land where you drop them, and are the same small size from the Library and from Upload. A project opened on the other computer, or copied with Save As, shows its titles, colour cards and emoji. After Relink the picture comes back at once. One touch of a keyframe is in the exported file. Stop answers at once in Beat sync and One photo.

**How the plan was made.** A read-only run on 2026-12-21: six readers, each with one group of leftovers, and one critic (all on Opus). They made 148 candidates. The readers proposed 46 for this round, 29 for later and 73 to drop. The critic corrected 14 of them, found 7 that are really features and 9 things the readers missed, and cut the round to 22 candidates, which make the first 21 items here (two of them are one fix). The session checked the five strongest claims in the code itself (a change of shape, a lone keyframe, titles left out of the other-computer search, the playing flag, the filter graph already sent as a file), ruled on the cut, and added one item (10.22). EVERYTHING HERE WAS FOUND BY READING THE CODE. Nothing was tried in the running app, so each item's first step is to see the fault. The full result is kept in `tests/output/_session-keep/round10-plan-result.json` (not in the repository's history).

**The lanes**, in building order: A the timeline and saving (10.1 to 10.5, 9.5 hours), B a project on the other computer or copied (10.6 to 10.8, 14 hours), C the picture (10.9 to 10.14, 15 hours), D getting media in (10.15 to 10.19, 8.5 hours), E the export and the makers (10.20 and 10.21, 6.5 hours), F Clippings (10.22, 3 hours).

### 10.1 A change of shape crops every emoji and prop

- How bad: breaks or loses work. Size of the fix: 2.5 hours. Seam of Rounds 4, 8 and 9.
- What a person meets: You put emoji or props on a 16:9 edit, then press 9:16. Every square one is cut to a strip, in the preview and in the export. Going back to 16:9 cuts the top and bottom. Only Undo brings it back whole.
- Where: the shape buttons, with a Library sticker on the timeline
- The fix: In `setAspect`, leave a clip alone when its file is a Library item placed whole (no crop). No new field.
- Where it was seen: store.ts `setAspect` ends with `crop: solveCrop(asset, aspect)` for every clip that is not sound, not self-drawn and not followed; `placeLibraryAsset` writes no crop. By reading.

### 10.2 Work that lands while the Save window is open is counted as saved

- How bad: breaks or loses work. Size of the fix: 2 hours.
- What a person meets: A transcription or other background work finishes while you are choosing a file name. The app then says everything is saved. If you quit it does not ask, and that work is not in the file.
- Where: Save and Save As; the same pattern in the Best clips save
- The fix: Hand the saved project to `markSaved`. If the open project is no longer that one, keep it marked unsaved and keep the autosave.
- Where it was seen: App.tsx (the save waits for the dialog, then `markSaved(path)`); store.ts `markSaved` sets dirty false whatever the project is now. By reading; the real dialog was not tried.

### 10.3 A ripple-deleted graphic leaves its sounds behind

- How bad: gets in the way. Size of the fix: 2.5 hours.
- What a person meets: You ripple delete a graphic and its whoosh still plays over nothing, in the export too. Later graphics on that track move earlier but their sounds stay where they were. Closing a gap does the same.
- Where: Ripple delete and Close gap on a track with graphics
- The fix: Ripple delete goes through the same step plain Delete uses for a graphic's sounds, and both it and Close gap move the sounds of graphics that shift.
- Where it was seen: store.ts `rippleDeleteSelection` calls `rippleDelete` directly where `deleteSelection` uses `removeWithFollowers`; `followGraphicMoves` is not called for a ripple's shift or for `closeGap`.

### 10.4 The Duration slider on a graphic leaves its fade at the old end

- How bad: gets in the way. Size of the fix: 2 hours.
- What a person meets: You make a graphic longer with the Duration slider and it still fades out at its old end, leaving the added time empty. Made shorter, it stops dead with no fade. Dragging its edge on the timeline works properly.
- Where: the Trimmer's Duration slider, on a graphic
- The fix: `setClipDuration` takes the same path the edge drag takes (`graphicTrimmed`, then one redraw when the slider rests).
- Where it was seen: store.ts `setClipDuration` writes only the length; `trimClipEnd` rewrites the graphic's seconds and fade keys.

### 10.5 Opening a project while playing starts the new one playing

- How bad: minor. Size of the fix: half an hour. Seam of Round 1.
- What a person meets: Playback is running, you choose Open Recent, and the next project starts playing by itself, with sound, from its first frame.
- Where: Open, Open Recent and New while the preview plays
- The fix: Stop playback in the one place both routes already reset.
- Where it was seen: store.ts `newProject`, `loadProject` and `leftWithTheProject` reset the playhead, marks and selection, and not `playing`.

### 10.6 Titles, colour cards and adjustment layers are "Media offline" on the other computer

- How bad: breaks or loses work. Size of the fix: 8 hours, medium risk. The unfinished half of Round 1's item 6.
- What a person meets: You copy an edit from the Mac to the Surface. Every designed title, colour card and adjustment layer is a red "Media offline" box and Export refuses the whole edit. Relink cannot help, because there is no such file on the other computer to point at.
- Where: opening a project made on another computer
- The fix: When a project opens and such a card's picture is missing, main draws it again from the words and colours the project file already holds, and points the clip at the new picture. No new channel and no new field, and the project is not marked changed.
- Known before building: a title may take a different face on the other computer when it does not have the same font. The export already draws titles this way.
- Where it was seen: src/main/ipc.ts `appFolders` leaves `titles` out on purpose; ExportStrip.tsx refuses when any file is offline. docs/PRODUCT.md 4.20 states the limit.

### 10.7 Emoji and Library stickers are "Media offline" on the other computer

- How bad: breaks or loses work. Size of the fix: 3 hours. Built with 10.6.
- What a person meets: The same trip between computers: every emoji on the edit is "Media offline" and Export refuses, until you happen to drop that same emoji from the Library on this computer and open the project again.
- Where: opening a project made on another computer
- The fix: In the same open step, find the Library picture the missing file was made from and make it again.
- Known before building: it works between two installed apps that both have that Library pack, and not between the development app and an installed one.
- Where it was seen: src/main/assets/place.ts names the picture after its Library path and makes it only when placed; ipc.ts looks in this computer's folder and never makes the file.

### 10.8 A project copied with Save As shows the other project's title

- How bad: gets in the way. Size of the fix: 3 hours. Built with 10.6. NEW, found while reading.
- What a person meets: You finish "Priya wedding", Save As "Anna wedding" and change the title. When you open Priya's project again, the preview shows Anna's name. The export is still right, so what you see and what you get differ. The same step also closes Round 3's leftover: a title changed, saved and closed within a moment shows its old word next time.
- Where: any title or colour card in two projects made from one
- The fix: Draw every title and colour card again from its own project when it opens, and give the preview a fresh picture address.
- Where it was seen: src/main/titles.ts names the picture by the clip's id only; Save As keeps the clip ids; `loadProject` draws nothing again. By reading, not seen in the running app.

### 10.9 After Relink the clip on screen stays black

- How bad: gets in the way. Size of the fix: 4.5 hours. Seam of Rounds 6 and 9.
- What a person meets: You open a project whose files moved and press Relink. The app says the files are relinked and the red card goes away, but the clip that was on screen turns black, and nearby sounds stay silent, until the app is restarted. It looks as if Relink failed. The export is right.
- Where: Relink in Upload, with the playhead on a relinked clip
- The fix: Let go of a clip's player when its file's path changed or when the file stops being offline, for pictures and for sounds.
- Where it was seen: Preview.tsx `elementFor` returns the player it already has for a clip without comparing its address. By reading.

### 10.10 A sticker dropped on a corner of the picture lands in the middle

- How bad: gets in the way. Size of the fix: 3 hours. Round 8's leftover, more visible since Round 9.
- What a person meets: You drop an emoji on the top corner of the picture and it appears in the middle.
- Where: a Library drop on the picture
- The fix: Land it under the pointer, held inside the picture so its box and handles stay reachable. A drop on a track stays centred.
- Where it was seen: Preview.tsx's drop passes no pointer position; store.ts `placeLibraryAsset` always writes x 0, y 0.

### 10.11 The same emoji is small from the Library and fills the frame from Upload

- How bad: gets in the way. Size of the fix: 3 hours. Round 8's and 9's leftover.
- What a person meets: The same emoji lands small from the Library but fills and crops the whole picture when you drag it a second time from Upload, or press Add to timeline there.
- Where: a Library sticker placed from the Media pool
- The fix: Know a Library sticker by where its file lives, and place it at the Library's size on both of the pool's routes. No new project field (Round 9's record said one was needed; the readers showed it is not).
- Where it was seen: store.ts `placePoolAsset` and `addAssetToTimeline` write scale 1 with a crop.

### 10.12 The first drop of a sticker takes two Undos

- How bad: minor. Size of the fix: 1 hour. Round 3's leftover.
- What a person meets: The first time you drop a given sticker or sound, Undo takes the clip away but leaves the file in Upload. A second Undo seems to do nothing.
- Where: a Library drop
- The fix: Add the file and the clip in one step.
- Where it was seen: store.ts `placeLibraryAsset` makes two updates.

### 10.13 A text card's box stays behind when its words are moved

- How bad: gets in the way. Size of the fix: 3 hours. Round 5's leftover.
- What a person meets: You move or resize a text card with the Size, X, Y or Rotate sliders in the Trimmer. The words move, but the box you click, drag and type in stays where it was.
- Where: a text card with Size or Position set
- The fix: Place the box with the same sums that place the words.
- Where it was seen: TextOverlay.tsx never reads the clip's transform; Preview.tsx draws the words through it.

### 10.14 "Reset to full frame" is missing after the height alone was pulled

- How bad: minor. Size of the fix: half an hour. Round 9's leftover.
- What a person meets: You pull the top or bottom handle of a clip and want it back. The button that appears after every other change is not there.
- Where: the Trimmer, after a pull on a top or bottom handle
- The fix: One more test in the button's showing rule.
- Where it was seen: Inspector.tsx tests scale, opacity, x, y and rotation, never `scaleY`.

### 10.15 A folder dropped twice doubles every photo

- How bad: gets in the way. Size of the fix: 2 hours. Round 6's leftover.
- What a person meets: You drop a folder of 300 photos, see "Importing 300 files…", drop it again because nothing has appeared, and get every photo twice in Upload.
- Where: Upload, two imports of the same files at once
- The fix: Check for a file the project already holds at the moment the import lands, not only when it starts.
- Where it was seen: store.ts `importAssets` and `importDropped` check before the wait and append everything after it.

### 10.16 A slow import lands in the next project

- How bad: gets in the way. Size of the fix: 1.5 hours. Seam of Rounds 1 and 6. Built with 10.15.
- What a person meets: You start a big import, open another project, and the first project's files appear in the second one, which is now marked as changed.
- Where: Upload, the URL tile's Choose
- The fix: Drop the answer when the project changed meanwhile, as the makers already do.
- Where it was seen: store.ts `importAssets`, `importDropped` and `chooseSourceFile` write to whatever project is open.

### 10.17 Photos dropped on the timeline leave holes, and a file already in Upload does nothing

- How bad: gets in the way. Size of the fix: 2.5 hours. Seam, with a fault the critic added.
- What a person meets: You drag four photos from Finder or Explorer onto the timeline. They land with a two-second hole after each one, which plays and exports black. And a file that is already in Upload, dropped there again, does nothing and says nothing.
- Where: a drop from Finder or Explorer onto the timeline or the picture
- The fix: Step by the length of the clip that was really placed, and place the files the project already holds too.
- Where it was seen: store.ts `dropExternal` steps by 5 seconds where a photo lands at 3, and places only files that are new after the import.

### 10.18 A site that refuses a download for a moment gets the wrong sentence

- How bad: gets in the way. Size of the fix: 1.5 hours. Round 6's leftover.
- What a person meets: A whole download says to check that the link opens in a browser (it does). A part of a video says the video engine could not finish and to check its files, which is about files you do not have.
- Where: the URL tile, a refused request (403)
- The fix: Send both to the sentence that already exists: "The site is turning requests away for now. Wait a while, then try again."
- Where it was seen: src/shared/errorText.ts maps only 429.

### 10.19 A split song is named in engineer's words

- How bad: looks unfinished. Size of the fix: 1 hour. Round 6's leftover.
- What a person meets: An Instrumental or Vocal download lands in Upload as "Song (instrumental, mid/side)" or "Song (voice, emphasised)", and its row says "separating (mid/side)".
- Where: the URL tile's Instrumental and Vocal
- The fix: Plain names that match the notice Round 6 wrote, and a row that says "separating". Projects already saved keep their old names.
- Where it was seen: src/shared/ingest/collect.ts and src/main/separate.ts.

### 10.20 One touch of a keyframe row shows in the preview and not in the export

- How bad: breaks or loses work. Size of the fix: 4 hours. Round 4's leftover, and Zoom has it too.
- What a person meets: You move Rotate, Opacity or Zoom once in the Keyframes rows. The picture changes on screen, but the exported file does not have the change.
- Where: the Keyframes rows, with a single key
- The fix: The export treats a single key as a fixed value, as the preview does and as Volume already does on both sides.
- Where it was seen: src/shared/render/keyframes.ts `hasKeys` needs two keys and plan.ts falls back to the plain value; Preview.tsx applies a lone key.

### 10.21 Stop does nothing while the music is analysed or split

- How bad: gets in the way. Size of the fix: 2.5 hours. Round 7's leftover.
- What a person meets: In Beat sync and One photo the Stop button is on screen during "analysing the music" and "splitting the song", but pressing it does nothing you can see until that step ends by itself. *(2026-12-22: corrected. Only Beat sync splits the song, and only with Cut to the words. One photo reads the beats but never splits the song.)*
- Where: Beat sync and One photo
- The fix: Stop ends those two waits at once, as it already does in Direct. No new button.
- Where it was seen: store.ts awaits `readBeats` and `splitStems` and reads the Stop only afterwards.

### 10.22 Typing a Clippings headline costs one Undo for each letter

- How bad: gets in the way. Size of the fix: 3 hours. Round 3's leftover. Added to the cut by the session.
- What a person meets: Typing a 40-letter headline for a clipping costs 40 presses of Undo and pushes 40 of your last 100 steps out of the history. Fixing a letter in the middle of the highlighted word probably throws the cursor to the end.
- Where: the Clippings panel's three text boxes
- The fix: The same one-step typing Round 3 gave the title boxes.
- Where it was seen: PaperPanel.tsx calls `setPaper` on every key with no step.

### Round 10: left for later, and dropped

**Later, in this order when you want more:**

- Captions: the 9 to 17 px move of a two-row burned-in line and the over-wide lit word (12 to 14 hours together, starting with a probe on both ffmpegs).
- The Clip download's three small faults (6 hours), a Clippings first draw before its faces load (2 hours), a file that vanishes or hangs in the middle of a session, a ramped clip's tail trim, an inserted track named V1, V3, V2.
- Telling main when a model request is stopped: it needs a new channel.
- **Very long edits on Windows.** The easy step is already built (the filter graph goes to ffmpeg as a file). What is left is a limit of about 350 to 370 cuts, fewer with detached sound; past it the app says to export in parts. "One input per media file" would rewrite every export's graph and is dropped. The better fix is for the app to export in parts and join them itself, only when it must: 4 to 5 days, a small project of its own. Its first step is a 3-hour measurement of 200 and 340 cuts on Windows CI, which would also show whether edits the app accepts today really finish there.

**Waiting on you (each changes how the app behaves, so none is built without your yes):** good-news messages that close by themselves; Speed, Voice and Look applied to every selected clip; a box that hugs the sticker (after you have tried one on a tall frame).

**Features, for when features open again:** iPhone photos on Windows, a remembered window size, opening a project from Finder or Explorer, animated GIFs, a Stop for Grid split.

**Dropped:** 73 of the 148. Four were already fixed by a later round or were never a fault. The rest are things nobody would meet, things chosen on purpose, faults that only follow a crash of the window, and fixes that would cost or risk more than the fault.

**Before or after the release.** The critic's view: release 0.1.0-beta.2 first and let what you find lead this round. The session's view: build this round first. Five of its items are faults in what Rounds 8 and 9 just built (10.1, 10.10, 10.11, 10.12, 10.14), so you would meet them in the try-out, and you asked for one check list after all the work. Either way it is your word.

### Round 10: the record (2026-12-22)

Commit `0d60f11`, pushed to main 2026-12-22 (70 files, 4,249 lines added,
288 removed: 25 source files changed and three new,
`src/main/openCards.ts`, `src/shared/assets/librarySticker.ts` and
`src/renderer/src/components/TitleLine.tsx`; 36 test files changed and six
new). Its parent is `d167625`, the docs commit that planned this round.
Built for the next version, 0.1.0-beta.2: the public 0.1.0-beta.1 has none
of it, and nothing is released. All ten rounds of this list are now built,
none is released.

Your words. 2026-12-21, night: "thank you, can you plan for the round 10
please?" 2026-12-22: "go ahead with round 10 , after the round 10 is ther
11 ? or update release?" The session answered: no Round 11 is planned;
after Round 10 comes the update release 0.1.0-beta.2, on your word, then
your one check list on the installed app. The same day, during the
session's checks: "one thing i want it before the update is in the UI
section please after this work let me know we will discuss". That one
thing is not part of this round, and you have not said yet what it is. The
round was authorised, built and committed on 2026-12-22. You have not tried
anything of it yourself: nothing of it has been tried on the installed app,
or on Windows by a person.

All 22 items were built, and one more fault of the same kind, which is not
one of the 22 (see beside 10.12).

**Seen before building.** Every fault was found by reading. Ten were then
seen by the session in its test page before the build: 10.1, 10.5, 10.11,
10.12, 10.13, 10.14, 10.15, both halves of 10.17, and the caret of 10.22.
Each builder also saw its own tests fail on the old code before fixing it.

**Stickers and placing**

- 10.1: a Library sticker or prop with no crop stays whole when the shape
  changes: one line in `setAspect` (`src/renderer/src/store.ts`). One
  cropped by hand with **Reframe** is still solved again, as footage is.
- The one test for "a sticker or a prop from the Library" is new:
  `isLibrarySticker` in `src/shared/assets/librarySticker.ts`. Not a
  Library file: no. A sound: no. A clip sticker with a cut-out: yes.
  Otherwise the nearest known folder decides, with either separator and any
  letter case. The Library's folder names moved, unchanged, from
  `src/main/assets/scan.ts` to `src/shared/assets/catalog.ts` (`KIND_DIRS`,
  and `RASTER_FOLDER` beside it).
- 10.10: a sticker dropped on the picture lands under the pointer
  (`dropPlace` and `libraryTransform`, `src/shared/render/dropIntent.ts`).
  Its middle is held to 0.6 of the half frame each way (1 minus the 40% it
  lands at), so in a very corner it stops a little way in. A drop on a
  track, or on the source half of the **Split** view, lands in the middle.
  A sound takes no place.
- 10.11: a Library sticker placed from Upload, dragged or by **Add to
  timeline**, lands as it does from the Library: 40%, whole, with no fill
  and no chip, and a clip sticker lands muted (`placePoolAsset` and
  `addAssetToTimeline` in the store, `dropOnCanvas` in
  `src/renderer/src/dropHandlers.ts`). A photo of your own still fills. No
  project field was needed, though Round 9's record said one was.
- 10.12: the first drop of a Library file is one Undo: the file and the
  clip go in with one update (`placeLibraryAsset`). A sticker still being
  made when another project opens does not land in that project, and its
  failure says nothing there.
- Beside 10.12, **not one of the 22**: `placeTitle` had the same late
  landing. A reviewer found it and the session fixed it. A title whose
  lines are being read, whose picture is being drawn, or whose picture is
  being placed while another project opens is dropped, and its failure says
  nothing in the new project.
- 10.14: **Reset to full frame** also shows after the height alone was
  pulled (`src/renderer/src/components/Inspector.tsx`: the rule reads
  `scaleY` too).
- 10.5: New, Open, Open Recent and Recover leave the preview stopped
  (`leftWithTheProject` in the store).

**Getting media in, saving, graphics**

- 10.15: the same files imported twice at once are in the project once, in
  one undo step. The check is made as they land, inside the update, by the
  file you chose (`addDroppedMedia`, `src/shared/edit/folders.ts`).
- 10.16: an import whose project was replaced while it ran is dropped, and
  nothing is said, failures included. The count goes back to 0, so the new
  project shows no "Importing" line. The URL tile's **Choose**, **Add
  music** and a drop on the timeline follow the same rule.
- 10.17: files dropped on the timeline stand end to end in the order
  dropped (`dropExternal` in the store): the next one starts where the
  clip before it really ends. A file the project already holds is placed
  too. It is still one undo step for each clip, plus one for the import.
- 10.2: work that lands while the Save window is open, or while the file is
  being written, is written once more, to the same file, with no second
  window (`saveOpenProject`, `src/renderer/src/projectRoutes.ts`, at most
  two passes). It is wired once in the store as `saveTheOpen`, and Save,
  Save As, the close question, the routes that leave a project and Best
  clips all go through it. If work lands again during the second write, the
  project stays marked unsaved and keeps its autosave, and nothing closes
  or is replaced.
- 10.3: Ripple delete takes a graphic's sounds with it, and Ripple delete
  and closing a gap carry the sounds of the graphics that move, by the same
  frames (`followRipple`, `src/shared/graphics/apply.ts`).
- 10.4: the **Duration** slider on a graphic keeps its fade at the real end.
  It takes the path the edge drag takes (`graphicTrimmed`), then one redraw
  when the slider rests (`setClipDuration` in the store).
- 10.18: a link refused with "HTTP Error 403: Forbidden", and a part of a
  video refused the same way, get the sentence that already existed: "The
  site is turning requests away for now. Wait a while, then try again."
  (`src/shared/errorText.ts`).
- 10.19: the quick split's plain names: see "The on-screen words".

**The picture, the export, the makers, Clippings**

- 10.9: after **Relink** the preview makes a new player for the found file
  (`playerStale`, `src/shared/render/players.ts`, asked in `Preview.tsx` for
  pictures, videos, a clip sticker's cut-out and sounds, not for the kinds
  that are drawn live). A player off screen is replaced when the playhead
  gets to it.
- 10.13: the dashed box of a text card follows the card's Size, X, Y,
  stretch, Rotate slider and alignment
  (`src/renderer/src/components/TextOverlay.tsx` uses the sums that place
  the words). A drag follows the pointer on a turned card. A card left
  alone is placed as before.
- 10.20: one forgotten Rotate, Opacity or Zoom key is exported as it looks
  on screen (`loneKey`, `src/shared/render/keyframes.ts`, used by
  `src/shared/render/plan.ts`). A lone Rotate key replaces the slider; a
  lone Opacity key multiplies it. **An old project with such a key can
  export differently from its earlier export**: as it looked on screen all
  along. Only filters that the slider or many keys already use are in the
  graph. The readings are in `docs/EFFECTS.md` §69.
- 10.21: **Stop** ends a Beat sync or One photo build at once, also while
  the beats are read or, in Beat sync with **Cut to the words**, while the
  song is split (`cancelReel` and the builds' own stop, in the store). It
  says the line it already said, once: "Stopped. Nothing was placed." One
  split of a song runs at a time (`src/main/stems.ts`): a second ask gets
  the running split's answer, and a failed split's files are removed.
- 10.22: one visit to a Clippings box (**Highlighted word**, your own
  headline, **Masthead**) is one undo step, however slowly it is typed
  (`src/renderer/src/components/PaperPanel.tsx`). In the Highlighted word
  the caret stays where it is: the box keeps a draft of its own, shown in
  capitals and stored in capitals (`TitleLine`, now its own file).

**A project on the other computer, or copied**

One new step in main, `drawOwnPictures` in `src/main/openCards.ts`, runs
when a project opens and when one is recovered. It draws what the app
itself had drawn for that project, on this computer, from what the project
file says. It never stops an open: a step that fails is skipped.

- 10.6: a designed title, a colour card and an adjustment layer's clear
  square stand on a picture named by its contents,
  `titles/kept/<hash>.png` in the app's folder. So a project made on the
  Mac opens on the Surface, and back, with none of them "Media offline",
  and it exports. The seven built-in looks are named in this computer's own
  `looks` folder. A title may take another typeface on a computer that
  lacks the font, as the export already did.
- 10.7: a missing emoji is made again from this computer's Library. It
  works between two installed apps with the same pack. Props and clip
  stickers were already found.
- 10.8: a project copied with Save As keeps the clip ids, so the copy's
  title was drawn over the first project's picture. Now every title and
  colour card stands on the picture of its own words when its project
  opens, also when its old picture is there (`REDRAW_PRESENT_CARDS`). At
  most 300 different cards whose picture is there are drawn in one open
  (`PRESENT_CARDS_AT_ONCE`), the rest at the next. Missing ones are always
  drawn.
- What holds it: the template is read only from inside the Library; a
  record that names a share is left exactly as it came, unread; no card is
  drawn past 100,000,000 pixels; the file names are a hash; a picture that
  is there is never drawn over; the project file is not changed and the
  project is not marked changed; nothing is logged. `docs/SECURITY.md` §25
  has the whole of it.
- A title, a colour card or an adjustment layer that is missing here and
  carries a look file of your own (a `.cube`, not a built-in look) that is
  not on this computer stays Media offline, so Export refuses in words.
  Copy the `.cube` and open the project again.

**The on-screen words.** Only these change in the whole round (10.19):

- A quick split's file is named `<title> (instrumental, quick split)` or
  `<title> (vocals, quick split)`. They were "(instrumental, mid/side)" and
  "(voice, emphasised)". Saved projects keep the old names.
- Its row says "separating". It was "separating (mid/side)".

The link sentence of 10.18 is an old one, shown in one more case.

**The project file, the settings and main.** No new IPC channel, preload
method, host, request, program, log line, setting, project field,
dependency or control.

**The session's decisions.** These are the session's, not yours:

1. Round 10 is the leftovers: the list had no tenth round.
2. The design rulings D1 to D17, made on the critic's 24 holes. They are in
   the build's script, `tests/output/_session-keep/round10-build.js`.
3. Titles and colour cards are drawn again at the first open of an old
   project, also when their old picture is there. It stays on: 60 cards are
   cheap on this Mac, and the 819 ms read on GitHub's Windows machine is
   acceptable. The Surface is not measured. `REDRAW_PRESENT_CARDS` switches
   this part off alone.
4. `placeTitle` was fixed though it was not one of the 22, because it is
   the fault that 10.12 closed.
5. **Left on purpose, because no other new words were allowed**: when work
   lands during both writes of a save, the close question and Open or New
   simply stay, with no line. Best clips then says "This project was not
   saved, so no new project was started." though the file was written
   twice. Nothing is lost: pressing again finishes it.

**How it was built and checked.** A design workflow of six Opus agents (22
designs, a reader of the tests and rules, and a critic who found 24 holes).
Then a build workflow of ten Opus agents: four builders in turn, three
reviewers, two reviewers who planted 100 bugs between them, and one fixer.
The build was stopped overnight at your word ("hey ill sleep wil continue
tomor please? can you hold the work") with three of the four builders done,
and resumed on "im back, continue with round 10". The fourth builder ran
again from its start on its own half-done files, told to trust none of them
untested.

The builders planted 49, 55, 14 and 53 bugs of their own. All were caught
but one of the last 53, where a second guard does the same work as the
first. The reviewers found 21 things: 7 to fix (6 were tests that missed a
planted bug; one was a real fault: a title or colour card with your own
missing `.cube` was drawn, and its export then died on the look) and 14
notes. The fixer fixed the 7 and 3 of the notes, with 20 planted bugs, all
caught.

The session's own edit on top of the build: `placeTitle` (three checks and
the quiet failure) and its 14 new test cases in
`tests/renderer/projectSwap.test.ts`, each checked with its bug put back.

The session's own checks, 2026-12-22, on the final tree: typecheck exit 0;
`npm run build` exit 0; every added source line read for a new channel,
request, program, link or log line (none); the full suite alone exit 0, 609
files passed, 6 skipped; 9,733 tests passed, 70 skipped. 37 planted bugs of
the session's own: 36 caught. The one not caught was the session's own
partial form of the "one clip id" fault, harmless as written, and its true
form is caught. The checksum of all the work was the same before and after.

The test page, against the readings taken before the build. Seen fixed:
10.1, 10.2, 10.5, 10.9, 10.11, 10.12, 10.13, 10.14, 10.15, 10.16, 10.17,
10.21, 10.22, and 10.10 by its sums and the store, not by a real drag. Not
tried in the page: 10.3, 10.4, 10.18, 10.19 and 10.20, which rest on the
tests and the render checks; and 10.6 to 10.8 cannot be tried there, which
is what the probe below is for. A few of those seen:

| item | before | after |
|---|---|---|
| 10.1, the sticker at 9:16 | 600 of its 1600 pixels across | whole |
| 10.12, one Undo after a first drop | the file still in Upload | no clip and no file |
| 10.15, two imports of the same 4 files | 8 files | 4 files, one undo step |
| 10.17, three photos dropped on the timeline | at 0, 150 and 300, with holes of 60 frames | at 0, 90 and 180, side by side |
| 10.21, Stop while the beats never answer | not tried | over in 7 ms (One photo: 9 ms) |

The census: 1,402 controls checked, none missing. The overlap check: 154
window states with nothing overlapping, covered, cut off or sideways. Both
at 1440 x 900, 1100 x 680 and 1920 x 1080.

A real-Electron probe of the open, from your Terminal, on the built main
process with a temporary data folder:

| what | read |
|---|---|
| a project saved in a Windows app folder (title, colour card, adjustment layer, built-in look, emoji) | nothing offline; first open 184 ms, second 11 ms |
| 60 cards at 1920 x 1080 | first open 475 ms, second 12 ms |
| a title that a copy drew over | shows its own words; the shared picture is untouched |
| the project files on disk | byte for byte unchanged |
| the log | holds none of the titles' words |

The builder's own readings, through the real `project:open` in a test on
this Mac: 60 present cards, first open 780 and 814 ms, second 15 and 16 ms;
200 cards, first 1886 and 1859 ms, second 52 and 51 ms; a project with no
cards, 4.9 ms with the step and 5.0 without. All of these are this Mac's
numbers. They are not the installed app's, and they promise nothing about
the Surface.

CI run 51096072231 for 0d60f11 is green on both machines. The Windows job passed at the first attempt. The Mac job did not start at the first attempt: GitHub had no free Mac machine ('The job was not acquired by Runner of type hosted even after multiple attempts'), so the session asked for that job again and it passed at the second attempt. On Windows a project with 60 different titles and colour cards at 1920x1080 opened in 819 ms the first time and 22 ms the second.

What stands behind that. In the first attempt the Mac job (157778489139)
was cancelled by GitHub before it started, so no test ran on the Mac in it;
the run read "failure" for that reason only. The session asked for that job
again from your Terminal, and nothing was pushed in between. The Windows
job (157778489753) carries 14 notices and 5 warnings, and the warnings are
readings, not failures: the four that a green Windows job has carried since
Round 9 (the cut's progress again reads "1 between 0 and 1" for all eight
cuts) and a new one, "openCards: the reading", which is the 819 ms and 22
ms above. That is a GitHub machine and a simple template, not the Surface.
The Mac job of the second attempt (157793700731) carries 15 notices and its
one usual reading, the HEIC import. The render checks of a project from a
Windows and from a Mac app folder, and of the lone keys, ran in both jobs
and passed: on Windows, with its 2018 ffmpeg. The installer and
draft-release jobs were skipped, as on every push. A job's log needs a
sign-in and was not read, so the run's own test totals are not known; the
totals above are the session's local run.

**Known edges, left on purpose.**

- 10.1: a sticker already cut by the old fault in a saved project stays cut.
  Drop it again to heal it.
- 10.11: **Add to timeline** still puts the sticker after the last clip,
  where it can stand small and alone on black.
- 10.2: the save that ends with work still unsaved says nothing (above).
- 10.15: a project already saved with doubles keeps them. Two spellings of
  one Windows path still count as two files.
- 10.16: opening the SAME project again during its import drops the import
  too.
- 10.17: a file dropped on the timeline that the project already holds but
  marks Media offline is placed while still offline: Undo or Relink heals
  it. A second drop during a slow import places a second set of clips.
- 10.3: a sound left behind by an earlier ripple delete in a saved project
  stays until you delete it. If a graphic and its own sound are both
  selected, a graphic on ANOTHER track that did not move can still have its
  sound moved up, because Ripple delete closes the sound's track too. That
  was so before.
- 10.4: a graphic made longer with the slider before this keeps its wrong
  fade until its length next changes.
- 10.18: a 403 can also be a block that waiting will not lift. The sentence
  is the same.
- 10.9: after a Relink, a clip that comes up next and still holds its old
  player is not opened ahead. Its picture may show a few frames late at the
  cut.
- 10.13: the box does not follow Rotate KEYS or motion paths, and that
  includes one forgotten Rotate key, which since 10.20 is also exported.
- 10.21: Stop does not stop the work in main: the reading of the beats and
  the split finish unheard. A quit in the middle of a split can still leave
  a short file that is trusted later.
- 10.22: the title lines in the Trimmer and the caption text boxes still
  make one undo step for each letter when typed slowly.
- 10.6 to 10.8: not covered are a title whose template is not in this
  computer's Library; a card's picture placed again from Upload whose title
  clip was deleted; the emoji of an autosave recovered on another computer;
  and a trip between the development app and an installed one.
- 10.6: a power loss right after a kept picture is renamed could leave a
  short file that later opens trust. This is by reading, not reproduced.
- 10.6: missing cards have no limit in one open, so a project with a very
  large number of them holds its first open, and nothing on screen says
  cards are being drawn.
- 10.8: `titles/kept` grows by about 112 KB for each different card opened
  (the mean over 260 files). Nothing removes these files. They can always
  be made again.
- A photo with a missing `.cube` of your own still starts an export that
  dies on the look, as before the round. So does a title or colour card
  whose picture is there.

**Not checked by the session.** Windows by hand, and the installed app on
either machine: nothing of this round was seen there. A real project
carried between the Mac and the Surface and back; Save As, a changed title,
then the first project again, in one session and after a restart; how long
the first open of a large old project takes on the Surface. A real drag of
a sticker onto the picture, also in full screen and with the **Split** view
open. A real Relink of a photo, a video, a clip sticker and a sound (nobody
has heard the sound). The real Save window with a transcription ending
behind it. A real folder of about 300 photos dropped twice; several photos
dragged from Finder and from Explorer. A real refused link: a 403 cannot be
made on demand. How "(instrumental, quick split)" is cut off in a narrow
Upload tile. An input method in the Highlighted word box. A lone key on
Windows by hand (CI rendered them there).

**Only a person can check**: your steps are in `docs/CHECKLIST.md`, rows
11u, 16u to 16x, 19j to 19l, 24z to 24zc, 26l, 28m to 28r, 29za, 30o and 34h
to 34n, and the corrected 28c, 34 and 34a.

**Found, not built** (for a later round):

- A line that says so when a save ends with work still unsaved after two
  writes (it needs new words).
- The text card's box following Rotate keys and motion paths.
- Opening ahead a clip whose old player is still held after a Relink.
- Flushing a kept picture to disk before its rename.
- A limit, or a line on screen, for a first open that draws very many
  missing cards.
- A title whose template is not in this Library; a card's picture whose
  title clip was deleted.
- Stop reaching main, so the beats reading and the split end too.
- One undo step for a slowly typed title line or caption box.
- Removing old pictures from `titles/kept` (a storage view is a saved wish
  of yours, not started).
- The three changes of behaviour that wait on your word: good-news messages
  that close by themselves; Speed, Voice and Look on every selected clip; a
  box that hugs the sticker.
- The Windows long-edit fix: the app exporting in parts and joining them.

*(2026-12-24: what came next was not a Round 11 but the owner's own UI list, built as UI Round 1 (`072cf64` to `0d38951`, for 0.1.0-beta.2, not released) and recorded in `docs/BETA.md`, the block of 2026-12-23/24, and in `docs/WINDOW.md`. It also replaced some words of Rounds 7 and 8 before they shipped: the 3D props and Depth / Parallax tiles are off the grid (7.18, 7.21), `PROPS_WITH_LIBRARY` and "3D props come with the asset library." are gone because the app ships its own props, and `PROPS_NEED_WORDS` reads "Transcribe a clip on a video track that is showing: props fire on its spoken words.")*

## Found after Round 10 (2026-12-24), not fixed

Found while measuring the palette PNG fault (`docs/EFFECTS.md` §71, fixed).
Each of these is older than UI Round 1 and was the same before that fix.
Item 1 is fixed, item 4 for words and the first half of item 8; the rest are not. Items 8 to 16 were found on 2026-12-25,
while fixing item 1, and none of them makes an export fail.

1. **Fixed 2026-12-25 (`0aa1b47`, for 0.1.0-beta.2, not released): a clip
   smaller than the frame, filled into another clip's shape, failed the whole
   export.** It was one of many: turning, splitting, copying, deleting or
   hiding a filled clip failed too, and so did a turned clip sticker, a
   turned clip with a wipe, and a sticker with Zoom in. `docs/EFFECTS.md` §72.
2. **Shake and the camera moves on a small see-through picture cut it.** The
   move holds the picture zoomed inside its own box (by 41 % at the owner's
   Shake), so a prop or a sticker grows and is cut flat at the box's edges.
   The preview and the export agree. The session's advice to the owner: let
   Shake move the whole picture, uncut. The owner's answer (2026-12-25): no
   change now; the camera moves and the keyframes will be worked on together
   later, as a bigger piece. Not a fault to mend by itself.
3. **A picture with a clear background turns opaque when its depth planes
   are baked**, RGBA and palette alike, in the preview and the export: the
   back plane's alpha is set to 255 (`sidecar/forge_sidecar/capabilities/depth.py`).
   Only a person's own pictures are baked (One photo; Beat sync with Depth
   parallax ticked), never the app's props. The smallest mend: do not bake a
   picture that has clear parts.
4. **Fixed for words 2026-12-25 (`28e8e97`, for 0.1.0-beta.2, not released):
   a word that was not white let only part of its photo through in the
   export**, and a black one none; the window showed it whole, with a haze
   from the word's shadow. `docs/EFFECTS.md` §73. **Not fixed for a file**: a
   see-through picture or a prop used as the shape is still read by its
   brightness in the export and by its alpha in the window. The mend needs
   main to say which pictures have alpha, as it does for palettes
   (`src/main/render/stillFacts.ts`).
5. **A PNG cut off after 60 bytes makes the export run on** until it is
   cancelled; **an animated PNG of three frames fails the export** ("Option
   loop not found."); **a 1-bit grey PNG with a tRNS key colour comes out
   opaque**. All three by the bundled ffmpeg, with or without a move.
6. **The frame pull for moments and screen cards**
   (`src/shared/render/momentFrames.ts`) would lose a palette picture's
   clear part (tpad, then scale). Only video reaches it today; mending it
   needs a new `PULL_VERSION`.
7. **What the Director measures of a see-through picture** (light, sharpness,
   the look-alike check) counts the colour hidden under its clear part, and
   the picture sent to the model has black there. Numbers only; no picture a
   person sees.
8. **The first half fixed 2026-12-29 (`docs/EFFECTS.md` §91, for
   0.1.0-beta.2, not released): a clip turned by rotation KEYFRAMES left
   pieces of its earlier frames around it in the export.** It was `rotate`'s
   `fillcolor=none`, which clears nothing. **Not fixed**: with keys that pass
   a quarter turn the clip is cut at its sides, because `widestTurn` sizes the
   frame for the largest angle and not the largest extent (the box's diagonal
   is always enough). It belongs with the camera moves and keyframes the owner
   wants to look at together.
9. **A clip sticker at another speed keeps its cut-out at normal speed**, so
   the cut-out slides off its subject in the export.
10. **A video used as a shape ignores its own speed** in the export.
11. **A photo with a depth move used as a shape** cuts with its back plane
    alone, so the filled picture can vanish from the export.
12. **A clip sticker used as a shape** cuts with its whole rectangle.
13. **In the window, a shape that is not a word stays on its first frame**
    (a graphic, a clipping, a card ring, a video) while the export plays it.
14. **In the window, a filled clip with a "Colour only inside" mask is shown
    uncut.** The export cuts it.
15. **The typing box of a word that fills a small clip** stands where the word
    was, not where it is seen.
16. **A shape whose own track is hidden** still cuts in the window; the export
    ignores it and shows the whole photo. And a moment over a filled shot is
    drawn from the whole photo.

Found on 2026-12-26, while the shadow, the glows and the coloured words were built. Not
fixed:

17. **With a text style on, the Trimmer's colour, Shadow and Weight do nothing**: the style
    has its own.
18. **The style Hollow looks filled**, by its own shadow.
19. **Zoom in on a letterboxed clip** grows over its bars in the file and only inside the
    picture on screen. By reading only: a mask, a sticker or a word with a turn and Zoom in
    is squashed back to its box in the export.
20. **The yellow lit word of a caption can hardly be read on the yellow Highlight bar.**
21. **The files of colour cards an open made** (`titles/kept`) are never cleaned up, and a
    glow is 1 to 2 MB there. A clean-up could take what no recent project names.
22. **A still mask is worked out anew for every exported frame** (`docs/EFFECTS.md` §80):
    drawing it once would make exports with rounded windows much faster.
23. By reading only: turning by a round handle, and pulling the transform box's corners,
    may run unevenly when the preview does not begin at the window's corner.

Fixed the same day, older than that work: the text box on the picture that brought old
words back (`c30248e`); the one different word under Fade, Slide and Zoom out (`cc77a4a`);
masks, wipes, depth photos and the mask's handles on screen (`075ddf7`, `e485f0c`,
`9861ffd`, `b9b0ca2`); a rounded window with a wide soft edge, and a tall one's corners, in
the file (`46eec18`, `fcda749`); the second click of a double-click on One colour
(`ac77a5f`); a clip dragged past a taken track (`2bc85b4`).

## Only a person can check

- Moving a real project between the Mac and the Surface (CHECKLIST step 34): which items come up offline, and whether Relink gets them back. *(2026-12-22: Round 10 (10.6, 10.7) has titles, colour cards, adjustment layers, built-in looks and emoji made on the computer that opens the project. No real project has been carried between the two: `docs/CHECKLIST.md` rows 34a and 34h to 34j. Built for 0.1.0-beta.2, not released.)*
- Whether the 2018 Windows ffmpeg's Steady step and the libass fonts folder fail under a Windows user folder with non-Latin letters (a probe on the Surface). *(2026-12-17: Round 2 (2.4) moved Steady's transform to its bare file name, run from the steady folder, and Windows CI proved it under a folder with Cyrillic and Greek letters. The same CI measured a look (`lut3d`) by its full path failing there; the caption file (`ass=`) and the fonts folder are not known yet. Built for 0.1.0-beta.2, not released.)* *(2026-12-17, later: all of it is now measured and fixed on Windows CI (`8583167`, `5be5313`): a look, burned-in captions and their font under such a folder, except on a disk that keeps no short names, where burned-in captions still use a fallback face and the log says so. What only a person can still check is the installed app under a real Windows account named in such letters. Built for 0.1.0-beta.2, not released.)*
- How visible a Steady export's extra zoom is on real handheld wedding footage, and whether it crops titles.
- Touch use on the Surface: hover-only controls, reasons shown only as tooltips on greyed buttons, drag handles at finger size. *(2026-12-19: Round 8 (8.21) shows the Media pool's Transcribe button and a saved export setting's X faintly on a device with no hover, and on keyboard focus; the fade grips are unchanged. On the Surface itself it is unchecked: `docs/CHECKLIST.md` rows 35g and 35h. Built for 0.1.0-beta.2, not released.)*
- Microphone on Windows: whether a privacy setting that blocks the mic gives the 'mic unavailable' message or a silent take, on the installed app.
- Long-session memory: many preview video players, notices and 100 undo snapshots with big transcripts, over an hour in the running app. *(2026-12-21: Round 9 (9.1) lets go of the players far from the playhead; the memory itself was not measured. Built for 0.1.0-beta.2, not released.)*
- The real size of the app's folder after a week of use on each machine. *(2026-12-19: Round 8 (8.9) adds a launch clean-up of three kinds of file the app rebuilds by itself, after 30 days unused; everything a project points at still stays, so the folder still grows. Its real size was not measured: the app's real data folders were never read. Built for 0.1.0-beta.2, not released.)*
- Startup time, SmartScreen and Gatekeeper first-launch prompts, and the installed app at 125% and 150% Windows scaling.
- In the running app on both machines: whether one Cmd/Ctrl+V pastes once, whether Shift+Z in a text box zooms the timeline, whether + Save current shows nothing, whether quitting leaves ffmpeg or yt-dlp running, how slow drags feel with snapping, whether the new Library tiles sit below the pack rows after install, and whether the window overflows a small Windows screen. *(2026-12-17: + Save current no longer uses the browser prompt: it opens a name field in the strip (Round 2, 2.7), and a real-Electron probe saved a name with it. Built for 0.1.0-beta.2, not released.)* *(2026-12-18: Round 4 (4.5) leaves the dragged clips out of the snap targets, and a 3-pixel drag in the session's test page moved the clip and was not pulled back. How slow drags and snapping feel with a real pointer is still unchecked: `docs/CHECKLIST.md` rows 16h and 16i. Built for 0.1.0-beta.2, not released.)* *(2026-12-19: Round 8 folds the held packs into one row (8.3) and fits the first window to the primary screen's work area (8.4); both are unchecked on a real Windows screen: `docs/CHECKLIST.md` rows 28a and 9b. Built for 0.1.0-beta.2, not released.)*
- Which video formats Electron 44's preview cannot decode (MPEG-TS, WMV, MPEG-2, ProRes, 10-bit 4:2:2), and how long a long animated caption track takes to prepare before an export. *(2026-12-18: Round 6 (6.1) makes such a video say "Cannot preview this video" on the clip and "No preview" on its thumbnail; which real files are refused is still not measured: `docs/CHECKLIST.md` rows 11s and 11t. Built for 0.1.0-beta.2, not released.)*

Found 2026-12-27, while the printed photos and the card shapes were built, not fixed:

24. **A turned picture has a thin dark line at its straight foot in the file**
    (`rotationFilter`, 183 on cream).
25. **The Director draws its colour cards again with only the colour and the opacity**
    (`store.ts`), so a mix or a shape on one is lost in that drawing.
26. **Ten library faces that hold several weights are thickened by the browser** and not
    drawn in their own bold (`docs/EFFECTS.md` §83). Changing it changes cards people made.
27. **Exporting many stills takes much memory**: `-threads 1` before each one's `-i` would more
    than halve it, for 9 % of the time (`docs/EFFECTS.md` §84).
28. **A photo split while it is being printed** shows as two tiles in Upload.

Fixed the same day: the dashed box of a text card whose words wrap by themselves, which sat
too low because it counted the typed rows.

Found 2026-12-27, while Narration and the props' sounds were built, not fixed:

29. **A colour dragged in Look after a Build** costs about 36 ms a step, most of it the painting
    of the small posters. Rows out of sight could wait until the drag rests.
30. **With A1 and A2 deleted and only the Prop sounds track left**, a double-click on a song in
    Upload puts it on that track. Add music does not.
31. **A new audio track made beside the props' sounds is named A4**: the names count every track
    of the kind.

Found 2026-12-29, while the end of a film's picture was mended (`docs/EFFECTS.md` §91), not fixed:

32. **A colour layer over the timeline** (warm, cool, curves) softens the colours of the whole film, also where it is not:
    the filter changes the pixel format for all of it.
33. **A turned clip with Zoom in** has a thin dark line round it in the file. With the camera moves (item 8).
34. **The sound of a very long cut talk**: an export in parts makes its sound in one go, so a talk of more than about 130
    heard clips with long folder names on Windows, or 250 on the Mac, can still fail.
