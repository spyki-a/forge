import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest'
import { mkdir, mkdtemp, readFile, readdir, rm, stat, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { basename, dirname, join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { LinkRuns } from '../../src/main/ingest/meta'
import { listenHandler, sweepAllListen, type ListenDeps } from '../../src/main/ingest/listen'
import type { IngestTool } from '../../src/main/ingest/download'
import { CancelledError } from '../../src/main/ffmpeg/run'
import { linkCacheKey, parseLink } from '@shared/ingest/url'
import { LISTEN_BUSY, LISTEN_STAGING_PREFIX, type HeardWords, type ListenProgress } from '@shared/ingest/listen'
import type { Word } from '@shared/transcript'

/*
 * "Transcribe with Whisper" for a link, main's half (src/main/ingest/listen.ts;
 * the clip maker's lane 2, piece 3), end to end against the FAKE yt-dlp
 * (tests/fixtures/fake-yt-dlp.mjs) and a fake transcription: the handler is
 * the very function ipc.ts registers, so this runs the request's check, the
 * gate, the one-press-at-a-time rule, the real spawn (through downloadMedia),
 * the cancel at each stage and the removal of the sound. Nothing reaches a
 * network or the AI helper; every word is made up.
 *
 * The fake writes a 100 000-byte placeholder as the "sound" (its default
 * download) and records its own argv here, so the argv is the one the tool
 * really received.
 */

const FAKE = resolve(__dirname, '../fixtures/fake-yt-dlp.mjs')
const URL = 'https://www.youtube.com/watch?v=MadeUpTalk8'
const OTHER = 'https://www.youtube.com/watch?v=MadeUpTalk9'
const LINK = parseLink(URL)!
const LINK_KEY = linkCacheKey(LINK)
/** The fake's own title, with every character Windows forbids in a name. */
const TITLE = 'Fake | Title: "quoted"? *starred*'

let dir = ''
let savedUserData: string | undefined
let runs = 0

beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), 'forge-listen-'))
  savedUserData = process.env.FORGE_TEST_USERDATA
  process.env.FORGE_TEST_USERDATA = join(dir, 'userData')
})

afterAll(async () => {
  if (savedUserData === undefined) delete process.env.FORGE_TEST_USERDATA
  else process.env.FORGE_TEST_USERDATA = savedUserData
  await rm(dir, { recursive: true, force: true }).catch(() => undefined)
})

/** Each test's own cache root and argv file. */
let root = ''
let argvFile = ''
beforeEach(async () => {
  runs++
  root = join(dir, `case-${runs}`)
  argvFile = join(root, 'argv.jsonl')
  await mkdir(root, { recursive: true })
})

/** The link's cache folder, as `urlCacheDir` names it under this test's root. */
const dirFor = (linkKey: string): string => join(root, 'url', linkKey)

/** The fake, recording the argv it was given (one JSON line per run) before it plays its part. */
function tool(env: Record<string, string> = {}): IngestTool {
  const assignments = Object.entries(env).map(([k, v]) => `process.env.${k}=${JSON.stringify(v)};`)
  const record = `const fs=await import('node:fs');fs.appendFileSync(${JSON.stringify(argvFile)},JSON.stringify(process.argv.slice(1))+'\\n');`
  return {
    command: process.execPath,
    prefixArgs: ['--input-type=module', '-e', `${assignments.join('')}${record}await import(${JSON.stringify(pathToFileURL(FAKE).href)});`, '--']
  }
}

async function argvs(): Promise<string[][]> {
  try {
    return (await readFile(argvFile, 'utf8'))
      .split('\n')
      .filter(Boolean)
      .map((l) => JSON.parse(l) as string[])
  } catch {
    return []
  }
}

/** Every entry left under the link's cache folder, at any depth. */
async function leftIn(linkKey = LINK_KEY): Promise<string[]> {
  const entries = await readdir(dirFor(linkKey), { recursive: true }).catch(() => [] as string[])
  return entries.map(String)
}

