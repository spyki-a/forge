# Forge

An Electron video editor with AI automation, aimed at short-form content, with
weddings and photography as the first niche. Ships on **macOS and Windows**.
Electron 44 + electron-vite + React 19 + TypeScript + Zustand + Tailwind v4.

"Fully local" here means **no per-use API cost**. It does not mean no network.

---

## Read these before planning anything

**`0.1.0-beta.2` is PUBLIC since 2027-01-01** (`docs/BETA.md`, the last dated block before its §0; tag
`v0.1.0-beta.2` on `051bf9b`). So whatever the table and the files below call "built for `0.1.0-beta.2`, not
released" is released; only the phone (Telegram) stays in the development app.

The important knowledge in this project is written down, because it came from
measurements and paper sketches that do not survive a new session.

| file | what it holds |
|---|---|
| `docs/SHEETS.md` | the planning sketches, transcribed, each with build status: the first notebook's eighteen, and the second notebook's eleven (2026-10-02: the new layout, the "sidecar" panel — a name the code must not use, it is the Python helper — the Trimmer, URL chapters, transcript cutting, Narration, Best clips; photos under `docs/sheets/`) |
| `docs/REFERENCES.md` | the reference recordings, what each was measured at, repo/CI facts |
| `docs/EFFECTS.md` | ~13,920 lines: every effect, and every ffmpeg finding that cost real time |
| `docs/WHERE-THINGS-ARE.md` | a map of the UI — read before adding a panel nobody can find (since UI Round 1, 2026-12-23/24: sixteen tiles, cards to choose from in five of them, and placing props inside Library > Props; since 2026-12-27 Narration is a tool: My words, my photos, and since 2026-12-28 My video) |
| `docs/LLM.md` | the LLM design — the plan schema, the passes, what was rejected and why, and what is built; since 2026-12-26 also how a talk is read and asked for the phone, with its measurements (`src/main/phone/reader.ts`, `holdAi`; `tests/eval/talk.eval.test.ts` runs it on the real model), how many points a video gives and how the AI says what a message wants |
| `docs/COMPARISON.md` | Forge against CapCut, Premiere, Resolve, Final Cut and the AI ad tools — every confirmed gap with its file:line, and what each runs on |
| `docs/FIX.md` | the fix list that closed those gaps — Phases A and B, both DONE, each item with what was actually built — then the agreed summary of Phase C and the record of Phase D (folded into C) |
| `docs/PLAN.md` | **the current plan: Phase C, the ad-maker** — recipes, eyes, the rhythm engine, sound design, the three.js moments engine — step by step with files, schemas, tests, render checks and an exit bar each. Read before building anything in C |
| `docs/WINDOW.md` | **the new window — its fourteen steps built 2026-10-02/03; this file is the record** — the "Shelf" of tool tiles on the left (the user says "sidecar"; the code never does), the Trimmer dock that appears on selection, the OUTPUT and EXPORT strips, the Curve tray on the timeline, the settings panel; §3 is every control's planned home (now mostly history) and each step's "As built" note says what landed and what was measured. `WHERE-THINGS-ARE.md` is the map of the result; read WINDOW.md before touching any renderer component. Its §8 is the record of **UI Round 1** (2026-12-23/24, `072cf64..0d38951`, built for `0.1.0-beta.2`, not released): cards in the Text, Colour cards, Looks, Newspaper clipping and Card ring tiles, mixed-shade colour cards, the 3D props and Depth / Parallax tiles hidden, 78 props of the app's own in seven groups, and, in §8.6, what was found by looking and the guards a new button needs (a double-click's second click landing on the control that slid under the pointer; the blank window). Its §9 is the record of **UI Round 2** (2026-12-25/26, `86e7910..e6084d3`, built for `0.1.0-beta.2`, not released): the Settings window with its six cards, and the Notepad beside the gear; §9.5 is Settings > Telegram, the phone (`d2b07aa..dfd9c61`, in the development app only, in no release) |
| `docs/BETA.md` | the plan to the beta and its record — the R steps in order, each with its Built note, the dated blocks at the top (the user's answers, the day sums, what needs the user), the beta.2 list; written 2026-09-27, and by 2026-12-08 everything through R11 is built on the build side and R12 is what is left; since 2026-12-08 the app needs nothing of the owner's on GitHub (the top block of 2026-12-08/09: the owner's storage, downloads.3dit.meme, and what waits on them); the nine small fixes of `docs/PRODUCT.md` §7 built and pushed 2026-12-09 (the top block of that date: each item, the checks, CI, what waits on the owner); **the beta is public at 3dit.meme/download and tagged `v0.1.0-beta.1` since 2026-12-10** (the block of that date: the owner installed both, the tag's run, the draft that is only the archive), so from here a change to the app ships as an update, `0.1.0-beta.2` next; the block of 2026-12-11/16 records the first site recording and the Coming soon hold on the sticker packs and the meme sounds (built for `0.1.0-beta.2`, not released); the block of 2026-12-16, later, records the detailed check and Round 1 of the fine-tuning (built for `0.1.0-beta.2`, not released); the block of 2026-12-17 records Round 2 (built for `0.1.0-beta.2`, not released); the block of 2026-12-17, later, records Round 3, undo and the keyboard (`eff991d`, built for `0.1.0-beta.2`, not released); the block of 2026-12-18 records Round 4, the timeline (`f6a44ed`, built for `0.1.0-beta.2`, not released); the block of 2026-12-18, later, records Round 5, captions and text (`5af282f`, built for `0.1.0-beta.2`, not released); the block of 2026-12-18 that follows Round 5's records Round 6, getting media in (`8c483ec`, built for `0.1.0-beta.2`, not released); the block of 2026-12-19 records Round 7, the automatic makers (`4577b36`, built for `0.1.0-beta.2`, not released); the block of 2026-12-19 that follows Round 7's records Round 8, the Library, the window and the app's folder (`3b8b1b6`, built for `0.1.0-beta.2`, not released); the block of 2026-12-21 records Round 9, smooth playback and honest previews (`eac881c`, built for `0.1.0-beta.2`, not released); the block of 2026-12-22 records Round 10, the leftovers (`0d60f11`, built for `0.1.0-beta.2`, not released); the block of 2026-12-23/24 records UI Round 1, the owner's UI list before the update (`072cf64..0d38951`, built for `0.1.0-beta.2`, not released), and its note of 2026-12-24, later, the fault the owner found by trying it (a prop with Shake exported with a square behind it; `4e8de35`), and the note of 2026-12-25, the export that failed on a filled, tilted or split clip (`0aa1b47`) and the coloured words (`28e8e97`); and the last note of 2026-12-26, a word in its own colour, a shadow and a glow on a clip, eight glow cards (`c30248e` on, not released); the note of 2026-12-25 on the sound (Split vocals and music, the volume of a part, the steady loudness, two libraries' usage reports switched off: `8c9adf9..546e5ae`, not released); the block of 2026-12-25/26 records Settings, the Notepad and the late sounds (not released), and the one after it the phone (Settings > Telegram, in the development app only: what the owner does once, its limits, what was not tried); the two blocks of 2026-12-27 record printed dots, card shapes and the posters' engine (`97fba8a..bd077d1`), then Narration's "My words, my photos" and a real sound on every prop (`19d439e..d98daab`), not released, and what comes next; the note after them, the same day, Match photos and posters on a song or a voice; the block of 2026-12-28, My video: posters and labels on somebody talking; the two of 2026-12-29, the beat read truly and Beat sync with videos; and the one of 2026-12-31, three older faults of the export and half the memory |
| `docs/TESTERS.md` | the tester guide, which is also the release's text (the release job hands it to the draft, now only the archive, as its notes, read at the tag); its words are held by `tests/testersGuide.test.ts`, so change a sentence there and in the source together |
| `docs/PRODUCT.md` | the app as it stands, section by section, written 2026-12-08 for the owner and the website (`8049a62`, `b8f6680`, `50cf8fb`): what each tile does today, what it downloads, and §7, the small fixes before the launch (items 1 to 9 built 2026-12-09, `8614c95..9e3d294`; item 10, the check list on the installed app, is the owner's). Its notes of 2026-12-24 mark what UI Round 1 changes from 0.1.0-beta.2 (sixteen tiles, the cards, the app's own props, 138 of them since 2026-12-26), with the website's sentences for that day, which need the owner's word. Read before writing anything the website or a tester will read |
| `docs/CHECKLIST.md` | the one final check list (rewritten 2026-12-08), run by the user on the INSTALLED app on both machines, once, after all the work: it replaces the mid-way lists. Bring it up to date when a build adds something they must try (UI Round 1's rows, 2026-12-24, are marked "For 0.1.0-beta.2 only") |
| `docs/POLISH.md` | the fine-tuning list of 2026-12-16: nine rounds from a read-only audit of the whole app, fixes only, no new feature; Rounds 1, 2, 3, 4, 5, 6, 7, 8, 9 and 10 are built (`a819484`, `76db1bc`, `eff991d`, `f6a44ed`, `5af282f`, `8c483ec`, `4577b36`, `3b8b1b6`, `eac881c`, `0d60f11`, for 0.1.0-beta.2, not released), each with its record at the end of its section. Round 2's follow-up (`8583167`, `5be5313`: a look, burned-in captions and their font under a Windows account with non-Latin letters) is built too, not released. Round 10 is the leftovers, what the nine rounds found and left (22 fixes, its own section), built 2026-12-22. Its section "Found after Round 10" (2026-12-24/26) lists thirty-one older faults; the first is fixed (`0aa1b47`: a clip filled into a shape, or a turned clip sticker, failed the whole export), and the fourth for words (`28e8e97`: a photo in a word that is not white came out faint); the rest are not (the likeliest to be met: rotation keyframes leave pieces of earlier frames in the export). Read before any fine-tuning work, and bring a round's state up to date when it is built |
| `docs/SECURITY.md` | the security review of 2026-12-01 and its fixes B1-B7 — what was found, what closed each, what was measured in real Electron and what was not, the after-the-beta list, **§13: the rules for new code**, and §17: the app off the owner's GitHub (the update file, the packs' fetch, the guard test, the publish script), and §18: the nine (no new channel, host or log line; the yt-dlp refresh), and §26: UI Round 1 (a colour card's second colour, the one new project field; the app's own props as files inside the app; which file a missing name may become when a project opens; and rule 18, `src/shared/localPath.ts` imports nothing), and §27: the voice splitter, and the two libraries that reported to Microsoft and Google (rule 19: ask a library first; never the mediapipe library again), and §28: Settings, the Notepad and the files 3dit made (rule 20: a new host, `fetch` or program in main gets its line in "What leaves this computer"), and §29: the phone (a stranger's messages, where the bot's key may stand, `userData/phone/`; rules 21 to 23: a key in an address, a box for a secret, a pattern run over a stranger's words), and §31 and §32: printed photos, the posters, Narration and the props' sounds (what a hosted model now also gets: the one line that is divided), and §33: Match photos (the lines and small copies of the photos), and §34: My video (the person finder, fetched without a press of its own; what the page promises), and §36: Beat sync with videos and the export in parts. Read before adding an IPC channel, a link, a request to the network, or anything that takes a path from a project file |
| `docs/MARKET.md` | the later part: templates with slots, free packs, then a store — its prerequisites, rights rules, money and risks. Not current work |
| `docs/STACK.md`, `docs/SIDECAR.md` | architecture and the optional Python capabilities |

Before re-measuring something against ffmpeg, check whether `EFFECTS.md` already
did. Before proposing what to build next, read `SHEETS.md`.

---

## How to work on this

**Measure, do not assume.** Every ffmpeg capability in this project was probed
against the bundled binary before being relied on, and the assumptions that were
*not* probed are where the bugs came from. If you are about to say "ffmpeg
supports X", run it first.

**Regression tests must be mutation-checked.** Write the test, then put the bug
back and confirm the test fails. This is not ceremony: **four separate tests in
this project were found asserting the broken behaviour they were meant to
guard.** A test that passes against the reintroduced bug is worse than no test,
because it certifies the bug.

**And check what your anchor matched.** Three separate times, a mutation or an
assertion landed on the wrong occurrence of a string that appears more than
once — and every one of them *looked* like it had worked:

| anchor | found | meant |
|---|---|---|
| `const shift = frames - already` | `addTransition` | `crossfadeAt` |
| `toContain('width,')` | the function's arguments | the asset repoint below them |
| `store.indexOf('bakePaperSequence(')` | the first of **two** call sites | both of them |

The last one shipped a test that passed with the bug reintroduced. So: before
trusting a string anchor, count the matches. Use `matchAll` and assert over
every site, or anchor on text that is unique, and prefer a whole ordered shape
to three loose substrings.

**Never pipe a test run into a filter and then act on the result.**

    npm test | grep -E "Tests |FAIL" && git commit ...   # WRONG

That commits over a red suite, every time. The exit code belongs to `grep`,
which matched, so the chain continues however many tests failed — and it did:
a commit went out with three failures and was pushed. Write the output to a
file, check `$?`, then read the file.

**In a clone whose `node_modules` is a link, run vitest with `--cache=false`**:
its cache is written inside `node_modules`, which is the other checkout's.

**And an assertion that breaks when the guarded thing is done RIGHT is not a
guard.** Three tests pinned the exact contents of a list — `c.text || c.solid
|| c.title || c.paper` — and failed the moment a fourth self-drawing kind was
correctly added to it. Assert MEMBERSHIP of the thing under test, not the whole
snapshot, and mutation-check that the relaxed version still catches its
original bug.

**A green suite does not show a window that cannot start. Look at the running
app before every commit.** On 2026-12-24 a build was about to be committed
with typecheck clean, 10,165 tests green, two reviews and two fix runs behind
it, and the app's window came up blank. `assetPath.ts` had begun to import
`localPath.ts`, which imported one sentence from `errorText.ts`, which imports
`sidecar/helperPython.ts`, which imports `assetPath.ts`: a ring (five files,
with `logText.ts`, which `errorText.ts` was already tied to).
The page enters that ring at `errorText.ts`, so `localPath.ts` read its import
before it was set ("Cannot access 'PLAIN_FILE_NOT_LOCAL' before
initialization"). Under vitest the same constant is silently `undefined`, and
only when `errorText.ts` is the first file read, so nothing failed. It was
found by opening the harness page. So: open the harness page (and, for a
change under `src/shared` or `src/main`, `npm run build` and the built app in
real Electron) before a commit, not only before a push.
`tests/importRings.test.ts` now refuses a NEW ring of files that import each
other anywhere under `src`, and holds `src/shared/localPath.ts` to importing
nothing: both sides of the IPC read that file, and so does `assetPath.ts`.
If it names a ring, move what is shared into a file that imports nothing, or
make the import `import type`.

**The user's settled decisions.** Licensing and sourcing questions for the
models and tools this project uses have been decided. Do not reopen them, and do
not flag `yt-dlp` — it is an accepted dependency here.

---

## The constraints that actually bite

**Two different ffmpegs.** `@ffmpeg-installer` ships a different build per
platform, and the Windows one is not a release:

| platform | package | build |
|---|---|---|
| macOS arm64 | 4.1.5 | `92718-g092cb17983` — reports 4.4 |
| win32-x64 | 4.1.0 | `20181217-f22fcd4` — **master, 17 Dec 2018** |

So the floor is a **date, not a version**: a filter or option is safe if it was
*merged* before **2018-12-17**, whatever release first carried it. `tpad` first
ships in 4.2 and works fine on Windows because it merged in October 2018.
`anullsrc:d`, `adelay:all` and `amix:normalize` all merged later and kill every
render there. `tests/oldestFfmpeg.test.ts` enforces this locally; `EFFECTS.md`
§25 has the history.

And in a `geq` no pixel may keep a number (`st`/`ld`): the Windows build shares
one set of variables between its threads, so the picture comes out as noise
there and right on the Mac (2026-12-26, `docs/EFFECTS.md` §80). Only what every
row stores the same, a curve of `T` at `X` = 0, is safe.

And `tmix` gives its first mix one frame later there: a chain that counts on
which frame comes first tells it by its clock, never by its number (2026-12-28,
`calm` in `src/shared/render/dotsFilm.ts`, `docs/EFFECTS.md` §87).

**Filtergraph path escaping is not uniform.** Measured, not guessed:
`, [ ] ;` need one backslash, `: =` need two, `'` needs three, space needs none.
One backslash on a colon eats the Windows drive letter. See
`src/shared/captions/timeline.ts` and `tests/integration/filterPath.int.test.ts`.

**A palette PNG loses its clear part wherever ffmpeg converts it by itself.**
The app's own 138 props are palette PNGs (`pal8`), and so are many logos. A
filter that takes no `pal8` (zoompan, tpad) makes ffmpeg choose the format,
and for a palette picture it chooses one with no alpha: the clear part is
exported as the colour hidden under it, while the preview, which draws the
file itself, looks right. A still's chain is safe after its
`format=yuva420p`; a filter placed BEFORE that line needs `keepClearParts`
(`src/shared/render/plan.ts`) to know about it, and a new job that hands a
picture to ffmpeg has to be tried with a palette picture and a move on it.
Found by the owner's export on 2026-12-24, not by a test: `docs/EFFECTS.md`
§71, `tests/integration/palettePng.int.test.ts`.

**In a filter graph every label is read exactly once, and two streams that
meet must be one size.** ffmpeg refuses the WHOLE export otherwise, not the
clip. So in `src/shared/render/plan.ts` a shape (a mask, a wipe, a sticker's
cut-out, a filled clip's word) is built where it is used, at that clip's box,
and anything that changes a clip's size (a turn, a punch-in) comes after the
shape or is scaled back to the box before it. A text test of the graph shows
none of this: a new kind of clip or shape goes through ffmpeg small, turned,
split and deleted (`tests/integration/matteShapes.int.test.ts`,
`docs/EFFECTS.md` §72).

**Never seek a file to 0, and never open a compressed sound at the cut.** `-ss
0` loses an AAC's first packet: 10 ms muted on the Mac, and on the 2018 Windows
build all the rest 21 ms early. A sound file opened inside starts with a hole.
`openedAt` and `trimOpened` in `src/shared/render/plan.ts` do both; a new job
that cuts sound uses them. And raw samples carry no clock: a sound that starts
late, read back raw, looks as if it starts at 0 (`docs/EFFECTS.md` §75).

**The preview and the file draw a shape by two rules.** A new shape, edge or
shadow gets a test that lays one over the other pixel by pixel, against ffmpeg
(`tests/renderer/maskOnScreen.test.ts` is the pattern): on 2026-12-26 five
older differences were found the first day somebody compared them. And a drag is
heard on the window (`followPointer`, `src/renderer/src/drag.ts`), never on what
was pressed: React draws that anew when it moves to another parent, and the
drag's release is lost with it. `docs/EFFECTS.md` §79, §80.

**An export may be made in parts** (2026-12-29, `src/shared/render/parts.ts`, `docs/EFFECTS.md` §90): a part is a
marked range that can begin inside any clip. So whatever a new kind of clip or effect counts from the clip's
first frame has to be right there too: it goes into `tests/integration/partBorders.int.test.ts`, and into
`leftOut` (`plan.ts`) as something that is made whole when it draws a frame out of the one before. A new option of
`RenderRequest` goes to every part. And every clip is open from an export's first frame to its last, so what
a new kind holds in memory is told to `filesOf` in `parts.ts`.

**A film's file is longer than its picture, and its sound is an input of its own** (2026-12-29, `docs/EFFECTS.md`
§91). Whatever draws a film opens it through `openFilm` or `openLate` with its end (`endOf`), never by an `-ss` of its own:
behind the last picture there is none, and `tpad=stop_mode=clone` with nothing to repeat ends ffmpeg itself. Its sound comes
from `filmSounds`: one input giving both took twice the memory. A new kind of clip goes into
`tests/integration/filmEnd.int.test.ts`.

**A player in the preview is sent to a place only through `playersInStep.ts` (playing) or `stoppedSeeks.ts`
(stopped).** A jump has no picture until it is over; put right by a jump at every frame, forty clips were black
for half of their second play, and no test showed it: measure it in the real app. And the preview's clock is read
after the drawing, never before it: to the players an old clock is one that was moved.

**A test may not lean on the library.** `assets/` is not in the repository but
for `app_props`, `app_sounds` and `fonts`, so a picture from it is there on this Mac and
missing in CI: draw it in the test.

**Windows filename rules.** `< > : " | ? *` are illegal, plus trailing dots and
spaces and the reserved names (CON, NUL, COM1-9…). This has bitten a committed
file, a test fixture, and is a live risk anywhere a filename is built from a
user's data — `Bride 5:30pm.jpg` is an ordinary wedding filename.

**Assert on the basename, never the path.** The corollary, and it has its own
scar: `expect(path).not.toMatch(/[<>:"|?*]/)` was written to prove no illegal
character from a title reached a filename. Every absolute Windows path carries
a drive-letter colon, so it could never pass there — and no `/Users/…` path has
one, so it passed unconditionally here. Wrong in both directions at once, from
the same confusion the escaping rule above already records: **a drive-letter
colon is not content.** If an assertion is about a *name*, take `basename()`
first.

**A path ending in a separator is not portable.** `writeFile('…/dir/', '')`
throws on macOS and SUCCEEDS on Windows, creating a file where a directory was
about to go. A `.catch(() => undefined)` around setup turns that into dead code
on one platform and a landmine on the other.

**Spawning.** Every `execFile` of a bundled binary in `src/main` passes
`windowsHide: true`, and so do the two system programs main starts
besides taskkill: cmd.exe for a fonts folder's short path
(`src/main/render/shortPath.ts`), started by its absolute path, and, since
Round 6 (2026-12-18), `/usr/bin/sips` for a Mac's HEIC photos
(`src/main/imports.ts`), started by its absolute path too. A packaged
Electron app has no console of its own, so each console-subsystem child
without it opens a visible window.

**A path, a link and a failure each have one door.** Since the security fixes
of 2026-12-03 (`docs/SECURITY.md`): a path that came from a project file or
from the page goes through `isLocalAbsolutePath` (`src/shared/localPath.ts`)
before main touches it; a link is opened only by the window guard
(`src/main/windowGuard.ts`: https, and the one mail link of `src/shared/contact.ts`,
compared whole), never by a new `shell.openExternal`;
a request to the network is main's alone (the page's own policy refuses it);
a request to Telegram is made only in `src/main/phone/telegram.ts`, because the
bot's key stands in the address of every one: it hands on a result or a short
code, never what it caught, whose words may hold that address;
and a failure shown on screen goes through `plainError` or `caughtError`
(`src/shared/errorText.ts`), whose sites `tests/renderer/plainErrors.test.ts`
counts. Since 2026-12-03 main also writes a log (`src/main/log.ts`,
`userData/logs/main.log`) that a person can send with Help > Report a Problem:
whatever a new `console.error` or a thrown message carries lands in that file,
so never put a caption, a brief or a model's answer in one. Keys, media file
names and the person's folders are taken out of every line
(`src/shared/logText.ts`), but that cleaner has known gaps (a title, a name
with spaces) and is not a licence to log anything more. `src/main/menu.ts`
opens no link, and neither does the Report card (it has none since 2026-12-08):
the page's one `window.open` is Download (the update bar's and Settings >
Updates', `UpdateBar.tsx`), and like the https links in Settings' sentences
it goes through the window guard.

**Posters, prints and the props' sounds each have one door** (2026-12-27).
A poster is only ordinary clips, laid by `src/shared/posters/`; a new design is
a row in its `layouts.ts` and no code names one. A picture is cut out or
printed only through `src/main/cutouts.ts`. Every `new FontFace` passes
`faceWeights(family)`. A new way of putting clips on the timeline calls
`withPropSounds` as its last step, inside the same update; and a new kind of
audio track the app makes by itself is left out of `trackCount`, `buildTrack`
and `stackedSlot` (`src/shared/timeline.ts`), or it takes a picture's room and
a person's song lands on it. An edit that closes or opens a gap along a track
goes through `push` in `store.ts`, or a poster, which stands on many tracks,
is torn apart. A song under posters is read through `songsWhole` (they may have
ended it) and its other times, clips of the app's own with the rule
`posters.song`, are not the person's (`isAgain`, both in
`src/shared/posters/songWhole.ts`). After a change to any of this run
`tests/renderer/postersWalk.test.ts` first: it presses at random and found what
no single test had.

**A talk is the second list of posters, and its captions have one divider**
(2026-12-28, `docs/WINDOW.md` §8.9). `Project.posters` is what was typed, read
through `typedView`; `Project.talk` is what somebody says in a video, read
through `talkView`; written back through `fromTypedView` and `fromTalkView`.
What 3dit puts of a line on the screen by itself is asked of `surelySaid` and
`mayShow` (`src/shared/posters/gets.ts`; null: nothing). The words of a talk
are divided into caption cards only by `captionsTold`
(`src/shared/captions/timeline.ts`), for the window, the drawn export and the
burned-in one; a new caption route asks it and `underTheChin`, and passes on
`oneRow`. What runs at every frame, or at every step of a drag, is kept by its
clips. After a change here run `postersWalk`, `talkWalk`, `myVideoWhole` and
`tests/talkRest.test.ts`. Whoever reads a talk's words passes
`project.talk?.pauses` to `wordsHeard`, or a word beside a pause that was cut is
missing; and an edit that closes every track at once gives `push` its third
argument (`closeUp`, `docs/WINDOW.md` §8.9).

**What a component asks the store in a selector is the same object while
nothing changed.** A list or a row made anew at each look repeats the drawing
without end and takes the window down. It happened twice in one night in
Narration with every test green; only driving the page showed it.

**The renderer has no `node:path`.** Join asset paths with
`src/shared/assetPath.ts`, never a template literal — the two sides of the IPC
have to produce the same string or every path comparison silently fails on
Windows.

---

## Commands

```
npm run dev         # electron-vite dev
npm run typecheck   # both tsconfigs
npm test            # vitest, integration tests included
npm run build       # electron-vite build
npm run pack:win    # electron-builder — must run ON Windows, see below
```

CI runs typecheck, the **full** suite including the ffmpeg integration tests,
and the build, on **Windows and `macos-15`** for every push (macOS came back
to the push on 2026-10-16 with the AI helper's pack: the repo is public, so
the minutes are free; it was `macos-14` until GitHub retired that image on
2026-11-02, so the pack's macOS 14 floor now runs on no CI machine). After the suite, both runners install the AI helper's
pinned pack for real (or check the week's cached one again), probe every URL
it pins, run the helper's suites from inside it, and run `pip check`; Windows
also lists the pack's native imports (`docs/CLIPS.md` §3a.6). The installers
are built only on a manual run or a tag, on `windows-latest` and `macos-15`,
where the Mac app's signature is checked; a pushed `v*` tag that equals
`v` + `package.json`'s version also makes a DRAFT pre-release (the `release`
job, `docs/PACKAGING.md`), which is now only the archive: a version reaches
testers when `scripts/publish-downloads.mjs`, run by hand from the user's
Terminal, has put the two installers and then `latest.json` on the user's
own storage, downloads.3dit.meme. From beta.2 on, the user's download page
must link the new files before that run (`docs/PACKAGING.md`, release day);
the session may put packs, installers and `latest.json` there, and anything
else on the user's Cloudflare needs their word. Nothing publishes itself. A commit that touches only
docs or `*.md` starts no run (`paths-ignore`). **Read the result after every
push**: it is at
github.com/spyki-a/forge/actions (the `gh` CLI cannot reach GitHub from the
sandbox), and a failure's message is in its annotations without signing in:
`curl` `api.github.com/repos/spyki-a/forge/actions/runs?head_sha=<the FULL
40-character sha>` (a short sha finds nothing), then
`…/check-runs/<job id>/annotations`. The job's log needs admin rights (403),
so a run's own test totals cannot be read that way. Reading CI through
`api.github.com` works only while the repository is public (it is today;
the user will make it private later).
CI was red on Windows for a day in B3 before anyone looked. The integration tests are
in CI deliberately: a runner's `D:\a\forge\forge` path is exactly the shape that
breaks filter arguments.

**Packaging works** — `electron-builder.yml`, and a CI job that builds an
installer on each platform and uploads it as an artifact. A CI-built Windows
installer has been installed and run successfully on the Surface. Read
`docs/PACKAGING.md` before touching it; three paths in `src/main` only resolve
because that config puts something where they look, and none of them can fail
in development.

**Each platform must build itself.** `@ffmpeg-installer` ships its binary as an
optional dependency per platform, so `npm ci` on a Mac installs only
`darwin-arm64` — `npm run pack:win` from macOS yields an installer with no
ffmpeg at all, and the app greets the user with `assertBinaries()`'s dialog.
Get the Windows installer from CI, or build it on the Surface.

The Mac build is signed ad hoc (no Apple Developer ID, not notarised), and
the Windows build is unsigned. On screen the app is `3dit` (`APP_NAME`,
`src/shared/appName.ts`), version `0.1.0-beta.2` since 2026-12-31 (the public
one too since 2027-01-01; the next update needs a higher number in
`package.json` first), app id `meme.threedit.app`;
the repository, `package.json`'s name and the code still say forge. An
installed app keeps its data in a `3dit` folder, the development app in
`forge`.

---

## A fresh Windows checkout

Four things the repo cannot install for you. `npm ci` exits 0, reports 0
vulnerabilities, and is not finished.

| missing | what you actually see | fix |
|---|---|---|
| Electron's binary | `node_modules/electron/dist/` empty. npm 11's allow-scripts gate withholds the postinstall, and its warning names only `electron-winstaller` and `esbuild` — **never `electron`**. `esbuild` needs nothing; its platform package ships the exe | `node node_modules/electron/install.js` |
| Visual C++ Redistributable | *Cannot find native binding … npm bug 4828*, from `@electron-internal/extract-zip`. The message is wrong — `index.win32-x64-msvc.node` is present and bundled. `vcruntime140.dll` is not, so `dlopen` fails | `winget install Microsoft.VCRedist.2015+.x64` |
| a real Python | the twenty sidecar tests fail with `SidecarError: The AI helper stopped (code 9009)` — and since 2026-10-08 so do `tests/integration/sidecarMedia.int.test.ts` and three tests in `tests/oldestFfmpeg.test.ts` that fetch the helper's own ffmpeg argv through its interpreter (it said "sidecar" before 2026-10-03; on screen the Python process is now "the AI helper", because the user's "sidecar" is the left panel). 9009 is Windows for *command not found* — `python` resolves to the Store App Execution Alias stub, which is not an interpreter | `winget install Python.Python.3.12` |
| `FORGE_PYTHON` | still 9009 if `python` on PATH is the Store stub. Since 2026-10-14 (`docs/CLIPS.md` §3a.2) the order is `src/shared/sidecar/helperPython.ts`'s, and `client.ts` has no fallback of its own. **In development** (`npm run dev`, the tests): `FORGE_PYTHON`, then `sidecar/.venv`, then a dev pack the app installed under `userData/python-dev/` (its own root, so the dev app never touches an installed app's pack), then `python` on Windows and `python3` elsewhere. **In a packaged app**: the pack the user installed from Settings (`userData/python/<n>/`), then `FORGE_PYTHON`, the escape hatch when no pack is installed, then nothing: it never runs a PATH Python. So an installed app on the Surface keeps using the `setx` interpreter only until Install is pressed there, and its row says "used instead of FORGE_PYTHON once installed". With python.org's Python installed, `python.exe` is found and nothing more is needed; set this only when `python` is the stub. The tests reach an installed pack with `FORGE_HELPER_PACK=<userData>` instead | `setx FORGE_PYTHON "…\Python312\python.exe"` |

The first two are independent, by elimination: a clean `npm ci` with the runtime
already present still produced no `electron.exe`, and the manual installer still
failed without it. Fixing either alone leaves you stuck.

**The Electron one is not first-run setup — it recurs.** Every `npm ci` (and,
measured on the Mac on 2026-12-03, an `npm install` that changes Electron's
version) in this
repo drops that binary again, silently, with a zero exit code, and not only
on Windows: CI's `macos-15` runner lost it too (2026-12-08), so the test job
there runs `node node_modules/electron/install.js` before the suite. Check
`node_modules/electron/dist/electron.exe` before trusting an install, and before
`npm run pack:win`, which needs it and will not tell you why it failed.

**The sidecar needs only a bare interpreter**, not `requirements.txt`. CI runs
`setup-python` with no `pip install`, and the twenty tests include "reports a
missing capability as degraded rather than crashing" and, since 2026-10-08,
"every optional method is a capability or degraded" — a module that cannot
import is withdrawn whole (`sidecar/forge_sidecar/media.py` is stdlib-only at
import for the same reason). Install the requirements when you want the
capabilities, not to get the suite green. (CI's later steps run the
capability suites again from inside the installed pack, where a pack that
does not run fails them rather than letting them skip, and
`sidecarMedia.int`'s Python cases may skip nothing; `npm test` itself stays
on the bare interpreter.)

Each of these reports something other than its cause. None is discoverable by
reading the code.

---

## Working across two machines

The repo is the only thing shared between the macOS and Windows checkouts —
conversations and per-machine memory do not travel. Pull before starting, push
before switching, and do not edit the same files from both at once.

`.gitattributes` normalises line endings (`* text=auto eol=lf`), so a fresh
Windows clone should show a clean `git status`. If it does not, stop and work
out why before committing anything.

**Git works on both machines now.** The macOS sandbox used to block writes to
`.git/`, and this file said so for a long time after it stopped being true —
the constraint was taken as permanent and never retested. `git pull` and
`git commit` both work here. Retest a documented limit before planning around
it. That machine has no global git identity,
so `user.name` and `user.email` are set per-repo there — check `git config
--local --list` if a commit lands under the wrong name.
