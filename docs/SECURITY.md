# Security — the review of 2026-12-01, what closed it, and the locks new code goes through

The record of the security review held before the beta (2026-12-01,
read-only), of the fixes for its seven before-the-beta findings, B1 to B7
(nine commits, `679786b..9d51c68`, 2026-12-03), of the session's probe in
real Electron, and of the Electron and sharp updates (`cbf64db`). Written
2026-12-03, docs only, at `cbf64db`.

Read it before adding a window, a page, a channel the page calls, a kind of
file the preview shows, a link, a request that carries a key, or anything
that reads a path or a number out of a project. §13 is the short form.

None of this makes the app secure. It says what was closed, at which
commit, which test guards it, what was measured against what was only read,
and what is left (§10, §11). The builds are still unsigned. You have tried
none of it in the real app, on either machine.

(2026-12-03, later: §15 adds what the log file, Report a Problem and the
update notice changed, `cae2057..075df5c`, at `075df5c`; §11 and §13 carry
dated additions for them. You have tried none of that either.)

(2026-12-08: §16 adds the log's file names, the receiver (deployed), the
setup card, the pack and the signing, `e35b5a7..81aab0a`. The Mac build is
signed ad hoc and not notarised, the Windows build unsigned; neither
signature has been read on a packed app. You tried some of the check list
of 2026-12-03 on the Mac, "they worked", and none on Windows.)

---

## 1. What was reviewed, and how

**The review** was the session's own, read-only, on 2026-12-01 (a
workflow: one reader per surface, a second reader checking every finding,
then a ranking). It changed no file. Your ask, the tool you named and why
it was dropped are in `docs/BETA.md`, the block "2026-12-01, later", item
(9). The six surfaces, by the review's names: **window-and-page** (the
editor's window, what a page in it can do), **the-bridge** (the channels
the page calls in main), **child-processes** (ffmpeg, ffprobe, yt-dlp, the
AI helper and how they are started), **files-from-strangers** (a project,
a look, a media file from someone else), **secrets-and-network** (the
saved keys, every request the app makes) and **build-and-supply** (the
installers, CI, the pinned downloads, the lock file).

Its ranked list: **seven to fix before the beta**, B1 to B7 (B1 and B3 high,
the other five medium; about 17 hours with their tests, by the review's
estimate), a list for after the beta, a list accepted as is, and the
claims its readers made that the ranking refuted (§11). Its headline, in
short: no server, no shell, downloads checked against fixed hashes, and
an editor page that cannot send data anywhere; two serious holes (a drop
that replaces the editor with a stranger's page, B1; a project that makes
ffmpeg write a file of the sender's choosing on Export, B3).

**What the review did not do, by its own "not reached" list:** it ran no
drop in the dev app (Chromium navigating on an uncancelled drop was read
from Electron's documented default); it ran the B3 injection on the Mac's
bundled ffmpeg only, not the 2018 Windows build; it did not measure whether
Windows sends the login hash for a share probe; its fuzz did not reach the
drawn-clip specs, the reframe crop expressions, the depth values, the voice
presets or the other graph builders; it did not read whether the bundled
libass takes a `[Fonts]` section, whether Electron 44's fetch drops the
key on a redirect, the installer's behaviour on a junction, the PE flags of
the 2018 `ffmpeg.exe`, the GitHub repo settings or the newest Electron 44.x;
it did not run whether `mshta` runs script inside a saved project's JSON,
nor read how macOS TCC treats an ad-hoc bundle run as node, the mode
Electron gives the app's data folder, Hugging Face's LFS hash checking,
the AI helper's own handling of the media it is given, or the packaged
Windows app's working folder; it did not check the arguments of the 87
IPC handlers beyond those its reports name; and it left `npm audit` to the
session (its result is in BETA.md's item (9)). The two fuzzes it did run
were over the project's leaves into `buildRenderPlan` (about 70 and 82
leaves, the review's figures). (Beyond its list, the record's own
statement: the builds are unsigned and no one outside the session has
tested them.)

**The fixes** were a workflow on 2026-12-03 (four pieces, each a builder,
two critics and a fixer, then a whole review with two critics and a
fixer), then checked and pushed by the session the same day. 58 files,
+5093/-122. §14 is what the session read for the whole.

---

## 2. B1 — the window stays the editor

**Found.** A file or a link let go anywhere outside the three drop areas
(the Upload panel, the picture, the timeline) was opened by Chromium in
place of the editor, and the preload runs again in whatever document the
window holds, so that page got `window.forge`: every file the app can read
(the saved key included) and every channel. At `baa41a0`: the window at
`src/main/index.ts:85` with its preload at `:95`, no `will-navigate`,
`will-frame-navigate`, `will-redirect` or `web-contents-created` anywhere
in `src`; the only hook `setWindowOpenHandler` at `:225`; only the drop
areas cancel a drag, and the Upload panel's window `drop` listener
(`MediaPool.tsx:574`) never does; `contextBridge.exposeInMainWorld` at
`src/preload/index.ts:593` with no check of the page; the editor's CSP a
meta tag (`src/renderer/index.html:6-9`), gone with the document. The
development address was read in a packaged app too (`index.ts:218`, `:230`;
`graphics/frameServer.ts:41`, `:96`), and every web permission a page asked
for was granted (no permission handler).

**What closes it** (`679786b`, `0b359be`). The rules are pure functions in
`src/shared/windowGuard.ts`; `src/main/windowGuard.ts` only wires them.

- **Every webContents**: `guardEveryWindow(app, pages, openExternal)`
  hangs `guardWebContents` on `app.on('web-contents-created', …)`, called at
  module level in `src/main/index.ts`, before any window exists, so the
  editor's window, the hidden graphics window and any later one (DevTools'
  own included) carry it. `guardWebContents` refuses `will-navigate`,
  `will-frame-navigate` and `will-redirect` to anything
  `isAllowedNavigation` refuses, and logs `[forge] a navigation away from
  the editor was refused` (no address in it).
- **The app's pages**: `appPages(editorFile, graphicsFile, devUrl)` returns
  `editor` (the built `index.html`, plus the dev server's when there is
  one) and `all` (the editor's and the graphics page's). `pageKey` is a
  page's identity: a `file:` address must name no machine other than
  `localhost` (`file://host/…` is refused) and its decoded path is
  compared without regard to case; an `http:`/`https:` page is its origin and path, `/` counting as
  `/index.html`; the query and `#` do not count; anything else (`data:`,
  `blob:`, `about:`, `javascript:`, `forge-media:`, a custom app's
  address) is no page of ours.
- **The development address**: `devRendererUrl(isPackaged, value)` answers
  null when packaged, or for an empty value. Every read of
  `ELECTRON_RENDERER_URL` in `src/main` goes through it, three sites:
  `index.ts:27` (then `devUrl` for DevTools and `loadURL`) and
  `graphics/frameServer.ts:43` and `:95`.
- **The drop guard**: `installDropGuard(document)` in
  `src/renderer/src/main.tsx`; `refuseStrayDrag` (`src/renderer/src/dropGuard.ts`)
  listens for `dragover` and `drop` on the document in the bubble phase,
  after the three drop areas' own handlers, and only for an event none of
  them took (`defaultPrevented` false): `preventDefault()`, `dropEffect
  'none'`. The text-box exception: words or a link dragged into a box
  someone can type in (`isTextBox`: a `TEXTAREA`, an `INPUT` of type `''`,
  `text`, `search`, `url`, `email`, `number`, `password` or `tel`
  (`TEXT_INPUT_TYPES`), not read-only, not disabled, or an editable block)
  are left to the browser, which types them; files are refused even there;
  a slider, a check box, a colour well, a button or a read-only box is
  refused like anywhere else (`0b359be`).
- **Web permissions**: `guardPermissions(session.defaultSession, pages)`,
  first thing in `app.whenReady`. `permissionAllowed` grants only `media`
  whose types are all `audio`, and only to an editor page;
  `permissionCheckAllowed` answers Chromium's quiet check the same way
  (`media` from an editor page unless the type is `video`). Everything
  else is refused. The renderer's only web-permission user is the
  voice-over's `getUserMedia` (audio); full screen and Cut, Copy, Paste are
  the menu's roles, which ask no page permission.

**Tests.** `tests/windowGuard.test.ts`: the rules alone (a dropped file, a
dropped page and a dragged link refused; a page of the same name on
another machine or beside the app's own refused; the app's pages allowed
as loaded; the dev server only when not packaged; the permission rules).
`tests/windowGuardMain.test.ts`: the real handlers on a stand-in app and
webContents, the three events fired with `file:`, `https` and
`forge-media` addresses; the permissions through the real handlers; and
the source: the guard registered before the first window and the
permissions once ready, every mention of `ELECTRON_RENDERER_URL` in main's
code preceded by `devRendererUrl(app.isPackaged, process.env.` (at least
three, so a scan that matches nothing fails). `tests/renderer/dropGuard.test.ts`:
real `Event`/`EventTarget` dispatch: a stray files or link drag refused, a
drop area's `copy` left as it set it, the text-box exception never covering
files, a link on a slider, check box, read-only or disabled box refused,
not registered for capture, installed once by `main.tsx`.

**Measured** (the session's probe, §14 has what it is): from a page of the
probe's own in the built shape (`file:`) and the development shape
(`http://localhost`), on Electron 44.3.0 and 44.12.1, on the Mac:
`location.href` to a local file, to a web page and to a `forge-media`
address, and a form sent to a web page, each left the page where it was
and the guard logged its refusal (from the http page the move to a local
file was stopped by Chromium itself before the guard, no guard line);
`location.reload()` still reloaded; the detached DevTools still opened
(`devtools://devtools/bundled/…`) with the guard on its own contents and no
refusal logged; `navigator.permissions.query` read microphone `granted`,
camera `denied`, notifications `denied`, clipboard-read `denied`. **Only
read**: a real file dropped from Finder or Explorer (the probe drove the
same navigations by script); a voice-over recorded under the new rule; a
packaged build started with the development address set; the editor's own
page; anything on Windows. The critic's walk of every navigation route
(drop, link click, `location`, form, meta refresh, `window.open` with
`_self` and `_blank`, redirect, sub-frame, `data:`/`blob:`/`javascript:`/`about:`,
look-alike `file:` and dev addresses) was a reading of the code and of
`electron.d.ts`, with seven mutations of its own.

## 3. B2 — a link opens in the browser only when it is https

**Found.** A page's request to open a link went to `shell.openExternal`
whatever its kind (`file:`, `smb:`, a custom app's address, which on
Windows can start a program): `src/main/index.ts:225-228` at `baa41a0`. And
the page had an unused "open any path" method: `'shell:open'` →
`shell.openPath` on any string (`src/main/ipc.ts:1853`), exposed as
`openPath` (`src/preload/index.ts:584`, `src/shared/types.ts:136`, the stubs
`fallbackBridge.ts:38` and `harness/bridge.ts:1833`). No caller used it.

**What closes it** (`679786b`, `0b359be`; *since 2027-01-01 one mail link passes too, §37*). `linkToOpen(address)`
(`src/shared/windowGuard.ts`) answers the link for an `https:` address with
a host and null for anything else (`file:`, `smb:`, `http:`, `mailto:`,
`javascript:`, a custom app's). The one window-open handler is the guard's
(`guardWebContents`): it hands `linkToOpen`'s answer to `shell.openExternal`
and always returns `{ action: 'deny' }`, so the window itself never opens;
the per-window handler that stood in `createWindow` is gone (a later
`setWindowOpenHandler` would replace the guard's). The channel was removed
at all five sites: the `'shell:open'` handler, the preload's `openPath`,
its type, and both stubs. Show in Finder (`'shell:reveal'`,
`showItemInFolder`) stays. Main hands the system a link in two places
only: the guard (https only) and the Help menu's fixed
`https://github.com/spyki-a/forge/issues` (`src/main/menu.ts:287`).

**Tests.** `tests/windowGuard.test.ts`: nothing opened for `file:`,
`file://host`, `smb:`, `ms-msdt:`, `search-ms:`, `vscode:`, `javascript:`,
`http:`, `mailto:` or a bare Windows path; an https link opened.
`tests/windowGuardMain.test.ts`: through the real handler a spy
`openExternal` is called with the https link only; "hands the system a link
in only two places" (every `openExternal` in `src/main` is the guard's
hand-off in `index.ts`, the guard's call with `linkToOpen`'s value, or a
quoted https literal in `menu.ts`); "has no window-open handler but the
guard's" (one `.setWindowOpenHandler(` in `src/main`).
`tests/renderer/noOpenPath.test.ts`: the real preload has no `openPath` and
its `revealPath` still invokes `'shell:reveal'`; no file under `src`
mentions `openPath`, `'shell:open'` or `shell.openPath`.

**Measured** (the probe): `window.open` of a `file:`, an `smb:`, a plain
`http` and an `https` address, and a click on an https link with
`target="_blank"`: no window opened, and only the two https addresses were
handed on (to the probe's stand-in for the system browser). **Only read**:
the Settings panel's links and Help → Report an Issue in the real app.
(2026-12-08: Help → Report an Issue is gone; its link is a line in the
Report card, opened through the guard, §16 (b). Later that day, `bb480c7`,
that line went too: the card opens no link, §17 (b).)

## 4. B3 — a value of the wrong kind never reaches a filter

**Found.** `deserializeProject` checked only width, height and fps
(`src/shared/project.ts:170` at `baa41a0`) and spread the rest in as
written, so a field that is a number by its type could be text. The plan
pasted two such fields into the filtergraph: a clip's turn
(`src/shared/render/plan.ts:482`, `rotation ?? 0`, then `rotate=` at `:682`)
and the sample rate (`aresample=` at `:2172`, `sample_rates=` at `:2299`,
`anullsrc` at `:2350`). Text such as
`0,metadata=mode=print:file=…` added ffmpeg's `metadata`/`ametadata` filters
of the sender's own, which write a file of their choosing on Export (a
startup script, a shell start-up file) while the export finishes normally.
The review measured that on the Mac's bundled ffmpeg (at `68eb193`, on a
lavfi input with the same filter chain). A
model's answer cannot reach these fields (every Director, automation and
sound writer sets literal numbers; refuted in the ranking).

**What closes it** (`0b86823`, `df32ea7`).

- **At the door**: `sanitizeProject` (`src/shared/project/sanitize.ts`),
  called by `deserializeProject`, which both doors that read a project from
  a file use: `'project:open'` (`src/main/ipc.ts:1763`) and
  `'project:recover'` (`:1701`). It walks the project's shape: a number is a
  finite number within ±`Number.MAX_SAFE_INTEGER` (`BIG`; a graphic's seed
  is a 32-bit number), a field with a fixed set of values holds one of them
  (the sample rate one of the twelve `SAMPLE_RATES`, 8000 to 192000, or
  48000), a yes-or-no is a boolean. A number outside its field's range is
  brought to the nearer end (`num(min, max)`: volume and speed never below
  0); a list item or a table entry of the wrong kind is dropped, the rest
  kept in order. A present value of the wrong kind
  becomes the field's default when the field is required and is removed
  when it is optional; an absent field stays absent; a field it does not
  know is kept; a value already right is left byte for byte, so a project
  this app saved opens exactly as it was saved. A `__proto__` key in a
  table is never taken. A caption face or colour is held to the look
  importer's own rule (`isFontFamily`, `isCaptionColour`, now exported by
  `src/shared/look.ts`) and dropped when it fails.
- **Where the text is written**: `filterNumber(value, fallback)`
  (`src/shared/render/filterNumber.ts`) gives back a finite number or the
  fallback, never text. Used at `plan.ts:696` (`rotate=`, fallback 0),
  `:1064` (`sampleRate`, fallback 48000, read at all six of its sites:
  `delaySamples`, `aresample=`, `voiceFilters`, `sample_rates=`, `anullsrc`,
  `loudnessFilters`) and `:1068` (`fps`, fallback 30; the builder's leaf
  walk found fps injectable without the loader). The caption file:
  `buildAss`'s style line writes a face only if it holds no control
  character, comma, brace or backslash (`assFamily`; else the style's own,
  then Arial), and `toAssColor` takes exactly six hex digits (else white).
  A moment's frame pull, `'moments:frames'` (`ipc.ts:609`), refuses any
  value but a finite number or a yes-or-no (`onlyFiniteLeaves`).

**Tests.** `tests/projectSanitize.test.ts`: a marker string in every leaf of
`tests/fixtures/richProject.ts` never comes out of the loader; the turn and
the sample rate come back as numbers; choices and yes-or-nos; the caption
file has one style line per look and no section of its own, at the loader
and without it; the `__proto__` key; and "opens exactly as it was saved"
for the rich project, the empty one, each of the 27 drawn graphics, a text
clip cut twenty times, the values at the ends of what the app writes
(`boundaryProject`: volume 2, speed 0.1 and 8, rotation -90, 270 and
12.5, fps 23.976 to 120, sample rates 44100 and 96000, an 8K asset 864000
frames long) and Windows paths on a Mac and the other way.
`tests/filterInjection.test.ts`: every leaf with no loader in the way never
reaches the filtergraph or an input; `filterNumber` only ever writes a
number. `tests/integration/filterInjection.int.test.ts`: the real export
with the bundled ffmpeg (EFFECTS.md §65 has what it renders, the control
case included). `tests/projectOpenPaths.test.ts`: a pull whose numbers are
not numbers is refused before anything is read.

**Measured**: the int test's three cases on the development Mac (the
session's full suite at `9d51c68`, exit 0). On CI they did not fail on
either runner at `17d677c` (§14); on Windows a skip cannot be told from a
pass in what CI shows. The whole review's
second critic loaded 33 projects through the old loader and plan (copies
of `baa41a0`'s) and the new ones and read the projects and
`buildRenderPlan`'s arguments identical in all 33 (that agent's reading);
no committed test pins the export's whole argument list.

## 5. B4 — a clip id never leaves its folder

**Found.** A clip's id became part of a file name in the title cache
(`src/main/titles.ts:85`, `:118`, `:148`, `:156`, `:163`, `:180` at `baa41a0`:
`join(cacheDir(), `${clipId}…`)`, `:156` a recursive remove), and no door
checked its shape. An id such as `../../Desktop/notes` wrote a picture
outside the app's folders on Export or a canvas-size change, and removed a
folder of that name ending `.seq`. No code runs; a file or a folder is lost.

**What closes it** (`0b86823`, `df32ea7`).

- **At the door**: `isClipKey(id, max = CLIP_KEY_MAX)`
  (`src/shared/project/sanitize.ts`): letters, digits, `-`, `_` and `.`
  only (an automation rule's name is part of its clips' ids), no longer
  than `CLIP_KEY_MAX` = 4096, and never a Windows device name (`CON`,
  `PRN`, `AUX`, `NUL`, `CONIN$`, `CONOUT$`, `COM0`-`COM9`, `LPT0`-`LPT9`, with
  or without an extension). An id that fails gets a new one made from the
  old (`mintClipId`: `clip-` and FNV-1a of the old id under two seeds, a
  `-n` added if taken), so the same file opens with the same ids every
  time, and `renameClipIds` rewrites every place that named it (a matte's
  clip, a moment's two shots, `forGraphic`, a graphic's subject and data,
  a waiting proposal). The cap was 128 in the builder's commit; each split
  of a right half adds eleven characters, so the tenth chained cut made an
  id the loader replaced on every open: the critic measured it and the
  fixer raised it to 4096.
- **Where the id becomes a name**: `titleFile(clipId, suffix)`
  (`src/main/titles.ts`), used by all six writers (`renderTitle`,
  `renderText`, `writeTitleFrame`, `clearTitleFrames`, `writeTitleImage`,
  `renderSolid`): the shape again, then the name is the id up to
  `TITLE_NAME_MAX` = 160 characters (where every saved title file already
  is) and `h-` plus the id's SHA-1 past it, and the target's folder must be
  the cache folder itself. Asset, track and graphic ids reach no file name
  (the critic followed every `join` in `src/main`), so only clip ids are
  re-made.

**Tests.** `tests/titlesKey.test.ts`: no picture written outside the cache
by any of the six writers; no `.seq` folder outside it removed; an id that
is not one file name refused even where it would stay in the folder; the
app's own shapes (with `-export`) written as one file in the cache (judged
by basename); a long id's file named by its hash inside the cache.
`tests/projectSanitize.test.ts`: a bad id replaced and everything that
named it follows; every hostile shape refused and every shape the app mints
accepted; the twenty-cut clip opens unchanged.

## 6. B5 — nothing is looked for on a share or at an address

**Found.** A stranger's project can name a file as `\\host\share\a.jpg` or
as an address. On Windows, looking at a share path makes the system reach
that host and offer it a hashed form of the person's login, with no click;
ffmpeg reads `https://…`, `concat:…` and the rest as addresses to fetch. At
`baa41a0`: `access(layer.file)` on every depth layer at open
(`src/main/ipc.ts:1737`); `locateAsset` looking at every candidate
(`src/main/imports.ts:188`) and handing a size-0 asset back untouched
(`:186`); `candidatePaths` joining a project's `relativeTo` and the search folders in as they stood (`src/shared/project/relink.ts:91`, `:93`);
the media address `stat`ing any `?p=` (`src/main/mediaProtocol.ts:68`, the
`stat` at `:84`); the export's `-i` taking `asset.path`, the depth plane,
the frames, the still and the matte as written (`plan.ts:324`, `:1109`,
`:1133`, `:1137`, `:1168`, `:1217`).

**The rule**: `isLocalAbsolutePath(path)` (`src/shared/localPath.ts`), an
allow rule: a Windows drive path (`C:\…` or `C:/…`) or a path from the root
(`/…`), on both systems (a project carried between the Mac and the Surface
holds the other shape). Refused: two separators at the start in any mix
(`\\host\share`, `//host/share`, `\\?\UNC\…`, `\\.\…`, `\\?\C:\…`, `/\…`),
any `name:` before the path (`file:`, `http:`, `smb:`, `concat:`), a relative
path, an empty string, and anything holding a NUL, CR or LF. A refusal that
reaches the screen says `NOT_A_LOCAL_FILE`, which is
`PLAIN_FILE_NOT_LOCAL` (`src/shared/errorText.ts`): "This file is on a
network share or online, not on this computer. Copy it to this computer,
or map the share to a drive letter, then try again."

