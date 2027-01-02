# Packaging — turning this into something you can install

Until this existed the app worked and could not be installed, which for a
desktop tool is the same as not existing. Everything else on the roadmap is
features; this was the gate.

**Status:** working. `electron-builder.yml` is the whole config;
`.github/workflows/ci.yml` builds an installer on each platform and uploads it
as an artifact.

**A CI-built Windows installer has been installed and run successfully** — so
the asar unpack, the bundled ffmpeg, the sidecar's placement and the first-run
path are all confirmed on a real machine rather than inferred from a green
tick. The only known gap is the asset library, below.

---

## The rule that decides everything: each platform builds itself

`@ffmpeg-installer` ships its binary as an **optional dependency per
platform**:

```
@ffmpeg-installer/darwin-arm64    @ffmpeg-installer/win32-x64    …
```

`npm ci` installs only the one matching the machine it runs on. So on this Mac,
`node_modules/@ffmpeg-installer/` contains `darwin-arm64` and nothing else —
and **`npm run pack:win` from macOS produces a Windows installer with no ffmpeg
in it at all**. The app installs, starts, and greets the user with
`assertBinaries()`'s error dialog, on a machine nobody can debug from here.

That is why the packaging job is a matrix, not a cross-compile. The Windows
installer is built on `windows-latest`, the macOS one on `macos-latest`. It also
means **you cannot produce a Windows installer from the Mac** — get it from the
CI artifact, or build it on the Surface itself. *(2026-12-08: the Mac leg
is pinned to `macos-15` since `0e167f5`, as the test job is, so its
artifact is `forge-macos-15`.)*

---

## What has to land where, and why

Three paths in `src/main` only resolve correctly because the config puts
something there. None of them can fail in development — `app.isPackaged` is
false and every one takes the other branch — so a mistake here is invisible
until someone installs the result. `tests/packaging.test.ts` pins all three.

| code | expects | config |
|---|---|---|
| `ffmpeg/paths.ts` `resolveBinary()` | `app.asar.unpacked/node_modules/@ffmpeg-installer/…` | `asarUnpack` |
| `assets/scan.ts` `assetsRoot()` | `process.resourcesPath/assets` | `extraResources` |
| `sidecar/service.ts` `sidecarDir()` | `process.resourcesPath/sidecar` | `extraResources` |

**Nothing can be executed from inside an asar archive**, and Python cannot
import from one either. That single fact is the reason for both mechanisms.

**2026-12-03: what a packaged app no longer reads from the environment.** The
development address, `ELECTRON_RENDERER_URL`, is honoured only when the app is
not packaged: every read goes through `devRendererUrl(app.isPackaged, …)`
(`src/shared/windowGuard.ts`), which answers null in a packaged app, at its
three sites (`src/main/index.ts`, for the editor's page and DevTools, and
`src/main/graphics/frameServer.ts` twice). A packaged app always loads its
built `index.html` and `graphics.html`, so a page named by the environment
never gets the editor's window and bridge. `tests/windowGuardMain.test.ts`
counts every mention in main's code and needs each to be that gated read
(`docs/SECURITY.md` §2). A packaged build started with the variable set has
not been run.

### What is deliberately left out

**The installer ships no Python.** The AI helper's Python is a pack the app
installs itself, into `userData/python/<pack>/`, when the user presses
**Install the AI helper** in Settings (below, and `docs/CLIPS.md` §3a).

- **Every `sidecar/.venv*`**, by `!.venv*` and `!.venv*/**` in the sidecar
  filter (both: electron-builder adds no implied `/**` to a pattern with a
  dot, app-builder-lib `fileMatcher.js`, so the folder alone would let its
  contents through). `sidecar/.venv` is development's interpreter, 598 MB
  by `du -sh` on 2026-10-14 (this said 542 MB), built for one interpreter on
  one platform; `.venv-faces` is the face finder's measurement venv, 108 MB;
  any other is a measurement venv too. Until 2026-10-16 the filter named
  `.venv` and `.venv-faces`, so the next measurement venv beside them would
  have shipped.
- **`sidecar/.claude/` and every `.DS_Store`**, by `!.claude`, `!.claude/**`
  and `!**/.DS_Store` (since 2026-10-16, `a943cd3`; they shipped before).
- **`sidecar/:memory:.ses`** — a colon is illegal in a Windows filename, so an
  installer carrying this would fail to extract on the platform it is aimed at.
  It is gitignored, which is not the same as unpackaged. (Since 2026-12-25 it is
  known whose it is: onnxruntime's usage reports open a store of that name in
  the folder they are started from. They are off now, `docs/SECURITY.md` §27; one
  made before may still lie in a checkout.)
- **`__pycache__`, `.pyc`** — noise, and compiled for whatever interpreter
  happened to be here.

`tests/packaging.test.ts` judges the filter through app-builder-lib's own
`getFileMatchers`, so a `.venv-stems` nobody has made yet is refused too.

