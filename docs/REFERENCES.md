# The references this project is built from

Everything Forge was measured against, and what each one settled. Written down
because the sources are photographs, screen recordings and conversations — none
of which survive a context being compacted, and two of which have already been
lost once.

**The paper sketches are in [SHEETS.md](SHEETS.md)**, all seventeen transcribed,
plus sheet ① for the grid split as an eighteenth. This file covers the moving
references.

---

## Where the files are

`references/recordings/`, beside this file, and deliberately **not** committed.
They are other people's work — Instagram reels and app screen-recordings kept
for study — and a hundred megabytes of video besides. `.gitignore` excludes
them. What they taught us is below, and that part *is* committed, so the
findings survive even if the files do not.

They were copied out of `~/Downloads`, which gets cleared.

One file is the user's own: the face fixture for the reframe engine's
detector tests (`docs/CLIPS.md` §16.5), recorded 2026-10-05. It stays
uncommitted for the same reason, a person's face and 79 MB, and lives at the
same path on each machine that runs those tests.

| file | source | length |
|---|---|---|
| `capcut-grid-template.mp4` | CapCut template by `cpttmplate`, via Instagram | 19.76s |
| `machicut-card-ring.mp4` | MachiCut app, `machicut.en` | 7.71s |
| `after-effects-3d-camera.mp4` | After Effects, `editsbysriparna` | 30.06s |
| `face-fixture-2026-10-05.mov` | the user, on an iPhone: 3840×2160 HEVC (`yuvj420p`, bt709) at 30 fps, no rotation tag, AAC stereo, 78,709,865 B | 26.60s |

---

## 1. `capcut-grid-template.mp4` — the one that set the pace

Sent as "look how music sync it was, that was my plan". A screen recording of a
CapCut template playing, with the template's own music on it.

**Everything below is measured off the file**, not impressions of it. The full
working is in [EFFECTS.md §20](EFFECTS.md); the short version:

- **112.3 BPM.** Autocorrelating the onset envelope gives 1.057s, 0.534s and
  0.267s — a bar, a beat, an eighth. A sixteenth is 134ms, which at 30fps is
  exactly four frames.
- **Two phases from one primitive.** 0–7.6s: one photograph diced into a **4×4
  grid**, pieces arriving scattered until the picture is whole. 7.6–19.8s:
  continuous footage with vertical strips, horizontal bands and diagonal wedges
  of a *brightened* copy flashing in and out. Not shot cuts — the shot runs on.
- **73% of visual changes land within one video frame of a sixteenth-note
  grid**, median error 20ms. Against a quarter-note grid it is 23%; against
  eighths, 45%.
- **Flashes arrive in triples** on consecutive sixteenths, not as an even pulse.
  Nine of ten on the grid.
- **Density doubles** once the picture is whole: 1.8 changes/sec during the
  assembly, 3.5 after.

**What it changed in the app.** The cadence control ran 1–8 *beats*; the
reference lands pieces on *eighths*, so the fastest setting we had was half the
speed of the thing it was modelled on. Beats are now subdivided as well as
skipped. It also forced splitting "never cut on every beat" in two: that rule is
about SHOTS and still holds, but this template changes something four times a
beat and does not read as frantic, because what changes is a treatment over
continuous footage.

---

## 2. `machicut-card-ring.mp4` — the 3D card carousel

Photos as cards on a curved ring in 3D, with the app's own controls visible on
screen. Worth keeping for the panel, which names every parameter:

> **RING** — Curvature 100%, Spacing, Fixed path size, Bow inward, Path
> **VISIBLE ARC** 40 · **Feather** 1 · **CARDS** 20, Cards facing
> **Corner** 40 · Border · Thickness
> **ROTATE** — X-tilt 20, Y-spin, Z-roll

**Status: not built.** The tilt/spin/roll here is a **perspective warp**, not the
flat `transform.rotation` the app has — a distinction worth holding onto,
because it looks like the same control and is not.

`perspective` is present in the bundled ffmpeg, does a real quad warp, and
animates per frame on `on` — the same variable `zoompan` uses and the keyframe
compiler already targets. Measured: five sampled frames, five distinct hashes.
So a 3D tilt is expressible in the single-pass graph.

**"The furthest away of anything discussed" is out of date, and the paper
animation is why.** That verdict assumed the effect had to be an ffmpeg
filtergraph — twenty cards meant twenty animated `perspective` filters, a
camera model projecting each card's four corners, and a back-to-front sort
every frame. A small 3D engine driving ffmpeg. True, and still true, of that
route.