**Every place it is asked** (a `grep` of `src/` at `cbf64db`: 28 uses on 27
lines besides the definition and the imports, in 7 files, 16 of them (on
15 lines) in `src/main/ipc.ts`, which asks it twice at `:756`; and
`localInput`'s 8 call sites in the plan):

- **The loader** (`sanitize.ts`): `markUnreachable` marks an asset whose
  `path`, `source`, `matte` or `frames.pattern` is not local `offline` (the
  app's own missing-file card; the path is kept, so the person sees what
  it named and can relink), after dropping any `offline` the file itself
  carried (it is this computer's mark, never saved); `localBakes` drops a
  depth bake with a plane file that is not local; `localLook` takes off a
  clip's look whose `.cube` is not local; `libraryTitle` takes off a
  title's template that is not a library-relative path (the clip keeps its
  picture). `relativeTo` is kept only as a relative path that stays inside
  the project's folder (`relative`: no NUL, CR or LF, no leading
  separator, no leading drive, no `name:/` prefix, no `..` part; a colon
  inside a name, as in `clips/Bride 5:30pm.jpg`, is kept, `df32ea7`).
- **At open** (`imports.ts` `locateAsset`): a matte or frames not local
  leaves the asset missing; a size-0 asset is found only with an empty path
  or a local one; only local candidates are looked at
  (`candidatePaths(…).filter(isLocalAbsolutePath)`), so footage beside a
  project kept on a share is no longer found (`df32ea7`); a converted
  still's copy is looked for only when local.
- **Where a file comes in**: `probeImports` (`imports.ts:163`), which every
  import passes through, refuses the path before it is looked at; `'dialog:pickLut'`
  (`ipc.ts:501`); `'project:relink'` for a file (`:1852`) and for a folder
  (`:1862`).
- **The page's requests** (`ipc.ts`): `'moments:frames'` (`:609`; and
  `screenCardFootage`, `src/shared/graphics/screenCard.ts:177`, and the
  moment's plan, `src/shared/render/momentTextures.ts:46`, build no request
  for an `offline` asset, since the preview asks for a screen card's frames
  by itself); `'media:fileKeys'` (`:1009`, null and no `stat`);
  `'media:peaks'` (`:1017`); `'shell:reveal'` (`:1896`, does nothing).
- **The seven doors of `9d51c68`** (the whole review's fixer; the critic
  named six, the fixer counted a seventh): `'audio:beats'` (`:905`),
  `'depth:layers'` (`:936`), `'vision:measure'` (`:988`: each photo not
  local comes back as its own `{ path, error: NOT_A_LOCAL_FILE }`, no file
  key, and the helper is not asked when every photo is refused),
  `'audio:stems'` (`:1035`), `'asr:transcribe'` (`:1153`), `'assets:place'`
  (`:756`: the file must be a local full path or a plain relative Library
  path, no leading separator and no `name:` before it, and what
  `resolveAssetFile` makes of it must be local too) and `'reframe:analyse'`
  (`reframeRequest`, `src/main/reframe/analyse.ts:170`).
- **The export**: `localInput(path)` (`plan.ts:155`) throws
  `RenderError(NOT_A_LOCAL_FILE)` for anything not local, at all eight
  places the export reads a file: footage (`:338`), a depth plane
  (`:1131`), frames (`:1155`), a still (`:1159`), a matte (`:1190`), a sound
  (`:1239`) and both look files (`:1655`, `:1734`, inside
  `escapeFilterPath`).
- **Behind the loader**: `templateFile` (`src/main/titles.ts`) reads a
  title's template only as a local `.svg` inside `assetsRoot()` or
  `bundledAssetsRoot()`, after refusing a share or an address as written;
  `readTitleSlots` and `renderTitle` go through it. The media address
  (§7).

**Tests.** `tests/localPath.test.ts` (a share in every spelling, every
address, relative, empty, NUL and line breaks refused; both systems' shapes
accepted). `tests/projectSanitize.test.ts` (files marked missing, never a
crash; what would be read from a share taken off; a relative path inside
the folder kept in either separator; a title's template off the library).
`tests/projectOpenPaths.test.ts`, through the real `'project:open'` with
every `fs` and `child_process` call recorded: nothing named on a share or at
an address is looked for and each is marked missing; nothing looked for on
a share even beside a project kept on one; a size-0 file naming an address
is missing; Show in Finder, a waveform and a file key never on a share;
import, relink (file and folder) and the look picker refuse a share with
the sentence and never touch it; a screen card's or a moment's frames never
pulled from a share; a missing recording never asked for; a title's
template on a share never read. `tests/filterInjection.test.ts`: refused
where it is handed to ffmpeg, for each place the export reads a file; a
local file in either shape let through; through the loader the same project
is refused before the export. `tests/titlesKey.test.ts`: no picture drawn
from outside the library. `tests/helperPathsB5.test.ts`: every one of the
seven doors fired through main's real `registerIpc` with
`\\attacker.example\share\x.mp4`, `//attacker.example/share/x.mp4` and
`https://attacker.example/x.mp4`, every ask of the helper, `separateStems`,
`probeMany`, `probeWithClock`, `preparePlaceableFile` and `fs` recorded:
none reaches the host, the error is `NOT_A_LOCAL_FILE`; the matcher itself
catches a contact; a local file still reaches every door.
`tests/relink.test.ts`: a path of 100,000 separators read in under a second
(the trailing-separator trim in `relativeToProject` was a pattern whose time
grows with the square of the run, about half a minute or more on such a
path by the fixer's reading; a loop since `9d51c68`).

**Measured** on the Mac in the suite and on both CI runners (§14). **Only
read**: whether Windows on the Surface really sends the login hash for a
share probe (the review did not measure it); a real share on the Surface
through File Explorer's Network pane; a mapped drive; the real dev app with
a project naming a share.

## 7. B6 — the media address serves only media

**Found.** The app's internal media address, `forge-media` (registered as a
privileged scheme with `supportFetchAPI` and `corsEnabled`), served any file
on the disk named by its `?p=`, with `Access-Control-Allow-Origin: *` and
`application/octet-stream` for an unknown kind (`src/main/mediaProtocol.ts:64-113`
at `baa41a0`, `*` at `:75`), so the settings file holding the saved key was
one request away for any page in the window.

**What closes it** (`7226131`, `c7b3a49`). The rule is `mediaServeRule(target,
asker, pages)` (`src/shared/mediaServe.ts`); `mediaHandler(pages)`
(`src/main/mediaProtocol.ts`) applies it, and `registerMediaProtocol(pages)`
is called in `index.ts` with the same `pages` the window guard uses. In
order: no `?p=` is 400; a target that is not `isLocalAbsolutePath` is 403
before any disk call; a target whose kind is not served (`isServedKind`) is
403; an `Origin` header that is present and not one of `appOrigins(pages)`
is 403; a referrer that is present (the `Referer` header, else the
request's own `referrer` when it is an address) whose origin is not one of
them is 403; otherwise served, naming the asker's `Origin` back (none when
it sent none). `appOrigins` gives `file://` and `null` for the built
pages and the dev server's origin only when `pages` holds it (not
packaged). The served kinds are `SERVED_EXT`, built in `src/shared/media.ts`
from `ALL_EXTENSIONS` (the video, sound and picture kinds the app imports),
`FONT_EXT` (`ttf`, `otf`, `ttc`, `woff`, `woff2`), `svg` and `cube`: never
`.json`, `.txt` or `.html`. Then the handler: `lstat` the named file; only
when it is itself a symbolic link is its real path's kind read again (a
picture's name that is a link to the settings file is 403; a plain file is
served on its own name, so a drive where `realpath` fails still plays,
`c7b3a49`); anything that is not a file (a folder, a pipe, a device) is
404. **Every served answer** (200 or 206) carries
`Cross-Origin-Resource-Policy: cross-origin`, `Content-Security-Policy`
`SERVED_DOCUMENT_POLICY` =
`default-src 'none'; img-src data:; style-src 'unsafe-inline'; font-src data:; sandbox`,
`Vary: Origin` and `Accept-Ranges: bytes`; `Access-Control-Allow-Origin`
only when the rule named an asker, never `*`; a 400, 403 or 404 carries
none of these. A refused request is a blank or missing picture, video or
sound, and a refused LUT shows the existing plain LUT failure; nothing new
is on screen.

Chosen departures from the review's fix: no separate `settings.json`
basename check and no rule over userData's sub-folders (the kind rule
covers both, and a belt that cannot fail is no test); fonts stay served
though nothing fetches a font through the address today; `.cube` looks
not named `.cube` (the look picker's "All files" filter) still export but
no longer preview.

**Tests.** `tests/mediaServe.test.ts`: the settings file (both path shapes)
and every non-media file in the app folder refused; a share, an address
and a relative path refused; a foreign origin or referrer refused, never
`*`; the dev origin only while not packaged; every kind the editor shows
served and named back; membership of every imported kind, every
`MEDIA_TYPES` key and the literal kinds main writes (`png`, `jpg`, `wav`,
`webm`, `mp4`, `mov`, `webp`, `svg`, `cube`). `tests/mediaProtocolServe.test.ts`,
the real handler with recording `fs` spies: a made-up `settings.json` with
a made-up key is 403 and never opened; a picture that is a link to it is 403
(skipped on win32); a foreign page gets nothing and no page gets `*`, the
200 answers carry `Vary: Origin`; an `.svg` carries the sandbox policy; no
share or address looked up; media whole (200) and by range (206) as before;
a look served with its text; a missing file and a folder named `dir.png`
404; a plain file still plays when its real path cannot be found; the app
registers `forge-media` through `registerMediaProtocol(pages)`, once.

**Measured, and the correction.** The session's probe ran the REAL handler
and the real guards, on the Mac, on Electron 44.3.0 and 44.12.1, from a
page of its own in the two shapes, with files it made in a temp folder (a
PNG, an MP4, a WAV, a `.cube`, a made-up `settings.json`):
- a plain picture loads; a picture asked for with `crossOrigin
  'anonymous'` loads and a canvas reads it back (so the GPU grade can use
  it), also after the same address was first loaded plain; a video with
  `crossOrigin 'anonymous'` loads and reads back; a plain video and sound
  load; `fetch()` of the `.cube` is 200 with its text; `fetch()` of a PNG
  gives a bitmap;
- the made-up `settings.json`: `fetch()` 403, and as a picture it fails;
- a `crossOrigin` picture carries `Origin: file://` from the `file:` page
  (never `null`) and the page's own `http://localhost:<port>` from the
  development shape, and the answer names it back; **no request carried a
  `Referer`**; Electron's `request.referrer` was `''` from the `file:` page
  and the page's address from the http page; plain pictures, video and
  sound (with or without `crossOrigin`) and `fetch()` carried **no
  `Origin`**, and `fetch()`'s answer was readable with no allow header in
  it.

So the origin rule binds less than the fix's reports say. It refuses a
foreign `Origin` or referrer when one is sent; it does not bind `fetch()`,
which sends neither: a page in the window that sends no referrer would be
served any file of a served kind. `null` is accepted though the Mac's
built page never sent it. What the media address rests on, measured: **the
kind rule** (the settings file refused) **and B1** (no foreign page gets
into the window: §2). The served-file policy is meant to keep a served
file from running script if it were ever opened as a page; whether
Chromium obeys a policy sent through `protocol.handle` on such a document was not measured
(B1 keeps it from being opened at all). Not run: the editor's own page, a
packaged build, Windows. To narrow `null` and the referrer after the same
probe has run on Windows (§11).

## 8. B7 — the hosted key goes only to the address it was saved for

**Found.** The hosted model's key belonged to whatever the Server box said.
The box saved on every keystroke (`src/renderer/src/components/SettingsPanel.tsx:509`,
`:523` at `baa41a0`, `onChange` → `setProvider`), each save refreshed the
status, and the status asked the half-typed address (`h`, `ht`,
`api.openai.co`) for its models with the key (`authHeaders`,
`src/main/director.ts:115`); a patch kept the key whatever the address
became (`:82`); an address typed with no scheme was asked over plain http
(`withScheme`, `src/shared/director/provider.ts:345`); any address and a key
counted as set up (`:410`); and a server could send a keyed request on to
another host.

**What closes it** (`7256977`, `1a8943e`).

- **The rule**: `src/shared/director/keyBinding.ts`. `withAddressScheme`
  keeps a typed scheme and gives `http` to an address that names this
  computer (`localhost`, `127.0.0.1`, `::1`, `0.0.0.0`) and `https` to any
  other; `openaiBase` uses it. `keyOriginOf(address)` is the address's
  scheme, host and port, `''` for anything that is not an http or https
  address. `keyRule({ address, apiKey, keyOrigin, askUrl })` sends the key
  only when there is one, the box's address has the origin it was saved
  for, that origin is `https:` or `http:` to `THIS_COMPUTER`
  (`localhost`, `127.0.0.1`, `::1`; not `0.0.0.0`), and, for a request, the
  URL asked is on that same origin. Its states: `none`, `ready`,
  `otherAddress`, `notSecure`. A path change keeps the key; a change of
  host, port or scheme does not.
- **Who binds it**: `setDirectorSettings` (`src/main/director.ts`), and only
  on a patch that carries `apiKey`: the key is bound to `keyOriginOf` of the
  address it lands beside (`''` when the key is cleared); every other patch
  keeps the old binding, so a new address does not take the key with it,
  and a `keyOrigin` in the patch is never read. `keyOrigin` never crosses
  the bridge (`publicConfig` builds the page's copy field by field).
  `openaiConfigured` now asks `keyRule` too: a non-local address is set up
  only when its key goes there, so nothing at all is asked of an address
  whose key does not apply.
- **Every keyed request**: `askServer(config, url, init, timeoutMs,
  onTimeout)`, used by `openaiModels` and `completeOpenAi`'s post (the two
  keyed sites; `authHeaders` is gone). Without a key it is an ordinary
  fetch. With one, `redirect: 'manual'`; a 301, 302, 303, 307 or 308 (or an
  opaque redirect) within the key's own origin is followed with the key, up
  to `MOST_HOPS` = 5 hops; a hop to another address, a 3xx with no readable
  address, or a sixth hop throws `KEY_NOT_SENT_ON` before anything is sent
  there (neither the key nor the prompt and pictures go).
- **The migration** (`director()` in `src/main/store.ts`): a settings file
  with a key and no `keyOrigin` binds the key once to `keyOriginOf` of the
  address saved beside it; a `keyOrigin` string already there, `''`
  included, is kept as it is and never re-bound (`1a8943e`).
- **The boxes**: `AddressBox` (`SettingsPanel.tsx`), both Server boxes
  (Ollama and the OpenAI-shaped one): the typing stays in the box and is
  saved when the box is left, on Enter, or when the panel closes under it
  (Escape, its X, a press elsewhere), once, and only if it changed.
- **The row's lines**, copied: `KEY_FOR_ANOTHER_ADDRESS` "Your key was
  saved for another server address. Enter it again for this one." (a key
  saved, a non-local address it was not saved for; also a key bound to no
  address); `KEY_NEEDS_HTTPS` "Your key is sent only to an address that
  starts with https, or to a server on this computer. Change the address to
  use it." (the key's own address is plain http and not this computer);
  `KEY_NOT_SENT_ON` "The server tried to send the request on to another
  address. Your key goes only to the address it was saved for, so it was
  not sent." (as the row's reason after a status ask, and from a
  completion). A cleared box with a key saved says "Add the endpoint and
  your key in the Director settings" (`hostedKeyReason`, `NO_ENDPOINT`), as
  before B7. All three are in the census (§14).
- **The hosted voice key** is not built the same way: it has no box, no
  channel that changes its address and no status request (§11).

**Tests.** `tests/keyBinding.test.ts`: the rule alone (its own address,
path changed or not; never to a half-typed or another address; never over
plain http but to this computer, and there only for that very address;
never to a URL on another address; bound to nothing with no address; the
scheme rule; configured only with a key that goes there; the lines in words
the screen allows, unchanged by `plainError`). `tests/directorMain.test.ts`,
"the hosted key stays with its address": never sent to `h`, `ht`, `http`,
`api.example.co`, `http://api.example.com`, `:8443`, `evil.example` or
`userinfo@evil` and nothing asked of them; the cleared box's line; not
re-bound by whoever changes the address; plain http across a network kept
and never sent; never to the server on this computer it was not saved for;
not followed to another address (302, 307 to http, 308 protocol-relative,
301 to another port; `redirect === 'manual'` on every keyed request), from
the completion too; followed within its own address.
`tests/settingsStore.test.ts`: an old key keeps working bound to its saved
address; a scheme-less saved address bound and asked over https; a key
bound to no address stays so after the address changes and a relaunch,
seeded and through the real save path. `tests/renderer/addressBox.test.ts`:
nothing saved while typed letter by letter; saved once on leaving, on
Enter, on the panel closing; nothing when untouched; both Server boxes are
`AddressBox`. `tests/renderer/settingsPanelRender.test.ts`: the three lines
rendered unchanged.

**Measured**: nothing of B7 in Electron. A real server's redirect under
Electron's own fetch was not run (the builder read
`node_modules/undici` 7.29.1, not Electron's bundled copy); the box's blur
reaching main before the key's Save was not run.

---

## 9. What changed for the person

- A file or a link dropped anywhere outside the Upload panel, the picture
  and the timeline does nothing, the pointer saying so (before, it replaced
  the editor; nothing ever imported there, so nothing was lost).
- A link from the app opens in the browser only if it is https.
- A file on a network share named by its `\\server\share` path is refused
  at import, at relink (a file or a folder), at the look picker and by
  every tool, with `PLAIN_FILE_NOT_LOCAL`: "This file is on a network share
  or online, not on this computer. Copy it to this computer, or map the
  share to a drive letter, then try again." Footage beside a project that is
  itself kept on a share is no longer found. A mapped drive letter works (a
  Mac share under `/Volumes` is a local path).
- A project from someone else: a value of the wrong kind becomes the
  default; an odd clip id is replaced, the same way every time; a file that
  is not on this computer shows as missing and keeps its path; a title whose
  template is not a Library file loses its template and keeps its picture;
  a caption face or colour that is not one is dropped; a look file on a
  share is taken off (and the removal is saved at the next save).
- The media address serves only media kinds (and fonts, `.svg`, `.cube`).
- The Server boxes in Settings save when left or on Enter, not on every
  letter. Escape also saves (it closes the panel). An address typed and
  never left is lost if the app quits while Settings is open. A failed save
  is not tried again by leaving the box unchanged.
- A hosted key is tied to the address it was saved beside. Another address
  keeps the key and does not send it, and the row says so with the three
  lines of §8; a cleared box says the address is missing. A key saved while
  the box pointed at a server on this computer (LM Studio at
  `127.0.0.1:1235`, say) is tied to that server and must be entered once
  more beside the hosted address. An address typed with no scheme is https
  unless it names this computer, so a scheme-less address of another
  computer of the home network with a key now shows a connection failure
  rather than `KEY_NEEDS_HTTPS`.

**The one loss the session found** (by reading; no agent's report states
it): before, a model server on ANOTHER computer of the home network,
reached over plain http, worked if any key at all was typed (a made-up one
would do). Now it cannot be used: with no key it does not count as set up
(as before; the row says "Add the endpoint and your key in the Director
settings"), and with a key the key is never sent over plain http except to
this computer, so the address is not asked at all and the row says
`KEY_NEEDS_HTTPS`. Neither of your machines is set up that way (each runs
its own server on its own address). Whether a server with no key on a
private home-network address should count as set up is your choice; the
session did not build it.

---

## 10. Belts that cannot fail alone, and what is proved on one system only

- **The IPC's `keyOrigin` drop** (`'director:setSettings'` copies only
  `baseUrl`, `model` and `apiKey`): `setDirectorSettings` already ignores a
  `keyOrigin` in the patch, so the drop cannot fail a test on its own. It is
  not a proved guard; `setDirectorSettings` is.
- **The media address's origin rule is not a lock of its own.** The
  origin and referrer rule (§7) binds only a request that sends an
  `Origin` or a referrer; `fetch()` sends neither, and `null` is still
  accepted. What the media address rests on, measured (§7), is the kind
  rule and B1, which keeps every foreign document out of the window. The
  sandbox policy on every served answer is a belt whose effect on a
  document was not measured. A change to B1 or to the kind rule changes
  what the media address gives away.
- **The link check** (a media name that is a link to another file) is
  proved on the Mac only: its test is skipped on win32, where making a
  symbolic link needs a privilege.
- **Proved on the Mac only by measurement**: everything in the probe
  (§2, §3, §7). Windows has only CI's unit and integration tests.