**What does ship in `resources/sidecar`:** `forge_sidecar/` (the helper, its
stubs, and `selftest/identity.onnx`, the self-test's 80 B model);
`pack/` (`lock-darwin-arm64.txt`, `lock-win32-x64.txt`, `resolved.json`,
`history.json`: the locks the install checks every wheel against, their
sha256 in the manifest); `requirements*.txt`, no longer "so the setup step
is available" but for `FORGE_PYTHON`, the escape hatch on a machine that
cannot download the pack (`docs/SIDECAR.md`); and `scripts/`.

### The AI helper's pack, and the uninstaller

The pack is about 0.7 GB on disk (pack 2: 166 MB to download on the Mac,
201 MB on Windows), under userData, so it outlives the app's own files.

- **On Windows the NSIS uninstaller removes it.** `build/installer.nsh`,
  included through `nsis.include`, defines `customUnInstall`, which
  electron-builder inserts at the start of its uninstall section, before the
  files go. Its whole body sits inside `${ifNot} ${isUpdated}`: an app update
  runs the OLD version's uninstaller silently (`/S /KEEP_APP_DATA
  --updated`), and the guard, spelled as electron-builder's own app-data
  guard is, keeps the pack through it. Inside: the shell context set to the
  current user for a per-machine install, then `RMDir /r
  "$APPDATA\${PRODUCT_NAME}\python"`, and the same under
  `${APP_PACKAGE_NAME}` when that name differs. Electron names userData
  after the packaged `package.json`'s name (`forge`, no `productName`), which
  on NTFS is the same folder as `Forge`; the second line covers a later
  rename of `productName` (R7's name) without a package rename. **Never the
  models, the projects, the settings or userData itself**;
  `deleteAppDataOnUninstall` stays unset. `tests/packaging.test.ts` pins the
  include, one macro, the guard as its first and last lines, every `RMDir`
  inside it ending in `\python`, every line one of seven kinds, and the file
  the macro alone.
  *(2026-12-08, `671c820`, `f544f4e`: no longer true of the folder. Since
  R7 `extraMetadata.productName` writes `3dit` into the packaged
  `package.json`, so an installed app's userData is `%APPDATA%\3dit` (and
  `~/Library/Application Support/3dit` on the Mac), and the macro removes
  only `RMDir /r "$APPDATA\${PRODUCT_NAME}\python"`, `%APPDATA%\3dit\python`.
  The second line under `${APP_PACKAGE_NAME}` is gone: that name, `forge`,
  is now development's folder and the old installed Forge's, which used
  the same `forge` folder as development; 3dit does not, and uninstalling
  3dit must not take the old Forge's pack. `tests/packaging.test.ts` pins
  exactly one `RMDir` and no `APP_PACKAGE_NAME`.)*
- **Unmeasured:** `makensis` has never compiled the macro (it comes with the
  package job, which runs only by hand or on a tag), and the guard has never
  run through a real update. Run the workflow by hand once before the
  Surface's update run (`docs/CLIPS.md` §3a.9): install, update from the
  next installer (the pack must still be there), then uninstall
  (`%APPDATA%\Forge\python` must be gone, `models` kept). *(2026-12-08:
  `%APPDATA%\3dit\python`; still unmeasured, and still true of every
  installer built since: none has been built from the commits of that
  day.)*
- **On the Mac there is no uninstaller**: the guide says Settings → AI helper
  → Remove before dragging the app to the bin.

2026-12-03, later: **the app's log** is also under userData:
`userData/logs/main.log`, with `main.1.log` and `main.2.log` beside it,
about 1 MB each, three at most (`src/main/log.ts`; `docs/BETA.md` R11).
Every run writes it, development or packaged; Help › Show Logs shows it.
The Windows uninstaller's macro removes only `\python`, so the logs stay,
with the settings and the models.

### The asset library is NOT in a CI-built installer

`assets/` is gitignored — `docs/ASSETS.md` §"Open decision" explains why, and
the decision is still open. What git does track there is the app's own 78
props in `assets/app_props` (since 2026-12-24, below) and four files under
`assets/fonts/`, since 2026-10-29 (`6bc8b07`, `docs/CLIPS.md` §6.20): Noto Sans Devanagari and
Noto Sans Telugu, Regular, each with its OFL text beside it, the faces the
canvas painter names for Hindi and Telugu; and since 2026-12-27 Anton and
Bricolage Grotesque with their licences (0.58 MB, the posters' letters), so four
faces in all. A CI checkout therefore has no
asset library, only those tracked files, and **electron-builder treats a missing
`extraResources` source as nothing to copy rather than as an error.** The
installer builds, installs, starts and works, with a Library holding only the
two Noto faces and the app's own props (the Shelf's Library tile, which opens
the pack list by itself when nothing but those is there, `9a0f232`) and nothing
anywhere saying why.

Verified by unpacking the real artifact (before `6bc8b07`): `ffmpeg.exe`,
`ffprobe.exe`, sharp's native binding, the sidecar and its `requirements*.txt`
were all present and correct; `resources/assets/` was absent entirely. Since
`6bc8b07` a CI installer carries `resources/assets/fonts` with the four files,
so `assetsRoot()` exists on a pack-free install; an installer built since has
not been unpacked to confirm it.

2026-12-08 (`cbd600e`; `docs/BETA.md` R6): **an installer carries only the
four tracked files under `assets/`, wherever it is packed.** The `assets`
entry of `extraResources` has a filter naming
`fonts/NotoSansDevanagari-Regular.ttf`, `fonts/NotoSansTelugu-Regular.ttf`,
`fonts/OFL-NotoSansDevanagari.txt` and `fonts/OFL-NotoSansTelugu.txt`, so a
checkout holding the whole library (the development Mac's) no longer packs
it. `tests/packaging.test.ts` judges it with electron-builder's own
`getFileMatchers`: every `git ls-files assets` file ships, and nothing else
on the packing machine does. A fifth tracked file without a line here
fails the test. *(2026-12-24: the four files and the app's own props, next
note.)* This is the belt for `docs/BETA.md` R6's old rule, "never
pack an installer on this Mac"; the rule itself still holds for ffmpeg's
sake (each platform builds itself).

2026-12-27 (`19d439e`; for 0.1.0-beta.2, not released): **and the props' 52
sounds**, `app_sounds/*.wav` with `app_sounds/SOURCES.txt` (`docs/ASSETS.md`), held by
the same tests in the same way.

2026-12-24 (`16eaaf8`, UI Round 1, Build 5; for 0.1.0-beta.2, not released):
**an installer also carries the app's own 138 props.** The same filter has one
more line, `app_props/*.png`: the PNG files straight in that folder, no other
kind of file and no folder inside it. They are 5,052,926 bytes together, about
5 MB before the installer compresses them. `docs/ASSETS.md`, "The app's own
props (2026-12-24)", has what they are. `tests/packaging.test.ts` holds three
lists to be one: the names in code (`APP_PROP_FILES`), the files git tracks in
`assets/app_props`, and the files on disk there. It also asks electron-builder's
own matcher that each of them ships and that a `.blend`, a subfolder or a
library prop beside them does not. The filter itself would let a stray PNG in
that folder through; the test is what catches it. An installer built since has
not been unpacked or installed.

The missing library is reported in the packaging job: a warning before the pack, and a
listing of what landed after it. The warning tests the library itself,
`assets/sfxx`, not a non-empty `assets/`, and says the installer will carry
only the two Noto faces and the app's own props, and no other fonts, SFX,
transitions or titles (`.github/workflows/ci.yml`, the step "Say whether the
asset library is in this build", since `6bc8b07`; the props since `8cf334b`,
2026-12-24, which also corrected the step's other message, for a checkout that
does hold the library). It does not fail the
build, because an installer without the asset pack is still worth having:
everything except the Library works, and `scanAssets` was written to degrade
to an empty catalog rather than to fail.

2026-12-03, later, **a finding, not built** (the caption faces' builder and
both critics, confirmed by the session reading `src/main/fontsDir.ts`):
libass's fonts folder in an installed build is `resources/assets/fonts`,
whatever pack is installed, and a CI-built installer carries only the two
Noto faces there, while the catalogue, the preview and the canvas bake read
the pack under `userData` once one is installed. So on a beta machine the
library faces libass finds in development (Pop's Anton, Bold centre's Bebas
Neue, Paytone One) may burn into an export in a fallback face (`docs/EFFECTS.md`
§66). Two ways: send a family to the canvas route whenever its file is not
in `fontsDir()`, or hand libass the pack's fonts folder as well. It needs a
reading on an installed build. (2026-12-03, later: folded into
`docs/BETA.md` R6 by the session, half a day, its estimate; the two ways and
their costs are `docs/CLIPS.md` §16.152.)

2026-12-08, **built** (`83a5747`, `21cb5d4`; `docs/BETA.md` R6): the second
way. `libassFontsDir()` (`src/main/libassFonts.ts`) is the folder libass is
handed, in order: `FORGE_FONTS_DIR`; the app's own folder when
`FORGE_ASSETS_DIR` is set; `<userData>/assets/library/fonts` when the
library pack's receipt says it is installed AND that folder holds a face
at its top; else the app's own folder (`fontsDir()`, unchanged, which the
scan still uses). Read on the development Mac by run B's builder and
fixer, and on both CI runners at `81aab0a`
(`tests/integration/libassPackFonts.int.test.ts`); not yet on an
installed build. With pack v1 installed, libass gets v1's folder, which
has no Noto face; pack v2 carries them.

**The three options are in `docs/ASSETS.md`, which already prefers shipping the
assets as a separate first-run download** — the same shape as the models and as
yt-dlp. Until that is built, a CI installer has no library.

### What is not solved

- **Neither build is signed.** macOS will refuse to open the DMG without
  right-click → Open, and Windows SmartScreen will warn on first run. Signing
  needs a paid Apple Developer ID and a Windows code-signing certificate; both
  are a decision, not a config change. *(2026-12-08: the Mac app is now
  signed AD HOC, below; still no Developer ID, no notarisation and no
  Windows certificate. On macOS 15 and later right-click → Open no longer
  opens it: System Settings > Privacy & Security > Open Anyway does,
  expected, as `docs/TESTERS.md` describes; not yet seen on a real
  download, `docs/BETA.md` R12.)*
- **`yt-dlp` is not bundled** and should not be — it is fetched on first use
  into `userData` and can be refreshed without shipping anything. See
  `docs/INGEST.md`.
- **The name is a placeholder.** `productName: Forge` and
  `appId: in.syncpod.forge` are in `electron-builder.yml`; changing them is a
  two-line edit, and it is much cheaper to do before installers exist in the
  wild than after. *(2026-12-08, `671c820`: solved, below: `3dit`,
  `meme.threedit.app`, `0.1.0-beta.1`.)*
- **The icon is a placeholder** — `build/icon.png`, a shutter aperture in the
  app's own accent colour. Replace the file; nothing references it by content.
  *(2026-12-08, `671c820`, `0e167f5`: solved, below: the blue icon the
  owner chose on 2026-09-27, with a Mac icon of its own.)*

---

## The beta's name, signing and release (2026-12-08)

`docs/BETA.md` R7, R8 and R9, built 2026-12-08; no installer has been
built from them, so nothing here has been seen in a packed app.

**The name, the id, the version, the files.** `electron-builder.yml`:
`appId: meme.threedit.app` (permanent: the Mac's bundle id, and the Windows
installer's product id through a UUID made from it; 3dit is a new product
beside the old Forge), `productName: 3dit`, `extraMetadata: productName:
3dit`, `copyright: Copyright © 2026 3dit`. `package.json`: `version`
`0.1.0-beta.1`, `name` still `forge`. The artifacts are
`3dit-0.1.0-beta.1-mac-arm64.dmg` and `3dit-0.1.0-beta.1-windows-x64.exe`
(`${productName}-${version}-mac-${arch}.${ext}` and
`…-windows-${arch}.${ext}`). On Windows the product version is `0.1.0.0` for
every `0.1.0-beta.N` and the exe's file version `0.1.0.N`; the release
`0.1.0` would be `0.1.0.0`, below its betas (pinned in
`tests/packaging.test.ts`; set `win.buildVersion` if it must only go up).

**The data folder.** Electron names it after the packaged
`package.json`'s `productName`, else its `name`; `extraMetadata` is the only
thing that writes into that file. So an installed app keeps its data in
`~/Library/Application Support/3dit` or `%APPDATA%\3dit`, and development,
which reads the repository's own `package.json`, keeps `forge`. The
Windows uninstaller removes only `%APPDATA%\3dit\python` (above). The log
is that folder's `logs/main.log`.

**The icons.** `build/icon.png` (1024 px, RGBA, drawn from `build/icon.svg`
by `scripts/render-icon.mjs`) is the top-level `icon` and Windows' ico.
`build/icon-mac.png` is the Mac's (`mac.icon`): the same art at 824 px in
a clear 1024 square, so that it should sit the size of its neighbours in
the Dock (unread: no installer has been built; `docs/BETA.md` R12).
electron-builder converts both at pack time.

**One taskbar button on Windows.** An installed build calls
`app.setAppUserModelId('meme.threedit.app')` before any window
(`src/shared/appId.ts`, `src/main/index.ts`; win32 and packaged only), the
id the NSIS installer stamps on its shortcuts; development does not.

**Ad-hoc signing on the Mac.** `mac.identity: '-'`, `hardenedRuntime: true`,
`gatekeeperAssess: false`, and `build/entitlements.mac.plist` as both
`entitlements` and `entitlementsInherit`: `allow-jit`,
`allow-unsigned-executable-memory`, `disable-library-validation` (without
it dyld refuses Electron Framework under an ad-hoc signature, measured by
the builder on Electron 44.12.1) and `device.audio-input`, each true. The
DMG is unsigned; `publish: null` stays. electron-builder first looks in
the keychain for a certificate whose line contains `-`, so a machine with
a Developer certificate could sign with it; CI's check catches that. CI's
package job runs `scripts/check-mac-signature.sh` on the Mac leg after
packing, before the upload: the signature verifies deeply and strictly; it
is `Signature=adhoc`; the `runtime` flag is on; the app and each helper app
in `Contents/Frameworks` hold the four keys set to true; the signed
binary starts in node mode and says its Electron version. It has run only
on signed copies of Electron's own app (`tests/integration/macSignatureCheck.int.test.ts`),
never on a real pack. *(2026-12-08, CI at `252e8f9`, run 48184928230.)*
On `macos-15` nine of that test's ten cases passed; the tenth showed the
runner does not enforce library validation (an app signed with it ON
started there; the development Mac refuses it at the start, exit 134,
"different Team IDs"). So the start shows the signed binary runs, and
proves `disable-library-validation` only on a Mac that enforces library
validation; on CI the entitlement check is what holds that key, and a
real download on a Mac (R12) is what settles it. Why the runner differs
is not measured.

**If a download says "damaged"** (run B's piece 2 fixer): first run
`codesign --verify --deep --strict --verbose=2 /Applications/3dit.app` and
read what it says; if CI's signature step passed and the download still
says damaged, compare the DMG's sha256 with the artifact's; as the
tester's last resort, `xattr -dr com.apple.quarantine /Applications/3dit.app`.
`hardenedRuntime: false` is the remedy only for a crash at launch or a
silent recording, never for "damaged".

**The release, from a tag only.** A pushed `v*` tag runs the package job
(its tag check first: the tag must be `v` + `package.json`'s version,
`scripts/release-tag.mjs`, before `npm ci`) and then the `release` job:
`contents: write` on that job only, GitHub's own token, no stored secret,
`persist-credentials: false`; exactly one `.dmg` and one `.exe`; ONE
draft pre-release titled `3dit <version>` with `docs/TESTERS.md` as its
text (`--draft --prerelease --verify-tag`). It is safe to run again: a
draft for the tag is refreshed (files `--clobber`, title and text), a
published release is refused with nothing changed, and only gh's own
"release not found" leads to a create; any other failure to look stops
the job. **A manual run neither checks the tag nor releases**, even one
started on a tag. **Do not start a manual run on the tag's ref while the
tag's run is going**: the concurrency group is per ref, so it cancels the
tag's run (what is left is at most a draft, which a re-run refreshes).
Do not re-run the release job in the seconds around Publish: its refresh
passes `--draft`. **"Draft" is not private**: it keeps the release off the
public releases page and out of the update notice (`newestRelease` skips
drafts), but the tag run's installers are artifacts any signed-in GitHub
user can download from the run's page for 14 days. The job has never run
and no tag has been pushed. *(2026-12-10: no longer. The tag
`v0.1.0-beta.1` was pushed on the owner's word, on `e56fff9`, and the job
ran: run 48619559305, green on its second attempt, after GitHub gave the
`macos-15` test job no runner on the first and `gh run rerun --failed`
was run from the owner's Terminal; draft release job 149444296386. The
draft is titled "3dit 0.1.0-beta.1" and holds
`3dit-0.1.0-beta.1-mac-arm64.dmg`, 165,256,281 bytes, and
`3dit-0.1.0-beta.1-windows-x64.exe`, 158,997,816 bytes. These are a
second build of the same commit and NOT the bytes of the public pair
under "Off GitHub" below, so the draft's files never go on the storage
and the draft is never published: the public installers stay the pair
the owner installed.)* *(Later on 2026-12-08: the update notice
reads no release at all, and the draft is only the archive; a version
reaches testers through the owner's storage, "Off GitHub" below.)*

*(Its first four steps were done later on 2026-12-08, on your "yes go
ahead": v2 was uploaded as release `assets-v2` on `spyki-a/forge-assets`;
the session fetched it with no credentials, 54,609,954 bytes and the same
sha256; `BUILT_IN_MANIFEST`'s library record now names v2 and both sizes in
`docs/TESTERS.md` read 52 MB. `assets-v1` is still up: whether it comes down
is your choice.)*

**The order before the tag** (the session's): pack v2 uploaded as
`assets-v2` on `spyki-a/forge-assets` (the owner's yes) → an unauthenticated
fetch, its bytes and its sha checked → `BUILT_IN_MANIFEST`'s library
record moved to v2 → both "57 MB" in `docs/TESTERS.md` changed to 52 MB
(`tests/testersGuide.test.ts` fails until both are) → a manual run's
installers through the final check list, and the guide corrected → the
tag. The release reads `docs/TESTERS.md` at the tag. *(Later on
2026-12-08/09: done up to and including a manual run, at `4baaa71`, below,
whose installers are superseded; the check list needs a new build after
the nine fixes (approved 2026-12-09, being built); the installers for the
check list now come from the owner's storage.)*

**Off GitHub: the owner's storage, the publish script, release day
(2026-12-08/09).** The owner's words of 2026-12-08 (`docs/BETA.md`, the
top block of 2026-12-08/09) moved the release off GitHub: Cloudflare's
storage (R2) for the installers, and nothing of the owner's on GitHub that
the app needs (`528cbea..aeaff11`). The repository stays public for now.
- **The first real installer build** (before the move; superseded): the
  manual run 48201968067 at `4baaa71`, all green, installer
  (`windows-latest`) job 147964062837 and installer (`macos-15`) job
  147964062944; the Mac signature step passed on a real pack. Artifacts
  `forge-macos-15` 164,958,336 bytes and `forge-windows-latest`
  159,007,331 bytes (zipped, kept 14 days). Nobody installed them; that
  build still read GitHub for updates and packs. **No installer has been
  built since the move** (from `50cf8fb` or later). *(2026-12-09, later:
  built. Manual run 48343341163 at `e56fff9`, the commit that holds the nine
  fixes and is green on both runners; the Mac installer job was cancelled
  by GitHub for want of a runner on the first attempt and succeeded on
  `gh run rerun --failed`, job 148469312889; the Windows one is job
  148456216934. `3dit-0.1.0-beta.1-mac-arm64.dmg` 165,255,576 bytes,
  sha256 `deb0802cad74dfb30ccd4be5bf64dee0020d1b5f7cbaf0b12426ad207ec66fdd`;
  `3dit-0.1.0-beta.1-windows-x64.exe` 159,002,137 bytes, sha256
  `46fd45bda9e56df49982789d8bd918efcf0a12d1ac5fa8aa9429380de5a65c18`.
  Nobody has installed either.)* *(2026-12-10: the owner has, both, on
  the Mac and on Windows: "it landed on both win and mac downloaded and
  but ive tried". These two files are the public pair and stay it; the
  tag's run built the commit again with other bytes, above.)*
- **The storage**: the R2 bucket `3dit-downloads`, served at
  `https://downloads.3dit.meme` (custom domain connected 2026-12-08,
  minimum TLS 1.2), public read, no listing (the root and a missing object
  answer 404). Three kinds of address: the packs,
  `https://downloads.3dit.meme/packs/<release>/<file>` (`docs/ASSETS.md`);
  the update file, `https://downloads.3dit.meme/latest.json`; the
  installers, `https://downloads.3dit.meme/releases/<version>/<file>`, for
  0.1.0-beta.1 `3dit-0.1.0-beta.1-mac-arm64.dmg` and
  `3dit-0.1.0-beta.1-windows-x64.exe`. The packs and `latest.json` are up
  (read 2026-12-09, `docs/BETA.md`'s top block); no installer is.
  *(2026-12-09, later: both installers of 0.1.0-beta.1 are up. Each address
  answers 200 with the built file's length, and each file downloaded from
  its address has the built file's sha256. The `.exe` is served as
  `application/x-msdownload`; the `.dmg` carries NO Content-Type, because
  the script gives wrangler none for the installers: if a browser shows it
  as text instead of saving it, put a content type on that object. No
  browser download has been tried.)*
- **`scripts/publish-downloads.mjs <folder> [--dry-run]`**, by hand, from
  the owner's Terminal on the Mac only (the real puts refuse on Windows,
  where `npx` runs only through a shell; `--dry-run` works on both). In
  order, stopping at the first thing wrong: the folder holds exactly one
  `.dmg` and one `.exe` (anything else is left alone), each named as
  `electron-builder.yml`'s `artifactName` makes it for `package.json`'s
  version; neither empty nor over 314,572,800 bytes (wrangler 4.172.1's
  limit for one put); `latest.json`, `{"version":"<version>","page":"https://3dit.meme/download"}`
  (the bare version, `DOWNLOAD_PAGE` from `src/shared/update.ts`), checked
  with the app's own `readUpdateFile`; each file's bytes, sha256 and
  future address printed; with `--dry-run`, the three commands
  printed and nothing put; else `npx wrangler r2 object put
  3dit-downloads/releases/<version>/<name> --file <path> --remote` for the
  dmg, then the exe, then LAST `3dit-downloads/latest.json` with
  `--content-type application/json --cache-control 'public, max-age=60'`.
  A failed put stops it before `latest.json`, so the notice never names a
  version whose files are not up. It holds no key; wrangler's sign-in is
  the owner's. Never run for real; only its tests' `--dry-run`.
  *(2026-12-09, later: run for real for the first time, for 0.1.0-beta.1:
  `--dry-run` exit 0, then the real run from the owner's Terminal, the dmg,
  the exe, then `latest.json`, exit 0, "Done: 0.1.0-beta.1 is up".)*
- **Release day, as it now is**: (1) the owner's word, then the tag
  `v<version>` on `main`; CI builds both installers and makes the DRAFT
  (the archive). (2) The two artifacts downloaded (from the owner's
  Terminal with `gh run download`, or the run's page, signed in) and
  unpacked into ONE folder holding exactly `3dit-<version>-mac-arm64.dmg`
  and `3dit-<version>-windows-x64.exe`. (3) `node
  scripts/publish-downloads.mjs <folder> --dry-run` from the owner's
  Terminal: each file's bytes and sha256 and the three wrangler commands,
  `latest.json` last. (4) From beta.2 on: the download page links the new
  files first. (5) The real run (macOS only; wrangler signed in as the
  owner). (6) `curl -sI` both installer addresses (200, the right
  Content-Length) and `latest.json` (the new version). (7) On an installed
  older build: Check now shows the bar; Download opens
  `https://3dit.meme/download`. Why (4) comes before (5): the script puts
  `latest.json` straight after the installers, and Download opens the
  owner's hand-made page, which the script does not touch; if the page
  still links the old files when `latest.json` names the new version, a
  tester sees the bar and gets the old installer. beta.1 is exempt (no
  older app exists). Splitting the script (installers, then the notice
  once the page is updated) was declined by the build's fixer: "the
  session's design choice and touches the owner's website", a risk only
  from beta.2 on; this order, or a split later, is the owner's to decide.
  *(2026-12-09: these seven steps are release day from beta.2 on; beta.1
  goes the other way, the next bullet.)*
  *(2027-01-01: beta.2 went as beta.1 did: a manual run, its pair put up with no page linking to it and no
  `latest.json`, the owner's check of that pair on both computers, then the page, the script on the SAME folder, and
  the tag last. It is the better order: what is public is what was tried. Keep it for the next one.)*
- **beta.1's installers (2026-12-09, decided by the session, a design of
  the session's and not the owner's words)**: (1) the installers the owner
  checks come from a MANUAL CI run at the commit after the nine fixes
  (`docs/PRODUCT.md` §7, approved 2026-12-09, being built), with no tag.
  The session downloads its two artifacts from the owner's Terminal and
  puts them at `releases/0.1.0-beta.1/` with this script, dry run first,
  then for real; it also rewrites `latest.json`, which already names
  0.1.0-beta.1, so nothing changes for anyone. (2) The owner downloads
  them from the website (or the two addresses) and runs
  `docs/CHECKLIST.md`. (3) A fix means a new commit, a new manual run and
  the script again, which overwrites the same two addresses (the storage
  serves what is put; its objects were read as `cf-cache-status:
  DYNAMIC`), and the owner checks the affected steps again on the new
  download. (4) After a clean pass and on the owner's word, the tag
  `v0.1.0-beta.1` goes on the very commit that was checked. Its run builds
  its own pair and keeps it in the DRAFT, the archive; that pair is NOT
  put on the storage, so what testers download stays byte for byte what
  the owner checked, and the archive's two files are a second build of the
  same commit, not the same bytes. The script prints the public pair's
  sha256 when it runs; the session keeps that output. (5) From beta.2 on,
  release day is the seven steps above (tag first, then the script),
  unless the owner asks for this check-before-tag order again.
- **What a tester downloads, and from where**: the page
  `https://3dit.meme/download` (the owner's to make, in another chat; 404
  on 2026-12-09), which is to link the two files under
  `https://downloads.3dit.meme/releases/<version>/`. Not GitHub: the
  draft and the run's artifacts are the owner's archive.

**The pack scripts** (`docs/ASSETS.md` has the rest):
`scripts/stage-library.mjs` stages the library's tree with only
`PACK_FONTS`'s faces and their licences; `scripts/build-pack.mjs` refuses
a pack with an unlisted font, a font outside `fonts/`, a font without its
licence text, a licence text that is not the committed one byte for
byte, or a "font" by its first bytes under another name;
`scripts/build-stickers.mjs --pick <file>` builds only the categories its
list names and leaves every other pack folder untouched.

---

## Getting an installer

**From CI**, which is the supported route:

1. Run the workflow by hand (Actions → CI → Run workflow) or push a `v*`
   tag: the `installer` job runs only then, not on every push. It runs after
   the test matrix is green on both platforms (Windows and a Mac job, which
   since 2026-10-16 run on every push and install the AI helper's pack; the
   Mac job was `macos-14` until 2026-11-11, when GitHub's retirement of
   that image moved it to `macos-15`, `e06e1c3`) — an installer built
   from a red commit is a thing someone will install.
2. Open the run on GitHub → Artifacts → `forge-windows-latest`.
3. Unzip, run the `.exe`.
   *(2026-12-08: the Mac's is `forge-macos-15`, and the files are
   `3dit-0.1.0-beta.1-windows-x64.exe` and
   `3dit-0.1.0-beta.1-mac-arm64.dmg`; a pushed `v*` tag also makes a draft
   release, above.)* *(2026-12-09: this is how the owner gets them, signed
   in once the repository is private; testers get them only from
   `https://3dit.meme/download`, once the publish script has put them on
   the owner's storage, "Off GitHub" above.)*

2026-12-03, later: a `v*` tag or the manual run makes CI artifacts and
nothing else; **no GitHub release**. The update notice (`docs/BETA.md`
R11's third note) reads GitHub's **release list**, and the session's probe
that evening read it empty (`GET
https://api.github.com/repos/spyki-a/forge/releases?per_page=20`, 200, an
empty list). So a beta that should announce the next one needs a
published release whose tag is `v` + the version in `package.json`
(`v0.1.0-beta.2`, say): a pre-release counts, a draft does not, and its
own page must be `https://github.com/spyki-a/forge/releases/tag/<tag>`,
GitHub's usual address. The app's version must be below the release's
(it is `1.0.0` today, above any `0.x`: R7). And the repository must not be
renamed or moved without changing `RELEASES_ADDRESS` and
`RELEASE_PAGE_PREFIX` in `src/shared/update.ts`: the check refuses a
redirect, so a renamed repository reads as "Could not check for a new
version. Try again later." (`UPDATE_NOT_CHECKED`). (2026-12-03, later:
`docs/BETA.md` R9's note of that day: R9 must publish one.) *(2026-12-08: still true. GitHub
has no release and no `v*` tag exists; the release job built that day
makes a DRAFT from a tag, and publishing it is the owner's press. The
app's version is `0.1.0-beta.1` since R7, so a published
`v0.1.0-beta.2` would show the notice to a beta.1.)* *(Later on
2026-12-08, `528cbea`: none of this holds now. The notice reads
`https://downloads.3dit.meme/latest.json`, written by
`scripts/publish-downloads.mjs`; a GitHub release, published or not, and
a renamed repository change nothing for it. "Off GitHub" above.)*

**On the Surface itself**, if you want one without waiting — but read
`CLAUDE.md`'s "A fresh Windows checkout" first, because `npm ci` there exits 0,
reports no vulnerabilities, and is not finished:

```
npm ci
node node_modules/electron/install.js
npm run pack:win
```

The middle line is not optional and not one-time. On Windows, `npm ci` can
leave `node_modules/electron/dist` empty — npm 11's allow-scripts gate withholds
electron's postinstall, and its warning names `electron-winstaller` and
`esbuild` but never `electron`. It recurs on every `npm ci`. `install.js`
short-circuits when the binary is present, so running it always costs nothing.
CI does exactly this, and fails loudly if the binary still is not there.

2026-12-03: it happened on the Mac too. Electron went from 44.3.0 to 44.12.1
and sharp from 0.35.4 to 0.35.6 (`cbf64db`, exact versions; the two packages
in what ships that the `npm audit` of 2026-12-01 named, `docs/SECURITY.md`
§12), and `npm install` left Electron's binary out without a word; `node
node_modules/electron/install.js` put it back
(`node_modules/electron/dist/version` read 44.12.1). After pulling that
commit, on either machine, run it if `node_modules/electron/dist` is empty.

The installer lands in `dist/`.

---

## The first run on a clean machine

A machine that has never had a developer tool on it is a test you get **once**,
and it is the only place several things can fail. In order, and what each
answers:

1. **It starts at all.** Rules out a missing Visual C++ runtime, a broken asar
   unpack, and a wrong-architecture binary.
2. **No error dialog.** `assertBinaries()` runs at startup; if ffmpeg did not
   make it into the package, this is where it says so.
3. **The Library tile (on the Shelf) holds only the two Noto faces under
   Fonts and, from 0.1.0-beta.2, the app's own 138 props under Props, and opens
   the pack list by itself, and that is expected** for a
   CI-built installer — the asset library is gitignored and not in the
   package; only `assets/fonts`'s four tracked files (since `6bc8b07`,
   2026-10-29) and `assets/app_props` (since `16eaaf8`, 2026-12-24) are.
   What this step actually proves is that a near-empty catalog
   degrades rather than crashes. A full library needs the first-run asset
   download, which is unbuilt.
4. **Import a photo and export three seconds.** The whole media pipeline, in
   one go.
5. **Paste a YouTube link.** The first download fetches yt-dlp (~30MB) — this
   is where a missing runtime or a blocked network shows itself, and where the
   fetch's checksum verification either works or says why not.
6. **The AI helper says "Not installed", grey, not "failed".** With no Python
   anywhere the app must still be completely usable; anything else is a bug.
   Settings → AI helper (Python) reads **Not installed** with **Install the AI
   helper · 166 MB** (201 MB on Windows; the size comes from the offer, so it
   follows the pack) and the hosts it downloads from under it, and every
   Python control elsewhere says "needs the AI helper", a pointer back to that
   row. A packaged app never starts a Python from PATH, so no dialog appears.
7. **Press Install.** Its bar and its X are in EXPORT; then the row reads
   "Running · Python 3.14.8 · pack 2 · 636 MB" (685 MB on Windows), green.
   On Windows a missing Visual C++ runtime shows as "N of 9 helper features ·
   … needs Microsoft's Visual C++ runtime", with the link and **Check
   again**. `docs/CLIPS.md` §3a.9 is this run in full.
8. **Uninstall (Windows).** `%APPDATA%\Forge\python` (2026-12-08: `%APPDATA%\3dit\python`) is gone afterwards and
   `models` is kept; after an app update instead, the pack is still there
   (the `isUpdated` guard, unmeasured until this run).
