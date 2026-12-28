# The notebooks — 18 sheets, then 11 more, then 2

A transcription of the hand-drawn planning sheets, kept here so the plan
survives independently of any one conversation. The first notebook (sheets 1 to
18, September 2026) planned the editor that exists; the second (sheets 19 to 29,
drawn 2026-10-02 while looking at the running harness) plans the new layout and
the next tools. The second part begins at "The second notebook" below. The
third (sheets 30 and 31, drawn 2026-11-27 after try-out 3) is the URL section
as a clip maker and the panel beside the picture: "The clip maker's sketches"
at the end.

**This is a transcription, not the images.** For the first notebook the
drawings live only in the notebook and in the photographs; what follows is what
is written and drawn on each, close enough to work from. Where a phrase is the
author's own it is quoted. If one of those sheets needs to be looked at again —
a layout judgement, something ambiguous in a sketch — the photograph has to be
re-sent. The second notebook's photographs ARE kept, under
`docs/sheets/2026-10-02/`, one JPEG per sheet, so those can be opened; so are
the two of 2026-11-27, under `docs/sheets/2026-11-27/`, and the two of
2026-12-25, under `docs/sheets/2026-12-25/`.

Sheets are listed in the order they were photographed. Several carry their own
circled number in the notebook, which is given where it exists; some are
unnumbered. Status is against the working tree and is updated as things land.

---

## 1 — Sheet ⑩ · Reference style

> "when they uses ... so first we take split the preview side by side of the
> video and edit same. On the UI but in the backend we will send that wide for
> analyse so the depth analyse it Librosa and take also the music analyse it beat
> drop at the scene change and do the same for the user input media"

A reference video goes in; the app edits the user's footage the same way. The
preview splits side by side so the two can be compared. The backend analyses the
reference for depth, for music (beat, drop) and for scene changes, then applies
the same treatment.

Tools named in a box: **TransNetV2** (scene detection), **RVM** (Robust Video
Matting).

**Status — half built.** The split preview exists (source / split / out, with a
draggable divider). Beat analysis and depth analysis are real sidecar
capabilities. There is no reference-video ingest and no matching pipeline, and
neither TransNetV2 nor RVM is in the codebase.

---

## 2 — Sheet ⑪ · Paper animated

A frame containing a box labelled "Your Text" with loose vertical strokes around
it. Annotated:

> "Option II ⇒ Paper Animated (Reference: Paper Animated websites)"

**Status — not started.** Nothing in the code. The nearest thing is the text
style library, which has no paper or hand-drawn treatment among its looks. Worth
seeing the reference sites before building: "paper animated" covers several very
different looks.

---

## 3 — Sheet ⑨ · Library and search

A panel with tabs across the top: **Media | Library | Text | Auto**. Under
Library:

- Fonts, SFX, stickers, 3D props, memes, meme stickers, transitions
- A search box
- "Categories: Telugu, Hindi, trending …etc"
- A grid of nine tiles

Arrow to a note:

> "They both same but sticker has already done so it is nothing to user"

**Status — built, bar the font tiles.** Tabs and search were already there.
What this sheet asked for and did not have is now in:

**Meme stickers are a kind**, as `StickerMeta`'s second form. An emoji sticker
is one SVG named by codepoint; a meme sticker is a keyed video cut-out — colour
and matte, recombined with `alphamerge` — because H.264 4:2:0 cannot carry an
alpha channel. 636 of them ship, with sound. See `docs/STICKERS.md`.

**Categories exist**, and they are also the unit of download: ten packs, one per
category, so somebody editing Telugu content never fetches SpongeBob. The chip
row above the grid is built from what is INSTALLED rather than from the
manifest, appears only once there is more than one category to choose between,
and clears itself when you leave the Stickers tab.

The sheet's note — *"They both same but sticker has already done so it is
nothing to user"* — turned out to be the whole design. The keying, cropping,
loop decision and thumbnail all happen once when the pack is built; the user
drags a cut-out onto the timeline and has never been asked a question about any
of it.

**Still missing: the font tiles are inert.** Every other kind is draggable and
fonts have no handler.

*(2026-12-24, UI Round 1, `16eaaf8`: the **3D props** of this sheet's list are
in the app itself now, 138 pictures of its own in the Props drawer, under thirteen
headings, with nothing to download. Built for `0.1.0-beta.2`, not released.)*

---

## 4 — Sheet ⑦ · Narration video

A source bar across the top: **url | mp4 | mp3 | mp3/instrumental | Narration
video**. The narration panel:

- "Ask for the topic?" — a text field
- Duration: 1 min / 2 min / 3 min
- "Image? 1, 2, 3, 4"
- Music: a pool (track 1, track 2, track 3) plus upload

Then:

> "Backend LLM will create the narration and give the key word, searches to the
> related topic to the Pixel stock footage. and also LLM will tell which photo is
> first, 2nd, 3rd and edit direction."

**Status — not started.** It is a Shelf tile marked "soon" (sheet 28 is its
second draft). Its panel reads: "Topic and length in, narration and a cut out."
— and no longer calls it the one part that needs paid services, since its keys
will live in Settings like the rest. No script writer and no stock-footage API;
the voice provider exists (sheet 28).

---

## 5 — Sheet ⑥ · YouTube ingest

"Youtube Url / Upload mp4 bar" branching into **mp4** and **mp3**.

- mp3 → "Download mp3 and use Demucs to remove vocals" with options: vocals only
  / instrumental / beats only
- mp4 → "Download mp4 if youtube link is pasted, ask for the quality available":
  4K, 1080p, 720p, 480p
- "Download only mp3 of the link 'NO'. From youtube mp4 = Download, MP3 = 'YES'"
- Boxed at the bottom: **"Download using YT-DLP"**

**Status — built.** The line that used to be here —
"neither yt-dlp nor Demucs appears anywhere" — was wrong about Demucs for some
time: `audio.stems` has been wired end to end in the sidecar, with a mid/side
fallback in `src/main/stems.ts`. Planning from that sentence would have rebuilt
it. The download half is now real too: `src/shared/ingest/` (links, formats,
progress, range clipping — pure, tested), `src/main/ingest/` (yt-dlp fetched on
first use and checksum-verified, downloads as queue jobs with the same bar and
cancel as exports), the IPC, and the panel itself. Paste a link and press Get:
two clicks to a clip on the timeline, with the four choices this sheet draws —
video, audio, instrumental, vocal — as one row rather than as four tabs leading
to the same screen. "beats only" is the one option here not offered: beat
detection already exists as its own capability and belongs on a clip, not as a
download format. See `docs/INGEST.md`.

---

## 6 — Sheet ⑤ · Timeline

Four lanes — **V, V, A, A** — each with an eye toggle; the audio lanes drawn with
waveforms, one of them showing a marked region. Two notes:

> "Controlling music. slow fade on slow On starting/ending"
>
> "+ Adding music on top of each other"

**Status — small gaps.** Multitrack, waveforms and per-clip volume are built.
Ducking is real — music drops under speech via `sidechaincompress`. Layering
works, and adding a second sound now stacks onto another track rather than
queueing after the first.

**"Controlling music" is now two separate things, and both are wanted.**
Ducking is the automatic one. The other is a **drawn volume envelope** on the
clip — the Ableton shape: grab the line, drag a point, quiet it *here* because
you say so. That is built: `volume` keyframes, drawn on the clip in the
timeline, compiled to `volume=…:eval=frame` (measured, EFFECTS.md §1). It is
also what makes the app interesting to DJs, who drop a clip into a set and
reach for the line rather than a menu.

**The sheet's waveform lanes are now real on the timeline too.** They were only
ever in the trimmer, so the envelope above was aimed at something invisible.
Full height on a sound file, the lower half on a video clip — see
WHERE-THINGS-ARE.md for the mapping, which is the whole of the difficulty: the
clip shows a *window* of the file, and getting that wrong draws a perfectly
convincing picture of the wrong moment.