- **Removed because they could not fail**: two `ipc.ts` belts behind the
  loader (a filter on the search folders, a guard on depth-layer reads; the
  piece 2 builder's mutations showed each survived), a 32,767-character cap
  in `isLocalAbsolutePath` (its mutation survived), and a second redirect
  check in `askServer` (each of the two covered for the other). `runProbe`
  has no belt of its own: project paths never reach it, and a share's file
  is refused before it, in `probeImports`.

## 11. What is left

**Before the tag, now done**: the newest Electron 44.x and sharp (§12).

**Your choices** (none built, none decided; the first four are
`docs/CLIPS.md` §16.143-146, each with what its answers cost):
- A model server with no key on another computer of the home network (§9).
- The share rule. Refusing a `\\` path everywhere was the agents' choice
  between two; the other (remember shares the person picked in this
  session and let those through) weakens the export's guard. The tester
  guide should say "map a drive letter". *(2026-12-08: `docs/TESTERS.md`'s
  "Footage on a network share" says it.)*
- Whether the look picker keeps its "All files" filter (a look not named
  `.cube` exports but no longer previews).
- Whether Escape in a Server box should cancel rather than save.
- Whether scrubbed copies of real saved projects should be committed for a
  load-unchanged test over every saved project (declined in the fix: the
  repo is public).

(2026-12-08: on the first, the owner asked for a recommendation; the
session recommended keeping the rule (a key only over https or to this
computer; an Ollama on another home computer, which takes no key, still
works (read in the code, not run on a home network), while an LM Studio there over plain http is not asked, with a key
or without: `openaiConfigured`, `src/shared/director/provider.ts`), and
that is in force unless the owner says otherwise. The
owner's other answers of that day closed `docs/CLIPS.md` §16.147, §16.148
and §16.150: §16.)

**After the beta** (the review's list, brought up to date by the whole
review's fixer; none was made worse):
- `assets:fontData` reads any path: now the bridge's only file-read
  primitive, reachable only with a page foothold, which B1 closed.
- `project:save` and `render:start` write any path. *(2026-12-17: for
  `render:start`, partly closed: it now refuses an output path that is not
  a local absolute path (`isLocalAbsolutePath`), and, except for a very
  long name or path, writes a `.part` temporary beside it first; any local
  absolute path is still taken. §20.
  `project:save` is unchanged.)*
- `project:open` and `project:recover` take a path other than a dialog's
  answer, the recent list or the autosave folder (a page foothold, which
  B1 closed).
- The caption overlay's `listPath` (`concat -safe 0`, `plan.ts:1204` at
  `baa41a0`) should be only what `captions:list` returned. *(2026-12-17:
  closed: render:start accepts a `listPath` only when it equals main's own
  list path for that export's id, `caption-bake/<id>/` (§20). Built for
  0.1.0-beta.2, not released.)*
- One sender check on every channel (only the main frame has a preload
  today).
- Electron fuses and signing (with R8).
- Keys at rest in `safeStorage`; its migration must carry `keyOrigin`.
  *(2026-12-26: and the phone's key, `userData/phone/phone.json`, §29 (a).)*
- The hosted voice key: `redirect: 'error'` and an address binding, before
  the first-run setup screen gives it a box (today it also goes over plain
  http to an http address written by hand into the settings file).
  (2026-12-08: the setup card was built with no key field of its own, so
  this is unchanged, §16.)
- `director:complete`'s pictures only from known project paths (part of
  the review's B7 fix, not built).
- The caption file's word text: line breaks and control characters.
- A protocol whitelist on every input, and a local HLS or ffconcat playlist
  found beside a stranger's project, which can still list http or share
  entries (the path rule cannot see inside a file).
- yt-dlp pinned to a version and hash. *(2026-12-26: a link from the phone
  now fetches it with nobody at the computer, §29 (f).)*
- A CSP and `sandbox: true` for `graphics.html` (dormant today).
- CI permissions, SHA256SUMS and attestations with each release.
- The installer's folder rule and the uninstaller on a junction, measured
  on the Surface.
- The download mark line held to the job's folder.
- `.DS_Store` in the assets filter.
- A `project.id` that matches one of your projects' autosave names
  overwrites that autosave (data loss, not a hole).
- The loader's choice lists typed against their unions, and the rich
  fixture holding every template, depth, moment kind and voice.
- A Windows junction case for the media link check.
- Narrowing the `null` origin and the `file:` referrer once the probe has
  run on Windows (the Mac's built page sent `file://`, never `null`, and
  no referrer); a request that sends neither `Origin` nor referrer (a
  `fetch()`) is answered today (§7).
- A length cap in `isLocalAbsolutePath`.
- `KEY_NOT_SENT_ON`'s words are not exact for a loop of more than 5 hops
  within the address or for a 3xx with no address; a 303 within the
  address re-sends the POST instead of becoming a GET.
- The Ollama box asks a single-label address (no key involved).

Added 2026-12-08 (§16 (g) says why each waits):
- "Electron fuses and signing (with R8)": signing is done ad hoc, with the
  hardened runtime and four entitlements (§16 (e)); fuses, a Developer ID
  and notarisation are not.
- "CI permissions, SHA256SUMS and attestations": the release job is the
  only one that asks for a write token (§16 (e)); the test and package
  jobs keep the repository's default, which the owner is asked to set to
  read-only; no SHA256SUMS and no attestations.
- `allow-unsigned-executable-memory` kept in the entitlements (narrowing
  it needs a measured start of a real pack).
- A listed font is checked by name, not by its bytes' hash (§16 (d)).
- The log's known gaps (§16 (a)), and its `[forge]` tags.
- The site that serves 3dit.meme serves its own `wrangler.toml` and
  `README.md` (§16 (b)); its privacy page says nothing of reports.

Added 2026-12-08, later (the app off the owner's GitHub; §17 (g) says why
each waits):
- `mergeManifest` still takes any https `url` for a pack named in a
  fetched `manifest.json`; the refresh now asks the owner's storage, where
  nothing is published today (404 on 2026-12-09).
- The refresh's read of `manifest.json` has no byte cap of its own (only
  its 15 s limit); the pack download's has one.
  *(2026-12-16: both lines above no longer hold since `2e72e1b`: the
  refresh no longer reads a pack list; it reads only the release file
  `https://downloads.3dit.meme/packs/released.json`, with a 64 KiB cap
  and a 10 s limit that covers the body. `mergeManifest` is used by
  nothing in main, and an install takes its address, checksum and size
  from the built-in list by a direct lookup. §17 (h).)*
- A stalled pack download has no idle limit, only the 30-minute one.
- `npx wrangler` in `scripts/publish-downloads.mjs` is not pinned to a
  version; its 314,572,800-byte limit was read in wrangler 4.172.1.
- The privacy page's line should name downloads.3dit.meme as the update
  check's address (the owner's word, since it redeploys the site).

Folded into the fixes from the review's after-the-beta list: the web
permission handler and the packaged gate on the development address (§2),
the sandbox policy on served files (§7).

**The review's requirements for the next pieces** (run A's "requirements",
kept in the workflow's report outside the repo): R11's log file (no key,
header, request body, model answer, transcript or title; addresses as host
only, home as `~`; a private folder, rotated), Report a problem (nothing
sent before Send, the exact text shown and scrubbed first, fixed https
endpoint, limits on every field; the Cloudflare side takes only bounded
JSON, rate-limited, never served back), the update notice (one fixed https
address, a strict version string, the Download button built from a
constant, never from the answer), the first-run setup screen (every
download pinned by address and hash in the app, started only on a press,
a hosted key saved bound to its address) and the release page (SHA256SUMS,
built only from a protected tag). Read them there before building those.

(2026-12-03, later: three of the five are built, §15. **R11's log**:
the exact saved keys and key shapes (an `Authorization` header's
included), the home and any account's folder as `~`, and a model's answer
quoted by a parse error are taken out of every line; no new call writes a
request body, a brief, a caption or a transcript, except a server's error
body that `src/main/voice.ts:208` or `src/main/director.ts:401` throws,
which the wrapper now writes (§15 (b), known to get through); rotated,
three files.
Not as asked: an address is not cut to its host (a failed download's
message can carry the link whole), media file names are kept on purpose,
and the folder is `userData/logs` with no mode of its own set by the code.
**Report a problem**: nothing is sent or fetched before Send (the probe:
0 requests for the preview and Copy); the lines shown are the lines sent
(`fitLog`) and are the log read back clean, but the person's own words go
as typed, not scrubbed *(2026-12-26: but for a key, which is taken out of
them too, §29 (a))*; one fixed https endpoint; every field capped on
both sides; the receiver takes only bounded JSON, rate-limited, and
serves nothing back; it is not deployed (2026-12-08: deployed, §16 (b)). **The update notice**: one fixed
https address, a strict version (`parseVersion`, 64 characters at most);
Download is the answer's `html_url` only when it equals
`RELEASE_PAGE_PREFIX` + `tag/v` + the parsed version, so never another
address. The first-run setup screen and the release page are not built.
2026-12-08, later: the notice's one fixed address is the owner's own
`https://downloads.3dit.meme/latest.json`, and Download is the file's
`page` only under `https://3dit.meme/download`, else that fixed page,
§17 (a).)

(2026-12-08: the other two are built, and two of R11's "not as asked" are
closed, §16. **The log** now takes media file names and folders out of
every line too, with the limits §16 (a) lists. **The first-run setup
screen**: every download is still a press of a row that existed
(Settings' and the Library's), and its one new fetch, the subject
finder's, is the AI helper's own, pinned by repository, file and revision
in the helper, started only on `download` exactly `true`; the card holds
no key field of its own (Settings' write-only one, bound to its address
as before). **The release page**: built only from a pushed `v*` tag that
equals the app's version, as a DRAFT the owner publishes; no SHA256SUMS
and no attestations (after the beta, below). Later that day: the draft
is only the archive; a release reaches testers through
`scripts/publish-downloads.mjs`, run by hand, §17 (e).)

**Declined in the fixes** (each by a piece's fixer):
- A 405 for anything but GET and HEAD at the media address: it closes no
  hole, and an OPTIONS preflight's handling was not measured.
- Folding `presets.ts`'s import lists into `src/shared/media.ts`: a
  cleanup for after the beta.
- Keeping a look on a share and skipping it only at export: the preview
  would still reach the share.

Left open by piece 2's fixer: a census row for `PLAIN_FILE_NOT_LOCAL` (a
toast sentence, held by `tests/errorText.test.ts`; no census state
imports, relinks or picks a look on a share). The same fixer noted, as a
record only, that a carousel's photos of offline assets were fetched
through the media address, and passed it to piece 3's list.

**Accepted, unchanged**: the bundled ffmpeg and ffprobe are old builds (the
Windows one master of 2018-12-17) missing upstream decoder fixes, the
largest third-party exposure left, because replacing them breaks the
measured 2018 filter floor; plain-text keys in `settings.json` for the beta;
`FORGE_PYTHON` and `FORGE_YTDLP` honoured in a packaged app; `taskkill`
started by bare name; yt-dlp as a dependency (settled by you; only how it
is verified waits for after the beta); yt-dlp's generic extractor may GET a LAN or local
address embedded in a pasted page; the unsigned installers; paths in
main-to-page events. Also recorded as accepted by the fixes: a stranger's
project naming a LOCAL file (`~/Pictures/x.jpg`) still shows it in the
preview and puts it in the export (the person sees it first); a caption
face that fails `isFontFamily` is dropped without a word; a `relativeTo`
whose first part looks like `X:` or `name:/` (a Finder folder `Day1/` is
`Day1:` on disk) is dropped, losing only the carry-across relink of that
file; `/x` on Windows is the current drive's root, a share only if the app
were started from a share folder; an offline file pressed into a tool shows
main's plain sentence, not the missing-file card; the extension rule cannot
see a hard link or a renamed copy (a page cannot make one).

**Refuted by the ranking** (claims a reader made that the ranking did not
take): the graphics window's missing explicit sandbox (Electron 20 and
later sandbox by default); a separate "base URL keeps the key" item
(merged into B7); a stranger's `.mp4` that is an HLS playlist reaching the
network on import (a local file inherits the file protocol's whitelist;
read, not run); "`shell:open` plus `project:save`" as its own high item
(needs B1's foothold; B2 removed `shell:open`); B4 as high (no code runs);
a model answer reaching the ffmpeg injection; signature-checking yt-dlp
before the beta.

**Not run for real by anyone**: a file dropped from Finder or Explorer on
each part of the window; a voice-over recorded under the permission rule;
a packaged build started with the development address set; a real server
that redirects a keyed request; anything of this on Windows beyond CI.
The whole review's fixer left a ten-step list for you to try (in the
workflow's report, kept outside the repo; written out in `docs/BETA.md`'s
top block of 2026-12-03, "What the user is asked to try");
its step 8 (write down the `Origin` and `Referer` of a request in the
packaged app) is measured for the Mac (§7) and still stands for the
Surface, and its step 3's DevTools part was measured by the probe on the
Mac (DevTools opens), the editor's reload inside the real dev app not.

---

## 12. The two updates (`cbf64db`, 2026-12-03)

| package | before | after | the advisories wanted |
|---|---|---|---|
| `electron` | 44.3.0 (Chrome 152.0.7977.78) | **44.12.1** (Chrome 152.0.7977.169), the newest 44.x that day | 44.9.1 or later |
| `sharp` | 0.35.4 | **0.35.6**, the newest 0.35.x | 0.35.5 or later |

The two packages in what ships that the session's `npm audit` of
2026-12-01 named (BETA.md item (9)). Exact versions, as before.
`package.json` and `package-lock.json` only; the lock file's other changes
are sharp's own: its platform packages (`@img/sharp-*` to 0.35.6,
`@img/sharp-libvips-*` 1.3.3 to 1.3.5) and its `semver` 7.8.5 to 7.8.6. The
review's ranking had "before tagging, the newest 44.x patch" and said 44
leaves support around mid-December (its reading, not checked offline).

**What the session read**: `npm install` at the exact versions, then `node
node_modules/electron/install.js`, because **npm dropped Electron's own
binary again without a word** (CLAUDE.md's "A fresh Windows checkout"; it
happened on the Mac this time); `node_modules/electron/dist/version` then
read 44.12.1. On the updated packages: `npm run typecheck` exit 0; the full
suite exit 0, Test Files 457 passed | 6 skipped (463), Tests 7486 passed |
67 skipped (7553), the same totals as at `9d51c68`; `npm run build` exit 0.
The probe (§14) gave the same answers on 44.12.1 as on 44.3.0. The harness
page checks were not run again (that page runs in the Browser pane, not in
Electron). After pulling it: if `node_modules/electron/dist` is empty, run
`node node_modules/electron/install.js`.

---

## 13. Rules for new code

1. **A path from a project or from the page** that main will look at,
   probe, show or hand to ffmpeg or the AI helper: `isLocalAbsolutePath`
   (`src/shared/localPath.ts`), refused with `NOT_A_LOCAL_FILE`; in the
   export plan, `localInput`; a new project field naming a file, in
   `sanitizeProject`'s `markUnreachable` or its own check.
