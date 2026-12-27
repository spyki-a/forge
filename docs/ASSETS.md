# Asset library — what we have and where it belongs

Catalogued from the existing `viral-director-studio` asset library. **1,803 entries.**

| Kind | Count | Format | Lands in |
|---|---|---|---|
| **Fonts** | 88 | ttf/otf/ttc | Captions + titles — Phase 2 |
| **Stickers** | 1,239 | OpenMoji SVG (CC BY-SA 4.0; this line said Noto until 2026-12-26), named by codepoint | Overlays — Phase 4/6 |
| **Transitions** | 412 | 7 SVG + 405 grayscale luma masks | Transitions — Phase 4 |
| **Titles** | 50 | OpenShot/Inkscape SVG, 1920×1080 | Title cards — Phase 2/4 |
| **SFX** | 8 | WAV, 120 ms – 1.1 s | Beat-synced audio — Phase 4 |
| **Props** | 6 | 3D-rendered PNG | Overlays — Phase 4/6 |

*(2026-12-24: the table counts the library, which is downloaded. Since UI
Round 1 the app also ships props of its own (78 then, 138 since 2026-12-26), which need no download: "The
app's own props (2026-12-24)" at the end of this file. Built for
0.1.0-beta.2, not released.)*

Not yet catalogued (no read access this session, but present in the same tree):
`kokoro/` 316 MB, `models/` 256 MB, `onnx/` 64 MB, plus `audio/`, `presets/`, `profiles/`,
`textures/`, `videos/`, `social_ctas/`, `sample_photos/`.

---

## How the catalog works