const word = (index: number, text: string, startMs: number): Word => ({ index, text, startMs, endMs: startMs + 300, confidence: 0.9 })
const HEARD: HeardWords = {
  language: 'en',
  durationMs: 20_000,
  model: 'faster-whisper/small/int8',
  words: [word(0, 'zor', 61_000), word(1, 'plim', 61_400), word(2, 'tavek.', 61_800)]
}

async function until(check: () => boolean | Promise<boolean>, ms: number, what: string): Promise<void> {
  const stop = Date.now() + ms
  while (!(await check())) {
    if (Date.now() > stop) throw new Error(`timed out waiting for ${what}`)
    await new Promise((r) => setTimeout(r, 10))
  }
}

interface Seen {
  progress: ListenProgress[]
  transcribed: { path: string; initialPrompt?: string; existed: boolean; size: number }[]
  ready: number
  tools: number
}

function harness(options: {
  env?: Record<string, string>
  ready?: () => Promise<void>
  transcribe?: ListenDeps['transcribe']
  runs?: LinkRuns
} = {}): { handler: ReturnType<typeof listenHandler>; seen: Seen } {
  const seen: Seen = { progress: [], transcribed: [], ready: 0, tools: 0 }
  const handler = listenHandler(options.runs ?? new LinkRuns(), {
    findTool: async () => {
      seen.tools++
      return tool(options.env)
    },
    ready: async () => {
      seen.ready++
      await (options.ready ?? (async () => undefined))()
    },
    transcribe:
      options.transcribe ??
      (async (request, _signal, onProgress) => {
        const s = await stat(request.path).catch(() => null)
        seen.transcribed.push({ ...request, existed: s !== null, size: s?.size ?? 0 })
        onProgress(0.5)
        return HEARD
      }),
    onProgress: (update) => seen.progress.push(update),
    dirFor
  })
  return { handler, seen }
}