**Fades are built too**, as a third control alongside the envelope and
ducking: grips at the clip's top corners, `afade` at render, multiplied with
the envelope rather than replacing it. The curve is `qsin` rather than linear
and the reason is measured — EFFECTS.md §26, which also records why the filter
sits between `volume` and `adelay` and nowhere else.

**Crossfades are built.** They were written up here as blocked — *"overlap on
one track is a ripple-insert problem the timeline cannot express yet"* — and
that was simply wrong, stated without looking. `anchorTransition` has always
overlapped its two clips; the model expressed overlap all along. Worse, that
overlap was going out **3 dB hot**, because two clips sharing frames both
played at full: every video dissolve, since dissolves existed.

So the rule now is that overlap on a track *means* crossfade, derived at
render. `crossfadeAt` makes the overlap by sliding the incoming clip back —
never by lengthening the outgoing one, which would need source past its out
point and would cross-fade into silence on any clip trimmed to the end of its
file. EFFECTS.md §27 has the measurements, including why `acrossfade` is not
used.

**Loudness normalisation is built**, so that is closed too: every export
measured to a target in LUFS, `-14` by default on a new project and off on
anything saved before it existed. EFFECTS.md §28 has the measurements,
including the two things `loudnorm` does behind your back — it emits 192 kHz
whatever went in, and a bare `aresample` after it kills the render.

Sheet ⑤ is now fully built. What is left on this sheet is refinement rather
than absence: two-pass loudness if drawn-envelope material ever sounds
squashed, and crossfades at a cut you can drag rather than press.

---

## 7 — Sheet ④ · Section: "Auto"

A numbered list, boxed:

1. Beat Sync Reel + Add music — ticked, "100%"
2. Motion — "100%"
3. Depth Parallax
4. Transitions — "100%"
5. 3D Props
6. Film strip — "(I'm confused because you are working on)"
7. Build from photo — boxed
8. *(blank)*
9. *(blank)*

**Status — built.** All seven named are built, each as a rule that writes
ordinary visible clips. The film strip note can be struck: it is built, and has
been for a while — it lays several photos side by side as full-height panels and
pans the row as one.

Slots 8 and 9 are filled: split screen (sheet 16) and the **grid split** (sheet
18), one photograph diced into pieces that arrive on the beat.
**Silence-removal auto-cut** is the strongest remaining candidate for a tenth.

*(2026-12-23, UI Round 1, `1a5407a`: items 3 and 5 are no longer tiles of their
own. **Depth Parallax** is the checkbox in Beat sync, and One photo always does
it; **3D Props** is the "Place props on spoken words" block in the Library's
Props drawer, and still writes ordinary visible clips.)*

---

## 8 — Sheet ③ · Transition library

> "transition effects, card slide, 3D moment parallax. Library"

A panel of six tiles, each showing "Aa" with a different motion arc, plus a
seventh labelled **"custom draw"** containing an S-curve.

> "(where we can use the preset here)"

**Status — small gaps.** Larger than the sheet: 8 hand-written transitions plus
**412 derived from the catalog's mask images**, auto-tagged by what they do,
grouped into families with a tag filter. The custom curve editor exists but
drives motion paths and colour, not transition easing — wiring it to transitions
is a small job, not a new system.

---

## 9 — Sheet ② · Caption styles and fonts

"Captions Styles ▽ [On/Off]". Then "Fonts:" and a grid of tiles — "Aa", "The Aa",
"THE Aa". Below:

- "Choose: size, opacity, position R/L/T/B"
- "Smart: Custom 5 ▽ | Custom 10 | Custom 20" with "font +" / "font −" steppers
  and "+ more"
- "(Random every 5, plus customisable)"
- "Remove toggle"

**Status — small gaps.** On/off, 45 styles, 9 animations, font picker, size,
words per line, position, margin and both colours are built, and the spoken word
lights up and grows. Still missing: **opacity**, the **Smart sets** (rotate
between 5 / 10 / 20 styles), **random every N**, and the **font +/− stepper**.

---

## 10 — Unnumbered · "Tools missing"

1. multitrack
2. smooth scrolling
3. drag trimming
4. splitting
5. snapping
6. audio controls
7. text overlays
8. transitions
9. undo/redo

**Status — built, all nine.** Undo is transactional, so a pointer drag or a burst
of typing is one step. This sheet is closed.

---

## 11 — Unnumbered · "hard"

> "hard: transitions for a photo syncing with music/video, photo syncing with the
> music, beat. Object tracking for text."

**Status — half.** The beat half is done: beats are analysed by the sidecar and
the reel rule plans cuts against them, deliberately not on every beat. **Object
tracking is not started** — nothing in the code tracks anything across frames.
The hardest item on all seventeen sheets; its own project.

---

## 12 — Unnumbered · Clip before download

"Video / youtube url" field, a **duration** range bar with two handles, and a
play preview box. To the right:

> "clip download ⇒ Mp4 ⇒ quality / MP3 = Download / Vocal only = Download /
> Instruments = Download"

**Status — built.** Adds something sheet 5
does not: **clipping a range before the download**, which saves pulling an
hour-long video for eight seconds of it. It went into the args layer from the
start rather than being bolted on: `src/shared/ingest/section.ts` offers both
cuts, because they are genuinely different — *exact* re-encodes at the marks
and is slow on 4K; *fast* copies streams and lands early by up to a keyframe,
so it pads outward and the ends are placed precisely on the timeline instead.
The two marks are typed rather than dragged: the video's length is unknown
until it is fetched, so a slider has no scale to be drawn against — the first
attempt rescaled under the pointer and a seven-pixel drag added four minutes.
The preview box beside them is still to draw.

---

## 13 — Unnumbered · Smart caption placement

"Captions → placement":

- **(A) Options:** sliders — ↑ ↓ ← →
- **(B) Option:** Smart placement

> "How smart placement work? so we are doing depth and matting and find the
> object so the caption ... even subject gets for the caption placement. Dead
> space = 'yes' / 'no'"

Then "Smart caption =" with three grids drawn: **set 3**, **set 5**, **set 10 /
set = all**, with "+ = Add" and "− = Remove".

**Status — (B) built, thirds only** (2026-10-16, docs/CLIPS.md §5:
`11a07c2` … `a0837ea`). **Smart placement** is a switch in OUTPUT's caption
block: shot by shot, the captions take the third of the frame (top, middle or
bottom) the speaker's face is not in, the face counted down to the chin and
mouth, one position for the whole shot. It finds the subject from the face
track a reframe makes (Follow the subject; MediaPipe in the AI helper), not
from depth and matting as the sheet proposed, so it works on a reframed clip:
greyed with "needs the AI helper" when nothing on the machine can make a
track, and "reframe a clip first" when the helper can but no clip has one.
The preview puts each line where the export will, on either export route
(the plain burn or the painted styles). The grids are thirds only in v1:
"set 5" and "set 10 / set = all", with + and −, are later (CLIPS §16.6).
Text already burned into the footage is not avoided yet (CLIPS §5.3, after
Florence-2). (A) is as it was: Place (top / middle / bottom) and a Margin
give ↑ ↓; captions have no ← →; text cards drag freely.

---

## 14 — Unnumbered · Auto flip

> "By auto flip: when they uses / when the user has a landscape video we use it
> if ... Now we need to Add the Our biggest Assets ever LLM ⇒"

**Status — not started.** The mechanical half is built: changing aspect re-solves
every clip's reframe, there is a crop solver, and the rectangle can be dragged in
the preview. The deciding half is missing — nothing works out *where* the
interesting part of the frame is, so the crop is geometric rather than aware of
the subject. An LLM is one route; subject detection is cheaper and needs no
per-use cost.

---

## 15 — Sheet ① · The main layout

The full wireframe.