It is not the only route any more. `docs/PAPER.md` established the other one
end to end: **compute it in JS, draw it, bake numbered PNGs with alpha, drop
the sequence on the timeline as an ordinary clip.** On that path the camera
model is arithmetic rather than a filtergraph, and `perspective` is never
reached for.

And it need not be written from scratch. Three.js is MIT, and so are several
ring carousels built on it — `jantepya/Carousel3D` uses `CSS3DRenderer` to
place real DOM elements in 3D, `foo123/Carousel3` uses Three.js directly.
What you borrow is **the mechanism, not an asset**: the cards still have to
carry the user's own photographs, which is exactly what a finished animation
file cannot do.

One architectural note if this is picked up: `WebGLRenderer` draws to a
canvas, so its frames bake through the same path text and paper already use.
`CSS3DRenderer` draws DOM, which a canvas cannot read — that one would need
the offscreen graphics window and `capturePage()`. Prefer the former.

Revised estimate: **moderate, days rather than weeks.** The cost is a new
dependency of real size, so load it in the graphics window rather than the
main bundle.

---

## 3. `after-effects-3d-camera.mp4` — the one that "blew my mind"

Caption on the original: *"Recreated this animation for learning 3D."* Flat image
layers parked at different Z depths with a real perspective camera flying
between them; the viewport shows the wireframe planes edge-on and the camera
line running through.

**Status: half built, and the hard half is the done half.** Cutting a photograph
into depth planes is what the sidecar's depth bake already does
(`docs/PARALLAX.md`). What is missing is driving those planes from a *camera*
rather than from a hand-set parallax amount.

---

## What was measured against the bundled ffmpeg

Findings that cost real time to establish and would cost it again. Full context
in EFFECTS.md; kept here so they are findable.

| finding | detail |
|---|---|
| `even(n)` rounded **up** | the original crop crash; `evenDown` exists because of it |
| `crop` refuses rather than clamps | but accepts expressions over `in_w`/`in_h`, which survive inside a `filter_complex` |
| `tpad=stop_mode=clone` preserves alpha | rgba 7f stayed 7f |
| image2 starts at frame **1** | `-start_number 0` is required |
| concat demuxer ignores the **last** `duration` | so the final entry must be repeated |
| `geq` has `max`, `min`, `hypot`, `clip`, `abs`, `sin`, `PI` | time variable is `T`, not `t` |
| `perspective` animates on `on`, not `t` | `t` is not defined there |
| `drawbox` writes colour but **not alpha** | on a transparent base it is an invisible bar |
| `rotate` keeps the input's size | corners are cut unless `ow`/`roth` grow it |
| `setpts` takes `log()` | so a true continuous speed ramp is ONE filter, not a stack of clips |
| **two ffmpegs** | `@ffmpeg-installer` ships 4.4 on macOS arm64 and 4.1-or-older on Windows — see EFFECTS.md §25 |

---

## The project's own infrastructure

Facts that live nowhere else now that the repo exists.

