import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import { readFileSync } from 'node:fs'
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { basename, join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { CUT_TRIES, TITLE_FILE_SUFFIX, TITLE_MAX_CHARS, downloadMedia, findCached, readTitle, removePartials, type IngestTool } from '../../src/main/ingest/download'
import type { IngestRequest } from '@shared/ingest/args'
import { FFMPEG, run } from './output'

/*
 * The download path, end to end, against a fake yt-dlp.
 *
 * The real binary needs a network and cannot be fetched in CI. Everything
 * AROUND it can be exercised: the argv, the progress parse, the marked lines,
 * the kill on cancel, and the rule that a cancelled job leaves nothing behind.
 * `tests/fixtures/fake-yt-dlp.mjs` speaks yt-dlp's lines, driven by the very
 * arguments we build — so if the template or the prints change shape, this
 * fails here rather than in someone's first download.
 *
 * Runs through `process.execPath` so the fake is a real executable on Windows
 * too, which is where the kill and the cleanup have the most to prove.
 */

const FAKE = resolve(__dirname, '../fixtures/fake-yt-dlp.mjs')
const URL = 'https://www.youtube.com/watch?v=dQw4w9WgXcQ'

let dir = ''

function tool(env: Record<string, string> = {}): IngestTool {
  // The fake reads its knobs from the environment; hand them over per call by
  // wrapping node so different tests can behave differently.
  const assignments = Object.entries(env).map(([k, v]) => `process.env.${k}=${JSON.stringify(v)};`)
  return {
    command: process.execPath,
    prefixArgs: [
      '--input-type=module',
      '-e',
      // A file URL, not a path. Node's ESM loader rejects an absolute Windows
      // path as a specifier ("Only URLs with a scheme in: file, data..."), so
      // the four spawning tests in here failed on the Windows runner alone.
      `${assignments.join('')}await import(${JSON.stringify(pathToFileURL(FAKE).href)});`,
      '--'
    ]
  }
}

const request = (over: Partial<IngestRequest> = {}): IngestRequest => ({
  url: URL,
  kind: 'video',
  quality: '1080p',
  ...over
})

beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), 'forge-ingest-'))
})

afterAll(async () => {
  await rm(dir, { recursive: true, force: true }).catch(() => undefined)
})

