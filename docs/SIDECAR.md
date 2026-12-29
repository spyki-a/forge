# The Python sidecar

Every local AI capability runs in a separate Python process that Electron supervises — on
screen, "the AI helper". This is the gate for all of Phase 2 onward.

What it can answer is `capabilities/__init__.py`'s `OPTIONAL`, one row per module, each
degrading on its own: speech to text (`asr.transcribe`, and since 2026-10-16 `asr.model`, the
speech model's status and its press; since 2026-11-20 both take one of three models; below),
beats (`audio.beats`; since 2026-12-29 the beats, bars and hits are the helper's own reading, `beat.py`, on
numpy and scipy, and librosa finds the onsets and the parts only: `docs/EFFECTS.md` §89), parallax layers (`depth.layers`), the Director's photo measures
(`vision.measure`), stems (`audio.stems`), the local voice (`voice.speak`, `voice.voices`), and
since 2026-10-13 step 1's two: **the face finder** (`vision.faces`, `vision.facesModel`; below)
and **the subject finder** (`vision.salient`, `vision.salientModel`; below), and since
2026-12-25 **the voice splitter** (`audio.split`, `audio.splitModel`; below). Beside them,
always there: `system.hello`,
`system.ping`, `system.sleep` and, since 2026-10-14, `system.selftest` (Setup, below). The
installed pack's `expects`, what its check and the Settings row count as "N of 9 helper
features", is asr's two, beats, depth, measure and the face and subject finders' four
(`src/shared/sidecar/packManifest.ts`); stems and the voice are in no pack.

## Why stdio JSON-RPC, not a local HTTP server

The obvious design is a small FastAPI server on localhost. Reasons it isn't:

- **No macOS firewall prompt.** Binding a listening socket makes the OS ask the user to
  allow incoming connections. In a video editor that reads as spyware.
- No port allocation, so no conflicts with whatever else the user runs.
- No CORS, no auth, no listening socket to secure.
- The child dies with the parent automatically.

Framing is one JSON object per line. **That only holds because large payloads never go
through the pipe** — audio, video and model output travel as file paths on disk. Keep it
that way; piping megabytes through stdio stalls the event loop on both sides.

## Properties the design guarantees

**A missing capability degrades one feature, never the process.** `system.hello` returns
`capabilities` *and* `degraded: {method: reason}`, so the UI can say "transcription
unavailable: faster-whisper is not installed" instead of a feature silently vanishing.
A module that fails marks *every* method it would have registered (`OPTIONAL` lists them as a
tuple per module): with one name per module, `voice.voices` answered "unknown method" on every
machine without kokoro. `tests/integration/sidecar.int.test.ts` holds each of
`OPTIONAL_METHODS` (`src/shared/sidecar/protocol.ts`) to "a capability or degraded", and every
method the helper answers for to that list; `tests/sidecar/test_media.py` holds each module's
tuple to the `server.register` calls in its own source, so a tuple that leaves out a method its
module registers fails a test even on a bare interpreter, where no module loads.

Changed 2026-12-01 (BETA.md R2 item 5): when a call reaches a method that is
degraded, or the helper is missing, stopped or cannot start, the person sees
one of `src/shared/errorText.ts`'s sentences, never the raw error; a
"<method> unavailable: <why>" is `PLAIN_HELPER_PART_MISSING`.

**Shared media code lives in `forge_sidecar/media.py`**: the upright probe, one-frame and
streamed decodes, the model and cache folders, and pinned downloads (`docs/CLIPS.md` §3.6,
`EFFECTS.md` §49–§50). It imports only the standard library at module level, so the helper
still starts on a bare interpreter; its tests are `tests/sidecar/test_media.py`, run by
`tests/integration/sidecarMedia.int.test.ts` — the decodes among them read as bytes, with no
numpy, so CI's bare interpreter runs them against the 2018 ffmpeg. A capability sent a size by
main checks it with `media.require_upright` and refuses a file whose upright size disagrees.

Both the import and the registration are guarded — a module can import cleanly and still
fail at register time when its heavy dependency is missing. Getting that wrong took the
whole sidecar down; the integration suite caught it.

**Cancellation is cooperative.** Handlers call `context.raise_if_cancelled()` inside their
loops. Killing a thread mid-work would leave models and file handles undefined, so a handler
that never checks simply cannot be interrupted — that is a deliberate trade.

**Requests run on their own threads** so a long transcription doesn't block the read loop;
cancel notifications must still arrive while work is in flight.

**In-flight work drains on EOF.** Handler threads are daemons, so returning immediately when
stdin closes destroys them mid-request and the client never sees a response. Fast handlers
hide this completely — `ping` always worked; transcription never did.

**The client treats the process as disposable.** It restarts on unexpected exit with
exponential backoff, fails all pending requests with a clear error, and gives up after a
limit. Nothing in the editor may depend on the sidecar being alive.

Changed 2026-12-01 (BETA.md R1 / R2 item 5): without the helper, Direct (at
the recipe's own tempo), Grid split and Strip flashes (at their even pace)
still build and say why; Beat sync and
One photo build nothing and say what to do; a failed call's text reaches the
screen only through `plainError` ("(code 9009)" is `PLAIN_HELPER_NO_START`).

## Environment findings

- **Python 3.14 is fine.** `numpy`, `onnxruntime`, `ctranslate2` and `av` all publish cp314
  arm64 wheels; `faster-whisper` is pure Python. Every package of the base pack has a binary
  wheel for cp314 on both platforms (`docs/CLIPS.md` §3a.1). `soundfile` is not sdist-only:
  0.14.0 (2026-06-06) ships `py2.py3-none` wheels for both, and librosa 1.0.0 requires it.
  **Decoding is not one ffmpeg**: beats decodes with the app's bundled ffmpeg
  (`beats.py:59-64`), but asr decodes with **PyAV** (faster-whisper's `audio.py` calls
  `av.open`), a third FFmpeg in the app (§3a.1's licences). (This said "only soundfile is
  sdist-only" and "audio decoding goes through the ffmpeg the app already bundles" until
  2026-10-16; `sidecar/requirements.txt`'s header still does.)
- **Disable Hugging Face's Xet backend.** `hf-xet` fetches from `cas-server.xethub.hf.co`,
  a separate CDN host that restricted networks and corporate proxies block. The client sets
  `HF_HUB_DISABLE_XET=1`; the plain HTTP path is slower. **Since pack 2 (2026-10-16) hf-xet is
  not in the installed pack at all**: depth's and the speech model's downloads both passed
  without it (`docs/CLIPS.md` §3a.8 row 35), so the lock leaves it out, and `pip check` in the
  pack names huggingface-hub's want of it beside mediapipe's two. The dev venv still has it.
- **But the plain path is not huggingface.co alone.** Measured by headers on 2026-10-13 for
  the subject finder (BiRefNet_lite fp16 at the pinned `de15b22…`): the resolve URL on
  `huggingface.co` answers **307** to the repo's new name, `onnx-community/BiRefNet_lite-ONNX`
  (the pinned commit is still served: `x-repo-commit de15b22…`, `x-linked-size 114538221`), and
  that answers **302** to `https://us.aws.cdn.hf.co/xet-bridge-us/…`, where the bytes are. So a
  restricted network must allow `huggingface.co` **and** `*.hf.co`; the dock's `host` names only
  the first (`ModelStatus.host`, `src/shared/sidecar/protocol.ts`). `storage.googleapis.com`, the
  face finder's host, serves its file itself (200, no redirect).
- **`depth.MATTE_REPO` works only through the Hub's rename redirect.** `onnx-community/BiRefNet_lite`
  was renamed `…/BiRefNet_lite-ONNX`; huggingface_hub follows the 307 today (the 1d builder's real
  fetch worked, and the cache keeps the old name's folder), but if the Hub ever drops the old name,
  every machine without the model loses parallax subjects and the subject finder at once. Moving
  the constant to the new name changes the cache folder, so it re-downloads 115 MB once per machine
  that has it: a decision, not a tidy-up.
- **Never default the model cache to `~/.cache`.** The client passes `FORGE_MODELS_DIR`
  explicitly, pointing at `userData`.
- **Nor the bakes.** Until 2026-10-08 nothing set `FORGE_CACHE_DIR`, so depth.py's parallax
  bakes fell back to `~/.cache/forge/parallax` — 264 MB measured on the development Mac, never
  evicted. The client now passes it as `userData/helper-cache` (`helperFolders`,
  `src/main/sidecar/service.ts`), and the caches that follow it are `media.cache_dir(name)`
  under it: parallax bakes now, step 1's face tracks next. **Not stems, yet:** `stems.py`
  `_cache_dir` (:45-48) still falls back to `~/.cache/forge/stems` when no `outDir` is sent,
  and main sends none (`src/main/separate.ts:40`), so with Demucs installed every separation
  lands there, unevicted. Moving it onto `media.cache_dir("stems")` re-separates each song once
  (minutes of CPU) and needs the same decision about the old folder as `docs/CLIPS.md`
  §16.24, so it is a change of its own. The folder is not `userData/cache`: userData already
  holds Chromium's own `Cache` (its HTTP disk cache), and on a
  case-insensitive disk — the APFS default, and NTFS — `cache` is that folder (measured:
  `ls -d …/forge/cache` resolved to it). The old parallax folder is left exactly where it is (the user's
  decision, `docs/CLIPS.md` §16.24): with the variable set nothing reads, moves or deletes it, a
  project whose planes are there keeps finding them by their stored paths, and a photo baked
  there is baked once more into the new folder on its next bake. Measured: a fresh bake through
  the client landed in `<userData>/helper-cache/parallax/<key>/`, and `~/.cache/forge/parallax`
  kept its 40 entries and 264 MB with nothing newer than the day. Model downloads are pinned to a
  commit (`media.download`; depth `4472b73…`, BiRefNet `de15b22…`, the revisions already in the
  app's cache), which also skips the Hub round trip a branch name costs on the first bake of a
  session: 138 ms from the cache against 4.9 s unpinned, measured. Bytes are forwarded as
  progress through `tqdm_class`, in huggingface_hub's 10 MiB chunks (three messages for a 19 MB
  file, measured).

## ASR

`asr.transcribe` → faster-whisper (CTranslate2), `int8` on CPU, `word_timestamps=True`,
`vad_filter=True`. Returns word-level timing in **milliseconds of source media**, never
timeline frames — a transcript belongs to an asset, and storing frames would corrupt every
transcript the moment the project frame rate changed.

**The words as main keeps them** (since 2026-11-15, `docs/CLIPS.md` §6.12's "Try-out 1";
`dd60e4d`, `287201d`). faster-whisper (small, int8) gives a grouped number as two words and a
percent sign as a word of its own: on the try-out's recording "$2" ",500.", "$1" ",200", "$10"
",000," and "40" "%". The validator's number reader then closed "$2" at the comma, so the counter would have drawn
"$2" ("$2 · cost"; spacing dropped it before it landed), and the captions showed "$2 ,500.".
The `asr:transcribe` handler (`src/main/ipc.ts`)
now passes the helper's words through `joinSplitNumbers` (`src/shared/transcript.ts`) before
`segmentIntoSentences`, so the stored words, the segments, the captions and the graphics all
read one word. Joined: a word opening with a comma and digits onto a word ending in a digit,
exactly when the joined word reads as ONE number to the validator's own reader (`numberSpans`
over `claimTokens`: western threes, and "₹1,50,000" from two words); and a word that is only
`%` (with closing punctuation or none) onto a word ending in a digit. A run joins whole in one
pass ("$1" ",000" ",000"); joining twice changes nothing. The joined word keeps the first word's
start, the later end and the lower confidence (null when either is null), and the words are
renumbered 0..n-1. Left apart, each pinned by a test: "$2," "500" (the comma closes the first
word), a decimal split "2" ".5", a lakh number split three ways ("₹1" ",50" ",000"), a tail
onto a leftover tail ("1" ",2" ",000"), "%" after a word that is not a number. On the
try-out's transcript 175 words became 165. **Transcripts already saved are not migrated**:
their word indices ground existing graphics, so an old recording shows "$2 ,500." until it is
transcribed again. A YouTube track does not pass through it (`src/shared/ingest/captions.ts`:
its `glue()` already attaches a lone "%", and a split ",500" there is unmeasured).

Whisper is the universal tier: it covers Indic languages, which Parakeet does not. Parakeet-TDT
is the better European option (native transducer timestamps, ±20-40ms vs Whisper's
±100-300ms DTW) and slots in beside this as a second tier — see `STACK.md` §2.

Measured on an M-series Mac: `tiny`/int8 transcribes the 11-second JFK fixture in ~640ms,
roughly 17× realtime, with the model cached in-process after first load. (Since 2026-10-16
`tiny` is refused: see below.)

**The speech model is a press of its own, pinned** (since 2026-10-16, `docs/CLIPS.md` §3a.4,
§16.49). `WhisperModel("small", download_root=…)` used to fetch `Systran/faster-whisper-small`
at `main` on the first Transcribe, 464 MB with nothing on screen naming it, and asked
huggingface.co at every session's first load. Now:

- `asr.py` pins commit `536b0662742c02347bc0e980a01041f333bce120` and only the four files the
  load reads: `config.json`, `vocabulary.txt`, `tokenizer.json` and `model.bin`, 486,212,372 B
  ("464 MB" on the press). (Since 2026-11-20 that is `small`'s pin, one of three: below.)
- **`asr.transcribe` never downloads.** With the model not on disk it answers `unavailable`,
  "The speech model is not downloaded yet"; it loads the snapshot folder by path with
  `local_files_only=True`, so a session asks no host (measured: a fresh session with no host
  allowed transcribed in 1.6 s). Any `model` but `small` was refused (until
  2026-11-20; now any but the three below).
- **`asr.model`** answers `{present, bytes, label, host}` (and `model` since 2026-11-20), and
  fetches only with `download: true`, each file through `media.download` at the pinned
  revision, cancellable at each chunk.
  The window's press is "Get the speech model · 464 MB" (Settings, the Media pool, the
  Transcript tile), with its X. (Since 2026-11-20 the size is the chosen model's: below.)
- The download goes to `huggingface.co`, which answers `model.bin` with a 302 to
  `us.aws.cdn.hf.co`, so the rule above (`huggingface.co` and `*.hf.co`) holds for it too. Measured
  through the installed pack without hf-xet: 486,212,372 B in 14.7 s (`EFFECTS.md` §59).
- `tests/sidecar/test_asr.py` (16, on a bare interpreter too; 25 since 2026-11-20, below)
  holds a transcription with the model on disk to make no request (every hub call replaced by
  one that raises); `asr.int` needs the model seeded in `FORGE_MODELS_DIR` and a `jfk.flac` for
  its transcription cases.

**Three speech models, one chosen** (2026-11-20, `161450a`, `3da8761`, `1b366ef`;
`docs/CLIPS.md` §3a.4's note of that date). `asr.py` `MODELS` holds three pins, each a
`SpeechModel` (name, repo, revision, files), the same table as `src/shared/asr/speechModel.ts`
`SPEECH_MODELS` (`tests/speechModelTable.test.ts` reads `MODELS` as text and holds the two
equal):

| name | repo | revision | bytes | on the press |
|---|---|---|---|---|
| `small` | `Systran/faster-whisper-small` | `536b0662742c02347bc0e980a01041f333bce120` | 486,212,372 | 464 MB |
| `medium` | `Systran/faster-whisper-medium` | `08e178d48790749d25932bbc082711ddcfdfbc4f` | 1,530,571,735 | 1.4 GB |
| `large-v3` | `Systran/faster-whisper-large-v3` | `edaa852ec7e145841d8ffdb056a99866b5f0a478` | 3,090,835,702 | 2.9 GB |

small and medium fetch `config.json`, `vocabulary.txt`, `tokenizer.json` and `model.bin`;
large-v3 fetches `preprocessor_config.json` (it takes 128 mel bins; without the file the
feature extractor's default 80 would be used), `config.json`, `vocabulary.json`,
`tokenizer.json` and `model.bin`, smallest first, the bar's spans by bytes. medium's and
large-v3's pins were read from huggingface.co's API on 2026-11-20; all three are MIT, public,
not gated. No CI step probes their URLs (`probe-pack-urls.mjs` reads only the pack manifest).

- **`asr.model`** takes `params.model`, one of the three names (omitted or empty: `small`;
  `pinned` decides), and answers `model_status` for it: `{present, bytes, label, host, model}`
  (`SpeechModelStatus` = `ModelStatus` + `model`, `src/shared/sidecar/protocol.ts`; the
  `label` is "the speech model" for all three). Main forwards each progress update with the
  model it is of. Main's `asr:model` asks the model the window names (Settings asks after all
  three), else the chosen one, and fetches one model at a time: a press for another while one
  runs is refused, "Another speech model is downloading. Stop it first, or wait for it to
  finish".
- **`asr.transcribe`** takes the `model` main sends. Main reads the one app-wide choice at each
  Transcribe (`chosenSpeechModel`, `src/main/ipc.ts`: the settings file's window half, key
  `speechModel`, anything but the three names read as `small`); a model the window puts in its
  payload is ignored. Still never downloads: the model asked for not on disk is
  `Unavailable`, "The speech model is not downloaded yet", even when another size is there.
- **An unknown name is refused** before anything runs: "There is no speech model 'x': the
  speech models are small, medium, large-v3".
- **One model's loaded copy at a time** (`1b366ef`): `_load_model` keys its cache by (name,
  snapshot folder, compute type) and, before reading another size in, forgets the others, so a
  session that tries Small, Medium and Large never holds all three in memory; the same model
  is loaded once. Real memory with the real models is not measured: none was downloaded.
- `test_asr.py` ran 25 tests, OK, on the venv Python and on a bare 3.14 at `1b366ef`.

## Faces — the helper's first child process

`vision.faces` (`capabilities/faces.py`, `docs/CLIPS.md` §4.3) runs BlazeFace's full-range
model **in a worker process**, `forge_sidecar.workers.mp_faces` started through its bootstrap
(below), never in the helper: its memory goes back when it ends (94 MB at its most), a cancel
can always be made to hold, and a crash in a native library ends the worker alone.

- **Since 2026-12-25 (`4bc8d0a`) it runs on onnxruntime, not on Google's mediapipe**, which
  sends usage reports to Google and has no official way to stop it (`docs/SECURITY.md` §27).
  The download is the same `.tflite` file. `workers/tflite_onnx.py` reads it and writes the
  network as ONNX in memory (nine operators, standard library only, anything else refused by
  name); `workers/blaze_face.py` does what the library did around it: the picture as OpenCV's
  `warpPerspective` would make it (counted from the pixels' corners, in thirty-seconds of a
  pixel), the places above the floor, and the boxes of one face averaged by their scores.
- **Held to the library's own answers.** Four tracks mediapipe 0.10.35 wrote of two films on
  this Mac (668 frames, 795 faces, down to a score of 0.1) come out byte for byte the same. A
  pass over the 4K film takes 2.6 to 2.9 s where it took 6.4. One thread: a second one was no
  quicker and took twice the processor time.
- **Watched for almost five minutes outside the sandbox** (19,516 frames, every socket of the
  helper and its worker looked for 561 times): none was opened, and onnxruntime was the only
  one of the two libraries loaded. Not run on Windows by hand; CI's pack step runs it there.
- The worker keeps its old name, `mp_faces`, because the log and the tests read it. The pack
  still holds mediapipe until it is next made; nothing imports it. The detector's name in the
  answer and in the cache's key is new, so a film followed before is looked at once more.
- **A damaged model file is removed and said so**, as the voice splitter's is. When something
  holds it open, the answer says that and not that it is gone.
- **The conversation**: one JSON spec line on the worker's stdin, which then stays open — its
  end is the cancel, and it also ends by itself if the helper dies, so a worker never outlives
  it; `ready` / `progress <fraction> <frames>` / `done` / `error <kind> <message>` lines on its
  stdout; the track written as it goes to a `.part` beside the cache file and renamed into place
  whole. A cancel closes stdin (the worker stops before its next frame and kills its ffmpeg) and
  kills it after 3 s if it has not gone. A pass that stops short removes its own `.part`, because
  the end of stdin is also how the helper's death reaches it (measured: a helper SIGKILLed
  mid-pass left `<track>.<pid>-<id>.part` in the cache for good before the worker did this); one
  left by a kill or an abort of the worker itself is removed by the helper.
- **The worker's stdin watcher reads the raw descriptor** (`os.read`), never
  `sys.stdin.buffer`: a daemon thread blocked in the BufferedReader holds its lock, and the
  interpreter's shutdown then aborts with −6 after a pass that finished — measured, and the
  same code the detector dies with.
- **The model is a download behind a press.** `vision.faces` never fetches; with the model not on
  disk it answers `unavailable` ("the face finder is not downloaded yet (1,083,786 bytes from
  storage.googleapis.com) …"). `vision.facesModel` answers `{present, bytes, label, host}`, and
  fetches only with `download: true`, through `media.fetch_url` against the pinned sha256, into
  `models_dir()/files/3698b18f063835bc-blaze_face_full_range.tflite`.

## The subject finder — `vision.salient`

`vision.salient` (`capabilities/salient.py`, `docs/CLIPS.md` §4.4) says where the subject is in
a shot with no face. For each `{path, ms}` item it decodes one frame at 1024² with
`media.decode_rgb`, runs it through BiRefNet_lite's matte — **depth's own session**, `matte:fp16`,
built under depth's lock, so a parallax bake and an analysis share one model in memory — and
answers `{ms, box, coverage}` by a bake's `subjectBox` rule (a box only when the matte covers
1–92 %, drawn after `_clean_mask` and trimmed at 1 %, in the upright frame), or `{ms, error}`
for that item alone (a missing file, a size mismatch, a frame that will not decode). It is
gated as the face finder is: `vision.salient` never fetches, and without the model answers
`unavailable` before any session opens, because `depth._matte_session` downloads on a cache
miss; `vision.salientModel` answers `{present, bytes, label, host}` and fetches the
114,538,221 B only on `download: true`, cancellable at each 10 MiB chunk. It needs numpy,
onnxruntime, scipy and huggingface_hub; on a bare interpreter both methods are degraded.
**Its cost is memory**: measured on the dev Mac, one matte peaks the helper at 6.6–9.7 GB, and
with ORT's default arena the helper keeps 4.9–8.7 GB until `matte:fp16` is dropped (155–294 MB
after), which is over the 8 GB floor machine's budget (`EFFECTS.md` §54, `CLIPS.md` §12.1);
and each item is about 8–9 s of matte on the CPU.

## Workers — `forge_sidecar/workers/`

A worker is a child process the helper runs, never code it imports: since 2026-10-14
`mp_faces` starts as `<sys.executable> -E -s -B -c <bootstrap>` on every rung, the bootstrap
putting what the worker needs first on its own `sys.path` and running the module as `__main__`
with `runpy` (`faces.worker_command`, `docs/CLIPS.md` §3a.2), started with `media._NO_WINDOW` (a
packaged Windows app has no console, so a child without it opens a window) and with its own
environment, a copy of the helper's, which `-E` keeps from reaching its path. It talks to the capability that started it only through its pipes and the files it
writes. A library goes into a worker when loading it can kill the process that loads it, or
when what it holds must go back when it ends; today that is `mp_faces` and `mdx_split`. The helper imports nothing from the package (`-X importtime` across a face pass: 601
import lines, none of them `forge_sidecar.workers`), so registration can only ask
`find_spec`, and the worker's own import is the real check, made per run. The capability
reads the worker's last `error <kind> <message>` line, not only its code: `import` (exit 69)
answers `unavailable` ("could not start: …"); `input`, bad input or an undecodable file
(exit 65), is a `ValueError`; a cancel exits 75; any other death is `unavailable` with its
return code and the line of its stderr that says why — its C++ `Check failed` line when there
is one, since an abort's log ends in a stack trace (−6 on macOS for an abort; Windows' is unmeasured,
3 or `0xC0000409`). It costs one process start and one import per request: 0.14–0.23 s for
`mp_faces` on the dev Mac when it was mediapipe. `ready` means the library is loaded; its
`{"mode": "import"}` run is the self-test's faces group (below).

