/**
 * A stand-in for yt-dlp that speaks the same lines.
 *
 * The real thing needs a network and a binary we cannot fetch in CI. What can
 * be tested without either is everything around it: the argv we build, the
 * progress lines we parse, the marked lines we read back, the kill on cancel,
 * and the partial files that have to be gone before the promise settles.
 *
 * So this reads the arguments the way yt-dlp would — `-P`, `-o`, the progress
 * template, the two `--print`s — and plays the part: prints the title, writes a
 * `.part` file, emits progress through the caller's OWN template (substituting
 * the same fields yt-dlp would), renames into place, prints the final path.
 *
 * Knobs, via environment:
 *   FAKE_STEPS      progress lines to emit (default 5)
 *   FAKE_DELAY_MS   pause between them (default 20) — raise it to test cancel
 *   FAKE_EXT        extension of the finished file (default mp4)
 *   FAKE_FAIL       exit 1 with an ERROR line instead of finishing
 *   FAKE_ERROR      with FAKE_FAIL, the ERROR line a metadata read or a download
 *                   writes instead of "Video unavailable" (a network away, say)
 *   FAKE_NO_PRINT   finish without printing the path, to test the fallback
 *   FAKE_TITLE      the title to print (default has every Windows-illegal char)
 *
 * Two more shapes, chosen by the flags the way yt-dlp's own behaviour is
 * (docs/CLIPS.md §7.1, measured with 2026.08.19):
 *
 *   `--simulate` with a `%(.{…})j` print — the metadata subset. Prints the
 *       asked-for keys of a made-up video and writes nothing; a key the video
 *       lacks is OMITTED, as yt-dlp does (no heatmap here).
 *   `--skip-download` with `--write-subs` — captions only. For each key in
 *       `--sub-langs` the video "has", writes `<-o stem>.<lang>.json3` through
 *       a `.part`, then prints `after_video:` with the whole
 *       `requested_subtitles` dict (with each `filepath`), or `NA` for none.
 *       A `-orig` key is an ASR-shaped track, any other an uploader's
 *       line-timed one — both built here from a made-up word list, never
 *       anyone's speech.
 *
 *   FAKE_META       JSON merged over the made-up video's metadata
 *   FAKE_WARN       with `--simulate`, a line on stderr beside the details and
 *                   exit 0: how a private or a removed video comes back under
 *                   `--ignore-no-formats-error` (measured 2026-12-25)
 *   FAKE_SUBS       the caption keys the video has (default `en,en-orig`)
 *   FAKE_SUB_EXT    the format written instead of json3 (default json3) — a
 *                   site with no json3, whose fallback the runner must not keep
 *   FAKE_HOLD_MS    wait this long before printing: after writing captions
 *                   (to cancel with the files on disk), or before the
 *                   metadata (a stalled extractor, for the time bound)
 *   FAKE_SUB_FAIL   keys whose download fails with yt-dlp's HTTP 429 line:
 *                   the run stops there and exits 1, or, under
 *                   `--ignore-errors`, warns and goes on (EFFECTS.md §51)
 *   FAKE_SUB_TLANG  keys the video has only as an automatic translation:
 *                   their URL carries `tlang`, as YouTube's does
 *   FAKE_JSON3      a json3 file written, byte for byte, as EVERY track the
 *                   video has — as YouTube writes `<l>` as a copy of
 *                   `<l>-orig` when there is no uploader track (EFFECTS.md
 *                   §40) — instead of the made-up word list: a test's own
 *                   synthetic words (tests/integration/clipIt.int.test.ts)
 *
 * And for any run:
 *
 *   FAKE_RUNS       a file each run appends a line to, to count the runs
 *
 * A cut refused, for `--download-sections`:
 *
 *   FAKE_SECTION_403        a counter file: while it holds fewer than
 *                           FAKE_SECTION_403_TIMES (default 1) refusals, the
 *                           run counts one more and fails as a stream URL's
 *                           403 does (EFFECTS.md §51)
 *   FAKE_SECTION_SILENT     with FAKE_SECTION_403, no reason from ffmpeg
 *   FAKE_SECTION_PROGRESS   text a section's run writes to stdout before it is
 *                           refused or lands, as its ffmpeg's `-progress
 *                           pipe:1` would; only when the downloader args ask
 *
 * And a real cut, for `--download-sections` (docs/CLIPS.md §7.7):
 *
 *   FAKE_SECTION_VIDEO, FAKE_SECTION_AUDIO
 *                   a video-only and an audio-only file, as YouTube serves
 *                   them. Each `*S-E` section is cut from them by the ffmpeg
 *                   named by `--ffmpeg-location` — the app's bundled one, as
 *                   yt-dlp runs it — in the shape yt-dlp's FFmpegFD runs,
 *                   measured with its `-v` (EFFECTS.md §41): `-ss S -t D -i
 *                   <video> -ss S -t D -i <audio> -map 0:0 -map 1:0 -f mp4
 *                   file:<stem>.mp4.part`, a re-encode with ffmpeg's defaults
 *                   under `--force-keyframes-at-cuts` and `-c copy` without
 *                   it, with the `--downloader-args` for ffmpeg before the
 *                   output and stdout inherited, so its `-progress` reaches
 *                   the caller. Two differences, neither in the file:
 *                   `-loglevel error` rather than yt-dlp's `quiet`, so a
 *                   failed cut says why; and S and D printed from whole
 *                   milliseconds. Several
 *                   sections all write the one `<stem>.%(ext)s`, the last
 *                   winning, as measured in simulate (§7.1). Without these two
 *                   knobs a download is the empty placeholder it always was.
 */

