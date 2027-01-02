# The new window

> Written 2026-10-02 from the second notebook (docs/SHEETS.md sheets 19–29) and a read of every control in the current UI by five Opus readers and a planner (573 controls, each opened at its file:line against `bd58eb5`). **Status: built.** The user answered §7 on 2026-10-02; all fourteen steps, 0–13, landed 2026-10-02 to 10-03 (`91971df` … the step 13 commit), each marked DONE in §6 with an As built note of what was measured; the last census found every one of 758 controls where the map says it is. This file is now the record of the move: §2–§5 are the plan as written, file:lines against `bd58eb5`, so "today" in them means then — where every control IS now is `docs/WHERE-THINGS-ARE.md`.
>
> *(2026-12-24: UI Round 1, cards to choose from in five tiles and two tiles off the grid, is recorded in §8, with the faults it found on the way. Read §8 before adding a button that turns into another button, or an import to a file both sides of the app read.)*


Draft, 2026-10-02. Read-only planning pass. Sources: the eleven photos in
`docs/sheets/2026-10-02/`, the user's eleven answers (relayed verbatim), the
transcription in `docs/SHEETS.md` sheets 19–29 (uncommitted in the working
tree), `docs/WHERE-THINGS-ARE.md`, and five inventories of the current UI.
Every file:line below was opened and spot-checked against the tree at `bd58eb5`
plus the uncommitted docs.

The rule this plan is written against is the one `WHERE-THINGS-ARE.md` opens
with: **a feature that exists but cannot be found is the same as one that does
not exist.** So every control the app has today gets a home below, or is listed
under "Decisions the user has to make".

---

## 1. Names