**onnxruntime is loaded through one door**, `forge_sidecar/quiet_ort.py` (`8c9adf9`), which
switches off the reports its official builds send to Microsoft (`docs/SECURITY.md` §27). A test
refuses any other import of it in the helper.

## The voice splitter — `audio.split`

`audio.split` (`capabilities/separate.py`, since 2026-12-25, `ec88937`) writes a stretch of a
file's sound as two 16-bit stereo WAVs at 44.1 kHz, the voice and the music, each exactly as
long as the stretch and adding up to it sample for sample. `audio.splitModel` answers
`{present, bytes, label, host}` and fetches UVR-MDX-NET-Inst_HQ_4 (59,074,342 B, from
downloads.3dit.meme, against its pinned sha256) only on `download: true`. Both need numpy and
onnxruntime, which every pack has: no new pack. On screen it is a clip's right-click > **Split
vocals and music** (`docs/WHERE-THINGS-ARE.md`).

- The work is a worker, `workers/mdx_split`, which holds one 5.92 s window at a time, on Core
  ML on a Mac and on the processor everywhere else, and turns to the processor by itself when
  Core ML fails. A 155.6 s song took 6.8 s on Core ML and 57 s on the processor of an M1 Pro
  (1.2 GB held there). **Nobody has timed it on the Surface.**