describe('a download through the fake yt-dlp', () => {
  it('finishes with the printed path, the title, and a full progress bar', async () => {
    const seen: number[] = []
    const speeds: (string | null)[] = []
    const dest = join(dir, 'ok')
    const handle = downloadMedia(request(), tool(), (p, s) => {
      seen.push(p)
      speeds.push(s)
    }, { destDir: dest })

    const outcome = await handle.promise

    expect(outcome.cached).toBe(false)
    expect(outcome.path).toBe(join(dest, 'dQw4w9WgXcQ.video-1080p.mp4'))
    // The title carries every character Windows forbids and none of them
    // reached the filename — the split the whole design rests on.
    //
    // The FILENAME, not the path: every absolute Windows path carries a
    // drive-letter colon, so asserting this against `outcome.path` could never
    // pass there while passing everywhere on a `/Users/...` machine.
    expect(outcome.title).toBe('Fake | Title: "quoted"? *starred*')
    expect(basename(outcome.path)).not.toMatch(/[<>:"|?*]/)

    expect(seen.at(-1)).toBe(1)
    for (let i = 1; i < seen.length; i++) expect(seen[i]).toBeGreaterThanOrEqual(seen[i - 1])
    expect(speeds.some((s) => s === '2 KB/s')).toBe(true)

    // Nothing but the finished file and its kept title (Round 6, item 11) is left: no part, no resume file, no fragment.
    const left = await readdir(dest)
    expect(left).toContain('dQw4w9WgXcQ.video-1080p.mp4')
    expect(left).toContain(`dQw4w9WgXcQ.video-1080p${TITLE_FILE_SUFFIX}`)
    for (const name of left) expect(name).not.toMatch(/\.part\b|\.ytdl$|\.f\d+\./)
    expect(left).toHaveLength(2)
  }, 60_000)

  it('names a second download of the same link by its title: kept beside the file, read back on the cache hit (Round 6, item 11)', async () => {
    const dest = join(dir, 'titled')
    const first = await downloadMedia(request(), tool(), () => undefined, { destDir: dest }).promise
    expect(first.cached).toBe(false)
    expect(first.title).toBe('Fake | Title: "quoted"? *starred*')
    // The same request again, with a command that cannot exist: a cache hit, nothing spawned.
    const second = await downloadMedia(request(), { command: join(dir, 'does-not-exist') }, () => undefined, { destDir: dest }).promise
    expect(second.cached).toBe(true)
    expect(second.path).toBe(first.path)
    expect(second.title).toBe(first.title)
    // The title is inside a file, never in a name: every NAME in the folder is the stem's own characters.
    for (const name of await readdir(dest)) expect(basename(name)).toMatch(/^[A-Za-z0-9._-]+$/)
  }, 60_000)

  it('has the title kept by the time it says it finished: the next download’s cache hit can read it (Round 6 item 11)', async () => {
    const dest = join(dir, 'titled-before-done')
    const outcome = await downloadMedia(request(), tool(), () => undefined, { destDir: dest }).promise
    // Read at once, with no turn of the event loop between: a write still out could not have finished.
    let kept: string | null
    try {
      kept = readFileSync(join(dest, `dQw4w9WgXcQ.video-1080p${TITLE_FILE_SUFFIX}`), 'utf8')
    } catch {
      kept = null
    }
    expect(kept).toBe(outcome.title)
    expect(kept).toBe('Fake | Title: "quoted"? *starred*')
  }, 60_000)

  it('finishes even when the title cannot be kept: a failed write never fails or holds the download', async () => {
    const dest = join(dir, 'title-unwritable')
    // A FOLDER where the title file would go: a real EISDIR on every platform, no permissions needed.
    await mkdir(join(dest, `dQw4w9WgXcQ.video-1080p${TITLE_FILE_SUFFIX}`), { recursive: true })
    const handle = downloadMedia(request(), tool(), () => undefined, { destDir: dest })
    const outcome = await Promise.race([
      handle.promise,
      new Promise<'held'>((done) => setTimeout(() => done('held'), 20_000))
    ])
    expect(outcome).not.toBe('held')
    if (outcome === 'held') return
    expect(outcome.cached).toBe(false)
    expect(outcome.title).toBe('Fake | Title: "quoted"? *starred*')
    expect(await readdir(dest)).toContain('dQw4w9WgXcQ.video-1080p.mp4')
  }, 60_000)

  it('keeps a title with a colon, slashes and 400 characters out of every file name, and reads it back within the cap', async () => {
    const dest = join(dir, 'hostile')
    // yt-dlp prints the title on one line (a line break would end its mark), so the run's title has none; one in the kept file is read as a space (the next test).
    const hostile = `Bride 5:30pm / part\\1 <final>? "yes" | ${'x'.repeat(400)}`
    const first = await downloadMedia(request(), tool({ FAKE_TITLE: hostile }), () => undefined, { destDir: dest }).promise
    expect(first.title).toBe(hostile)
    for (const name of await readdir(dest)) {
      expect(basename(name)).toMatch(/^[A-Za-z0-9._-]+$/)
      expect(name).not.toContain('Bride')
    }
    const again = await downloadMedia(request(), { command: join(dir, 'does-not-exist') }, () => undefined, { destDir: dest }).promise
    expect(again.cached).toBe(true)
    expect(again.title).not.toMatch(/[\n\r\u0000-\u001f]/)
    expect([...(again.title ?? '')].length).toBe(TITLE_MAX_CHARS)
    expect(again.title!.startsWith('Bride 5:30pm / part\\1 <final>? "yes" | x')).toBe(true)
  }, 60_000)

  it('reads no title when its file is missing, empty or only spaces and control characters: today’s name', async () => {
    const dest = join(dir, 'untitled')
    const { mkdir } = await import('node:fs/promises')
    await mkdir(dest, { recursive: true })
    expect(await readTitle(dest, 'abc.video-1080p')).toBeNull()
    await writeFile(join(dest, `abc.video-1080p${TITLE_FILE_SUFFIX}`), '')
    expect(await readTitle(dest, 'abc.video-1080p')).toBeNull()
    await writeFile(join(dest, `abc.video-1080p${TITLE_FILE_SUFFIX}`), ' \n\t\u0007 ')
    expect(await readTitle(dest, 'abc.video-1080p')).toBeNull()
    await writeFile(join(dest, `abc.video-1080p${TITLE_FILE_SUFFIX}`), 'Line one\r\nline two\u2028three')
    expect(await readTitle(dest, 'abc.video-1080p')).toBe('Line one  line two three')
  })

  it('never takes a kept title for media: only the title file there finds nothing', async () => {
    const dest = join(dir, 'title-only')
    const { mkdir } = await import('node:fs/promises')
    await mkdir(dest, { recursive: true })
    for (const stem of ['abc.video-1080p', 'abc.audio-m4a', 'abc.video-1080p.r60000-90000.fast']) {
      await writeFile(join(dest, `${stem}${TITLE_FILE_SUFFIX}`), 'A title')
      expect(await findCached(dest, stem), stem).toBeNull()
    }
  })

  it('does not log the title', async () => {
    const dest = join(dir, 'quiet')
    const seen: string[] = []
    const keep = { log: console.log, warn: console.warn, error: console.error, info: console.info }
    for (const k of ['log', 'warn', 'error', 'info'] as const) console[k] = (...args: unknown[]) => void seen.push(args.map(String).join(' '))
    try {
      await downloadMedia(request(), tool({ FAKE_TITLE: 'A quiet secret title' }), () => undefined, { destDir: dest }).promise
      await downloadMedia(request(), { command: join(dir, 'does-not-exist') }, () => undefined, { destDir: dest }).promise
    } finally {
      Object.assign(console, keep)
    }
    expect(seen.join('\n')).not.toContain('quiet secret')
  }, 60_000)

  it('reuses a finished file instead of spawning anything', async () => {
    const dest = join(dir, 'cached')
    await rm(dest, { recursive: true, force: true })
    const { mkdir } = await import('node:fs/promises')
    await mkdir(dest, { recursive: true })
    await writeFile(join(dest, 'dQw4w9WgXcQ.video-720p.webm'), 'already here')

    let progressCalls = 0
    const handle = downloadMedia(
      request({ quality: '720p' }),
      // A command that cannot exist: if it were spawned, this test would fail.
      { command: join(dir, 'does-not-exist') },
      () => progressCalls++,
      { destDir: dest }
    )
    const outcome = await handle.promise
    expect(outcome.cached).toBe(true)
    expect(outcome.path).toBe(join(dest, 'dQw4w9WgXcQ.video-720p.webm'))
    expect(progressCalls).toBe(1)
  }, 30_000)

  it('does not mistake a partial or a fragment for a finished file', async () => {
    const dest = join(dir, 'partials')
    const { mkdir } = await import('node:fs/promises')
    await mkdir(dest, { recursive: true })
    await writeFile(join(dest, 'abc.video-1080p.f137.mp4'), 'fragment')
    await writeFile(join(dest, 'abc.video-1080p.mp4.part'), 'half')
    await writeFile(join(dest, 'abc.video-1080p.f140.m4a.ytdl'), 'sidecar')
    expect(await findCached(dest, 'abc.video-1080p')).toBeNull()

    await writeFile(join(dest, 'abc.video-1080p.mp4'), 'whole')
    expect(await findCached(dest, 'abc.video-1080p')).toBe(join(dest, 'abc.video-1080p.mp4'))
  })

  it('cancels by killing the process and leaves nothing behind', async () => {
    const dest = join(dir, 'cancel')
    let cancelledAt = -1
    let handle: ReturnType<typeof downloadMedia> | null = null
    handle = downloadMedia(
      request(),
      tool({ FAKE_STEPS: '40', FAKE_DELAY_MS: '100' }),
      (p) => {
        if (cancelledAt === -1 && p > 0) {
          cancelledAt = p
          handle?.cancel()
        }
      },
      { destDir: dest }
    )

    await expect(handle.promise).rejects.toMatchObject({ name: 'CancelledError' })
    expect(cancelledAt).toBeGreaterThan(0)
    expect(cancelledAt).toBeLessThan(0.5)

    // The rule from run.ts: "this job ended" means "there is nothing broken
    // left behind". The .part must already be gone when the promise settles.
    expect(await readdir(dest)).toEqual([])
  }, 60_000)

  it('reports yt-dlp’s own reason on failure, and cleans up', async () => {
    const dest = join(dir, 'fail')
    const handle = downloadMedia(request(), tool({ FAKE_FAIL: '1' }), () => undefined, { destDir: dest })
    await expect(handle.promise).rejects.toThrow(/Video unavailable\. This video is private/)
    expect(await readdir(dest)).toEqual([])
  }, 60_000)

  /*
   * A cut refused at once — a googlevideo 403 on a stream URL, about one
   * sectioned download in ten on the user's links (EFFECTS.md §51) — is run
   * once more, and said with ffmpeg's own reason when it fails again.
   */
  const ranged = (): IngestRequest => request({ range: { startMs: 1000, endMs: 3000 } })
  const runsOf = async (file: string): Promise<number> =>
    (await readFile(file, 'utf8').catch(() => '')).split('\n').filter(Boolean).length

  it('runs a cut that was refused again, with fresh stream URLs, and lands it — refused twice too', async () => {
    for (const times of [1, 2]) {
      const dest = join(dir, `refused-${times}`)
      const runs = join(dir, `refused-${times}.runs`)
      const env = { FAKE_SECTION_403: join(dir, `refused-${times}.count`), FAKE_SECTION_403_TIMES: String(times), FAKE_RUNS: runs }
      const outcome = await downloadMedia(ranged(), tool(env), () => undefined, { destDir: dest }).promise
      expect(basename(outcome.path), `refused ${times}`).toBe('dQw4w9WgXcQ.video-1080p.r1000-3000.fast.mp4')
      expect(await runsOf(runs), `refused ${times}`).toBe(times + 1)
    }
  }, 60_000)

  it('says why a cut refused on every try failed — ffmpeg’s reason, not its stream URL — and cleans up', async () => {
    const dest = join(dir, 'refused-always')
    const runs = join(dir, 'refused-always.runs')
    const env = { FAKE_SECTION_403: join(dir, 'refused-always.count'), FAKE_SECTION_403_TIMES: String(CUT_TRIES), FAKE_RUNS: runs }
    const handle = downloadMedia(ranged(), tool(env), () => undefined, { destDir: dest })
    const error = await handle.promise.then(() => null, (err: unknown) => err)
    expect(error).toBeInstanceOf(Error)
    expect((error as Error).message).toBe('ffmpeg exited with code 1: Server returned 403 Forbidden (access denied)')
    expect(await runsOf(runs)).toBe(CUT_TRIES)
    expect(await readdir(dest)).toEqual([])
  }, 60_000)

  /*
   * A cut's real progress (fine-tuning Round 9, 9.3). yt-dlp says nothing
   * while it cuts, so the row used to stand at 0% to the end; its ffmpeg's
   * own blocks now come down the same pipe. `ranged()` is a fast cut of
   * 1 to 3 s, so 0 to 13 s is fetched: 3.25 s in is a quarter.
   */
  type Said = [number, string | null]
  const block = (outTime: string): string => `frame=1\r\nout_time_us=${outTime}\r\nout_time_ms=${outTime}\r\nspeed=N/A\r\nprogress=continue\r\n`

  it('moves a cut’s bar by its ffmpeg’s own progress: rising, never falling, full only when the file has landed', async () => {
    const said: Said[] = []
    // Before the first frame ffmpeg says N/A or a small negative; a value that goes back must not take the bar with it.
    const text = ['N/A', '-15420', '3250000', '6500000', '6000000', '13000000'].map(block).join('')
    const env = { FAKE_SECTION_PROGRESS: text, FAKE_STEPS: '0' }
    const outcome = await downloadMedia(ranged(), tool(env), (p, s) => said.push([p, s]), { destDir: join(dir, 'cut-progress') }).promise
    // Quarter, half, held short of full while the file is not checked, then done. The `finished` line drops nothing.
    expect(said).toEqual([[0, 'cutting'], [0.25, 'cutting'], [0.5, 'cutting'], [0.99, 'cutting'], [1, null]])
    // The marked lines around ffmpeg's are still read.
    expect(outcome.title).toBe('Fake | Title: "quoted"? *starred*')
    expect(basename(outcome.path)).toBe('dQw4w9WgXcQ.video-1080p.r1000-3000.fast.mp4')
  }, 60_000)

  it('never throws the bar back when a refused cut runs again', async () => {
    const said: Said[] = []
    const text = ['0', '3250000', '6500000'].map(block).join('')
    const env = { FAKE_SECTION_PROGRESS: text, FAKE_STEPS: '0', FAKE_SECTION_403: join(dir, 'refused-moving.count') }
    await downloadMedia(ranged(), tool(env), (p, s) => said.push([p, s]), { destDir: join(dir, 'refused-moving') }).promise
    // The second try starts where the first had got to, and its own first half says nothing new.
    expect(said).toEqual([[0, 'cutting'], [0.25, 'cutting'], [0.5, 'cutting'], [0.5, 'cutting'], [1, null]])
  }, 60_000)

  it('keeps ffmpeg’s progress out of what a refused cut says, when ffmpeg gave no reason of its own', async () => {
    const said: Said[] = []
    const env = {
      FAKE_SECTION_PROGRESS: ['0', '6500000'].map(block).join(''),
      FAKE_SECTION_SILENT: '1',
      FAKE_SECTION_403: join(dir, 'refused-spoken.count'),
      FAKE_SECTION_403_TIMES: String(CUT_TRIES)
    }
    const handle = downloadMedia(ranged(), tool(env), (p, s) => said.push([p, s]), { destDir: join(dir, 'refused-spoken') })
    const error = await handle.promise.then(() => null, (err: unknown) => err)
    // The reason is looked for in the lines before yt-dlp's ERROR (`humanError`): a progress line kept there would be shown as it.
    expect((error as Error).message).toBe('ffmpeg exited with code 1')
    expect(said.every(([p]) => p < 1)).toBe(true)
  }, 60_000)

  it('takes yt-dlp’s own figure for a section when it ever gives one, with the same word', async () => {
    const said: Said[] = []
    await downloadMedia(ranged(), tool({ FAKE_STEPS: '4' }), (p, s) => said.push([p, s]), { destDir: join(dir, 'cut-bytes') }).promise
    expect(said).toEqual([[0, 'cutting'], [0.25, 'cutting'], [0.5, 'cutting'], [0.75, 'cutting'], [0.99, 'cutting'], [1, null]])
  }, 60_000)

  it('moves through a real cut, by the bundled ffmpeg’s own lines, exact and fast', async () => {
    const video = join(dir, 'cut-source.mp4')
    const audio = join(dir, 'cut-source.m4a')
    await run(FFMPEG, ['-hide_banner', '-loglevel', 'error', '-y', '-f', 'lavfi', '-i', 'testsrc2=s=1280x720:r=30:d=30', '-c:v', 'libx264', '-preset', 'ultrafast', '-g', '60', '-pix_fmt', 'yuv420p', video])
    await run(FFMPEG, ['-hide_banner', '-loglevel', 'error', '-y', '-f', 'lavfi', '-i', 'sine=440:d=30', '-c:a', 'aac', audio])
    for (const exact of [true, false]) {
      const said: Said[] = []
      const ask = request({ range: { startMs: 2000, endMs: 28_000 }, exact })
      await downloadMedia(ask, tool({ FAKE_SECTION_VIDEO: video, FAKE_SECTION_AUDIO: audio }), (p, s) => said.push([p, s]), { destDir: join(dir, `real-cut-${exact}`) }).promise
      const told = said.map(([p, s]) => `${p.toFixed(3)} ${s}`).join(', ')
      const moving = said.slice(0, -1)
      expect(said.at(-1), told).toEqual([1, null])
      expect(moving.some(([p]) => p > 0 && p < 1), told).toBe(true)
      expect(moving.every(([p, s]) => p < 1 && s === 'cutting'), told).toBe(true)
      for (let i = 1; i < said.length; i++) expect(said[i][0], told).toBeGreaterThanOrEqual(said[i - 1][0])
    }
  }, 120_000)

  it('does not run again a failure that is not the cut’s', async () => {
    const dest = join(dir, 'private-ranged')
    const runs = join(dir, 'private-ranged.runs')
    const handle = downloadMedia(ranged(), tool({ FAKE_FAIL: '1', FAKE_RUNS: runs }), () => undefined, { destDir: dest })
    await expect(handle.promise).rejects.toThrow(/Video unavailable\. This video is private/)
    expect(await runsOf(runs)).toBe(1)
  }, 60_000)

  it('finds the file itself when yt-dlp does not print where it went', async () => {
    const dest = join(dir, 'noprint')
    const handle = downloadMedia(
      request({ quality: '480p' }),
      tool({ FAKE_NO_PRINT: '1', FAKE_EXT: 'mkv' }),
      () => undefined,
      { destDir: dest }
    )
    const outcome = await handle.promise
    expect(outcome.path).toBe(join(dest, 'dQw4w9WgXcQ.video-480p.mkv'))
  }, 60_000)

  it('removes only its own leftovers, never a sibling download', async () => {
    const dest = join(dir, 'siblings')
    const { mkdir } = await import('node:fs/promises')
    await mkdir(dest, { recursive: true })
    const mine = [
      'abc.video-1080p.mp4.part',
      'abc.video-1080p.f137.mp4',
      'abc.video-1080p.f140.m4a.ytdl',
      'abc.video-1080p.temp.mp4',
      // Format ids are not always numeric — YouTube ships 251-drc, 137-sr and
      // friends, and a cancel used to leave every one of them behind.
      'abc.video-1080p.f251-drc.webm.part',
      'abc.video-1080p.f137-sr.mp4.part',
      // A fragmented format's in-flight fragment nests a second .part.
      'abc.video-1080p.mp4.part-Frag12.part',
      'abc.video-1080p.f137.mp4.part-Frag3.part'
    ]
    const theirs = [
      // Different finished downloads of the SAME video. Cancelling one must
      // never delete another — the ranged ones are the easy mistake, because
      // the stem is a prefix of their names.
      'abc.video-1080p.r60000-90000.mp4',
      'abc.video-1080p.r60000-90000.fast.mp4',
      'abc.video-720p.mp4',
      'abc.audio-m4a.m4a',
      // The kept titles (Round 6, item 11): a cancelled re-download must never delete the first one's name.
      `abc.video-1080p${TITLE_FILE_SUFFIX}`,
      `abc.video-1080p.r60000-90000${TITLE_FILE_SUFFIX}`
    ]
    for (const name of [...mine, ...theirs]) await writeFile(join(dest, name), 'x')

    await removePartials(dest, 'abc.video-1080p')

    expect((await readdir(dest)).sort()).toEqual([...theirs].sort())
  })

  it('removes a caption track of every language deliberately — fr, en and en-orig alike', async () => {
    /*
     * Measured against the regex this replaced (docs/CLIPS.md §7.1): it DELETED
     * `<stem>.fr.json3`, `.fi.vtt` and `.fa.vtt` — `fr`, `fi` and `fa` start
     * with `f`, so the format-id group took them for `f137`-style fragments —
     * and LEFT `<stem>.en.json3` and `<stem>.en-orig.json3` behind. A cancelled
     * caption fetch must leave nothing whatever its language is called.
     */
    const dest = join(dir, 'captions-cleanup')
    const { mkdir } = await import('node:fs/promises')
    await mkdir(dest, { recursive: true })
    const stem = 'dQw4w9WgXcQ-0a1b2c3d.captions'
    const langs = ['fr', 'en', 'en-orig']
    const mine = [
      ...langs.map((l) => `${stem}.${l}.json3`),
      `${stem}.en.json3.part`,
      `${stem}.pt-BR.vtt`,
      `${stem}.es-419.srv3`
    ]
    const theirs = [
      // Another link's captions, and this link's media: not this stem's leftovers.
      'zzzzzzzzzzz-0a1b2c3d.captions.en.json3',
      'dQw4w9WgXcQ.video-1080p.mp4',
      'dQw4w9WgXcQ.video-1080p.r60000-90000.fast.mp4'
    ]
    for (const name of [...mine, ...theirs]) await writeFile(join(dest, name), 'x')

    // One anchored pattern per language, each counted to exactly one file
    // BEFORE the removal, so an empty match afterwards means removed — not
    // "never matched anything".
    const escape = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    const anchored = (lang: string): RegExp => new RegExp(`^${escape(stem)}\\.${escape(lang)}\\.json3$`)
    const before = await readdir(dest)
    for (const lang of langs) expect(before.filter((n) => anchored(lang).test(n)), lang).toHaveLength(1)

    await removePartials(dest, stem)

    const left = await readdir(dest)
    for (const lang of langs) expect(left.filter((n) => anchored(lang).test(n)), lang).toEqual([])
    for (const name of mine) expect(left, name).not.toContain(name)
    for (const name of theirs) expect(left, name).toContain(name)
  })
})