/** A Windows-legal file name: none of `< > : " | ? *`, no trailing dot or space, not a reserved name. */
function windowsLegal(name: string): boolean {
  return !/[<>:"|?*\\/]/.test(name) && !/[. ]$/.test(name) && !/^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i.test(name)
}

describe('ingest:listen through the fake yt-dlp', () => {
  it('downloads the sound only, into a staging folder of the link’s own, hands it to the transcription and answers the link’s words', async () => {
    const { handler, seen } = harness({ env: { FAKE_EXT: 'm4a' } })
    const t = await handler.listen({ url: URL, initialPrompt: 'Zorvath' })

    // The words, in the link's own time, keyed and named as a caption track's transcript is, the speech model's name kept.
    expect(t.assetId).toBe(`url:${LINK_KEY}`)
    expect(t.model).toBe('faster-whisper/small/int8')
    expect(t.words.map((w) => [w.text, w.startMs])).toEqual([['zor', 61_000], ['plim', 61_400], ['tavek.', 61_800]])

    // The argv the tool received: the Audio kind's m4a, the whole video, the canonical link.
    const [argv, ...more] = await argvs()
    expect(more).toHaveLength(0)
    const x = argv.indexOf('-x')
    expect(argv.slice(x, x + 3)).toEqual(['-x', '--audio-format', 'm4a'])
    expect(argv).not.toContain('--download-sections')
    expect(argv).toContain(LINK.url)
    const into = argv[argv.indexOf('-P') + 1]
    expect(basename(dirname(into))).toBe(LINK_KEY)
    expect(basename(into).startsWith(LISTEN_STAGING_PREFIX)).toBe(true)
    expect(argv[argv.indexOf('-o') + 1]).toBe(`${LINK.key}.audio-m4a.%(ext)s`)

    // The file handed to the transcription: there when it was read, named from the link's key, never the title.
    expect(seen.transcribed).toHaveLength(1)
    const heard = seen.transcribed[0]
    expect(heard.existed).toBe(true)
    expect(heard.size).toBeGreaterThan(0)
    expect(heard.initialPrompt).toBe('Zorvath')
    const name = basename(heard.path)
    expect(name).toBe(`${LINK.key}.audio-m4a.m4a`)
    expect(windowsLegal(name)).toBe(true)
    for (const piece of ['Fake', 'Title', 'quoted', 'starred']) expect(name).not.toContain(piece)
    expect(TITLE).toContain('Fake')
    expect(dirname(heard.path)).toBe(into)

    // The sound is gone, staging folder and all, by the time the press answered.
    expect(await leftIn()).toEqual([])

    // The two stages, in order: the sound, then the words.
    const stages = seen.progress.map((p) => p.stage)
    expect(stages[0]).toBe('sound')
    expect(stages.lastIndexOf('sound')).toBeLessThan(stages.indexOf('words'))
    expect(seen.progress.some((p) => p.stage === 'sound' && p.progress !== null && p.progress > 0)).toBe(true)
    expect(seen.progress.some((p) => p.stage === 'words' && p.progress === 0.5)).toBe(true)
    expect(seen.progress.every((p) => p.linkKey === LINK_KEY)).toBe(true)
  }, 60_000)

  it('asks the gate BEFORE anything is fetched: a refused gate finds no yt-dlp, runs nothing and leaves nothing', async () => {
    const { handler, seen } = harness({ ready: async () => Promise.reject(new Error('The speech model is not downloaded yet')) })
    await expect(handler.listen({ url: URL })).rejects.toThrow('The speech model is not downloaded yet')
    expect(seen.ready).toBe(1)
    expect(seen.tools).toBe(0)
    expect(await argvs()).toEqual([])
    expect(seen.transcribed).toEqual([])
    expect(seen.progress).toEqual([])
    expect(await leftIn()).toEqual([])
  }, 60_000)

  it('removes the sound when the download fails, and never transcribes', async () => {
    const { handler, seen } = harness({ env: { FAKE_FAIL: '1' } })
    await expect(handler.listen({ url: URL })).rejects.toThrow(/Video unavailable/)
    expect(seen.transcribed).toEqual([])
    expect((await argvs()).length).toBe(1)
    expect(await leftIn()).toEqual([])
  }, 60_000)

  it('removes the sound when the transcription fails, after it was downloaded and read', async () => {
    let path = ''
    const { handler } = harness({
      transcribe: async (request) => {
        path = request.path
        expect((await stat(request.path)).size).toBeGreaterThan(0)
        throw new Error('made-up: the helper stopped')
      }
    })
    await expect(handler.listen({ url: URL })).rejects.toThrow('made-up: the helper stopped')
    expect(path).not.toBe('')
    await expect(stat(path)).rejects.toThrow()
    expect(await leftIn()).toEqual([])
  }, 60_000)

  it('stops during the sound: the download killed, its partials and the folder gone, nothing transcribed, CancelledError', async () => {
    const { handler, seen } = harness({ env: { FAKE_DELAY_MS: '400', FAKE_STEPS: '40' } })
    const pressed = handler.listen({ url: URL })
    const outcome = pressed.then(
      () => 'resolved',
      (err: unknown) => err
    )
    await until(() => seen.progress.some((p) => p.stage === 'sound' && (p.progress ?? 0) > 0), 20_000, 'the sound downloading')
    expect((await leftIn()).some((e) => e.endsWith('.part'))).toBe(true)
    const started = Date.now()
    handler.cancel({ url: URL })
    const err = await outcome
    expect(err).toBeInstanceOf(CancelledError)
    // The kill, not the download's end: forty steps of 400 ms would take sixteen seconds.
    expect(Date.now() - started).toBeLessThan(8_000)
    expect(seen.transcribed).toEqual([])
    expect(seen.progress.some((p) => p.stage === 'words')).toBe(false)
    expect(await leftIn()).toEqual([])
  }, 60_000)

  it('stops during the gate: nothing fetched once the gate answers, no sound stage, CancelledError', async () => {
    let entered: () => void = () => undefined
    const inGate = new Promise<void>((r) => (entered = r))
    let release: () => void = () => undefined
    const held = new Promise<void>((r) => (release = r))
    const { handler, seen } = harness({
      ready: async () => {
        entered()
        await held
      }
    })
    const outcome = handler.listen({ url: URL }).then(
      () => 'resolved',
      (err: unknown) => err
    )
    await inGate
    handler.cancel({ url: URL })
    // The gate answers "ready" AFTER the Stop: the press must still not go on.
    release()
    expect(await outcome).toBeInstanceOf(CancelledError)
    expect(seen.tools).toBe(0)
    expect(await argvs()).toEqual([])
    expect(seen.progress.some((p) => p.stage === 'sound')).toBe(false)
    expect(seen.transcribed).toEqual([])
    expect(await leftIn()).toEqual([])
  }, 60_000)

  it('a gate that gives up because of the Stop (the helper’s own "Cancelled") is a stop, not a failure', async () => {
    let entered: () => void = () => undefined
    const inGate = new Promise<void>((r) => (entered = r))
    let fail: (e: Error) => void = () => undefined
    const { handler, seen } = harness({
      ready: () =>
        new Promise<void>((_r, reject) => {
          fail = reject
          entered()
        })
    })
    const outcome = handler.listen({ url: URL }).then(
      () => 'resolved',
      (err: unknown) => err
    )
    await inGate
    handler.cancel({ url: URL })
    fail(new Error('Cancelled'))
    expect(await outcome).toBeInstanceOf(CancelledError)
    expect(seen.tools).toBe(0)
    expect(await argvs()).toEqual([])
  }, 60_000)

  it('stops between the stages: the sound downloaded, the Stop before the words, nothing transcribed, the sound gone', async () => {
    /*
     * The download reports 1 three times with two steps (download.ts and
     * shared/ingest/progress.ts): the last step's line, the "finished" line
     * (the high-water mark, 1), and the close handler's own onProgress(1)
     * just before it resolves, after the process has exited. The Stop lands
     * on that third one, so the download's promise resolves anyway and only
     * the check between the stages stands between the Stop and the words.
     * (A Stop on an earlier one would kill a live process and test the
     * download's own cancel instead: the count is asserted below.)
     */
    let ones = 0
    let handler: ReturnType<typeof listenHandler> | null = null
    const made = harness({ env: { FAKE_STEPS: '2' } })
    handler = made.handler
    const seen = made.seen
    const original = seen.progress.push.bind(seen.progress)
    seen.progress.push = (...updates: ListenProgress[]): number => {
      for (const u of updates) {
        if (u.stage === 'sound' && u.progress === 1 && ++ones === 3) handler?.cancel({ url: URL })
      }
      return original(...updates)
    }
    const outcome = await handler.listen({ url: URL }).then(
      () => 'resolved',
      (err: unknown) => err
    )
    expect(ones).toBe(3)
    expect(outcome).toBeInstanceOf(CancelledError)
    expect(seen.transcribed).toEqual([])
    expect(seen.progress.some((p) => p.stage === 'words')).toBe(false)
    expect((await argvs()).length).toBe(1)
    expect(await leftIn()).toEqual([])
  }, 60_000)

  it('stops during the words: the transcription’s signal aborted, the sound gone, CancelledError', async () => {
    let aborted = false
    let reached: () => void = () => undefined
    const inWords = new Promise<void>((r) => (reached = r))
    const { handler } = harness({
      transcribe: (request, signal) =>
        new Promise<HeardWords>((_resolve, reject) => {
          reached()
          signal.addEventListener('abort', () => {
            aborted = true
            // The helper's own cancel, as the client rejects it.
            reject(new Error('Cancelled'))
          })
        })
    })
    const outcome = handler.listen({ url: URL }).then(
      () => 'resolved',
      (err: unknown) => err
    )
    await inWords
    expect((await leftIn()).some((e) => e.endsWith('.m4a') || e.endsWith('.mp4'))).toBe(true)
    handler.cancel({ url: URL })
    expect(await outcome).toBeInstanceOf(CancelledError)
    expect(aborted).toBe(true)
    expect(await leftIn()).toEqual([])
  }, 60_000)

  it('refuses a press for another link while one runs, and lets the same link’s press replace its own', async () => {
    const shared = new LinkRuns()
    const releases: (() => void)[] = []
    const { handler } = harness({
      runs: shared,
      transcribe: (_request, signal) =>
        new Promise<HeardWords>((resolveWords, reject) => {
          releases.push(() => resolveWords(HEARD))
          signal.addEventListener('abort', () => reject(new Error('Cancelled')))
        })
    })
    const first = handler.listen({ url: URL }).then(
      () => 'resolved',
      (err: unknown) => err
    )
    await until(() => releases.length === 1, 20_000, 'the first press reaching the words')
    // Another link: refused at once, nothing run for it (raced, so a press that ran instead fails here rather than hanging).
    const refused = await Promise.race([
      handler.listen({ url: OTHER }).then(
        () => 'resolved',
        (err: unknown) => err
      ),
      new Promise((r) => setTimeout(() => r('still running after 2 s'), 2_000))
    ])
    expect(refused).toBeInstanceOf(Error)
    expect((refused as Error).message).toBe(LISTEN_BUSY)
    expect((await argvs()).length).toBe(1)
    expect(await leftIn(linkCacheKey(parseLink(OTHER)!))).toEqual([])
    // The same link again: the first is stopped and the second runs.
    const second = handler.listen({ url: URL })
    expect(await first).toBeInstanceOf(CancelledError)
    await until(() => releases.length === 2, 20_000, 'the second press reaching the words')
    releases[1]()
    expect((await second).words).toHaveLength(3)
    expect(await leftIn()).toEqual([])
    // Once it has ended, another link is welcome.
    const other = handler.listen({ url: OTHER })
    await until(() => releases.length === 3, 20_000, 'the other link’s press reaching the words')
    releases[2]()
    expect((await other).assetId).toBe(`url:${linkCacheKey(parseLink(OTHER)!)}`)
  }, 60_000)

  it('names the sound from the link’s key on a generic link whose path holds Windows’ forbidden and reserved pieces', async () => {
    const odd = 'https://example.com/CON/a:b?c="d"'
    const parsed = parseLink(odd)!
    const { handler, seen } = harness({ env: { FAKE_EXT: 'm4a' } })
    await handler.listen({ url: odd })
    expect(seen.transcribed).toHaveLength(1)
    const name = basename(seen.transcribed[0].path)
    expect(windowsLegal(name)).toBe(true)
    expect(name).toBe(`${parsed.key}.audio-m4a.m4a`)
    expect(await leftIn(linkCacheKey(parsed))).toEqual([])
  }, 60_000)

  it('sweeps, at start, every press’s leftover sound in every link’s folder, and nothing else', async () => {
    const urlRoot = join(root, 'url')
    const keep: string[] = []
    for (const key of ['made-up-link-a', 'made-up-link-b']) {
      const leftover = join(urlRoot, key, `${LISTEN_STAGING_PREFIX}abc123`)
      await mkdir(leftover, { recursive: true })
      await writeFile(join(leftover, `${key}.audio-m4a.m4a`), 'made-up sound')
      const track = join(urlRoot, key, `${key}.captions.en-orig.json3`)
      await writeFile(track, '{}')
      keep.push(track)
    }
    // A stray file at the root is not a link's folder: left alone, and no failure.
    await writeFile(join(urlRoot, 'stray.txt'), 'x')
    await sweepAllListen(urlRoot)
    for (const key of ['made-up-link-a', 'made-up-link-b']) {
      expect(await readdir(join(urlRoot, key))).toEqual([`${key}.captions.en-orig.json3`])
    }
    expect((await readdir(urlRoot)).sort()).toEqual(['made-up-link-a', 'made-up-link-b', 'stray.txt'])
    // A missing root is nothing to sweep.
    await expect(sweepAllListen(join(root, 'no-such-folder'))).resolves.toBeUndefined()
  }, 60_000)

  it('sweeps what an earlier press of the link left (a quit mid-press) before it downloads', async () => {
    const leftover = join(dirFor(LINK_KEY), `${LISTEN_STAGING_PREFIX}old`)
    await mkdir(leftover, { recursive: true })
    await writeFile(join(leftover, `${LINK.key}.audio-m4a.m4a`), 'made-up sound')
    // A caption track of the link, an earlier fetch's, is not this press's to touch.
    const track = join(dirFor(LINK_KEY), `${LINK_KEY}.captions.en-orig.json3`)
    await writeFile(track, '{}')
    const { handler } = harness()
    await handler.listen({ url: URL })
    expect(await leftIn()).toEqual([basename(track)])
  }, 60_000)
})