`scanAssets` in [`src/main/assets/scan.ts`](../src/main/assets/scan.ts) walks the assets root
at runtime and caches the result to `userData/asset-catalog.json`, invalidated when the root
or the catalog format changes. The walk takes about a second for ~1,800 files, which is too
long to repeat on every launch and fine to do once. *(Since 2026-12-24 it also
scans again when the app's own props moved, are fewer than the app ships, or are no longer on disk: "The kept
catalogue" below.)*

> An earlier version of this file described a build-time `scripts/scan-assets.mjs` producing
> a committed manifest. That script does not exist and the app does not work that way.

Entries store paths **relative to the assets root**, so "what assets exist" stays independent
of "where they are installed" — which is what lets a pack install under `userData` and a
development checkout use `assets/` with the same entries. *(Two kinds of file are the
exception and are listed by absolute path, because they are the app's and not under the
library's root: its two Noto faces when the root does not hold them, since 2026-10-29, and
its own props always, since 2026-12-24.)* Query helpers (`searchCatalog`,
`entriesOfKind`, `findEntry`) live in
[`src/shared/assets/catalog.ts`](../src/shared/assets/catalog.ts) and are pure, so the asset
browser is testable without touching disk.

**The root is scanned one level deep for packs.** `installPack` writes each pack to
`<root>/<pack.id>/`, so an installed library's fonts are at `<root>/library/fonts`, not
`<root>/fonts`. `dirsFor` unions the root itself with every non-dotted subdirectory that is
not already a kind-folder name. This was a real bug and the bad kind: the download succeeded,
the files were on disk, the receipt was written, and the Library said "Nothing here."
Unioning is also what makes categories work — two sticker packs both contain `stickers/`, and
the catalog is meant to be both.

---

## Fonts — 88, split two ways

**77 bundled, 11 system.** The system set — Arial, Impact, Futura, Georgia, Tahoma, Verdana,
Comic Sans MS, Courier New, Copperplate, Trebuchet MS — already exists on macOS and Windows.
Referencing them by family name instead of shipping the file saves several MB and means the
app isn't redistributing someone else's font for zero benefit. The catalog records
`source: 'system' | 'bundled'` so the renderer knows whether to emit an `@font-face` or just
a `font-family`.

Three fonts declare a restriction in their own filename and are tagged `restricted`:
`Dunker_PERSONAL_USE_ONLY`, `FirstEncounter_PERSONAL_USE_ONLY`, `Mooligat Demo`. Tagged, not
excluded — the flag is there so the UI can group or filter them however you decide.

Fonts are consumed twice, and both paths need the file:
- **Graphics layer** — `@font-face` in the Chromium compositor
- **ffmpeg burn-in** — ASS `fontsdir`, or `drawtext fontfile=`

### 2026-12-08: what a pack may carry — 47 faces, 43 left out (`docs/BETA.md` R6)

The 88 above (90 files in a development checkout's `assets/fonts` with the
app's two Noto faces) are what pack v1 ships. A pack now carries only the
faces on **`PACK_FONTS`** (`src/shared/assets/packFonts.ts`), each with its
licence text beside it: **47**, 46 under the SIL Open Font License 1.1 and
one under Apache 2.0 (Permanent Marker): the library's 45 freely licensed
faces and the app's two Noto faces. The builder (run B's first piece)
classified each from its own name table (id 13, the licence words; id 0,
the copyright line), and a critic re-derived the same 47 with a reader of
its own. The licence texts, 45, are
committed under `scripts/library-pack/licences/` (`OFL-<stem>.txt`,
`Apache-PermanentMarker.txt`), each opening with the face's own copyright
line; the OFL body is the committed Noto text's and the Apache text the one
in `node_modules/typescript`.

**The 43 left out** (all named in `tests/packFonts.test.ts`'s
`NOT_SHIPPABLE`):
- **System or proprietary**, ten families, eleven files: Arial Black,
  Arial Bold, Comic Sans MS Bold, Courier New Bold, Georgia Bold, Impact,
  Tahoma Bold, Trebuchet MS Bold Italic, Verdana Bold, `Copperplate.ttc`,
  `Futura.ttc`. The app draws the system ones by name, never from a file
  (Georgia and Courier New by the paper looks).
- **Name tables the builder could not classify**, nineteen (empty id 13
  and 14, or only an address): `Brew Today.otf`, `Brew Today HW.otf`,
  `Chalcker.ttf`, `Cinbrows.ttf`, `Copperplate.ttc`, `Emoria Brush.otf`,
  `Emoria Brush.ttf`, `Fruity Kiwi.otf`, `Futura.ttc`, `Kids Rainy.otf`,
  `Loop Line.otf`, `Salted Fries.otf`, `Snasm Lt.otf`, `Snasm Lt It.otf`,
  `Super Bouncer.ttf`, `Super Stamped.ttf`, `Taste Bread.otf`,
  `Taste Bread HD.otf`, `Blize.ttf`. Copperplate and Futura are in both
  lists; a critic read their id 0 as Linotype's and Neufville's "ALL
  RIGHTS RESERVED".
- **Personal-use, demo or commercial**, fifteen: `Anak Cakep` (.otf,
  .ttf), `Blade Knight` (Italic, Regular), `Dunker_PERSONAL_USE_ONLY`,
  `ERFNeot-Black`, `Faster Break`, `FirstEncounter_PERSONAL_USE_ONLY`,
  `Gridbox`, `Impact Label SWL` and its Reversed, `Matcha Mint` (.otf,
  .ttf), `Mooligat Demo`, `Robocode`. Faster Break and Blade Knight say so
  only inside their name tables.

No caption style, look, graphics style or paper look names a face left out
(`tests/packFonts.test.ts`, by membership). A project or saved look that
names one (a caption override in Faster Break, say) loses that face on a
machine with pack v2.

## Titles — 50 SVG templates, 49 with editable text

All 1920×1080, all carrying `<text>` nodes (1–2 slots each). This is the genuinely valuable
find: they aren't flat images, they're **templates**. Substitute the text content and render
in the graphics layer, and you get a designed title card driven by data — which is exactly
what the director needs to emit (`{"op": "title", "template": "title:gold-top", "text": "..."}`).

## Transitions — baseline and rich set

The 405 `extra` files are **720×576 grayscale JPEG luma masks**: pixel brightness determines
the order in which each pixel flips from A to B, so animating a threshold across the mask
produces the wipe.

Two tiers, deliberately:
- **Baseline — ffmpeg `xfade` built-ins.** ~21 transitions (fade, wipe, slide, circleopen,
  radial, pixelize, zoomin…), no asset files, works today. Listed in `BUILTIN_TRANSITIONS`.
- **Rich — the 405 luma masks.** Needs threshold animation. Cheap in the graphics layer
  (CSS `mask-image` or canvas compositing); fiddly in raw ffmpeg (`geq`/`maskedmerge`). Since
  the graphics layer is being built anyway for captions, that's where these belong.

Per `DIRECTOR.md` §11.1 the director picks a transition *by id* at a beat-grid *id* — so the
transition library is a menu, and both tiers are just entries in it.

## SFX — already supported

All eight are 120 ms – 1.1 s: whoosh, riser, impact, glitch, shutter, cyber scan, TV static,
808 boom. The standard viral vocabulary.

**These already work.** The audio-track mixing just added to the render plan positions clips
with `adelay` and mixes with `amix` — which is precisely how an SFX lands on a beat. Drop a
whoosh on the audio track at `beat_88` and it renders correctly today.

---

## Decided — the files are packs, fetched on first use

**This section's "open decision" is closed.** Option 2 was chosen and built:
`src/shared/assets/pack.ts`, `src/shared/assets/tar.ts` and
`src/main/assets/packs.ts`, with `tests/assetPacks.test.ts` covering them.
*(2026-12-08: the packs are fetched from the owner's own storage,
`https://downloads.3dit.meme/packs/…`, no longer from GitHub; "2026-12-08/09:
where the files live now", below.)*

Two things the original three options did not anticipate:

**It is not one download.** The same machinery carries the sticker library
(`docs/STICKERS.md`), and sheet ⑨ asks for categories — so categories are the
unit. Someone editing Telugu content takes a ~14MB pack and never fetches
SpongeBob. The asset library is pack #1; sticker categories are packs #2
onwards.

**Packs install under `userData`, not beside the app.** The install directory is
inside the bundle on macOS and under `%LOCALAPPDATA%\Programs` on Windows, so
writing there means an app update silently deletes everything downloaded.
`assetsRoot()` prefers the pack root when anything is installed, falls back to
whatever shipped, and `FORGE_ASSETS_DIR` still overrides both.

Archives are `.tar.gz` rather than `.zip` because Node gunzips natively and tar
parses in pure TypeScript — so installing a pack needs no native dependency, no
bundled binary and no `tar` on PATH. Every one of those is a thing that can be
missing on a machine nobody can see.

### Where it is in the UI

In the **Library** panel, and it opens **by itself when the library is empty** —
empty meaning nothing but the app's own two Noto faces and, since 2026-12-24,
its own props (`libraryIsEmpty`, `src/shared/assets/catalog.ts`, since
`9a0f232`, 2026-10-29: every catalogue lists them, so counting them no library
would ever be empty),
which in a packaged build is every first launch, because `assets/` is gitignored
but for `assets/fonts`'s four tracked files (Noto Sans Devanagari and Noto Sans
Telugu with their OFL texts, `6bc8b07`, `docs/CLIPS.md` §6.20) and the 78
pictures of `assets/app_props` (`16eaaf8`), and an installer
ships no other assets (`docs/PACKAGING.md`). "Nothing here." is the screen
most people will meet first (from 0.1.0-beta.2 the empty Stickers drawer says
"Emoji come with the asset library." instead, Round 8 of the fine-tuning), and putting the packs behind a control they would
have to go looking for makes that dead end look like the product. There is also
a package button in the panel's header for everyone else.

It auto-opens **once**, then the button owns it. Deriving it from "is the library
empty" instead meant the list vanished the moment an install finished, taking the
Remove button and every other pack with it.

| piece | file |
|---|---|
| what each button says | `packButton()` in `src/shared/assets/pack.ts` — pure, and tested |
| the panel | `src/renderer/src/components/PackList.tsx` |
| the state | `src/renderer/src/packs.ts` |
| IPC | `assets:packs`, `assets:installPack`, `assets:cancelPack`, `assets:removePack`, and `assets:packProgress` events |

Three things that are less obvious than they look:

**The renderer passes an id, never a URL.** The URL, checksum and size all come
from the manifest main already holds. A renderer that could pass a URL here
would be a renderer that could make the app download and unpack anything at all.

**Installing rescans the catalog in main, forcibly.** The on-disk catalog cache
is keyed by the root it scanned, and installing a SECOND pack does not change
that root — so an unforced load comes back with a catalog that predates the
download.

**A cancel is not a failure.** `installPack` rejects with `CancelledError` either
way, so the renderer records the ids it cancelled rather than matching on the
message — otherwise `"Cancelled"` becomes a load-bearing string across the IPC
boundary. It then re-reads the list rather than guessing: a cancelled install
leaves whatever was there before, which may be an older version or nothing.

### Building and publishing a pack

```bash
node scripts/build-pack.mjs assets dist/library.tar.gz
```

*(2026-12-08, `cbd600e`: build-pack now refuses the raw `assets/`; stage
it first with `scripts/stage-library.mjs`, below.)*

Measured on the real library: **1,818 files, 77 MB unpacked, 57 MB compressed,
2.6 seconds.**

The script does three things `tar czf` does not, each for a reason this project
has already paid for:

**It refuses what the installer would refuse**, using the same `safeMemberPath`,
imported from the app rather than reimplemented. A second copy of that rule
drifts, and what it drifts into is a pack that builds green and then refuses to
install after a 57 MB download. Confirmed against the exact filenames
`docs/STICKERS.md` records — `India vs Pakistan … | Full Clash.svg` and
`what?.svg` are both rejected before a byte is written.

**It reads its own output back** — gunzips it, parses it with the app's own
`readTar`, and compares every member byte for byte against the file on disk,
before printing a checksum anybody might publish.

**It is deterministic.** Sorted names, zeroed mtimes and ownership, normalised
modes. Two builds of the same directory produce the same sha256 (verified), so a
changed checksum means changed content rather than a changed clock. Names over
100 bytes use a GNU long-name record, which both `readTar` and bsdtar read.

### Packs are published from a separate, PUBLIC repo

`spyki-a/forge-assets`, not the source repo. *(2026-12-08: no longer;
the packs are on the owner's own storage, "2026-12-08/09: where the files
live now" below. The rule that follows, an address anyone can fetch with
no credentials and fetched before the checksum is written, still holds.)*

The app fetches a pack with a plain `fetch` and no credentials, and it has to
stay that way: a token that reaches your own assets is a token in every user's
app bundle. **GitHub answers an unauthenticated request for a private repo's
release asset with a flat 404** — not a 403 — so a pack published from a private
repo can never be installed by anyone, and the failure looks exactly like a
missing file.

This was found by fetching the published URL before writing the checksum, which
is the entire reason that order exists. `curl` on the release asset returned
`Not Found`, 9 bytes.

Then, in order:

1. Build the archive, and keep the `sha256` and `bytes` it prints.
2. Cut the release on the **public assets repo** and upload the `.tar.gz`.
3. **Fetch the published URL with no credentials and check the checksum
   matches.** This is a step, not a formality — it is what caught the private
   repo.
4. **Only then** paste `sha256` and `bytes` into `BUILT_IN_MANIFEST`.

Step 4 must come last. Filling in the checksum is what makes `isPublished()`
true, and that is what puts a live button in front of a user — so doing it
earlier ships a download that 404s.

### 2026-12-08: the library pack, v1 against v2

**v1 is what the app installs today.** `BUILT_IN_MANIFEST`
(`src/shared/assets/pack.ts`) names it: id `library`, "Asset library",
version 1, `…/forge-assets/releases/download/assets-v1/library.tar.gz`,
sha256 `d6daf449b1e4f014bc7f0a5f89d3c137bfef0b0ec5da3195f23295e2ba3cf985`,
59,684,563 bytes, summary "88 fonts, 412 transitions, 1,239 emoji, 50
titles, 23 sounds". It is public on `spyki-a/forge-assets` and holds the
43 faces left out above.

*(Done later on 2026-12-08, on your "yes go ahead": v2 was uploaded as
release `assets-v2` on `spyki-a/forge-assets`; the session fetched it with
no credentials, 54,609,954 bytes and the same sha256; `BUILT_IN_MANIFEST`'s
library record now names v2 and both sizes in `docs/TESTERS.md` read 52 MB.
`assets-v1` is still up: whether it comes down is your choice.)*

**v2 is built on the development Mac only, and NOT uploaded**:
`dist/assets-v2/library.tar.gz`, 54,609,954 bytes, sha256
`63a1055f70a44bcfaf0b59f93f863a9f0350d33dcabe5619e36d7438ef0251d0`,
summary "47 fonts, 412 transitions, 1,239 emoji, 50 titles, 23 sounds";
1,822 members (the builder's count). `fonts/` holds the 47 faces and 45
licence texts; the builder found its 1,730 other members byte for byte
v1's; `sfxx/cinematic` is left out (its credits are not settled). The
fixer rebuilt it from a fresh stage to the same sha with:

```bash
node scripts/stage-library.mjs assets dist/library-v2
node scripts/build-pack.mjs dist/library-v2 dist/assets-v2/library.tar.gz
```

`stage-library.mjs` copies only `PACK_FONTS`'s faces and their licences
into `fonts/`, and `color`, `transitions`, `titles`, `props_3d` and `sfxx`
as v1 has them; it refuses a listed face missing from the source and an
output folder inside the source, and empties only a folder it staged.
`build-pack.mjs` now also refuses, before writing, a font not on the list,
a font not directly in `fonts/`, a font without its licence text, a
licence text that is not the committed one byte for byte, and a member
whose first bytes are a font's whatever its extension; a sticker or sound
pack has no font and is unaffected. The raw `assets/` of the development
Mac is refused with 88 problems (the builder's reading, again the
fixer's).

**The order** (the session's): upload v2 as `assets-v2` (a new tag, so v1
stays fetchable for older builds; the owner's yes first); fetch it with no
credentials and check the bytes and the sha (this file's rule above);
only then move the library record to version 2, that url, sha and size,
and that summary; change both "57 MB" in `docs/TESTERS.md` to 52 MB
(`tests/testersGuide.test.ts` fails until both are); then the owner
decides whether `assets-v1` comes down.

**The stickers.** `scripts/build-stickers.mjs <vault> dist/stickers --pick
<list>` builds only the clip-sticker categories a pick list names (one
`<category folder>/<vault file name>` a line, `src/shared/assets/pickList.ts`)
and leaves every other pack folder, `sfx-meme-sounds` included, untouched;
`--dry-run` prints the selection and writes nothing; no list builds every
clip. The owner's pick ("some 2, 3 hundred", their words of 2026-12-01)
does not exist yet; nothing has been re-archived. That the pick is of clip
stickers is the session's reading of their words; a pick of the emoji
(`color/svg`) is not built.

**Not examined**: licences beyond fonts (the 1,239 emoji SVGs (OpenMoji, read later), the 50
titles, the 412 transitions ship in v2 as in v1, without licence texts);
the titles' SVGs name "DejaVu Sans", which no pack ships; a listed face is
checked by name, not by a hash of its bytes.

**What remains before any of it can be used:** the packs have to be built and
published. `BUILT_IN_MANIFEST` carries the library entry with an empty
`sha256`, and `isPublished()` hides any pack in that state — so the UI offers
nothing rather than offering a download that 404s. **Until then the panel shows
its packs greyed, with one line under the list saying none have been released
yet.** *(2026-12-08: no longer true of the library: v1 is published and
named with its sha256 and size, above; v2 is not uploaded. Later the same day v2 was uploaded and is what the listing names.)* Said once, under the list, rather than on each disabled button: every
pack being unreleased is a fact about the project, not about the packs, and a
person reading four greyed buttons with no explanation reasonably concludes the
feature is broken. Filling in the checksum and cutting the release is what turns
it on.

### 2026-12-08/09: where the files live now

**The owner's storage.** On 2026-12-08 the owner decided the app needs
nothing of theirs on GitHub ("i dont want to add the git link my site
everything in the cloudflare becauuse after it ill keep the repo private
only in the website stays public"; `docs/BETA.md`, the top block of
2026-12-08/09). The twelve packs live in the owner's R2 bucket
`3dit-downloads`, served at `https://downloads.3dit.meme`, public read, no
listing. Their addresses (`BUILT_IN_MANIFEST`, `d41a826`):
`https://downloads.3dit.meme/packs/assets-v2/library.tar.gz` for the
library and `https://downloads.3dit.meme/packs/stickers-v1/<file>` for the
eleven others, each under the release it was cut as and with the same
file name it had on GitHub. No id, version, sha256 or size changed.

**v2 is uploaded and verified.** On the owner's "yes go ahead" of
2026-12-08, v2 went up as release `assets-v2` on `spyki-a/forge-assets`,
was fetched with no credentials (54,609,954 bytes, the same sha256), and
the manifest moved to it in `4baaa71`. The same day the session put the
twelve packs, the same files, on the storage from the owner's Terminal
(`npx wrangler r2 object put 3dit-downloads/<path> --file <f>
--content-type … --remote`, wrangler 4.172.1, the owner's own sign-in),
and downloaded each back: size and sha256 equal to the manifest's. On
2026-12-09, at the code's final addresses, with `curl -sI`, no `-L` and
no credentials: all twelve 200 directly, Content-Length equal to the
manifest's bytes, no Location header; the smallest,
`stickers-spongebob-cutaways.tar.gz` (438,123 bytes), fetched whole, its
sha256 equal to the manifest's
(`4cccd0923960fce996e6395983b2c6dc2755f1c7494abbaff25c8bc84b3e9c32`).
`https://downloads.3dit.meme/packs/assets-v2/manifest.json`, where the
refresh button looks, answered 404 with no redirect: nothing is published
there, so the built-in list stands. *(2026-12-16: the refresh button no
longer looks there. Since `2e72e1b` it reads only the release file,
`https://downloads.3dit.meme/packs/released.json`, which can release a
held pack and nothing else: "Holding and releasing packs (2026-12-16)"
below.)* A pack's Get from the storage has not
been pressed in an app.

**Why "answers 200 itself" matters now.** Since `d41a826` the app refuses
a redirect for a pack and for the pack list (since 2026-12-16,
`2e72e1b`, for the release file instead) (`PACK_REQUEST`,
`src/main/assets/packs.ts`), sends no credentials, reads no further than
the manifest's `bytes`, and refuses an answer with no body; the sha256
still decides what is unpacked. A redirect rule on the storage would make
every Get fail with the no-answer sentence. *(2026-12-19: from
0.1.0-beta.2, Round 8, it fails with "<name> could not be downloaded.
Check the internet connection, then try again.")* GitHub needed the opposite: it
answers a release asset with a redirect.

**`spyki-a/forge-assets`.** `assets-v1` is still public there and holds
the faces the project may not hand on; whether it comes down is the
owner's choice. A build before `d41a826` still fetches its packs from
there, so the repository stays up until the owner's own older installs
are replaced by a build at or after `aeaff11` (no tester holds one: GitHub
has no published release).

**A later pack version.** The storage serves whatever is put under a key,
and an installed app offers an update by version alone: `packState`
(`src/shared/assets/pack.ts`) compares the version in the pack's receipt
(`userData/assets/.packs/<id>.json`, keyed by id, holding no address)
with the manifest's `version`, and says `stale` (Update) only when the
installed one is lower. So a new version needs a new file name or folder
(`packs/assets-v3/…`, as `assets-v2` took a new tag), so that the old key
keeps answering the bytes and sha256 that older builds hold; a new
version number and that address, sha256 and size in `BUILT_IN_MANIFEST`,
which means a new build (since 2026-12-16, `2e72e1b`, the refresh reads no
pack list and an install takes these from the built-in list alone; before,
a `manifest.json` beside the library's archive could be merged); and the same order as above, the upload fetched back with no
credentials before the checksum is written. Moving a pack's address alone
changes nothing for an installed copy: a library installed from GitHub
still reads as installed (`tests/assetPackFetch.test.ts`, with receipts as
they were written before 2026-12-08). `tests/assetPackAddresses.test.ts` holds the twelve
records' addresses, so it changes with `BUILT_IN_MANIFEST`. The
`--content-type` each pack was put with was not recorded in this
repository, so an upload cannot be repeated from this note exactly; read
an existing pack's Content-Type with `curl -sI` before putting the next.

The original three options, for the record:

## Open decision — where the files live

*(2026-12-08: closed long ago as option 2, above; what remains open about
the library is the v2 upload and whether v1 comes down, above. Later on
2026-12-08: v2 is uploaded, and the files live on the owner's storage,
downloads.3dit.meme, "2026-12-08/09: where the files live now" above;
whether `assets-v1` comes down is still the owner's.)*

The six catalogued directories total ~75 MB (transitions 46 MB, fonts 21 MB, stickers 8 MB).
Three options, none chosen yet:

1. **Commit into `assets/`** — simplest, but 75 MB of binaries in git history is heavy for an
   open-source repo. Git LFS mitigates it.
2. **Ship as a separate download** — small repo and installer, fetched on first run alongside
   the models. Consistent with the model strategy in `STACK.md` §8.
3. **Reference in place via config** — zero copying now, fine for development, not shippable.

Option 2 fits the existing plan best: the app already has to fetch ~600 MB of models on first
run, so an assets bundle rides along with the same download, progress and integrity
machinery. Nothing here is blocked in the meantime — the catalog's relative paths mean the
decision can be made later without rework.

## Holding and releasing packs (2026-12-16)

On the owner's words of 2026-12-16 (`docs/BETA.md`, the top block of
2026-12-11/16), from 0.1.0-beta.2 on the ten sticker packs and Meme sound
effects stay in the pack list with a greyed button reading **Coming
soon**, and main refuses to install them (`2e72e1b`). *(2026-12-19: since Round 8
of the fine-tuning, `3b8b1b6`, for 0.1.0-beta.2 and not released, the held
packs that are not installed share ONE row, "10 sticker packs and 1 sound
pack", with their names under it and one Coming soon; an installed held
pack keeps a row of its own, and its Remove asks first.)* The asset library is
never held. The held ids are `HELD_PACK_IDS` in
`src/shared/assets/pack.ts`, derived from `BUILT_IN_MANIFEST`. A pack
already installed keeps Remove, with the line "Installed. Once removed, it
cannot be downloaded again until it is released.", and is never offered
Update.

**To release them (no new app version):**

1. A file `released.json` holding exactly `{ "released": [ ...the ids to
   release... ] }`, the ids as in `BUILT_IN_MANIFEST`. All eleven:

   ```json
   { "released": [
     "sfx-meme-sounds",
     "stickers-epic-fails-accidents",
     "stickers-global-editing-memes",
     "stickers-global-memes-and-streamers-2025-2026",
     "stickers-hindi-meme-punchlines",
     "stickers-indian-media-and-tv-debates",
     "stickers-indian-standup-and-reality-tv",
     "stickers-middle-eastern-and-global-culture",
     "stickers-spongebob-cutaways",
     "stickers-tech-and-business-titans",
     "stickers-telugu-memes-and-punchlines"
   ] }
   ```

   A partial release is the same file with fewer ids. An unknown id, or
   `library`, is ignored without notice.
2. It goes to the bucket `3dit-downloads` as the object
   `packs/released.json`, served at
   `https://downloads.3dit.meme/packs/released.json`. The session can put
   it there on the owner's word (it is the owner's Cloudflare; nothing is
   there today: the address answered 404 on 2026-12-16).
   `scripts/publish-downloads.mjs` does not upload this file today.
3. In a copy of the next version, a person then sees **Get** on those
   rows after pressing the list's Refresh, or after opening the list with
   the Library's package button, or after an install finishes. The list
   that opens by itself on an empty library shows Coming soon until one
   of those presses. After a restart the app holds them again until the
   next such press (the answer is kept in memory only).
4. **To hold them again**: delete the object. The packs are held again at
   the next read.
5. **0.1.0-beta.1 is not affected either way**: its copies never read this
   file and already offer Get on all twelve packs.

The read: no redirect, no credentials, one 10 s limit that covers the
body, a 64 KiB cap in bytes; over the cap, not JSON or another shape
releases nothing; a 404 releases nothing; a request that throws keeps the
last answer (`src/main/assets/packs.ts`). No real release has been tried:
no file was ever put at the address, and whether Cloudflare's edge keeps
an old answer for a while after the file is put or deleted was not
measured.

## The app's own props (2026-12-24)

UI Round 1, Build 5 (`16eaaf8`), built for 0.1.0-beta.2, not released. Until
then the only props were the library's six, so the Props drawer was empty
until the library was downloaded. The app now ships 138 of its own (78 in
Build 5, sixty more on 2026-12-26), and the
drawer and Place props (`docs/AUTOMATION.md` §2) work with nothing downloaded.

**What ships.** `assets/app_props`: 138 PNG files, each 768 by 768, 256 colours
with transparency, 8,743,446 bytes together. `/assets/*` stays ignored by git;
three lines of `.gitignore` let this folder's PNG files through and nothing
else in it (`!/assets/app_props/`, `/assets/app_props/*`,
`!/assets/app_props/*.png`). `docs/PACKAGING.md` has how they reach the
installer.

**How they were made.** By the session, in Blender, every one from plain
shapes. No third-party model, texture or picture is in them. The digits and
letters on some are drawn with Poppins Black, one of the library's fonts under
the Open Font License. No company's logo is among them, on purpose: a logo is
its company's mark. The product names are trigger words instead, so "chatgpt",
"claude" or "gemini" brings the robot. The sixty of 2026-12-26 were chosen from
what 200 typed lines asked for and did not find (food, clothes, a home, animals,
weather, a family, travel, sport), and each was named by a helper that saw it
small and without its name before it was kept. A new picture is rendered at 1024,
made 768 and saved by sharp as `{ palette: true, effort: 10, compressionLevel: 9 }`,
which gives the first 78 back byte for byte.

**The list only grows.** `APP_PROP_FILES` in `src/shared/assets/catalog.ts`
holds the 138 names. A project holds a prop by its absolute path, so a name
that has shipped is never removed or renamed: it would be offline in every
project that used it. `tests/appProps.test.ts` holds every shipped name.
`APP_PROP_GROUPS` beside it puts each name in exactly one of the drawer's
thirteen groups: Hype 9, Reactions 12, Money 10, Ideas 8, Tech 23, Creator 18,
Celebrations 6, Food 10, Style 8, Home and shop 9, Nature 9, Life 8, Travel
and sport 8. A prop that is not the app's own comes last, under **More**
(`groupedProps`). While something is typed in the search there is one grid and
no heading. All of the app's own are drawn at once and in that order
(`firstPageOf`, `components/Library.tsx`): the drawer drew 120 tiles at first,
cut from the catalogue's order, so with 138 the first groups had holes until the
foot was reached.

**Each brings a sound** (2026-12-27). The owner asked for it ("just like how the
stickers hold the music in our library"), found the first ones, made by code,
"not accurate", and approved these after hearing each on its prop: 51 cut from
real recordings of BigSoundBank (Joseph Sardin, CC0 1.0), which the owner
downloaded, and the Library's own swoosh for the rocket. They are in
`assets/app_sounds`, 52 mono WAV files, with `SOURCES.txt` naming each one's recording;
`src/shared/assets/propSounds.ts` says which prop has which. That site asks
scripts and AI assistants not to fetch its sounds: a person presses Download.

To add one: the PNG in `assets/app_props`, its name in `APP_PROP_FILES`, its
sound in `propSounds.ts`, a group in `APP_PROP_GROUPS`, its words in `PROP_TAGS`
(`src/shared/automation/keywords.ts`), and a `git add`. The tests fail on any
of these left out.

One thing no test can say: whether the picture is still known with a strip
across its middle, as one of the posters' designs lays it. Look at a poster of it
the app has exported, at full size, and only then add its name to
`KNOWN_BY_ITS_ENDS` (`src/shared/posters/pictures.ts`). Left out, it only never
gets that design by itself.

**How the scan lists them** (`src/main/assets/scan.ts`):

- First among the props, before the library's, whatever root is scanned.
- By absolute path, from `appPropsDir()`: `resources/assets/app_props` in an
  installed app, the checkout's `assets/app_props` in development.
  `app_props` is not one of `KIND_DIRS`, so no ordinary walk lists it a second
  time. A picture that is not on disk is not listed.
- A library picture that shows the same name is hidden: the pack's
  `fire_3d.png` reads "fire", as the app's `fire.png` does. It is compared
  with what was found on disk, so a copy of the app that lacks one still shows
  the pack's. Of the library's six that hides brain, coin, fire, rocket and
  target, and leaves the holographic badge, under More.
- The group's name, in small letters, is a search tag: typing "tech" finds the
  Tech props.

**The kept catalogue.** `CATALOG_VERSION` is 4. `loadCatalog` uses the
catalogue kept in userData only when all of these hold (`stillTrue`,
`propsStillThere`); otherwise it scans again:

- it is of this format and of the same root;
- the app's props are still in the folder it lists them from (`appFilesFrom`),
  so an app that moved is scanned again;
- it lists at least as many of the app's props as `APP_PROP_FILES` has, so a
  new picture needs no new format number;
- each of the app's props it lists is still a file.

This is asked once a start. Files that go while the app runs need the
Library's Rescan.

**Telling the app's file from a person's.** By the folder: `isAppProp` is true
for a prop straight inside a folder named `app_props`, with either separator.
`appPropFile` gives the name from the app's own list for such a path, and
nothing for any other. The string it returns is the list's, never one from a
project file.

**Paths in the page.** `assetPath` (`src/shared/assetPath.ts`) joins a root and
a catalogue path. A path that is already local and absolute now comes back
unchanged (`isLocalAbsolutePath`), or the app's props would be looked for
under the library's root. `src/shared/localPath.ts` must import nothing. When
it still took one sentence from `errorText.ts`, this new use closed a ring of
five files that import each other, and the window came up blank with every
test green. `tests/importRings.test.ts` holds it.

**A library that is empty.** `libraryIsEmpty` counts neither the two faces nor
these props, so a fresh install still reads as empty and the pack list still
opens by itself. In the Props drawer that list stands under the pictures. A
Props drawer with no picture at all can now only be a damaged copy of the app,
and says so: "The props that come with 3dit are missing from this copy.
Install 3dit again to bring them back." (`PROPS_MISSING`).

**A project on another computer.** On open, one of the app's props is looked
for in this order (`candidatePaths`, `src/shared/project/relink.ts`):

1. its own saved path;
2. beside the project, when it was saved with a relative path;
3. the same place in this computer's app folders (`appFolderRebased`);
4. `appPropsDir()` of this copy, by the name from the app's own list.

It is never looked for by name in the folders of the person's media: a prop is
called `heart.png` or `camera.png`, and theirs would be drawn as the prop. The
fourth step is what lets a project move between an installed app and a
development checkout. The other way round, a person's own missing file is no
longer looked for by name in the app's folders (`searchFoldersOf`,
`src/main/assets/libraryMark.ts`): their missing `heart.png` was answered with
the app's heart, and the next Save wrote that over their path.

**Known and left.**

- The Relink button's folder search (`matchByName`) still matches a prop by
  name, in a folder the person chose.
- A person's own missing file that was in a folder they had named `app_props`,
  under one of the 138 names, is answered with the app's picture.
- A prop from a later version of the app, whose name this copy's list does not
  have, is looked for by name like any Library file, in the folders of the
  person's media too.
- A recovered autosave does not look for moved files, of any kind.

**Checked.** `tests/appProps.test.ts`, `tests/integration/appProps.int.test.ts`,
`tests/projectOpenPaths.test.ts`, `tests/relink.test.ts`, and the built app in
real Electron on the Mac with an empty library: 78 props listed, all from the
app's own folder, and the pictures in view loaded. **Not tried**: the installed
app, Windows by hand, and carrying a project between an installed app and a
checkout by hand.