- Source bar: **YT URL / upload | Mp4 | mp3 | mp3/Instrumental | Narration video**
- Left column: tabs **Medi | Lib | Txt | Auto**, and a row **text | colour |
  grade**, then "+ media"
- A vertical **Tool Box** strip
- **Preview** in the centre, with **source | split | out** beneath it
- Timeline: **V / V / A / A** with eye and lock toggles, transport controls and a
  timecode
- Right column: **Aspect ratio** 9:16 / 16:9 / 1:1 · **Caption** on/off with a
  Styles dropdown · **transition** · **Export**
- Below that: **LUT — Graph** with a curve drawn in it
- Marginal note with an arrow: "Thick Border"

**Status — built, then replaced.** The app was this sheet, every region where
it was drawn, LUT graph included. Since 2026-10-03 the window is sheet 19's:
the source bar and the tabs became the Shelf's tiles, the right column went into
the Trimmer dock, the OUTPUT and EXPORT strips and the canvas bar, and the
graph is the Curve tray (`docs/WHERE-THINGS-ARE.md`).

---

## 16 — Sheet ⑩ · Split screen and reaction

"Split screen", under **Section: Auto**:

- **(A)** Split screen
- **(B)** Reaction (PiP) videos

> "when select this in the Preview it should split to P/top → different"
>
> "Users can drag top/bottom if they clips and we will blend with FFmpeg"

Two boxes drawn side by side, labelled "different" and "different".

**Status — built.** Stacked and side-by-side splits, any number of panels, each
filling its half rather than letterboxing. Written into the clip's ordinary
transform, so the result stays draggable. **Still open:** the drag-a-clip-into-a-
half drop targets — the split is applied from the Trimmer dock's Layout section,
not by dropping.

---

## 17 — Sheet ⑨ · Picture in picture

> "Add PiP or upload Image. so when added user can add the PiP in that shot and
> also it has all emphasising custom drag and drop like sticker and other
> options: brightness, opacity, sizes, rotation and also how it show appears on
> the templates. Some like wider neat edges so it won't look amateur. And when we
> add Pixels API we can also provide them as well for the PiP images"

Three small shapes drawn — a circle, a square, a rectangle.

**Status — built, minus the API.** Four shapes (same-as-video, square, circle,
tall), five positions, rounded and circular edges via the mask, and every control
listed — drag, brightness, opacity, size, rotation. **Still open:** the stock
image API, which needs a key.

---

## 18 — Sheet ① (the second one) · Custom grid per photo

> "Upon Selected Image: 1, 2, 3, ……N / On each photo We ask the User for Custom
> Grid where user can select his Pixels Sizes something like if user selects 2"

Two diagrams: a box split down the middle (R | L), and the same box split across
the middle (T / B). Then a 4×5 grid drawn out. Below:

> "So, Just like with 3, 4, 5, 6…N and Some options on Grid: square, Circle,
> …… if possible Waves. and also rotating options (as we already have
> Everyth… So, we good,"

**This is one photograph cut into N pieces, not N photographs laid in a grid.**
Worth stating, because the two are easy to confuse and only one of them is on
this sheet. (Laying several pictures out together is sheet 16, the split screen.)

**Status — built.** `shared/render/grid.ts` and `shared/automation/grid.ts`. A
piece count becomes rows and columns by factor pair, chosen so the cells come
out squarest for the canvas — so two pieces stack in a vertical frame and sit
side by side in a horizontal one, exactly as drawn, without either being an
option anyone has to pick. Square, circle and wave cells; a gutter; a scattered
tilt; six reveal orders; three landings. The pieces arrive one per beat, or on
an even cadence when there is no music. See docs/EFFECTS.md §17.

**One correction to the sheet.** "rotating options (as we already have
everything)" is half right. Flat rotation exists and now works properly — it was
cutting the corners off every turned clip in the app, which is fixed. But the
X-tilt / Y-spin / Z-roll in the reference recordings is a PERSPECTIVE warp, a
different operation. `perspective` is in the bundled ffmpeg, does a real quad
warp, and animates on `on` — measured, five frames, five distinct hashes — so it
is reachable in the single-pass graph. It is not built.

---

## Where the gaps cluster

**Getting media in.** The source bar is gone (its tabs are Shelf tiles since
2026-10-03), and of its two unfinished tabs one is built: the URL tile, with one
range clipped before the download (sheets 5 and 12). What is left is Narration —
the one tile still marked "soon" (sheets 4 and 28) — and, on the URL tile,
chapters, several ranges in one job, a transcript from the link (sheet 25) and
Best clips (sheet 27). Still the largest hole, and upstream of everything that
already works. (2026-11-25: Best clips is built on the build side, step 4 of
`docs/CLIPS.md`, sheet 27 below; its exit open, `docs/CLIPS.md` §7.8.)
(2026-11-27: the URL tile is becoming a clip maker, sheets 30 and 31,
`docs/CLIPS.md` §10a: five lanes, the first, the layout, built; the other
four each start on the author's word, an upload beside the link ("choose")
in lane 2.) (2026-11-28/29: lane 2 built, `docs/CLIPS.md` §10a; lanes 3 to 5
not started.) (2026-11-29: lane 3, captions, built, `docs/CLIPS.md` §10a.)
(2026-11-30: lane 4, music and transitions, built, `docs/CLIPS.md` §10a.)
(2026-12-01: lane 5, save as my recipe, held until after the beta, the
author's decision, `docs/CLIPS.md` §16.111.)

**Models not yet added.** Scene detection, matting, object tracking, and the
deciding half of auto-flip. The sidecar already hosts three models (speech,
beats, depth), so each is an addition rather than a new system — and none needs a
paid service.

**Caption behaviour, as opposed to caption looks.** Style rotation,
random-every-N, opacity. The looks are finished; how captions decide things for
themselves is not. *(Smart placement was here and is built, thirds only —
sheet 13, 2026-10-16.)* (2026-11-27: sheet 30's caption sets, Smart 2,
Smart 3 and Custom, are lane 3 of the clip maker section, `docs/CLIPS.md`
§10a; not built.) (2026-11-29: built in lane 3, `docs/CLIPS.md` §10a:
Smart 2 / Smart 3, caption looks in turn every 5 lines; random order and
another count not built, §10a lane 3 Left open 9, `docs/CLIPS.md`
§16.129.)

**Small finishing.** The inert font tiles. Transcript-to-text-card conversion.
*(Copy, paste, duplicate and multi-select on the timeline were here and are
built — the clip's right-click menu and ⌘C / ⌘V / ⌘D, shift- and ⌘-click, a
marquee.)* *(Audio fades and
loudness were here and are done — fades, crossfades and LUFS normalisation all
land in EFFECTS.md §26–28.)*

**Content without a pipeline.** `prop` is an `AssetKind`, the keyword rule that
fires props is built and tested — and **no prop pack ships**. Sheet ④'s "3D
Props" is therefore a hole in the ASSETS, not in the code, which is a very
different size of job from how it reads. The sticker pipeline
(`scripts/build-stickers.mjs`) is the shape the answer would take.
*(2026-12-24: closed, UI Round 1, `16eaaf8`. The app ships 78 props of its own,
`assets/app_props`, with 694 trigger words, so props are placed on spoken words
with no pack installed. They are inside the app, not a pack.)*

---
---

# The second notebook — 2026-10-02 — 11 sheets

Drawn over four days with the harness (`npm run harness`, port 5199) open
beside the notebook, so every page is a change to a screen that exists rather
than a screen imagined. Photographed and kept under `docs/sheets/2026-10-02/`
as `01-layout.jpg` … `11-caption-styles.jpg`; the numbers below are the file
numbers. The author's answers to the questions the transcription raised (same
day, in conversation) are folded into each sheet as **Decided**.