import { appendFileSync, existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
import { join } from 'node:path'

/*
 * slice(1), not slice(2).
 *
 * Under `node -e` there is no script path, so argv is [execPath, ...args] and
 * slice(2) silently dropped the first argument — the URL. The fake never read
 * it, so nothing failed; it just meant the integration test did not actually
 * prove the URL reaches the tool. It does now, and the check below fails loudly
 * if it ever stops.
 */
const argv = process.argv.slice(1)
const after = (flag) => {
  const at = argv.indexOf(flag)
  return at === -1 ? null : argv[at + 1]
}
const every = (flag) => argv.flatMap((a, i) => (a === flag ? [argv[i + 1]] : []))

// Every run leaves a line here, so a test can count how often it was started.
if (process.env.FAKE_RUNS) appendFileSync(process.env.FAKE_RUNS, 'run\n')

const destDir = after('-P')
const template = after('-o') ?? '%(id)s.%(ext)s'
const progressTemplate = after('--progress-template') ?? ''
const prints = every('--print')

const steps = Number(process.env.FAKE_STEPS ?? 5)
const delay = Number(process.env.FAKE_DELAY_MS ?? 20)
const ext = process.env.FAKE_EXT ?? 'mp4'
const title = process.env.FAKE_TITLE ?? 'Fake | Title: "quoted"? *starred*'
const url = argv.find((a) => a.startsWith('http')) ?? ''

if (!destDir && !argv.includes('--simulate')) {
  process.stderr.write('ERROR: fake needs -P\n')
  process.exit(2)
}

/*
 * The URL has to be in there SOMEWHERE — but not necessarily first.
 *
 * yt-dlp's option parser takes flags before or after the positional argument,
 * so the fake must not invent an ordering the real tool does not have. What it
 * does assert is that a URL arrives at all: under `node -e` argv starts at the
 * first real argument, and an off-by-one here would silently mean the
 * integration tests never proved the link reaches the tool.
 */
if (!argv.some((a) => a.startsWith('http'))) {
  process.stderr.write(`ERROR: fake got no URL in ${JSON.stringify(argv.slice(0, 4))}\n`)
  process.exit(2)
}

const fill = (tpl, fields) =>
  tpl.replace(/%\(([a-z_.]+)\)s/g, (_, key) => (key in fields ? String(fields[key]) : 'NA'))

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

/* ------------------------------------------------ metadata, no download */

if (argv.includes('--simulate')) {
  const meta = {
    id: 'dQw4w9WgXcQ',
    title,
    duration: 213,
    language: 'en-US',
    chapters: [
      { start_time: 0, end_time: 60, title: 'Opening' },
      { start_time: 60, end_time: 213, title: 'The rest' }
    ],
    channel: 'Fake channel',
    uploader: 'Fake uploader',
    webpage_url: url,
    ...JSON.parse(process.env.FAKE_META ?? '{}')
  }
  if (process.env.FAKE_FAIL) {
    process.stderr.write(`${process.env.FAKE_ERROR ?? 'ERROR: [youtube] fake: Video unavailable. This video is private'}\n`)
    process.exit(1)
  }
  if (process.env.FAKE_WARN) process.stderr.write(`${process.env.FAKE_WARN}\n`)
  await sleep(Number(process.env.FAKE_HOLD_MS ?? 0))
  // The tracks the video has (FAKE_SUBS): an uploader's is any key but `-orig`.
  const has = (process.env.FAKE_SUBS ?? 'en,en-orig').split(',').filter(Boolean)
  const tracks = { subtitles: has.some((k) => !k.endsWith('-orig')), automatic_captions: has.some((k) => k.endsWith('-orig')) }
  for (const p of prints) {
    // `%(.{a,b,c})j` — the subset, absent keys omitted, as yt-dlp prints it.
    const out = p
      .replace(/%\(\.\{([a-z_,]+)\}\)j/g, (_, keys) =>
        JSON.stringify(Object.fromEntries(keys.split(',').filter((k) => meta[k] !== undefined).map((k) => [k, meta[k]])))
      )
      // `%(field&1|0)s` — the replacement for a non-empty field, the default for an empty one.
      .replace(/%\(([a-z_]+)&1\|0\)s/g, (_, k) => (tracks[k] ? '1' : '0'))
    process.stdout.write(fill(out, { title }) + '\n')
  }
  process.exit(0)
}

/* ------------------------------------------------- captions, no media */

const FAKE_WORDS = ['alpha', 'bravo', 'charlie', 'delta', 'echo', 'foxtrot', 'golf', 'hotel', 'india', 'juliet', 'kilo', 'lima']

/** Six lines of six made-up words; the ASR track unpunctuated, the uploader's with full stops. */
function json3For(lang) {
  const lines = Array.from({ length: 6 }, (_, l) => Array.from({ length: 6 }, (_, w) => FAKE_WORDS[(l + w) % FAKE_WORDS.length]))
  if (lang.endsWith('-orig')) {
    const events = [{ tStartMs: 0, dDurationMs: 40_000, id: 1, wpWinPosId: 1, wsWinStyleId: 1 }]
    lines.forEach((words, l) => {
      const start = 1_000 + l * 5_000
      events.push({
        tStartMs: start,
        dDurationMs: 6_000,
        wWinId: 1,
        segs: words.map((w, k) => (k === 0 ? { utf8: w, acAsrConf: 0 } : { utf8: ` ${w}`, tOffsetMs: k * 300, acAsrConf: 0 }))
      })
      events.push({ tStartMs: start + 1_990, dDurationMs: 3_000, wWinId: 1, aAppend: 1, segs: [{ utf8: '\n' }] })
    })
    return { wireMagic: 'pb3', events }
  }
  return {
    wireMagic: 'pb3',
    events: lines.map((words, l) => ({
      tStartMs: 1_000 + l * 5_000,
      dDurationMs: 2_000,
      segs: [{ utf8: `${words.join(' ')}.` }]
    }))
  }
}

if (argv.includes('--skip-download')) {
  const wanted = (after('--sub-langs') ?? '').split(',').filter(Boolean)
  const have = new Set((process.env.FAKE_SUBS ?? 'en,en-orig').split(',').filter(Boolean))
  mkdirSync(destDir, { recursive: true })
  // yt-dlp names a track by swapping the media extension for `<lang>.<subext>`.
  const media = fill(template, { ext: 'webm', id: 'fake' })
  const subExt = process.env.FAKE_SUB_EXT ?? 'json3'
  const written = {}
  const failing = new Set((process.env.FAKE_SUB_FAIL ?? '').split(',').filter(Boolean))
  const translated = new Set((process.env.FAKE_SUB_TLANG ?? '').split(',').filter(Boolean))
  for (const lang of wanted) {
    if (!have.has(lang)) continue // a missing language is skipped silently
    // Measured (EFFECTS.md §51): yt-dlp writes the keys in `--sub-langs` order;
    // one that fails stops the run at it, unless `--ignore-errors` makes it a
    // warning — and then it stays in the dict, with no filepath.
    const sourceUrl = translated.has(lang)
      ? `https://example.invalid/api/timedtext?lang=de-DE&tlang=${lang}&fmt=json3`
      : `https://example.invalid/api/timedtext?lang=${lang}&fmt=json3`
    if (failing.has(lang)) {
      const reason = `Unable to download video subtitles for '${lang}': HTTP Error 429: Too Many Requests`
      if (!argv.includes('--ignore-errors')) {
        process.stderr.write(`ERROR: ${reason}\n`)
        process.exit(1)
      }
      process.stderr.write(`WARNING: ${reason}\n`)
      written[lang] = { ext: subExt, url: sourceUrl, name: lang }
      continue
    }
    const finalPath = join(destDir, media.replace(/\.[^.]+$/, `.${lang}.${subExt}`))
    const json3 = process.env.FAKE_JSON3 ? readFileSync(process.env.FAKE_JSON3, 'utf8') : JSON.stringify(json3For(lang))
    writeFileSync(`${finalPath}.part`, subExt === 'json3' ? json3 : 'WEBVTT\n\n')
    await sleep(delay)
    renameSync(`${finalPath}.part`, finalPath)
    written[lang] = { ext: subExt, url: sourceUrl, name: lang, filepath: finalPath }
  }
  await sleep(Number(process.env.FAKE_HOLD_MS ?? 0))
  if (process.env.FAKE_FAIL) {
    process.stderr.write('ERROR: [youtube] fake: Unable to download video subtitles: HTTP Error 429\n')
    process.exit(1)
  }
  for (const p of prints) {
    if (!p.startsWith('after_video:')) continue
    const dict = Object.keys(written).length > 0 ? JSON.stringify(written) : 'NA'
    process.stdout.write(p.slice('after_video:'.length).replace('%(requested_subtitles)j', dict) + '\n')
  }
  process.exit(0)
}

// yt-dlp prints the default-stage prints before downloading.
for (const p of prints) {
  if (!p.includes(':') || p.startsWith('@')) process.stdout.write(fill(p, { title }) + '\n')
}

mkdirSync(destDir, { recursive: true })
const finalName = fill(template, { ext, id: 'fake' })
const finalPath = join(destDir, finalName)

/* ------------------------------------------- a section, cut for real */

const sections = every('--download-sections')
/** What `--downloader-args ffmpeg:…` hands the ffmpeg that cuts. None of the app's holds a space or a quote. */
const ffmpegArgs = every('--downloader-args')
  .filter((a) => a.startsWith('ffmpeg:'))
  .flatMap((a) => a.slice('ffmpeg:'.length).split(' ').filter(Boolean))

// ffmpeg's own progress text, made up, in small pieces so that lines are cut across chunks.
if (sections.length > 0 && process.env.FAKE_SECTION_PROGRESS && ffmpegArgs.includes('-progress')) {
  for (const piece of process.env.FAKE_SECTION_PROGRESS.match(/[^]{1,17}/g) ?? []) {
    process.stdout.write(piece)
    await sleep(2)
  }
}

/*
 * A cut refused at once, as measured (EFFECTS.md §51): a googlevideo 403 on
 * a stream URL. ffmpeg says so only when the downloader args let it speak;
 * at yt-dlp's own `-loglevel quiet` there is just the ERROR line.
 */
if (sections.length > 0 && process.env.FAKE_SECTION_403) {
  const counter = process.env.FAKE_SECTION_403
  const refused = existsSync(counter) ? Number(readFileSync(counter, 'utf8')) : 0
  if (refused < Number(process.env.FAKE_SECTION_403_TIMES ?? 1)) {
    writeFileSync(counter, String(refused + 1))
    if (ffmpegArgs.join(' ').includes('-loglevel error') && !process.env.FAKE_SECTION_SILENT) {
      process.stderr.write('https://rr1---sn-fake.googlevideo.com/videoplayback?expire=1&ip=192.0.2.1&sig=AB:CD: Server returned 403 Forbidden (access denied)\n\n\n')
    }
    process.stderr.write('ERROR: ffmpeg exited with code 1\n')
    process.exit(1)
  }
}

if (sections.length > 0 && process.env.FAKE_SECTION_VIDEO && process.env.FAKE_SECTION_AUDIO) {
  const ffmpeg = after('--ffmpeg-location')
  if (!ffmpeg) {
    process.stderr.write('ERROR: fake needs --ffmpeg-location to cut a section\n')
    process.exit(2)
  }
  // yt-dlp cuts a section by re-encoding when it must put keyframes at the cuts, and copies otherwise.
  const exact = argv.includes('--force-keyframes-at-cuts')
  const part = `${finalPath}.part`
  for (const section of sections) {
    const m = /^\*(\d+(?:\.\d+)?)-(\d+(?:\.\d+)?)$/.exec(section)
    if (!m) {
      process.stderr.write(`ERROR: fake cannot read the section ${JSON.stringify(section)}\n`)
      process.exit(2)
    }
    const startMs = Math.round(Number(m[1]) * 1000)
    const endMs = Math.round(Number(m[2]) * 1000)
    const ss = String(startMs / 1000)
    const t = String((endMs - startMs) / 1000)
    const cut = spawnSync(
      ffmpeg,
      [
        '-y', '-loglevel', 'error',
        '-ss', ss, '-t', t, '-i', process.env.FAKE_SECTION_VIDEO,
        '-ss', ss, '-t', t, '-i', process.env.FAKE_SECTION_AUDIO,
        '-map', '0:0', '-map', '1:0',
        ...(exact ? [] : ['-c', 'copy']),
        ...ffmpegArgs,
        '-f', 'mp4', `file:${part}`
      ],
      // stdout inherited, as yt-dlp's ffmpeg inherits it: `-progress pipe:1` reaches the app's own pipe.
      { windowsHide: true, encoding: 'utf8', stdio: ['ignore', 'inherit', 'pipe'] }
    )
    if (cut.status !== 0) {
      process.stderr.write(`ERROR: ffmpeg exited with code ${cut.status}: ${(cut.stderr || String(cut.error ?? '')).trim()}\n`)
      process.exit(1)
    }
  }
  // FFmpegFD reports one `finished` line and no bytes along the way (download.ts).
  process.stdout.write(
    fill(progressTemplate.replace(/^download:/, ''), {
      'progress.status': 'finished',
      'progress.downloaded_bytes': 'NA',
      'progress.total_bytes': 'NA',
      'progress.total_bytes_estimate': 'NA',
      'progress.speed': 'NA',
      'progress.eta': 'NA'
    }) + '\n'
  )
  renameSync(part, finalPath)
  for (const p of prints) {
    if (p.startsWith('after_move:')) process.stdout.write(fill(p.slice('after_move:'.length), { filepath: finalPath }) + '\n')
  }
  process.exit(0)
}

const partPath = join(destDir, finalName.replace(/\.[^.]+$/, `.f1.${ext}.part`))
// Not empty, so FAKE_STEPS=0 (a section, which reports no bytes) still lands a file.
writeFileSync(partPath, 'part')

const total = 100_000

const progressBody = progressTemplate.replace(/^download:/, '')

for (let i = 1; i <= steps; i++) {
  await sleep(delay)
  const downloaded = Math.round((total * i) / steps)
  writeFileSync(partPath, Buffer.alloc(downloaded))
  process.stdout.write(
    fill(progressBody, {
      'progress.status': 'downloading',
      'progress.downloaded_bytes': downloaded,
      'progress.total_bytes': total,
      'progress.total_bytes_estimate': 'NA',
      'progress.speed': 2048.5,
      'progress.eta': steps - i
    }) + '\n'
  )
}

if (process.env.FAKE_FAIL) {
  process.stderr.write('[youtube] fake: Downloading webpage\n')
  process.stderr.write(`${process.env.FAKE_ERROR ?? 'ERROR: [youtube] fake: Video unavailable. This video is private'}\n`)
  process.exit(1)
}

process.stdout.write(
  fill(progressBody, {
    'progress.status': 'finished',
    'progress.downloaded_bytes': total,
    'progress.total_bytes': total,
    'progress.total_bytes_estimate': 'NA',
    'progress.speed': 'NA',
    'progress.eta': 'NA'
  }) + '\n'
)

renameSync(partPath, finalPath)

if (!process.env.FAKE_NO_PRINT) {
  for (const p of prints) {
    if (p.startsWith('after_move:')) {
      process.stdout.write(fill(p.slice('after_move:'.length), { filepath: finalPath }) + '\n')
    }
  }
}
process.exit(0)