- **Repository:** `https://github.com/spyki-a/forge`, public (it said "private" here until 2026-12-08; it is public, which is also why CI's minutes are free)
- **CI:** `.github/workflows/ci.yml` — macOS **and Windows**, every push:
  typecheck, the full suite *including* the ffmpeg integration tests, then the
  build. The integration tests are in CI on purpose: a runner's `D:\a\forge\forge`
  path is exactly the shape that breaks filter arguments.
  *(2026-12-08, the shape now.)* Three jobs. `test` on `windows-latest`
  and `macos-15` on every push to main and every pull request (typecheck,
  the full suite, the AI helper's pack installed and its suites run from
  inside it, `pip check`, on Windows the pack's native imports listed,
  then the build, last); on
  the Mac leg a step before the suite fetches Electron's binary
  (`node node_modules/electron/install.js`, an `::error::` if
  `dist/Electron.app` is still missing), since `252e8f9`.
  `package` ("installer") only on a manual run (Actions → CI → Run
  workflow) or a pushed `v*` tag, after `test`: Windows on
  `windows-latest`, the Mac pinned to `macos-15` (artifacts
  `forge-windows-latest` and `forge-macos-15`, kept 14 days); on a PUSHED
  tag it first checks the tag is `v` + `package.json`'s version
  (`scripts/release-tag.mjs`), and on the Mac it runs
  `scripts/check-mac-signature.sh` after packing. `release` ("draft
  release") only on a pushed `v*` tag, after `package`: the one job with
  `contents: write`; it makes or refreshes a DRAFT pre-release with the two
  installers and `docs/TESTERS.md` as its text, and refuses a published
  one (`docs/PACKAGING.md`). The concurrency group is per ref. No tag has
  been pushed; the release job has never run.
- **CI readings of 2026-12-08** (read by the session from
  `api.github.com`, jobs and annotations):
  - `48bacf0`, run 48131332876: `windows-latest` (job 147707994466)
    success, so `tests/integration/logFileNames.int.test.ts` passed
    against the 2018 Windows ffmpeg, and the packaging tests on Windows;
    `macos-15` (job 147707995009) CANCELLED by GitHub before it started
    ("The job was not acquired by Runner of type hosted even after multiple
    attempts", a capacity notice for macOS arm64): no macOS CI reading of
    `48bacf0`. The same suite passed on the development Mac.
  - `81aab0a`, run 48164016488: `windows-latest` (job 147823874343)
    success, with the notice "libass pack fonts: the readings" (the
    stand-in userData path with a drive letter, a space and an apostrophe;
    the 2018 ffmpeg): "pack folder chose NotoSansDevanagari-Regular, 0,
    NotoSansDevanagari-Regular; app folder chose NotoSansDevanagari-Regular,
    0, NotoSansDevanagari-Regular; empty folder chose ArialMT, 0, ArialMT |
    pixels differing: pack vs app folder 0, pack vs empty folder 19036";
    on `macos-15` the same notice read pack against app 0, pack against
    empty 17258 (Helvetica). `macos-15` (job 147823873899) FAILED in one
    file only, `tests/integration/macSignatureCheck.int.test.ts`, nine of
    its ten cases, each on "cp:
    /Users/runner/work/forge/forge/node_modules/electron/dist/Electron.app:
    No such file or directory": `npm ci` had left Electron's binary out on
    the macOS runner too (CLAUDE.md's "A fresh Windows checkout" trap;
    `ci.yml`'s package job had said it does not happen on macOS). Not a
    fault in the signing script, which the test never reached. The
    installer and draft release jobs were skipped, as on every plain push.
  - `252e8f9` (the session's fix: the Mac leg's step above; the test's
    `cloneElectron` now says "<path> is missing: run `node
    node_modules/electron/install.js` (npm ci drops Electron's binary)"
    instead of failing on cp's words, read with the path pointed at a
    missing app; the package job's comment corrected; on the development
    Mac before the push, typecheck exit 0 and the suite unchanged, 491
    files and 7930 tests passed), run 48184928230: `windows-latest` (job
    147897317539) success; the installer and draft release jobs skipped;
    `macos-15` (job 147897317197) FAILED on ONE assertion. Nine of
    `macSignatureCheck.int`'s ten cases passed on the runner (the right app
    passes and starts; no runtime, no microphone key, a false microphone
    key, a helper without the key, Electron's own unsigned app, a
    certificate's signature and a wrong version each fail as they must);
    the tenth failed at its line 158, `expect(hidden.status).toBe(1)`:
    "expected +0 to be 1". In that case the app is signed with library
    validation ON and the entitlement check is blinded on purpose, so only
    the start can catch it: on the development Mac (macOS 26, `csrutil
    status` enabled) dyld refuses Electron Framework ("different Team
    IDs", exit 134); on the `macos-15` runner the same app STARTED. So the
    runner does not enforce library validation, and there the start does
    not prove that key: the entitlement check (each key present and true,
    on the app and each helper) holds it on CI, and a real download on the
    owner's Mac is what settles it. Why the runner differs was not measured
    at this run (the session's guess, System Integrity Protection off
    there; the next entry has the reading).
  - `25aedcc` (the session's second fix, pushed 2026-12-08: the test's
    blinded half asserts the refusal only off CI, and on CI writes the
    reading as a notice; on the development Mac before the push, typecheck
    exit 0 and the suite unchanged): its CI reading was not in at the time
    of this record.
    Read later the same day: at `25aedcc` CI was green on both runners
    (`windows-latest` job 147910956346, `macos-15` job 147910956908; the
    installer and draft release jobs skipped), the first macOS pass since
    `e866905`. The Mac job's notice "mac signature: the start with library
    validation on" reads "NOT refused (the script's exit 0); System
    Integrity Protection status: disabled.": so it is measured that the
    `macos-15` runner has System Integrity Protection off and starts an app
    whose library validation is on, which the development Mac (protection
    on) refuses.
  - `4baaa71` (pack v2 in the manifest): CI green on both runners. The
    same commit's manual run 48201968067, all green: installer
    (`windows-latest`) job 147964062837 and installer (`macos-15`) job
    147964062944, the Mac signature step passing on a real pack; artifacts
    `forge-macos-15` 164,958,336 bytes and `forge-windows-latest`
    159,007,331 bytes (zipped, kept 14 days). The first real installers;
    nobody installed them, and they are superseded (that build still read
    GitHub for updates and packs).
- **CI reading of 2026-12-09**: `50cf8fb`
  (`50cf8fb81e2e1236711e0a26f3144fefc6a27520`, the head of `main` and
  `origin` after the push of `528cbea..aeaff11` and the docs commits; not
  `50cf83b`, a different commit), run 48222513456: success on
  `windows-latest` (job 148025994023) and `macos-15` (job 148025994437);
  the installer and draft release jobs skipped, as on every push. No
  installer has been built from `50cf8fb` or later.
- **CI readings of 2026-12-09, the nine** (`8614c95..9e3d294` and the
  session's commits after them, `docs/BETA.md`'s top block of that date;
  read by the session from `api.github.com`, jobs and annotations, not the
  logs), three pushes:
  - `3d9f494` (`3d9f4946d0309f22627193be6c8fe8de1ab5bccc`), run
    48330871599: `windows-latest` (job 148398689438) FAILED in two cases
    of `tests/ytdlpBinary.test.ts` (lines 535 and 581): expected "yt-dlp
    downloaded but would not start", got "Downloads need yt-dlp, and it
    could not be fetched: spawn UNKNOWN". On Windows Node throws from the
    spawn itself for a file that is not an executable, instead of handing
    the error to `execFile`'s callback, so the throw escaped `ytDlpVersion`
    (`src/main/ingest/binary.ts`); the working copy was kept either way,
    only the sentence was wrong. `macos-15` (job 148398689991) never ran:
    cancelled by GitHub, "The job was not acquired by Runner of type
    hosted even after multiple attempts".
  - `40479dc` (`ytDlpVersion` answers null when the spawn throws; a test
    for every system with a path the spawn refuses, a NUL in it,
    mutation-checked), run 48334506938: `macos-15` (job 148411686829)
    success; `windows-latest` (job 148411685937) FAILED on one line,
    `tests/ytdlpRefreshRename.test.ts:58` "Hook timed out in 10000ms": the
    `beforeAll` that only reads `node.exe` as the stand-in binary took
    longer than vitest's default 10 s for a hook under the full suite's
    load (the run before had passed that file on the same test code). The
    two `ytdlpBinary` cases passed.
  - `e56fff9` (`e56fff9e17de4857ee95ef38ca396b139769783c`;
    `vitest.config.ts`'s `hookTimeout` 120 s, as `testTimeout`; no app or
    test code), run 48338954436: success on `windows-latest` (job
    148427724280) and `macos-15` (job 148427724828); the installer and
    draft release jobs skipped. So `main` = `origin` = `e56fff9`, green on
    both runners. *(Later on 2026-12-09: a manual run, 48343341163 at
    `e56fff9`, built both installers. Attempt 1: `windows-latest` job
    148443634148 and `macos-15` job 148443634848 success, installer
    (`windows-latest`) job 148456216934 success, installer (`macos-15`) job
    148456217070 cancelled by GitHub ("The job was not acquired by Runner
    of type hosted even after multiple attempts"). `gh run rerun --failed`,
    attempt 2: installer (`macos-15`) job 148469312889 success, the run
    success. The files: `docs/PACKAGING.md`, "Off GitHub".)*
- **Where releases live** (since 2026-12-08, the owner's words, `docs/BETA.md`'s
  top block of 2026-12-08/09): not on GitHub. Testers download from the
  owner's page `https://3dit.meme/download` (the owner's to make; 404 on
  2026-12-09), which is to link
  `https://downloads.3dit.meme/releases/<version>/<file>` on the owner's R2
  bucket `3dit-downloads`; the update notice reads
  `https://downloads.3dit.meme/latest.json`; the packs are under
  `https://downloads.3dit.meme/packs/`. `scripts/publish-downloads.mjs`
  puts a release there by hand (`docs/PACKAGING.md`). A pushed `v*` tag
  still makes a DRAFT on GitHub: only the archive.
- **Public today, private later.** The repository is public and stays so
  for now; the owner will make it private at a time not yet named ("im
  saying in general not private right away it stays we can use it"). Once
  it is private the session loses what this file's readings rest on: runs,
  jobs and annotations through `api.github.com` without a sign-in (GitHub
  answers 404 for a private repository without a sign-in; not read here), so the owner reads Actions signed in,
  or decides about a token; and the free minutes (a push's runs then cost
  minutes, macOS at a multiple: the agents' estimate, not measured).
- **The Windows machine** is a Surface, being reset at the time of writing. When
  it is ready, install the packaged `.exe` on it **before** installing any dev
  tools — a clean machine is a first-run test you only get once.
- Writes to `.git/` are blocked in the assistant's sandbox, so **commits and
  pushes are run by hand**. *(2026-12-09: no longer true: git works in the sandbox,
  CLAUDE.md "Working across two machines".)*