The visual style for all of it: **neumorphism** — "Soft Extrusion & Tactile
Controls" — for the tiles and the big buttons; the timeline, waveform and
preview stay flat and high-contrast. Base colour a grey-blue, "dark grey blue
… make it a little light"; the 3dit icon's blue as the single accent.

**A naming note for the code.** The author calls the left panel the "side car".
In this codebase `sidecar` already means the Python helper process
(`src/main/sidecar/`, `docs/SIDECAR.md`), so the panel needs another internal
name; the conversation uses the author's word, the code must not.

**Agreed order.** (1) The layout and the panel's home screen — moving what
exists, building nothing new. (2) The small additions: the Trimmer, chapters,
the pool grouped by kind, the caption grid, the image presets. (3) The three
real features: cutting from the transcript, Narration's script, Best clips.
Sheets 25, 27 and 28 each say "biggest" and the author agrees they come last,
with more to be drawn for them ("we will discuss it when the time comes after
all the small things are done").

---

## 19 — 01 · The new window

Top right: "Settings → ⚙". Four regions:

- **Sidecar** — the whole left column, tall.
- **Canvas / Preview** — top right, with two arrows: "16:9 ↔ Landscape" and
  "9:16 ↕ Vertical". The canvas itself switches shape.
- **OUTPUT** — a short strip at the bottom of the sidecar's column, with a
  collapse triangle.
- **Play head / Timeline** — the bottom, under sidecar and output.
- **EXPORT** — bottom right under the canvas, with a collapse triangle.

There is no right-hand inspector.

**Decided.** The sidecar and today's Output space together take "about 35 or
40 % of current", both on the LEFT, stacked. The full-height inspector goes.
Its per-clip controls go to the Trimmer dock (sheet 21), which shows only when a
clip is selected. "For the graph and keyframes we will add a small side bar on
the timeline only, the user uses it when needed" — so curves and keyframes live
in a sidebar of the timeline that is closed by default. The point of all of it:
"bigger room to edit for both landscape and vertical".

**Status — built** (2026-10-02 to 10-03, `91971df` … `96cf8c1`: docs/WINDOW.md
steps 0–12, with the map, `docs/WHERE-THINGS-ARE.md`, rewritten in step 13).
The window is this sheet with the answers folded in. The left column runs the
full height and holds the sidecar (the code's Shelf), the Trimmer dock under it
while a clip is selected, and OUTPUT and EXPORT as two collapsible strips at its
foot — EXPORT went left with OUTPUT, as decided, rather than under the canvas
where it is drawn, and the timeline runs under the picture only. The canvas
bar over the picture switches 16:9 Landscape / 9:16 Vertical, plus a smaller
1:1; the right-hand inspector is gone; keys and curves are the Curve tray, a
28 px rail at the timeline's right end that only a person opens; Settings is the
gear at the top right. The base is a light cream with the 3dit blue as the one
accent (the user's later answer, WINDOW.md §7.5, in place of the grey-blue
above). Measured at 1400×900: the preview canvas 1123×520 px, against 778×512
before.

---

## 20 — 02 · The sidecar's home: tiles

A grid of rounded tiles, "small tiles, switches kind of", one per tool:

| row | tiles |
|---|---|
| 1 | **Upload** · **URL** · **Narration** · **Library** |
| 2 | **Transcript** · **Director** · **Depth / Parallax** · **Beat Sync / Cut to words** |
| 3 | **Transitions** · **One photo** · **Grid Split** · **Strip flashes** |
| 4 | **Film strip** · **3D props** · **Text** · **Color Cards** |
| 5 | **Grade** · **Newspaper Clipping** · **Card ring** |

Across the bottom, a wide dock: **Trimmer**.

**Decided.** Every tool that exists keeps its own panel inside its tile — "film
strip has its own, one photo shot has its own, flashes has its own, everything
goes inside of it". And the common first step of every tool that takes media:
**upload a file, or choose from the media** — "that way we can differentiate
user needs while choosing some options like music sync or the Director's, all
of them the same".

**Status — built** (docs/WINDOW.md steps 9–12: `422801b`, `7c2925b`,
`15f1c87`, `96cf8c1`). The Shelf's home is these nineteen tiles in this order
(`components/shelf/tools.ts`, the order pinned by `tests/shelfRegistry.test.ts`),
three to a row in the 240 px column and four from about 290 px. Every tool has
its own panel, as decided — the source tiles' panels, the Director, one per
automation under `components/tools/`, a big button each for the one-click
tools — and each runs inside its own error boundary. With a tool open the grid
folds into a two-row strip of icons with that tool pressed in pale blue (the
user's addition while step 9 landed). The common first step is built for the
tools that take media: **Upload a file** and a **Uses:** line saying what the
tool will take, with **Choose from media** in One photo and Grid split, the two
whose builds already took a photo (step 12). Not yet: choosing several photos
for the reel and the film strip, placing a chosen song, and leaving a picture
out of the Director (order 2). Narration is a "soon" tile (sheet 28); Depth /
Parallax is a pointer panel to the reel's switch and Camera → Depth; baking one
chosen photo from it is order 2. The wide Trimmer across the bottom is the
Trimmer dock (sheet 21). The tiles are in the sketch's order, not grouped.

*(2026-12-23/24, UI Round 1, `docs/WINDOW.md` §8; built for `0.1.0-beta.2`, not
released. The home is **sixteen** tiles. **3D props** and **Depth / Parallax**
are hidden since 2026-12-23, as Strip flashes is since 2026-12-09, when
Narration also moved to last: placing props is in the Library's Props drawer,
and depth is in Beat sync's checkbox and One photo's note. **Grade** is called
**Looks**. **Text**, **Color Cards**, **Looks**, **Newspaper Clipping** and
**Card ring** each keep their button and now open on cards to choose from: a
click chooses, the button adds, a double-click adds at once. Not built: dragging
a card to the timeline, more ring designs, baking one chosen photo.)*

---

## 21 — 03 · Upload: the pool by kind, and the Trimmer

Top row: **Upload ▽ · [choose file] · upload ⇧**. Note top right, starred:
"**Upload and Import are same**."

Under it, **Preview**, in three groups:

1. "if Images" — a grid of thumbnails, each with a small bar beneath.
2. "if Videos" — wide tiles.
3. "if audio" — a tile with a waveform.

Across the bottom: "**Trimmer**: will work to trim anything before playhead
trim (videos, audio)".

**Decided.** The Trimmer appears only when a clip or pool item is selected,
never as a permanent dock. It trims a clip BEFORE it reaches the timeline — the
source monitor every other editor has (COMPARISON.md: "in / out points, range
✗") — and, once the inspector goes, it is also where the per-clip controls
live.

**Status — the dock exists; trimming before the timeline and the grouping do
not.** The Trimmer dock (`TrimmerDock.tsx`, WINDOW.md step 8, `e27f536`)
appears under the Shelf only while a timeline clip is selected or a Library
sound is auditioned: the waveform with its in and out handles, over the clip
editor that was the inspector. Upload and Import are one **Upload** button, at
the top of the Upload tile (step 9). Trimming a POOL item before it reaches the
timeline — the source monitor — is not built: selecting a pool item does
nothing, and only a Library sound can be trimmed before it is placed (its
handles, then Add at playhead). The pool is still one thumbnail grid of every
kind (`MediaPool.tsx`). The reel's music-range picker (`MusicRange.tsx`) is
still the nearest thing to a trimmer for a song, and would fold into it.

---

## 22 — 04 · Videos in the pool: preview and transcribe

"Upload → preview → if videos". Each video is a **small preview** with a Play
triangle (①, ②, ③ … "same"). Beside each: **Transcribe (faster-whisper)** with a
hatched **progress bar — 100 %**.

**Decided.** "For this we will install Python then I guess" — transcription
needs the sidecar, so the installed app will set Python up rather than hope it
is there (the full route of BETA.md R4). Until then the button has to say
"Python is not installed" rather than spin.

**Status — closer than it looks.** A pool item already has a Transcribe button
and a percent chip while it runs (`MediaPool.tsx`, in the Upload tile; the chip
is also the cancel, and without Python the button is greyed with "The AI helper
(Python) is not running"); the Transcript tile reads the selected timeline clip. What the sheet adds is the
small Play preview per video and a bar rather than a chip. The sidecar runs
faster-whisper.

(2026-11-27: the selected clip's words are drawn in the panel beside the
picture, its Transcript tab; the Transcript tile is one line and a toggle.
Sheets 30 and 31.)

---

## 23 — 05 · Images in the pool: effects

"Upload → preview → if images". Three stacked image tiles (①②③). To the right:
**effects** — **Warm · Black & white · Shades** — "same" for each.

**Decided.** Keep as drawn: three preset chips per image.

**Status — not started.** Grades today are an adjustment layer (`+ Grade`) or a
clip's own colour values. The presets should become ordinary per-clip colour
values when the clip is made, so they stay editable and do not stack on the
Director's look.

---

## 24 — 06 · Audio in the pool: trim, speed, voice

"Upload → preview → if audio". Three waveform tiles, each with **trim handles
at both ends** (①②③). To the right: **effects** — **Speed**, **Voice change**,
**Voice change effect**.

**Decided.** The handles are the Trimmer (sheet 21). **Speed stays** — "we
already have it". **Voice change is "coming soon"**: shown, disabled, built
later; the filter for it must first be measured on the 2018 Windows ffmpeg.

**Status — speed exists (`SpeedPanel.tsx`, the atempo chain in the render), and
so do six voice presets** — Chipmunk, Bright, Deep, Monster, Phone call, Radio
(`shared/render/voice.ts`, in the clip's right-click menu, rendered and
exported). What "coming soon" covers is a NEW voice effect beyond those; the
presets stay. Trim handles on a pool item do not exist.

---

## 25 — 07 · The URL panel

Top: **URL → [field] · Get Meta data**. Then **Preview** "if youtube".

A long bar with marks: "**Chapter downloads** ① ② ③ ④ ⑤ ⑥".

A second bar with bracket pairs and arrows: "**Clip downloads** ① ← ② → ← ③ →"
— several in/out ranges in one job.

Buttons below: **Get transcript ▽ · Best clips · MP4 · Instrumental · Vocal ·
MP3**.

**Decided.** "URL panel is the biggest one, yes, because it has best clips —
it's a whole different concept." Best clips (sheet 27) comes in order (3);
chapters, several ranges and Get transcript are small additions in order (2).

**Status — half built.** YouTube ingest exists — the URL tile's panel
(`IngestPanel.tsx`, `docs/INGEST.md`): quality, MP4 / m4a / MP3, instrumental and vocal inside the
job, and ONE range before download (sheet 12). Chapters, several ranges, a
transcript from the link and Best clips are not built. Chapters are in the
downloader's own metadata, and YouTube's timed captions can be fetched without
transcribing, so neither needs a model. (2026-11-25: Best clips is built on the
build side, step 4, `e354cd8` … `d6000ed`; its exit open, `docs/CLIPS.md` §7.8;
see sheet 27.) (2026-11-27: the URL tile's rows are re-ordered to sheet 30,
the link's button reads **Download**, the kinds' quality and format fold
down under them, and the link's rows are drawn in the panel beside the
picture; sheets 30 and 31, `docs/CLIPS.md` §10a.) (2026-11-28/29, lane 2,
`docs/CLIPS.md` §10a: the panel also takes your own video, chosen with
**Choose** beside Download, and **Transcribe with Whisper** beside Get
transcript makes words with the speech model, a link's from its sound
downloaded on the press.)

---

## 26 — 08 · Transcript to clip

Top: **Get transcript ▽ · URL transcript**. A panel of rows — **"time"** |
**text** — "00 | …", "… | …". Beside it a vertical bracket: **cut ↕**, and a
button **clip it**.

Select a run of rows; Clip it cuts the download, or the clip, to those words.

**Decided.** "That's the most important feature, we can say — we are already
cutting the download size, and now with this it can be more powerful than
blindly cutting from the duration bar." Order (3), but first among the three.

**Status — not started.** The Transcript tile jumps to a word and corrects
words (`TranscriptPanel.tsx`); it never cuts. The word timings exist, so this
is a selection and one cut.

(2026-11-27: both transcripts, the link's rows with Clip download and the
selected clip's with Cut to these words, are drawn in the panel beside the
picture, its Transcript tab, opened by a Transcript toggle in the URL tile
or the Transcript tile; sheets 30 and 31, `docs/CLIPS.md` §10a. Built
before that: `docs/CLIPS.md` §3b.) (2026-11-28/29, lane 2, `docs/CLIPS.md`
§10a: the same rows for your own video's words, whose Clip it places the
picked stretch of the file with no download.)

---

## 27 — 09 · Best clips

**Best Clip** · **duration: 1 min, 2 min, 3 min, 4 min** · **Analyse**. Three
tall (9:16) cards side by side, each with a few lines of text beneath.

**Decided.** The largest single item. More to come when it is reached: "add 3D
toggle, B-roll images (its own settings again — number of images, how they
appear, top or bottom, the shapes we already have for the B-roll effects),
transitions — we will discuss it when the time comes after all the small things
are done."

**Status, before step 4 — not started.** It needs a transcript (have), a model
pass to score segments (the Director's model plumbing,
`shared/director/ask.ts`, serves), and
a 9:16 reframe that follows the speaker (new; the sidecar's subject box is a
start). Depends on a local model being set up, as the Director does.

**Status — built** (2026-11-23/25, step 4, `e354cd8` … `d6000ed`:
`docs/CLIPS.md` §7.3–§7.7). The lengths and Analyse as drawn; the three cards
stacked in the 240 px column, each with a 9:16 face, not side by side; with no
model the signals pick the three. The 3D toggle, B-roll images and transitions
are not built. Built on the build side only: its exit is open
(`docs/CLIPS.md` §7.8), and no real model or link has gone through it.
(Later on 2026-11-25: a real model and two real links went through the
eval and the ten-links recorder, outside the panel; the exit stays open:
`docs/CLIPS.md` §7.7's note "Read on a real model, 2026-11-25".)
(2026-11-27: the cards are drawn in the panel beside the picture, its Clips
tab, one to a row in a narrow panel and more in a wide one (two to a row
not read); the lengths are one "Duration" list, and Analyse sits beside Get
transcript; sheets 30 and 31, `docs/CLIPS.md` §10a.) (2026-11-28/29, lane 2,
`docs/CLIPS.md` §10a: no longer a fixed three: How many asks 1 to 4 or
Custom to 10; Size (16:9, 9:16, 1:1) replaces Make it vertical; Best clips
also reads your own video's words, and a link's made by Transcribe with
Whisper.)

---

## 28 — 10 · Narration

**Narration :—** · **topic : [field]** · **Images / videos count: 1, 2, 3, 4, 5,
custom** · **choose voice: male / female ▽** with a list (①②③) · **Genre :—
Energetic, Comedy, Facts** · **transitions :— Beat Sync** · **Music upload**
→ **upload mp3 ⇧** and a waveform with a playhead · **Duration: 1 min, 2 min, 3
min** · **Captions: Add +** (→ sheet 29).

**Decided.** "Narration is also the biggest part, because we need to integrate
the Pexels images API in the settings panel — and all the API integrations in
the settings panel at the top right, in the place of AI." So: one settings
panel, top right, holds every key and server — the model servers (today the
Director's gear), the hosted voice, Pexels. Order (3).

**Status, 2026-12-27: the first door is built.** The owner put "words to
video" inside this tile: Narration opens on **My words, my photos** (the
person's own lines and photos, made into posters; built, for 0.1.0-beta.2) and
**Write it for me**, this sheet's topic page, "Coming soon". Its song and voice
came the same day, and on 2026-12-28 a door between the two: **My video**,
posters and labels on a video of somebody talking (`docs/BETA.md`, the blocks
of those dates). What follows is the state of the topic page before that.

**Status — not started, pieces exist.** Sheet 4 is this sheet's first draft;
Narration is a Shelf tile marked "soon" whose panel says what it will do
(`shelf/panels.tsx`). The voice provider exists (`src/main/voice.ts`: Kokoro
through the sidecar, or a hosted endpoint with a write-only key); the Director
does pictures + music + brief; caption styles exist. The settings panel exists
too (`SettingsPanel.tsx`, WINDOW.md step 6, `12e4616`): the model servers moved
there from the Director, and **Hosted voice** and **Pexels** are listed in it,
marked "coming with Narration", with no fields yet. Missing: the script writer
(topic + genre → narration), the Pexels fetch, and those two rows' settings.

---

## 29 — 11 · Caption styles

**Captions · styles, fonts**. A **3 × 3 grid** of style cards. Below: **Create
video** and a **progress bar**.

**Decided.** This is Narration's last step ("Add +" on sheet 28): pick a caption
look, then Create video.

**Status — the looks exist, the grid does not.** Burned-in captions are in the
OUTPUT strip (`OutputStrip.tsx`; the user's answer, WINDOW.md §7.8, keeps them
there, apart from Narration's grid): four preset buttons and the style picker
(`TextStylePicker.tsx`, sheet 9). A visual grid is a presentation change over
them.

---

## Where this leaves things

**Order (1) is built** — docs/WINDOW.md's steps 0–12, 2026-10-02 to 10-03
(sheets 19 and 20 built, sheet 21's dock built). Step 13, the map and these
statuses, is written and its census is clean; it is marked DONE once its last
screenshots have gone to the user. What follows was written before it.

**Order (1) is a move, not a build**: every tile's tool exists; the work is a
new frame (sheet 19), a home screen (sheet 20), the per-clip controls into a
dock that appears on selection, curves and keyframes into a timeline sidebar,
Output and Export into two collapsible strips, and the Director's gear into a
settings panel. Nothing the app can do today may be lost in the move —
`WHERE-THINGS-ARE.md` exists because it happened twice.

**Order (2)** is five small things, each hours to a day: the Trimmer, chapters
and several ranges, the pool by kind, the caption grid, the three image presets.

**Order (3)** is three features that each need their own sheets: transcript
cutting first, then Narration (script, Pexels, settings panel), then Best clips
(with the B-roll, 3D and transition settings still to be drawn).
(2026-11-27: Best clips is built, `docs/CLIPS.md` step 4, sheet 27; its
settings are drawn since, sheets 30 and 31, and are the clip maker
section's five lanes, `docs/CLIPS.md` §10a: the layout built; source and
count, captions, music and transitions, and save as my recipe each on the
author's word, in that order, then `docs/BETA.md`'s R list. B-roll is
after the beta; so is Florence-2, by the author's decision the same day.)
(2026-12-01: lanes 2 to 4 built, `docs/CLIPS.md` §10a; lane 5, save as
my recipe, held until after the beta, the author's decision, `docs/CLIPS.md`
§16.111.)

**Python.** Transcribe-from-the-pool, Narration's voice, depth and beats all
need the sidecar, so the installed app sets Python up itself (R4's full route)
rather than the TypeScript beat tracker alone; the beta plan's R4 changes
accordingly when it is reached.

---

# The clip maker's sketches — 2026-11-27 — 2 sheets

Drawn after try-out 3, when the URL section's Best clips was to become a
clip maker with the options the plan had for it, and after the report that
"right now the UI looks collided" (Find graphics' settings overlapping when
a clip is selected). Two pencil sketches on one notebook's pages,
photographed and kept as `docs/sheets/2026-11-27/01-url-section.jpg` and
`02-clips-panel.jpg`; the numbers below go on from sheet 29. What follows is
transcribed from the photographs; the spelling inside quotes is the
author's.

**The author's words with them** (2026-11-27): "tell me how you understand
and ill correct if needed, so the clips section i thought of shoing in the
half part of the time line or at least 40 or 35 percent of it, in that way
i wont be able to colide when the clips is being selected and also please
makeit adjustable in all ways, now there is a boundry just extend it a
little bit".

**The author's correction** of the session's first reading (which had put
the Clips tab at the border of the picture and the timeline, and asked
about Play on a card): the Clips toggle is in the left panel, and it
unfolds the cards on the right, beside the picture; "we not touching the
canvas or playhead time line left side"; the transcript the same way, a
toggle that unfolds a card on the right with "the transcript and its time
and the options … so that when the trim creat wont ever collide"; and the
Play mark "i just put that for better understading of clips": nothing
plays before a download, so there is no Play button.

**Decided** (the same day): the session's three suggestions, "i agree with
the 3 suggestion one panel two works perfect, 2) done 3)yes you can start
the layout layout": one panel beside the picture with two tabs, Clips and
Transcript; the picture shrinks beside it and is never covered, the border
between them dragging; the Transcript tile's rows move there too, with Find
graphics. The section is five lanes (`docs/CLIPS.md` §10a): the layout;
source and count; captions; music and transitions; save as my recipe. Only
the first is built. (2026-11-28/29: the second, source and count, is built
too, `docs/CLIPS.md` §10a; lanes 3 to 5 are not started.) (2026-11-29: the
third, captions, is built, `docs/CLIPS.md` §10a.) (2026-11-30: the fourth,
music and transitions, is built, `docs/CLIPS.md` §10a.) (2026-12-01: the
fifth, save as my recipe, is held until after the beta, the author's
decision, `docs/CLIPS.md` §16.111.)

---

## 30 — 01 · The URL section

The left column, top to bottom:

- The tool tiles, two rows of small boxes.
- One long box, **"url / upload"**, and over two buttons beside it
  **"choose"** and **"Download"**.
- One row of tabs: **"Mp4"** (a ▽ at its left), **"Mp 3"** (a ▽),
  **"Instrument"** (the word runs into its border), **"vocal"**, **"Get
  transcript"**, **"Analaye transcript"**. Under Mp4 a list: **4K, 1080P,
  720P**, and a fourth figure that reads 420P or 480P (written over). Under
  Mp 3: **320**, and a second figure written over, not clearly readable.
  An arrow from the word **"Collbpasable ▽"** points at the two lists.
- From the top of **"Just at part"**, a line rising to an arrowhead under
  the Mp4 list; the curve from "Collbpasable ▽" meets it there.
- At the right, a box **"transcript"** with a ‹ and an arrow pointing right.
- Three dropdowns side by side, each ▽ with its list under it: **"Best
  clips"** (1, 2, 3, 4, and "Custo", the word running off its box), **"Duration"** (1m, 2m, 3m, 4m),
  **"Size"** (a first ratio written 19:6, 9:16, 1:1).
- Under them: **"Cpations Select ▽"** with "smart - 2", "smat - 3" and
  "custom", custom pointing to a box "Font, Siz…" (its last letter
  unclear), "placement" (written over); **"Graphics
  ▽"** with "on" and "off"; at the right edge, a box drawn half off the
  page with an arrow curving down to **"BGM ▽"**, whose list is "Upload"
  (the box carries no word).
- **"transcition music sync"** and **"B-roll - comming soon"**.
- At the foot, **"out put ▽"** and **"Export ▽"**.

**Status, by what is drawn** (lane 1, the layout, built 2026-11-27,
`f8bd957` … `3d19ea0`; `docs/CLIPS.md` §10a; read on the harness page
only, not yet by you):
- The tiles, OUTPUT and EXPORT: as they were.
- "url / upload": the link box, as it was ("Paste a video link"). Upload
  and **"choose"**: not built, lane 2.
  (2026-11-28/29: built in lane 2, `docs/CLIPS.md` §10a, as **Choose**, a
  quiet button before Download: ONE video or sound file from the computer,
  imported into the project and made the tile's source, the box then
  reading "Your video" and the file's name with a way back to a link. One
  file at a time, and no dragging a pool file onto the tile: the
  session's choice, not yet seen by you.)
- **"Download"**: built. The link's button reads **Download** (it read
  "Get"), and **Full download** while the link's words are shown.
- Mp4 and its list: built as the **Video** chip, which reads "Video ·
  1080p" when chosen and unfolds 4K, 1080p, 720p, 480p under the row. The
  kinds keep their names, Video and Audio (set by the session).
- Mp 3 and its list: built as **Audio**, whose list is m4a and mp3, as
  before. The 320 / 128 choice is not built: a new function, for a later
  lane or your word (set by the session). (Later on 2026-11-27: after the
  beta, your word, "not required will do it later after beta"; `docs/CLIPS.md`
  §16.113.)
- Instrumental and Vocal: as they were, as chips in the same row, with
  "split after downloading" under them.
- "Collbpasable": built. Each list folds open in the flow and pushes what
  is below down; none floats (set by the session).
- "Get transcript" and "Analaye transcript": built as one row, **Get
  transcript** and **Analyse**. Analyse on the app's own transcription of
  your own video: lane 2. (Later on 2026-11-27, `8c7aff5`, by your word
  that evening: Analyse is no longer beside Get transcript; it is the last
  thing in Best clips' row, below. Get transcript has a row of its own,
  with the Transcript toggle at its end. By your words too, "the analyse
  buttoon for beside the transcript should work with the wispher …
  wispher transcribe some thing like that", which the session reads as
  Get transcript working with the speech model and saying so (the
  session's reading): lane 2's first piece, not built, `docs/CLIPS.md`
  §16.120.)
  (2026-11-28/29: built in lane 2, `docs/CLIPS.md` §10a, as a button of
  its own, **Transcribe with Whisper**, beside Get transcript (which still
  fetches captions): your own video's words by the speech model chosen in
  Settings, or any link's, its sound downloaded on the press and removed
  after; Analyse reads those words too. A second button rather than Get
  transcript itself is the session's reading of your sentence, not yet
  seen by you.)
- "Just at part": as it was, **Just a part of it**, on the row with the
  toggles. (Later on 2026-11-27, `8c7aff5`: on a row of its own, above
  Get transcript; lit while on.)
- "transcript" with its arrow: built as the **Transcript** toggle, with a
  **Clips** toggle beside it, at the right end of that row; each unfolds
  the panel beside the picture (sheet 31). (Later on 2026-11-27,
  `8c7aff5`: the Transcript toggle at the end of Get transcript's row, the
  Clips toggle at the end of Best clips' heading; each lit while its tab
  shows.)
- Best clips 1, 2, 3, 4, Custom: not built, lane 2 (three clips are fixed
  in code today). The heading "Best clips" is there.
  (2026-11-28/29: built in lane 2, `docs/CLIPS.md` §10a, as the chip **How
  many** (1, 2, 3, 4, Custom; Custom a typed whole number from 1 to 10;
  three at first) in Best clips' row. Named "How many", not the drawn
  "Best clips" (the heading's Clips toggle already says "Clips"), and
  Custom capped at 10: the session's choices, not yet seen by you.)
- Duration: built, a fold-down list **Duration**, 1 min to 4 min, under
  Best clips. It sits below Analyse, the sketch's order; flagged to you as
  something you may want moved (set by the session). (Later on 2026-11-27,
  `8c7aff5`, by your word that evening: Best clips is ONE row of choices
  read like a check list, ending in Analyse, each lit when chosen, and the
  later choices you named, captions "smart1,2", graphics on / off, BGM,
  transitions with sync and "broll coming soon", join that row before
  Analyse. That the drawn Best clips count and Size join it too is the
  session's reading; you did not name them. Built so far: the row with the
  Duration chip, Make it vertical and Analyse last; the rest join it,
  before Analyse, with lanes 2 to 5.) (2026-12-01: lanes 2 to 4 built,
  `docs/CLIPS.md` §10a; lane 5 held until after the beta, your decision,
  §16.111; graphics on / off and B-roll's place in no lane.)
  (2026-11-28/29, lane 2, `docs/CLIPS.md` §10a: the row is now How many,
  Duration, Size, then Analyse; Make it vertical is gone.)
- Size 16:9, 9:16, 1:1: not built, lane 2. **Make it vertical** stays,
  under Duration. (Later on 2026-11-27, `8c7aff5`: beside Duration in
  Best clips' row, lit while on.)
  (2026-11-28/29: built in lane 2, `docs/CLIPS.md` §10a, as the chip
  **Size**, 16:9, 9:16, 1:1 (9:16 at first), in place of Make it
  vertical, which is gone: Clip it on a card sets an empty timeline to the
  size, adds to a project already that shape without asking, and asks on
  another shape. The drawn first ratio, "19:6", is read as 16:9, the canvas
  bar's; that and the no-question case are the session's, not yet seen by
  you.)
- Captions Smart 2, Smart 3, Custom: not built, lane 3. (Later on
  2026-11-27: your answer that evening names them "smart1,2", the sketch
  "smart - 2" and "smat - 3"; the difference is noted, not resolved.)
  (2026-11-29: built in lane 3, `docs/CLIPS.md` §10a, as the chip
  **Captions** in Best clips' row after Size: **One look**, **Smart 2**,
  **Smart 3** (two or three looks made from the project's caption style,
  changing every 5 lines) and **Custom** (one look of your own: **Font**,
  **Size**, **Place** Top / Middle / Bottom), read when a card's Clip it
  is pressed; and, not drawn, a **Looks** row (One look, Smart 2, Smart 3)
  in OUTPUT's caption block, carried by My look. The added One look
  choice, "Place" for "placement" and the Looks row are
  the session's choices, not put to you as choices; the name "Smart
  2 / Smart 3" against your "smart1,2" is still not resolved.)
- Graphics on / off: not drawn in lane 1 (an option that does not work
  yet is not drawn: set by the session); none of the five lanes names it.
  Clip it from a card already runs graphics as one of its steps. (Later on
  2026-11-27: you named "graphics toggle on/ off" among the row's later
  toggles, so it is wanted; which lane holds it is open, `docs/CLIPS.md`
  §16.119.) (2026-12-01: still in no lane and not built; lane 5's design,
  held until after the beta, had it as a chip, `docs/CLIPS.md` §16.119,
  §16.139.)
- BGM, Upload: not built, lane 4, with ducking.
  (2026-11-30: built in lane 4, `docs/CLIPS.md` §10a, as the chip
  **Music** in Best clips' row after Captions: **Off**, **Choose a song…**
  (one sound file of yours, read where it lies, never copied) and the song
  once chosen; Clip it lays ONE song under every clip it placed in the
  project, on a track named Music, lowered under speech by the Director's
  ducker, faded in and out. Where it departs from the drawing: "Upload" is
  your own file only (no bundled music) and the chip is named Music, not
  BGM (the session's). Your answers: music under a link's clips and under
  your own videos ("will do both", yours); one song per project, laid again
  when a clip is added, and a short song repeated (the session's
  recommendation taken). The rest is the session's.)
- "transcition music sync": not built, lane 4, for your own several-clip
  videos.
  (2026-11-30: built in lane 4, `docs/CLIPS.md` §10a, as the chip
  **Transitions** (Off / On) after Music: a short dissolve anchored at each
  join of Clip it's clips, and, with a song and the AI helper, the sync:
  the SONG slides by up to a bar so its beat falls on the blends, and the
  card says how close. Where it departs from the drawing: transitions are
  for your own video only, greyed for a link (your words of 2026-11-27);
  the music slides, the cuts do not (your answer, the session's
  recommendation taken); one built-in dissolve, its length fixed (the
  session's).)
- "B-roll - comming soon": not drawn; B-roll is after the beta. (Later on
  2026-11-27: you named "broll coming soon" among the row's later toggles,
  a "coming soon" place in the row; no lane holds it, `docs/CLIPS.md`
  §16.119.)
- The box at the right edge with its arrow: no status; what it stands for
  is not written.

---

## 31 — 02 · The Clips panel

The window's top left: the tool tiles, then the canvas bar, **16:9 | 9:16 |
1:1**. Under it the tool strip of icons, and beside the tool strip a tall
panel of stacked cards, **"Clip1"** and **"Clip 2"**, each a tall frame with
a circled Play mark and the word "Play", a scrollbar drawn down the panel's
right edge and an arrow ↓ at its foot. Out of the left column's edge, a
vertical tab **"CLIPS"**, joined to the panel by two lines. Between the
tool strip and the panel, a narrow band of two vertical lines; under the
panel's foot, two horizontal bands; at the lower left of the left column,
small strips; none of the three is labelled. The picture is not drawn.
Under it the timeline, its track names **V, V, A**.

**Status** (lane 1, built 2026-11-27; `docs/CLIPS.md` §10a; read on the
harness page only, not yet by you):
- The canvas bar, the tool strip and the timeline: as they were.
- The panel of cards beside the picture, with its own scroll: built, the
  fold-out panel's **Clips** tab between the tool strip and the picture.
  The cards sit one to a row in a narrow panel and more in a wide one (two
  to a row not read); the tab's body scrolls. The picture shrinks beside the panel and is never
  covered; the border drags from 280 px to 60 % of the row, the picture
  never under 35 %; it opens at 40 %, and dragged shut it closes.
- The vertical "CLIPS" tab: built otherwise. By your correction the
  **Clips** toggle is in the left panel, the URL tile; by the session's
  suggestion 1, which you accepted, the panel has a horizontal bar at its
  top with two tabs, **Clips** and **Transcript**; the close button is the
  build's.
- The transcript the same way (said, not drawn): built, the **Transcript**
  tab, opened by the Transcript toggle in the URL tile (the link's words)
  or in the Transcript tile (the selected clip's, with Find graphics and
  Listen for), and by itself when Get transcript's words arrive.
  (2026-11-28/29, lane 2, `docs/CLIPS.md` §10a: it also shows your own
  video's words, the switch reading "Your video", with Clip it placing the
  picked stretch with no download; and the Clips tab holds as many cards
  as How many asks, a file's card placing its stretch with no download.)
- The Play marks: no Play button, as you said.

**Later on 2026-11-27** (`8c7aff5`, `docs/CLIPS.md` §10a): your answers
that evening re-ordered sheet 30's left column as above (one row of
choices ending in Analyse, every chosen one lit), kept a selected
graphic's footage clip's words in the Transcript tab, and put the 320 /
128 choice after the beta; built, pushed and green on both runners, read
on the harness page only, and not yet seen by you. Of the choices below,
`docs/CLIPS.md` §16.112, §16.114 and §16.113's bitrate half are answered;
§16.113's names half, §16.115-119 (with §16.118's new (10) to (12)) and
the new §16.120 are open. Next: your look at the layout, then lane 2 on
your go, beginning with the speech-model transcription (§16.120). (Lane 2
built 2026-11-28/29, below.) The
paragraph below is as written before your answers.

**Where this leaves things** (2026-11-27). Lane 1 is built, read in the
session's suite on the Mac, in CI (green on both runners at `3d19ea0`) and
on the harness page only; you have not seen it, and the choices it left are
`docs/CLIPS.md` §16.112-119. Lanes 2 to 5 (source and count, captions,
music and transitions, save as my recipe), about 7 days by the session's
estimate, each start on your word, in that order, then `docs/BETA.md`'s R
list. Florence-2 (`docs/CLIPS.md` 1g) comes after the beta, by your
decision the same day. The beta's deadline is 25 December 2026.
(2026-12-01: lanes 2 to 4 built, `docs/CLIPS.md` §10a; lane 5 held until
after the beta, your decision, `docs/CLIPS.md` §16.111.)

**2026-11-28/29** (`docs/CLIPS.md` §10a, lane 2): on your go of
2026-11-28, lane 2, source and count, was built and pushed (`8e66756`,
green on both runners): How many and Size in Best clips' row, Choose for
your own video, and Transcribe with Whisper for that video and any link,
as the dated notes under sheet 30 above say. Read in the session's suite,
in CI and on the harness page only; you have not seen it, and its choices
are `docs/CLIPS.md` §16.120-128. Next: your try of `docs/CLIPS.md`
§10a's lane 2 list (the Mac first, then the Surface); then lanes 3 to 5
(captions, music and transitions, save as my recipe), about 5.5 days by
the session's estimates, each start on your word, then `docs/BETA.md`'s R
list. (2026-12-01: lanes 3 and 4 built, `docs/CLIPS.md` §10a; lane 5 held
until after the beta, §16.111.)

**2026-11-29 to 2026-12-01** (`docs/CLIPS.md` §10a): on your go after
trying lane 2 on both machines, lane 3, captions, was built and pushed on
2026-11-29 (`992e684`, green on both runners); on your go of 2026-11-30,
lane 4, music and transitions, was built and pushed that day (`42fd5a4`;
`windows-latest` green, the `macos-15` job cancelled by GitHub unstarted),
as the dated notes under sheet 30 above say. Lane 5, save as my recipe, is
held until after the beta, your decision of 2026-12-01 (`docs/CLIPS.md`
§16.111); nothing of it was built. The choices lanes 3 and 4 left are
`docs/CLIPS.md` §16.129-139. Next: `docs/BETA.md`'s R list, from R1, on
your word. (2026-12-03: R1, R2 and R3's rules built 2026-12-01, the
security fixes and the Electron and sharp updates 2026-12-03, and lane 4's
code green on macOS CI at `330d5f0`; `docs/BETA.md`'s top blocks of those
dates.)

---

# Settings and the Notepad — 2026-12-25 — 2 sheets

Two pencil sketches for UI Round 2, photographed and kept as
`docs/sheets/2026-12-25/01-settings.jpg` and `02-notepad.jpg`; the numbers go on
from sheet 31. The author's words before them: "the setting toggle it is and the
noted for the whole app ( just to right notes or reminders something like that,
felt worth imp for an editor )". After the session's drawing of what it
understood: "good, go ahead with it after the split, thats exactly how i wantted
it".

## 32 — 01 · Settings

- The gear stays where it is ("Setting currently", an arrow to it), with
  **Notes** beside it on its left.
- Pressing it opens a large window in the middle of the app, not today's narrow
  panel, with six cards in two rows: **A.I modes**, **Voice modes**, **A.I
  helper**; **Telegram / Mobile Integration**, **Security / update / logs**,
  **About 3dit**.

**Status.** Built (2026-12-25/26, `docs/WINDOW.md` §9), not released. The author's
change on seeing it: small cards, which go into one row when one is pressed, with
its page under them and no Back. The cards read AI models, Voice models, AI
helper, Telegram, Security, updates, logs, and About 3dit.

**Telegram / Mobile Integration** (2026-12-25/26): built in the development app, for
the author alone first, and in no release. Their own Telegram bot takes a YouTube
link and sends back the key points and answers about the video. Clips from the phone
are the next piece and are not built. In an installed app the page still says "Not
ready yet." (`docs/WHERE-THINGS-ARE.md`, Settings > Telegram).

## 33 — 02 · The Notepad

- **NotePad** is a button in the header, left of **Settings**, with a small
  triangle under it: the panel hangs from its button.
- The panel has two halves. On the left, three names: **Reminders**,
  **Calendar**, **Notes**. On the right, lines: the content of the one chosen.

**Status.** Built (2026-12-25/26, `docs/WINDOW.md` §9), not released. One notepad
for the whole app, not one per project.