- On a mix whose halves are known the voice scores 21.5 dB and the music 24.5, on both.
- **That the halves add up proves nothing about the split**: it holds for any answer. The
  tests' stand-in gives a known, lopsided one and compares sample by sample.
- Found on the way: a plain decode loses the gap of a sound that starts after its picture; an
  MP3's or an M4A's first 0.1 s are wrong right after a seek; one level for a whole file ruins
  quiet speech beside a loud moment; ffmpeg calls a decode good (exit 0) when the drive is
  pulled half way.
- It is not `audio.stems` (Demucs), which stays as it was and is in no pack.

## Setup

```bash
python3 -m venv sidecar/.venv
sidecar/.venv/bin/python -m pip install -r sidecar/requirements.txt
```

This venv is development's route, and the only one that needs pip by hand. **An installed app
uses the pack**: a pinned CPython 3.14.8 with the base pack's wheels (46 on the Mac, 47 on
Windows since pack 2), fetched and checked against a lock the app ships, installed offline by
the pack's own pip into `userData/python/<pack>/`, and checked by `system.selftest`
(`src/main/sidecar/install.ts`, `docs/CLIPS.md` §3a). The user presses it in Settings → AI
helper (Python) → **Install the AI helper · 166 MB** on the Mac, **· 201 MB** on Windows (since
2026-10-16; the row is `src/shared/sidecar/row.ts`, with Repair, Update, Remove and Check again
beside it). It is started as `-E -s -u -B -m forge_sidecar` with a cleaned environment, so
nothing of a user's own Python reaches it, and `NUMBA_CACHE_DIR` under `userData/helper-cache`,
so numba's cache never lands in the pack.