| thing | internal name | what the user sees | why |
|---|---|---|---|
| The user's "side car" (left panel: tile home + open tool) | **Shelf** — `components/shelf/Shelf.tsx`, `shelf/tools.ts`, store `shelfTool` | no title on the home; an open tool shows "← Tools · Beat sync" | `sidecar` is the Python helper (`src/main/sidecar/`, `docs/SIDECAR.md`, store `sidecarReady`/`sidecarError`, tooltip "AI sidecar running"; since 2026-10-16 the store keeps the whole status as `helperStatus`, and the screen says "the AI helper"). `shelf` appears nowhere in `src/` (grep: 0 files) and only as "off the shelf" in docs. |
| The small sidebar on the timeline for graphs and keyframes | **Curve tray** — `components/CurveTray.tsx`, store `trayOpen`, `trayTab` | rail label "Keys & curves" | `tray` is unused in `src/` and `docs/`; `rail` is already a rendering-path word (`docs/EFFECTS.md:2565`, `docs/PLAN.md:1141` "another rail"), `drawer` is a Library word, `bar` collides with SourceBar and progress bars. |
| The bottom-of-shelf area that appears on selection | **Trimmer dock** — `components/TrimmerDock.tsx` | "Trimmer" header, then the clip's controls | the user's own word |
| OUTPUT / EXPORT | `components/OutputStrip.tsx`, `components/ExportStrip.tsx`; store `outputOpen`, `exportOpen` | OUTPUT ▲ / EXPORT ▲ | store fields deliberately avoid a `strip…` prefix: `stripLayout`, `stripCount`, `stripPerHit`, `stripLook`, `stripBeatsPerHit`, `stripBursts`, `stripsBuilding` already mean Strip flashes |
| Canvas shape + view switch above the preview | `components/CanvasBar.tsx` | 16:9 Landscape · 9:16 Vertical · 1:1 Square | — |
| Settings, top right | `components/SettingsPanel.tsx`, store `settingsOpen` | ⚙ with a status dot | replaces the "AI" dot at `App.tsx:84-94` |
| The panel beside the picture (2026-11-27, the clip maker's layout, `docs/CLIPS.md` §10a) | **Foldout** — `components/Foldout.tsx`, `src/shared/foldout.ts`, store `foldout`, `data-foldout` | no name of its own: only its two tabs, "Clips" and "Transcript" | never "sidecar": that is the user's word for the left panel (the Shelf) and the code's for the Python process ("the AI helper" on screen) |

And one user-facing rename that follows from the first row: the Python helper's
on-screen name becomes **"AI helper"** (`App.tsx:86` "AI sidecar running/starting",
`MediaPool.tsx:236-239` "The AI sidecar is not running"). Otherwise the screen says
"sidecar" for one thing while the user means another. Code names stay.

`Inspector.tsx` keeps its file name and becomes the clip editor inside the dock.
That is deliberate: six tests pin per-clip JSX to that path (camera 165-169, steady
112-115, chromaKey 219-228, audioSurface 780-783), and keeping the path keeps them
honest without re-pointing. The component's title on screen becomes "Clip".

---

## 2. The new window

> **As built (2026-10-03):** the window is this diagram, the left column full height (§7.2) —
> steps 4–12 below. One thing in this section was wrong as written: the Panel sizes need an
> explicit `%` — `defaultSize="17"` with no unit opened the column at 420 px (step 8). The
> numbers measured on the built window, the Shelf's and the dock's floors among them
> (`dock.ts`), are in each step's As built note.
>
> **Changed 2026-11-27 (the clip maker's layout, `docs/CLIPS.md` §10a, `f8bd957` …
> `3d19ea0`):** the picture's row is now Toolbox | an always-rendered horizontal Group of
> the **fold-out panel** (`<Panel id="foldout" collapsible collapsedSize={0}
> defaultSize={0} minSize={280} maxSize="60%">`: shut by default, 40 % of the row at its
> first open), `FoldoutDivider` (disabled and `w-0` while shut, the house
> `DIVIDER_ACROSS` open, no double-click) and the picture (`<Panel id="picture"
> minSize="35%">`), the user's sketch's order: tool strip, panel, picture. The picture
> shrinks beside the panel and is never covered; the Preview never moves or remounts
> (§5's note). The left column's `maxSize` is `"45%"` (it was `"30%"`; the
> user, 2026-11-27: "now there is a boundry just extend it a little bit").

```
┌──────────────────────────────────────────────────────────────── ⚙• ┐  header (drag region; gear is no-drag)
│ SHELF (left column, full height)  │ [16:9][9:16][1:1]  [Src|Split|Out] ⚠ │  CanvasBar
│ ┌───────────────────────────────┐ │ ┌──┬────────────────────────────────┐│
│ │ home: 19 tiles, sketch order  │ │ │T │                                ││
│ │  — or an open tool's panel    │ │ │o │        Preview (flat)          ││
│ │  "← Tools · Grid split"       │ │ │o │                                ││
│ ├───────────────────────────────┤ │ │l │                                ││
│ │ TRIMMER DOCK (only when a     │ │ └──┴────────────────────────────────┘│
│ │ clip — or a Library sound —   │ ├──────────────────────────────────────┤
│ │ is selected): waveform, then  │ │ Transport                       │K │
│ │ the clip editor (Inspector)   │ │ Timeline (flat)                 │e │ ← Curve tray: a 28 px rail,
│ ├───────────────────────────────┤ │                                 │y │   closed by default; opens
│ │ OUTPUT ▲  30 fps · -14 · capt │ │                                 │s │   to ~320 px
│ │ EXPORT ▲  [Export]  ▬▬▬ 42%   │ │                                 │  │
│ └───────────────────────────────┘ │                                 │  │
└────────────────────────────────────┴──────────────────────────────────┘
```

**Width.** Read as: the Shelf and today's Output space *together* become about
35–40 % of what the two side panels take today (left 22 % + inspector 21 % =
43 % of the window, `App.tsx:502, 516`), i.e. about 16–17 % of the window:
~230 px at the default 1400 px window. Recommended Panel props:
`defaultSize="17" minSize={240} maxSize="30"` (strings are percent, numbers
are pixels in react-resizable-panels 4.12.4,
`node_modules/react-resizable-panels/dist/react-resizable-panels.d.ts:198-201,
293-295`). 240 px is the floor because the fixed chrome of a `Slider` row is
116 px (`Slider.tsx:40,50`), a `Keyframes` row ~146 px, the Camera direction
rows ~160 px, and `ColourCurve` is a 150 px square (`ColourCurve.tsx:26`, which
moves to the tray anyway). **This reading is Question 1** — the other reading
(35–40 % of the *window*) gives the preview no more room than today.

**Geometry.** The left column runs full height and the timeline sits under the
preview only (it does not run under the Shelf). The sketch draws an L (timeline
under the sidecar, preview down to EXPORT at bottom right), but the user's
answer moved OUTPUT and EXPORT to the left with the sidecar, and stacking
four things in a column that is only the top 62 % tall does not fit at the
680 px minimum window height (`src/main/index.ts:86-87`). **Question 2.**

What the preview gains, at 1400×900: today 60 % − 36 px toolbox ≈ 804 px wide
(`App.tsx:506-513`, `Toolbox.tsx:208` `w-9`); after, ≈ 1400 − 240 − 36 ≈ 1124 px.
The timeline also gets wider (≈1160 px against ≈1008 px today), because the
curve panel's 28 % (`App.tsx:539`) collapses to a 28 px rail.

**Height budget at the minimum window (1100×680).** Header 36 px; the source
row (`App.tsx:497`) is gone. Left column ≈ 644 px: two collapsed strip headers
56 px, leaving ≈ 588 px for Shelf + dock. Dock default 55 % ≈ 323 px (waveform
112 px, `LeftPanel.tsx:137` `h-28`, + ≈ 211 px of clip editor, scrolling). Shelf
≈ 265 px: the 19 tiles at three per row in a 240 px column are seven rows; the
home grid scrolls when the dock is open. Shelf and dock share a vertical
react-resizable-panels Group so the split can be dragged.

**Style.** Neumorphism (soft raised / pressed box-shadows) for the tiles and the
big buttons only; timeline, waveform, preview stay flat. **Base: a LIGHT cream,
with a faint paper-like texture** (the user, 2026-10-02, answering §7: "remove
the orange and make the background light cream like texture") — so the app
leaves its dark `ink` palette for a light one, which is also where neumorphism
reads best. **The orange (`flame`) accent goes; the accent is the 3dit blue** (the
tokens are `accent-*` since step 3). Video clips wore blue (`src/shared/edit/clipKind.ts`) and
`tests/voiceAndKinds.test.ts` forbids a clip kind wearing the accent, so in step 3 video moved to
violet and graphics to green (sky was tried first: its -700 border is 0.105 from accent-400 in
OKLab). The pressed state changes colour and
icon as well as shadow, never shadow alone (user-working-preferences /
forge-ui-relayout memory). The texture is one small tiled noise image on the
page background only, never on controls, so it costs nothing to paint. No `transform`, `filter`
or `backdrop-filter` on any ancestor of the three `fixed inset-0` overlays
(`Inspector.tsx:631, 1245`, `TextStylePicker.tsx:90`): any of those would become
their containing block and trap the font picker inside a strip.

---

## 3. Every control's new home

Legend for **how**: *move* = same component, new parent; *restyle* = same
behaviour, new look or new container; *build* = new code; *drop* = removed (nothing
is lost by it); *coming-soon* = shown, disabled, labelled.

### 3.1 Header and app shell

| control | today | new home | how | note |
|---|---|---|---|---|
| Project name, unsaved dot, path | `App.tsx:64` | unchanged | — | |
| Build stamp | `App.tsx:78` | unchanged | — | already `no-drag` |
| "AI" sidecar status dot | `App.tsx:84` | settings panel (dot on the ⚙ gear + "AI helper (Python)" row inside) | move | the gear MUST carry `no-drag` (header is `.drag-region`, `App.tsx:72`, `styles.css:67-72`); the dot today does not |
| Recovery banner, Recover / Discard | `App.tsx:432` | unchanged | — | |
| Exit full screen button | `App.tsx:473` | unchanged | — | pinned, `tests/fullScreen.test.ts:58-63` |
| Escape leaves full screen | `App.tsx:119` | unchanged | — | new overlays must mark their Escape handled |
| Shortcuts sheet | `App.tsx:466`, `Shortcuts.tsx:82` | unchanged | — | |
| New Project dialog (name, shape, rate, start) | `App.tsx:485`, `NewProject.tsx:35, 56, 96, 118` | unchanged | — | |
| Toasts | `App.tsx:33` | unchanged | — | |
| Keyboard map | `App.tsx:326` | unchanged | — | |
| Menu router (export, zoomFit…) | `App.tsx:276` | unchanged | — | `export` still lands on the listener, which moves to ExportStrip |
| Panel layout | `App.tsx:499-544` | rebuilt: left column \| (CanvasBar + Toolbox/Preview) over (Transport/Timeline \| Curve tray) | restyle | |
| Divider | `App.tsx:21` | unchanged | — | |
| Source row (Upload / YouTube / Narration) | `App.tsx:497`, `SourceBar.tsx:68` | Shelf tiles Upload / URL / Narration | move | the row goes; its MODES copy goes to the tile registry |
| Crash screen | `ErrorBoundary.tsx:41` | unchanged, plus one boundary per tool panel inside the Shelf | restyle | today one throw in any of ~19 panels replaces the whole window (`main.tsx:67`) |

(2026-11-25, after the 14 steps: **the Edit menu and text boxes**, the
paste fix, `7553972`, the session's. On macOS an editing key reaches a text
box only through the application menu, and the Edit menu's Cut, Copy,
Paste and Select All were custom items acting on clips, with the
accelerators CmdOrCtrl+X/C/V/A: they swallowed the key, so ⌘V in the URL
box went to the timeline's clipboard and pasted nothing, and there was no
right-click menu on a text box at all (Electron shows none of its own). Now
`src/shared/textEntry.ts` `isTextEntry` (new) says what a text box is (an
INPUT of type '', text, search, url, email, tel, password or number, a
TEXTAREA, anything editable in place; not a disabled box; a read-only one
counts); `App.tsx` reports `textFocus: isTextEntry(document.activeElement)`
with the menu's state and again on `focusin` and `focusout` (the type in
`src/preload/index.ts` `reportMenuState`); `src/main/menu.ts`
`MenuState.textFocus` and the pure `editSubmenu(state, send)`: with
`textFocus`, Cut, Copy, Paste, Delete and Select All are Electron's roles
(`cut`, `copy`, `paste`, `delete`, `selectAll`), otherwise the clip items
as before; Undo and Redo always the project's; Duplicate unchanged. The
pure `textContextMenu(params)` and `installTextContextMenu(window)` (called
from `src/main/index.ts`): right-click in a text box gives Cut, Copy,
Paste, a separator and Select All, each enabled from Electron's
`editFlags`; on selected text that is not editable, Copy; anywhere else
nothing. `tests/editMenuText.test.ts` (new), 10 cases; the session's ten
mutations each caught (the bug itself put back fails "gives Cut, Copy,
Paste, Delete and Select All to the text…"). Read by the session on the
harness page, on the Mac: a click in a text box made the report carry
`textFocus: true`, a click on the viewer `false`; the Electron half cannot
run there and was not run by the session. **The user tried it in the
development app on the Mac**: "perfect everything is good landed well"
(their word; no figure). Not read on the Surface. CI at `7553972` (run
45672761395): Windows green; the `macos-15` job cancelled by GitHub for no
runner, never started; the tree at `03937b4` holds the fix and its macOS
job passed there (run 45712905904). `WHERE-THINGS-ARE.md`'s header has the
map.)

(2026-12-01, **the window's buttons over the recovery bar**, `330d5f0`, the
session's alone. Your words that day, with a screenshot of the recovery bar
under the Mac's close, minimise and zoom buttons: "can you check in the edge
they the close and minimise are overlaping". On macOS the window is made with
`titleBarStyle: 'hiddenInset'` (`src/main/index.ts`), so the system draws the
three buttons over the top left of the page, and the recovery bar, the first
thing in the window when it shows, began under them ("Forge has unsaved work…"
read "orge has…"). Now `src/shared/windowButtons.ts` (new):
`WINDOW_BUTTONS_ROOM` 84 (the buttons end about 72 px from the left edge) and
`windowButtonsRoom(platform, fullScreen)`, 84 on a Mac outside full screen and
0 elsewhere (macOS takes the buttons away in full screen; Windows keeps its own
title bar); `App.tsx` gives the recovery bar (`data-recovery-bar`) a left
padding of the larger of 16 px and that room, from `navigator.platform`. The
header's centred title is capped at `calc(100% - 220px)` and cut with an
ellipsis, so a long path never runs under the buttons or the gear.
`tests/windowButtons.test.ts`, mutation-checked both ways (the room set to 0,
the bar's padding removed). The harness has no autosave to show the bar, so it
was not seen on screen, on the harness page or in the app; you have said
nothing of the fix since. The agents of beta day one, working the same evening,
read your request as unanswered and listed the other surfaces near that corner
(the New Project screen, Shortcuts, Settings, full screen) and the Windows title
bar as not looked at on screen; none was. CI at `330d5f0`: run 46782960830,
`macos-15` job 143125586154 success, `windows-latest` job 143125586611
success.)

(2026-12-03, later, **the update bar**, `b4837c3`, `efc181b`; `docs/BETA.md`
R11's third note, the session's design and its agents'. A second bar in the
window's top area, `src/renderer/src/components/UpdateBar.tsx`
(`data-update-bar`), mounted once by `App.tsx` right under the recovery
bar and above the header, as `<UpdateBar fullScreen={fullScreen} />`: it
takes the same full-screen state the recovery bar reads (a test holds App
to that one mount). Its look is the recovery bar's (the accent tint, the
border under it, 12 px words), with `Download` and `Later`; its left
padding is the larger of 16 px and `windowButtonsRoom(navigator.platform,
fullScreen)`, the recovery bar's rule: the room is 84
(`WINDOW_BUTTONS_ROOM`) on a Mac outside full screen and 0 in full screen
and on Windows, so the padding is 84 px or 16 px. `windowButtons.ts`
gained `WINDOW_BUTTONS_END` 72 and `WINDOW_BUTTONS_BOTTOM` 32 and
`windowButtonsBox(platform, fullScreen)`, the buttons' corner (0, 0 to
72, 32) where the room applies and none elsewhere, for the overlap
check; its comment says those two figures were read off the window by
eye, not measured. The recovery offer moved from `App.tsx`'s state into
the store (`recoveryOffer`), so the census can stand both bars up; the
recovery bar's words take the app's name from `APP_NAME`. Draws nothing
while there is no offer, which in a development app is always. Read on
the harness page only (§6, last part); not seen in the app, under the real
buttons or in full screen.)

(2026-12-03, later, **the Report card**, `c8453ab`, `e7f473b`; `docs/BETA.md`
R11's second note. A modal of its own beside the shortcuts sheet: Help ›
Report a Problem… sends `report`, and `App.tsx`'s menu router opens
`ReportProblem` as it opens `Shortcuts`. A backdrop over the whole window
(`fixed inset-0`, `z-[60]`, `p-6`) holding the card (`role="dialog"`,
`data-report-card`): `max-w-xl` wide and `max-h-full` high, so at the
smallest window, 1100×680, it is at most 632 px tall inside the backdrop's
padding. The card is `overflow-hidden` and never scrolls as a whole: its
log box (`max-h-48`, 192 px at most, and `min-h-0`, as is the part that
holds it) is the one part that gives up height, every other part is
`shrink-0`, so the Cancel, Copy and Send row stays on screen with the cut
note, a failure line and "Copied." all showing; a part that still did not
fit would read as cut off in the overlap check, not as scrolled. Its
Escape is marked handled (`tests/fullScreen.test.ts` lists it), so it
closes the card and not full screen. Read on the harness page only.)

(2026-12-08, **the Report card**, `6850863`, `20b7d51`; `docs/BETA.md`
R11's note of that day. A `shrink-0` line above Cancel, Copy and Send in
every face but after a send that worked: "Or write it on the project's
GitHub page." (a button, `window.open` on the fixed issues address) and
"That page is public."; the could-not-send sentence is now "The report
could not be sent. Press Copy to keep it, then paste it on the project's
GitHub page." Help has one report item. Looked at on the harness page at
1100×680 (`report-card-tallest`, 48bacf0): the GitHub line above Cancel,
Copy and Send, the log box not spilling onto it, the new sentence shown.)

(2026-12-08, **the first-run setup card**, `dbc90d8`, `020e61a`, `48bacf0`;
`docs/BETA.md`'s entry after R4. A third modal of the same shape,
`SetupScreen.tsx`: a scrim over the whole window (`fixed inset-0`,
`z-[60]`, `p-6`) holding the card (`role="dialog"`, `data-setup-card`),
`max-w-xl` wide and `max-h-full` high, `overflow-hidden`; its header (the
title and the X), its intro, its failure line and its foot (the
keeps-going line and Later) are `shrink-0`, and the body of five rows is
the one part that scrolls (`min-h-0 overflow-y-auto`), so at the
smallest window, 1100×680, the X and Later stay in view and the body
scrolls. A press on the scrim does nothing. **Keys**: a capture listener
on the window (`setupStops`) stops any key but Escape pressed outside the
card while it is on top and gives it the focus back, so the editor's
shortcuts never fire under it. **`covered`**: `App.tsx` draws it before
the Shortcuts and Report cards, which share its `z-[60]`, so Help's
cards open over it, and passes `covered={shortcutsOpen || reportOpen ||
newOpen}`, while which it lets every key go, Escape included, so one
Escape closes only the card on top; a new card drawn over it must join
that list (`docs/SECURITY.md` §13 rule 14). The three pictures the
session looked at, on the harness page at 1100×680 at `48bacf0`:
`setup-card` (as it first opens), `setup-card-tallest` (the header's X,
the red failure line above the foot, "Downloads keep going after you
close this." and Later all in view, the body scrolling) and
`report-card-tallest` (above). Not seen in the app.)

### 3.2 Sidecar (Shelf) home

| control | today | new home | how | note |
|---|---|---|---|---|
| Left-panel tab strip Media / Library / Transcript / Create | `LeftPanel.tsx:58` (tabs `11-34`) | Shelf home: tile grid | restyle | 19 tiles in the sketch's order (user: "order yes") |
| Media tab | `LeftPanel.tsx:12` | Shelf tile Upload | move | |
| Library tab | `LeftPanel.tsx:13` | Shelf tile Library | move | |
| Transcript tab | `LeftPanel.tsx:24` | Shelf tile Transcript | move | |
| Create tab ("auto") | `LeftPanel.tsx:33` | Shelf tiles Director … 3D props | move | the three names (Create / Automation / Auto) all go |
| Automation column header | `Automation.tsx:186` | — | drop | each tool has its own header |
| Tile busy badges | none | Shelf home | build | from `reelBuilding`, `gridBuilding`, `stripsBuilding`, `directing`, `baking`, `transcribing`, `pendingIngests` — a run started in a tile stays visible from Home |

(2026-12-09, the nine, `c8425bb`, `3a2bea1`, `bf34748`; §6's note of that
date. The grid is 18 tiles, no longer the sketch's order in two places:
Narration last, Strip flashes hidden for 0.1 by `HIDDEN_TOOLS`, so its busy
badge (`stripsBuilding`) is drawn nowhere.)

(2026-12-23, UI Round 1, `1a5407a`; §8. The grid is sixteen tiles: **3D
props** and **Depth / Parallax** joined Strip flashes in `HIDDEN_TOOLS`
(`shelf/tools.ts`), hidden and not deleted: the registry keeps its nineteen
entries and both component files stay. The shown order is Upload, URL,
Library, Transcript, Director, Beat sync / Cut to words, Transitions, One
photo, Grid split, Film strip, Text, Colour cards, Looks, Newspaper
clipping, Card ring, Narration. The folded strip is seventeen tiles, Home
and the sixteen, still two rows. A depth bake runs only inside a reel build,
so Beat sync's and One photo's busy badges show it.)

### 3.3 Upload tile ("Upload and Import are same")

| control | today | new home | how | note |
|---|---|---|---|---|
| Upload mode | `SourceBar.tsx:26` | Shelf tile Upload | move | |
| Add files (orange) | `SourceBar.tsx:91` | Shelf tile Upload — one **Upload** big button | move | merged with Import below |
| + Import | `MediaPool.tsx:146` | Shelf tile Upload — the same Upload button | move | both call `pickMedia` → `importAssets` |
| Drop zone + "Drop to import" overlay | `MediaPool.tsx:129`, overlay `261-267` | Shelf tile Upload | move | existing bug: a pool-tile drag raises the overlay (no `isAssetDrag` check, `131-141`) — fix with the grouped view in phase 2 |
| Offline bar + Relink… | `MediaPool.tsx:160` | Shelf tile Upload | move | |
| Empty state | `MediaPool.tsx:176` | Shelf tile Upload | move | |
| Pool tile (drag source) | `MediaPool.tsx:190` | Shelf tile Upload | move | keep `poolPayload` (`21-29`) and `DRAG_MIME` (`shared/dragPayload.ts:10`) |
| Pool tile double-click → timeline | `MediaPool.tsx:194` | Shelf tile Upload | move | |
| Thumbnail | `MediaPool.tsx:39` | Shelf tile Upload | move | |
| Name / kind icon / duration / tooltip | `MediaPool.tsx:208` | Shelf tile Upload | move | |
| Transcribe progress / cancel chip | `MediaPool.tsx:222` | Shelf tile Upload | move | already a % chip: SHEETS.md sheet 22's "no progress bar" status is wrong |
| Transcribe button (pool) | `MediaPool.tsx:233` | Shelf tile Upload | move | tooltip → "The AI helper (Python) is not running"; already exists for pool items (sheet 22's status line says it does not) |
| Pool grouped by kind (images / videos / audio) | none (sheet 03) | Shelf tile Upload | build | phase 2 |
| Image presets Warm / B&W / Shades | none (sheet 05) | Shelf tile Upload (image rows) | build | phase 2; nearest today: Looks `Inspector.tsx:1124` |
| Audio row Speed / Voice change | none (sheet 06) | Shelf tile Upload (audio rows) | build / coming-soon | phase 2; see Decision 4 on Voice |

(2026-11-20, after the 14 steps, item 4 of the three agreed before the beta:
`bb21eee`, `5b9160a` (Remove and the menu), `a0a16af`, `49c836e` (folders);
the map of the result is `WHERE-THINGS-ARE.md`'s Upload. **A right-click menu
on a pool tile** (`MediaPool.tsx` `PoolMenu`): Add to timeline; Transcribe /
Transcribe again; Relink…; Show in Finder / Explorer / folder
(`revealLabel`); Move to; and, apart, **Remove from project**, which never
touches a file on disk and, for a file clips play, asks in the menu's place
(`usedByText`, `removeWithClipsText`, `REMOVE_IT`, "Keep it"); one undo step
through `src/shared/edit/removeAssets.ts`; greyed and refused while a reel,
the grid or the Director builds (`removeWaits`, `REMOVE_WAITS`); walking away
is Keep it. **Folders**, one level, in the project file and never on disk
(`MediaAsset.folder`, `Project.folders`, `src/shared/edit/folders.ts`): New
folder beside MEDIA, a header per folder with its own menu (`FolderMenu`:
Rename, Remove folder), names typed in place, Move to and dragging a tile
onto a folder; a folder dropped from Finder or Explorer becomes one of the
same name (main's `listDropped`, `src/main/dropFolder.ts`; the notices,
`src/shared/dropped.ts` `droppedNotices`). That folders are one level, in
the project, and that a dropped folder becomes one, is the session's reading
of the owner's words ("make the user folder like option that user has like
same day or year photos folder, that matches his docs"), not yet confirmed
by the owner. **The menus' shared pieces** are in
`src/renderer/src/components/ui/Menu.tsx`, which ClipMenu now uses too:
moved out of `ClipMenu.tsx` (`bb21eee`), `MenuItem`, `MenuDivider`,
`Submenu`, `MenuShell`, `menuPosition`, `useMenuDismiss`, `MENU_WIDTH` 196,
`SUBMENU_WIDTH` 210; new, `swallowSecondClick` and `SECOND_CLICK_MS` 1000
(`5b9160a`), `submenuPlacement`, `SUBMENU_MAX_HEIGHT` 320 and
`SUBMENU_MIN_BELOW` 160 (`49c836e`). The pool's tiles cannot take keyboard focus, so
the menu is the pointer's. Census: the overlay home `poolmenu` (recipes
`poolmenu-photo`, `-video`, `-transcribed`, `-offline`, `-used-one`,
`-used-three`, `-ring`, `-busy`, `-move`, and `foldermenu`) and the upload
states `pool-folders`, `pool-folded`, `pool-rename`, `pool-new-folder`.
Tests: `tests/renderer/removeAssets.test.ts`, `poolRemove.test.tsx`,
`poolFolders.test.tsx`, `tests/folders.test.ts`, `tests/dropFolder.test.ts`;
the builders' and fixers' mutations, 27 + 15 and 30 + 14 by their reports,
each failed and was restored. The suite at `49c836e` on the Mac: Test Files
369 passed, 5 skipped; Tests 6034 passed, 66 skipped; `__forgeCensus()` at
1280×800: missing [], 984 checked, 12 skipped; CI green on both runners
(run 44819654305). Read on the harness page on the Mac, by the session: the
menu and its items, Remove at once and with its question, Keep it, Escape,
one undo step each way, real double-clicks stopping at the item, the
folders made, refused, folded, renamed and removed, tile drags, the stand-in
drops ("Day 1" twice, Locked, Huge), a 20-folder Move to opening upward at
1280×680, the build gate, a stale menu closing, a ring's photo. **Not built,
by the design:** picking a folder with the Upload button (on Windows one
dialog cannot offer files and folders together); selecting several tiles;
nested folders; sorting or searching; folders made by date; deleting any file
from disk; folders in the Library drawer; a folder dropped on the timeline or
the picture (it still fails with the probe's error); files from Finder
dropped on a folder's header (they import loose). **Open:** the owner's, in
the real app, Mac then Surface — a real folder drop (subfolders, a name like
"Bride 5:30pm", a second drop, a protected folder, a drive root "D:\"), Show
in Finder / Explorer with a converted HEIC, the file still on disk after
Remove, a real double-click on an item, right-click and long press on the
Surface's touch screen; whether one level in the project is what the owner
meant; left dangling after a removal, as timeline Delete leaves them,
another clip's `matte.clipId`, a moment's from / to, a kept graphic's
`subject.clipId` / `grounding.assetId` / `anchor.assetId` and a screen card's
`graphic.data.clipId`; a subject-track job of a removed file keeps running in
main (its result is refused); Show in Finder is offered for files the app
drew and shows the cache folder; the menus do not follow the pool's scroll or
a window resize (ClipMenu the same), and the tile menu can end up to 81 px
above a pointer near the window's foot; macOS packages (.photoslibrary,
.fcpbundle, .app) are walked as folders; a whole directory is read and
sorted before the entry bound applies; two dropped folders whose names match
(in case, or in their first 40 characters) merge without a word; folding is
not in the undo history; known files are matched by their exact path string;
keyboard — focus does not move into the menus, Move to opens only on hover,
the chevron has no `aria-expanded`; the New folder field is at the end of
the list; nothing says busy while a big drop is read and probed; ClipMenu's
items keep the double-click hole `swallowSecondClick` closes for the pool.)

(2026-12-03, the security fixes, B1 at `679786b`, `0b359be`; `docs/SECURITY.md`
§2. **The document's drop guard beside the three drop areas**: the Upload
panel, the picture and the timeline take their drops in their own handlers,
which cancel the event first; `installDropGuard(document)`
(`src/renderer/src/main.tsx`, `src/renderer/src/dropGuard.ts`
`refuseStrayDrag`) listens on the document after them, in the bubble phase,
and refuses only a `dragover` or `drop` none of them took, `dropEffect`
`'none'`, so a file or a link let go on the Shelf, the Trimmer dock, the
strips, the Curve tray or Settings does nothing (before, Chromium opened it
in place of the editor, and nothing there ever imported). Words or a link
dragged into a box someone can type in still go in; files never do; a
slider, a check box or a read-only box is refused. Main refuses the
navigation as well (`src/main/windowGuard.ts`). The harness page does not
install the guard, so its stand-in drops are as before. Not run: a real file
dropped from Finder or Explorer on each part of the window.)

### 3.4 URL tile

| control | today | new home | how | note |
|---|---|---|---|---|
| YouTube mode | `SourceBar.tsx:33` | Shelf tile URL | move | label "URL"; store id `'youtube'` (`store.ts:207`) goes with `sourceMode` |
| Link input | `IngestPanel.tsx:132` | Shelf tile URL | move | |
| Get | `IngestPanel.tsx:143` | Shelf tile URL | move | |
| Link-problem message | `IngestPanel.tsx:165` | Shelf tile URL | move | |
| Video / Audio / Instrumental / Vocal | `IngestPanel.tsx:173` | Shelf tile URL | move | sheet 07's MP4/MP3/Vocal/Instrumental already exist here |
| Quality 4K/1080p/720p/480p | `IngestPanel.tsx:191` | Shelf tile URL | move | |
| m4a / mp3 + split note | `IngestPanel.tsx:208` | Shelf tile URL | move | |
| Just a part of it | `IngestPanel.tsx:236` | Shelf tile URL | move | |
| From / To fields + length | `IngestPanel.tsx:250, 263, 271` | Shelf tile URL | move | keep `MIN_RANGE_MS` (`36`) for any multi-range UI |
| Fast cut / Exact cut | `IngestPanel.tsx:276` | Shelf tile URL | move | |
| "N downloads running — progress is in the panel on the right" | `IngestPanel.tsx:302` | Shelf tile URL | restyle | reword: "progress is under EXPORT, on the left" at step 7, "bottom left" once step 8 puts the strips at the foot of the column (Decision 7) |
| First-download yt-dlp note | `IngestPanel.tsx:309` | Shelf tile URL | move | |
| Get metadata, chapters, several ranges, Get transcript | none (sheet 07) | Shelf tile URL | build | phase 2 |
| Best clips | none (sheet 09) | Shelf tile URL | build | phase 3 |

(2026-11-23/25, after the 14 steps: step 4 of `docs/CLIPS.md`, §7.3–§7.7,
`e354cd8` … `d6000ed`, eleven commits pushed together on 2026-11-25; the map
of the result is `WHERE-THINGS-ARE.md`'s URL. **Best clips is built in the
URL tile**: `src/renderer/src/components/tools/BestClips.tsx`, mounted in
`IngestPanel.tsx` right after `<LinkTranscript />` (the rows and Clip
download) and above From and To, on screen whenever the box holds a link.
The lengths 1/2/3/4 min in a `role="group"` labelled "Clip length",
**Analyse**, the pointer and running lines, **Make it vertical** above the
cards, and up to three cards, each with **Clip it** at the foot of its text
column, the step 0 question in place on the asking card (Start new greyed
with its wait line while a card's clip is still downloading into the
project), and a clipped card's five step lines. **Sheet 27 drew the cards
side by side; they are built stacked** for the 240 px column (three across
would leave about 68 px each), each with a 48 px wide 9:16 face holding the
stretch's length in place of a thumbnail. Read by the session on the
harness page, on the Mac, 2026-11-25 (Analyse at 1 min on the harness's
twelve-row talk, no model): three stacked cards, each 216 × 142 px in the
240 px column, the face 48 × 85 px reading "1:03.6", "1:03.8" and "0:51.8";
the four lengths and Analyse do not fit one row at 240 px, so Analyse wraps
to a second row, right-aligned (the lengths' top at y 728, Analyse's at y
757); at a 620 px wide window the column is narrower still and the cards
hold: text wraps, nothing is cut, the face keeps its ratio. Not read in the
development app or on the Surface; a Devanagari, Telugu or emoji title, the
question's buttons and the step lines at the narrowest have not been looked
at. The store state is §3.22's note.)

(2026-11-27, the clip maker's layout, `docs/CLIPS.md` §10a; pieces 2–4,
`88f63ae` … `9a667f7`, and `7e7bfa5`. **The tile's rows are in the order of
the user's sketch** (`docs/SHEETS.md` sheet 30): `LinkBox` (the box, and the
button that read "Get", now **Download**, the sketch's word, or **Full
download** with the link's words shown; the row wraps only below a 5.5rem
box); `KindsRow`, the four kinds as one row whose chosen chip ("Video ·
1080p") is the button of a fold-down list in the flow under the row
(quality `link-quality`, format `link-format`; the store's `foldDownOpen`,
one list open at a time; a press on another kind chooses it and folds the
list; FoldDown's own `foldDownChoices` and `foldDownKeyDown`); Get
transcript and Analyse on one row; `LinkTranscriptStatus` and
`BestClipsPointer`; Just a part of it with the Transcript and Clips toggles
at its right end (`data-url-toggles`); Best clips' options (heading,
**Duration** as one fold-down list, Make it vertical); the download lines.
**What left the tile**: the link's rows, chips, run line, Clip download and
Add another clip (`LinkWords`), and Best clips' running line, cards and
notes (`BestClipsCards`), to the fold-out panel beside the picture: the
240 px column also holds the Trimmer dock. The "Clip length" group of four
buttons became the Duration list. `data-url-tile` is on the root. Read on
the harness page on the Mac, 2026-11-27: the overlap check clean at
1100×680 (the column at its 240 px floor), 1440×900 and 1920×1080, and
`__forgeClipsLayout()`'s left part `{ width: 244.6, sideways: false, past:
[] }` at 1440×900 and `{ width: 240 }` at 1100×680. Not read in the
development app or on the Surface.)

(Later on 2026-11-27 (`8c7aff5`), on the user's answer that evening ("it
goes like a  row of selection and in the end anallyse … so put the analyse
button after all the toggeles like a check listing"; `docs/CLIPS.md`
§16.112). **The order above is gone.** The tile is now: `LinkBox`;
`KindsRow`; Just a part of it (`data-just-a-part`) and its range box; Get
transcript on a row of its own with the Transcript toggle at its end
(`data-transcript-row`, `data-url-toggles`) and `LinkTranscriptStatus`;
`<BestClips />`; the download lines. **Best clips** is its heading with
`ClipsToggle` at that row's end, then ONE wrapping row, `data-best-row`
(also the `[data-fold-down="best-length"]` root): the Duration chip
(`data-best-duration`, the fold-down list's button; the list on a line of
its own under the row, `basis-full`), Make it vertical, the place of the
clip maker's later choices, and `<AnalyseButton />` last with `ml-auto`;
then `BestClipsPointer`. BestClips draws Analyse, the Clips toggle and the
pointer itself; IngestPanel no longer places them. Every chosen choice in
these rows is lit (`ui/lit.ts`, §6's last part). Read on the harness page
on the Mac, 2026-11-27, at 1440×900 with the tile 245 px wide: the row 221
× 55, Duration 113 × 25, Make it vertical 113 × 25 on the second line,
Analyse 62 × 25 at its end. Not read in the development app or on the
Surface; the user has not seen it.)

(2026-11-28/29 (lane 2, `8e66756`), the clip maker's lane 2, source and
count (`docs/CLIPS.md` §10a, "Lane 2 — source and count, as built";
`42fefb1` … `8e66756`). **Choose**: `LinkBox` holds Choose (quiet,
`data-choose`) before Download in one `shrink-0` group
(`data-source-buttons`), so they wrap together under a narrow box; it
picks ONE video or sound file (`pickMedia({ one: true })`, main's
`dialog:pickMedia` with "Video or sound" first), imports it as the Upload
tile does and makes it the tile's source. **The file as the source**:
`SourceFileBox` (`data-source-file`; "Your video", the name truncated, a
`Link2` button back to an empty link box) replaces `LinkBox`, and nothing
a link alone draws is drawn (the box, its problem line, `KindsRow`, Just a
part of it and its range, Get transcript, the yt-dlp note: each carries
`data-link-only` since `8e66756`). **Transcribe with Whisper**
(`TranscribeWithWhisper`, `data-whisper`, `data-whisper-link` for a link)
sits in `data-transcript-row` after Get transcript; its lines are
`FileWordsStatus` for a file and `LinkWhisperStatus` for a link, under
`LinkTranscriptStatus`, with `ListenElsewhere` for a link's press running
away from the box; M0's greyed "Listen to it" is gone. **Best clips' row**
is three chips and Analyse: How many (`best-count`), Duration
(`best-length`), Size (`best-size`), each through `rowChip` in a
`[data-fold-down]` box of its own (`display: contents`), each list
`order-last basis-full` under the whole row; Make it vertical is gone.
Read on the harness page on the Mac, 2026-11-29, at 1100×680 with the Size
list unfolded and the tile's row 216 px wide: three lines, How many 103 px,
Duration 113.5 px and Size 86.4 px, Analyse 61.7 px last; by eye, the tile
with a file as the source and a link's press at "Downloading the sound…
40%". Not read in the development app or on the Surface; Choose beside
Download at the 240 px column not measured, on either machine; the user
has not seen it.)

(2026-11-29 (lane 3, `992e684`), the clip maker's lane 3, captions
(`docs/CLIPS.md` §10a, "Lane 3 — captions, as built"). **Best clips' row**
gains a fourth chip after Size, **Captions** (`BEST_CLIPS_CAPTIONS`,
`data-best-captions-chip`, list `best-captions` in `BEST_CLIPS_ROW_LISTS`,
through `rowChip`, live while Analyse runs): One look, Smart 2, Smart 3,
Custom (`data-best-captions`). **Custom** keeps the list open and draws
`CaptionsCustom` on the list's line (`data-best-captions-custom`): Font, a
native select (`best-captions-font`, 144 px, so its open list is the
system's and covers nothing); Size, a minus and a plus button
(`data-best-captions-smaller`, `data-best-captions-larger`) either side of the per cent (`data-best-captions-
size`); Place, Top, Middle, Bottom (`data-best-captions-place`); three
groups that wrap whole. A later lane's chip goes after Captions and before
Analyse. Read on the harness page on the Mac, 2026-11-29, with the left
column stood up at 240 px: the row on 3 lines, Analyse last, 4 lines while
Analyse spins. Not read in the development app or on the Surface.)

(2026-11-30 (lane 4, `42fd5a4`), the clip maker's lane 4, music and
transitions (`docs/CLIPS.md` §10a, "Lane 4 — music and transitions, as
built"). **Best clips' row** gains two on / off chips after Captions,
both through `rowChip`, whose new `on` lights a chip only while on
(`data-lit` on every chip; the four value chips stay always lit), both in
`BEST_CLIPS_ROW_LISTS` and live while Analyse runs (`LIVE_IN_A_RUN`).
**Music** (`BEST_CLIPS_MUSIC`, `data-best-music-chip`, list `best-music`,
choices `data-best-music` `off`, `choose`, `song`): "Music · Off" unlit,
or the song's name cut to 14 characters (`chipName`) and lit; Choose a
song… keeps the list open and opens main's `dialog:pickMedia` with `{
one: true, sound: true }` (one file, the one filter "Sound"); a refused
file's line under the list (`data-best-music-refused`, `role="alert"`).
**Transitions** (`BEST_CLIPS_TRANSITIONS`, `data-best-transitions-chip`,
list `best-transitions`, choices `data-best-transitions` `off`, `on`):
live for the tile's own file, greyed, folded and reading Off for a link,
with `BEST_CLIPS_TRANSITIONS_LINK_TITLE`. A chip's value now truncates
inside the column (`min-w-0 truncate`), the whole value in its title.
Read on the harness page on the Mac, 2026-11-30, at 1100×680 with the
state `panel-card-steps-looks` kept: the left column 231 px, the row 207
px, five lines, How many | Duration, Size | Captions | Music |
Transitions, Analyse. Not read in the development app or on the
Surface.)

### 3.5 Narration tile

(2026-12-27: a tool since `c84c498`, for 0.1.0-beta.2; §8.9.)

| control | today | new home | how | note |
|---|---|---|---|---|
| Narration mode ("soon") + not-built-yet + soon sentence | `SourceBar.tsx:38`, `84, 100, 107-111` | Shelf tile Narration | coming-soon | reword `SourceBar.tsx:43` "the only part … that needs paid services" — it will not be once keys live in Settings |

(2026-12-09, the nine, `3a2bea1`, `bf34748`; §6's note of that date. The
tile moved from third to last; its tooltip, "Coming soon: give a topic; the
edit is written and assembled for you", is the folded strip's too.)

### 3.6 Library tile

| control | today | new home | how | note |
|---|---|---|---|---|
| Search + count | `Library.tsx:141` | Shelf tile Library | move | |
| Asset packs button | `Library.tsx:150` | Shelf tile Library | move | keep the auto-open when the catalog is empty (`65-70`, WHERE-THINGS-ARE 42-47) |
| Rescan | `Library.tsx:159` | Shelf tile Library | move | |
| Kind chips Fonts/Props/Stickers/Transitions/Titles/SFX | `Library.tsx:168` | Shelf tile Library | move | opens on Fonts (`37`) where nothing can be clicked — Decision 9 |
| Sticker category chips | `Library.tsx:185` | Shelf tile Library | move | |
| Embedded PackList | `Library.tsx:231` | Shelf tile Library | move | progress only updates while mounted (`PackList.tsx:31`) |
| Nothing here / Get {kind} → | `Library.tsx:237` | Shelf tile Library | move | |
| Font tile | `Library.tsx:357` | Shelf tile Library | move | |
| SFX row (audition / drag) | `Library.tsx:399` | Shelf tile Library | move | its trimmer is the dock (3.17) |
| Prop / sticker / title / transition tile | `Library.tsx:427` | Shelf tile Library | move | also reached from Text (titles), 3D props (props), Transitions (transitions) |
| Infinite-scroll sentinel | `Library.tsx:285` | Shelf tile Library | move | |
| PackList: Check for newer | `PackList.tsx:41` | Shelf tile Library | move | |
| PackList: status messages | `PackList.tsx:50` | Shelf tile Library | move | |
| PackList: Install / Cancel / Remove | `PackList.tsx:139` | Shelf tile Library | move | |
| PackList: progress bar | `PackList.tsx:159` | Shelf tile Library | move | |

(2026-11-15, after the 14 steps: the Library tile has a seventh drawer,
**Graphics**, after SFX, the graphics engine's seven templates as tiles
placed by a click or a drag, from try-out 1's piece 6, `e9f7923`,
`05c2c0e`, `81db7ca`; `docs/CLIPS.md` §6.6's try-out note and
`WHERE-THINGS-ARE.md`'s Library. It still opens on Stickers, Decision 9 as
answered in §7.6.)

(2026-11-25, after the 14 steps: the Graphics drawer holds ten tiles, the
last three, after Lower third, **Timeline**, **Before and after**
and **Versus**, step 6's 3D templates (`docs/CLIPS.md` §9, piece 1:
`8786882`, `136a3d3`; `graphics/library.ts`), placed by the same click or
drag in placeholder words: "2020" "First moment", "2022" "Second moment",
"2024" "Third moment"; "Before" "10", "After" "100"; "This one" "40",
"That one" "60". No new control: three more tiles in the same grid; the
census rows carry the count 10, which `tests/uiCensus.test.ts` ties to
`LIBRARY_GRAPHICS.length`. Placed from
the store's `placeLibraryGraphic` and looked at by the session on the
harness page, on the Mac, 2026-11-25, on a 16:9 project (not rated); not
read in the development app or on the Surface.)

(2026-12-23/24, UI Round 1, `1a5407a`, `16eaaf8`; §8. The **Props** drawer
now also places props: the hidden 3D props tile's panel
(`tools/Props3d.tsx`) is a block at its top, over the pictures, gone while
something is typed in the search. Under it are the app's own 138 props in
thirteen headings, there with nothing downloaded, then any other prop under
**More**. In the Props drawer, as in Graphics, the pack list stands UNDER
the pictures; in every other drawer it stays above them.)

### 3.7 Transcript tile

| control | today | new home | how | note |
|---|---|---|---|---|
| Select-a-clip empty state | `TranscriptPanel.tsx:49` | Shelf tile Transcript | move | still bound to the selected timeline clip; asset-keyed transcript is phase 3 |
| Language · N words | `TranscriptPanel.tsx:63` | Shelf tile Transcript | move | |
| Edit / Done | `TranscriptPanel.tsx:66` | Shelf tile Transcript | move | |
| Segment row (seek) | `TranscriptPanel.tsx:99` | Shelf tile Transcript | move | |
| Editable word | `TranscriptPanel.tsx:166` | Shelf tile Transcript | move | |
| Word correction input | `TranscriptPanel.tsx:183` | Shelf tile Transcript | move | |
| No transcript yet | `TranscriptPanel.tsx:121` | Shelf tile Transcript | restyle | its text points at "the caption button in Media" → "in Upload" |
| Listen for (vocabulary) | `TranscriptPanel.tsx:220` | Shelf tile Transcript | move | |
| Transcribe / again with these words | `TranscriptPanel.tsx:230` | Shelf tile Transcript | move | |
| Row selection + Clip it | none (sheet 08) | Shelf tile Transcript | build | phase 3, first of the three |

(2026-11-27, the clip maker's layout, `docs/CLIPS.md` §10a; piece 3,
`0d6b7f9`, `2e8f937`. **The tile is `TranscriptTile`**, one line (the
selected clip's language and word count, "This clip has no transcript yet.
Transcribe it beside the picture.", or "Select a clip to see its
transcript") and a **Transcript** toggle, pressed while the fold-out
panel's Transcript tab shows the clip's words (`foldoutShowsWords`), greyed
with no clip selected unless that tab shows the clip's empty face. Every
control in the table above, with Graphics and Find graphics, is the whole
`TranscriptPanel` (its rows, Edit and Graphics unchanged; its select-a-clip
line is now `SELECT_CLIP_TEXT`, and its file gained `TranscriptTile`), drawn
in the fold-out panel's Transcript tab
beside the picture. Pressing the tile opens the panel on the clip's words
(`Shelf.tsx` `goTo`, never `setShelfTool`). The Shelf registry's
`transcript` panel is `TranscriptTile`. What the user reported, Find
graphics' settings overlapping when a clip is selected, was read on the
harness page on the Mac, 2026-11-27: with the dock open, the Transcript tab
on the clip's transcript with Find graphics' results and dropped list, and
a graphic on the timeline, nothing overlaps (by eye, and
`__forgeClipItCheck`'s find `inside` and `clearOfDock` true).)

(Later on 2026-11-27 (`8c7aff5`). The tile's **Transcript** toggle is lit
while it shows (`lit(showing)`, `ui/lit.ts`). **A selected graphic**, the
user's "yes please" (`docs/CLIPS.md` §16.114): `TranscriptTile` and
`TranscriptPanel` read the selection through `wordsClipOf`
(`src/shared/wordsClip.ts`), so a graphic shows the words of the footage
clip it sits over (`footageOf`), the panel with one line over the rows,
`UNDER_GRAPHIC_NOTE` ("These are the words of the clip under the selected
graphic.", `data-words-under-graphic`); the selection stays on the
graphic, so the dock keeps the graphic's settings; a graphic over no
footage, a title or a card stays itself. Read on the harness page on the
Mac, 2026-11-27, in the states `dock-graphic` and `panel-clip-drops`; not
in the development app or on the Surface.)

(2026-11-28/29 (lane 2, `8e66756`). The panel's Transcript tab draws the
URL tile's own video's words when a file is its source: `LinkWords` with
the file's rows and **Clip it** (`data-file-clip-it`, one undo step,
nothing downloaded) in place of Clip download, then "It is on the
timeline." and Add another clip. The "Whose words" switch's first side
reads **Your video** (`FOLDOUT_FILE_WORDS`) where it reads The link, and
the empty face `FOLDOUT_FILE_EMPTY` "Your video has no words yet. Press
Transcribe with Whisper in the URL tile.". The Transcript tile itself is
unchanged. Read on the harness page on the Mac, 2026-11-29 (a run picked,
"0:39.6 selected", Clip it), not in the development app or on the
Surface.)

### 3.8 Director tile

| control | today | new home | how | note |
|---|---|---|---|---|
| Director section | `Director.tsx:152`, mounted `Automation.tsx:191` | Shelf tile Director | move | |
| Product | `Director.tsx:168` | Shelf tile Director | move | |
| Recipe + intent line | `Director.tsx:180` | Shelf tile Director | move | |
| More · N set | `Director.tsx:206` | Shelf tile Director | move | |
| Benefit / Audience / Tone / CTA / Length / Language | `Director.tsx:219, 227, 235, 248, 256, 270` | Shelf tile Director | move | Field label `w-16` (`35`) is fine at 240 px |
| Your pictures, in order + notes | `Director.tsx:282, 289` | Shelf tile Director | move | the Director's source picker; it cannot leave an item out (phase 2) |
| Model status row | `Director.tsx:311` | Shelf tile Director | move | stays, so Direct is never pressed blind |
| Model settings gear | `Director.tsx:326` | Shelf tile Director (opens the settings panel) | restyle | |
| Direct / Direct again | `Director.tsx:402` | Shelf tile Director | move | |
| Clear | `Director.tsx:410` | Shelf tile Director | move | |
| Result box + notes | `Director.tsx:417` | Shelf tile Director | move | |
| N clips placed | `Director.tsx:448` | Shelf tile Director | move | |

(2026-12-01, beta day one, `docs/BETA.md` R1 and R2, built on `01cd4d5`,
`cb76745`, `d1ed923`, `0920c0c` and `baa41a0`. **Length** keeps its own text
while typed in and gives the brief the length, held to `LENGTH_MIN` 6 …
`LENGTH_MAX` 90 whole seconds, only when left or on Enter; Escape puts the
brief's length back (`lengthBoxHandlers`); its tooltip `LENGTH_TITLE` "From 6
to 90 seconds". **Your pictures, in order** can now leave an item out: each
row's "Leave out" / "Put back" button (`leaveOutSwitch`,
`MediaAsset.leaveOut`), the row struck through while out, the header "N in the
ad" or "N of M in the ad" (`inTheAdLine`; it read "N slots"), and with every
row out, `ALL_LEFT_OUT_LINE` under the list; a Library item placed on the
timeline is never in it (`MediaAsset.library`). The result box shows a
no-beats note on its own line (`data-no-beats-note`), and the Recipe line on
Auto reads `RECIPE_AUTO_HINT`. Read on the harness page on the Mac only.)

(2026-12-09, the nine, `de76b36`; `docs/LLM.md`'s "Built — no call to action
of its own". The Call to action box's placeholder reads "Leave empty for
none" (it read "Shop now"); left empty, the ad has no call to action.)

### 3.9 Settings panel (top right)

| control | today | new home | how | note |
|---|---|---|---|---|
| Provider Auto / Ollama / LM Studio-or-Hosted | `Director.tsx:334` | settings panel | move | `modelPicker` (`115-149`) moves with it |
| Ollama Server + Model | `Director.tsx:348` | settings panel | move | |
| OpenAI-shaped Server + Model | `Director.tsx:361` | settings panel | move | |
| Key (write-only) + Save + Clear | `Director.tsx:370` | settings panel | move | keep write-only: only `hasKey` is read back (`375`) |
| Check again | `Director.tsx:395` | settings panel | move | the panel calls `refreshDirector` on open; Director keeps its mount call (`66-68`) |
| AI helper (Python) status | `App.tsx:84` (`sidecarReady`/`sidecarError`) | settings panel | move | since 2026-10-16 the store's `helperStatus` (App.tsx `applyHelperStatus`), drawn by `SettingsPanel.tsx` `HelperSection` from `shared/sidecar/row.ts` with the Install, Repair, Update, Remove and Check again presses (`docs/CLIPS.md` §3a.4) |
| Hosted voice (base URL, model, voice, key) | settings file only (`src/main/store.ts:25`), no UI | settings panel | coming-soon | phase 3 (Narration): needs a write-only IPC like the Director's |
| Pexels key | none | settings panel | coming-soon | phase 3 |

(2026-11-20, after the 14 steps, item 1 of the three agreed before the beta:
`161450a`, `3da8761` (the helper, the protocol, the setting, main),
`716a82a`, `80f92a8` (the window), `1b366ef` (the session's). **The AI
helper's row holds a choice of three speech models** where it had one line:
a radio group (`fieldset`, legend "Speech model") drawn by `HelperSection`
from `src/shared/sidecar/row.ts` `speechModelLines`, each line "Small · 464
MB · fastest", "Medium · 1.4 GB · more accurate, slower" or "Large · 2.9 GB ·
most accurate, slowest" (`src/shared/asr/speechModel.ts` `SPEECH_MODELS`),
then `ON_THIS_MACHINE` and, on the chosen one, `USED_BY_TRANSCRIBE`; each
absent model its own sized press, "Get the speech model · <size>"; one fetch
at a time, the other presses greyed with `SPEECH_MODEL_BUSY`, said under the
list too. Choosing never downloads: it writes the one app-wide setting
(`SPEECH_MODEL_SETTING`, `speechModel`, in the settings file's window half),
which main reads at each Transcribe. Since `1b366ef` a press or a fetch's
progress goes under its line's words when it does not fit beside them. The
map is `WHERE-THINGS-ARE.md`'s Settings; the record is `docs/CLIPS.md`
§3a.4's note of 2026-11-20, which carries what is not built and what is
open.)

(2026-12-03, the security fixes, B7 at `7256977`, `1a8943e`;
`docs/SECURITY.md` §8. **The two Server boxes are `AddressBox`**
(`SettingsPanel.tsx`): the typing stays in the box and is saved when the box
is left, on Enter, or when the panel closes under it (Escape, its X, a press
outside, by the unmount), once and only if it changed. It replaced
`onChange` → `setProvider` on every keystroke, where each save refreshed the
status and the status asked the half-typed address (`h`, `ht`, …) for its
models with the hosted key. The unmount save is there because a press
outside closes the card before the box would blur. An address typed and
never left is lost if the app quits with the panel open; a failed save is
not retried by leaving the box again unchanged; Escape saves. **The key's
lines** go in the row's existing reason line, through `plainError`, which
leaves them as written: `KEY_FOR_ANOTHER_ADDRESS`, `KEY_NEEDS_HTTPS` and
`KEY_NOT_SENT_ON` (`src/shared/director/keyBinding.ts`; the words are in
`WHERE-THINGS-ARE.md`'s Settings), and with the box cleared the pre-B7 "Add
the endpoint and your key in the Director settings". Read on the harness page
only; how the three lines wrap at the smallest window was not measured (see
the harness readings at the end of §6).)

(2026-12-03, later, **the Updates row**, `b4837c3`, `efc181b`, `075df5c`;
`docs/BETA.md` R11's third note. `UpdatesSection` in `SettingsPanel.tsx`,
after the AI helper's row and before the two "coming soon" rows: the
heading `Updates` with `Version <v>` at its right, a `role="switch"` row
`Tell me when a new version is out` (on by default), `Check now` in the
Key row's small style, dead while a check runs, and its line beside it
(`You have the newest version.`, or `Forge <v> is out.` with `Download`
drawn only for the release's own page, the version's line wrapping by
word inside the 320 px card) or the failure's sentence under it. The card
now carries `data-settings-card`, and the overlap check reads it for the
first time, as a card, in two states (§6, last part).)

(2026-12-08, **the foot line**, `dbc90d8`; the setup card's. After the two
"coming soon" rows, a small button in the Key row's style, `Show the setup
list` (`SETUP_REOPEN`), which closes Settings and opens the setup card.
Settings' AI helper, speech model and model-server sections were split
out as components (`HelperStatusSection`, `SpeechModelSection`,
`ModelServersSection`) so the setup card draws the same ones, and Settings
draws the same markup in its old order (`tests/renderer/setupScreen.test.tsx`).
The Updates row reads `Version 0.1.0-beta.1` since R7.)

### 3.10 Beat sync / Cut to words tile

| control | today | new home | how | note |
|---|---|---|---|---|
| Beat-synced reel header + photo count | `Automation.tsx:194` | Shelf tile Beat sync | move | |
| Music: MusicRange or Add music | `Automation.tsx:207` | Shelf tile Beat sync | move | Add music only imports (`174-182`); placing it is the phase-2 source picker |
| MusicRange name + readout | `MusicRange.tsx:175` | Shelf tile Beat sync | move | |
| MusicRange handles | `MusicRange.tsx:194` | Shelf tile Beat sync | move | keep the callback-ref observer (`49-60`) |
| MusicRange Use all | `MusicRange.tsx:219` | Shelf tile Beat sync | move | |
| Motion slider | `Automation.tsx:220` | Shelf tile Beat sync | move | also read by One photo (`store.ts:2171`) |
| Depth parallax checkbox | `Automation.tsx:236` | Shelf tile Beat sync (mirrored in Depth/Parallax) | move | same store field `reelParallax` in both |
| Cut to the words | `Automation.tsx:256` | Shelf tile Beat sync | move | |
| Transitions slider | `Automation.tsx:278` | Shelf tile Beat sync | move | also read by One photo |
| Analyse & build / Rebuild | `Automation.tsx:295` | Shelf tile Beat sync | move | guard copied verbatim: `reelBuilding \|\| gridBuilding \|\| images === 0 \|\| !musicClip` (`297`) |
| Stop | `Automation.tsx:303` | Shelf tile Beat sync | move | |
| Clear | `Automation.tsx:311` | Shelf tile Beat sync | move | |
| Progress block | `Automation.tsx:321` | Shelf tile Beat sync | move | |
| Orientation mismatch banner + Switch | `Automation.tsx:342` | canvas | move | see 3.15 |
| Notes (import photos / N placed) | `Automation.tsx:358` | Shelf tile Beat sync | move | |

(2026-12-09, the nine, `a7f1614`, `11d7b96`, `9e3d294`; §6's note of that
date. Add music no longer only imports: the store's `addMusic` places the
song on the first unlocked audio track (else the first audio track), or, when an audio track holds a
clip or there is none, imports it only with a line under the button. The
Depth parallax line now gives "about 11 to 14 seconds per photo" and the
first bake's downloads.)

(2026-12-23, UI Round 1, `1a5407a`; §8. The **Depth parallax** checkbox has
one home on screen, here: the tile that mirrored it is hidden. Its line now
also says the layers are "kept on this computer, not in the project file".
Build, Stop and Clear take a double-click as one press.)

### 3.11 One photo tile

| control | today | new home | how | note |
|---|---|---|---|---|
| Caption textarea | `Automation.tsx:387` | Shelf tile One photo | move | |
| Build from one photo | `Automation.tsx:400` | Shelf tile One photo | move | guard verbatim (`402`) |
| Clear | `Automation.tsx:408` | Shelf tile One photo | move | |
| "Uses the selected photo, or the first one" | `Automation.tsx:418` | Shelf tile One photo | restyle | becomes the "Uses:" line; `buildOnePhotoReel(assetId?)` (`store.ts:528`) already takes an id |
| Motion + Transitions (shared with Beat sync) | `Automation.tsx:220, 278` | Shelf tile One photo (mirror) | move | One photo reads both and has no control of its own; without a mirror it loses two options |
| Progress + Stop (shared reel state) | `Automation.tsx:303, 321` | Shelf tile One photo (mirror) | move | shares `reelBuilding`/`reelStage`/`reelCancelled` (`store.ts:2207, 2328`) |

(2026-12-23, UI Round 1, `1a5407a`; §8. A note over the build button holds
what only the Depth / Parallax tile said: the time ("About 11 to 14 seconds
the first time"), what the first photo downloads, where the layers are kept,
and that Camera in the Trimmer then offers Depth "for that photo when it has
layers to move apart". The button row takes a double-click as one press.)

### 3.12 Grid split tile

| control | today | new home | how | note |
|---|---|---|---|---|
| Pieces (rows × cols) | `Automation.tsx:441` | Shelf tile Grid split | move | |
| Square / Circle / Waves | `Automation.tsx:457` | Shelf tile Grid split | move | |
| Order | `Automation.tsx:474` | Shelf tile Grid split | move | |
| Landing | `Automation.tsx:489` | Shelf tile Grid split | move | |
| Cadence | `Automation.tsx:505` | Shelf tile Grid split | move | |
| Gutter | `Automation.tsx:520` | Shelf tile Grid split | move | |
| Tilt | `Automation.tsx:536` | Shelf tile Grid split | move | |
| Build grid | `Automation.tsx:553` | Shelf tile Grid split | move | guard verbatim (`558`); `buildGrid(assetId?)` (`store.ts:697`) |
| Clear | `Automation.tsx:568` | Shelf tile Grid split | move | |
| Music vs even cadence note | `Automation.tsx:578` | Shelf tile Grid split | move | |

### 3.13 Strip flashes / Film strip / 3D props tiles

| control | today | new home | how | note |
|---|---|---|---|---|
| Strips layout Columns/Bands/Diagonal | `Automation.tsx:602` | Shelf tile Strip flashes | move | |
| Slices | `Automation.tsx:619` | Shelf tile Strip flashes | move | |
| At once | `Automation.tsx:635` | Shelf tile Strip flashes | move | |
| Rate | `Automation.tsx:651` | Shelf tile Strip flashes | move | |
| Look | `Automation.tsx:666` | Shelf tile Strip flashes | move | |
| Stutters | `Automation.tsx:682` | Shelf tile Strip flashes | move | |
| Add flashes | `Automation.tsx:699` | Shelf tile Strip flashes | move | guard verbatim (`701`); its input is a timeline shot, not a pool item |
| Clear | `Automation.tsx:707` | Shelf tile Strip flashes | move | |
| "Uses the shot under the playhead" | `Automation.tsx:717` | Shelf tile Strip flashes | restyle | the "Uses:" line |
| Filmstrip Panels | `Automation.tsx:737` | Shelf tile Film strip | move | |
| Filmstrip Length | `Automation.tsx:753` | Shelf tile Film strip | move | UI 1–12 s vs store 1–15 s (`store.ts:3535`) — leave as is |
| Build strip | `Automation.tsx:770` | Shelf tile Film strip | move | |
| Clear | `Automation.tsx:778` | Shelf tile Film strip | move | |
| Props On/Off | `Automation.tsx:798` | Shelf tile 3D props | move | |
| Frequency | `Automation.tsx:815` | Shelf tile 3D props | move | |
| Place props | `Automation.tsx:832` | Shelf tile 3D props | move | gate is "any transcript" but the rule reads video-track transcripts only (`shared/automation/apply.ts:52-57`) — note, not fixed in phase 1 |
| Clear | `Automation.tsx:840` | Shelf tile 3D props | move | |
| Warnings | `Automation.tsx:850` | Shelf tile 3D props | move | |
| Why these fired | `Automation.tsx:865` | Shelf tile 3D props | move | |

(2026-12-09, the nine, `c8425bb`, `b1f1640`; §6's note of that date. The
Strip flashes rows have no home on screen in 0.1: the tile is hidden, its
panel kept. **Props On/Off** is gone: Frequency and Place props show at
once.)

(2026-12-23/24, UI Round 1, `1a5407a`, `16eaaf8`; §8. The 3D props tile is
hidden. **Frequency**, **Place props** (**Regenerate** once some are
placed), **Clear** and **Why these fired** are one block in Library > Props,
headed "Place props on spoken words"; the component is still
`tools/Props3d.tsx`, mounted once, in `Library.tsx`. The gate noted in the
table is closed: the button waits for a transcribed clip on a video track
that is showing, the clips the rule reads (`hasTranscribedClip`), and says
so: "Transcribe a clip on a video track that is showing: props fire on its
spoken words.")

### 3.14 One-click tools: Text, Colour cards, Grade, Newspaper clipping, Card ring, Transitions, Depth/Parallax

| control | today | new home | how | note |
|---|---|---|---|---|
| + Text | `LeftPanel.tsx:82` | Shelf tile Text | move | panel: + Text card, "title templates → Library · Titles", count on timeline; its editor is in the dock |
| + Colour | `LeftPanel.tsx:88` | Shelf tile Colour cards | move | editor (colour + opacity, `Inspector.tsx:1379`) in the dock |
| + Grade | `LeftPanel.tsx:95` | Shelf tile Grade | move | panel says: Colour, Looks, .cube are in the dock; the tone curve is in the Curve tray |
| + Newspaper clippings | `LeftPanel.tsx:109` | Shelf tile Newspaper clipping | move | PaperPanel in the dock |
| + Card ring | `LeftPanel.tsx:116` | Shelf tile Card ring | move | uses the first 12 pool photos (`store.ts:2638-2648`) — said in the "Uses:" line |
| Transitions (library drawer) | `Library.tsx:168` (kind `transition`, `KINDS 13-20`) | Shelf tile Transitions | move | the tile opens Library on Transitions; Library keeps the chip too |
| Depth/Parallax tile | none (reel checkbox `Automation.tsx:236`; Camera Depth `CameraPanel.tsx:64`) | Shelf tile Depth/Parallax | build | phase 1: a pointer panel that mirrors the reel toggle and says where Depth lives; "bake this photo" on `bakeParallax` (`store.ts:4683`) is phase 2 — Decision 5 |
| Text on the picture (Toolbox) | `Toolbox.tsx:149` | canvas (unchanged) | — | |

(2026-12-09, the nine, `0076064`, `a5282d3`; §6's note of that date. The
Transitions tile's drawer begins with a **Built in** row, the eight
built-in transitions; the Depth/Parallax pointer's line gives the wait,
"About 11 to 14 seconds a photo".)

(2026-12-23, UI Round 1, `072cf64`, `34a8318`, `bcbf566`, `1a5407a`; §8.
The five Add buttons keep their tiles, and under each there are now cards to
choose from: 43 text cards, 30 flat colours, 12 mixed shades (and since
2026-12-26 eight glows), eight
looks, four papers, one ring. The table's **Grade** tile is called **Looks**
on screen and its button **+ Look**; its id is still `grade`. The
**Depth/Parallax tile** is hidden: its checkbox is Beat sync's own (§3.10),
its facts are in One photo's note (§3.11), and Depth is under Camera in the
Trimmer, as before. `tools/DepthParallax.tsx` stays for the day it returns
as a real tool, "Bake this photo".)

### 3.15 Canvas

| control | today | new home | how | note |
|---|---|---|---|---|
| Aspect 16:9 / 9:16 / 1:1 | `Inspector.tsx:391` | canvas (CanvasBar) | move | 1:1 kept as the third, smaller option — Decision 1 |
| "Changing this re-solves every clip's reframe" | `Inspector.tsx:409` | canvas (tooltip) | restyle | |
| Preview Source / Split / Output | `Inspector.tsx:497` | canvas (CanvasBar) | move | view state (`splitRatio`), never the dead `previewMode` |
| "Drag the divider…" hint | `Inspector.tsx:518` | canvas (tooltip) | restyle | |
| Orientation mismatch + Switch | `Automation.tsx:342` (computed `148-158`) | canvas (chip beside the shape switch) | move | computed by a pure function so it is testable; serves every photo tool, not just the reel |
| Reframe offer: "Landscape video on a 9:16 canvas" + **Reframe to 9:16** | none (CLIPS §4.8, built 2026-10-13) | canvas (the chip slot, ahead of the photo chip) | build | `shared/edit/reframeOffer.ts`; calls `reframeAll`, never `setAspect`; greyed "needs the AI helper"; the shape words go below 57rem |
| A followed clip's drags (the Source rectangles, the Output picture) | none (CLIPS §4.7) | canvas, in the Reframe tool's split | build | `CropOverlay.tsx` `FollowedCrop` / `FollowedOutputDrag`; the Output drag moves the picture with the pointer; mounts only beside a Source viewport (Reframe opens the split) |
| Select / Reframe / Thirds / Safe / Text / Mask / Blur / Paint | `Toolbox.tsx:114, 122, 133, 141, 149, 173, 184, 195` | canvas (unchanged) | — | |
| Drop onto the picture | `Preview.tsx:1004, 1953` | canvas (unchanged) | — | |
| Drop chip Fill / PiP / blurred | `Preview.tsx:2047` | canvas (unchanged) | — | |
| Reframe rectangle | `Preview.tsx:1986` | canvas (unchanged) | — | reader-flagged misplacement at split 0 (`1327-1337`, `1753-1759`) is pre-existing; check it in the harness at step 4 |
| Text, transform, mask, key-pick overlays | `Preview.tsx:1991, 2000, 2013, 2023` | canvas (unchanged) | — | |
| "Not at this moment — go to it" | `Preview.tsx:2076` | canvas (unchanged) | — | |
| Split divider + labels | `Preview.tsx:2086, 2090` | canvas (unchanged) | — | |
| No clip under the playhead | `Preview.tsx:2107` | canvas (unchanged) | — | |
| Empty-canvas text "or open Create and press Direct" | `Preview.tsx:1704`, text `1715` | canvas | restyle | → "or open Director and press Direct" |
| Live captions | `Preview.tsx:1723` | canvas (unchanged) | — | its font ensure moves to the app shell (3.19) |
| Playback / mixer loop | `Preview.tsx:1785` | canvas (unchanged) | — | the Preview must never remount on a shape switch |

### 3.16 Output strip

| control | today | new home | how | note |
|---|---|---|---|---|
| Frame rate 24/25/30/50/60 | `Inspector.tsx:420` | output strip | move | re-point `tests/frameRate.test.ts:160-161` |
| Loudness Off / -14 / -16 / -23 | `Inspector.tsx:452` | output strip | move | keep two columns (`454-459`) |
| Captions On/Off | `Inspector.tsx:540` | output strip | move | |
| Captions Reset edits | `Inspector.tsx:533` | output strip | move | |
| Caption presets | `Inspector.tsx:567` | output strip | move | |
| Caption Style picker | `Inspector.tsx:604` | output strip | move | `captionSample` (`166-180`) moves with it |
| Caption Animation picker | `Inspector.tsx:609` | output strip | move | |
| Caption Font + FontPicker overlay | `Inspector.tsx:615, 628` | output strip | move | overlay stays `fixed inset-0`; strip must not use transform |
| Caption Size / Words | `Inspector.tsx:659, 669` | output strip | move | |
| Caption Place / Margin | `Inspector.tsx:687, 706` | output strip | move | |
| Caption Colour (words · spoken) | `Inspector.tsx:719` | output strip | move | |
| Drawn-captions notice | `Inspector.tsx:741` | output strip | move | |
| Nothing transcribed yet | `Inspector.tsx:759` | output strip | move | |
| Collapsed summary ("30 fps · -14 LUFS · captions on") | none | output strip | build | so a closed strip still tells you what the file will be; the ASCII minus, as the Loudness buttons write the number (`shared/project/outputSummary.ts`) |
| 3×3 caption style grid | none (sheet 11) | Shelf tile Narration | build | phase 2/3 |

(2026-11-25, step 7's creator style, `docs/CLIPS.md` §10's Built notes:
`5ce2cb3`, `6ac4db0`, `00bf867`, `8730ff7`. The strip gained a last section,
**"My look"**, after Graphics: `LookSection` in `OutputStrip.tsx`, no state
of its own (the form is the store's `lookDraft`). The saved looks as rows
(a click applies both styles in one undo step; the row that matches the
project lit), each with an always-visible download icon (Export) and X
(Remove); "Save this look" opening three boxes with Save and Cancel;
"Import a look" beside it; the last look action's notes inline under the
buttons. Long names are cut with an ellipsis, whole in the row's title. At
the 240 px column, as the session saw it on the Mac's harness page on
2026-11-25 (viewport 1280×900, three looks, one named in 61 characters):
the rows with their two icons, the long name cut, the two buttons side by
side, no sideways scroll; not rated. The census: 29 rows in `output`,
standing for 31 carriers; the session read `__forgeCensus()` there at
1058 checked, 12 skipped, missing [] (1029 before).)

(2026-11-29 (lane 3, `992e684`), `docs/CLIPS.md` §10a: the caption block
gains the **Looks** row, `CaptionLooksRow` in `OutputStrip.tsx`, under the
caption presets and before the Style and Animation pickers: the heading
"Looks", then One look, Smart 2, Smart 3 in a three-column grid
(`data-caption-looks`, `role="group"` named by the heading,
`data-caption-looks-choice`), greyed with the presets while captions are
off, and one line under it (`data-caption-looks-line`) while captions are
on with Smart 2 or Smart 3. A track with looks takes the canvas bake, so
the drawn-captions notice shows for it. "My look" carries the looks in
turn. The census gained 8 rows for it; overlap states `output-looks`,
`output-looks-longest`, `output-captions-off`, `output-looks-off`.)

(2026-12-03, later, **the drawn-captions note's face sentence**, `259e62b`;
`docs/CLIPS.md` §16.131, `docs/EFFECTS.md` §66. A one-look track in a face
the libass export cannot find by its name (`captionRoute`'s new `face`,
the 14 families of `src/shared/captions/libassFaces.ts`, the Clean
preset's Montserrat among them) is drawn by the canvas bake, so the
drawn-captions note shows for it. The note ends with `CAPTIONS_DRAWN_FACE`
for any track whose style's face is one of the 14, a Smart 2 or Smart 3
track included (`face` is read from the style whatever the looks; the
strip draws it on `captionRouting.face && !captionRouting.indic`):
"Burned in, these captions would come out in another font." (a constant
in `OutputStrip.tsx`, under its own comment since `075df5c`); not for a
Hindi or Telugu track, whose sentence says why it is drawn. One census
row (`captions-drawn-face`, the Clean preset) and the overlap state
`output-captions-face`.)

### 3.17 Export strip

| control | today | new home | how | note |
|---|---|---|---|---|
| Inspector 'Output' title | `Inspector.tsx:377` | — | drop | the strips have their own headers |
| Export settings (Size, Codec, Quality, Mbps, Speed, Audio, File) | `Inspector.tsx:767`, `ExportSettings.tsx:82, 101, 124, 146, 170, 189, 203` | export strip | move | check the `grid-cols-4` rows (`124, 170`) at 240 px |
| Only between the marks | `ExportSettings.tsx:219` | export strip | move | `useRange` state moves with onExport |
| Export button | `Inspector.tsx:770` | export strip (in the header, visible when collapsed) | move | |
| + Save current | `Inspector.tsx:793` | export strip | move | |
| Saved preset rows | `Inspector.tsx:818` | export strip | move | |
| Preset remove X | `Inspector.tsx:833` | export strip | move | |
| Exports job list | `Inspector.tsx:1712` | export strip (running job's bar also in the collapsed header) | move | shows downloads too — Decision 7 |
| "Finding the subject · <file>" job row | none (CLIPS §4.8, built 2026-10-13) | export strip (the same list) | build | `ExportStrip.tsx` `jobName`; its stage in place of a speed; cancellable while queued; no Show in folder |
| onExport flow | `Inspector.tsx:218` | export strip | move | moved verbatim; re-point `tests/exportB2.test.ts:296-341` |
| File > Export listener | `Inspector.tsx:367` | export strip (component always mounted) | move | collapse hides the body by class, never by unmount |

(2026-11-27, `3d19ea0`, found by the overlap check on its first run: the
`grid-cols-4` rows this table said to check at 240 px did not fit. At the
left column's default width a cell of the Quality row (with Bitrate) and
the Speed row is 49.9 px, and at 11 px "Standard" measured 47.1 px,
"Balanced" 47.8 px, "Smallest" 44.2 px (a Range, on the harness page, the
Mac); with `px-2` each side "Standard" and "Balanced" ran past their
buttons (scroll widths 55 and 56 in 50). `ExportSettings.tsx`'s
`segment(on, four)`: the four-to-a-row buttons take `px-0 text-[10.5px]`
(45.6 px of word in 50 on the Mac's font), the other rows keep `px-2
text-[11px]`. A first fix, `px-1`, left "Balanced" at 52 in 50. Older than
the lane; not measured on Windows' fonts.)

(2026-12-17, `76db1bc`, Round 2 of `docs/POLISH.md`, built for
0.1.0-beta.2, not released: three things the table did not have. An export
being prepared is the Exports list's first row (its file's name, an X,
a bar, "Preparing" and "drawing the cards · n of N" or "drawing the
captions · n of N"), and the collapsed header's bar shows it when no job is
under way. **+ Save current** opens a name field in the strip (its label
"Name these settings", Enter or **Save**, Escape), in place of
`window.prompt`, which does nothing in Electron. Closed, the header reads
"marks only" when the marks cut the export, not while its bar is shown:
the header has 69 px beside Export at the column's 240 px, "marks only" is
54 px, and the builders' "only between the marks" needed 118 and read
"only betwee…" (measured in the harness). The current map is
`docs/WHERE-THINGS-ARE.md`.)

### 3.18 Trimmer dock (shown only when a clip — or a Library sound — is selected)

| control | today | new home | how | note |
|---|---|---|---|---|
| Waveform dock (always on) | `LeftPanel.tsx:137` | trimmer dock | move | the "always visible" comment (`134-136`) goes; shows on selection only |
| Waveform empty states | `Waveform.tsx:252` | trimmer dock | move | |
| Audition header / handles / Add at playhead | `Waveform.tsx:264, 284, 305` | trimmer dock | move | dock shows for `audition` too, or the only trim-before-the-timeline is lost; nothing ever calls `setAudition(null)` today — the dock's X and the Library tile closing do |
| Clip header / source timecode | `Waveform.tsx:324` | trimmer dock | move | |
| Clip in/out handles | `Waveform.tsx:345` | trimmer dock | move | |
| Waveform canvas | `Waveform.tsx:121` | trimmer dock | move | |
| 'Clip' header | `Inspector.tsx:848` | trimmer dock | move | |
| Name / Start / End | `Inspector.tsx:854` | trimmer dock | move | |
| Duration slider | `Inspector.tsx:859` | trimmer dock | move | 0.2–15 s only; overlaps the Trimmer later |
| Source in / Reframe | `Inspector.tsx:874` | trimmer dock | move | |
| Size / Opacity / X / Y / Rotate | `Inspector.tsx:886` | trimmer dock | move | |
| Speed panel | `Inspector.tsx:937`; `SpeedPanel.tsx:30, 39, 58, 74, 84, 103` | trimmer dock | move | |
| Steady | `Inspector.tsx:940`; `SteadyToggle.tsx:19` | trimmer dock | move | stays in `Inspector.tsx` — `tests/steady.test.ts:112-115` |
| Follow the subject / Unfollow, the first-time size, shots · stacked, Stack two people, the notes, Follow: (greyed) | none (CLIPS §4.8, built 2026-10-13) | trimmer dock (under Steady, video clips) | build | `tools/ReframePanel.tsx`, mounted in `Inspector.tsx`; "needs the AI helper" only with the Follow button; no salient controls (§16.35) |
| Camera (None/Move/Shake/Depth, rows, Amount, Rate/Settle, Hold, notes) | `Inspector.tsx:943`; `CameraPanel.tsx:64, 78, 95, 115, 128, 145, 165` | trimmer dock | move | stays in `Inspector.tsx` — `tests/camera.test.ts:165-169` |
| Paper (word, mode, shape, typewriter, looks, pages, customise) | `Inspector.tsx:946`; `PaperPanel.tsx:49, 63, 87, 109, 125, 145, 171` | trimmer dock | move | |
| Card ring (count, geometry, spin, tilt/roll, facing) | `Inspector.tsx:949`; `CarouselPanel.tsx:25, 32, 74, 88, 105` | trimmer dock | move | |
| Sound: Mute | `Inspector.tsx:964` | trimmer dock | move | |
| Sound: Level fader | `Inspector.tsx:983` | trimmer dock | move | |
| Envelope-overrides-fader note | `Inspector.tsx:998` | trimmer dock | move | stays beside the fader — `tests/audioSurface.test.ts:780-783` |
| Crossfade with the clip before | `Inspector.tsx:1015` | trimmer dock | move | |
| Mask (Add, Edit on picture, Remove, Animate, prev/next, shape, mode, sliders) | `Inspector.tsx:1030`; `MaskPanel.tsx:62, 88, 119, 168, 186, 203` | trimmer dock | move | modal with the preview: the dock stays open while a clip is selected |
| Key (Add, Remove, swatch, Pick, Range/Soften/Despill) | `Inspector.tsx:1033`; `KeyPanel.tsx:30, 53, 90` | trimmer dock | move | order Mask < Key < Colour Reset pinned — `tests/chromaKey.test.ts:219-228` |
| Colour Reset | `Inspector.tsx:1043` | trimmer dock | move | |
| Temp / Tint / Bright / Contrast / Saturate | `Inspector.tsx:1057` | trimmer dock | move | plus a "Tone curve…" link that opens the Curve tray on Colour |
| LUT name + Remove + Intensity | `Inspector.tsx:1098` | trimmer dock | move | |
| Looks grid (7) | `Inspector.tsx:1124` | trimmer dock | move | list comes from the hoisted loader |
| or load your own .cube… | `Inspector.tsx:1147` | trimmer dock | move | |
| Text card textarea | `Inspector.tsx:1166` | trimmer dock | move | |
| Text layout presets | `Inspector.tsx:1181` | trimmer dock | move | |
| Text Style picker | `Inspector.tsx:1210` | trimmer dock | move | |
| Text Animation picker | `Inspector.tsx:1223` | trimmer dock | move | |
| Text font + FontPicker overlay | `Inspector.tsx:1234, 1244` | trimmer dock | move | |
| Text position / align | `Inspector.tsx:1261, 1277` | trimmer dock | move | |
| Text Size / Tracking / Weight / Shadow | `Inspector.tsx:1292` | trimmer dock | move | |
| Text Colour + CAPS | `Inspector.tsx:1326` | trimmer dock | move | |
| Text Outline + edge colour | `Inspector.tsx:1354` | trimmer dock | move | |
| Colour card colour + opacity | `Inspector.tsx:1379` | trimmer dock | move | |
| Fill with the picture below / put it back | `Inspector.tsx:1414` | trimmer dock | move | |
| Put behind the subject / put back together | `Inspector.tsx:1431` | trimmer dock | move | the first of the two "built but invisible" features — keep it on screen |
| Layout (Full frame, Stacked/Side by side, PiP shapes, corners) | `Inspector.tsx:1456`; `LayoutPanel.tsx:73, 85, 102, 115` | trimmer dock | move | |
| Reset to full frame | `Inspector.tsx:1511` | trimmer dock | move | |
| No clip selected | `Inspector.tsx:1528` | — | drop | the dock is hidden then |
| Title text lines | `Inspector.tsx:1532` | trimmer dock | move | |
| Transition in header + blends-from line | `Inspector.tsx:1554` | trimmer dock | move | the second "built but invisible" feature |
| Transition 'Select a clip' | `Inspector.tsx:1558` | — | drop | dock hidden |
| Transition count + library-did-not-load | `Inspector.tsx:1586` | trimmer dock | move | depends on the hoisted `loadTransitions` |
| Cut + family buttons | `Inspector.tsx:1597` | trimmer dock | move | |
| Tag filter chips | `Inspector.tsx:1635` | trimmer dock | move | |
| Transition select | `Inspector.tsx:1661` | trimmer dock | move | |
| Transition Length | `Inspector.tsx:1683` | trimmer dock | move | |
| FontPicker (search, rows) | `FontPicker.tsx:69, 106` | trimmer dock + output strip (hosts) | move | |
| TextStylePicker (Browse, None, tiles, gallery, Hero) | `TextStylePicker.tsx:58, 64, 75, 88, 170, 214` | trimmer dock + output strip (hosts) | move | Hero reads `canvas[data-forge-preview="1"]` (`237`, `Preview.tsx:1983`) — keep exactly one |
| TextAnimationPicker | `TextAnimationPicker.tsx:125` | trimmer dock + output strip (hosts) | move | |
| Voice presets (Chipmunk … Radio) | `ClipMenu.tsx:226` | unchanged (right-click) | — | built and exported; Decision 4 |
| Pool item selected → Trimmer as a source monitor | none (sheets 03, 21) | trimmer dock | build | phase 2 |

(2026-11-27, `3d19ea0`, found by the overlap check on its first run: the
waveform's handles are `w-3` centred on their points, so at the very start
and end 6 px of a handle hung outside the waveform box: the start handle
cut on the left, and the end handle making the dock scroll sideways by 6 px
in every state with a clip selected (scroll width 242 in a 236 px dock at
the default column; 645 in 639 with the column at 45 %; the harness page,
the Mac). `Waveform.tsx`'s box takes `mx-1.5`, a 6 px gutter each side, in
both places it is drawn, and `data-wave-box`; the overlap check excuses
that box's own overhang into the gutter (`OVERHANG_BY_DESIGN`) and still
reads the dock around it. Read clean after it at 1100×680, 1440×900 and
1920×1080. Older than the lane.)

(2026-11-25, after the 14 steps: the dock's **Graphic** panel
(`GraphicPanel.tsx`, built 2026-11-11 with the graphics pass, `docs/CLIPS.md`
§6.6, and not in this table) takes step 6's three 3D templates (§9, pieces 1
and 3: `8786882`, `136a3d3`, `9fbb0b9`, `f06d083`) with no new control: a
timeline's fields row by row, **Row 1 when**, **Row 1 label**, **Row 2
when** … (`BY_ROW`; bars and steps keep every row of one field, then the
next); a before-and-after's **Before label**, **Before value**, **After
label**, **After value**; a versus' **Left label**, **Left value**, **Right
label**, **Right value** (`FIELD_LABELS`); the heading names a
before-after "before-and-after" (`graphicName`); and the existing **Depth**
row (Flat, Tilt, Parallax, Dolly, Focus) shows for the three and drives
them. The census holds the eight side labels (recipes
`graphic-before-after`, `graphic-versus`): 1029 checked, 12 skipped,
missing [], read by the session on the harness page, on the Mac,
2026-11-25. The fields and the Depth choices on the three were not driven
by hand on screen, and nothing of them was read in the development app or
on the Surface.)

(2026-12-23, UI Round 1, `34a8318`; §8. The table's **Colour card colour +
opacity** row is a block now. A flat card shows, in this order, **Mix a
second colour**, **Colour**, **Opacity**; a mixed one **One colour**,
**From**, **Middle** (only when it has three colours), **To**, **Direction**
(four arrow buttons), **Opacity**. The button is first on purpose, §8.6. In
**Paper**, the Marker swatch shows the chosen paper's own marker; it showed
Newsprint's yellow for every paper, `bcbf566`.)

### 3.19 Curve tray (timeline sidebar, closed by default)

| control | today | new home | how | note |
|---|---|---|---|---|
| CurvePanel slot beside the timeline | `App.tsx:539` | timeline sidebar | restyle | a collapsible Panel: `collapsedSize` 28 px rail, opens to ~320 px |
| Motion / Colour tabs | `CurvePanel.tsx:61` | timeline sidebar | move | `CurvePanel.tsx` keeps its file and header class `flex h-7 shrink-0` |
| Property tabs (+ mask tracks) | `CurvePanel.tsx:81` | timeline sidebar | move | |
| Tone curve | `CurvePanel.tsx:116`; `ColourCurve.tsx:105, 136` | timeline sidebar | move | Decision 3 |
| Keyframe graph | `CurvePanel.tsx:122`; `CurveEditor.tsx:236, 264, 333` | timeline sidebar | move | |
| Keyframes rows (diamonds, sliders, key chips, ease, clear) | `Inspector.tsx:1458`; `Keyframes.tsx:44, 74, 95, 125` | timeline sidebar | move | `Keyframes.tsx` keeps its file — `tests/audioSurface.test.ts:762` |
| Motion path presets | `Inspector.tsx:1476` | timeline sidebar | move | extracted to `MotionPathPanel.tsx` |
| Add point at playhead / Clear path | `Inspector.tsx:1487` | timeline sidebar | move | |
| Rail dot "this clip is animated" | none | timeline sidebar | build | the tray never opens by itself |

### 3.20 App shell, no UI (must stay mounted)

| control | today | new home | how | note |
|---|---|---|---|---|
| Built-in looks fetch | `Inspector.tsx:113` | app shell (catalog store `looks`, loaded once from `App.tsx`) | move | add `builtInLooks` to the fallback bridge (`main.tsx:12-61`) since it becomes a startup call |
| Transition library load | `Inspector.tsx:135` | app shell (`App.tsx` effect) | move | Preview wipes (`Preview.tsx:412`) and Timeline labels (`Timeline.tsx:83, 921`) depend on it |
| Asset catalog load | `Inspector.tsx:182` | app shell (`App.tsx` effect) | move | `ensureFont` marks a family failed for good without it (`catalog.ts:109-114`) |
| Caption font ensure | `Inspector.tsx:186` | app shell (`App.tsx` effect) | move | the preview's live captions need it whether or not the strip is open |

### 3.21 Timeline, transport, clip menu — unchanged

Transport: start `Transport.tsx:48`, play `51`, end `54`, Loop `60`, Scrub audio `83`,
split `112`, delete `116`, master meter `126`, timecode `128`, zoom `133`.
Timeline: legend `Timeline.tsx:498`, mark in/out `516/523`, range `530`, +V/+A `547`,
eye `591`, mute `606`, solo `621`, record voice-over `640`, VO `675`, track meter `695`,
remove track `702`, ruler `755`, empty lane/marquee `814`, lane drop `851`, transition
chip `914`, clip body `971`, right-click `979`, waveform `1017`, envelope `1046`, trim
handles `1059`, fades `1084`, playhead `1120`, Shift+Z `424`, follow `403`.
On-clip parts: `VolumeEnvelope.tsx:170`, `FadeHandles.tsx:123`, `ClipWaveform.tsx:26`,
`Meter.tsx:69`. ClipMenu: clipboard `180`, Speed `195`, Voice `226`, Look `256`,
split/detach/select `283`, delete/ripple `305`.
`tests/clipOverlays.test.ts` pins Timeline.tsx class strings and counts
`cursor-[we]-resize` = 2: **the Curve tray must not be built inside Timeline.tsx.**

(2026-11-20: no longer unchanged since the layout. **The scroll**, item 3 of
the three agreed before the beta, `b38863b`, the session's: the track-header
column had been its own vertical scroller (`overflow-y-auto`) and the lanes
had none (`overflow-x-auto overflow-y-hidden`), so with more tracks than fit
the V/A names moved and the clips beside them did not. The lanes
(`data-timeline-lanes`) are now the one scroller, both ways; the header rows
(`data-timeline-headers`) are shifted by `translateY(-scrollTop)`
(`syncHeaders`, on the lanes' scroll and after every render), a wheel over
them scrolls the lanes, and the column ends where the lanes' sideways
scrollbar begins. The playhead's head is `sticky top-0`, on the ruler.
`laneIndexAt` (`src/shared/edit/follow.ts`) counts the scroll and gives -1
over the ruler; a marquee measures each row where it is now, not where it
was drawn (`laneNodes`). `.timeline-scroll` (`styles.css`): the timeline's two
scrollbars always drawn, 12 px, on a track (`--color-ink-850`), the thumb
`--color-ink-600`, the accent under the pointer; everywhere else they stay
9 px and hidden until hovered. `HEADER_WIDTH` 172, was 128 (the owner, the
same day: "give room for the A please the delet is not visible"); Remove,
`data-track-remove`, at opacity 0.6 without a hover. `tests/follow.test.ts`
19 tests (13 new), twelve mutations, all failed and restored. Read on the
harness page on the Mac at 1280×800 with 12 tracks: header and lane rows at
the same y at scrollTop 0, 150 and the end (566); both bars 12 px; the
column's bottom at the lanes' view bottom (788 = 788); Remove's right edge at
163 of 172 on every V and A row; census missing [], 942 checked, 10 skipped.
CI green on both runners at `b38863b` (run 44729664926). **Not read:** the
development app, and the Surface (touch, and Windows' classic scrollbars).
The line numbers above are from `bd58eb5`. **The clip menu's pieces** moved
to `src/renderer/src/components/ui/Menu.tsx` with item 4 (`bb21eee`; §3.3's
note): same items, look, position and dismissal, and its submenus (Speed,
Voice, Look) now open up or down from their row by the room measured when
they open and scroll inside the window (`submenuPlacement`, `49c836e`).)

(2026-11-27, `7e7bfa5`: **the transport row wraps**. Its root is `flex
min-w-0 flex-wrap`: with the left column at its new 45 % limit the timeline
at the 1100 px least window is about 575 px wide, and the row's fixed
content about 710 px by its classes; the Panel hides overflow, so the
timecode and the zoom pair would have been cut off and unpressable. Wide,
it is one line as before; narrow, it adds a line. Reasoned from the
classes by the whole-lane critic; read on the harness page on the Mac by
the overlap check's `wide-left-*` states, the column at 45 %, at 1100×680,
1440×900 and 1920×1080: 0 cut off.)

(2026-11-30 (lane 4, `42fd5a4`), `docs/CLIPS.md` §10a: Timeline.tsx is not
changed, but Clip it now adds a track to it. With a song chosen in Best
clips' row the Music step lays it on an audio track named **Music**
(`MUSIC_LANE_NAME`, `bestclips/music.ts` `musicLane`: the track it was on,
else an empty unlocked one so named, else a new one at the foot of the
audio tracks), `duck` set, so the export's `sidechaincompress` and the
preview's ducker lower it under speech; its clips carry `generatedBy`
`clipmaker.music`, volume 0.35. A card of your own sound file has its
track's VO (`Track.dialogue`) set in the same change. The track name is on
screen and in no census row, as "Graphic sounds". With Transitions On, a
card of your own video comes in with a `dissolve` chip on the cut
(`anchorTransition`).)

### 3.22 Store state touched by the move

| state | today | becomes | note |
|---|---|---|---|
| `sourceMode` / `SourceMode` | `store.ts:207, 371-372, 982-983` | replaced by `shelfTool: ShelfToolId \| null` (null = home) | `SourceBar.tsx` was its only reader; the "Only upload is built" comment is stale |
| `previewMode` / `setPreviewMode` | `store.ts:354, 902, 975, 4532` | dropped | dead: no reader in `src` or `tests` |
| `aspect` | `store.ts:352, 1288-1289` | unchanged, but undo/redo resync it | `undo`/`redo` (`1091-1111`) restore `project` and not `aspect`; a one-tap canvas switch makes that common |
| `selectedClipId(s)` | `store.ts:341-342` | unchanged; drives the dock | `revealClip` (`4510-4514`) sets only `selectedClipId`; `loadProject` (`4815`) does not clear `selectedClipIds`/`selectedGap`/marks, `newProject` (`4788-4812`) does |
| `audition` | `store.ts:435, 1521-1526` | unchanged; also drives the dock | |
| `exportRequests` | `store.ts:815, 4198` | unchanged | listener moves to ExportStrip |
| new: `outputOpen`, `exportOpen`, `trayOpen`, `trayTab`, `settingsOpen`, `shelfTool` | — | view state | not reset by newProject/loadProject; no localStorage (none in `src/renderer` today) |

(2026-11-20, the store state the three items before the beta added, by
`store.ts` at `49c836e`. The timeline's scroll added none. **The speech
model choice** (§3.9's note): `speechModel` stays, now the CHOSEN model's
status, which every Transcribe gate reads; new `speechChoice` (the app-wide
choice as main read it, null until it answers), `speechModels` (each model's
status, the Settings row's three lines), `speechFetch` now carries the
`model` it is of; actions `refreshSpeechModels`, `chooseSpeechModel` (writes
the setting, never downloads) and `getSpeechModel(name?)`, beside
`refreshSpeechModel` and `cancelSpeechModel`. Remove with the models box
ticked resets `speechModel` and `speechModels`. **Remove and the tile
menu** (§3.3's note): `removingAsset`, `poolMenu`, `openPoolMenu`,
`closePoolMenu`, `removeAsset`, `confirmRemoveAsset`, `keepAsset`, and the
exported `removeWaits` / `REMOVE_WAITS`; `poolMenu` is window state, never
saved, and newProject / loadProject clear it. **Folders**: `makeFolder(name,
moving?)`, `renameFolder(from, to)`, `moveAssetsToFolder(ids, folder or null)`,
`removeFolder`, `foldedFolders` + `toggleFolder` (window state, never saved,
no undo step), `folderEdit` + `startNewFolder(moving?)`, `startRenameFolder`,
`setFolderDraft`, `commitFolderEdit`, `cancelFolderEdit`, `folderMenu` +
`openFolderMenu`, `closeFolderMenu` (one menu at a time with the tile's), and
`importDropped(paths)`. The folders themselves are project data
(`Project.folders`, `MediaAsset.folder`, both absent when unused, made sound
on open by `folders.ts` `repairFolders`, called from `src/shared/project.ts`),
so they are in the undo history.)

(2026-11-23/25, the store state Best clips added (§3.4's note), by
`store.ts` at `d6000ed`: `bestClips` (`BestClipsState`, `{ targetMs,
running, last }`, `src/shared/bestclips/session.ts`) with
`setBestClipsLength` and `analyseBestClips`; `bestClipsVertical` (Make it
vertical, on by default) with `setBestClipsVertical`; `bestClipsQuestion`
(step 0's question, one at a time, or null); `bestClipsClipped` (each
clipped card's record by link and stretch, `src/shared/bestclips/cardClip.ts`);
and the actions `clipItFromCard` and `answerBestClipsQuestion`. All four are
session state, like `urlSource`: none is saved in the project file, and
newProject and loadProject leave them alone. Beside them `PendingIngest`
gained `projectId`, recorded for every download, which `collectIngest`
compares to tell projects apart.)

(2026-11-25, step 6's 3D templates (§3.6's and §3.18's notes) and the paste
fix (§3.1's): neither added store state. `src/renderer/src/store.ts` is
unchanged from `0f87aa8` to `03937b4` (`git diff 7553972^ 03937b4`); the Library's three tiles land
through the existing `placeLibraryGraphic`, and their fields and Depth
through `setGraphic`. The paste fix's `textFocus` is reported to main with
the menu's state from `App.tsx`, not kept in the store.)

(2026-11-25, the store state step 7's creator style added (§3.16's note),
by `store.ts` at `8730ff7`: `savedLooks` (`Look[]`, `src/shared/look.ts`),
app-level, read at startup by `loadSavedLooks` (from `App.tsx`'s mount
effect, beside `loadPresets`) and written to the settings file under the
key `creatorLooks` by `saveLook`, `removeSavedLook` and `importLookFile`;
`applySavedLook` and `exportSavedLook` beside them. `lookNotes`
(`string[]`, what the last look action said) and `lookDraft` (`LookDraft
| null`, the save form's three boxes) with `startLookSave`,
`setLookDraft`, `commitLookDraft` and `cancelLookSave` are session state.
None of it is saved in a project, and none is in the undo history (applying
a look is, through the project). newProject and loadProject clear
`lookNotes` and leave `savedLooks` and `lookDraft` alone.)

(2026-11-27, the store state the clip maker's layout added (`docs/CLIPS.md`
§10a), by `store.ts` at `3d19ea0`: `foldout` (`FoldoutState`, `{ open, tab,
words }`, `src/shared/foldout.ts`, from `FOLDOUT_START`: shut, on Clips,
the link's words) with `openFoldout(tab, words?)`, `closeFoldout`,
`toggleFoldout(tab, words?)` and `toggleTranscript(words)` (decided on the
words the tab shows); `foldDownOpen` (the one fold-down list open in the
window, by id, or null) with `setFoldDownOpen`; and the exported
`clipSelected(s)`. All view state: none in the project, none in the undo
history, never dirty, not kept across launches; newProject and loadProject
leave them alone. The opening on Analyse, on Get transcript's words and on
the Transcript tile's press is in those components' handlers, not in
`analyseBestClips`, `getTranscript` or `setShelfTool`, which are
unchanged.)

(Later on 2026-11-27 (`8c7aff5`): no new state. Two module functions in
`store.ts`: `footageShownThroughGraphic(s)` (the footage clip whose words
are on screen through a selected graphic, by `wordsClipOf`, or null) and
`keepWordsOn(get, footage)` (if the selection no longer shows that clip's
words and the clip is still there, select it; a graphic that survives,
still over it, stays selected). `findGraphics`, `dropGraphic`,
`clearGraphics` and `cutToWords` read the first before they change the
project and call the second after, because each, pressed with a graphic's
footage face on screen, can take the selected graphic away or leave it
over nothing (the session's review's must-fix). What the two helpers
change is the selection only; nothing of it is saved in a project.)

(2026-11-28/29 (lane 2, `8e66756`), the store state the clip maker's lane
2 added (`docs/CLIPS.md` §10a): `tileFile` (`TileFile`, `{ assetId, words,
run, anchorRow, clipped, clipId?, failed }`: the URL tile's own video and
the run picked over its words) with `chooseSourceFile`, `leaveSourceFile`,
`transcribeSourceFile` and `clipItFromFile`; `bestClipsSize` (`'9:16'` at
first) with `setBestClipsSize`, in place of `bestClipsVertical` and
`setBestClipsVertical` (gone; never saved); the count in `bestClips.picks`
with `setBestClipsPicks`, and the Custom box's draft `bestClipsPicksText`
with `setBestClipsPicksText`; `linkListen` (a link's Transcribe with
Whisper running: link, stage, progress) and `linkListenFailed`, with
`transcribeLink`, `cancelListen` and `setListenProgress`; `UrlSource`
gained `bySpeechModel`. Exported helpers: `urlSourceFor` (now reading
`tileFile` and the project), `linkSourceFor`, `sourceIsFile`,
`fileSourceView`, `heardWordsLand`, `questionLive`. None of it is saved in
a project, none is in the undo history (what Choose imports and Clip it
places are, through the project), and none is dirty. newProject and
loadProject clear `tileFile` (and so does the file leaving the project);
they leave `bestClipsSize`, the count, the draft, `linkListen` and
`linkListenFailed` alone, so a link's press runs on across them.)

(2026-11-29 (lane 3, `992e684`), `docs/CLIPS.md` §10a: in the project,
`captions.looks` (`'smart2' | 'smart3'`, absent for one look) with
`setCaptionLooks`, one undo step. Session state: `bestClipsCaptions` (`{
choice, custom }`, `ONE_LOOK` at first) with `setBestClipsCaptionChoice`
and `setBestClipsCaptionCustom`: not saved in a project or a look, not in
the undo history, never dirty, not asked by Analyse; newProject and
loadProject leave it alone; an app restart puts it back to One look. A
card's record takes a copy, `CardClipRecord.captionChoice`, when it is
made.)

(2026-11-30 (lane 4, `42fd5a4`), `docs/CLIPS.md` §10a: session state
`bestClipsMusic` (`CardMusic`, `{ song, known }` by path, name and length,
`MUSIC_OFF` at first) with `chooseBestClipsSong`, `setBestClipsMusicOn`;
`bestClipsMusicRefused` with `clearBestClipsMusicRefused`;
`bestClipsTransitions` (false at first) with `setBestClipsTransitions`.
None is saved in a project or a look, in the undo history, dirty, or asked
by Analyse; newProject and loadProject leave them alone; an app restart
puts them back to Off. A card's record copies them at the press,
`CardClipRecord.musicChoice` and `transitionsChoice`. Beside the store, at
module level, none saved in a project: `musicLaid` (the songs laid into
each project this session, by project id, every version, so the step tells
its own song from one changed by hand), `songBeatsRead` (each song's beats
for the session, by its path and window; it survives New Project and
Open) and `cardBeatsRunning` (beat readings asked and not answered, read
by `cardWorld()` as `beatsRunning`). New Project makes a new id
(`emptyProject`, `newProjectId`), so `musicLaid` and the cards' records
(`cardClipsHere`) start empty for it. Open keeps the file's saved id
(`deserializeProject` mints one only for a file without one), so a project
reopened in the same session finds this session's `musicLaid` versions and
its card records again; another project's id finds none.)

---

## 4. Decisions the user has to make (no home in the sketches)

1. **Square 1:1.** `ASPECTS` has three shapes (`shared/render/aspect.ts:9-13`) and both
   the Output block (`Inspector.tsx:394`) and New Project (`NewProject.tsx:56`) offer
   1:1. The sketch's canvas switch shows only 16:9 and 9:16. Recommendation: a third,
   smaller "1:1" on the canvas switch.
2. **Preview Source / Split / Output** (`Inspector.tsx:497`) — not drawn anywhere.
   Recommendation: on the canvas bar beside the shape switch.
3. **The tone curve** (`CurvePanel.tsx:115-119`) is grading, not keyframes. Recommendation:
   it stays in the Curve tray's Colour tab (the user asked for "graphs" there) with a
   "Tone curve…" link in the dock's Colour section.
4. **Voice change.** Six presets already apply and export (`ClipMenu.tsx:226-254`,
   `shared/render/voice.ts:49-67`, `setVoice` `store.ts:3897`). Sheet 06 and the user's
   answer say "coming soon". Recommendation: keep the presets (right-click, and mirror
   them in the dock's Sound section); show "coming soon" only for the new effect the
   user means. SHEETS.md sheet 24's status "voice change do not [exist]" should be corrected.
5. **Depth / Parallax tile content.** No standalone control exists: depth is baked only by
   the reel's checkbox (`Automation.tsx:236`, `store.ts:2073-2083`) and by One photo
   (`store.ts:2222`); the Camera panel's Depth appears only once planes exist
   (`CameraPanel.tsx:64-66`). Recommendation: phase 1 pointer panel; phase 2 a
   "Bake depth for this photo" button on `bakeParallax` (`store.ts:4683-4714`).
   *(2026-12-23: the pointer panel was built and is now hidden, UI Round 1, §8: it built
   nothing itself. Its checkbox is Beat sync's, its facts are in One photo's note. The bake
   button is still not built; it is what would bring the tile back.)*
6. **Orientation mismatch banner** (`Automation.tsx:342-356`) applies to every photo tool,
   not only the reel. Recommendation: a chip on the canvas bar.
7. **Download progress.** The Exports list shows downloads too, and IngestPanel points to
   "the panel on the right" (`IngestPanel.tsx:302-307`). Recommendation: export strip for
   now, reword; a per-tile download list in the URL tile in phase 2.
8. **Title templates** (Library 'title' kind) — sheet 02 has a Text tile but no Titles.
   Recommendation: Library keeps them; the Text tile links to Library · Titles.
9. **Library opens on Fonts** (`Library.tsx:37`), the one drawer where nothing can be
   clicked or dragged (`357-397`). As a tile that will read as broken. Recommendation:
   open on Stickers.
10. **Transport bar and tool strip** are not drawn on any sheet. Recommendation:
    unchanged (transport above the timeline, tool strip left of the picture).
11. **Asset packs** have no tile. Recommendation: stay inside Library (it auto-opens there
    when the catalog is empty, which an installed build always is at first launch).

---

## 5. What must keep working at every step

**Always mounted** (at `bd58eb5` they lived in the Inspector, which was always mounted):
the export flow and the File > Export listener (`Inspector.tsx:218-373` then) are in
`ExportStrip.tsx` since step 7, which `App.tsx` renders unconditionally and which hides its
body by class; the transition load, the catalog load and caption font, and the looks list are
in `App.tsx` and `catalog.ts` since step 1. The Inspector line numbers this plan quotes are
from `bd58eb5`; the Inspector is now the dock's clip editor and much shorter.
**Never remounted**: the Preview (its rAF loop is the playback clock and the mixer,
`Preview.tsx:1785-1868`); exactly one `canvas[data-forge-preview="1"]`.
(2026-11-27, the clip maker's layout: the fold-out panel beside the picture opens and
shuts by resizing an always-rendered Group, and nothing conditional stands between the
picture's Panel and the Preview, `tests/foldoutWindow.test.ts`. `__forgeFoldoutCheck()`'s
case "the Preview never remounted" reads the canvas before an open, a switch and a
close and after: on the harness page, the Mac, 2026-11-27, at 1440×900, "1 canvas
before, 1 after, same element: true".)
**Harness hooks**: `window.forgeStore`, `window.forgeCatalog` (`harness/main.tsx:44, 56`),
`__forgeEvalRelay`, `__forgeEvalCards`, `__forgeEvalMoments` and their progress globals
(`harness/evalRelay.ts:60, 122, 163, 200-202`), `__forgeMomentCheck`
(`harness/momentCheck.ts:170`), served by `vite.harness.config.ts` on 5199 with the eval
relay plugin — and, added by this plan, `__forgeCensus` (step 0, `harness/census.ts`),
`forgeMenu` and `forgeFullScreen` (step 0, `harness/bridge.ts`) and `__forgeSwatch` (step 3,
`harness/swatch.tsx`). The ones from before this plan do not read the DOM, so renaming store
fields is what breaks their ad-hoc scripts. The two added do: `__forgeCensus` finds each
control's home by walking the panel layout (the panel library's `data-group` / `data-panel`, and
it throws if the nesting changes) and our own `data-shelf-tool`, `data-shelf-strip`,
`data-shelf-panel`, `data-dock`, `data-strip` / `data-open` and `data-curve-tray` attributes, then
counts carriers by their text, `title`, `aria-label` and `placeholder` — so renaming a label,
regrouping the panels or dropping one of those attributes breaks it as surely as a store field
does — and `__forgeSwatch` renders the theme's own `Tile` and `BigButton` over a hidden `#root`
and reads the computed colours of what it drew, so a renamed token class or primitive breaks it.
Any new startup `window.forge` call must exist in `harness/bridge.ts` and in the fallback
bridge (`main.tsx:12-61`).

**Tests that pin the structure, and what happens to each**

| test | pins | phase-1 action |
|---|---|---|
| `tests/camera.test.ts:165-169` | CameraPanel line in `Inspector.tsx`, exactly one | none — Inspector.tsx keeps it |
| `tests/steady.test.ts:112-115` | SteadyToggle line in `Inspector.tsx` | none |
| `tests/chromaKey.test.ts:219-228` | Mask < Key < Colour Reset order in `Inspector.tsx` | tighten first: assert the `<MaskPanel clip={clip} />` anchor exists (a −1 there passes vacuously) |
| `tests/audioSurface.test.ts:780-783` | envelope note regex in `Inspector.tsx` | none |
| `tests/audioSurface.test.ts:754-765, 774-778` | `CurveEditor.tsx`, `Keyframes.tsx` expressions | none — files kept |
| `tests/audioSurface.test.ts:785-797`, `tests/fullScreen.test.ts:58-63` | App.tsx strings | keep byte-identical through every App.tsx edit |
| `tests/fullScreen.test.ts:65-70` | Escape shape in ClipMenu, Shortcuts | add `SettingsPanel.tsx` to the list |
| `tests/frameRate.test.ts:160-161` | `onClick={() => setFrameRate(rate)}` in Inspector.tsx | re-point to `OutputStrip.tsx` |
| `tests/exportB2.test.ts:296-341` | onExport slice + negatives in Inspector.tsx | re-point to `ExportStrip.tsx`; negatives (`327-334`) pass vacuously otherwise |
| `tests/keyframeGraph.test.ts:86-99` | CurvePanel header slice from `flex h-7 shrink-0` | tighten first: assert both anchors exist |
| `tests/maskKeyframes.test.ts:230-247` | CurvePanel / CurveEditor / MaskPanel strings | none — files kept |
| `tests/clipOverlays.test.ts:29-99` | Timeline.tsx classes and counts | none — Timeline.tsx untouched |
| `tests/moment.test.ts:604-621` | store.ts `setAspect` (2500-char window), `rebakeGenerated` | do not add code inside those windows; the undo fix sits before them (`1091-1111`) |
| `tests/tailwindSources.test.ts:39-47` | classes only under `src/renderer` or `@source` | tile registry lives in `src/renderer` |
| `tests/voiceAndKinds.test.ts:144-249` | no clip kind wears the accent | step 3: forbids `blue` and `accent` by name, and every shade a kind's classes use (-300 body, -400 border, -700 selected border, -500 dot) ≥ 0.12 from accent-500, -400 and -300 in OKLab (indigo is a different name for nearly the same colour, and a sky -700 border passed a -500-only check) |

---

## 6. Phase 1 build plan — the layout and the Shelf home

Each step is its own commit and push, and leaves the app working and every control
reachable. Every step ends the same way:

```
npm run typecheck
npm test > "$TMPDIR/test.txt" 2>&1; echo "exit=$?"     # read the file; never pipe into grep
npm run build
git commit … && git push                                 # then read CI at github.com/spyki-a/forge/actions (Windows)
```

and the harness check, in the Browser pane (`preview_start` name `harness`, or
`npm run harness`; http://localhost:5199):

```js
// every step
[typeof forgeStore?.getState, typeof forgeCatalog?.getState, typeof __forgeEvalRelay,
 typeof __forgeEvalCards, typeof __forgeEvalMoments, typeof __forgeMomentCheck]   // all 'function'
(await __forgeCensus()).missing  // [] — nothing lost (step 0 adds it; ~30 s, fronted tab only)
// + read_console_messages onlyErrors: none; screenshots at 1400×900 and 1100×680
```

Every new regression test is mutation-checked: put the bug back, watch it fail, restore.
Anchors are counted with `matchAll` before being trusted.

### Step 0 — Guards and a census before anything moves · DONE 2026-10-02, `91971df`
- **Files:** `tests/keyframeGraph.test.ts` (both slice anchors asserted `> -1` first; the old
  test passed on an empty slice) and `tests/chromaKey.test.ts` (the MaskPanel, KeyPanel, Colour
  Reset, key and white-balance anchors asserted; `graphOf` asserts exactly one `-filter_complex`
  — without it the negatives matched `args[0]`); new `tests/fixtures/ui-census.json` — 592 rows,
  one per control: `label`, `match` (text / title / aria-label / placeholder), `home`, `needs`
  (87 states, each a recipe), `file:line`, `newHome`, and where a label is the static half of a
  longer text `part: true`, where several controls share it a measured `count`; new
  `src/renderer/src/harness/census.ts` installing `window.__forgeCensus()`; harness `bridge.ts`
  keeps the menu and full-screen listeners and adds `window.forgeMenu(cmd)` /
  `window.forgeFullScreen(on)` so File › New and Exit full screen are reachable; new
  `tests/uiCensus.test.ts`.
- **How the census counts** (the first version searched `innerText` for a substring, and a
  verifier hid fifty controls one at a time without it noticing — "Key" was found in "Keyframes",
  "Direct" in "Director"): for every `needs` it starts from a fresh project, builds that state
  through the store, opens the home, and counts carriers INSIDE the home's own elements — a text
  node whose whole text is the label, or an attribute whose whole value is. What is counted is how
  many carriers the state ADDS over an empty project, and it must equal `count`: fewer is
  `missing`, more is `ambiguous` (something else wears the label, so the control could go
  unnoticed). A scenario that cannot be built THROWS; so does a layout the home finders do not
  recognise. The result is `{ missing, checked, skipped, scenario, ms }`, plus `trace` when asked
  for — an ambiguous row is not a key of its own but an entry in `missing` whose `why` begins
  "ambiguous —" (`CensusResult`, `census.ts`); ~30 s (43.8 s for 766 rows on 2026-10-03),
  fronted tab only. Rows the harness cannot show (the recovery banner, the crash screen, two
  canvas texts) carry `harnessOnly: false` and are pinned to their file by the node test instead.
- **The node test** matches labels against string literals, template pieces and JSX text from a
  TypeScript parse (entities decoded), never comments or identifiers; whole literal, or a
  word-bounded part when the row says so. It cannot tell two literals with the same words apart
  (121 rows such as Cut, Clear, Key survive deleting one site); the harness census is the guard
  for those.
- **Mutations done:** header class → keyframeGraph fails (the old test passed); each chromaKey
  anchor broken in turn → fails; `-filter_complex` renamed → the unkeyed-clip negative fails (the
  old one passed); "Put behind the subject" renamed → uiCensus fails and the harness census
  reports it absent; three more labels from three areas; an empty, a short, a duplicate and an
  unknown-needs row each trip their own rule; in the harness: hiding controls by CSS, a no-op
  menu, a missing drag region, unscoped roots — each reported.
- **Check:** `(await __forgeCensus()).missing` is `[]` on today's layout (584 checked, 8
  skipped); baseline rects of `canvas[data-forge-preview="1"]` and screenshots at 1400×900 and
  1100×680, 16:9 and 9:16, in the scratchpad (`step0-baseline.json`): at 1400×900 the canvas is
  778×512 px, the 16:9 frame 778×438, the 9:16 frame 288×512 — the numbers step 8 must beat.

### Step 1 — Hoist the Inspector's startup loads into the app shell
- **Files:** `src/renderer/src/catalog.ts` (add `looks` + `loadLooks()` calling `builtInLooks` once);
  `App.tsx` (effects: `loadTransitions()`, catalog `load()`, `loadLooks()`, and `ensureFont` of the
  resolved caption style); `Inspector.tsx` (drop `113-115`, `135-137`, `182-188`; read `looks` from the
  catalog); `main.tsx` fallback bridge (`builtInLooks: async () => []`).
- **Tests:** new `tests/startupLoads.test.ts` (App.tsx contains each loader call; Inspector.tsx no longer
  contains `window.forge.builtInLooks(`). Mutation: remove `loadTransitions()` from App.tsx → fails.
  App.tsx pinned strings untouched.
- **Check:** with the Inspector still mounted nothing visible changes; `forgeCatalog.getState().catalog`
  is non-null with Library never opened; Looks grid still shows 7 buttons on a selected photo.
- **DONE 2026-10-02.** As planned, plus one bug the move uncovered: `ensureFont` recorded a family
  as "not in the catalog" FOR GOOD whenever it was asked before the catalog had loaded — and the
  default caption face (Anton, the `pop` style) was always asked that early, because `Preview.tsx`
  runs its caption-font effect before App's effects and before the Inspector's used to. So the
  caption font was never registered at launch, in the old code too. Fix: `ensureFont` returns
  false without caching while `catalog === null`, and App's effect asks again once the catalog
  lands (`catalog.ts`, pinned by `tests/startupLoads.test.ts`). The caption face is resolved with
  `activeCaptionStyle(project)`, the same function Preview draws with. Startup loads are counted
  as real call expressions over a TypeScript parse, so a loader in a comment or a string does not
  count. Verified in the harness: catalog non-null before Library is opened, Looks grid intact,
  census clean. Known soft spot, recorded by the verifier: the placement check accepts a loader
  call nested anywhere under the effect callback (a call in the cleanup or behind `if (false)`
  passes); the harness check is the guard for that. `ClipMenu.tsx` still fetches `builtInLooks`
  itself and could read the catalog's `looks`; left for step 9.

### Step 2 — Layout state, and three store fixes the new layout will lean on
- **Files:** `store.ts` — add `shelfTool`, `outputOpen`, `exportOpen`, `trayOpen`, `trayTab`,
  `settingsOpen` and setters; delete dead `previewMode`/`setPreviewMode` (`354, 902, 975, 4532`);
  `revealClip` also sets `selectedClipIds: [clipId]`; `loadProject` also clears `selectedClipIds`,
  `selectedGap`, `rangeIn`, `rangeOut` (as `newProject` does); `undo`/`redo` also set
  `aspect: aspectOf(project.settings)`. Keep `sourceMode` until step 9.
- **Tests:** new `tests/renderer/layoutState.test.ts` (setAspect 9:16 → undo → aspect 16:9 → redo 9:16;
  revealClip → selectedClipIds equals [id]; loadProject clears the selection). Each mutation-checked.
  `tests/moment.test.ts:604-621` must still pass (nothing added inside the setAspect/rebakeGenerated
  windows).
- **Check:** in the harness, Output → 9:16 then Cmd+Z: the picture goes back to landscape (today it
  stays portrait while the settings say 1920×1080).
- **DONE 2026-10-02.** As planned, plus a fourth fix a verifier measured: `revealClip` left a
  selected GAP selected beside the new clip (every add calls it), so a gap, then an add, then Delete
  closed the gap and kept the clip; it now clears `selectedGap` like `select()` does, with a test
  that fails on the old code. `ShelfToolId` (the 19 tile ids) and `TrayTab` are exported from the
  store beside `SourceMode`. Verified in the harness: 9:16 → undo → 16:9 with the settings and the
  picture following; redo → 9:16; `previewMode` gone; census clean. Noted, not fixed: a shape
  switch over text, cards, paper or moments makes N+1 history entries (one per repoint), so it
  takes N+1 undos to come back — a later step can wrap `setAspect`'s repoints in one begin/commit.

### Step 3 — Theme: light cream base, blue accent, every token defined, the tile primitives · DONE 2026-10-02
- **Decided (§7, 2026-10-02):** light cream background with a faint texture; the orange goes; the
  accent is the 3dit blue; video clips re-hued so no clip kind wears the accent.
- **Files:** `styles.css` (`@theme`: the `ink` scale becomes a LIGHT scale — the same token names, so
  the ~1,150 class sites keep working. **Correction:** this line first said "ink-950 the darkest text
  and ink-50 the cream page", which is backwards — it would have meant swapping ~1,000 class sites.
  Every ink step is used as a ROLE pair (surfaces 950 > 900 > 850 > 800 > 700, text 200 / 400 / 600 on
  them, text-ink-950 on the accent), so the scale is inverted in LIGHTNESS and keeps its names:
  ink-950 is the cream page and ink-50 the darkest ink; define ink-50/100/300/500/750, which those
  sites already use and which render today by inheritance; the `flame` tokens are renamed to
  `accent-*` across `src/renderer` and `src/shared` by a 1:1 codemod and the values re-hue them —
  accent-400/300 are DEEPER than 500 on cream, the higher-contrast variants, as the lighter
  flame-400/300 were on the dark page; shadow tokens for
  raised / pressed on cream; `box-shadow` added to the button transition list `186-191`; a tiled noise
  `background-image` on `body` only; rewrite the palette comment `15-30`, which records the opposite
  decision); `src/shared/clipKind.ts:59` video clips to a non-accent hue; new `components/ui/Tile.tsx`
  (`Tile`, `BigButton`: `aria-pressed`, pressed = colour + icon + inset shadow, no transform/filter);
  `src/main/index.ts:90` `backgroundColor` to the cream, so the window never flashes dark.
- **Tests:** new `tests/themeTokens.test.ts` — every `(text|bg|border|…)-(ink|accent)-NNN` used under
  `src/renderer` and `src/shared` (collected with `matchAll`) has a `--color-…` entry in `@theme`, and
  no `flame-` class remains. Mutation: delete `--color-ink-300` → fails. `tailwindSources` and
  `voiceAndKinds` stay green (the latter now against the blue accent).
- **Check:** before/after screenshots of every panel on the cream; zoom on tertiary text for contrast
  (text on cream needs ≥ 4.5:1 — measure the three greys); open a FontPicker → it still covers the
  whole window; the Preview's own black letterbox and the timeline stay flat and readable on cream.
- **Verified in the harness:** every panel screenshotted on the cream (empty app, each left tab,
  a photo and a text clip selected, the clip menu); an OKLCH scan of every element's computed
  colours found no orange left; 374 text elements measured, minimum 4.75:1 (tertiary on the
  hover surface); both full-window pickers cover the viewport exactly; census 584 checked, 0
  missing; console clean between markers. The selected text clip's border is yellow-700, an
  ochre, and the SFX kind's is amber-700 — yellows, not the orange, left for the user to judge.
- **As built (2026-10-02):** tokens per the role table in the `styles.css`
  palette comment (page #f6f2ea, primary #24211d, accent-500 #2563eb — the icon's #3b82f6 carries no
  text on cream either way, 3.29:1 / 4.36:1 — plus accent-900 #dce8ff for pressed, `stage` #0b0d10,
  and `shadow-raised`, `-raised-sm`, `-pressed`); 192 `-flame-NNN` strings renamed (28 classes +
  `var(--color-flame-500)` + the 3 tokens), 15 orange literals re-pointed by hand (canvas, SVG and
  the overlays drawn on the video), 40 status texts moved to their -800 steps (red-400 is 2.46:1 on
  cream), cream-on-accent opacity modifiers dropped, `text-ink-700` text moved to ink-600 (700 is a
  border tone now). The grain only shows because the page roots stopped painting: App's root and the
  header, SourceBar, LeftPanel, MediaPool, Library, Automation, Inspector and Toolbox roots are
  transparent; timeline, transport, curve tray, preview, waveform, sheets and controls stay opaque.
  Clip kinds share one light recipe (`-300/50` body, `-700` selected border); graphics are green,
  not sky, after the harness check. Also from that check: the style tiles in `TextStylePicker`
  draw white captions on a cleared canvas, so they sit on `bg-stage` like the animation strip;
  and the two full-window pickers that live in `space-y` columns carry `m-0`, because the
  column's margin reaches a fixed child too and left the text-card font picker 6 px short of the
  window's bottom (`tests/fixedOverlays.test.ts`). The focus ring's
  4 px rounding moved into `@layer base`, because unlayered it beat every `rounded-*` utility and
  would have squared a focused tile. `window.__forgeSwatch(true)` in the harness draws the tiles,
  buttons, every grey on every surface with measured ratios, the accent chips and the clip colours.
  Tests: `tests/themeTokens.test.ts`, `tests/renderer/tile.test.ts`, `tests/voiceAndKinds.test.ts`,
  `tests/fixedOverlays.test.ts`.

### Step 4 — Canvas bar: shape switch, preview split, orientation chip · DONE 2026-10-02
- **Files:** new `components/CanvasBar.tsx` (16:9 Landscape / 9:16 Vertical / 1:1, Source/Split/Output,
  mismatch chip with its Switch); new pure `src/shared/edit/orientation.ts` (`orientationMismatch(assets,
  settings)` lifted from `Automation.tsx:148-158`); `App.tsx` (bar above the Toolbox+Preview row, inside
  the centre Panel); `Inspector.tsx` (remove `391-413`, `497-521`); `Automation.tsx` (remove `342-356`).
- **Tests:** new `tests/orientation.test.ts` (portrait majority on a landscape canvas → '9:16', and back;
  no photos → null). Mutation: flip the comparison → fails.
- **Check:** click 9:16 → the preview's output frame is portrait and the Preview did not remount
  (playhead and playing state survive); Split shows the divider; three portrait photos in a 16:9 project
  → chip appears; Cmd+Z restores the shape (step 2); check the Reframe rectangle position at split 0.
- **As built (2026-10-02).** `CanvasBar.tsx` is a flat bar in the centre panel above the picture
  row (the Preview is not moved in the tree: measured in the harness, the playhead kept advancing
  and `playing` stayed true across a click on 9:16). Shape group 16:9 Landscape / 9:16 Vertical /
  1:1 Square with `aria-pressed`, the solid accent on the pressed one; view group Source / Split /
  Output. The orientation chip reads "Most photos are portrait" (or landscape) with a **Switch to
  9:16** button, its tooltip the chip's words then the reason; `shared/edit/orientation.ts` is the
  reel's rule lifted unchanged (image assets only, strict majority, a tie or no photos → null, a
  1:1 canvas counts as landscape — all pinned in `tests/orientation.test.ts`). The bar is a Tailwind
  `@container`: the shape WORDS hide below 48rem while the chip is up and below 32rem otherwise, so
  at the 1100 px minimum the chip is whole (the first container queries in the project). The
  Inspector's Output block lost its aspect and Preview rows; Automation lost its banner. **Reframe
  at split 0, the pre-existing misplacement §3.15 flagged, is fixed:** the rectangle was drawn in
  raw source pixels because the source fit defaulted to scale 1; the fit now starts as null and the
  rectangle is drawn only once there is a fit; pressing Reframe in the Output view opens Split
  (`Toolbox.tsx`), and choosing Output while reframing hides the rectangle rather than drawing it
  wrong (`tests/crop.test.ts`, source-level; the draw loop cannot run in jsdom). Census: a new
  `canvasbar` home found from structure (centre panel = [bar, picture row], picture row =
  [toolbox, preview], exactly one preview canvas) and two recipes for the chip, portrait and
  landscape; 592 → 603 rows, none dropped; 595 checked, 0 missing. Verified on the cream in the
  harness at 1400×900 and 1276×706; the Windows font stack is unmeasured for the breakpoints
  (20 px of slack).

### Step 5 — The Curve tray on the timeline · DONE 2026-10-03
- **Files:** new `components/CurveTray.tsx` (28 px rail with Keys / Curves buttons and an
  "animated" dot; expanded: Keys tab = `<Keyframes clip={clip} />` + Motion path, Curves tab =
  `<CurvePanel />` unchanged); new `components/MotionPathPanel.tsx` (`Inspector.tsx:1460-1509` moved
  verbatim); `App.tsx` (bottom-row Panel → `collapsible`, `collapsedSize={28}`, `minSize={240}`,
  `defaultSize={28}`, `panelRef`; `onResize` writes `trayOpen`); `Inspector.tsx` (remove `<Keyframes …>`
  at `1458` and Motion path).
- **Tests:** keyframeGraph / maskKeyframes / audioSurface unchanged and green (files kept). New source
  test: `Inspector.tsx` has 0 matches of `/<Keyframes\b/` (not `<Keyframes ` with a space, which
  a mount written over several lines slips past) and `CurveTray.tsx` has exactly 1 of
  `<Keyframes clip={clip} />` and 1 of `<CurvePanel`. Mutation: leave Keyframes in both → fails.
- **Check:** the tray is a rail on load; select a clip, open Keys, key Zoom at the playhead; Curves shows
  the point; Colour shows the tone curve; drag the tray wider; at 1100×680 the closed tray costs the
  timeline 28 px of width and no height. (First written as "four tracks still show", which this step
  cannot give: measured at 1100×680 the lower row is 230 px, so V2 and V1 show and A1/A2 are reached by
  scrolling the track list, 152 of 276 px. That height is the vertical split's (62/38, `App.tsx` outer
  Group), which this step does not touch, and Step 9's removal of the source row hands the lower row
  only its 38 % share of what it frees. Four tracks at once at the minimum window needs ≈124 px more
  there, and no step plans it yet.)
- **As built (2026-10-03).** `CurveTray.tsx` closed is a 28 px rail (`data-curve-tray="rail"`) with
  Keys and Curves icon buttons, a vertical "Keys & curves" label and an accent dot when the
  selected clip has keys, a motion path or mask tracks (`shared/curveTray.ts` `hasKeysOrPath`,
  pinned); open (`"keys"` / `"curves"`) it shows the two tabs and a close chevron, Keys = the
  Keyframes rows plus `MotionPathPanel.tsx` (the Inspector's block moved verbatim, its Clear button
  gaining the tooltip "Clear path — …"), Curves = `CurvePanel` unchanged; both tab bodies stay
  mounted while open so CurvePanel keeps its choice. The Panel is `collapsible collapsedSize={28}
  minSize={240} maxSize="45" defaultSize={28}` with `groupResizeBehavior="preserve-pixel-size"`;
  the store is followed with `useEditor.subscribe` (a selector in App would re-render the window
  on every toggle), `panel.resize(lastOpenWidth)` opens (4.12.4's `expand()` only reopens to a
  width an imperative `collapse()` recorded), `onResize` writes `trayOpen` back at the (28+240)/2
  line so dragging it shut closes it (measured: drag to ~46 px snaps to 28 and the store says
  false; the last open width is remembered). The tray never opens by itself — select, keying,
  setPath, undo and redo leave it closed (`tests/renderer/curveTrayStore.test.ts`). The
  Inspector shows "Keys and curves are in the tray beside the timeline" with an **Open keys**
  button. Census: homes `rail`, `keys` and `curve` on the same Panel, told apart by
  `data-curve-tray` and a width wait (an open tray squeezed into the rail would still give every
  text node a box); 603 → 620 rows, none dropped; 612 checked, 0 missing. The timeline gained the
  old panel's 28 %: 1118 px against ~825 at 1147 wide. Known: on Curves two 28 px headers stack
  (the tray's and CurvePanel's own), so the tone curve scrolls in the short lower row — CurvePanel's
  header is pinned by tests and is for a later step.

### Step 6 — Settings panel top right · DONE 2026-10-03
- **Files:** new `components/SettingsPanel.tsx` (fixed overlay anchored top right; Escape handler in the
  pinned shape `if (e.key === 'Escape') { // … \n e.preventDefault() \n onClose()`; Model servers block
  moved from `Director.tsx:326-399` with `modelPicker` `115-149`; AI helper status row; Hosted voice and
  Pexels rows disabled "coming with Narration"); `App.tsx` Header (gear replaces `84-94`, `no-drag`, dot
  from `sidecarReady`/`sidecarError`); `Director.tsx` (status row kept; its gear sets `settingsOpen`);
  `MediaPool.tsx:236-239` tooltip wording.
- **Tests:** `tests/fullScreen.test.ts:67` add `SettingsPanel.tsx` to the Escape list (mutation: drop
  `e.preventDefault()` → fails). New: `Director.tsx` no longer contains `setDirectorProvider`;
  `SettingsPanel.tsx` reads `hasKey` and never renders an `apiKey` value back.
- **Check:** gear opens the panel; changing the Ollama URL updates `forgeStore.getState().directorConfig`;
  Esc closes; the Director tile's status line still resolves (refresh on open). In the real app once
  (`npm run dev` on the Mac): the gear is clickable inside the drag region.
- **As built (2026-10-03).** `SettingsPanel.tsx`, a fixed card under the header's right end, opened
  by a `no-drag` gear in the header (carrying the AI helper's status dot) and by the Director's own
  gear ("Model servers — open Settings"): Model servers (the Director's block moved verbatim — provider,
  servers, models, the write-only Key with Save and Clear, Check again, the status line; it refreshes
  on open), **AI helper (Python)** with the plain-words state, **Hosted voice** and **Pexels** as
  disabled "coming with Narration" rows. Escape closes it in the pinned shape (`fullScreen.test.ts`
  lists it). No on-screen string says "sidecar" any more, in the renderer OR in the messages the main
  process sends up (`sidecar/client.ts`, `sidecar/service.ts`, `voice.ts`; CLAUDE.md's 9009 row
  updated). Measured in the harness: a typed key, once saved, is in neither the DOM nor the store
  nor any title; Escape closed the panel without touching full screen.
  **Two pre-existing security holes found by the verifier and closed here**, both outside the
  step's files: (1) `settings:get` and `settings:set` returned the WHOLE of `settings.json` to the
  renderer — hosted keys included — on every launch (`loadPresets`) and every preset save, so "the
  renderer only ever learns `hasKey`" was not true. `main/store.ts` is now the one owner of the
  file, in two halves: the main process's `Settings` (keys among them) and the renderer's rest
  (export presets, the export choice); the window reads and writes only its half, is refused a
  main-process field by name, and both halves are written together atomically (temp + rename, with
  an in-place fallback for a Windows scanner holding the file). That also fixes a data-loss bug:
  a Director save used to rewrite the file through `sanitize`, deleting every saved export preset.
  (2) `redactKey` cut an error body to 400 characters BEFORE redacting, so a key that straddled the
  cut survived as a prefix in the status reason and the toast; it redacts first now, and
  `setDirectorSettings` is pinned to answer a save with `hasKey` only (`tests/settingsStore.test.ts`,
  `tests/voiceProvider.test.ts`, `tests/directorMain.test.ts`; a 27-character probe key passed the
  old code by coincidence of the 25-character prefix, so the test uses a longer one). Census: a
  `settings` overlay home found as the one fixed element opening adds; 620 → 628 rows, none
  dropped; 620 checked, 0 missing. Known, for later: the Director's status reasons in
  `main/director.ts` still say "in the Director settings"; the card at `top-10` covers the gear
  while the one-time recovery banner pushes the header down (Escape still closes it).
  *(2026-12-19: the status reasons say "Settings > Model servers" from 0.1.0-beta.2, Round 7 of
  `docs/POLISH.md`, `4577b36`, not released.)*

### Step 7 — OUTPUT and EXPORT strips in the left column · DONE 2026-10-03
- **Files:** new `components/OutputStrip.tsx` (`Inspector.tsx:415-764` moved: frame rate, loudness,
  captions with `captionSample` and the caption FontPicker host); new `components/ExportStrip.tsx`
  (`Inspector.tsx:189-195, 218-373` onExport and the listener moved verbatim, `767-845`, jobs
  `1712-1781`; collapsed header = Export button + running job's bar; body hidden by class);
  `App.tsx` (left column = LeftPanel over the two strips; `<ExportStrip />` rendered unconditionally);
  `Inspector.tsx` (removed blocks); `IngestPanel.tsx:302-307` wording.
- **Tests:** `tests/frameRate.test.ts:160` → `OutputStrip.tsx`; `tests/exportB2.test.ts:297` →
  `ExportStrip.tsx` (every slice and negative), plus `Inspector.tsx` has 0 matches of
  `const onExport`. New: App.tsx has exactly one `<ExportStrip` and none behind `&&`; ExportStrip.tsx
  contains `exportRequests`. Mutations: wrap it in `{exportOpen && …}` → fails; point exportB2 back at
  Inspector.tsx → fails (proves the re-point bites).
- **Check:** with both strips collapsed, `forgeStore.getState().requestExport()` on a timeline with a clip
  produces the harness's "cannot export" notice — the listener is alive while collapsed; with an empty
  timeline, "Add something to the timeline first". Caption Style gallery opens full-window from the strip.
- **How it got here.** The builder's version squeezed the left panel under its waveform when a
  strip opened (tab content 6.7 px at 1100×680), hid a finished export's result while EXPORT was
  closed, and spent 80 px on the two closed headers; the fixer that addressed those was cut off
  mid-run, a finisher completed and measured them, and three last gaps a verifier left as nits were
  closed by hand with mutation-checked assertions: an `if (!open) return` at the top of the export
  flow (which would silently kill File › Export with the strip shut) now fails a test, so do a
  swapped Done/Failed header click and a header row or small button that grows past 28 px.
- **As built (2026-10-03).** `ui/Strip.tsx` is the frame both strips share: a
  `<section data-strip data-open>` with a 28 px header (`h-7`: the triangle and the name, which toggle
  it, then `aside`) over a body that closing HIDES BY CLASS and never unmounts (`data-strip-body`,
  `hidden` / `min-h-0 flex-1 overflow-y-auto`); flat, and no transform, filter or backdrop-filter
  anywhere in it (the triangle is two drawn paths, not a rotated glyph). Open, a strip is `flex-1`,
  so two open strips split what is left. `OutputStrip.tsx` is the Inspector's Output block moved
  unchanged (frame rate, loudness, captions with `captionSample`, the Style / Animation pickers, the
  FontPicker host); closed, its header says `outputSummary(project)` — "30 fps · -14 LUFS · captions
  on" (`shared/project/outputSummary.ts`, ASCII minus as the Loudness buttons write it, an older
  file's null loudness read as off). `ExportStrip.tsx` is the Inspector's export block, `onExport`
  and the File › Export listener moved verbatim, ExportSettings, Saved settings and the Exports list;
  the header carries the **Export** BigButton at a new `size="sm"` (`ui/Tile.tsx`, 20 px tall, so
  the header stays 28 px — it was 47 at the default size) and **what the jobs are doing**
  (`shared/render/exportHeadline.ts`): the running job's bar, else the first waiting one's ("Waiting:
  … it starts when the one before it ends"); with nothing under way, how the last RENDER ended —
  **Done** (one click reveals the file: "Done: … — Show in folder") or **Failed** (its tooltip
  carries the error; a click opens the strip on the list). A last export that was cancelled says
  nothing; a download's ending is not counted (it lands in the pool, or toasts). Before this, both
  strips starting closed meant a finished or failed export showed nowhere — failures are reported
  nowhere else at all. `App.tsx`'s left column is a holder over the two strips, both rendered
  unconditionally; the holder is clipped and has the floor `min(max(60%,16.5rem),100%_-_3.5rem)`:
  three fifths of the column, never under 264 px (the 31.5 px tab row, 120 px of tab content and the
  112 px waveform), and never so much that the two closed headers do not fit. `LeftPanel.tsx`'s
  tab-content box clips too, so a tab squeezed below its own fixed rows is cut at its edge instead of
  drawn over the waveform — which the first build did at every window size (tab content 6.7 px at
  1100×680, 26.8 at 1429×761, 61 at 1400×900, all of it over the 112 px dock). The Inspector lost 753
  lines and its 'Output' title; the URL panel says "progress is under EXPORT, on the left" ("bottom
  left" from step 8).
  **Measured in the harness** (tab content = the box between the tab row and the waveform; nothing
  overlapped the waveform in any state — its box's bottom ≤ the waveform's top, and
  `elementFromPoint` at three points just inside the waveform's top edge hit the waveform):

  | window | left column | both closed: tab content / pool list | one strip open: tab content / pool list / open body | both open: each body |
  |---|---|---|---|---|
  | 1511×761 (the pane) | 425.6 | 226.1 / 115.1 | 120.5 / 9.5 / 105.6 | 52.8 |
  | 1400×900 | 511.8 | 312.3 / 201.3 | 163.6 / 52.6 / 148.7 | 74.4 |
  | 1100×680 | 375.4 | 175.9 / 49.2 | 120.5 / 0 / 55.4 | 27.7 |

  Collapsed headers 28 + 28 = 56 px at every size (the budget in §2), the Export button 20 px inside
  its header, and the header fits at the 234 px column with Done or a bar beside the button. At
  1100×680 a strip open leaves the Media tab its two add rows and the Import row (the button whole,
  2.8 px to spare) and the pool's list 0 px — it comes back at 49 px when the strip closes; the room
  for both is the full-height column of steps 8–9, not this step's. The Check's "cannot export"
  notice is not what the harness shows: its `chooseExportPath` answers `null`, so the flow stops at
  the save dialog silently. Measured instead: with EXPORT closed, `requestExport()` bumped
  `exportRequests` 0 → 1 and the listener called `chooseExportPath("Untitled-16x9.mp4")`; with that
  shimmed to return a path, the render was started and the harness refused it ("Exporting needs the
  real app — the harness has no exporting"), and no job was made, so the header showed no headline —
  correct, as the refusal is a toast. The job states a real export goes through, fed to the store as
  the main process does (`setJobs`), with EXPORT closed: queued → the "Waiting:" bar, running 42 % →
  "Running: … — 42%", done → **Done**, whose click called `revealPath('/tmp/s7f-export.mp4')`,
  failed → **Failed**, whose click opened the strip on the list with the error in it; opened, the
  list row's "Show in folder" is in view and reveals the same path; cancelled → nothing. With an
  empty timeline: "Add something to the timeline first". The caption Style gallery ("Browse all")
  and the Font picker, opened from OUTPUT at 1100×680, each covered exactly the viewport (0, 0,
  1100, 680), and Escape closed each. (The Export button's busy face is not seen in the harness: the
  refused flow ends inside one render.)
  **Census:** homes `output` / `outputbar` and `export` / `exportbar` — each strip in two faces, as
  the tray is, put in its face through the store and confirmed by `data-open` AND the body's own
  box; new scenarios `export-done`, `export-failed`, `export-waiting` (renders, `presetId: 'render'`)
  for the header's new rows (Done, its "Show in folder", Failed, "Open EXPORT for the details.",
  "Waiting:"). 628 → 649 rows: 63 moved from the Inspector (35 to `output`, 28 to `export`), the
  Inspector's 'Output' title dropped as planned (§3.17), 22 added; 641 checked, 8 skipped, 0 missing.
  **Tests:** `tests/windowStrips.test.ts` (20) and `tests/renderer/stripsRender.test.ts` (10, the
  strips rendered closed and open, the header's states); `frameRate.test.ts` and `exportB2.test.ts`
  re-pointed with anchor counts (exportB2's every slice asserts its anchors first: a negative passes
  on an empty slice). The first test of the listener ("reacts whether the strip is open or not")
  could not fail — its slice held no `open` to find — and is replaced by one read from the tree: the
  one effect that depends on `exportRequests` is a statement of ExportStrip's own body, with no
  return before it, calls `onExport()`, and names nothing `open`. Mutation-checked, each failing:
  no listener; `if (!open) return` in it; the listener moved into a child rendered `{open && …}`
  (only the new test catches this one — the old text match passes it); `{exportOpen && <ExportStrip />}`
  in App; `{open && children}` in the frame (4 tests); the floor at 15rem, uncapped, or the first
  build's `min-h-[40%]`; LeftPanel's tab box unclipped; the header button at its natural size;
  exportHeadline counting downloads, going by list order, skipping cancelled, or putting waiting
  before running; the header without Done, without Failed, or with a bar only while running; exportB2
  pointed back at the Inspector (7 tests). Renaming the header's "Done" passes `uiCensus.test.ts`
  ("Done" is written elsewhere in the source, which that half cannot tell apart) and is caught by the
  harness census ("absent").

### Step 8 — The Trimmer dock; the right column goes · DONE 2026-10-03
- **Files:** new `components/TrimmerDock.tsx` (header with name and X; `<Waveform />`; `<Inspector />`
  below, one scroller); new pure `src/renderer/src/dock.ts` `dockSubject(project, selectedClipId,
  audition)` → `'clip' | 'audition' | null` (a stale id resolves to null); `App.tsx` (remove the right
  Panel `516-518` and its Divider; left Panel `defaultSize="17" minSize={240} maxSize="30"`; inside it a
  vertical Group LeftPanel | TrimmerDock (only when a subject) over the strips); `LeftPanel.tsx` (remove
  `134-139`); `Inspector.tsx` (root becomes the clip editor only: Clip, Title text, Transition in);
  `Library.tsx` (clear `audition` on unmount); the dock's X calls `select(null)` and `setAudition(null)`.
- **Tests:** camera, steady, chromaKey, audioSurface:781 unchanged and green (still `Inspector.tsx`). New
  `tests/dock.test.ts` (clip → 'clip'; stale id → null; audition only → 'audition'; both → 'clip').
  Mutation: drop the audition branch → fails. New source test: App.tsx no longer renders `<Inspector`;
  TrimmerDock.tsx renders `<Inspector` and `<Waveform` once each; LeftPanel.tsx has no `<Waveform`.
- **Check:** nothing selected → no dock, the tabs fill the column; select a photo → Camera; a text clip →
  Text card; a Library SFX → audition with Add at playhead; X closes it; Mask "Edit on picture" works;
  the text FontPicker covers the window; census `[]`; preview canvas rect at 1400×900 ≥ 1.35× baseline
  width in 16:9 and taller in 9:16.
- **As built (2026-10-03).** The window is now the §2 diagram. `TrimmerDock.tsx` (header "Trimmer ·
  <name>" with its tooltip "— the selected clip" / "— a Library sound, not on the timeline yet", an X
  "Close the trimmer" that drops the selection AND the audition, then the Waveform and the Inspector
  in one scroller) renders only while `dock.ts` `dockSubject(project, selectedClipId, audition)` is
  not null — a clip wins over an audition, a stale id is null; `Library.tsx` clears the audition on
  unmount, which nothing did before. The right-hand Panel and its Divider are gone; `Inspector.tsx`
  keeps its name and its pinned strings and is the clip editor only (`if (!clip) return null`).
  **The left column runs full height** (the user's §7.2 answer, built here because the verifier
  measured the tabs and the dock not fitting their floors inside the old 62 % row): the outermost
  Group is horizontal [left column | right column] and the right column is a vertical Group,
  picture 64 % over timeline 36 %, so the source row (Upload / YouTube / Narration) now sits at the
  top of the left column too, wrapped to two rows at 240 px, until step 9 replaces it with tiles.
  Inside the column a vertical Group `LeftSplit` holds the tabs Panel (floor 152 px) over the dock
  Panel (floor 260 px: header 28 + waveform 112 + 120 of editor), with ids so the library never
  mis-applies a layout when the dock mounts and unmounts; the holder's min-height follows the dock
  (`holderFloor`); the strips stay under it. **One library lesson:** react-resizable-panels 4.12.4
  takes a string size as percent but writes it to `flex-basis` RAW on the first frame, so
  `defaultSize="17"` is invalid CSS, the panels take their content width, and the clamp against
  `minSize={240}` landed at the 30 % max — the column opened at 420 px. Every string size now
  carries an explicit `%`, and `tests/trimmerDock.test.ts` fails on a unitless one. Measured at
  1400×900: left column 240 px; canvas 1123×520 against the step-0 778×512 (1.44× wide); 16:9 frame
  925×520 (1.19×); 9:16 frame 293×520 against 288×512 — only 1.6 % taller, because the height a 9:16
  frame gets is the picture row's, and the canvas bar (step 4) took 32 px of it since the baseline.
  More vertical room would have to come from the timeline (already short at the minimum window,
  step 5's note) or the bar; a room test pins the timeline at ≥ 230 px at 1100×680. The column keeps
  the library's preserve-relative-size: opened at 1100 it is 240 px and grows to ~305 at 1400; the
  default window opens at 240. Census: homes `inspector` and `waveform` became `dock` (191 rows;
  found as the second Panel of the left split, `data-dock`, present only with a subject); three
  rows whose text can no longer appear — "No clip selected", "Select a clip", "Select a clip, or
  pick a sound in the Library, to see its waveform" — were dropped for a successor, `noDock()`, a
  self-check `fresh()` runs before every scenario that throws unless nothing is selected, nothing is
  auditioned and no `[data-dock]` is on the page; 652 rows, 644 checked, 0 missing. Known: in
  YouTube mode the inline ingest form makes the source row 273 px tall and squeezes the tabs and
  dock below their floors at 1100×680 until step 9; an audition takes the dock's full 260 px floor
  although it has no editor.

### Step 9 — The Shelf frame and the source tiles · DONE 2026-10-03
- **Files:** new `components/shelf/Shelf.tsx` (home grid in the sketch's order, `auto-fill` columns; an
  open tool gets "← Tools · Name" and its own `<ErrorBoundary>`); new `components/shelf/tools.ts` (19
  entries: id, label, icon, panel, `takesMedia`, `soon`, busy selector); `store.ts` (`shelfTool`
  replaces `SourceMode`/`sourceMode` `207, 371-372, 982-983`); `App.tsx` (Shelf replaces LeftPanel;
  `<SourceBar />` at `497` removed); `LeftPanel.tsx` and `SourceBar.tsx` deleted; tiles Upload
  (`MediaPool` with one Upload button), URL (`IngestPanel`), Narration (coming-soon text reworded),
  Library (`Library`, opening on Stickers if Decision 9 agrees), Transcript (`TranscriptPanel`, empty-text
  reword).
- **Tests:** new `tests/shelfRegistry.test.ts` — the registry contains each of the 19 ids (membership)
  and in the sketch's order. Mutation: drop 'card-ring' → fails. tailwindSources green.
- **Check:** 19 tiles at 240 px, three per row, screenshot; each source tile opens without the boundary;
  Upload uses the harness's synthetic `pickMedia`; Back returns home; census `[]`.
- **As built (2026-10-03).** `shelf/tools.ts` is the registry (19 entries in the sketch's order: id,
  label, icon, hint, panel, takesMedia, soon, busy selector), `shelf/Shelf.tsx` the frame: HOME is the
  tile grid (`Tile` size `sm`, 63×63 at the 240 px column, three per row, seven rows, 511 px — it
  fits without scrolling at 1400×900 and at 1100×680, and scrolls under the dock; at ~305 px the
  grid reflows to four per row and reads exactly as the sketch), an open tool shows "← Tools ·
  <label>" over the panel inside its own `ErrorBoundary` keyed by tool id; `data-shelf-tool` is
  "home" or the id. `shelf/panels.tsx` holds what each tile opens: Upload = MediaPool with ONE
  Upload BigButton (Add files and + Import merged, busy while the picker runs); URL = IngestPanel
  (its own border and background dropped); Narration = the soon text, reworded without "paid
  services"; Library = Library on Stickers (`initialKind`); Transcript = TranscriptPanel ("in
  Upload"); Transitions = Library on the Transitions drawer; the five one-click tiles each hold
  their Add button moved from LeftPanel and one line on what it makes (planned for step 11, done
  here so nothing was lost); the eight automation tiles all open the WHOLE Automation panel until
  step 10 splits it. `shelfTool` replaced `sourceMode`; LeftPanel.tsx and SourceBar.tsx are deleted;
  `TABS_FLOOR` became `SHELF_FLOOR`; the empty-canvas text says "or open Director and press Direct"
  (step 10's line, done early because the Create tab it named is gone). Busy badges: a tile shows a
  spinner from its tool's flags (URL only for a running or queued download, never for a failed one
  left in `pendingIngests`). Census: the homes source / media / library / transcript / create
  became 19 tool homes (names derived from the ids with digit-led words dropped — `props` for
  `props-3d` — by `tests/renderer/censusHomes.test.ts`, after a hand-written table let a swapped
  pair pass) plus `shelf` for the grid; `openHome` sets `shelfTool` through the store from the home
  grid each time so local state resets; 652 → 687 rows, four labels replaced with successors
  (Create, Import, Add files, YouTube); 679 checked, 0 missing. Verified in the harness: every tile
  clicked by ref opens its panel without the boundary, Upload imports 4 then 8 assets, each Add
  lands a clip under the playhead and the dock appears, Narration shows no "paid services". Known,
  for step 10/11: three texts still say "Import" (Director.tsx "Import pictures or clips…",
  Automation.tsx "Import some photos…", ExportStrip "Use Relink in the media pool"); navigation
  tiles carry `aria-pressed="false"` and no `aria-busy`; the one-click panels' adder wiring and
  Upload → `importAssets` are checked only in the harness (step 11's check covers them); a row filed
  under the wrong automation home cannot be noticed until step 10 splits the panel. The
  `shelfRegistry` order test pins the sketch's order as a whole list — a 20th tile will fail it on
  purpose, and the test says so.

### Step 10 — Automation becomes one panel per tool · DONE 2026-10-03
- **Files:** new `components/tools/BeatSync.tsx` (`Automation.tsx:193-368`), `OnePhoto.tsx` (`370-422`
  + mirrored Motion/Transitions sliders and progress/Stop), `GridSplit.tsx` (`424-583`), `StripFlashes.tsx`
  (`585-722`), `FilmStrip.tsx` (`724-790`), `Props3d.tsx` (`792-878`), `tools/shared.ts` (`useMusicClip`
  from `131-138`, bake message `162-163`); Director tile mounts `Director`; `Automation.tsx` deleted;
  `Preview.tsx:1715` text → "or open Director and press Direct" (already done in step 9). Also
  from step 9's known list: the three "Import" texts (Director, Automation, ExportStrip) become
  "Upload"; each tool home's rows are re-filed under the tile that now shows them.
- **Tests:** new `tests/toolInterlocks.test.ts` — each tool file's build button keeps its guard
  (`reelBuilding || gridBuilding` in BeatSync and OnePhoto, `gridBuilding || reelBuilding` in GridSplit,
  `stripsBuilding || reelBuilding || gridBuilding` in StripFlashes). Mutation each: drop one flag → fails.
- **Check:** each tile opens; build a grid on a harness photo; start a reel, go Home, the Beat sync tile
  shows busy; One photo shows the same Motion value as Beat sync; census `[]`.
- **As built (2026-10-03).** `tools/BeatSync.tsx`, `OnePhoto.tsx`, `GridSplit.tsx`, `StripFlashes.tsx`,
  `FilmStrip.tsx`, `Props3d.tsx` — each its Automation section moved verbatim (GridSplit, StripFlashes,
  FilmStrip and Props3d byte-identical to their sections at 422801b, dedented), `tools/shared.ts`
  (`useMusicClip`, `useBakeStatus`), and `tools/DepthParallax.tsx` built now (step 11's pointer
  panel: mirrors the reel's `reelParallax` box, a bake-status line, where depth is baked and where
  Camera → Depth lives; no buttons — baking a chosen photo is phase 2). OnePhoto gained the mirrored
  Motion and Transitions sliders, Stop and progress, all bound to the reel's own store fields, with
  a line saying they are one setting. The Director tile mounts Director. `Automation.tsx` is deleted.
  The four build-button interlocks are pinned word-for-word on the button whose click builds, and
  as store reads (a local `const gridBuilding = false` fails), by `tests/toolInterlocks.test.ts`;
  `tests/toolPanels.test.ts` pins eight distinct panels and OnePhoto's mirrors. Wording: "Upload
  pictures or clips…", "Upload some photos…", "Use Relink in Upload." Census: the merged "Clear" (7)
  and "Rebuild" (2) rows became one per tool home; the "Automation" header row's successors are the
  tools' own headers; a `depth-baking` recipe; 687 → 704 rows, none dropped without a successor;
  696 checked, 0 missing. Verified in the harness: each tile opens only its own section; Build grid
  made 4 clips and Clear took them; One photo's Motion follows Beat sync's; with `gridBuilding` set,
  the reel's, One photo's and the strips' buttons disable; with `reelBuilding`, the Beat sync tile
  shows busy; the Depth / Parallax box and the reel's box follow each other. Guards that are not
  interlocks (Film strip `images === 0`, Props `running || !transcribed`) are pinned as anchors too.

### Step 11 — One-click tools and pointer panels, and the folding strip · DONE 2026-10-03
- **Files:** `components/tools/Text.tsx`, `ColourCards.tsx`, `Grade.tsx`, `Newspaper.tsx`, `CardRing.tsx`
  (each: its Add big button from `LeftPanel.tsx:82-122`, one line on what it makes, "N on the timeline"
  with click-to-select, "edit it in the dock"); `Transitions.tsx` (Library on Transitions + note on
  Transition in); `DepthParallax.tsx` (mirrors `reelParallax`, says where Camera → Depth lives); tile
  busy badges in `Shelf.tsx`; `Library.tsx` takes an optional initial kind.
- **Tests:** census rows for the five Add labels now route to their tiles; registry test unchanged.
- **Check:** each Add lands a clip under the playhead and opens the dock on it; Card ring with no photos
  shows its notice; census `[]`.
- **Added 2026-10-03, the user's suggestion while watching step 9 land ("why not use our full space
  and make the selected button appear below … in a light shady blue"), agreed in this form:** with a
  tool open, the home grid FOLDS into a compact strip at the top of the Shelf — all nineteen tools as
  small icon-only tiles, two rows, about 70 px, the name as the tooltip — the selected one PRESSED
  (step 3's pressed look: the pale accent-900 fill, the accent-400 icon, the inset shadow; no
  rainbow — one accent is what makes "pressed" read), and the tool's panel takes everything below.
  Switching tools is one click; the "← Tools · name" header goes (Home is reached by pressing the
  selected tile again, or a Home icon first in the strip). Home itself stays the full grid. The
  tiles are now genuine toggles, so `aria-pressed` is right on them (the step 9 nit). Census: the
  tile rows become two faces — text labels on the home grid, titles in the strip — with counts per
  face; the "← Tools" row gets a successor note. Measure: the strip's height at 240 px and at the
  ~305 px column; the panel's remaining height at 1400×900 and 1100×680 with and without the dock.
- Also from step 9's known list: the one-click panels' adder wiring and Upload → `importAssets`
  get a source test each (J1/J2/K4 in that note); "Import" wording left anywhere on screen →
  "Upload".
- **As built (2026-10-03).** The one-click panels, Transitions, Depth / Parallax, the busy badges
  and Library's `initialKind` had landed in steps 9 and 10; this step built the user's strip. With a
  tool open the Shelf is exactly [`data-shelf-strip`, `data-shelf-panel`]: the strip is a Home tile
  ("All the tools") then the nineteen tools from the registry as icon-only `Tile size="xs"` (ten to
  a row, two rows, 3 px gaps, `max-w-6`: 20.1 px tiles and a 65 px strip at the 240 px column, 24 px
  tiles and 73 px from a 279 px column), each named by its tooltip and `aria-label`, the open tool's
  tile PRESSED (measured: fill `accent-900` #dce8ff, icon `accent-400` #1b4cd5 at stroke 2.25, the
  inset `shadow-pressed` and no raised shadow; `aria-pressed="true"` on it alone), the others
  `aria-pressed="false"`; a click switches tools, the pressed tile or Home goes home; busy badges
  stay on strip tiles. The "← Tools · name" header is gone; Home itself is the step 9 grid, whose
  tiles now carry no `aria-pressed` (Tile leaves it off when `pressed` is not given — the step 9
  nit). A third shadow token, `shadow-raised-xs`, at a third of the reach so tiles 3 px apart do not
  drown in each other's shade. `SHELF_FLOOR` rose from 152 to 194 so the Shelf still keeps ~120 px
  of panel under a 73 px strip at its floor; the cost, measured at 1100×680 with the dock showing,
  is 42 px of an open OUTPUT strip's body (133 against ~175). Measured: at 1400×900 the panel below
  the strip is 743 px with no dock and 290 with a photo selected; at 1100×680, 523 and 199, every
  tool's own header visible at the top. `tests/oneClickWiring.test.ts` pins each one-click panel to
  ITS adder and Upload to pick-then-import (swapped adders and a non-importing Upload fail);
  `tests/shelf.test.ts` and `tests/renderer/shelfRender.test.ts` pin the strip (none pressed, two
  pressed, no Home, the header left in, home tiles with `aria-pressed` — each fails). Census: the
  `shelf` home has two faces, the grid's labels and the strip's titles; "Tools" and "Back to all the
  tools" → successors "All the tools" and the pressed tile; "Drop to import" → "Drop to upload";
  704 → 723 rows; 715 checked, 0 missing. Known: five panels show no tool name at the top now that
  the header is gone (URL, Narration, Library, Transitions, Transcript — the name is only the
  pressed tile's tooltip, and Library and Transitions look identical at the top); the pressed dot
  overlaps the glyph's corner by ~3 px at the 240 px column; the 23 px horizontal pitch at 240 px is
  just under WCAG 2.5.8's 24 px target (fine from a ~250 px column); going home drops keyboard
  focus to the body; the strip's Narration tile does not say "soon"; the store's six "Import a …
  first" notices keep the verb. For the user to decide: a one-line tool name under the strip for
  the panels without a header.

### Step 12 — "Uses:" — the first half of the common source picker · DONE 2026-10-03
- **Files:** new `components/tools/SourceLine.tsx` — every media tool's panel starts with **Upload a
  file** (`pickMedia` → `importAssets`) and what the tool will use. Where the store already takes an id
  (`buildOnePhotoReel(assetId?)` `store.ts:528`, `buildGrid(assetId?)` `store.ts:697`) a **Choose from
  media** list sets it; elsewhere the rule is stated read-only (Beat sync / Filmstrip: "all N photos";
  Card ring: "the first 12 photos"; Strip flashes: "the shot under the playhead"; Director: "your
  pictures below"; music: "<song> on A1 — or Add music"). Placing chosen music, `assetIds` for the reel
  and filmstrip, and pool-item selection are phase 2.
- **Tests:** new store test: `buildGrid('b')` uses asset b even with another photo selected
  (`tests/renderer/`), mutation-checked by ignoring the argument.
- **Check:** with two photos, choose the second in One photo → the reel is built from it.
- **As built (2026-10-03).** `tools/SourceLine.tsx` sits first under the tool's header in Beat sync,
  One photo, Grid split, Strip flashes and Film strip, first in the headerless Card ring panel, and
  straight above "Your pictures, in order" in the Director: an **Upload a file** button (pick, then
  import — the same pair as the Upload tile; busy while the picker runs) and a **Uses:** line read
  from the project with the store's own rules — "all N photos in Upload" (Beat sync, Film strip),
  "the first 12 of the N photos in Upload" (Card ring, `addCarouselClip`'s slice), "<shot> — the shot
  under the playhead" or "— the longest shot, as none is under the playhead" (Strip flashes,
  `buildStrips`' order), "your pictures below, in order" (Director); the music line "<song> on A1"
  with a tooltip, or "no music yet — upload a song, then drag it onto an audio track" — the plan's
  "or Add music" was dropped on purpose: it would only import, which is what Upload a file does, and
  placing a song is phase 2 (Beat sync keeps its own Add music below). One photo and Grid split get
  **Choose from media**: the pool's photos with thumbnails, the chosen one marked ("The photo it
  builds from") and sent to `buildOnePhotoReel(chosen)` / `buildGrid(chosen)`; nothing chosen means
  "the selected photo, or the first one", the rule those builds had; the choice is panel-local and
  resets when the tool closes. Measured in the harness: choose sample 2 in One photo → 9 reel clips
  all from sample 2 with a different photo selected on the timeline; choose sample 3 in Grid split →
  4 pieces of sample 3; nothing chosen → the selected photo. **A pre-existing bug the line made
  visible, fixed in the store:** every `kind: 'image'` asset counted as a photo — the text cards,
  colour cards, clippings, rings and the Director's cards the editor draws — so after one "+ Text"
  Beat sync said "all 4 photos" and a reel would have cut the card in as a photo; `shared/edit/
  photos.ts` `isPhoto` (an image with a size) now filters `buildReel`, `buildOnePhotoReel`,
  `addCarouselClip`, `buildFilmstrip`, `buildGrid` and the four counts (`orientation.ts` still
  counts drawn stills, as its comment says it means to). Tests: `tests/renderer/sourceChoice.test.ts`
  holds the line's `usesOf` to the builds' own choice, order and photo rule (22 cases; a selector
  passing `undefined` for the choice fails); `tests/sourceLine.test.ts` pins the mount in each of the
  seven, first under the header, the Choose list only in the two, the pressed row and the
  pick-then-import. Census: 723 → 766 rows (three "Uses the …" texts replaced with two successors
  each); a `source-chosen` recipe clicks the second choice; 758 checked, 0 missing. Depth / Parallax
  is `takesMedia: false` now — it is a pointer panel with no media controls. Known: Beat sync shows
  two import-only buttons (Upload a file, its own Add music) until phase 2 places a song
  (2026-12-09: Add music places the song; §6's note of that date);
  `SourceLine.tsx` exports helpers beside the component, so Vite cannot fast-refresh it (dev only).

### Step 13 — The map, the sheets, and a last census · DONE 2026-10-03
- **Files:** `docs/WHERE-THINGS-ARE.md` rewritten for the new window (it is already stale: "four tabs"
  then five, a "Text" tab, "Auto"; "no copy/paste/multi-select/fades" at 370 — all exist);
  `docs/SHEETS.md` statuses for sheets 19–20 and corrections to 22 (pool Transcribe and its % chip exist)
  and 24 (voice presets exist); the store comment "Only upload is built".
- **Check:** full census `[]`; screenshots at 1400×900 and 1100×680, 16:9 and 9:16, sent to the user.
- **As built (2026-10-03).** The map is rewritten from the code (888 lines; every placed control
  opened in its component, then two critics checked ~260 claims against the source and by clicking
  through the harness, and the wrong ones were fixed: the census result's keys, "the one way in",
  "File › New Project… (⌘N)", the saved-settings rows START an export, the Transcript header, the
  text card's "Top / Center / Lower 3rd" labels, Key between Mask and Colour, the moments coloured as
  graphics); the sheets' statuses updated (19 and 20 built, 21 the dock without the pool trimmer,
  the first notebook's layout sheets 4, 15 and 16, and "Where the gaps cluster"), plus the stale
  layout directions in PAPER, PACKAGING, INGEST, STICKERS, COMPARISON, PLAN and LLM.md; the comment
  "Only upload is built" had already gone with `SourceMode` in step 9, and two neighbours were
  reworded. The last census, in the fronted harness tab on the final tree: `missing` `[]`, 758
  checked, 8 skipped, 43.9 s. Five screenshots are in `docs/sheets/2026-10-03-built/`, 800 px wide
  (the browser pane's capture size), beside the sketches they answer: the home at 1400×900 in 16:9
  and in 9:16 (the "Most photos are landscape · Switch to 16:9" chip showing), One photo open with
  the Trimmer dock under it at 1400×900, and the home at 1100×680 in 16:9 and in 9:16 — sent to the
  user. CLAUDE.md's WINDOW.md row says the steps are done and this file is the record.
- **Known — in the code, not the docs, found while checking the map; left for the user:**
  - **No way to lock a track.** `Track.locked` is in the model and honoured (the one-click adders,
    the timeline's cross-track drag and the voice-over record button all refuse a locked lane), and
    nothing on screen sets it;
    sheet 15 drew a lock beside the eye on each track header. The map lists it under "Missing here".
  - **The New project screen opens only from File › New Project….** The comment over `newOpen` in
    `App.tsx` says it also opens "once at first launch on a project that has nothing in it"; the one
    `setNewOpen(true)` is the menu router's, and it has been so since the screen came in
    (`395862d`). Either the comment or the first-launch opening is wrong.
  - **Two of §4's recommendations were not built:** Decision 3's "Tone curve…" link in the dock's
    Colour section (the curve is only in the tray, Curves → Colour) and Decision 4's voice presets
    mirrored in the dock's Sound section (they are on the right-click menu only). The map says both.
  - **A stale comment:** `MediaPool.tsx` still calls the Upload button "the one way in from a file
    dialog"; since step 12 every media tool's Upload a file, and Beat sync's Add music, open the
    same `pickMedia` dialog.

### After the steps — the clip maker's layout, and the overlap check · 2026-11-27

Not one of the fourteen steps: lane 1 of the clip maker section
(`docs/CLIPS.md` §10a, whose Built notes are the full record; `f8bd957` …
`3d19ea0`, pushed once, CI green on both runners at `3d19ea0`, run
46086275446). The user's two sketches are `docs/SHEETS.md` sheets 30 and
31. In this file: §1's Foldout row, §2's note, and the notes under §3.4,
§3.7, §3.17, §3.18, §3.21, §3.22 and §5. The user has not seen it; the
choices it left are `docs/CLIPS.md` §16.112-119.

**The overlap check** (`src/renderer/src/harness/overlapCheck.ts`, the pure
box rules in `overlapGeometry.ts`) is the standing answer to the user's
"as we are bulding we should see the tiny spots too" (2026-11-27, with
"in some sopts when i click on the current clip or any element its own
custom setting is overlapping in the menu bar option like find graphics").
For each of 46 states, each a census recipe and the homes opened over it,
it reads the header's row, the left column, the fold-out panel, the canvas
bar, the tool strip and the transport, and reports controls that share
more than one pixel each way (overlaps), a control whose centre answers
with something else (covered; two pixels or less of a control showing is
not asked), a control or a scroll box past a clipping box that does not
scroll (cut off), and an element of the left column or the panel that
scrolls sideways by more than a pixel. The Preview, the timeline and the
Curve tray are not read: their overlays and handles overlap on purpose. A
state whose precondition is not met (the Trimmer dock on screen, the
panel's face, whose words the Transcript tab shows, the left column at
45 %) is skipped with its reason, never read clean. `BY_DESIGN` is empty;
`OVERHANG_BY_DESIGN` holds the waveform box (§3.18's note). *(2026-12-24:
and a tile's busy badge, §8.6.)*

**How to run it**, on the harness page with the tab in front: first `await
window.__forgeOverlapCheck({ plant: true })` (seven made-up layouts at the
top of the left column, four faults it must find and three clean ones it
must not name: `ok: true`); then `void window.__forgeOverlapCheck()` and
read `window.__forgeOverlapLast` until `running` is false (one run at a
time; a second call is refused); one state with `await
window.__forgeOverlapCheck({ states: ['dock-graphic'] })`, and `keep: true`
to leave it on screen, then reload before the next full run. Clean reads
"46 states read at W×H, 0 skipped: 0 overlaps, 0 covered, 0 cut off, 0
sideways".

**Its first runs** (the session, the harness page, the Mac, 2026-11-27).
The plant: ok true at 1100×680, 1440×900 and 1920×1080. The first full run,
at 1440×900 with the left column left at 45 %: "46 states read at
1440x900, 0 skipped: 0 overlaps, 104 covered, 0 cut off, 44 sideways". Two
real spots, both older than the lane, fixed in `3d19ea0`: the Trimmer's
waveform handles 6 px past their box (§3.18's note) and the Export strip's
"Standard" and "Balanced" past their buttons (§3.17's note). The rest were
the check's own false alarms, fixed in the check: the transport's Loop and
Scrub checkboxes (a 1 px input beside the drawn 14 px box, 92 of the 104
covered), every 1 px panel divider (the dock's separator, 12 states), a
link typed in the link box ("272 > 97"), then at 1100×680 a dock slider
with 1.3 px showing at the foot of its list and a transcript row's time
button showing a sliver. And one hole in it, closed: a page left by a
`keep: true` run on a link's words stood the clip-transcript states up on
the link's rows, read clean; those states now carry `words` and are
skipped with the reason. The final runs, each on a freshly loaded page:
the clean line at 1440×900, at 1100×680 (the column at its 240 px floor),
at 1920×1080, and at 1100×680 with the panel dragged to its 280 px floor
first; the two `wide-left-*` states read, not skipped, at all three sizes.
Not read: the development app, the Surface, Windows' fonts.

**The fold-out's tabs have no arrow keys** and no roving tabindex: each tab
is a plain Tab stop, as the Curve tray's tabs are. That is the house manner
for the two, kept rather than changed for one of them (the whole-lane
review's item, declined; yours to change: `docs/CLIPS.md` §16.117).

**Later on 2026-11-27 (`8c7aff5`): the lit look, a standing rule.** The
user, that evening: "make each glow when its selected for easy
identification of what has been selected and which is not". A choice that
is ON in the clip maker's rows wears `LIT` from
`src/renderer/src/components/ui/lit.ts` (`'bg-accent-900 text-accent-300
shadow-lit'`; off, `UNLIT`, `'bg-ink-850 text-ink-400
hover:text-ink-200'`; `lit(on)` picks), with `--shadow-lit` in the
`@theme` block of `styles.css` (`0 0 0 1px var(--color-accent-500), 0 0
7px 1px color-mix(in srgb, var(--color-accent-500) 55%, transparent)`): a
box-shadow, so no box changes size and the overlap check measures the same
boxes. The solid accent fill is only for buttons that act (Download,
Analyse, Clip it). A choice added to these rows later takes `lit`; the
fold-out's tabs, the Curve tray, the Trimmer, OUTPUT and EXPORT keep their
own looks (whether the tabs should be lit is `docs/CLIPS.md` §16.118's
(12)). The overlap check's readings after `8c7aff5` (the session, the
harness page, the Mac, 2026-11-27): the planted run ok; "46 states read at
1440×900, 0 skipped: 0 overlaps, 0 covered, 0 cut off, 0 sideways", the
same at 1100×680 and at 1920×1080 (the 1920 run before the review's fixes,
1440 and 1100 read again after them, clean); the census `{ checked: 1093,
skipped: 12, missing: [] }`.

**2026-11-28/29 (lane 2, `8e66756`): the harness checks after source and
count** (`docs/CLIPS.md` §10a). **`window.__forgeTileFileCheck()`** (new,
`src/renderer/src/harness/tileFileCheck.ts`) presses the tile through
against the bridge's stand-ins (its one-file picker, a 2 s recording known
as 150 s; its AI helper and transcription stubs; its `ingest:listen`
stub, which downloads nothing), in seventeen steps: Choose (the file the
source, no Download, no Get transcript, no kinds); no helper (greyed, the
pointer); no speech model (greyed, the sized press, not pressed); pressed
and stopped; transcribed (the panel opens on twelve rows); rows 3 to 6
picked; Clip it (one clip of the file, one undo step, nothing
downloaded); Add another clip; Analyse (three cards); a card asked on a
16:9 project, added from the file ("not needed"); back to a link; then a
link with no captions (the line pointing at Whisper, pressable); held at
the sound and stopped (nothing kept); failing at the words; held at the
words, then twelve rows; Clip download (one job, the speech model's words);
Whisper again (the words replaced, the run cleared). All is well at `ok:
true`, `checked: 60`, `failures: []`; it runs in the fronted tab. **The
overlap check** reads 74 states (46 before): Best clips' row
(`url-counts`, `url-count-custom`, `url-count-refused`,
`url-count-custom-wide`, `url-sizes`), your own video in the tile
(`url-file`, `url-file-ready`, `url-file-no-model`, `url-file-starting`,
`url-file-transcribing`, `url-file-failed`, `url-file-listen-elsewhere`),
a link's Whisper press (`url-whisper-link-ready`, `url-listen-reading`,
`url-listen-sound`, `url-listen-words`, `url-listen-failed`,
`url-listen-elsewhere`), the panel (`panel-card-question-square`,
`panel-file-words`, `panel-file-clipped`, `panel-file-both-words`,
`panel-file-clips`, `panel-file-card-steps`, `panel-file-empty`,
`panel-file-clips-no-words`, `panel-file-card-question`,
`panel-heard-words`). **The census** gains `LINK_ONLY`
(`'[data-link-only]'`) beside `FOLDOUT_NOTHING_YET`: a recipe named
`file-…` (`fileIsSource`) has the person's own video as the source, where
nothing a link alone draws is drawn, so those controls are left out of
the empty project's count for its rows (found on the page: the row "Get",
the speech model's sized press, read absent because the empty tile's "Get
transcript" had held the one "Get"). **`__forgeBestClipsCheck`** has 38
cases (29 cards cases, 9 Clip it and row cases: two new, Size 1:1 and How
many with Custom). **`__forgeClipsLayout()`** gains its row part, `row: {
width, lines, chips, analyseLast, listUnder }`: a chip wider than the
row, Analyse not last on the last line, or an open list not under the
whole row is a problem. **The session's readings** (the harness page, the
Mac, 2026-11-29): the census `{ checked: 1165, skipped: 12, missing: [] }`
after `8e66756` (one missing at `3824bdd`, the "Get" row); "74 states read
at 1100×680, 0 skipped: 0 overlaps, 0 covered, 0 cut off, 0 sideways", the
same at 1440×900 and 1920×1080, each from a fresh page, and the planted
run ok; `__forgeBestClipsCheck()` ok, 38 cases (the 1:1 case failing on
the first run, fixed in the check); `__forgeTileFileCheck()` ok, checked
60, failures []; `__forgeClipsLayout()` with `url-sizes` at 1100×680: 3
lines, `analyseLast` true, `listUnder` true (its `ok` false only for the
Clips tab that state does not open; read in that one state only, not in
`url-counts` or `url-count-custom-wide`). Not read: the development app,
the Surface, Windows' fonts.

**2026-11-29 (lane 3, `992e684`): the harness checks after captions**
(`docs/CLIPS.md` §10a). **`window.__forgeCaptionLooksCheck()`** (new,
`src/renderer/src/harness/captionLooksCheck.ts`, synchronous) stands up a
made-up 48-word transcript (16 lines of Pop's three words) on one clip,
turns Smart 3 on through `setCaptionLooks`, and for lines 0, 5 and 10
reads the look the preview draws the line in, the canvas bake's layer for
it and the libass fallback file's Style and colour tags; a line passes
when all three agree. It puts back the project, undo and redo, the unsaved
mark and `tileFile`, and its made-up project carries the page project's
id. **The overlap check** reads 84 states (74 before): `output-looks`,
`output-looks-longest`, `output-captions-off`, `output-looks-off`,
`url-captions`, `url-captions-custom`, `url-captions-smart2`,
`url-captions-running`, `panel-card-steps-looks`,
`panel-card-steps-looks-smart`. **`__forgeBestClipsCheck`** has 41 cases
(Smart 2, Custom and Smart 3 over an existing edit through Clip it), and
waits a frame before it counts a landing's undo steps (`992e684`).
**`__forgeLookCheck`** has 15 cases. **The session's readings** (the
harness page, the Mac, 2026-11-29): the census `{ checked: 1205, skipped:
12, missing: [] }`; 84 states, 0 overlaps, 0 covered, 0 cut off, 0
sideways at 1100×680, 1440×900 and 1920×1080; `__forgeBestClipsCheck()`
ok, 41 cases (after `992e684`); `__forgeTileFileCheck()` ok, checked 60,
17 steps; `__forgeLookCheck()` and `__forgeFoldoutCheck()` ok;
`__forgeClipsLayout()` ok with the left column stood up at 240 px, the row
on 3 lines, Analyse last, 4 lines while Analyse spins;
`__forgeCaptionLooksCheck()` ok, the Pop style's three looks Anton 84,
Paytone One 60, Bebas Neue 77, the look changing at lines 0, 5 and 10.
Not read: the development app, the Surface.

**2026-11-30 (the model ask, `2b663d9`)** (`docs/CLIPS.md` §10a, "The
model ask"): `__forgeBestClipsCheck` gains a `'cut-off'` stub case (42
cases), the census two rows, for `MODEL_NO_ROOM_NOTE` and
`DIRECT_STAGE_MORE_ROOM` (recipes `link-best-clips-no-room`,
`director-asking-more-room`), the overlap check `panel-clips-no-room` (85
states). The session's readings (the harness page, the Mac):
`__forgeBestClipsCheck()` ok, 42 cases; the census 1207 checked, 12
skipped, missing []; 85 states clean at the three sizes.

**2026-11-30 (lane 4, `42fd5a4`): the harness checks after music and
transitions** (`docs/CLIPS.md` §10a). **The overlap check** reads 102
states (85 before): the Music chip `url-music-off`, `url-music`,
`url-music-song`, `url-music-song-open`, `url-music-refused`,
`url-music-running`; the Transitions chip `url-transitions-link`,
`url-transitions`, `url-transitions-on`, `url-transitions-running`; the
card's lines `panel-card-steps-music`, `panel-card-steps-music-skips`,
`panel-card-steps-music-beat`, `panel-card-steps-music-beat-unread` (its
second card running, "reading your song’s beat…"),
`panel-card-steps-transitions`, `panel-card-steps-transitions-skips`,
`panel-card-steps-transitions-more`. It is run on a FRESH page: after
`__forgeTileFileCheck()` on the same page it read 2 covered in
`wide-left-url` and `wide-left-dock`, that check's leftover "Graphics: 0
placed" toasts over the Export button, the order of the checks and not
the layout. **The census** 1255 checked (48 rows: the chips, their lists
and titles, the refusal, every Music and Transitions step line; the two
sync recipes sit on link cards as layout proofs). **`__forgeBestClipsCheck`**
45 cases (cases 12 to 14, 12 titled "Music: …": a song chosen and laid in one undo
step, a second card laying it again to the new end, a refused file and Off
and back); every Clip it case waits for the transitions step, none has a
transitions undo step, two have one music undo step.
**`__forgeTileFileCheck`** 77 checked, 19 steps (`CHECKED`; 60 and 17
before): step 10 reads the first card's "skipped: Transitions is off.";
step 10b presses Transitions On, clips a second card and reads "blends
into the clip before it.", the dissolve of `cardTransitionFrames` frames,
the first clip ending at the incoming start plus the blend, the project's
length unchanged, the captions at the blend the incoming clip's, then
after one undo that the incoming clip's start and in point and the first
clip's start are as before and its length shorter by the blend
("something moved" otherwise), and a redo; step 10c chooses the bridge's
song, clips a third card, and reads the beats asked once for the whole
song, the third card blended, its Music line "…slid so its beat falls on
your blends:", two blends, the slide within a bar, and no slide within a
bar putting the blends nearer the bridge's 120 BPM beat; step 12 reads a
link's Transitions chip greyed, reading Off, with its link tooltip.
`__forgeClipsLayout()` reports a Music chip missing or not after Captions
and a Transitions chip missing or not after Music; its line count is not
asserted. **The session's readings** (the harness page, the Mac,
2026-11-30): the census 1255 checked, 12 skipped, missing []; 102 states,
"0 overlaps, 0 covered, 0 cut off, 0 sideways" at 1100×680, 1440×900 and
1920×1080 on a fresh page; `__forgeBestClipsCheck()` ok, 45 cases;
`__forgeTileFileCheck()` ok, 77 checked, 19 steps, and with
`addTransition` put in place of `anchorTransition` in `joinCard`, step 10b
failed "before the blend the clips were 1188+1908 and 3096; after it
1188+1908 and 3086: something moved" (restored); `__forgeLookCheck()`,
`__forgeCaptionLooksCheck()` (Anton 84, Paytone One 60, Bebas Neue 77) and
`__forgeFoldoutCheck()` ok; `__forgeClipsLayout()` ok at 1100×680 with
`panel-card-steps-looks` kept, the left column 231 px, the row 207 px,
five lines: How many | Duration, Size | Captions | Music | Transitions,
Analyse. Not read: the development app, the Surface.

**2026-12-01/02 (beta day one, `d1ed923..baa41a0`): the harness checks after
R1, R2 and R3** (`docs/BETA.md`'s three entries). **The overlap check** reads
110 states (102 before): `director-no-beats`, `director-beats-unread`,
`director-beats-need-helper` (the three no-beats notes on their own line),
`director-copy-notes` (the copy rules' three notes, "3 notes" clicked open),
`director-pool` (every row's "Leave out"), `director-left-out` (the first
photo's row reading "Put back", the header "3 of 4 in the ad"),
`director-all-left-out` (four "Put back" and the line under the list), and
`url-link-failed` (the link's failure in plain words, driven by
`HARNESS_LONGEST_FAILURE`, Electron's wrapping around "fetch failed", so the
narrow tile shows `PLAIN_NO_ANSWER`, the longest sentence `plainError`
writes). **The census** gains the recipes `director-no-beats`,
`director-beats-unread`, `director-beats-need-helper`, `director-copy-notes`,
`director-left-out` and `director-all-left-out`, and 17 rows (`tests/fixtures/ui-census.json` went from
1267 rows to 1284): the three no-beats notes, the three copy
notes, "Leave out", "Put back" and their tooltips, "in the ad", "From 6 to 90
seconds", `ALL_LEFT_OUT_LINE`, the crash screen's `SOMETHING_WENT_WRONG`
(not shown on the harness), `PLAIN_HELPER_NO_START` (Whisper's failed state,
fed `HARNESS_RAW_FAILURE`, "Error invoking remote method 'asr:transcribe':
SidecarError: The AI helper stopped (code 9009)", and the AI helper row in
`settings-open`, the harness bridge's failed helper now main's real "The AI
helper stopped (code 9009)") and `PLAIN_NO_ANSWER`; three labels changed (the
Auto hint, the "Uses:" line, the EXPORT tooltip's "Open EXPORT to see the
list."). **The session's readings** (the harness page in the Browser pane, the
development Mac, at `baa41a0`, 2026-12-02): the census 1271 checked, 13
skipped, missing []; "110 states read at WxH, 0 skipped: 0 overlaps, 0
covered, 0 cut off, 0 sideways" at 1100×680, 1440×900 and 1920×1080, each on a
fresh page; `__forgeBestClipsCheck()` ok, 45 cases; `__forgeTileFileCheck()`
ok, 77 checked, 19 steps; `__forgeLookCheck()` 15 of 15;
`__forgeCaptionLooksCheck()` ok; `__forgeFoldoutCheck()` ok, 8 cases. Three
pictures from that page went to you on 2026-12-03, not answered. Not read:
the development app, the Surface.

**2026-12-03 (the security fixes, `679786b..9d51c68`; `docs/SECURITY.md`):
the harness checks after B1 to B7.** No overlap state was added. **The census**
gains three recipes and three rows, the Settings row's key lines, each on the
settings home (`src/renderer/src/harness/census.ts`, `settingsPanel` with an
`openaiReason`): `director-key-elsewhere` (`KEY_FOR_ANOTHER_ADDRESS`),
`director-key-plain-http` (`KEY_NEEDS_HTTPS`) and `director-key-not-sent-on`
(`KEY_NOT_SENT_ON`). `PLAIN_FILE_NOT_LOCAL`, a toast sentence, has no census
row (no census state imports, relinks or picks a look on a share). **The session's readings** (the harness
page in the Browser pane, the development Mac, at `9d51c68`, 2026-12-03): the
census 1274 checked, 13 skipped, missing []; "110 states" with 0 overlaps, 0
covered, 0 cut off and 0 sideways at 1100×680, 1440×900 and 1920×1080, each
on a fresh page; `__forgeBestClipsCheck()` ok, 45 cases;
`__forgeTileFileCheck()` ok, 77 checked, 19 steps; `__forgeLookCheck()` 15 of
15; `__forgeCaptionLooksCheck()` ok; `__forgeFoldoutCheck()` ok, 8 cases.
**The Settings panel is not one of the overlap check's states**
(`overlapCheck.ts`, by design: it opens no overlay), so how the three key
lines (75, 122 and 131 characters) wrap at 1100×680 was not measured;
the session tried to hold that state open for a picture and could not. On
that page the media address is a stand-in, so B6's real answers cannot be
read there (`docs/SECURITY.md` §7 has the session's probe in Electron). Not
read: the development app, the Surface.

**2026-12-03, later (the log file, Report a Problem, the update notice
and the caption faces, `cae2057..075df5c`; `docs/BETA.md` R11's notes):
the harness checks.** **The census** (`src/renderer/src/harness/census.ts`)
gains the overlay home `report` and the recipes `report-open`,
`report-filled`, `report-failed`, `report-sent`, `report-copied`,
`report-email-refused`, `report-tallest`, `update-offered`,
`update-and-recovery-offered`, `settings-updates-newest`,
`settings-updates-newer`, `settings-updates-failed` and
`captions-drawn-face`, and now builds `recovery-offered` for real (the
recovery bar, skipped before); `tests/fixtures/ui-census.json` went
from 1287 rows to 1326 (21 on the Report card, 9 for the bars, 8 for the
Updates row, 1 for the face sentence); `Reading the log…` and `Sending…`
are rows the page skips (`harnessOnly: false`: they last a moment) and the
recovery bar's three rows are checked now, so the skipped rows went from
13 to 12. **The overlap
check** (`overlapCheck.ts`) reads 119 states (110 before), nine new:
`report-card`, `report-card-log`, `report-card-failed`,
`report-card-tallest` (200 long lines cut, the longest message and email,
a failed Send, then Copy), `update-bar`, `update-and-recovery-bars`,
`settings-updates-newer`, `settings-updates-failed` and
`output-captions-face`. A state may name a `card` (the Report card, the
Settings card), which is then the one region read, its insides read
though it sits in a fixed layer; a state may name `bars`, each of which
must be on screen, and the Mac's window-button corner
(`windowButtonsBox`, 72×32 by eye) then counts as an overlap with
anything with words or a control drawn in it, only where the page says it
is a Mac's. The window's header region is now the header with the bars
above it, for every state, so the 110 older states were read again under
it. **The session's readings** (the harness page in the Browser pane, the
development Mac, at `075df5c`, 2026-12-03, evening): the census 1314
checked, 12 skipped, missing [] (1274 and 13 at `9d51c68`); "119 states
read at WxH, 0 skipped: 0 overlaps, 0 covered, 0 cut off, 0 sideways" at
1100×680, 1440×900 and 1920×1080, each on a fresh page;
`__forgeBestClipsCheck()` ok; `__forgeTileFileCheck()` ok, 77 checked;
`__forgeLookCheck()` ok; `__forgeCaptionLooksCheck()` ok;
`__forgeFoldoutCheck()` ok. Looked at by the session at 1100×680, kept on
screen: `report-card-tallest` (a long message, a long email, the cut note,
the failure line, `Copied.`, and Cancel, Copy and Send all uncut inside
the card), `update-and-recovery-bars` (the two bars one under the other,
each clear of the title row) and `settings-updates-newer` (`Updates`,
`Version 1.0.0`, the switch, Check now, `Forge 0.1.0-beta.2 is out.`,
Download); the pictures were not yet sent to you. No state has a
64-character version, and the 72×32 corner is not measured. Not read: the
development app, the Surface.

**2026-12-08 (the two answers, R7 and the setup card, `e35b5a7..48bacf0`;
then R6, R8 to R10, `48bacf0..81aab0a`; `docs/BETA.md`'s notes of that
day): the harness checks.** **The census** gains the home `setup` and its
recipes (among them `setup-subject-failed` and `setup-subject-unchecked`),
the Settings foot line and the Report card's GitHub line;
`tests/fixtures/ui-census.json` went from 1326 rows to 1359 (two for the
GitHub line, 29 for the setup card and the foot line, two for the
critics' failure and unchecked lines; the changed could-not-send label
replaced its row), still 12 skipped. The harness bridge and the fallback
bridge start `setupSeen` at `SETUP_VERSION`, so a fresh page opens no
setup card. **The overlap check** reads 126 states (119 before), seven
new, each the setup card read as a card: `setup-card`,
`setup-card-ready`, `setup-card-unsupported`,
`setup-card-pack-installing`, `setup-card-subject-fetching`,
`setup-card-failed` and `setup-card-tallest`. **The session's readings**
(the harness page in the Browser pane, the development Mac): at
`48bacf0`, the census 1347 checked, 12 skipped, missing [] (1314 and 12
at `075df5c`); "126 states read at WxH, 0 skipped: 0 overlaps, 0
covered, 0 cut off, 0 sideways" at 1100×680, 1440×900 and 1920×1080,
each on a fresh page; `__forgeBestClipsCheck()` ok;
`__forgeTileFileCheck()` ok, 77 checked; `__forgeLookCheck()` ok, 15 of
15; `__forgeCaptionLooksCheck()` ok; `__forgeFoldoutCheck()` ok; no setup
card on a fresh page. At `81aab0a` the same figures, unchanged, as
expected (run B adds no on-screen line). Looked at by the session at
1100×680: `setup-card`, `setup-card-tallest` and `report-card-tallest`
(§3.1's notes of that date). Not read: the development app, an installed
app, the Surface.

**2026-12-09 (the nine, `8614c95..9e3d294`, then the session's `25ca045`;
`docs/BETA.md`'s top block of that date): the Shelf, the drawers, the
harness checks.** On the owner's "ill go with your recommendation" (items 4
to 7 of `docs/PRODUCT.md` §7, among the nine); the session's design and its
agents'. **The order**: `src/renderer/src/components/shelf/tools.ts` now
holds `SHELF_REGISTRY`, every tool in the sketch's order but Narration,
which moved from third to last (`3a2bea1`); the shown order is Upload, URL,
Library, Transcript, Director, Depth / Parallax, Beat sync / Cut to words,
Transitions, One photo, Grid split, Film strip, 3D props, Text, Colour
cards, Grade, Newspaper clipping, Card ring, Narration
(`tests/shelfRegistry.test.ts` holds it whole). **The hidden tile**
(`c8425bb`): `HIDDEN_TOOLS` = `['strip-flashes']`, and `SHELF_TOOLS` is the
registry less it, the ONE exported list that the home grid, the folded
strip, `shelfToolById` and the harness's census and overlap check read;
none of them changed to hide it. An open tool's id that is hidden makes
`shelfToolById` answer null, and the Shelf falls back to the home grid
(`tests/renderer/shelfRender.test.ts`); `shelfTool` is store state, never
saved. Strip flashes keeps its registry place after Grid split, its panel,
`buildStrips` and `shared/automation/strips.ts`. So the grid is 18 tiles
and the folded strip 19 (Home and 18), still two rows of ten, so the
strip's height (`tests/windowStrips.test.ts` `SHELF_STRIP`, 73 px at most)
is unchanged. **The folded strip's tip for a "soon" tile**
(`bf34748`): `StripTile` takes `title={tool.soon ? tool.hint : tool.label}`,
so Narration's strip tile carries the home tile's "Coming soon: give a
topic; the edit is written and assembled for you"; its aria-label is still
the name. **3D props** (`b1f1640`): the On/Off button and its gate are gone
from `tools/Props3d.tsx`, with the store's `propsEnabled` and
`setPropsEnabled`, which nothing saved. **The Built in row** (`0076064`):
`Library.tsx`, on the Transitions drawer only, draws the heading `Built in`
and a two-column grid of `BuiltInTransitionTile` buttons at the top of the
scroller, before the packs and the library's tiles, with or without a
catalogue; the list is `TRANSITIONS` (`src/shared/transitions/registry.ts`)
through `src/shared/transitions/builtIn.ts`, the table the Trimmer's
Transition in starts from. A click applies the tile to the selected clip
(`setTransition` with no length); a drag uses the drop path the library's
transitions use. **The census** (`tests/fixtures/ui-census.json`) went from
1357 rows to 1351, still 12 skipped: 21 Strip flashes rows, the props'
`Off` and `On` and Narration's old tip out; Narration's new tip, 11 rows of
the Built in row (the heading, the eight names, the tile title, the
library line), the two Add music lines, the two font lines, Beat sync's
depth line and Grid split's line in; labels changed in place for the
Director's placeholder, the setup line, the Depth / Parallax line, the
Props rows now needing nothing, and the strip's Narration tip. The recipe
`props-on` went; `add-music-held` and `add-music-no-track` build the
timelines their lines describe. `25ca045`: the empty-project count leaves
the home grid out for a recipe that opens a tool (`SHELF_GRID`,
`SHELF_FOLDED`, `shelfIsFolded`), because the grid's Narration tile and the
strip's carry the same tip; `tests/renderer/censusHomes.test.ts`. **The
overlap check** reads 127 states: `tool-strip-flashes` gone,
`beat-sync-music-held` and `beat-sync-music-no-track` new. **The session's
readings** (the harness page in the Browser pane, the development Mac): at
`25ca045`, the census 1339 checked, 12 skipped, missing [] (1345 at
`aeaff11`); "127 states read at 1100×680, 0 skipped: 0 overlaps, 0 covered,
0 cut off, 0 sideways", the same at 1440×900 and 1920×1080, each on a fresh
page; BestClips ok, TileFile ok with 77 checked, Look ok, 15 of 15,
CaptionLooks and Foldout ok. Looked at by the session at 1100×680: the home
grid (18 tiles, Narration last with "soon", no Strip flashes), the
Transitions drawer (BUILT IN, the eight tiles in two columns, then under
the packs "More transitions come with the asset library." and a "Looked
in" line), 3D props, Beat sync with the song held and with no audio track,
Grid split, the Director's Call to action and OUTPUT with the looks open.
Not read: the development app, an installed app, the Surface.

---

## 7. Questions for the user — answered 2026-10-02

1. **Width — the §2 reading.** The Shelf + Output together take about 35–40 % of what the two
   side panels take today (≈ 240 px on a 1400 px window); the preview gains about 40 %.
2. **Frame — the §2 diagram.** The left column runs full height; the timeline sits under the
   preview only.
3. **Voice change — keep the six presets**; "coming soon" marks only a new effect.
4. **Square 1:1 — kept**, as the third, smaller option on the canvas switch.
5. **Accent and base — "remove the orange and make the background light cream like texture."**
   A light theme on cream with a faint texture; the 3dit blue is the accent; video clips re-hued.
   Step 3 carries it.
6. **Library — opens on Stickers for now.** Later, its families become their own tiles or
   sections: stickers, transitions, effects, cards, 3D props (the user's list) — order (2) or (3),
   to be drawn.
7. **Source picker — the "Uses:" line plus Choose-from-media for One photo and Grid split** is
   order (1); music placement and several photos are order (2).
8. **Burned-in captions stay in OUTPUT**, separate from Narration's grid.

Unasked and taken as the plan's recommendation: the paper, ring, text and colour-card editors
live in the dock only (one home); the Python helper is "AI helper" on screen; the tone curve
stays in the Curve tray's Colour tab; the orientation chip goes on the canvas bar; download
progress shows under EXPORT for now; title templates stay in Library with a link from Text;
asset packs stay inside Library; transport and tool strip unchanged.

---

## 8. UI Round 1 (2026-12-23/24): the record

Built after the fourteen steps, for `0.1.0-beta.2`, and **not released**:
releasing it needs the owner's word. Five builds, `072cf64`, `34a8318`,
`bcbf566`, `1a5407a`, `16eaaf8`, then two small commits, `8cf334b` (the CI
file's wording) and `0d38951` (the overlap check). Builds 1 and 2 were
pushed one by one. The rest were pushed together after one full check, as
the owner asked ("can you do one run after all the rounds if thats easy?").
CI for that push (run 51478176680) is green on Windows and on the Mac at the
first attempt, and the Windows job is green a second time too (8.7 says why
it was run again).

**The owner's list** (2026-12-23), before the update:

- Newspaper clipping: a preview of each paper, to select one; the add button
  works as before.
- Card ring: the same preview, one design now, more later.
- 3D props: the tile is not needed "because just for the toggle".
- Grade: they asked where it should go. What was proposed and built: it
  stays, is called Looks, and shows the looks.
- Colour cards: "20 or 30 in all shades", and the mixed shades commonly used
  as backgrounds.
- Text: cards with the effects, to see before choosing.
- On the way, props of the app's own: "all the trending ones", then more,
  with a Tech group. They asked for company logos too; none is in the app,
  because those are other companies' marks. The product names are trigger
  words instead ("Claude" or "ChatGPT" spoken brings the robot).

**UI Round 2** (Settings, and a Notepad for the whole app beside the settings
toggle) waited for the owner's picture. It came on 2026-12-25: §9.

### 8.1 Build 1: the card grid, Text, the flat colours (`072cf64`)

**One model for all five tiles.** A click on a card chooses it and does
nothing else. The tile's one button adds the chosen card at the playhead. A
double-click on a card, or Enter on it, adds it at once. The first card is
what the button always made and is chosen when the tile opens, so the old
press makes the old clip. A click never changes a clip already on the
timeline: the Trimmer does that. The choice is the panel's own state: not
saved, not undone, and back to the first card when the tile is left. Cards
cannot be dragged to the timeline.

| file | what it is |
|---|---|
| `components/ui/CardGrid.tsx` | the grid, no store in it: one radio group, one Tab stop; three card shapes, `wide`, `picture`, `swatch` |
| `components/ui/CardCanvas.tsx` | a card's drawn picture, made once seen and again when its box or its key changes |
| `components/shelf/CardPanel.tsx` | the button, the hint, the grid, the foot line; reads the track and the playhead at the press; ignores a press while an add is running |
| `components/shelf/panels.tsx` | the five tiles' cards and what each adds |

**The keys.** The arrows, Home and End choose only when the keyboard brought
the focus; after a mouse click they stay the playhead's. Space is never
taken.

**Text**: Plain, then the 42 text styles, each drawn by the painter that
draws the clip, with the words that will land
(`shared/render/textCards.ts`). **Colour cards**: 30 flat colours, six to a
row, Black first (`shared/render/cardColours.ts`). One add is one Undo step.
Measured: 9,829 tests; census 1,415 rows, 15 skipped, 0 missing; 157 overlap
states, clean at three sizes. CI run 51381047697, green on both machines.

### 8.2 Build 2: mixed shades (`34a8318`)

A colour card can run from its own colour to a second, through a middle one
if wanted. Twelve ready mixes stand under the heading **Mixed shades**. The
project file gains one optional field, `SolidSpec.gradient { to, via?, angle }`,
absent on a flat card; `SCHEMA_VERSION` is still 1. One checking door,
`shared/render/cardColour.ts`, is asked by the project reader, by main and
by the drawing. The picture is now exactly the size the edit records: it was
a third too large, and the preview of a mix never reached its last colour.
The Trimmer's block is in §3.18's note.
Measured in real Electron 44.12.1: the colours of the four directions, wide
and tall; a hostile colour or gradient opens as a plain card; the preview
and main's picture agree. 9,898 tests; census 1,428 rows; 158 overlap
states, clean. CI run 51410426885, green on both, the Mac at attempt 3
because GitHub had no Mac runner twice.

### 8.3 Build 3: Newspaper clipping, Card ring, Looks (`bcbf566`)

- **Newspaper clipping**: the four papers, each the corner of a real page by
  the clip's own painter.
- **Card ring**: one card, a sketch by plain arithmetic
  (`shared/render/carouselSketch.ts`): no second WebGL context, and none of
  the person's photos. The source line stays on top.
- **Looks**, which was Grade: **No look** first, the empty layer the button
  always made, then the seven looks, each a small drawn scene in that look
  at the strength it lands at. That strength has one name, `LOOK_STRENGTH`
  (0.8, `shared/render/looks.ts`), read by the tile, the Trimmer and the
  right-click menu. A look with no file has no card. When none has one the
  tile says so, but only once main has answered (`looksAnswered`): before
  that an empty list is no news.

The old one-button panel, `OneClick`, is deleted. 9,973 tests.

### 8.4 Build 4: the two tiles leave (`1a5407a`)

What each held moved first, then the tiles were hidden. Where everything
went is in the notes of §3.2, §3.6, §3.10, §3.11, §3.13 and §3.14 and in
Decision 5. The props block is drawn with an empty library too, so an old
project's props can still be cleared. 10,014 tests.

### 8.5 Build 5: 78 props of the app's own (`16eaaf8`)

*(2026-12-26: sixty more, 138 in all, and six more headings after these seven;
eight of the sixty are under Creator. `docs/ASSETS.md`.)*

- **They ship inside the app**: `assets/app_props`, 78 PNGs of 768 px with
  transparency, about 5 MB. The list is `APP_PROP_FILES`
  (`shared/assets/catalog.ts`). It only grows: a project holds a prop by its
  path, so a shipped name is never removed or renamed.
- **The Props drawer** shows them under Hype 9, Reactions 12, Money 10,
  Ideas 8, Tech 23, Creator 10, Celebrations 6. A heading is not a control:
  nothing folds. With something typed there is one grid and no heading, and
  a group's name is a search word. An empty Props drawer now means a damaged
  copy of the app: it says so and offers nothing to get.
- **The words**: 79 names, 694 trigger words (`shared/automation/keywords.ts`).
  No word, in any form the matcher makes of it, belongs to two props.
- **How often, where, how long**: "N a minute" is one even gap on the
  timeline. A prop lands at 0.4 in the upper right, not over the speaker. It
  is cut at the end of the video, or left out when less than half a second
  of it would show, so placing props never makes the video longer.
- **By file, never by name**: a person's own photo called "heart" is no
  longer placed as the prop, and their missing `heart.png` is no longer
  looked for among the app's props when a project opens.
- **The package button** on a drawer with the list under its pictures (Props,
  Graphics) brings an open list that is out of sight into view before it
  ever closes it. "In view" is an `IntersectionObserver` with 24 px held off
  the foot. That was 40 at first, but the list with its heading alone is
  about 37 to 41 px tall.

The catalogue's format is 4 (`CATALOG_VERSION`). In the whole round: no new
IPC channel, preload method, host, request, dependency or log line.

### 8.6 What was found by looking, and how each was closed

**(a) A double-click is two clicks, and the second lands on whatever is there
by then.** A press that adds, removes or renames a control moves the ones
near it. Every one of these was in the app or on its way in:

| where | the second click fell on | build |
|---|---|---|
| Trimmer, **One colour**, last in its block | **Put behind the subject**, which slid up under the pointer | 2 |
| the **+** button of a card tile | the same button: a second look over the first, stronger than its card | 3 |
| Library > Props, **Clear** | **Place props**, which took its place: the props came straight back | 4 |
| One photo and Beat sync, the right end of the build button | **Stop**, which comes in there: the build ended at once | 4 |
| One photo and Beat sync, **Clear** | the build button, which came back under it | 4 |
| any of those Clears, with a placed clip selected | anything: the Trimmer dock closes, the panel grows and slides; a slider, or a pack's **Get**, which starts a download | 4 |
| Library, the package button | the same button: it shut the list the first click had brought | 5 |
| a pack's **Get** | **Cancel**, which takes its place: the download was undone | 5 |
| Trimmer scrolled to its end, **One colour** | a slider or a Looks button that came down from above: Saturate or Contrast went to 130 %, or the file box opened | 2026-12-26 |
| Trimmer scrolled to its end, a glow's arrow | a colour's well, whose picker opened | 2026-12-26 |

One layout rule and two guards close them.

**The rule: nothing moves under the pointer.** A press may not change what
is drawn above the pressed control. So the mix button is first in its block;
**Clear** in the props row keeps its place, unseen, when there is nothing to
clear; and the props block keeps the height it was pressed at until the
pointer leaves it.

It has a second half (2026-12-26): in a panel scrolled to its end, rows that
go away BELOW a control move that control down too, because the browser
fills the room from above. Those two rows of the table use guard 2. And never
refuse the second click on a colour well: a double-click's second press shuts
its picker, and the second click opens it again, so refused it stays shut.

**Guard 1: the control ignores a click whose `detail` is 2 or more.** The
browser counts the clicks of a burst in `event.detail`: 1, 2, 3. A key press
has 0, so the keyboard always works. It is written in two forms:

- on one button, in its own `onClick`: the card tiles' button
  (`CardPanel.tsx`), the mix button (`Inspector.tsx`), the package button
  (`Library.tsx`), and every button of a pack's row (`once()` in
  `PackList.tsx`);
- on a row of buttons, as `onClickCapture` with `stopPropagation()`, so no
  button inside hears it: `Props3d.tsx`, `OnePhoto.tsx`, `BeatSync.tsx`.

**Guard 2: `onePress()` in `components/tools/shared.ts`**, for a press that
can slide the whole panel, where the second click falls outside the row and
guard 1 cannot see it. The three rows above call it on a click whose
`detail` is 1. It puts capture listeners for `mousedown` and `click` on the
window. Each later press of that burst (`detail` over 1) is cancelled and
stopped before anything on the page hears it, wherever it lands. The next
first press, or a key press, takes the listeners off and goes through as
normal. `mousedown` is there because a slider moves on that and not on the
click. It is on the window and not in an effect, because the panel may be
gone by the second click.

In that last case the panel still slides; only the rest of the double-click
is made harmless. A slower second press, a new burst, acts on what is there.

**For a new button**: if its press puts another control where it stands, or
moves what is above it, keep it still or give it guard 1; if it can close
the dock, add guard 2. The tests to copy are
`tests/renderer/beatSyncButtons.test.tsx`, `onePhotoButtons.test.tsx`,
`packRowBurst.test.tsx` and `libraryPlaceProps.test.tsx`.

**(b) The blank window (Build 5).** Before the commit the session opened the
harness page and it was empty. The console said "Cannot access
'PLAIN_FILE_NOT_LOCAL' before initialization". Typecheck was clean, 10,165
tests were green, and two reviews and two fix runs had not seen it.

- **The cause: five files that import each other in a ring.** Build 5 made
  `assetPath.ts` import `isLocalAbsolutePath` from `localPath.ts`.
  `localPath.ts` took one sentence from `errorText.ts`; `errorText.ts`
  imports `sidecar/helperPython.ts`, and that imports `assetPath.ts`.
  `logText.ts` was already in a ring with `errorText.ts`, which makes five.
  The page reads `errorText.ts` first. While that file was still half read,
  `localPath.ts` used its sentence as it loaded, and the sentence was not
  set yet.
- **Why no test saw it.** Under vitest the same read gives `undefined` and
  no error, and only when `errorText.ts` is the first file read. A test that
  starts from another file of the ring enters it at a harmless place.
- **The fix.** `src/shared/localPath.ts` imports nothing. It owns the
  sentence (`NOT_A_LOCAL_FILE`), and `errorText.ts` takes it from there
  (`PLAIN_FILE_NOT_LOCAL`). The words did not change.
- **The guard, `tests/importRings.test.ts`.** No new ring of files that
  import each other at load, anywhere under `src`; `localPath.ts` has no
  import; and the fault as it showed: each file of the ring read first, then
  the sentence. Two old rings are allowed by name (`errorText` with
  `logText`; `reframe/keys`, `reframe/path` and `render/crop`): they use
  their imports only inside functions. If the test names a new ring, move
  what is shared into a file that imports nothing, or write `import type`
  when only types cross.
- **The lesson: look at the running app before every commit**, not only
  before the push. A green suite does not show a page that cannot start.

**(c) The overlap check and the busy badge (`0d38951`).** The first full run
at 1440x900 said "2 sideways, in library-props-waits": the busy badge on
Beat sync and One photo in the folded strip, 11 px of content in a 9 px box.
The badge is a box the size of its spinner, and the spinner turns in place;
a 9 px square at an angle reads up to 12.7 px wide. The same badge read 9,
then 11, 130 ms later. So it was the measurement and not the layout: the
drawn arc is a circle and never leaves the dot. `[data-busy-badge]` is now
in `OVERHANG_BY_DESIGN` (`harness/overlapCheck.ts`) with that reason. It
excuses that element's sideways reading and nothing else. Nothing in the app
changed.

**(d) The owner's export: a prop with Shake had a square behind it
(`4e8de35`).** Found by the owner trying the round in the development app, not
by a test and not by the session's look: the probe of Build 5 exported a prop
with nothing on it, and that was always right. With Shake, a camera move or
zoom keyframes the export showed the colour hidden under a palette picture's
clear part; the preview, which draws the file itself, showed nothing wrong.
The cause, the fix and the numbers are `docs/EFFECTS.md` §71.

- **The rule for a new picture the app ships:** try it in an export with a
  move on it, not only placed. And a picture that looks right in the preview
  says nothing about the export: the preview draws the file, ffmpeg converts
  it.
- **The guard:** `tests/integration/palettePng.int.test.ts` exports a palette
  picture and its RGBA twin through every setting a still can carry, and
  `tests/stillFacts.test.ts` holds that every picture in `assets/app_props`
  is read as a palette with clear parts.

### 8.7 The final numbers (2026-12-24)

- Sixteen tool tiles on the grid.
- The census: 1,449 rows checked, 15 skipped, 0 missing, at 1440x900,
  1100x680 and 1920x1080, each on a fresh page.
- The overlap check: 166 states, 0 skipped, nothing found, at the same three
  sizes.
- The suite: 10,174 tests pass, 70 skipped, 637 files; typecheck clean.
- Planted bugs, the session's own, all caught by the end: 39 in Build 4 (and
  four more for Beat sync's row), 94 in Build 5. Build 5's first run missed
  two, real gaps, and two tests were added for them.
- The built app in real Electron 44.12.1, on an empty library, with no
  network: the window starts with no page error; the scan finds 78 props in
  the app's own folder; the pictures load; the package button brings the
  list, then shuts it; "subscribe", spoken at 5.2 s of a six-second talk,
  brings the bell to the upper right, cut at the video's end; the export is
  6.0 s long and shows it; the five card tiles open with 43, 42, 8, 4 and 1
  cards.

- CI for the last push (`0d38951`, run 51478176680): Windows and `macos-15`
  green at the first attempt, with the usual annotations and no new one (19
  on Windows, 16 on the Mac). One reading on Windows was high: the first open
  of a project with 60 cards took 3,559 ms (610 and 642 ms in Builds 1 and
  2's runs; 473 ms on the Mac, same code). The drawing code on that path did
  not change in Builds 3 to 5, so the Windows job was run once more: green,
  and 890 ms. It was the runner's load. A reading that far out is worth one
  more run before it is believed either way.
- After the palette PNG fix of 8.6 (d) (`4e8de35`, 2026-12-24): the full
  suite is 10,299 tests passed, 70 skipped, 646 files; CI run 51519127626 is
  green on Windows and `macos-15` at the first attempt, with the usual
  annotations (19 and 16). The window itself did not change, so the census
  and the overlap check were not run again; the harness page was opened and
  starts.

**Not tried:** the installed app; Windows by hand; a project carried between
an installed app and a checkout by hand; dragging a prop from the drawer to
the timeline in real Electron; touch. The owner has not tried any of the
round yet.

---

### 8.8 Coloured words, glows and shadows (2026-12-26, `c30248e..f96e62b`)

The owner's go: "yes go ahead with the coloured word, shadow and glow". Three
builds in three copies, each attacked and mended, then joined.

- **The words' buttons** (`components/WordColours.tsx`) stand in a box 46 px
  high whatever the words: a press there hands over the words typed on the
  picture, and a taller box would have moved every button under the pointer.
  On a word filled with the picture below, the buttons and Glow are dimmed and
  not taken away, for the same reason.
- **No shadow / Shadow / Glow** (`components/ShadowPanel.tsx`) is a row right
  under Rotate, its sliders below it only when one is on. A full-size colour
  card has no row, unless it already has a look.
- **A clip dragged past a taken track** (`2bc85b4`), found by making the
  reference reel in the built app: the drag was heard on the clip itself, and a
  clip that changes track is drawn anew in its new row. So footage dragged from
  V1 past a card on V2 to an empty V3 stopped on V2 behind the card, and its
  release was lost, which left the undo step open. A held clip or edge is heard
  on the window now (`followPointer`, `src/renderer/src/drag.ts`). For a new
  drag: listen on the window, not on what was pressed.
- **The preview's masks**: a mask, a wipe and a depth photo now lie on the clip's
  window on screen as in the file, their handles too (`docs/EFFECTS.md` §80).

13,005 tests, 150 of them skipped; census 1,707 rows, 15 skipped, 0 missing; 206 overlap
states, clean at 1100x680 and 1440x900. At 911x430, far under any window 3dit opens in,
205 are clean and one could not be read: in Library > Props on a fresh start the pack list
is 20 px taller than its drawer, as it was before this work. The reference reel was made by hand in the built app with real clicks and a real
drag (`tests/output/_session-keep/looks3/probe/probe-looks.cjs`, not in the repository),
saved, opened, exported, and the file laid over the canvas's own pixels: a picture of the
window itself goes through the screen's colours and cannot be compared.

### 8.9 Narration: My words, my photos (2026-12-27, `19d439e..d98daab`)

`components/tools/Narration.tsx` (the page), `PosterRow.tsx` (a line's row), `PosterFace.tsx` (a
small poster), `src/renderer/src/posters.ts` (the store's half) and `posterCanvas.ts`. What a
person sees is in `WHERE-THINGS-ARE.md`. For whoever changes it:

- **What the page asks in a selector must be the same object while nothing changed**, and two
  askers with different settings must not share one kept answer. It took the window down twice,
  and only driving the page showed it; every test was green.
- The box takes the letters itself: without the focus on opening, an S cut the clip under the
  playhead.
- What is typed is written into the project after 400 ms of rest, one undo step a visit;
  `settlePosters` writes it at once and save, autosave, Undo and leaving the tile call it.
- An Undo while posters are printed takes back the press that began it, and nothing before.
- The preview ends at the video's frame now; only the selected clip is seen past it, so that it
  can be taken hold of. The chip at the canvas buttons counts only the person's own photos.
- Upload does not show what was made for the posters (`madeForPosters`): ten posters were sixty
  tiles. A piece that is used for anything else is shown, and so is a prop put into a folder. The
  red "missing" bar still counts them all (`missingFiles`, `edit/print.ts`), because the export
  is refused over a poster's missing piece too; its tooltip names the files.
- **A poster goes where its ground goes** (`shared/posters/follow.ts`). An edit that closes or
  opens a gap along one track (a speed, Ripple delete, Close gap, a transition, a crossfade) goes
  through `push` in the store, and a new one must too: a talk sped up on V1 took every ground
  along and left the words where they were. What a hand moves stays where the hand put it, so the
  store's `update` does not do this by itself. Posters that stand one after the other are a row, on
  the track most of their grounds are on; one whose ground is on another track, or gone, goes as
  that track goes where it stands. Ripple delete of a ground alone closes nothing: its words still
  stand there. A gap that closes nothing makes no undo step, and one line says why.
- Two clips joined by a transition, a crossfade or a poster's ground are pushed as one
  (`shared/edit/joined.ts`), in every edit and not only with posters.
- A clip of a poster that goes, by any press, takes with it what was made for it alone
  (`sweepPosters`, in the store's `update`).
- A pasted clip whose track has gone since the copy lands on another of the kind, between the
  clips it was copied with, or on one made for it. It was lost before: in the project's length and
  nowhere to be seen. The clips of one poster that were copied together land as one thing.
- `tests/renderer/postersWalk.test.ts` presses at random through posters, sounds and a talk, the
  same presses every time, and asks after each what a person would: every sound with its prop, no
  two on one another, nothing back that was deleted, nothing shorter than a frame. It found what
  no single test had. A change to posters or props' sounds runs it first.
- The switch **Prop sounds** is in Library > Props and not beside Graphic sounds: who has just
  heard a prop looks where they pressed.

**Match photos and Timing** (2026-12-27, later). `components/tools/PosterTiming.tsx`, the store's
half in `src/renderer/src/posterTimes.ts`, the rest in `src/shared/posters/`: `clock.ts` (what
sets the times), `songTimes.ts`, `voiceTimes.ts`, `sounds.ts` (which clip is the song, which the
voice), `songEnd.ts`, `songAgain.ts`, `songWhole.ts`, `ask.ts` (what the model is asked).

- **The person's sound is the clock and is never moved for a poster.** Only its end is the app's:
  a song somebody has called one ends with the posters, or is played again until they end.
- **A song's own length is read through `songsWhole`**, never off its clip: the posters may have
  ended it (`Clip.postersEnd`, what it had; its `rest` are pieces that wait for Clear and are on no
  timeline).
- **The other times of a song are ordinary clips** on its track with the rule `posters.song`
  (`isAgain`). They belong to the song: `withItsSong`, in the store's `update`, moves, mutes, turns
  and deletes them with it, and the next Build lays them again. Whoever goes through a project's
  sounds asks first whether they mean the person's or the app's.
- **A song cut in two with S is one song** (`goesOn`), for the place it begins again and for a
  Build that moves things: its halves went apart by length, and there was a hole in it.
- A model's answer is on a line only while the line still says what was asked about.
- In the page's own checks the two faces of a song that is too short are states of their own
  (`narration-song-short`, `narration-song-once`).

**My video, and a video on a poster** (2026-12-28, `b31b0cd..4c28f57`). `components/tools/MyVideo.tsx`
(the page), `TalkRow.tsx` (a line's row), `VideoFrame.tsx`; the store's half in
`src/renderer/src/talk.ts`; the rest in `src/shared/posters/`: `heard.ts` and `spoken.ts` (from words
to lines), `gets.ts` (what a line gets), `talk.ts` (where it stands), `talkFill.ts` (what is on it),
`talkFollow.ts`. For whoever changes it:

- **There are two lists of posters in one project**, `Project.posters` (typed) and `Project.talk`.
  The engine is one: it reads the first through `typedView` and writes through `fromTypedView`, the
  second through `talkView` and `fromTalkView`. Both pages share one set of made pictures, and what a
  page asks of it is named by that page.
- **What a line gets and whether it can be made are two things.** A label without room says so on
  its row and comes back by itself when the frame has room again. What 3dit chose by itself gives
  way; what the person chose never does (`byItself`, `givesWay`).
- **What 3dit may show by itself is asked of `surelySaid` and `mayShow`** (`gets.ts`), and null means
  nothing. A line that gets nothing for its words alone is `held`; checked, it gets what the rule
  would have given it (`letBack`), never more than one line in three.
- **The words of a talk are divided into caption cards in one place**, `captionsTold`
  (`captions/timeline.ts`), which the window, the drawn export and the burned-in one all read, with
  `underTheChin` (`captions/chin.ts`) for the place. A new caption route asks both and passes on
  `oneRow`. `timeline.ts` never imports `chin.ts`: that is a ring.
- A poster is taken for moved by hand by its own clips, also where the next one lies over its end.
- An edit that pushes a track settles the talk's posters first (`talkStays`, then `postersFollow`).
- The designs are filled in two rounds: first the lines that need nobody's face, then from the top
  to the first line whose picture nobody has looked at. The first five are there after a second or
  two, and none that was shown changes afterwards.
- Poster, Label and Nothing keep a row's place and height; a line given something inside an open
  fold stays there until the fold is shut. Video players are mounted only while they are on screen.
- **A state of the page's own checks that is opened by a card has rows on that card's tile only.**
- After a change to posters run `postersWalk`, `talkWalk` and `myVideoWhole`; after one to when a
  poster or a label stands, `tests/talkRest.test.ts` too.

**Cut the long pauses** (2026-12-28, `364b7e1..10b1f15`, the owner: "yes go ahead with the pauses
button after this"). One line between the video and the Look, `Pauses` in `MyVideo.tsx`: how many there
are, how much shorter the video is without them, and **Cut them**. It is there once the lines are, and
gone when there are none left. The sound is read once a file (`levels.ts` in main and in shared); where
the pauses are on the timeline is `pausesOf`, the project without them `withoutPauses`
(`src/shared/posters/pauses.ts`), and the press is `cutPauses` in `talk.ts`. For whoever changes it:

- **Never a word.** What is not surely the room ends a pause (`docs/EFFECTS.md` §88).
- It cuts the talk, its lifted sound and every other recording of the same moment in one step, and
  closes the holes on every track at once. So `push` takes a third argument, the project with the
  posters moved as well: without it `postersFollow` puts typed posters back over other words.
- A song that began under the talk is not cut and ends with the picture; one that begins behind the talk
  goes with what follows. Nothing is heard over black that was not before, but for a locked track, and
  then the foot of the page says so.
- **Whoever reads the talk's words passes `project.talk?.pauses` to `wordsHeard`**, or a word beside a
  cut pause is missing.
- A poster somebody made longer by hand makes room for what comes nearer behind it, at every edit of
  the talk (`leavesRoom`); the random walks found it.

### 8.10 Beat sync with videos (2026-12-29, `5e5fae5..21a6b91`)

The owner: videos cut to the music as photos are. Two films of 45 s by the new rules came first ("i liked that
build perfect"), then the truer beat (`docs/EFFECTS.md` §89), then this. Where it is: the Beat sync tile
(`BeatSync.tsx`, `ReelItems.tsx`), the **Moment** bar in the Trimmer (`MomentStrip.tsx`), `docs/WHERE-THINGS-ARE.md`
for both. What it asks of the export and the preview: `docs/EFFECTS.md` §90. For whoever changes it:

- **Three steps, each a pure file of its own.** `planPieces` (`beatCuts.ts`) divides the song and knows no file;
  `fillPieces` (`reelMoments.ts`) gives each piece a file and a moment and knows no clip; `videoReelClips`
  (`reel.ts`) makes the clips. A reel of photos only goes the old road (`planCuts`), and must stay what it was.
- **`Project.beatReel` is a choice and no edit**: written by `chooseForReel` without a step of undo, and an undo
  of something else leaves it (`withChoiceOf`). Only a press on its own tile puts a talk in (`pressed`).
- **What is asked of a video's file** (its own cuts, where its picture ends) is kept by `cutsKey` in the
  store's `videoCuts` while the app is open. Everybody reads it there; main is asked once.
- **The song can change while the videos are looked through**: it is read again after the wait (`songStill`). Only
  moved, the reel goes where it is now; anything else, and nothing is laid.
- **A silent piece is nobody's talk** (`isSilentPiece`): captions, My video and the props pass it by. Whoever reads
  the words of a track asks `spokenOnTrack`.
- **Mute them** mutes the clips the line counts and no other (`heardUnder`, `withUnderMuted`), one step of undo.
- A clip comes back after three others where there are so many (every file pays for coming too soon, the one on
  screen too: spared it, two long videos stood in pairs, AABBAABB); the last file closes the film; no reel is made of
  less than .7 s of video. The numbers were chosen on thousands of made-up reels: change one, count again.
- The eleven states are on the page of the app's own checks as `reel-*` (`reelStates.ts`).

## 9. UI Round 2 (2026-12-25/26): the record

Settings and the Notepad, from the owner's two sketches (`docs/SHEETS.md` 32 and
33), built for `0.1.0-beta.2` and **not released**. Four commits, `86e7910`,
`71c6e70`, `fa5cae5` and `e6084d3`, and one push, as the owner asked ("do all
the 4 steps in one run? because it has nothing to do the export or ffmpg its UI
so it will save time for every push").

**The owner's change on the way.** The first build had large cards, and a page
of its own with Back. After looking at it: "please can you make those cards
small ? and also make it, and when they press the button they should go little
small and show the card info down there it self ?" So the cards are small, a
press makes them one row, the page opens under them in the same window, and
there is no Back. Approved the same evening ("they good now").

### 9.1 The window (`86e7910`)

- `shared/settingsPages.ts` holds the six names; it imports nothing, and
  `tests/settingsPages.test.ts` holds every sentence in the app that says
  "Settings > …" to a page that is there.
- The window is as tall as what is in it, up to 560 px, 640 from 1280 px wide,
  inside a room of fixed height, so its top edge never moves.
- **Keys** (`ui/cardKeys.ts`): with a card open over the editor no key and no
  Edit menu command reaches the timeline. Backspace over the setup card or a
  report could delete a clip before. Of two cards the one on top answers Escape.
- `once(run)` (`tools/shared.ts`) wraps every press that moves what is under the
  pointer: a double-click is one press.
- A message that answers a press leaves after eight seconds; one that says
  something failed stays until its X (`Notices.tsx`).

### 9.2 Its pages (`71c6e70`, `e6084d3`)

Four choices on AI models, "What leaves this computer", the credits, "Files 3dit
made". What each says is in `WHERE-THINGS-ARE.md`; what each may touch, in
`SECURITY.md` §28.

### 9.3 The Notepad (`fa5cae5`)

- One for the whole app, in its own file, never in a project.
- The panel hangs from its button at the right, 460 x 480. In the Calendar the
  pressed day's reminders stand right under the month and the boxes after them:
  the other way round, the first reminder was out of sight at 1100x680.
- A due reminder is a card in the window, not the computer's own notification: a
  Mac asks leave for those, and whether an app signed as this one is may show
  one is not known before it is installed. Behind another program 3dit bounces
  or flashes, and says nothing of the words.
- Main asks the clock every fifteen seconds, never with one long timer:
  `setTimeout` takes no more than 24.8 days, and one of thirty fires at once.

### 9.4 Checked

- The census: 1,608 rows checked, 15 skipped, 0 missing, at 1440x900.
- The overlap check: all 194 states at 1100x680, nothing found and none skipped;
  the 33 states of Settings, the Notepad, the reminder card and the Report card
  also at 911x430, 1440x900 and 1920x1080, nothing found. At 911x430, far under
  the window's smallest usual size, 193 of the 194 are clean and one cannot be
  read: the Library's list of packs is 20 px taller than its drawer there, and
  scrolls. That one is UI Round 1's.
- The built app in real Electron 44.12.1 on this Mac: every card and page by the
  mouse; the keys and the Edit menu over a selected clip, which stayed as it
  was; a reminder set for the next minute came up in it; "In 10 minutes" and
  "Done" were in the file; shut and opened again, the note was there and the
  missed reminder came up; Clear took the one working file and left a download
  and a stranger's file beside it.
- The suite: 11,448 tests passed in three parts before the join was pushed, and
  the integration tests once more after the last change to them (951). Typecheck
  clean on both sides.
- CI for the push (`1356214`, run 51881457484): Windows and `macos-15` green at
  the first attempt.

**Not tried**: the installed app; Windows by hand (the date boxes, the flashing
taskbar button, a tall Telugu letter in the reminder box); a real Ollama cloud
model.

### 9.5 Settings > Telegram (2026-12-25/26: `d2b07aa`, `f9f942e`, `190296b`)

In the **development app only**, built for no release. There the Telegram card
loses its "later" and opens a page of its own, under the same row of cards; the
cards, the row and the window did not change. An installed app keeps "Not ready
yet." and asks Telegram nothing. What the page shows, and where each piece is:
`WHERE-THINGS-ARE.md`, Settings > Telegram. Where the key may stand:
`SECURITY.md` §29.

- **The key's box is the browser's own, not React's**: `SECURITY.md` §13, rule 22.
- **A press brings no state back.** Main pushes each change, so an older state
  cannot land over a newer one.
- **The page says to search for @BotFather and has no link to it.** Looked at in a
  browser on 2026-12-26: t.me/BotFather has one button, which opens Telegram's own
  app, and nothing where that app is not installed. The page's one link is
  web.telegram.org.
- A line that says why Connect failed, and Disconnect's question, scroll into view
  by themselves: in a low window they would be under its edge.

Looked at:

- The census: 1,694 rows, 1,679 checked, 15 skipped, 0 missing, at 1440x900. Every
  state of the page has a recipe (`harness/phoneStates.ts`).
- The overlap check: all 202 states at 1100x680, nothing found; the 30 of Settings,
  nine of them Telegram's, also at 911x430, 1440x900 and 1920x1080, nothing found.
- The built app in real Electron 44.12.1 on this Mac, with a pretend Telegram on
  this computer: a text that is no key, a refused key, BotFather's whole message,
  the digits, connected, reading, Disconnect. The key was in no HTML of the page.
- The suite, in a copy: 12,152 tests passed. Two failed in the crowded run and pass
  alone (`reframeJob.int`, which wants a bare Python, and Best clips' time limit for
  a talk of one hour). Typecheck clean on both sides.
- CI: red on `190296b` on both machines (run 225), in two of the phone's own
  tests and in nothing of the app: one read a settings folder all the tests share, one
  did not wait for a slow disk. Green on both with `dfd9c61` (run 226, 2026-12-26).

The owner connected a real bot and their own phone the same night, by the page's own
three steps. **Not tried**: Windows. The whole list is in `BETA.md`'s block of the
same date.

### 9.6 Settings in short words (2027-01-01)

The owner, after doing the same to the website: "in the app please dont tell about our whole making in the about people
dont need that and also cut donw the all flags in the app like in the setting section all the matter in the AI models,
logs, about, telegaram, all the 6 sections just one words kind of information and a contact card to hello 3dit mail".

- **The rule.** At rest a page shows a name, a value and a control. A sentence stands there only when something is wrong,
  in the question before something is deleted, or where something of the person's leaves the computer. What was taken
  from sight and is still useful is on the control's title.
- **Two words that open**, closed each time (`settings/Fold.tsx`): **Privacy** and **Licences**. Free licences ask to be
  named, so that list stays in the app; it says what and which licence, and no more.
- **The contact card** (`settings/ContactCard.tsx`) under the six cards, and on About.
- At rest About went from about 375 words to 11, Security from 469 to 45, Telegram from 234 to 48 (two in an installed app).
- Looked at in the built app in real Electron on this Mac, by the mouse: every page, both words that open, **Write** (the one
  mail link, once for a double-click, and by Enter), **Copy**, and six links the guard must refuse. The window's top edge did not move.
- `tests/renderer/settingsWindow.test.tsx` counts the census's rows against what each state of Settings draws, so a
  sentence put back is seen.
- The rest of the app has about 150 such notes (tiles, Trimmer, OUTPUT, EXPORT). They were listed the same day; the owner's
  word is to keep them for now and refine them in an update after beta.2.