2. **A number or a word written into an ffmpeg filter or the caption
   file**: a number through `filterNumber` (and its field in
   `sanitizeProject`'s shape); a path through `escapeFilterPath` after
   `localInput`; a face or colour through `isFontFamily` /
   `isCaptionColour`; never a project's text pasted as it stands.
3. **An id that becomes a file name**: `isClipKey`, then a `titleFile`-shaped
   check (the shape, the target's folder is the cache folder, a hash past a
   length); never `join(dir, id)` alone.
4. **A new kind of file the page must show**: its extension in one of the
   lists `SERVED_EXT` is built from (`src/shared/media.ts`), and a literal
   member in `tests/mediaServe.test.ts`; never `.json`, `.txt` or `.html`.
5. **A new link**: an https link in the page, opened by the window-open
   handler (`linkToOpen`); never a new `shell.openExternal` in main (the
   test allows the guard and the Help menu's fixed address only).
   *(2026-12-08: the Help menu's address is gone; the test now allows
   `src/main/windowGuard.ts` and `src/main/index.ts`'s hand-over to it
   only, and no `shell[` or `Reflect.get(shell` anywhere in main, §16
   (b).)* *(2027-01-01: and one mail link, `CONTACT_MAILTO`, §37. A second
   address is not a change of that constant: it needs its own look.)*
6. **A new read of the development address**: `devRendererUrl(app.isPackaged,
   process.env.ELECTRON_RENDERER_URL)`; the test checks every mention.
7. **A new window or page**: it is guarded by `web-contents-created`
   without asking; add its page to `appPages` (which is also who the media
   address answers), give it no preload unless it needs one, and never a
   second `setWindowOpenHandler`. A new drop area cancels its own
   `dragover` and `drop` (the document guard leaves a cancelled event
   alone).
8. **A new web permission**: `permissionAllowed` and
   `permissionCheckAllowed` in `src/shared/windowGuard.ts`, from the editor's
   page only.
9. **A new keyed request**: through `askServer` and `keyRule`; a key saved
   anywhere (the first-run setup screen included) goes through
   `setDirectorSettings` with its address, or the address first.
   *(2026-12-26: a key that travels in the address is rule 21's.)*
10. **A new on-screen failure**: a sentence in `src/shared/errorText.ts`
    (or beside its rule, as `keyBinding.ts`'s three), reached through
    `plainError` / `caughtError`, with a census state when it is a line in a
    panel (a toast sentence in `PLAIN_ERROR_SENTENCES` is held by
    `tests/errorText.test.ts` instead); no path, address,
    key, "origin", "scheme", "UNC", "CORS" or "redirect" on screen.

Added 2026-12-03, later (§15):

11. **A new `console.error`, `console.warn` or thrown message in main** is
    now a line of `userData/logs/main.log` (every channel's failure is
    written by the wrapper) and so read by a person in a report: it opens
    with the app's own words (`tests/logIpc.test.ts` counts main's 16
    console sites; a new one is read, then counted), and never holds a
    caption, a brief, a transcript or a model's answer, nor the email or
    words of a report (main's report sentences name neither).
12. **A new request to the network is main's**, as `src/main/report.ts`
    and `src/main/update.ts` make theirs: a fixed address in a shared
    constant, never one the page hands over; `redirect: 'error'`;
    `credentials: 'omit'`; `AbortSignal.timeout`; the answer read no
    further than a cap (`answerHead`, `answerText`); every failure one of
    the app's sentences (`networkFailure`); and a test of the exact
    request. *(2026-12-26: `src/main/phone/telegram.ts` keeps all of it but
    three: its address stands in that one file (rule 21), a failure is a code,
    and its limit is a timer raced against the request, since one that would
    not stop would leave the phone unheard.)*
13. **A link that came from the network** (a release's page) is held to a
    fixed prefix before it reaches the page and again at the press
    (`safeReleasePage`: the parsed address equal to what was written and
    `RELEASE_PAGE_PREFIX` + `tag/` + a tag), and opened through
    `window.open`, so the window guard's https rule still decides.
    *(2026-12-08, later: the function is `safeDownloadPage`, the prefix
    `DOWNLOAD_PAGE_PREFIX` `https://3dit.meme/` with `download` and
    lowercase words under it, and a refused page becomes the fixed
    `DOWNLOAD_PAGE` instead of no button, §17 (a). Since `d41a826` the
    packs' requests to the owner's storage keep rule 12's redirect and
    credentials parts (`PACK_REQUEST`: a redirect refused, no credentials)
    and the download's read stops at the manifest's `bytes`; the refresh's
    read of `manifest.json` still has no byte cap, and a pack's address
    comes from the manifest, not a fixed constant (§17 (c), (g)). And
    nothing a tester's machine runs may name the owner's GitHub:
    `tests/noOwnerGitHub.test.ts`, §17 (d).)* *(2026-12-16: the refresh
    no longer reads `manifest.json` (`2e72e1b`): it reads only the
    release file at the fixed `PACK_RELEASE_ADDRESS`, with a 64 KiB cap
    and a 10 s limit that covers the body; an install takes its address,
    checksum and size from the built-in list by a direct lookup, and
    `mergeManifest` is used by nothing in main. §17 (h).)*

Added 2026-12-08 (§16):

14. **A card App draws over the first-run setup card** joins its
    `covered` list in `App.tsx` (today Keyboard Shortcuts, Report a
    Problem and New project) and is drawn after it, or at a higher z than
    its `z-[60]` (New project's `z-[70]`), or the setup card's capture
    listener takes its keys.
15. **A new file kind a person's camera or app writes**, that a log line
    could name, goes into `LOG_FILE_EXTENSIONS` (`src/shared/logText.ts`;
    a camera's into `CAMERA_EXTENSIONS`), and a sentence of main's that
    opens with a bare name into `OWN_SENTENCE`; a new rule keeps
    `withoutFileNames` idempotent (`tests/logFileNames.test.ts`).
16. **A font enters a pack only through `PACK_FONTS`**
    (`src/shared/assets/packFonts.ts`) with its licence text committed
    under `scripts/library-pack/licences/`; `scripts/build-pack.mjs`
    refuses anything else.

Added 2026-12-22 (§25):

17. **A picture drawn for a project when it opens**, with no press, goes
    through the same doors: a template through `templateFile`, every path
    of the record through `isLocalAbsolutePath` before any look, a name
    made of a hash and never of the project's text, a limit on its size.
    A file that is there is never drawn over, and a failure is not logged,
    because a title's words would be in the line.

Added 2026-12-24 (§26):

18. **`src/shared/localPath.ts` imports nothing.** Both sides of the IPC and
    `assetPath.ts` read it, so one import there can close a ring of files
    that import each other, and a file in a ring can be read before it is
    ready. It did: the window came up blank, with typecheck clean and every
    test green (§26 (d)). The share's sentence, `NOT_A_LOCAL_FILE`, is
    written there, and `errorText.ts` takes it from there. A new sentence
    or helper that file needs goes INTO it.
    `tests/importRings.test.ts` holds that it has no import, and that no new
    ring appears anywhere under `src`.

Added 2026-12-25 (§27):

19. **A library that runs on a person's computer is asked first whether it
    reports.** Two of the AI helper's did, by default, to Microsoft and to
    Google, and nothing on screen said so. Before a new one goes in: read
    its own privacy page, look in its files for addresses, and run it for
    five minutes watching for sockets, because one of the two waits a
    minute before it sends. onnxruntime is loaded only through
    `forge_sidecar/quiet_ort.py`, and the mediapipe library is not used
    again.

Added 2026-12-26 (§28):

20. **A new host, a new `fetch` or a new program started in `src/main` gets a
    line in "What leaves this computer"** (`src/shared/whatLeaves.ts`; on screen
    **Privacy** since 2027-01-01), which is what the app tells a person it sends. `tests/whatLeaves.test.ts` fails
    until it has one. And what a person writes in the Notepad goes nowhere but
    its own file.

Added 2026-12-26 (§29):

21. **A key that travels in an address has one function that writes the
    address.** It asks first whether the text is a key at all, never throws,
    and hands on nothing it caught: Node prints the whole of an address it
    cannot read, and a `Response` knows its own. The key's shape goes into
    `KEY_SHAPES` (`src/shared/errorText.ts`) in the same change.
22. **A box for a secret has no React `value`**: React writes a controlled
    box's text into the page's HTML. The page knows only whether something is
    typed, and empties the box in the step that sends it. The channel answers
    nothing, and throws one fixed sentence whatever went wrong, because a
    failed channel's words are logged.
23. **A pattern run over a stranger's text** (a caption, a title, a message)
    takes time by the text's length and no more, and has a test with 200,000
    of its worst character. One that did not held the whole app for 23 s
    (§29 (e)).

---

## 14. What was read for the whole, and CI

**By the session, at `9d51c68`, on the development Mac**: `npm run
typecheck` exit 0; the full suite (written to a file, the exit code read)
exit 0, Test Files 457 passed | 6 skipped (463), Tests 7486 passed | 67
skipped (7553): 15 new test files and 141 new tests since `baa41a0`; `npm
run build` exit 0. On the **harness page** in the Browser pane (the
harness's stand-in bridge, not the app; there the media address is a
stand-in, so B6's real answers cannot be read on it): `__forgeCensus()`
1274 checked, 13 skipped, missing [] (the three new rows are the Settings
row's three key lines, states `director-key-elsewhere`,
`director-key-plain-http`, `director-key-not-sent-on`);
`__forgeOverlapCheck()` on a fresh page per size: 110 states, 0 of each
fault, at 1100×680, 1440×900 and 1920×1080; `__forgeBestClipsCheck()` ok,
45 cases; `__forgeTileFileCheck()` ok, 77 checked, 19 steps;
`__forgeLookCheck()` 15 of 15; `__forgeCaptionLooksCheck()` ok;
`__forgeFoldoutCheck()` ok, 8 cases. The Settings panel is not one of the
overlap check's states, so how the three key lines wrap at the smallest
window was not measured.

**The probe** is the session's own, because no agent could start Electron
in its sandbox and the whole preview loads through the changed media
address: a one-off script kept outside the repo's tracked files
(`tests/output/_session-keep/security-fixes/probe/`: `probe.cjs`, and
`guards.cjs`, which is `src/main/mediaProtocol.ts`, `src/main/windowGuard.ts`
and `src/shared/windowGuard.ts` bundled by esbuild as they stood at
`9d51c68`), run in your Terminal panel on the development Mac. It registers
the `forge-media` scheme with the app's privileges, puts the real handler
and the real guards on a hidden window, and loads a page of its own (not
the editor) in two shapes, the built app's (a `file:` page) and the
development app's (an `http://localhost` page); userData was a temp
folder. Run on Electron 44.3.0 and again on 44.12.1, with the same results.
Its findings are in §2, §3 and §7. It is not the app, not Windows, not a
packaged build, not a dropped file, not a recording.

**By reading**: the session read the new files whole
(`src/shared/mediaServe.ts`, `src/main/mediaProtocol.ts`,
`src/shared/windowGuard.ts`, `src/main/windowGuard.ts`,
`src/shared/director/keyBinding.ts`, `src/shared/localPath.ts`) and the diffs
of `src/main/index.ts`, `src/main/ipc.ts`, `src/main/titles.ts`,
`src/main/reframe/analyse.ts` and `src/shared/director/provider.ts`, looking
for a request of the app's own that the new rules would refuse, and found
none: a moment's frame request holds only numbers and yes-or-no values
besides its path; every title file is named by a clip id or `<clip
id>-export`; a title template resolves inside the library root. *(2026-12-17: from
0.1.0-beta.2 an export's copies of cards are `e-<export id>-<n>` instead
of `<clip id>-export`, an id of 12 hex characters checked by main (§20).)*

**CI** (read from `api.github.com`, annotations and jobs only): at
`9d51c68`, run 47179136192, `macos-15` (job 144513170208) success and
`windows-latest` (job 144513169652) **failed**, in two tests of
`tests/windowGuardMain.test.ts` and nowhere else ("hands the system a link
in only two places" and "has no window-open handler but the guard's"). The
fault was in the tests: both built a file's name with `join`, which on
Windows writes `src\main\windowGuard.ts`, and compared it with
`src/main/windowGuard.ts`. The session fixed the tests in `17d677c`
(`repoName()` writes forward slashes; that test file only, on main after
this record's base) and proved the fix on the Mac by feeding the two checks
Windows-shaped names: with it they pass, without it they fail with the
Windows runner's two messages. `17d677c` was pushed with `cbf64db` and is
the head CI ran: run 47182165265, **green on both runners** (`macos-15` job
144524115689, `windows-latest` job 144524116223). So the security fixes,
the two updates and the test fix have a green run on both systems at
`17d677c`; `9d51c68` itself stays red on Windows for the reason above. The
annotations cannot tell a skipped test from a passed one, so
`filterInjection.int`'s control case on the 2018 ffmpeg is known only to
have not failed there.

---

## 15. The log file, the report and the update check (2026-12-03, later)

For `docs/BETA.md` R11's three notes of 2026-12-03 (`cae2057`, `fcbf50c`,
`c8453ab`, `e7f473b`, `b4837c3`, `efc181b`, `075df5c`; the caption faces'
`259e62b` and `5be7cb4` touch none of this). The session's design and its
agents'; written at `075df5c`. It says what is taken out, what is kept,
what gets through and what was measured; it does not make the log or the
report private.

**(a) The requests main can now make.**

| request | when | what it carries | what it trusts of the answer |
|---|---|---|---|
| `POST https://3dit.meme/api/report` (`REPORT_ADDRESS`, `src/shared/report.ts`) | Send on the Report card, only after the card was shown a preview, one at a time | JSON of five fields: the version, the system label, the message (trimmed, at most 4000), the email (at most 200, one address, or empty), the log lines the card showed (at most 200, fitted under 64 KB); the one header `content-type: application/json`; no cookie, no key | only a 2xx whose first 4,096 bytes parse as `{"ok":true}`; anything else is `REPORT_NOT_SENT`; a redirect is an error; 15 s |
| `GET https://api.github.com/repos/spyki-a/forge/releases?per_page=20` (`RELEASES_ADDRESS`, `src/shared/update.ts`) | Check now in Settings › Updates; and once per run, 15 s after the window is ready, in a packaged app with the switch on | `accept: application/vnd.github+json`, `user-agent: 3dit`; nothing of the app's version or of the person | only status 200; at most 2 MB, else refused; of the first 100 entries only `draft`, `tag_name` and `html_url`; a page only when it is that release's own tag page; a redirect is an error; 10 s |

Both go through Node's `fetch` in main with `credentials: 'omit'` and
`cache: 'no-store'` (`src/main/report.ts`, `src/main/update.ts`; the exact
options pinned by `tests/reportMain.test.ts` and
`tests/updateMain.test.ts`). The page names neither address. Beside the
servers you set (the model servers, the voice) and the downloads a press
starts (the AI helper's pack, the models, yt-dlp, the library pack), these
two are the app's only requests, and the launch check is the one that
runs with no press at all (the session's reading).
*(2026-12-08, later, `528cbea`: the second row is gone. The update check
is `GET https://downloads.3dit.meme/latest.json` (`UPDATE_FILE_ADDRESS`),
`accept: application/json`, at most 4 KiB read, one object's `version` and
`page` only, at the same moments; the asset packs and their list moved to
downloads.3dit.meme too, `d41a826`. The present table is §17's.)*
*(2026-12-26: in the development app a connected phone is a third: 3dit asks
Telegram for messages for as long as it is open, with no press, §29.)*

**(b) The files the app now writes.** `userData/logs/main.log`,
`main.1.log` and `main.2.log`, about 1 MB each, three at most; and
`settings.json` gains `updates` (`notice`, `later`), main's key, which the
window's settings channel refuses. No report file, no email on disk, no
download. Copy puts the whole report, the email included, on the
clipboard: the person's own press.
- **Taken out of every line** before it is written and again when it is
  read back for a report (`redactText`, `src/shared/logText.ts`; the
  order is `fcbf50c`'s): the exact saved keys (the Director's hosted key
  and the hosted voice's, from `savedKeys()`, at least 4 characters, as
  saved, percent-encoded or JSON-escaped); key-shaped text (`errorText`'s
  shapes, `Authorization: Basic`, an `api-key` field, `gsk_`, `ghp_`,
  `gho_`, `hf_`, `github_pat_`, and since 2026-12-26 a Telegram bot's, §29
  (a)); any `/Users/<name>`, `/home/<name>`,
  `<drive>:\Users\<name>` or `Documents and Settings\<name>`, in any case,
  either slash, doubled, JSON's `\/`, percent-encoded and the 8.3 short
  form; the person's own home in those forms, including a home under no
  account folder (`075df5c`); V8's quote of a model's answer in a JSON parse
  error. Then the cut at 2,000 characters. A batch whose saved keys cannot
  be read is dropped; nothing is read back then either. Guarded by
  `tests/logText.test.ts` and `tests/logWriter.test.ts` (the real writer,
  the keys from main's own store), each guard mutation-checked.
- **Kept on purpose**: media file names (`Bride 5.30pm.mp4`; the folder
  becomes `~`), in ffmpeg's lines, the export's command line, failed
  imports and the page's errors. Your choice whether that stays
  (`docs/BETA.md` R11, "Left open"). *(2026-12-08: no longer; §16 (a).)*
- **Never written by the new code**: a job's input or name; anything of a
  report (main's report sentences name neither the email nor the words;
  `tests/reportMain.test.ts`, "what never reaches a report or the log").
- **Known to get through** (the agents' reports): a line that quotes only
  part of a key keeps that part (only the whole saved key is matched); the
  voice endpoint's error body (`src/main/voice.ts:208`, its key taken out)
  and Ollama's error sentence (`src/main/director.ts:401`) are thrown, so
  the wrapper writes them, and a local voice server's refusal could echo
  the narration's words; an address is not cut to its host (a failed
  download's message can name the link).

**(c) The new channels** (`src/main/ipc.ts`, inside `registerIpc`, so the
log's wrapper covers each): `report:preview` (takes nothing);
`report:send` and `report:copy` (an object, read by `readReportInput`:
the message and the email trimmed and capped, `includeLog` only when
exactly `true`, every other field, a page's own `log` or address
included, dropped); `update:state` (takes nothing); `update:notice` (a
boolean, anything else refused with "Expected the switch on or off");
`update:check` (takes nothing; the only update channel that reaches the
network); `update:later` (takes nothing; main saves the version its launch
check offered). Main sends `update:available`, which the page reads again
as a stranger's (`readUpdateFound`). Download opens a page through
`window.open`, so the window guard's https rule (§3) still decides; main
hands the system a link in the same two places as before. **Help › Show
Logs is not a channel**: the menu item calls main's `showLogs` itself, and
the preload holds nothing for it (`tests/logIpc.test.ts`).

**(d) The receiver, as a stranger meets it** (`cloud/report/functions/api/report.js`):
anything but POST 405; not sent as `application/json` 415 (a page cannot
make its visitors' browsers send JSON here without asking first, and that
asking, OPTIONS, gets 405); over 64 KB 413; past 20 from one address in the
clock hour 429, every POST under the size limit counted; not JSON or no
message 400; anything failing inside 500; else 200. The answer is
`{"ok":true}` or `{"ok":false}` and nothing more. It keeps the five fields,
each capped again (version 40, system 80, message 4000, email 200 and only
one address, a log line 2100, the last 200 lines), for 180 days; the
counter is keyed by a SHA-256 of the address and the day, with the site's
`RATE_SALT` when set (without it, someone who can read the KV store could
try every address, as the README says), and expires in 2 hours. Nothing
answers a request to read a report. **It is not deployed**: it has never
run on Cloudflare; `tests/reportReceiver.test.ts` drives the function
under Node 24 with a stand-in KV. *(2026-12-08: deployed by the session on
the owner's answer, and read on Cloudflare; §16 (b).)*

**(e) What was measured, and what was only read or tested.** The
session's probe in real Electron (Electron 44.12.1, Chrome
152.0.7977.169, the Mac; `src/main/log.ts`, `report.ts` and `update.ts`
bundled as they stood at `075df5c`, a hidden window and channels of its
own, a temp userData, a made-up key and names; not the app, not Windows,
not a packaged build): the start line written; a failed channel written as
`error ipc probe:throws failed: could not open ~/Movies/Bride 5.30pm.mp4
(asked with [key]`, the page's rejection text unchanged (it still holds
whatever the handler threw: the log changes nothing on the page's side);
two lines per failed channel, the wrapper's and Electron's own with its
stack; the page's errors and warnings written and its `console.log` not;
in the whole file the made-up key, the account name and the home folder
0 times, the media file names kept; the preview and Copy made no request;
the release list asked exactly as in (a), and GitHub answered 200 with an
empty list. **Only tested or read**: Send to a real receiver (none
exists; 2026-12-08: the receiver exists and was read on Cloudflare by the
session's own requests, §16 (b); Send from the app is still not pressed),
the receiver on Cloudflare, a redirect answer in Electron's own
`fetch`, Help › Show Logs, the card and the bar in the real window,
anything on Windows beyond CI, a packaged build's launch check. CI at
`e866905` (run 47229198081): green on both runners.

**(f) What is left**, from the whole review (`docs/BETA.md` R11, "Left
open", has the rest):
- `report:send` can send the same previewed report again and again (one at
  a time) and `update:check` has no bound in main: waits, because each
  needs the page's own code to misbehave, and the receiver's 20 an hour
  and the page's one-check rule bound them today.
- Each failed channel writes two lines: left, since the second holds the
  stack; it costs a report two of its 200 lines.
- The one-send-at-a-time test fails, with its guard removed, only by its
  120 s time-out: still a failure, so left.
- The receiver's version cap (40) is below `VERSION_MAX` (64): today's
  versions fit; to be tied together if a longer one is ever shipped.
- The two error bodies of (b): no code change by the whole review; the
  person sees the lines before any Send.

(Added 2026-12-03, later.) Your choices from these three pieces
(deploying the receiver, file names in the log, where "send it another
way" points, the two Help items) are `docs/CLIPS.md` §16.147-150; the
caption faces' two are §16.151-152. `docs/CHECKLIST.md` asks four in
short form: §16.147, §16.148, §16.150 and the security fixes' §16.143.

---

## 16. The log's file names, the report's receiver, the setup card and the release (2026-12-08)

For the owner's answers of 2026-12-08 (`docs/CLIPS.md` §16.147, §16.148,
§16.150; §16.143 left to the session's recommendation, §11) and for
`docs/BETA.md`'s notes of that day: R11's two changes, the first-run setup
screen, R6, R7, R8, R9 and R10. Run A `e35b5a7..48bacf0` (`6850863`,
`20b7d51`, `671c820`, `f544f4e`, `dbc90d8`, `020e61a`, `48bacf0`), run B
`48bacf0..81aab0a` (`83a5747`, `cbd600e`, `21cb5d4`, `0e167f5`, `76599e8`,
`ad69322`, `689dc67`, `bad6c77`, `81aab0a`); the session's design and its
agents'. It says what is taken out, what is kept, what gets through and
what was measured; it does not make the log, the report or the app
private.

**(a) The log's file names** (`withoutFileNames`, `src/shared/logText.ts`,
`6850863`, `20b7d51`, `48bacf0`). Run LAST in `redactText`, so after the
keys, the account folders, the home and the parse quote (§15 (b)), on
every line written and again on every line read back for a report.
- **Taken out, in this order**: an earlier pass's `[file]` turned into the
  pass's own mark, so a second run changes nothing; the app's own code set
  aside (below); a quoted rooted path; an unquoted rooted path (a `file:`
  address, `~`, a drive letter as written, escaped for a filter or
  percent-encoded, a share, a separator after a space, a quote, a bracket,
  `=`, a backtick, `;` or ": "), up to a known extension or a stop; main's
  own sentences that open with a bare name (`<name> could not be read`,
  `… could not be converted`); a bare name, or a relative path with no
  space, ending in a known extension (`LOG_FILE_EXTENSIONS`: every media
  kind the app imports, the project and look files, `.cube`, the caption
  files, `.svg`, `.txt`, `.json`, `.part`, and the camera kinds `mts`,
  `m2ts`, `mxf`, `braw`, `r3d`, `cr2`, `cr3`, `nef`, `arw`, `dng`, `raf`,
  `orf`, `rw2`). Each becomes `[file]` plus its known extension, a folder
  `[folder]`.
- **Kept on purpose**: the app's own code paths, with line and column
  (`app.asar`, `node_modules`, `out/main` and the like, development's
  `src/main`…, the AI helper's `forge_sidecar` and `site-packages` frames,
  the bundled ffmpeg and ffprobe), so a fault can be found; a failed
  export's graph script's own name, `graph-<uuid>.txt` (its folders go).
- **Known to get through** (the code's comment, `cloud/report/README.md`,
  and `docs/TESTERS.md` say so): a bare name with spaces in a sentence the
  app does not know; an extension not on the list; a project's, a clip's
  or a linked video's title, a yt-dlp line's included; a relative path
  with a space; a quoted name holding its own quote followed by a space;
  the bytes already on disk from an earlier build (Help › Show Logs opens
  the raw file; only a report's lines are cleaned on read-back). Two cost
  only diagnosis, in the safe direction: the unquoted Windows
  `C:\Program Files\3dit\…\ffprobe.exe` comes out half-eaten (nothing of
  the person's), and huggingface address paths become `[file]`.
- **Guarded by** `tests/logFileNames.test.ts` (every measured shape, the
  kept code, the camera names, idempotence), `tests/logWriter.test.ts`,
  `tests/logText.test.ts` and `tests/integration/logFileNames.int.test.ts`
  (the bundled ffmpeg's own lines, passed on the Windows runner at
  `48bacf0`), each guard mutation-checked.
- **The session's probe** (Electron 44.12.1, the Mac, at `48bacf0`: the
  real log writer, channel wrapper and console capture bundled from
  `src`, a window and channels of its own; not the app, not Windows, not a
  packed build): three failing channels (a Mac path with spaces, an
  apostrophe and brackets; `D:\…\A001_C002.R3D`; a `\\NAS\…` share), a
  page console error with a bare name, the bundled ffmpeg's words about a
  broken `.mov` and a `.NEF`, a main console error: in `main.log` none of
  the fifteen personal words, no key, no account name; `[file].mov`,
  `[file].r3d`, `[file].mp4`, `[file].nef` and `[file]`; the app's
  `…/app.asar/out/main/index.js:12:5` kept; each failed channel two lines,
  both clean; a raw line written as an earlier build would came back from
  `lastLogLines` as `… ffmpeg: [file].mov: No such file or directory`.
  Frames of files outside the app's code read `at [file]`; "(asked with
  Bearer <key>)" still loses its closing bracket.

**(b) The receiver, the card's one link, and Copy.**
- **The receiver is live** on the owner's Cloudflare since 2026-12-08,
  deployed by the session through the owner's Terminal: the `REPORTS` KV
  namespace bound in the site's `wrangler.toml`, `functions/api/report.js`
  identical to `cloud/report/functions/api/report.js`, the `RATE_SALT`
  secret set and never shown. Read afterwards: GET
  `https://3dit.meme/api/report` 405 `{"ok":false}`; one test POST 200
  `{"ok":true}`, stored under a `report:2026-12-08T15:34:45.624Z:…` key and
  left there; a `text/plain` POST 415; the front page 200; `/api/notify`
  405 to a GET, as before. What it stores is §15 (d)'s: the five fields,
  each capped again, for 180 days (`KEEP_SECONDS`); the hourly counter
  under a SHA-256 of the address, the day and the salt, for 2 hours.
  Nothing answers a request to read a report. **Send from the app has not
  been pressed.**
- **Copy leaves the email out**: `reportText` (`src/shared/report.ts`)
  writes the message, the version, the system and the log lines and no
  email, and the card hands `copyReport` an empty email (`20b7d51`), since
  Copy's text may be pasted on a public page; Send's body
  (`src/main/report.ts`, `bodyFor`) still carries the email, to the
  receiver only.
- *(Later on 2026-12-08, `bb480c7`: the card's link below is gone, and
  the card opens no link at all, §17 (b).)*
- **The card's one link** (`ReportProblem.tsx` `openIssuesPage`):
  `window.open(REPORT_ISSUES_ADDRESS, '_blank', 'noopener,noreferrer')`,
  the fixed `https://github.com/spyki-a/forge/issues`, never built from
  anything the page or the network supplies, so main's window guard
  (`src/main/windowGuard.ts`, `linkToOpen`, https only) hands it to the
  browser. The Help menu's `Report an Issue` and its `shell.openExternal`
  are gone: `src/main/menu.ts` calls the shell only for Show Logs
  (`showItemInFolder`). `tests/windowGuardMain.test.ts`, "hands the system
  a link in only one place: the guard (https only)": every `openExternal`
  in `src/main` is in `windowGuard.ts` or `index.ts`, `index.ts`'s only as
  `guardEveryWindow(app, pages, (url) => shell.openExternal(url))`, none in
  `menu.ts`, no `shell[` or `Reflect.get(shell` anywhere in main, and the
  guard calls it only with `linkToOpen`'s result.
- **Two findings about the site, older than this work and not fixed**
  (the fix redeploys the site and needs the owner's word): 3dit.meme serves
  its own `wrangler.toml` and `README.md` as files (KV ids and local folder
  names, no secret); its privacy page has no line about reports.

**(c) The new channels and requests.**
- `depth:subjectModel` (`src/main/ipc.ts`, inside `registerIpc`, so the
  log's wrapper covers it): nothing, `{}` or `{ download: boolean }`;
  any other key, a non-object or a non-boolean is refused
  (`subjectModelRequest`, `src/shared/subjectModel.ts`), never read as a
  status ask; a fetch only on `download` exactly `true`, one shared fetch.
  `depth:subjectModelCancel` takes nothing. Main sends
  `depth:subjectModelProgress`. `setupSeen` goes through the existing
  `settings:set`, which already refuses main's keys. No new channel takes
  a path, a name or an address. `tests/subjectModelIpc.test.ts`.
- **A new request, the AI helper's, only on a press**: the subject
  finder, `onnx-community/BiRefNet_lite-ONNX` `onnx/model_fp16.onnx`
  (114,538,221 bytes) at depth's pinned `MATTE_REVISION`, fetched by the
  helper's Python through `huggingface_hub` from huggingface.co, which
  redirects to its `*.hf.co` store, into the models folder under
  userData. The same file the first depth bake already fetched unnamed;
  the status ask is a look in the local cache. Main makes no new request
  (the critics' grep: no new `fetch`, `net.request`, `spawn` or
  `execFile` in `src/main` or `src/preload`).
- **The setup card opening by itself runs Settings' model-server check
  once** (`ModelServersSection`'s refresh, `directorStatus` in
  `src/main/director.ts`): main asks Ollama's address (this computer's
  `127.0.0.1:11434` by default) for its model list, and the OpenAI-shaped
  server's address for its list when one is set up (this computer's
  `127.0.0.1:1234/v1` by default; a hosted address only with a key the
  key rule lets go, §8). A fresh install has nothing saved; a development
  folder with a hosted address now asks it once at the first launch with
  no press. Kept by the session.
- **The update check** is unchanged (§15 (a)); the app's version is now
  `0.1.0-beta.1`, so a published release above it would show the notice.
  *(Later on 2026-12-08: the check reads the owner's `latest.json`, not
  GitHub's releases, §17 (a).)*

**(d) The library pack.** `scripts/build-pack.mjs` and
`scripts/stage-library.mjs` now refuse, before writing, a pack holding a
font not on `PACK_FONTS`, a font not directly in `fonts/`, a listed font
without its licence text, a licence text that is not the committed one
byte for byte, or a member whose first bytes are a font's whatever its
name; a listed name is still not checked against its bytes' hash.
`sfxx/cinematic` is left out. **Pack v1, which `BUILT_IN_MANIFEST` still
names and which is public on `spyki-a/forge-assets`, holds faces the
project has no licence to hand on** (the ten system or proprietary
families, the personal-use and demo faces, and the nineteen unclassified,
`docs/ASSETS.md`). Pack v2 (54,609,954 bytes, sha256
`63a1055f70a44bcfaf0b59f93f863a9f0350d33dcabe5619e36d7438ef0251d0`) is
built on the development Mac and **not uploaded**. *(Done later on 2026-12-08, on your "yes go ahead": v2 was uploaded as release `assets-v2` on `spyki-a/forge-assets`; the session fetched it with no credentials, 54,609,954 bytes and the same sha256; `BUILT_IN_MANIFEST`'s library record now names v2 and both sizes in `docs/TESTERS.md` read 52 MB. `assets-v1` is still up: whether it comes down is your choice.)* An installer now
carries only the four tracked files under `assets/` (the
`extraResources` filter, `tests/packaging.test.ts`). *(2026-12-24: and the
app's own props (138 since 2026-12-26), `assets/app_props/*.png`, since `16eaaf8`; the same
filter and test, §26.)*

**(e) Signing and the release.**
- **The Mac app is signed ad hoc** (`identity: '-'`), with the hardened
  runtime, not notarised; the DMG is unsigned. One entitlements file for
  the app and every helper: `allow-jit` and
  `allow-unsigned-executable-memory` (exceptions to the runtime's
  code-signing rules for V8's generated code, electron-builder's own
  template), `disable-library-validation` (lets the app load a framework
  signed by another identity: with an ad-hoc signature dyld otherwise
  refuses Electron Framework, "different Team IDs", the builder's
  measurement on Electron 44.12.1, so the app cannot start), and
  `device.audio-input` (the microphone, which the runtime otherwise
  refuses). No camera, no App Sandbox, no network key.
  `scripts/check-mac-signature.sh` checks each key is true on the app and
  each helper, in CI's package job.
- **The release job** asks for the repository's only write token
  (`contents: write`, on that job alone, GitHub's own token, no stored
  secret, no third-party action), keeps no credential in `.git/config`
  (`persist-credentials: false`), takes nothing from the tag but through
  `tagVersion`, puts no `${{ }}` expression straight into a `run:` line
  (`tests/releaseCi.test.ts`), refuses a published release and makes a
  DRAFT pre-release. **A draft is not private**: it is hidden from the
  public releases page and from the update notice (`newestRelease` skips
  drafts), but the tag run's installers are artifacts any signed-in GitHub
  user can download from the run's page for 14 days, as every manual
  run's already were. *(Later on 2026-12-08: the notice reads no release
  at all and the draft is only the archive; testers get the installers
  from the owner's storage, §17 (e). The artifacts stay downloadable by
  any signed-in user while the repository is public.)* The test and package jobs run `npm ci` with the
  repository's default token permission; the owner is asked to set
  Settings > Actions > Workflow permissions to "Read repository contents".
- **Windows**: an installed build claims `meme.threedit.app` as its
  Application User Model ID before any window; development does not. The
  uninstaller removes only `%APPDATA%\3dit\python` (`build/installer.nsh`),
  never the old Forge's `forge` folder.

**(f) What was measured, and what was only read or tested.** Measured: the
probe of (a); the receiver's answers of (b), by the session from the
owner's Terminal; on CI at `81aab0a`, `windows-latest`, libass reading a
face from the pack's folder under a path with a drive letter, a space
and an apostrophe (`docs/BETA.md` R6). Only tested or read: the signing
(no installer has been built from these commits; the CI signature check
has run only on signed copies of Electron's app, on the development Mac,
and on `macos-15` at `81aab0a` it could not make its copies, `docs/BETA.md`
R8; at `252e8f9`, run 48184928230, nine of its ten cases passed on
`macos-15`, and the tenth showed that the runner does not enforce library
validation: an app signed with it ON started there, while the development
Mac refuses it at the start, so on CI only the entitlement check holds
`disable-library-validation`; why the runner differs was not measured
then, and was at `25aedcc`, green on both runners later that day: the Mac
job's notice reads "System Integrity Protection status: disabled."), the
release job (never run; gh's real "release not found" words not
read), the entitlements in a real pack's helpers, Gatekeeper, SmartScreen,
the microphone under the hardened runtime, the uninstaller, Send from the
app, the subject finder's fetch from the card, anything on Windows
beyond CI.

**(g) What is left**, one line each:
- Notarisation and a Developer ID: the fee stays deferred; testers use
  Open Anyway.
- `allow-unsigned-executable-memory`: kept until a real pack's start is
  measured without it.
- Read-only default token permission: the owner's setting; top-level
  `permissions` was declined to keep the plain push run unchanged.
- SHA256SUMS and attestations with a release: after the beta.
- A hash per `PACK_FONTS` record: the pack fixtures would need rebuilding
  around the Noto faces.
- Pack v2's upload, the manifest's move, and whether `assets-v1` comes
  down: the owner's yes first. *(Later on 2026-12-08: the upload and the
  move done; `assets-v1` still the owner's choice.)*
- The log's gaps (titles, names with spaces) and its `[forge]` tags: after
  the beta.
- The site's own files served, and a privacy line about reports: the
  owner's word, since the fix redeploys the site.
- A release-job re-run in the seconds around Publish would set it back to
  a draft: a note, not a change. *(Later on 2026-12-08: the draft is only
  the archive, §17 (e).)*

---

## 17. The app off the owner's GitHub (2026-12-08)

For the owner's words of 2026-12-08 (`docs/BETA.md`, the top block of
2026-12-08/09: "i dont want to add the git link my site everything in the
cloudflare becauuse after it ill keep the repo private only in the
website stays public", and then "im saying in general not private right
away it stays we can use it"). The repository is public today and stays
so for now. Commits `528cbea`, `bb480c7`, `2673002` (the update check and
the Report card), `d41a826`, `50cf83b`, `63ff2d2`, `3cc4b98` (the packs,
the tester guide's host, the publish script) and `aeaff11` (the whole
review's fixes); the session's design and its agents'; written 2026-12-09
at `50cf8fb`. It says what each request asks and trusts, what opens a
link, what guards the rest and what was measured; it does not make the
storage or the release private.

**(a) The update file.**

| request | when | what it carries | what it trusts of the answer |
|---|---|---|---|
| `POST https://3dit.meme/api/report` (`REPORT_ADDRESS`) | Send on the Report card | unchanged, §15 (a) | unchanged, §15 (a) |
| `GET https://downloads.3dit.meme/latest.json` (`UPDATE_FILE_ADDRESS`, `src/shared/update.ts`; `src/main/update.ts`) | Check now in Settings › Updates; and once per run, 15 s after the window is ready, in a packaged app with the switch on (unchanged) | `accept: application/json`, `user-agent: 3dit`; nothing of the app's version or of the person | only status 200; at most `UPDATE_ANSWER_MAX_BYTES`, 4 KiB, read, else refused; JSON; one object's `version` and `page` only; a redirect is an error; 10 s |
| `GET` a pack's `url`, `https://downloads.3dit.meme/packs/<release>/<file>` (`BUILT_IN_MANIFEST`, `src/shared/assets/pack.ts`; `download`, `src/main/assets/packs.ts`) | Get or Update on a pack, a press | no header of the app's own; no credentials | a 2xx (`response.ok`) with a body to stream; the read stops past the manifest's `bytes`; the sha256 equal to the manifest's before anything is unpacked; a redirect is an error; 30 minutes in all |
| `GET https://downloads.3dit.meme/packs/released.json` (`PACK_RELEASE_ADDRESS`, `src/shared/assets/pack.ts`; `readReleaseFile`, `src/main/assets/packs.ts`). *(2026-12-16, `2e72e1b`: replaces the read of `manifest.json` beside the library's archive, `manifestAddress()`, which is gone.)* | only after a press: the pack list's Refresh, opening the list with the Library's package button, the empty drawer's Get button, the list's reload after an install the person pressed (one on the setup card included) or a cancelled one; never at start, never by the list that opens by itself, never by the setup card's own opening | no header of the app's own; no credentials | a 2xx, read to at most `RELEASE_MAX_BYTES` (64 KiB, in bytes), as JSON; of it only a plain object's `released` array, and of that only strings in `HELD_PACK_IDS` (`releasedPacks`): it can release a held built-in pack and nothing else; over the cap, not JSON or another shape releases nothing; any other status (404) releases nothing; a throw (offline, a redirect, the limit) keeps the last answer; a redirect is an error; one 10 s limit (`RELEASE_TIMEOUT_MS`) covering the body; kept in memory only |
| `POST https://api.telegram.org/bot<key>/<method>` (`src/main/phone/telegram.ts`). *(Added 2026-12-26, `f9f942e`: the development app only, §29.)* | from Connect on Settings > Telegram to Disconnect, with no press: one ask for messages after another while 3dit is open, and one for each thing said to the phone | the key, in the address; JSON with what the method needs, the words for the phone among it; `content-type: application/json`, `user-agent: 3dit`; no credentials | JSON, read to at most 5 MiB for a list of messages and 256 KiB for anything else; each message read as a stranger's (`readMessage`, `src/shared/phoneMessage.ts`); a refusal by its number; a redirect is an error; 45 s at most |

`readUpdateFile` refuses an array (even one carrying a `version`), a
string, a number, `null`, `{}`, a `version` that is not a string or does
not parse as `parseVersion` reads it (capped at `VERSION_MAX`, 64, before
it is matched), and the tag form (`v0.1.0-beta.2`): each is a failed
check, `UPDATE_NOT_CHECKED`, as are a non-200, an empty body, text that is
not JSON and an answer past the cap; a time-out or no network is
`PLAIN_TOO_SLOW` or `PLAIN_NO_NETWORK` through `networkFailure`. Anything
else in the object is ignored. **The page rule**: `safeDownloadPage` takes
a `page` only when it is a string of at most `PAGE_MAX` (512) characters
whose WHATWG parse is exactly what was written, starts
`DOWNLOAD_PAGE_PREFIX` `https://3dit.meme/`, and goes on with `download`
and, if any, lowercase words under it (`/^download(?:\/[a-z0-9-]+)*$/`).
So it refuses http, another host (the storage's included),
`3dit.meme.evil.example`, a sub-host, a user name or password, a port
(`:443` written out too), a backslash, an encoded slash or walk, dot
segments, capitals, a line break, a file (any dot), a query, a fragment, a
trailing slash, the home page, another page of the site (`/pricing`,
`/api/report`, `/downloads`), `file:`, `javascript:`, and the old GitHub
release page. **The fallback**: `downloadPageFor` gives the fixed
`DOWNLOAD_PAGE`, `https://3dit.meme/download`, for no page or a refused
one, so a newer version always has its Download and the button only ever
opens an address under that page; main reads the file this way and the
page reads main's notice again the same way (`readUpdateFound`). **Never
logged**: the launch check's failure is one line, `the update check
failed: <sentence>`, the sentence one of the app's own; no status, header
or byte of the answer (`tests/updateMain.test.ts`, with a made-up secret
in the body and headers). Beside the requests above, the AI helper's
pack, its models, the subject finder, yt-dlp and the servers you set are
unchanged (§15 (a), §16 (c)): none goes to the owner's GitHub.

**(b) The Report card opens no link** (`bb480c7`). Its GitHub line, the
issues address and `openIssuesPage` are gone; `REPORT_NOT_SENT` is again
"The report could not be sent. Press Copy to keep it, and send it another
way."; Copy still leaves the email out. `tests/renderer/reportCard.test.tsx`
finds no link, `href`, `window.open` by any spelling or `openExternal` in
the card. **The window guard's rule is unchanged**: `linkToOpen`
(`src/shared/windowGuard.ts`) answers any `https:` address with a host and
null for anything else, with no list of addresses; `guardWebContents`
(`src/main/windowGuard.ts`) hands that answer to `shell.openExternal` and
always denies the window. So today it lets through every https address a
page asks to open. What asks, in the page's code today: the update bar's
and the Settings row's Download, through `openDownloadPage`
(`UpdateBar.tsx`), the page's ONE `window.open`
(`tests/renderer/updateNotice.test.ts` scans `src/renderer/src` and finds
it only there), always an address under `https://3dit.meme/download`;
and an https address inside one of the AI helper row's sentences in
Settings (`linked`, `SettingsPanel.tsx`, an `<a target="_blank">`, the
Visual C++ line, say). *(2026-12-26: and `https://web.telegram.org` on
Settings > Telegram, through the same `linked`, §29.)* `src/main/menu.ts`
opens no link.
`tests/renderer/updateNotice.test.ts` also holds
`linkToOpen(DOWNLOAD_PAGE)` equal to `DOWNLOAD_PAGE`, so a narrower guard
cannot silently leave Download doing nothing.

**(c) The packs** (`d41a826`, `3cc4b98`). The twelve `url`s moved from
GitHub's release assets to `https://downloads.3dit.meme/packs/`; ids,
versions, sizes and sha256 unchanged. One `PACK_REQUEST`, `{ redirect:
'error', credentials: 'omit' }`, on the download and on the refresh: until
2026-12-08 a redirect was followed to any host (GitHub answers an asset
with one); now a redirect is refused, which the screen reads as no answer.
The download's read stops once it passes the manifest's `bytes`, and what
was read then fails the checksum sentence; an answer with no body to
stream is refused with "<name> could not be fetched (<status>)", never
read whole by `arrayBuffer()`. *(2026-12-19: from 0.1.0-beta.2, Round 8
of the fine-tuning (§23), a refused status or a missing body reads
"<name> could not be downloaded right now. Try again later.", and a
refused redirect, like any other network failure, "<name> could not be
downloaded. Check the internet connection, then try again."; the request
rules are unchanged.)* The sha256 still decides what is unpacked,
before anything is written; `safeMemberPath` and the staging swap are
unchanged. **What the refresh may still accept**: a `manifest.json`
published beside the library's archive is merged over the built-in list,
and `mergeManifest`'s `isPack` takes any `url` that starts `https://`, any
id that passes `isValidPackId`, and any sha256 string; the refresh's read
has no byte cap of its own. Nothing is published there (404 on
2026-12-09). Left for after the beta. *(2026-12-16: no longer, since
`2e72e1b`: the refresh no longer reads a pack list, so no fetched entry
is merged; `mergeManifest` and its tests remain in shared code, used by
nothing in main; the install handler takes the pack from
`BUILT_IN_MANIFEST.packs` by id. (h).)*

**(d) `tests/noOwnerGitHub.test.ts`** reads, comments included, every
source file under `src/` and what a tester's machine also runs or reads:
`sidecar/forge_sidecar` (its Python, `__pycache__` skipped), `build/`
(the installer's script, plist and icons), `package.json` and
`electron-builder.yml`. It requires: no `api.github.com` anywhere; every
`github.com/<owner>` (with or without `www.`, in any case, and an owner
held in a `const` read through it, as yt-dlp's `${OWNER_REPO}`) to be one
of `ALLOWED_OWNERS`, `astral-sh` and `yt-dlp`, the third parties the app
really downloads from (the AI helper's interpreter, yt-dlp's release); the
owner's name, `spyki-a`, nowhere, in any case; and
`*.githubusercontent.com` only in the AI helper's four download files
(`src/shared/sidecar/row.ts`, `src/shared/sidecar/pack.ts`,
`src/main/net/fetchFile.ts`, `src/main/net/chromiumFetch.ts`), because
GitHub's asset hosts carry no owner's name and a pasted asset address
would pass the owner check. Self-checks make sure the scan finds the two
third parties and reads each kind of shipped file, so an empty scan cannot
pass for a clean one. Why: the owner's decision that the app needs nothing
of theirs on GitHub, and once the repositories are private any such
address answers 404. Not read by it: `.github/`, `docs/`, `CLAUDE.md` and
`tests/`, which no tester's machine runs; the samples in
`tests/logFileNames.test.ts` and `tests/windowGuard.test.ts` still name
the owner's repository as test data.

**(e) The publish script** (`scripts/publish-downloads.mjs`, `63ff2d2`).
Run by hand, from the owner's Terminal on the Mac, after a CI run has
built both installers (for beta.1 a manual run at the commit the owner
then checks, before any tag; from beta.2 on a `v*` tag's run,
`docs/PACKAGING.md`): never CI, never the app. It holds no key and reads none: wrangler's
own sign-in (`npx wrangler login`) is the owner's. It checks the folder
holds exactly one `.dmg` and one `.exe` named as `electron-builder.yml`
makes them for `package.json`'s version, refuses an empty file or one over
314,572,800 bytes, prints each file's bytes and sha256, builds `latest.json`
from the app's `DOWNLOAD_PAGE` and checks it with the app's
`readUpdateFile`. It runs `npx wrangler r2 object put …` through
`execFileSync` with an argument array, never a shell string, the
installers first and `latest.json` LAST, and stops at a failed put before
`latest.json`; the real puts refuse on Windows, where `npx` is a `.cmd`
that Node runs only through a shell. `--dry-run` prints the commands and
puts nothing. Bucket `3dit-downloads`, keys `releases/<version>/<name>` and
`latest.json`. `tests/publishDownloads.test.ts` drives it with a stand-in
`npx` on a PATH that cannot reach wrangler. The CI `release` job still
makes a DRAFT (the archive, `contents: write` on that job alone, as §16
(e)); nothing on GitHub announces a version.

**(f) What was measured, and what was only read or tested.** Measured by
the session, 2026-12-08/09, with `curl` and no credentials: the twelve
packs at the code's final addresses each 200 directly, no Location
header, Content-Length equal to the manifest's bytes; the smallest
fetched whole, its sha256 equal; `manifest.json` beside the library 404
with no redirect; `latest.json` 200 directly, `application/json`, 62
bytes, `public, max-age=60`, the body
`{"version":"0.1.0-beta.1","page":"https://3dit.meme/download"}`;
`https://3dit.meme/download` 404. At `aeaff11`: typecheck, the suite
(8007 passed | 68 skipped (8075)) and the build exit 0; on the harness
page (not the app) the census 1345 checked and the Report card's failed
state with no GitHub word and no link. CI green on both runners at
`50cf8fb` (run 48222513456). **Not run by anyone**: the update check
against the live file from the app, Check now, the bar, Download, a
pack's Get and the Report card in an installed app; a redirect answer
against `redirect: 'error'` on a live socket (the critic's sandbox refused
a local listen; undici's documented behaviour and the stand-in fetch
model it); a real run of the publish script (only its tests'
`--dry-run`). Its Windows refusal is guarded only by a case that runs on
the Windows runner, whose job was green at `50cf8fb`; the annotations do
not tell a passed case from a skipped one.

**(g) What is left**, one line each:
- `mergeManifest` takes any https `url` from a fetched `manifest.json`, and
  the refresh's read has no byte cap: after the beta. *(2026-12-16: closed
  by `2e72e1b`: the refresh reads only the release file, with a 64 KiB cap
  and a 10 s limit that covers the body, and `mergeManifest` is used by
  nothing in main. (h).)*
- A stalled pack download has no idle limit (only the 30 minutes): after
  the beta.
- `npx wrangler` is not pinned; the size limit was read in 4.172.1: after
  the beta.
- The release-day order from beta.2 on: the script puts `latest.json`
  straight after the installers, so the owner's download page must link
  the new files before the real run, or the script is split
  (`docs/PACKAGING.md`).
- The test samples naming the owner's repository could be neutral: after
  the beta.
- `git worktree prune`, run by the owner outside the sandbox: stale
  `.git/worktrees` entries make git's gc fail after each commit.
- **Once the repositories go private** (the owner's time): first, before
  the switch, decide how the session reads CI (the owner signed in, or a
  token), since CLAUDE.md's `api.github.com` reading stops that day (the
  session's suggestion, not the owner's decision); the session
  can no longer read CI through `api.github.com` without a sign-in; a
  build older than `528cbea` checks `api.github.com/repos/spyki-a/forge/releases`,
  which GitHub answers 404 for a private repository without a sign-in
  (not read here), and one older than `d41a826` fetches its packs
  from `spyki-a/forge-assets`, so that repository stays up until the
  owner's own older installs are replaced by a build at or after `aeaff11`
  (no tester holds one: GitHub has no published release); a push's runs
  cost minutes and artifact storage has a quota (the agents' figures,
  about 80 to 130 billed minutes a push against 2,000 free private minutes
  a month, and 500 MB, are estimates, not measured); `ci.yml`'s header
  comments that say the repository is public change then.
- A contact for "send it another way", and the privacy page's line naming
  downloads.3dit.meme: the owner's word.

**(h) The held packs and the release file (2026-12-16, `2e72e1b`).** On
the owner's words of 2026-12-16 (`docs/BETA.md`, the top block of
2026-12-11/16): the ten sticker packs and Meme sound effects
(`HELD_PACK_IDS`, derived from `BUILT_IN_MANIFEST`: every id starting
`stickers-` and `sfx-meme-sounds`, never `library`) read Coming soon from
0.1.0-beta.2 on. **What the release file can do**: release a held
built-in pack, nothing else. It cannot add a pack, change an address,
checksum or size, hold anything else, or touch the asset library; an
unknown id is ignored. **When it is read**: only after a press (the row of
(a)); app start, the first-run setup card and the list that opens by
itself make no request. **Nothing is stored**: the answer is a module
variable in main, in memory only; a fresh start holds the packs again
until a press reads the file. **The one refusal door**: `installPack`
refuses a held id with `PACK_HELD` before any request, whoever asks, and
the `assets:installPack` handler takes the pack from
`BUILT_IN_MANIFEST.packs.find(...)`, never from a listing. **No new
channel, host or log line**: counted by the session with `git grep` at
`2e72e1b^` and `2e72e1b`, 90 `ipcMain.handle(` in `src/main/ipc.ts` and
4 `ipcMain.on(` in `src/main/index.ts` both times; the diff adds no
`console.` line under `src/`; the host is the storage the packs already
come from. The read uses its own byte reader (`bytesUpTo`) and timer, not
`answerHead` or `AbortSignal.timeout`, and fails silently (the built-in
list stands), as the read it replaces did. **Measured**: the address
answered 404 on 2026-12-16. **Not measured**: the real request, its time
limit and its cap were exercised only with stand-ins in tests; nothing was
run in real Electron or an installed app; no file was ever put at the
address, so a real release has never been tried; whether Cloudflare's edge
keeps answering 404 or 200 for a while after the file is put or deleted.
Left as notes, not fixed: two refreshes overlapping in main are not
ordered (unreachable through the page's one-at-a-time guard); `PACK_HELD`
is not in `PLAIN_ERROR_SENTENCES` (a test pins that it passes
`plainError`).

## 18. The nine (2026-12-09)

For the nine small fixes of `docs/PRODUCT.md` §7, on the owner's "ill go
with your recommendation" (`docs/BETA.md`, the top block of 2026-12-09):
`8614c95..9e3d294`, then `40479dc`; the session's design and its agents';
written at `e56fff9`. Only one of them touches what this file is about, and
it adds no request, no channel and no host.

**No new channel, no new host, no new log line.** Counted by the session
with `git grep` at `50cf8fb` and at `e56fff9`: 90 `ipcMain.handle(` in
`src/main/ipc.ts` and 4 `ipcMain.on(` in `src/main/index.ts`, both times
(the whole review's count, 90 before and after, agrees). No `console.`
line was added under `src/` between them. `tests/noOwnerGitHub.test.ts`
(§17 (d)) is unchanged and green.

**yt-dlp's refresh** (`docs/BETA.md`'s top block, item 1;
`src/main/ingest/fresh.ts`). What changed is when the existing fetch runs,
not what it asks. `ensureYtDlp(…, { refresh: true })` fetches yt-dlp's
current release from the same fixed address as the first-run fetch
(`releaseUrl`, `https://github.com/yt-dlp/yt-dlp/releases/latest/download/<asset>`,
and its `SHA2-256SUMS`), with the same rule: nothing is written into place
unless its sha256 equals the published one. It is reached only from the
four link actions, each a press (a link's download job, its details, its
captions, its sound for Transcribe with Whisper: `src/main/ipc.ts` hands
each `linkTool`, held by `tests/ytdlpLinkWiring.test.ts`); nothing runs at
launch and there is no timer. *(2026-12-26: five in the development app: a
link sent from the person's own phone, with no press at the computer, §29
(f).)* **The new copy is asked its version before
it replaces the working one** (`bc39f2f`): a release that passes its
checksum but will not start is removed and the working copy stays; on
Windows it is started under a `.download.exe` name, with no shell, and
since `40479dc` a spawn that throws (a file Windows will not start) counts
as a copy that will not start. **The rename is retried for a moment on
Windows** (`9e3d294`, `renameIntoPlace`, `src/main/ingest/binary.ts`): up
to `RENAME_TRIES` (4) tries, 250 ms apart, on `EPERM`, `EBUSY` or `EACCES`
only, for a scanner holding the just-started file; a copy truly held (a
running `yt-dlp.exe`) is still refused, and the refresh fails with the old
copy kept. `FORGE_YTDLP`'s copy is never refreshed or replaced. **Not
run**: a real release fetched by the refresh (the tests use a stand-in
fetch and `tests/fixtures/fake-yt-dlp.mjs`); the `.download.exe` start and
the rename only on CI's Windows runner with a node stand-in, never on the
Surface, never with Defender. The release is still yt-dlp's latest, not a
pinned version and hash (§11's list, after the beta): the refresh fetches
it more often: at most once a run when the app's own copy is more than 14
days old, and once after yt-dlp itself fails (the rules: `docs/INGEST.md`,
the note of 2026-12-09).

§13's rules stand as written: the refresh is no new request (rule 12's
"new request to the network" is not met), and it opens no link and writes
no line to the log.

## 19. Round 1 of the fine-tuning (2026-12-16)

For Round 1 of `docs/POLISH.md`, "nothing is lost when opening, quitting
or recovering" (`docs/BETA.md`, the block of 2026-12-16, later): `a819484`,
built for 0.1.0-beta.2, not released. The public 0.1.0-beta.1 has none of
it. What §13's rules speak to:

**One new channel, `project:askSave`** (`src/main/ipc.ts`, an
`ipcMain.handle` inside `registerIpc`; the bridge's `askSave` in
`src/preload/index.ts`). It takes no argument from the page and answers one
of three fixed words, `save`, `discard` or `cancel` (`cancel` when there is
no window); the question's words are `SAVE_QUESTION` in
`src/shared/leaveWords.ts`, the same the close guard asks. Counted by the
session at `a819484`: 91 `ipcMain.handle(` in `src/main/ipc.ts` (90 before
this round) and 4 `ipcMain.on(` in `src/main/index.ts`, as before
(`menu:state` twice, `window:exitFullScreen`, `menu:recent`).

**What main now takes from the page** (rules 1 and 3):
- `menu:state`'s new `projectId` (`readMenuState`, `src/main/menu.ts`): a
  string of 1 to 128 characters, otherwise null. It reaches a file name
  only through `autosaveName` (`src/shared/project/recovery.ts`), when the
  close question's Don't Save deletes that project's autosave copy
  (`src/main/leaving.ts`); an autosave already in flight for that id is then
  refused until a window is made again.
- `menu:recent`'s path (`src/main/index.ts`) now goes through
  `isLocalAbsolutePath`, by `addRecent` (`src/shared/recentProjects.ts`); a
  share or an address is not kept.

**From a project file** (rule 1): an asset's saved path may now be looked
for under this computer's own app folders (`appFolderRebased`,
`src/shared/project/relink.ts`, called from `candidatePaths` by
`locateAsset`, `src/main/imports.ts`, and by `project:open`). It refuses a
path that is not local, an empty rest, `.` and `..` segments, and a `:` in
a segment under a Windows root, and its answer is always inside one of this
computer's own app folders and passes `isLocalAbsolutePath` again.

**A new main-only settings key, `recentProjects`** (`src/main/store.ts`):
hidden from the page and refused from it like every main key; read through
`cleanRecent` (local paths only, each once, at most 10); only
`src/main/store.ts` names the settings file. Missing files are checked one
at a time after the window shows (`missingRecent`).

**The single-instance lock** (`src/main/index.ts`): taken only by a
packaged app (`!app.isPackaged || app.requestSingleInstanceLock()`); a
second launch restores and focuses the first window, or makes one, and its
arguments are never read or logged. The development app takes no lock.

**No new host, request, link, `shell.openExternal` or console line**, and
no path, no recent list and no launch argument in any log line (rules 5,
11 and 12).

**Checked** by the session on the Mac: typecheck and build exit 0; the
suite (two time-bound failures in code this round does not touch, each
passing alone: `docs/BETA.md`'s block); twelve mutations of its own, among
them the recent list taking a share path and the rebase climbing out with
`..`, each caught; a real-Electron probe of the built app on macOS with a
throwaway data folder, which saw the recent list keep only a local path, on
disk and in the menu, and the page's `askSave` show the question on the
window. **Not checked**: anything on Windows or on the installed app; in
real Electron, the single-instance lock and a second launch (packaged only)
and the busy question.

**Known and left**: `project:open` and `project:recover` still accept any
path string from the page (§11's list, after the beta; no refusal was added
in this round, by decision). The rebase does not refuse Windows reserved
names (its answer still stays inside the app's own folders). The shipped
library's root is anchored on its last two folder names
(`Resources/assets`), so a person's own missing file under a folder of that
name would be looked for inside the shipped library. A second copy of a
packaged app still runs its module-level set-up before it quits (it writes
no log line and opens no window).

## 20. Round 2 of the fine-tuning (2026-12-17)

For Round 2 of `docs/POLISH.md`, "exports you can trust" (`docs/BETA.md`,
the block of 2026-12-17): `76db1bc`, built for 0.1.0-beta.2, not released.
The public 0.1.0-beta.1 has none of it. What §13's rules speak to:

**No new channel, host, request, link or console line.** Counted by the
session: 91 `ipcMain.handle(` in `src/main/ipc.ts`, before and after. One
existing console line changed: the export-failure line in
`src/main/render/renderJob.ts` names a too-long refusal ("its command line
is longer than this system starts") instead of printing the command.

**What render:start now checks** (rules 1 and 3, `src/main/ipc.ts`): the
output path with `isLocalAbsolutePath` (§11's item about `render:start`
writing any path: partly closed, a local absolute path is still taken); the
export id against `/^[0-9a-f]{12}$/` (`EXPORT_ID`,
`src/shared/render/exportId.ts`), as do `captions:frame`, `captions:list`,
`captions:clearFrames` and `captionBakeDir` (`src/main/captions.ts`)
wherever the id becomes part of a file name; and that
`captionOverlay.listPath` equals main's own list path for that id (§11's
item "only what `captions:list` returned": closed). A second export to a
name a waiting or running export is already writing is refused
(`outputInUse`, `renderJob.ts`). Each refusal comes before anything is
queued or written.

**New removals** (rule 3), all in `src/main/render/exportPrep.ts` and
`captionBakeDir`: the names come from `readdir` of `userData/titles` and
`userData/caption-bake` only, never from the page or a project; each is
checked against `EXPORT_ID` or `EXPORT_CARD_NAME` and against its folder
(`dirname(resolve(path)) === resolve(dir)`) right before its `rm`. An
edit's own cards (`titles/<clip id>.png`) never match; 0.1.0-beta.1's
`<clip>-export` cards are left alone, because a clip id could end in
`-export`.

**The person's own file.** Main renames `<chosen>.<8 hex>.part` to the
chosen path, or to a "Name (new).ext" sibling in the same folder
(`keepRender`, `freeSibling`, `renderJob.ts`). It never unlinks or
truncates the chosen path when a temporary is used; `run.ts`'s `discard`
unlinks the temporary.

**The log** (rule 11): the spawn 'error' path's `cause` holds only
`{ code }`, because Node's error carries `spawnargs`, the whole argv with
the person's paths, and `src/main/queue.ts` logs the error object. A test
asserts neither `spawnargs` nor the path is in what the log would print
(`tests/exportFailure.test.ts`).

**The words on screen** (rule 10): the three new sentences,
`PLAIN_TOO_MANY_PIECES`, `PLAIN_EXPORT_FAILED` and
`PLAIN_EXPORT_NAME_IN_USE`, are in `src/shared/errorText.ts`, and an
export's failure goes through `exportFailure` there.

**Checked** by the session on the Mac: typecheck, the full suite (532 files,
8,504 tests passed) and build, each exit 0; 35 mutations of its own, all
caught (`docs/BETA.md`'s block); a real-Electron probe of the built app
with a throwaway data folder, where render:start refused a network-share
path, a bad id, no id, and a caption list that was not its own, each before
anything was queued or written; an edit's card and a 0.1.0-beta.1
`c1-export.png` were kept while a stale export's planted files went; and
`main.log` held no `spawnargs` and not the probe's folder name. CI: run
50039346493 green on both runners; `tests/exportPrep.test.ts`'s removals
ran on the Windows file system. **Not checked**: anything run on Windows by
the session; the installed app.

**Known and left**: `job.error` for a failure with a named cause is still
ffmpeg's own line (a path included), as before this round; the page shows
it only through `plainError`. `project:save` still writes any path, and
`project:open` and `project:recover` still accept any path string from the
page (§11). A reviewer's note not acted on: `removePreparation`'s own id
check is redundant by construction and no test holds it. 0.1.0-beta.1's
`<clip>-export` cards are not swept.

**The follow-up for a Windows account with non-Latin letters (2026-12-17,
later).** On the owner's word that day ("im back, go ahead with the
fixes"), two commits
closed Round 2's item 2.4 for a look, burned-in captions and their font
under a Windows account whose name has letters outside the system's code
page: `8583167` and `5be5313`, built for 0.1.0-beta.2, not released. The
public 0.1.0-beta.1 has none of it. (`bbe8109`, the same day, touches only
a test.) What §13's rules speak to:

**The map of filter names is main's only** (rules 1 and 3). The names a
look (`lut3d=file=`) or the caption file (`ass=filename=`) is opened by
are a map, `RenderRequest.filterNames` (`src/shared/render/plan.ts`), made
by the export job in main (`filterNamesOf`, `src/main/render/filterNames.ts`,
called from `startRender`, `src/main/render/renderJob.ts`). The job
replaces whatever a caller's options carry under that name, and the page
cannot send one: `render:start` builds its options field by field. The
plan looks each look's name up only after the look's own check
(`localInput`), so a share path is still refused even with a map entry;
the caption file is main's own, written by `src/main/captions.ts`. Only a path with a
character outside printable ASCII gets an entry; every other path goes
into the graph byte for byte as before.

**The copy of a look** (rule 3). A look with no ASCII name relative to the
export's working folder is copied by main into the temporaries folder
(`userData/tmp`) as `look-<32 hex>.<its own extension, else .cube>`; the
hex is made by main from a SHA-256 of the look's path, size and modified
time, so nothing of the person's name reaches the file name (`copyLooks`,
`lookCopyName`, `filterNames.ts`). At most 64 MiB (`LOOK_COPY_MAX`); a
larger file is not copied and goes by its own path as before. It is
written to `<name>.<8 hex>.part` and moved onto the name
(`renameWithRetry`), so a copy cut short is never found under the real
name. The same unchanged look reuses its copy, its time set to now. The
launch sweep (`sweepTemporaries`, a week, `renderJob.ts`) takes such copies
and their `.part` files by the pattern
`look-[0-9a-f]{32}\.[a-z0-9]{1,8}(\.[0-9a-f]{8}\.part)?`, beside the graph
scripts and caption files it already took, and nothing else in that shared
folder. A copy stays after a failed export, so the logged command can be
run again. A cancel during the copy starts no ffmpeg, and the chosen file
is untouched.

**The failure line** (rule 11). When the graph names files relative to a
working folder, the failed export's existing log line also says where to
run it from, by role: "run it from the steady folder (…)" or "run it from
the temporaries folder (…)". The log's cleaner turns the path into
`[file]`; the role's words stay.

**The cmd.exe spawn** (`src/main/render/shortPath.ts`, main only). The
first system program the app starts other than `taskkill`. Only on
Windows, only when libass burns the captions and the fonts folder's path
has a character outside printable ASCII. cmd.exe is started by its
absolute path from the system's own environment (`%SystemRoot%\System32\cmd.exe`,
else `%windir%`, else `C:\Windows`): a bare name would be looked for in
the working folder first, and that is the fonts folder. Its arguments are
fixed (`/d /s /c "for %I in (.) do @echo %~sI"`, `SHORT_PATH_ARGS`); the
folder is only its working folder, never in the command or its arguments.
`windowsHide: true`, a 5 second timeout. The answer is used only when it
is printable ASCII, has no '?', is a local absolute path (`win32.isAbsolute`
and `isLocalAbsolutePath`, so a share is refused BEFORE any stat), and
stats as the very same folder (both directories, the same `dev`, the same
non-zero `ino`, read as bigint): cmd.exe given a working folder it refuses
runs in the Windows folder instead, and that answer must not get through.
`windowsShortPath` never throws, logs nothing, and puts the folder in no
error. A cancel during the question starts no ffmpeg (cmd.exe itself is
not stopped: it ends by itself or at 5 seconds).
*(2026-12-18: a second system program besides `taskkill`: `/usr/bin/sips`,
on a Mac only, for an iPhone's HEIC photos (`src/main/imports.ts`). Started
by its absolute path with `execFile`, no shell, `windowsHide: true`, a 120 s
timeout, the file's path as its own argument, only after
`isLocalAbsolutePath`, at most four at once whoever asked; its output is
never logged or shown. See §21.)*

**One new log line**, in `startRender`, with no path in it: `[forge] the
fonts folder has no plain short name on this disk; burned-in captions may
use a fallback face`. Logged once per export when there is no usable
short path. `tests/logIpc.test.ts` counts main's `console.error` and
`console.warn` sites: 17, was 16.

**No new IPC channel** (91 `ipcMain.handle(`, before and after), no request
to the network, no link.

**Checked**: the session's typecheck, full suite and build on the Mac,
each exit 0, with 26 and then 31 mutations of its own, all caught
(`docs/BETA.md`'s block of 2026-12-17); the share refused with no stat,
the real runner's options as they reach `execFile`, and each part of the
identity check are held by `tests/shortPath.test.ts` and
`tests/shortPathRunner.test.ts`. Windows CI: run 50069442597 at `8583167`
(the Windows job green; the Mac job got no runner) and run 50082322695 at
`5be5313`, green on both runners. **Not checked**: a real Windows account
with such a name; the installed app; anything run on Windows by the
session.

**Known and left**: on a disk that keeps no short names, the captions are
burned in a fallback face and the one log line says so. The wait for
cmd.exe is at most 5 seconds, and a cancel in that moment is answered when
it ends. A look over 64 MiB still goes by its full path. A look's copies
stay in `userData/tmp` until a launch finds them a week unused (the launch
sweep).

## 21. Round 6 of the fine-tuning (2026-12-18)

For Round 6 of `docs/POLISH.md`, "getting media in" (`docs/BETA.md`, the
block of 2026-12-18 that follows Round 5's): `8c483ec`, built for
0.1.0-beta.2, not released. The public 0.1.0-beta.1 has none of it. What
§13's rules speak to:

**No new channel, no new preload method, no new host, no new request to
the network, no new link and no new log line.** Counted by a reviewer
against `f163aaf`, unchanged: 92 `ipcMain.handle(`, 4 `ipcMain.on(`, 12
`console.error`, 10 `console.warn` and 5 `console.log` in `src/main`.
`src/main` changed only in `imports.ts`, `ffmpeg/probe.ts` and
`ingest/download.ts`.

**The sips spawn** (`src/main/imports.ts`, `heicThroughSips`, main only).
The second system program the app starts other than `taskkill` (the first
is cmd.exe, §20). Only on a Mac (`process.platform === 'darwin'`), only
for a `.heic` or `.heif` that sharp could not convert (sharp reads its
header but has no HEVC decoder), and only for a path that has passed
`isLocalAbsolutePath` (`probeImports` refuses any other before anything is
asked of it). `/usr/bin/sips` is started by its absolute path (`SIPS`)
with `execFile`, no shell, `windowsHide: true` and a 120 s timeout
(`SIPS_TIMEOUT_MS`); its arguments are fixed but for the file's own path
and the output name: `-s format png <file> --out <cache name>.<pid>-<rand>.sips.png`,
in `userData/converted`. At most four run at once, whoever asked (an
import, a project's open remaking lost cache copies, a relink: `sipsTurn`,
`STILL_LIMIT`). Its PNG goes through the same `sharp().rotate().png()`
into the existing `.part` and the same rename, and the `.sips.png` is
removed in a `finally`. Nothing of sips's output, the path or sharp's text
is logged or shown: a failure says only "HEIC photos that will not convert
on this Mac must be saved as JPEG first.". On Windows nothing is started
and the sentence is "HEIC photos cannot be opened on Windows. Save them as
JPEG first.".

**One new file kind on disk** (rules 3 and 11): `<stem>.title.txt` beside
a cached download in `userData/downloads` (`titleFile`, `keepTitle`,
`readTitle`, `src/main/ingest/download.ts`). Its NAME comes from the
cache file's stem only, never from the title; the title is only inside
it. Read back as one line (control characters and line breaks as spaces,
trimmed, at most 300 characters). A failed write never fails the download
and is not logged. It is never served and never logged.

**The page now calls the existing `media:probe` once per unplayable
file** (Round 6 item 1, `markUnplayable` in `src/renderer/src/store.ts`):
before a video is marked "No preview", the page asks main's existing probe
about that one file, once per file per session, one at a time. It is the
same channel and the same checks as an import; nothing new is taken from
the page.

**The words on screen** (rule 10): the six link refusals are a table,
`LINK_REFUSED`, in `src/shared/errorText.ts`, read by `plainError` after
the file rules and before the general link rule, never for a line that
carries ffmpeg's own marks nor for the app's own model-server refusals
(`APP_SERVER_REFUSAL`). The import's sentences are main's
(`HEIC_ON_MAC`, `HEIC_ELSEWHERE`, `PICTURE_DAMAGED`) and carry no file
name.

**Not checked**: anything in real Electron, on the installed app or on
Windows by hand. The session ran the real sips conversion from the owner's
Terminal on the development Mac, and CI ran it on macos-15 (`docs/POLISH.md`, Round 6's
record).

**Known and left**: a quit or a crash during sips leaves its
`<name>.sips.png` (up to about 57 MB for a 36-megapixel photo) in
`userData/converted` for good; nothing sweeps that folder. *(2026-12-19:
since Round 8 (§23) a launch clean-up removes a stray `.part` there after
30 days, and still never the `.sips.png` leftover, nor a converted copy.)* The comment in
`src/shared/logText.ts` still names main's old import sentences, which
old log lines still carry.

## 22. Round 7 of the fine-tuning (2026-12-19)

For Round 7 of `docs/POLISH.md`, "the automatic makers" (`docs/BETA.md`,
the block of 2026-12-19): `4577b36`, built for 0.1.0-beta.2, not
released. The public 0.1.0-beta.1 has none of it. What §13's rules speak
to:

**No new channel, no new preload method, no new host, no new link, no new
log line and no new program.** No new `ipcMain.handle`, no new console
line anywhere in `src`, no `shell.openExternal`, `execFile` or `spawn`
added in `src/main` or `src/preload`, and the page uses no bridge method
that did not exist. `src/main` changed only in
`director.ts`. No new field in the project file or the settings file. The
round removed one console line in the page (Beat sync's warning when a
song's words could not be read).

**One change in what main does by itself: a status may save the single
listed model** (Round 7 item 4; `adoptOnlyModel`, `onlyModelPatch` in
`src/main/director.ts`, `onlyChatModel` in
`src/shared/director/provider.ts`). When `directorStatus` asks a row's
server and that row has no model chosen, and the server lists exactly one
chat model, main saves that model name once and the row answers ready.
Nothing is saved when a model is already chosen (read again just before),
when two or more chat models are listed, or when the row's saved address
is no longer the one that was asked. Only the address is compared, never
anything of the key. The patch names the model alone and never the key,
so `setDirectorSettings` keeps the key and its binding (B7, §8) as they
are. No new request is made for it (the list was already asked) and
nothing is logged. `complete()` reads the saved choice after its status.

**Requests to a model server**, counted by a reviewer against `67de5d0`:
opening the Director tile, one status, as before; pressing Direct, one
status more than before; the window regaining focus while the chosen row
is ready, none; while it is NOT ready, at most one in 10 s. Each status
asks both rows, so on such a focus refresh a saved hosted key is sent to
its own saved host, under B7's rule, even when the chosen row is Ollama.
Typing a model name in Settings is now one save and one status when the
box is left (it was one of each per letter).

**The page's new Stops tell main nothing** (items 11 to 13). Direct's and
Find graphics' X end the page's own wait and refuse any later ask before
it is sent (`stoppableComplete` in `src/renderer/src/store.ts`,
`untilStopped` in `src/shared/director/run.ts`); a request already sent runs to its own end
in main and its answer is dropped. Follow the subject's X uses the
existing cancel of its job, the same as EXPORT's X.

**The words on screen** (rule 10): main's status lines and
`src/shared/errorText.ts`' sentences say "Settings > Model servers" for
"the Director settings" and "address" for "endpoint"; the sentences of §8
quote the old words and are left as the dated record they are. A note no
longer quotes the model's own text for a picture it invented
(`src/shared/director/validate2.ts`).

**Not checked**: anything in real Electron, on the installed app or on
Windows by hand, and anything against a real model server: the one-model
save, the focus refresh and an address changed while a list is out are
the tests' (`docs/POLISH.md`, Round 7's record).

**Known and left**: the one-model pick trusts the name filter, so a
server whose only model is not a chat model under an unusual name would
have it saved, and Direct then fails with the server's own refusal.

## 23. Round 8 of the fine-tuning (2026-12-19)

For Round 8 of `docs/POLISH.md`, "the Library, the window and the app's
folder" (`docs/BETA.md`, the block of 2026-12-19 that follows Round 7's):
`3b8b1b6`, built for 0.1.0-beta.2, not released. The public 0.1.0-beta.1
has none of it. What §13's rules speak to:

**No new channel, no new preload method, no new host, no new link, no new
log line and no new program.** No added `ipcMain` handler, preload method,
console line, host, link, `shell.openExternal`, `execFile` or `spawn`
anywhere in `src`; no change to `src/preload`, the project file's shape
or a settings file. `src/main` changed in `assets/packs.ts`,
`assets/place.ts`, `crashWords.ts`, `index.ts`, `ipc.ts`, `menu.ts` and
`render/steady.ts`; two files are new, `cacheSweep.ts` and `windowFit.ts`.
Main imports `screen` from Electron for the first time (`index.ts`, read
once for the primary display's work area: `windowFit.ts` is pure and
imports nothing of Electron) and `app` in `menu.ts` (for
`app.isPackaged`).

**The launch clean-up, the only new deletions in main**
(`src/main/cacheSweep.ts`, started once at launch from `src/main/ipc.ts`
as `sweepIdleCaches(app.getPath('userData'), IDLE_CACHE_MS)`, 30 days).
Three shapes, in three folders under `userData`, each only when not
modified for 30 days:

- `steady/<24 hex>.trf` (`STEADY_FILE`), removed with `rm`;
- `moments/<24 hex>` (`MOMENTS_FOLDER`), a folder, renamed first to
  `<name>.pulling-sweep-<uuid>` in the same folder and then removed; a
  folder that will not rename is left whole;
- in `converted/`, only `<copy>.jpg|png.<digits>-<1 to 6 letters or
  digits>.part` (`CONVERTED_PARTIAL`), removed with `rm`; never a
  converted copy and never the `.sips.png` leftover.

The names are read from the folder itself (`readdir`), never from the page
or a project. Each folder is checked with `lstat` first, and a folder that
is itself a link is not read at all. Each entry is checked with `lstat`,
never `stat`: a link is not followed, and an entry must be a plain file
(or, in `moments/`, a plain folder) of the whole shape. Each name is
checked to sit in its folder (`inside`, as `render/exportPrep.ts` does).
Every operation is caught; the sweep never throws and logs nothing.
Nothing else under `userData` is read by it: not titles, raster, stems,
voice, voiceover, downloads, url, the converted copies, helper-cache,
models, python, assets, tools or autosave, and not `~/.cache/forge`. An
export waits for the steady sweep before it analyses, a moment's pull
waits for the moments sweep, and nothing waits for the converted one.
`render/steady.ts` now touches a reused motion file's times (`utimes`),
so 30 days means 30 days unused. Measured: a real-Electron probe on the
Mac removed exactly the old steady file, the old moments folder and the
old stray `.part` it was given and kept every other
(`docs/POLISH.md`, Round 8's record); the linked-folder and junction cases
are tests, and they ran on Windows CI.

**The window loaded again after its process is gone**
(`render-process-gone` in `src/main/index.ts`, `afterCrash` in
`src/main/crashWords.ts`). After the crash dialog the window's own page is
reloaded (`webContents.reload()`), once: not for a clean exit, and not
within 60 seconds of the last reload of that window. The window leaves
full screen first. No new channel: the fresh page is the same editor page
with the same preload and the same guards, and it asks main only through
the bridge it already had (its exports list, its recovery bar's existing
`recoveries`, its own menu state). It cannot reach anything the old page
could not. The update notice, the recent list's clean-up and the autosave
gate are not run again for it.

**The pack download's two limits** (`download` in
`src/main/assets/packs.ts`): the whole download's own 30 minutes
(`DOWNLOAD_TIMEOUT_MS`, as before) and a stall, a minute with no bytes
(`PACK_STALL_MS`), before the answer or between two pieces, restarted by
each piece. Nothing retries by itself: a download is the person's press.
The request is the same `PACK_REQUEST` as before (no credentials, no
redirect followed), the read still stops past the manifest's size, and the
sha256 still decides what is unpacked. A failure is thrown in main's own
words (`packNotDownloaded`, `packNotNow`, `packStalled`, `packTooSlow` in
`src/shared/assets/pack.ts`), which carry the pack's name and nothing of
the network's; the cause is kept on the Error and is not logged.
`src/shared/errorText.ts` reads a whole message "terminated" or "other
side closed" as its existing no-answer sentence, for every caller.

**Toggle Developer Tools** is in the View menu only when the app is not
packaged (`viewSubmenu(state, send, developer)` in `src/main/menu.ts`,
called with `!app.isPackaged`). This removes a menu item and its shortcut
from an installed app; it is not a lock. The window's `webPreferences` do
not set `devTools: false`, and whether the developer tools can still be
opened another way in a packaged app was not checked. The header's build
clock is likewise drawn only in development.

**Not checked**: the installed app, and Windows by hand: a packaged
app's menu, the window on a real small screen, a crash on Windows, a crash
while an export runs or a pack installs, a real failed or stalled download
(how the network layer behaves on an abort in Electron 44 is not
measured), and the real size and age of anybody's app folder (the app's
real data folders were never read).

**Known and left**: the `.sips.png` leftover is still never removed; a
Windows program holding a file in a moments folder keeps that folder until
a later launch (the refusal is a unit test only); two development copies
of the app share a data folder with no lock (does not reach an installed
app).

## 24. Round 9 of the fine-tuning (2026-12-21)

For Round 9 of `docs/POLISH.md`, "smooth playback and honest previews"
(`docs/BETA.md`, the block of 2026-12-21): `eac881c`, built for
0.1.0-beta.2, not released. The public 0.1.0-beta.1 has none of it. What
§13's rules speak to:

**No new channel, no new preload method, no new host, no new link, no new
log line, no new program, no new setting and no new project field.** No new
dependency, worker or worklet either. `src/preload` did not change.

**One file of `src/main` changed, `src/main/ingest/download.ts`.** While
part of a link is cut, it now also reads ffmpeg's progress blocks, on the
yt-dlp output pipe it already read. They are parsed as numbers by the parser
the exports already use (`src/shared/progress.ts`). They are never logged
and never put in a message: what reaches the page is a fraction and the one
word "cutting", on the progress pair that already existed.

**The downloader's arguments** for a cut are now `ffmpeg:-loglevel error
-progress pipe:1 -nostats`, one fixed string in shared code
(`src/shared/ingest/args.ts`), with nothing from the page or the link in it.

**The rest of the round is the page's own**: which video and sound players
it keeps, the sound nodes of a clip's voice, and the size a Library sticker
lands at (a constant).

**Not checked**: anything on the installed app or on Windows by hand, and a
real link (`docs/POLISH.md`, Round 9's record).

## 25. Round 10 of the fine-tuning (2026-12-22)

For Round 10 of `docs/POLISH.md`, "the leftovers" (`docs/BETA.md`, the block
of 2026-12-22): `0d60f11`, built for 0.1.0-beta.2, not released. The public
0.1.0-beta.1 has none of it. What §13's rules speak to:

**A project's titles and colour cards are now drawn when it opens, with no
click.** `drawOwnPictures` (`src/main/openCards.ts`) runs in `project:open`
and in `project:recover`. It draws titles, colour cards and adjustment
layers' clear squares from what the project file says, makes a missing
emoji again from this computer's Library, and names a built-in look in this
computer's own `looks` folder. A project can come from anyone, so this is
what holds it:

- **The template** is read only through `templateFile`
  (`src/main/titles.ts`): an `.svg` inside the Library, never a share or an
  address. A title's words go through the escaping that was already there.
- **Every path a record names** (`path`, `source`, `matte`, `frames`) must
  pass `isLocalAbsolutePath` before any of them is looked at. A record that
  names a share is left exactly as it came, unread. A look file is held to
  the same rule.
- **No card is drawn past 100,000,000 pixels**: the project file sets the
  canvas. At most 300 different cards whose picture is there are drawn in
  one open.
- **The file names are the app's**: a hash of the contents, in
  `titles/kept`, a folder no clip id can name. A picture that is there is
  never drawn over.
- **An emoji** is looked up only by a name of sixteen hex digits and
  `.png` in a `raster` folder, and what is drawn is the catalogue's own
  entry, never a path of the project's.
- The project file is not changed, and the project is not marked changed.
- **Nothing is logged**: a title's words would be in the line. The step
  never fails an open.

**What the probe showed** (real Electron on this Mac, the built main process,
a temporary data folder): a project from a Windows app folder opened with
nothing offline; the project files were byte for byte the same after the
opens; a picture that a copy had drawn over was not touched; the log held
none of the titles' words.

**No new channel, no new preload method, no new host, no new link, no new
request, no new log line, no new program, no new setting and no new project
field.** No new dependency either. `src/preload` did not change.

**The rest of `src/main`**: one split of a song runs at a time, and a failed
split's two files are removed (`src/main/stems.ts`); the split's row reads
"separating" (`src/main/separate.ts`). The refused 403's sentence is an old
one, in shared code.

**Known edges.** A kept picture is not flushed to disk before its rename, so
a power loss at that moment could leave a short file that later opens trust
(by reading, not reproduced). Missing cards have no limit on their number in
one open. The check on a record's `frames` path has no test of its own.

**Not checked**: anything on the installed app or on Windows by hand, and a
real project carried between two computers (`docs/POLISH.md`, Round 10's
record).

## 26. UI Round 1 (2026-12-23/24)

For the owner's UI list before the update (`docs/BETA.md`, the block of
2026-12-23/24): `072cf64`, `34a8318`, `bcbf566`, `1a5407a` and `16eaaf8`,
with `8cf334b` and `0d38951`, which change the CI file's wording and the test
page only. Built for 0.1.0-beta.2, not released. The public 0.1.0-beta.1 has
none of it. What §13's rules speak to:

**No new channel, no new preload method, no new host, no new request, no new
link, no new program, no new log line and no new dependency.** Read with
`git diff 072cf64^ 0d38951 -- src/preload src/main | grep -nE
"ipcMain|ipcRenderer|fetch\(|console\."`: two lines come back, and both are
unchanged lines around a change (the `titles:solid` handler's first line, and
the preload's import). `src/main/ipc.ts` has 91 lines with `ipcMain.handle(`
before and after. `package.json` and its lock file did not change.

**(a) One new project field, and it is checked.** A colour card may hold a
second colour: `solid.gradient`, `{ to, via?, angle }` (`34a8318`). It is
absent on a flat card, and `SCHEMA_VERSION` is still 1. The existing
`titles:solid` call carries the same field. These colours are written into
an SVG, so they pass one door, `src/shared/render/cardColour.ts`, asked in
three places: the project reader (`src/shared/project/sanitize.ts`), main's
handler, and `buildSolidSvg` itself.

- The gradient's colours are strictly `#rrggbb`. The angle is a finite
  number wrapped into 0 to 360, and anything else is 90. What is drawn is a
  new object made of the known keys. A value that is no gradient is dropped
  and the card is flat.
- The card's own colour is `#rgb`, `#rrggbb` or `#rrggbbaa`, and anything
  else is black. A hand-made project that wrote a colour as a word (`red`)
  now opens black.
- In real Electron, markup sent in place of a colour drew a flat card and
  nothing else, both through the bridge and from a project file.

**(b) The app's own props are files inside the app.** 138 pictures (78 until
2026-12-26) in
`assets/app_props`, named in `APP_PROP_FILES`
(`src/shared/assets/catalog.ts`). Nothing is downloaded for them.

- The scan lists them by absolute path from the app's own folder
  (`appPropsDir`, `src/main/assets/scan.ts`), each name from that list.
- `assetPath` (`src/shared/assetPath.ts`) now gives a local absolute path
  back as it is, instead of joining it to the library's folder. It asks
  `isLocalAbsolutePath`, so a share or an address does not count as one.
- The window reads them through the same media rule as any other local file
  (§7): `src/shared/mediaServe.ts` and `SERVED_EXT` did not change.
- The installer's filter takes only the PNG files directly in that folder,
  and `tests/packaging.test.ts` holds the names in code, the files git
  tracks and the files on disk to be one list.

**(c) Which file a missing name may become, when a project opens.** The
app's props have ordinary names: heart, bell, camera. A missing file is
looked for by name in the folders the project's other files are in. With one
prop in the project, the app's folder was one of those: a person's missing
`heart.png` was answered with the app's heart, nothing said so, and the next
Save wrote the prop's path over theirs. This was found in review, before the
build was committed. The rule now has two halves:

- **A person's own missing file is never looked for by name in the app's
  folders.** `searchFoldersOf` (`src/main/assets/libraryMark.ts`) gives it
  only the folders of files that are not the app's. A file is the app's when
  it carries the Library's mark or a matte, or sits under one of this
  computer's app folders (`libraryRoots`, `src/main/ipc.ts`). A missing
  Library file is still looked for in all of the folders, as before.
- **One of the app's props is found again by its own name in THIS copy's
  props folder, and never by name anywhere else.** `candidatePaths`
  (`src/shared/project/relink.ts`) tries its own path, then beside the
  project if the project says so, then the same place in this computer's app
  folders, then this copy's `app_props`. So a project can go between an
  installed app and a development checkout. A prop on this copy's list
  whose picture is gone from its folder reads as missing.
- **The name that is joined is the app's own string.** `appPropFile` answers
  with the entry of `APP_PROP_FILES`, never with text from the project file,
  and only for a file directly inside a folder called `app_props`. A path
  with `..` or another folder after `app_props` is not one.
- **Every candidate still goes through `isLocalAbsolutePath`** before main
  looks at it (`locateAsset`, `src/main/imports.ts`). A prop whose saved path
  is on a share opens on this copy's picture, and the share is never asked.

`tests/projectOpenPaths.test.ts` runs all of this through the real
`project:open`: Windows and Mac paths, marked and not marked, with a library
pack installed, a name the app does not ship, and a share.

**Known costs, left on purpose.** A person's own missing file that was in a
folder of theirs called exactly `app_props`, under one of the 138 names, is
answered with the app's picture. An unmarked Library file from before the
beta, whose old folder is not one of today's, is no longer looked for in the
app's folders: Relink finds it. Relink's own folder search, in a folder the
person picks, still matches an app prop by name. A prop from a later
version, whose name this copy's list does not have, is looked for by name as
any Library file is, in the person's folders too. Recovering an autosave
looks for no file, as before.

**(d) The blank window.** Build 5 made `assetPath.ts` import
`isLocalAbsolutePath`. `localPath.ts` imported one sentence from
`errorText.ts`, and that closed a ring: `errorText`, `helperPython`,
`assetPath`, `localPath`, `errorText` again (a fifth file, `logText`, was
already tied to `errorText`). The page enters the ring at `errorText.ts`, so
the sentence was read before it was set, and nothing was drawn. The session
saw it by opening the test page before the commit. Fixed before it was
committed. §13's rule 18 is what it left.

**(e) Main reads a still's first bytes before an export (2026-12-24,
`4e8de35`).** To know whether a picture is a PNG with a palette that has clear
entries (`docs/EFFECTS.md` §71), `src/main/render/stillFacts.ts` opens each
still a clip of the project uses, read-only, and reads 26 bytes, then 9 for
each chunk as far as the picture's data. What holds:

- **The door.** Every path goes through `isLocalAbsolutePath` before the one
  `open()`; a path that does not pass is never opened and gets no answer
  (a UNC path, a relative one, an https address). ffmpeg was already given these same
  paths by the export; nothing new is reachable.
- **Only a file.** A folder, a pipe or a device is refused after the open
  (the open does not wait on a pipe). At most 8 files are open at once, and
  each handle is closed on every path.
- **Nothing is bounded by the file.** The buffers are 26 and 9 bytes whatever
  a chunk's length says, and the walk stops after 64 chunks.
- **Nothing is said.** A file that cannot be read gives no answer, no notice
  and no line in the log: a line would carry a person's file name.
- **Main's alone.** The answer goes on the export's request as
  `clearPalette`, made in `renderJob.ts` for every plan; a value a caller's
  options carry under that name never reaches the plan. All it can do is add
  `format=rgba` to a still's chain or leave it out.
- No new channel, preload method, project field, host or request, and
  nothing kept on disk.

`tests/stillFacts.test.ts` holds each of these, and each was checked by
putting its fault back. Not checked: anything on Windows by hand (CI runs the
tests there) or on the installed app.

**What the probe saw** (real Electron 44.12.1 on this Mac, the built main
process and page, a temporary data folder, an empty library, every request
refused and its host written down): the only host the app tried to reach was
`downloads.3dit.meme`, for the pack list, when the package button was
pressed. All 78 props came from the app's own folder, and the pictures in
view loaded through the media rule. The log had four lines, none with a
spoken word.

**Not checked**: anything on the installed app, where the props are in its
`resources` folder (the probe ran from the checkout), anything on Windows by
hand, and a real project with props carried between an installed app and a
checkout, or between two computers.

## 27. The voice splitter, and two libraries that reported (2026-12-25)

Built for 0.1.0-beta.2 (`8c9adf9..546e5ae`), not released. **The public
0.1.0-beta.1 has both of (a) and (b).**

**(a) onnxruntime reported to Microsoft** (`8c9adf9`). Its official builds do
unless told not to (its own Privacy.md: "Telemetry is turned ON by default"),
and the helper never told it. On a Mac, importing it makes a device id under
`Library/Application Support/Microsoft`, and about nine seconds later it
prepares an upload with the processor, the system's version, a hashed device id
and, once a model is loaded, that model's file name. On Windows it writes to
the system's own event log. Off now in two halves, because neither is enough:
`ORT_DISABLE_TELEMETRY=1` before the import (main sets it at every start of the
helper, and the helper for itself), and `disable_telemetry_events()` right after
it, which is Windows' switch. One door, `quiet_ort.py`; a test refuses any other
import of it and checks that the real one leaves no device id behind.

**(b) mediapipe reported to Google** (`4bc8d0a`). About a minute after it
starts it sends to `https://play.googleapis.com/log`; the address is in its
library and there is no official switch. Seen when the sandbox refused it, so
what it sends was not read; by its names, which task ran, on what system, for
how long. It ran for Follow the subject and Reframe to 9:16 only. The library is
not used any more: the same model file runs on onnxruntime
(`docs/SIDECAR.md`, Faces). An installed pack still has mediapipe on the disk,
where nothing starts it; the next pack leaves it out. Watched for 4.9 minutes
outside the sandbox, 561 looks at every socket of the helper and its worker:
none.

**(c) Split vocals and music** (`ec88937`, `f100c16`).

- **Four channels**, `split:model`, `split:run`, `split:cancel` and
  `split:progress`. The page sends a file's path and two times. The path goes
  through `isLocalAbsolutePath`; the folder (`userData/stems`), the key and
  ffmpeg's path are main's, and whatever a page sends beside its fields is never
  read. One run at a time; a page that is gone and a quit stop it.
- **One new download**, 59,074,342 bytes from the owner's own storage,
  `downloads.3dit.meme`, checked against a sha256 in the code, and only from the
  press that showed its size.
- **One new project field**, `MediaAsset.half`: which source, which half, from
  where. Read through `sanitizeProject`; a wrong shape drops the field and never
  the file. It holds no path. The halves' own paths are ordinary asset paths.
- **No log line and no error carries a file's name.** The helper's words for a
  failure go to the log, the person reads one of three sentences.
- `fetch_url` says it is `3dit` and nothing more: the storage refuses Python's
  own name.

**(d) The loudness is measured by one more run of ffmpeg** (`c7e22f5`) before an
export: the same files the export opens, no new path, no channel, no file
written. When it cannot be measured one line in the log says so, with no name in
it.

**Not checked**: anything on the installed app, a split on the Surface, and
what Windows' event log shows.

## 28. Settings, the Notepad and the files 3dit made (2026-12-25/26)

Built for 0.1.0-beta.2, not released. Two new channels for each of the Notepad
and the files, no new download, no new thing sent. One new host is named and
never asked: `127.0.0.1:9` (d).

**(a) The hosted server and the one on this computer are kept beside each
other** (`other` in `settings.json`; `src/main/director.ts`). There is still ONE
key, bound to the address it was saved for (§8), and no page can read it back or
write the kept server. LM Studio's rows call the key saved, and can clear it,
only when it goes to LM Studio. A key cannot be saved before its server has an
address, and the page says when saving one replaces another. Checked with the
published version's own code: a settings file written by this one opens there
with the server in use, its model, the key and its binding whole.

**(b) An ask given to an AI on this computer is sent only to one on this
computer.** Main reads the settings again at each ask, so a press on Hosted
while Direct works used to send the ask under way there too. It now fails with
"The AI model was changed while it was being asked. Try again." The asks after
it go to the server chosen by then. An Ollama model can run on Ollama's own
servers (`remote_model` or `remote_host` in its answer, or a tag ending in
`cloud`): it is not counted as on this computer, says so under its box, and is
never picked by the app.

**(c) A settings file that is held is not an empty one.** Any read error but
"no such file" used to give the defaults, and the next save wrote them over the
person's own, the key with them. Now only a missing file, or one that is not
JSON, gives the defaults; after any other error nothing is written until the
file has been read.

**(d) The spell checker fetched its dictionaries from Google on Windows**, as
Chromium does by itself, with the first text box. It is off there, its
dictionary address is `http://127.0.0.1:9/`, and both windows are made with
`spellcheck: false` (`src/main/spellChecker.ts`). A Mac uses the system's own
and fetches nothing. `scripts/spell-proof.cjs` proves it on the built app in
real Electron, and CI runs it on Windows after the build: a control window with
nothing turned off must be SEEN starting a download, or the proof fails. The
first run in real Electron failed on its own trick: with every name kept from
resolving, Chromium's log says `~notfound` for each look-up, beside the address
that was asked for. **On GitHub's Windows machine** (run 51881457484): the
control started Welsh, Faroese, Armenian and Tajik and asked
`redirector.gvt1.com`, Google's; the app started none and asked nobody. Told to
use those four languages, the app began them too, at the dead address on its own
computer, and still asked nobody.

**(e) The Notepad** (`notepad:read`, `notepad:put`; `src/shared/notepad.ts`,
`src/main/notepad.ts`). A person writes a client's name, a price or a password
there, so it is in one file, `userData/notepad.json` (mode 0600), and never in a
project, the settings, the log, a report or anything an AI is sent:
`tests/notepadPrivacy.test.ts` names the only files that may import it. A
problem crosses as a code, never with text: `JSON.parse`'s own message quotes
what it stopped at. The page sends one change at a time; main checks each one's
shape and size (100,000 letters a note, 300 a reminder, 500 of each, 4 MB in
all). Read back in the real app: the words typed were in that file and in no
other.

**What is left on the disk.** The words of a deleted note stay in
`notepad.previous.json`, the copy of how the last start found it, until a later
start that has something in the Notepad; with an empty Notepad they stay. A
`notepad.damaged-*.json` stays until it is removed by hand.

**(f) Files 3dit made** (`files:measure`, `files:clear`; `src/main/appFiles.ts`).
Neither reads anything the page sends. Clear is the launch's own sweeps of
`steady` and `moments` at ten minutes instead of thirty days, so it refuses what
they refuse: a name the app does not make, a link, every other folder. It and
the export and the preview's pull take turns. `tests/appFiles.test.ts` fails
when main or the AI helper starts to write a new place in the app's folder that
has no line in the table.

**(g) What leaves this computer** is a list on Settings > Security, updates,
logs (`src/shared/whatLeaves.ts`). **Rule 20: a new host, a new use of `fetch`
or a new program started in `src/main` needs its line there**, and
`tests/whatLeaves.test.ts` fails until it has one. A server is named by its host
alone, never by its path, which may hold a key.

**Not checked**: the installed app; Windows by hand; a real Ollama cloud model.

## 29. The phone (2026-12-25/26)

`d2b07aa` (the reader), `f9f942e` (the phone), `190296b` (its page). A person's
own Telegram bot carries a YouTube link to 3dit and the words of the video back.
The owner's decision of 2026-12-25, for themselves alone first. **It works in the
development app only and is built for no release**: an installed app says "Not
ready yet." and asks Telegram nothing, whatever is on the disk (`open:
!app.isPackaged`, `src/main/index.ts`; `tests/phone.test.ts`, "an installed
app"). Three things of it are in every build: the key's shape and the report's box in
(a), the caption fix in (e), and that a private or missing video is told from one
without captions (`docs/INGEST.md`).

**New**: one host, `api.telegram.org`; six channels the page calls
(`phone:status`, `phone:connect`, `phone:digits`, `phone:cancel`, `phone:stay`,
`phone:disconnect`) and one main sends (`phone:changed`); one folder,
`userData/phone/`; one link on a page, `https://web.telegram.org`. No new
program, dependency or project field, and nothing in `settings.json`. No port is
opened on the computer: 3dit asks Telegram for messages.

| who | can | cannot, and what holds it |
|---|---|---|
| a stranger who finds the bot | write to it | be answered, or learn that anybody listens (b) |
| the phone | have YouTube videos read, three in one message at most, and ask about them | reach a file, another address, the project, a setting or a window: of a link only the video's id leaves `src/shared/phoneMessage.ts`, and `tests/phoneWiring.test.ts` names all that the phone's files may import (but `reader.ts` and `video.ts`, which reach yt-dlp and the AI) |
| the words of a video | be read by the AI and sent to the phone | give the AI a tool, hold the app up, or put a live link into a message (e) |
| somebody with the key | read what the phone sends, take it before 3dit does, and write to the phone as the bot | write as the phone: Telegram puts the sender's number on a message. The page says when another reader has the bot; `/revoke` in BotFather's chat ends the key |
| Telegram | read and keep everything that is sent | nothing closes this; the person is told (g) |

**(a) The key.**
- It stands in one file, `userData/phone/phone.json` (mode 0600, its folder
  0700), and not before the six digits have come: until then it is in memory
  alone, so Cancel has nothing to remove. Not in `settings.json`, whose failed
  write is silent.
- One function makes the address it travels in (`telegram`,
  `src/main/phone/telegram.ts`; rule 21). What comes out is Telegram's result or
  a short code.
- It is taken out of every line of the log, every error on screen and every
  report, by its shape (`BOT_KEY`, `src/shared/telegramKey.ts`, percent-encoded
  too), and out of the log as the exact text as well (`phone.keys()` beside
  `savedKeys()`). A key typed into Report a Problem goes out of the box and out
  of what is sent.
- Its box is rule 22's. Main reads at most 4,096 characters of what was pasted,
  and what it tells the page (`PhoneStatus`) never holds the key.
- The phone's files write fixed lines with a code and nothing else (`PhoneLog`):
  no words, title, name or chat number.

**(b) Whose phone it is.** The page shows six random digits, and the first
private chat that sends them is the phone. A try is a message of six digits and
nothing else. After three wrong ones a chat is not read until there are new
digits; after thirty in all the digits are over; and they last ten minutes by the
clock on the wall, so a computer that slept does not lengthen them. What Telegram
still held is thrown away before the digits show. From then on 3dit reads the
messages of that one chat. Everybody else's, before and after, are stepped over:
no answer, no line in the log, nothing on the disk.

**(c) On the disk, and Disconnect.** `phone.json` also holds whose phone it is
and the messages with no answer yet (since 2026-12-26 with what each was taken for
and answered with so far, in fixed words such as `points`, never the message's); `talks/` holds the words and points of the
last 20 videos asked about, each for 30 days after the last question. Clear in
"Files 3dit made" touches none of it. Disconnect, in this order (`end`,
`src/main/phone/index.ts`):
1. At the press an empty file, `disconnected`, is written. Whatever ends 3dit
   after that, the next start removes the folder and connects nothing.
2. The work in hand is told to stop and is waited for, five seconds at most.
3. From here nothing is written. `phone.json` is emptied, then the folder
   removed: one that will not go must not keep the key.
4. Then the phone is told goodbye. The key is in memory for that, five seconds
   at most, and nobody waits for it.

If something holds the file the page says "Not fully disconnected" and each start
tries again. Removing the file by hand is a Disconnect too.

**(d) Which AI gets the words** is chosen once, when a job starts, and held for
all of it (`holdAi`, `src/main/director.ts`; `tests/directorHeld.test.ts`). On
Auto it is one on this computer or none, and a server elsewhere is not even asked
for its list. A server elsewhere gets the words only when the person chose it by
name, and the page then says "The words of the video are sent there again with
each question." When the person leaves that server in the middle of a job it gets
nothing more: the job fails and moves nowhere. A message from the phone saves no
setting.

**(e) Captions are a stranger's words**, read with nobody at the computer.
- **Size**: a video of at most 4 hours, a caption file of at most 8 MB, at most
  600,000 characters (`src/main/phone/video.ts`). Over that it is refused.
- **Time**: rule 23. The parser every link uses looked for the end of a tag again
  from each `[`: 60,000 of them in one caption took 23 s, with the app standing
  still. Fixed there (`src/shared/ingest/captions.ts`), so for the URL tile too.
- **The model** has no tools and gives line numbers. Code takes only lines it was
  shown, and copies the words. An answer never holds the model's own sentence.
- **A point may hold one, and so may each part of a subject.** Code drops it
  (`against`, `src/shared/talkText.ts`) when it speaks for 3dit or Telegram or
  wants a key, a password or a call; when it has a figure that neither the lines
  round it nor the chapter's name has; when the sentence it rests on asks
  something or leads up to a question; when there is a "not" on one side only;
  when it says "should" and nobody did. It cannot tell a joke from a fact, so the
  exact words always stand under it.
- **On the phone** a message is text with a list of what is bold and what is a
  link, never markup. Telegram makes links by itself of addresses, @names,
  /commands and #words, so `spoken` (`src/shared/phoneWords.ts`) breaks those in
  a title, a name or a quote, and takes out the marks that hide or turn a line.

**(f) yt-dlp comes with nobody at the computer.** A link from the phone goes
through the same `linkTool` as a pressed one (§18): with no copy, one over 14 days
old, or one that failed, it fetches yt-dlp from github.com. It is the app's first
download without a press at the computer, and the owner's own decision
(2026-12-25: "yes 3dit can download the newer yt-dlp by itself"). The checks are
the old ones: the published checksum, and that the new copy starts. Still only
when a link has come. The page says so before Connect.

**(g) What Telegram gets**: the person's messages, and 3dit's answers: a video's
title and channel, its points, times and words. The page says before Connect that
Telegram can read them, and "What leaves this computer" that it keeps them too (its
row "Your phone, through Telegram", with a word on the links' row and on the AI's).
An installed app's list names none of it. The bot and the chat stay in Telegram after
Disconnect.

**Left open**:
- The key is plain text for any program the same person runs, as the hosted key
  is (§11).
- Before this works in an installed app: the Windows uninstaller leaves
  `userData` (`docs/PACKAGING.md`), and with it the key of a phone nobody
  disconnected.
- The Key box on AI models is older than rule 22 and has a React `value` (read,
  not looked at on the page).
- An answer whose receipt was lost can come twice. A false sentence that none of
  the checks sees stands over the true words.

**Measured** (2026-12-26, the built app in real Electron 44.12.1 on this Mac, a
temporary `userData`, a pretend Telegram on this computer): the key was in no HTML
of the page, not on the disk before the digits, then in `phone.json` alone (0600),
and after Disconnect in no file of the folder, the logs included. A stranger who
wrote to the bot heard nothing from beginning to end. The log held no line of it.
With no yt-dlp anywhere a link fetched it (37.9 MB) and had its points after 62 s.
By a script on Electron's own `net.request`: a request that was refused, or found
no such name, had no key in its error. 69 and then 72 faults were put into the
code, one at a time, and the tests catch each.

The owner's own bot and phone, with the real Telegram, worked the same night (one
video, one question). **Not tried** there: Disconnect, a stranger, a refused key.
Not tried at all: Windows; an installed app; a private, age-limited or live video
through the app; a hosted server; sleep and a closed lid; hours with the window
closed.

CI: red on `190296b` on both machines (run 225), in two of the phone's own
tests and in nothing of the app: one read a settings folder all the tests share, one
did not wait for a slow disk. Green on both with `dfd9c61` (run 226, 2026-12-26).

## 30. Coloured words, glows and shadows (2026-12-26)

No new channel, host, program or log line. Five new project fields, each asked at one
door when a project is opened, and again where it is drawn or reaches ffmpeg:

- `TextSpec.wordColors`, `glow`, `glowColor`: `src/shared/render/wordColour.ts` and
  `isSixDigitColour` (`cardColour.ts`). A list of whole word numbers up to a limit, each
  once, colours `#rrggbb` only.
- `CardGradient.round`: `cardColour.ts`; two shares 0 to 1, a size 0.1 to 2, one of two
  words. The page's request for a card's picture is held to whole pixels, and a size past
  ffmpeg's or sharp's own limit is refused before anything is painted.
- `Clip.shadow`: `saneShadow` (`shadow.ts`), asked by the loader, by the store and by
  `shadowOf` before a number is written into the filter graph. Its colour reaches ffmpeg as
  three numbers, never as text.

A glow's grain is painted on main's thread: bounded in size (9 megapixels) and in time (a
turn of 4 ms), one card at a time. Opening a project draws the cards it lacks; 300
different glows would be about 12 s at full HD.

## 31. Printed photos, card shapes and posters (2026-12-27)

No new host, no new program, no new download (the finder is the Depth tile's, on the
person's press). Four new channels, all in `src/main/cutouts.ts`:

- `cutout:find`, `cutout:print`, `cutout:cancel`, and `cutout:progress` to the page. Every path
  goes through `isLocalAbsolutePath`; at most 200 pictures a call; a newer call with the same
  `for` stops the older one. No picture's name stands in a log line or in an error (read back
  from the real app's log after a cut, a print and an export).
- `userData/prints` holds the printed pictures: working files, which Settings > Clear may take
  and an opened project makes again. `userData/cutouts` holds the outlines and is kept.
- On opening a project: only prints a clip shows are made, at most 200, for a stranger's file
  may list any number; the size a file asks for is held to 2,048 pixels; a photo on a network
  share is not reached for. `project:relink` takes a print's record from the page and checks it
  with `printOf`.

New project fields, each with one check: `Clip.cutout` (`printOf`), `solid.shape` (`cardShape`:
an unknown kind stays in the file only as a plain word of at most 24 small letters, and nothing
draws it), `TextSpec.leading` (.6 to 2), `Clip.poster`, `Track.posters` and `Project.posters`
(`src/shared/posters/saved.ts`: text cut at 20,000 characters, a design from the table or none,
ids by `isClipKey` and each once, what a poster was made from at most 4,000 characters and read
through the same checks). Main refuses a card's picture of more than 2^28 pixels.

## 32. Narration's posters and the props' sounds (2026-12-27)

No new channel, host, request or program.

- **A hosted model, where the person chose one, now also gets the one line that is divided**, at
  the press on **Divide it** and at no other moment. "What leaves this computer" says so. Its
  answer is only read for where to cut: the pieces are cut out of the person's own line, and an
  answer that differs from it by one letter is thrown away.
- What is typed in Narration is project data: at most 20,000 letters, never in a log line.
  Photos dropped on the tile come in by the importer that was there. Moved photos are matched to
  dropped ones by name and size only.
- New project fields, each with one check in `sanitize.ts`: `Project.propSounds`,
  `Clip.propSoundOff`, `Clip.propSoundLevel` (a number), and `Clip.propSoundWas` (known keys only, no path; its file name is only
  compared). `Project.posters.photos`: at most 200 ids.
- The export asks whether a prop's sound is on the disk only after `isLocalAbsolutePath`, and
  writes one new log line, a number.

## 33. Match photos, and posters on a song or a voice (2026-12-27)

No new channel, host, request or program, and no new log line.

- **A hosted model, where the person chose one, now also gets their lines and small copies of their
  photos for Match photos**, at that press and at no other moment: at most forty photos, 1024 pixels
  wide, each sent twice (what is in it, what it tells), then words only. "What leaves this computer"
  names it. Its answer is a number, or words that only ever go into the next question.
- A photo's path goes to main by the channel the Director uses, with its checks.
- New project fields, each with its check (`posters/saved.ts`, `sanitize.ts`):
  `Project.posters.timing` (one of three words), `posters.songs` (ids, each once, at most 200
  of them), `posters.songOnce` (true or nothing), `at` of a line and `later` of a poster's clip
  (numbers), and `Clip.postersEnd`: its `rest` are clips, each read by the check every clip has, and
  none holds others.
- The words of a recording go into the box at the person's own press, and from there they are what
  was typed: project data, in no log line.

## 34. My video, and a video in a poster (2026-12-28)

One new download, from a host the face finder's file comes from already; four new channels; no new
program.

- **The person finder** (`selfie_segmenter.tflite`, 249,537 bytes, Google, Apache 2.0) comes from
  `storage.googleapis.com`, its sha256 pinned in `sidecar/forge_sidecar/capabilities/people.py`. It is
  fetched with the first video that is put in a poster or heard in My video, **without a press of its
  own**; the page says so at the press that brings it, and Settings > AI helper names it. After a Stop
  or a failure only a press fetches it. It is read by our own reader: never Google's own library (§27).
- Channels: `cutout:films` (which person is in a stretch of a video) and `cutout:print`, which now
  takes a stretch too, both in `src/main/cutouts.ts`; and the finder's own three
  (`src/main/peopleModel.ts`): its status or its fetch, its cancel, its progress. Every path goes
  through `isLocalAbsolutePath`. A stretch is at most 30 s and 120 runs (`FILM_MOST`), speeds within
  the app's own, a size even and at most 2,048 pixels: all of it is a project file's word.
- **A project opens at once.** Its moving prints that are not here are made afterwards, two minutes of
  film at most with nobody pressing. A stranger's project can cost that much of the processor, and
  no more.
- `prints/work/` holds what stands for a moment while a film is printed; every launch empties it. The
  films themselves go after 30 days in which no project that uses them was opened.
- New project fields, each with one check: `Cutout.film` (`filmOf`), `Project.talk` (`savedTalk`: at
  most 5,000 lines of 400 letters, each with its asset and its times within a day), `from` of a
  poster's picture, `poster.talk`; and of a line of the talk `heads` (at most twelve boxes of four
  numbers within 2), `sure` and `held` (true or absent).
- **What the page promises**: "Your video never leaves this computer." True while the hearing, the
  finding and the choosing of lines are all local. The day an AI model is asked about a talk that
  sentence goes; `tests/whatLeaves.test.ts` holds it.
- Two new log lines, both fixed sentences: no name, no path, no word that was said.

## 35. The long pauses (2026-12-28)

Two new channels, `levels:read` and `levels:cancel` (`src/main/levels.ts`); no new host, file on disk
or log line. The bundled ffmpeg is started once more a file, with `windowsHide`, reads one local file
and writes nothing: how loud it is comes back, a number each hundredth of a second. The path goes
through `isLocalAbsolutePath`; an id is at most 100 letters; no refusal repeats what was sent, and a
failure says only that the file could not be read, for ffmpeg's own words hold its name. It is asked for
the video of My video, and for what lies beside it on the timeline with a sound of its own. Stopped with
the project, the page and the app.

One new project field, `Project.talk.pauses`: stretches of a file that the press cut out, each an asset
and two times within a day, at most 5,000 (`savedTalk`); one that is wrong is left out.

## 36. Beat sync with videos, and an export in parts (2026-12-29)

Three new channels, `videoCuts:find`, `videoCuts:cancel` and `videoCuts:progress` (`src/main/videoCuts.ts`); no
new host. The bundled ffmpeg goes once through each video of a reel, with `windowsHide`, for cuts of its own,
and the bundled ffprobe is asked where its picture ends. The path goes through `isLocalAbsolutePath`; an id is
at most 100 letters; a length and a rate are numbers above nothing; no refusal repeats what was sent, and a
failure says only that the file could not be read, for ffmpeg's own words hold its name. What is found is kept
while the app is open and nowhere on the disk. Stopped with the project, the page and the app.

An export too large for one go writes its parts into a folder beside the film (`<film>.<token>.parts`), or in the
temporaries where that name would be too long, and takes it away however the export ends; after a crash the one
in the temporaries is swept at a launch, and the one beside the film stays, as its `.part` file does. **One new
line in the log**, `export`: how many parts, how much memory was reckoned and how much there is. No name
(`tests/logIpc.test.ts`). Before such an export ffprobe is asked for the pixel format of the films in it.

One new project field, `Project.beatReel`: three lists of asset ids, a pace out of three, and whether the whole
picture is shown (`savedReelChoice` in `sanitize.ts`); what is wrong is left out.

## 37. Settings in short words, and the one mail link (2027-01-01)

**The one mail link.** `linkToOpen` opens https links, and now one thing more: the whole string
`mailto:hello@3dit.meme` (`CONTACT_MAILTO`, `src/shared/contact.ts`, which imports nothing), compared as it stands. Another
address, another case, a query (`?body=`, `?attach=`), a space before or after it: null, as before. **Write** on the
contact card is an ordinary `target="_blank"` link, so it comes to the guard's one window-open handler.
`tests/windowGuard.test.ts` holds both halves.

**One new channel**, `contact:copy`. It takes nothing and puts that one address on the clipboard. What a page sends with it is
not read. The page itself still may not write to the clipboard.

**What the app says it sends is behind one word, Privacy, on Settings > Security, updates, logs**, and its rows are
shorter. The list is as whole as it was (`tests/whatLeaves.test.ts`): every host, what goes, and what goes without a
press. That a hosted AI gets the person's words and photos stands in sight on AI models, under that server's boxes,
because no box there shows it. No new host, no new log line.