The installer ships no Python and no venv (`docs/PACKAGING.md`). In development a pack can
be installed into `userData/python-dev/` (its own root, so the dev app never touches the
installed one's); the tests reach a pack through `FORGE_HELPER_PACK=<userData or version
folder>` (`tests/integration/venv.ts`), started through the pack rung's own launch, and
`FORGE_PACK_REAL=1 npx vitest run tests/integration/helperPack.int.test.ts` installs one for
real from the pinned hosts. CI does both on every push, on Windows and `macos-15`
(`.github/workflows/ci.yml`, CLIPS §3a.6). (It was `macos-14` until 2026-11-11, when
`e06e1c3` moved the Mac job because GitHub retired that image: the pack's macOS 14 floor
now runs on no CI machine, and only a real macOS 14 machine can check it.)

Which Python runs the helper is `resolveHelperPython` (`src/shared/sidecar/helperPython.ts`,
`docs/CLIPS.md` §3a.2). In development: `FORGE_PYTHON` when set, then this venv, then a dev pack
under `userData/python-dev/`, then `python` on Windows and `python3` elsewhere. A packaged app
runs the pack the app installed, then `FORGE_PYTHON`, and otherwise nothing: it never starts a
Python from PATH.

The face finder and the voice splitter need nothing beside `requirements.txt`'s numpy and
onnxruntime (until 2026-12-25 the face finder was two more pip runs, for mediapipe).

Run it by hand to inspect the protocol:

```bash
echo '{"jsonrpc":"2.0","id":1,"method":"system.hello"}' | (cd sidecar && .venv/bin/python -m forge_sidecar)
```

`system.sleep` exists purely so the transport's progress and cancel paths can be tested
end to end without loading a model.

`system.selftest` (`forge_sidecar/selftest.py`, since 2026-10-14) proves the native libraries
load as a fresh helper loads them, which `hello` cannot: registration imports too little (beats'
`import librosa` loads neither soxr nor numba), and in one process scikit-learn's Windows wheel
preloads its own `msvcp140.dll` for everything after it. So each of six groups (asr, beats,
onnx, vision, sklearn, faces) runs in its own `<sys.executable> -E -s -B -c` child, one after
another, 60 s each, and answers `{exit, ms, error}`. The install job runs it after pip, and
Check again reruns it alone (`docs/CLIPS.md` §3a.3). A failed group greys its methods
(`SELFTEST_GROUPS`, `src/shared/sidecar/selftest.ts`: the asr group takes both
`asr.transcribe` and `asr.model`, since 2026-10-16; the onnx group takes the two face methods as
well, since 2026-12-25), and the Settings row names it; on
Windows a loader failure reads "needs Microsoft's Visual C++ runtime" with Microsoft's link
and Check again.
