import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { existsSync } from 'node:fs'
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { plainError } from '@shared/errorText'
import { parseMeta } from '@shared/ingest/args'
import { transcriptFromTracks } from '@shared/ingest/captions'
import type { ReadProblem } from '@shared/talk'
import { chapterParts, talkLines } from '@shared/talkText'
import type { IngestTool } from '../../src/main/ingest/download'
import { createLinkTool, type FreshDeps, type LinkTool, type LinkToolChoice } from '../../src/main/ingest/fresh'
import { LinkRuns, metaHandler } from '../../src/main/ingest/meta'
import { createReader } from '../../src/main/phone/reader'
import { readVideo, talkOf } from '../../src/main/phone/video'

/*
 * A video id from the phone to its words, against the fake yt-dlp: the app's
 * own runs and parsers, a folder of the phone's, made-up words. Each refusal
 * must come from the details alone: a captions run on a live stream had not
 * ended after six minutes.
 */

const FAKE = resolve(__dirname, '../fixtures/fake-yt-dlp.mjs')
const ID = 'dQw4w9WgXcQ'

let dir = ''
let folder = ''
let runs = ''
beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), 'forge-phone-'))
})
afterAll(() => rm(dir, { recursive: true, force: true }))
let nth = 0
beforeEach(() => {
  folder = join(dir, `phone${++nth}`)
  runs = join(dir, `runs${nth}.jsonl`)
})

/** The fake, writing down what each run of it was given. */
function tool(env: Record<string, string> = {}): IngestTool {
  const assignments = Object.entries(env).map(([k, v]) => `process.env.${k}=${JSON.stringify(v)};`)
  return {
    command: process.execPath,
    prefixArgs: [
      '--input-type=module',
      '-e',
      `import { appendFileSync } from 'node:fs';appendFileSync(${JSON.stringify(runs)}, JSON.stringify(process.argv.slice(1)) + '\\n');${assignments.join('')}await import(${JSON.stringify(pathToFileURL(FAKE).href)});`,
      '--'
    ]
  }
}
const ranWith = async (): Promise<string[][]> =>
  existsSync(runs) ? (await readFile(runs, 'utf8')).trim().split('\n').map((line) => JSON.parse(line) as string[]) : []
const DAY = 86_400_000
const copy = (env: Record<string, string>, version = 'old'): LinkToolChoice => ({ tool: tool(env), source: 'managed', version })
/** The app's own link tool over the fake: fetched `days` ago, and `newer` is what GitHub gives, or says. `why`: what each fetch was for. */
function linkTool(found: LinkToolChoice | Error, { days = 1, newer = new Error('GitHub answered 503') }: { days?: number; newer?: LinkToolChoice | Error } = {}): LinkTool & { why: string[] } {
  const why: string[] = []
  let there = found
  let fetchedAt = Date.now() - days * DAY
  const deps: FreshDeps = {
    find: async () => (there instanceof Error ? Promise.reject(there) : there),
    refresh: async (_message, _signal, what) => {
      why.push(what)
      if (newer instanceof Error) throw newer
      fetchedAt = Date.now()
      return (there = newer)
    },
    manifest: async () => ({ version: there instanceof Error ? null : there.version, fetchedAt: new Date(fetchedAt).toISOString() }),
    now: Date.now
  }
  return Object.assign(createLinkTool(deps), { why })
}
/** A copy that YouTube still answers, or refuses for the video's own reason: the newest there is. */
const read = (env: Record<string, string>, signal?: AbortSignal): ReturnType<typeof readVideo> => {
  const own = copy(env)
  return readVideo(ID, { folder, linkTool: linkTool(own, { newer: own }) }, signal)
}
const left = (): Promise<string[]> => readdir(folder).catch(() => [])

/** An automatic track of made-up words, with the tags YouTube puts in for a laugh and for applause. */
const TRACK = {
  wireMagic: 'pb3',
  events: [
    { tStartMs: 0, dDurationMs: 60_000, id: 1, wpWinPosId: 1, wsWinStyleId: 1 },
    ...['bread is a slow friend', 'and salt is a quick one', '[laughter]', 'we came back in spring', '[हंसी]', 'thank you all'].flatMap((text, i) => [
      { tStartMs: 1000 + i * 3000, dDurationMs: 3000, wWinId: 1, segs: text.split(' ').map((w, k) => (k === 0 ? { utf8: w, acAsrConf: 0 } : { utf8: ` ${w}`, tOffsetMs: k * 200, acAsrConf: 0 })) },
      { tStartMs: 3900 + i * 3000, dDurationMs: 100, wWinId: 1, aAppend: 1, segs: [{ utf8: '\n' }] }
    ])
  ]
}

describe('a video that can be read', () => {
  it('gives its words, chapters, replay graph and laughter, by two runs, and leaves no file', async () => {
    const track = join(dir, 'track.json3')
    await writeFile(track, JSON.stringify(TRACK))
    const meta = { language: 'en', live_status: 'not_live', availability: 'public', title: 'The baker', heatmap: [{ start_time: 0, end_time: 2, value: 1 }, { start_time: 2, end_time: 4, value: 0.4 }] }
    const result = await read({ FAKE_META: JSON.stringify(meta), FAKE_JSON3: track })
    if (!result.ok) throw new Error(result.why)
    const { talk } = result
    expect(talk).toMatchObject({
      v: 1,
      id: ID,
      title: 'The baker',
      channel: 'Fake channel',
      length: 213,
      chapters: [{ start: 0, end: 60, name: 'Opening' }, { start: 60, end: 213, name: 'The rest' }],
      replays: [{ start: 0, end: 2, value: 1 }, { start: 2, end: 4, value: 0.4 }],
      laughs: [7, 13],
      claps: []
    })
    const words = talk.lines.map((l) => l.text).join(' ')
    expect(words).toContain('bread is a slow friend')
    expect(words).toContain('thank you all')
    // A laugh is a mark, not a word: the app's own parser takes it out, and that stays so.
    expect(words).not.toMatch(/\[|laughter/)
    expect(talk.lines).toEqual(talkLines(talk.lines.map((l) => ({ ...l }))))

    const given = await ranWith()
    expect(given).toHaveLength(2)
    // The id is all of the link that is used, and both runs say so.
    for (const argv of given) expect(argv.filter((a) => a.startsWith('http'))).toEqual([`https://www.youtube.com/watch?v=${ID}`])
    expect(await left()).toEqual([])
  })

  it('what a crash left of an earlier read goes, and nothing else of the phone\'s', async () => {
    await mkdir(join(folder, 'reading-old123'), { recursive: true })
    await writeFile(join(folder, 'reading-old123', 'words.json3'), 'x')
    await writeFile(join(folder, 'phone.json'), '{}')
    expect((await read({})).ok).toBe(true)
    expect(await left()).toEqual(['phone.json'])
  })
})

/** What `talkOf` is handed: details, and tracks that are on the disk. */
async function talkFrom(details: object, tracks: [string, 'asr' | 'lines', object][] = [['en-orig', 'asr', TRACK]]): ReturnType<typeof talkOf> {
  const files = await Promise.all(tracks.map(async ([key, kind, json]) => {
    const path = join(dir, `${++nth}.${key}.json3`)
    await writeFile(path, JSON.stringify(json))
    return { key, kind, path, json }
  }))
  const meta = { ...parseMeta(JSON.stringify({ id: ID, title: 'The baker', duration: 600, language: 'en', ...details })), hasCaptions: true }
  return talkOf(ID, meta, { linkKey: 'x', keys: ['en', 'en-orig'], tracks: files, transcript: transcriptFromTracks(files, 'x', 'en') })
}

describe('what a talk is made of', () => {
  it('a chapter without a name has none: not the one yt-dlp gives it, and it joins the next as nothing', async () => {
    const chapters = [{ start_time: 0, end_time: 30, title: '<Untitled Chapter 1>' }, { start_time: 30, end_time: 300, title: 'The oven' }, { start_time: 300, end_time: 600, title: 'The salt' }]
    const talk = await talkFrom({ chapters })
    expect(talk.chapters.map((c) => c.name)).toEqual(['', 'The oven', 'The salt'])
    const long = { ...talk, lines: Array.from({ length: 30 }, (_, i) => ({ start: i * 20, end: i * 20 + 19, text: `line ${i}` })) }
    expect(chapterParts(long).map((part) => part.name)).toEqual(['The oven', 'The salt'])
    expect(chapterParts({ ...long, chapters: talk.chapters.map((c, i) => ({ ...c, start: i * 200, end: i * 200 + 200 })) }).map((part) => part.name)).toEqual([null, 'The oven', 'The salt'])
  })

  it('the laughs are the automatic track\'s, though one made by hand comes first', async () => {
    const byHand = { events: [{ tStartMs: 0, dDurationMs: 4000, segs: [{ utf8: 'Bread is a slow friend. [laughter]' }] }] }
    expect((await talkFrom({}, [['en', 'lines', byHand], ['en-orig', 'asr', TRACK]])).laughs).toEqual([7, 13])
    expect((await talkFrom({}, [['en', 'lines', byHand]])).laughs).toEqual([0])
  })
})

describe('captions made to be too much', () => {
  const words = async (json: object): Promise<Record<string, string>> => {
    const track = join(dir, `much${++nth}.json3`)
    await writeFile(track, JSON.stringify(json))
    return { FAKE_JSON3: track }
  }
  const caption = (utf8: string, i = 0): object => ({ tStartMs: i * 1000, dDurationMs: 900, segs: [{ utf8 }] })

  it('a file over 8 MB is not read, and a talk over 600,000 characters is not kept', async () => {
    const line = 'bread and salt and water and the time they take '.repeat(10)
    const events = (n: number): object => ({ events: Array.from({ length: n }, (_, i) => caption(line, i)) })
    expect(await read(await words({ ...events(1), junk: 'x'.repeat(8 * 1024 * 1024) }))).toEqual({ ok: false, why: 'tooMuch' })
    expect(await read(await words(events(1300)))).toEqual({ ok: false, why: 'tooMuch' })
    expect((await read(await words(events(1100)))).ok).toBe(true)
    expect(await left()).toEqual([])
  })

  it('200,000 brackets that never close are read in under a second, and stay words', async () => {
    const json = { events: [caption(`Good morning everybody ${'['.repeat(200_000)}`), caption('[Music] and [laughter] then [', 10)] }
    const began = performance.now()
    const talk = await talkFrom({}, [['en', 'lines', json]])
    expect(performance.now() - began).toBeLessThan(1000)
    expect(talk.lines[0].text).toMatch(/^Good morning everybody\[{200000}/)
    expect(talk.lines.map((l) => l.text).join(' ')).toMatch(/and then\[$/)
    expect(talk.laughs).toEqual([10])
  })
})

describe('a video that cannot', () => {
  const none = { duration: null, language: null, chapters: null }
  const refused = (why: string): Record<string, string> => ({ FAKE_META: JSON.stringify(none), FAKE_SUBS: '', FAKE_WARN: `WARNING: [youtube] ${ID}: ${why}` })
  const meta = (patch: object): Record<string, string> => ({ FAKE_META: JSON.stringify(patch) })

  it.each<[string, Record<string, string>, ReadProblem]>([
    // Both exit 0 with an empty set of details: this read as "no captions".
    ['private', refused("Private video. Sign in if you've been granted access to this video"), 'gone'],
    ['removed', refused('Video unavailable. This video has been removed by the uploader'), 'gone'],
    ['never there', refused('Video unavailable'), 'gone'],
    ['age-limited', { ...meta({ availability: 'needs_auth' }), FAKE_SUBS: '' }, 'signIn'],
    ['for members', { ...meta({ availability: 'subscriber_only' }), FAKE_SUBS: '' }, 'signIn'],
    ['paid for', meta({ availability: 'premium_only' }), 'signIn'],
    ['live, with the length one really gave', meta({ live_status: 'is_live', duration: 121_000_000 }), 'live'],
    ['live, with no length', meta({ live_status: 'is_live', duration: null }), 'live'],
    ['about to begin', meta({ live_status: 'is_upcoming', duration: null }), 'live'],
    ['just over', meta({ live_status: 'post_live' }), 'live'],
    ['without captions', { FAKE_SUBS: '' }, 'noCaptions'],
    ['in no language YouTube names', meta({ language: null }), 'noLanguage'],
    ['refused by a check for a person', { FAKE_FAIL: '1', FAKE_ERROR: `ERROR: [youtube] ${ID}: Sign in to confirm you’re not a bot.` }, 'busy'],
    ['refused by too many asks', { FAKE_FAIL: '1', FAKE_ERROR: `ERROR: [youtube] ${ID}: HTTP Error 429: Too Many Requests` }, 'busy'],
    ['out of reach', { FAKE_FAIL: '1', FAKE_ERROR: `ERROR: [youtube] ${ID}: Unable to download API page: <urlopen error [Errno 8] nodename nor servname provided, or not known>` }, 'offline'],
    // By the newest yt-dlp there is, so "could not get the newest copy" would not be true.
    ['refused, and nobody knows why', { FAKE_FAIL: '1', FAKE_ERROR: `ERROR: [youtube] ${ID}: Unable to extract initial player response` }, 'gone'],
    ['refused, and nobody knows why, said as a warning', refused('Failed to extract any player response'), 'gone']
  ])('%s: its own reason, from the details alone', async (_name, env, why) => {
    const result = await read(env)
    expect(result).toMatchObject({ ok: false, why })
    expect(await ranWith()).toHaveLength(1)
    expect(await left()).toEqual([])
  })

  it('over four hours: too long, and how long it is', async () => {
    expect(await read(meta({ duration: 5 * 3600 }))).toEqual({ ok: false, why: 'long', length: 5 * 3600 })
    expect(await ranWith()).toHaveLength(1)
    expect((await read(meta({ duration: 4 * 3600 }))).ok).toBe(true)
  })

  it('whose captions are refused after its details came', async () => {
    expect(await read({ FAKE_SUB_FAIL: 'en,en-orig,en-US,en-US-orig' })).toEqual({ ok: false, why: 'busy' })
    expect(await left()).toEqual([])
  })

  it('something that is no id is not given to yt-dlp at all', async () => {
    for (const id of ['', 'short', `${ID}x`, '--exec=ls 12', 'https://youtu.be/dQw4w9WgXcQ', '../../../etc']) {
      expect(await readVideo(id, { folder, linkTool: linkTool(copy({})) })).toEqual({ ok: false, why: 'unknown' })
    }
    expect(await ranWith()).toEqual([])
  })
})

/*
 * The owner's word (2026-12-25): a link from the phone may fetch yt-dlp or a
 * newer copy, by the rules of a link pressed in the window (ytdlpFresh.test.ts).
 */
describe('yt-dlp itself', () => {
  const TOO_OLD = { FAKE_FAIL: '1', FAKE_ERROR: `ERROR: [youtube] ${ID}: Unable to extract initial player response` }
  const reader = (tool: LinkTool): ReturnType<typeof createReader> => createReader({ folder, linkTool: tool })

  it('a stale copy: a newer one is fetched once, and then the video is read with it', async () => {
    const tool = linkTool(copy(TOO_OLD), { days: 15, newer: copy({}, 'new') })
    expect((await reader(tool).readTalk(ID)).ok).toBe(true)
    expect((await reader(tool).readTalk(ID)).ok).toBe(true)
    expect(tool.why).toEqual(['stale'])
  })

  it('a stale copy that still works, and no internet for a newer one: read all the same', async () => {
    const tool = linkTool(copy({}), { days: 15 })
    expect((await reader(tool).readTalk(ID)).ok).toBe(true)
    expect(tool.why).toEqual(['stale'])
  })

  it('too old for YouTube though fetched last week: a newer one is fetched, and reads it', async () => {
    const tool = linkTool(copy(TOO_OLD), { days: 7, newer: copy({}, 'new') })
    expect((await reader(tool).readTalk(ID)).ok).toBe(true)
    expect(tool.why).toEqual(['failed'])
  })

  it.each([
    ['none there', () => new Error('Downloads need yt-dlp, and it could not be fetched'), 1, 0],
    ['too old for YouTube', () => copy(TOO_OLD), 7, 1],
    ['stale, and too old for YouTube', () => copy(TOO_OLD), 15, 1]
  ])('%s, and a newer one is not to be had: that is said', async (_name, found, days, ran) => {
    expect(await reader(linkTool(found(), { days })).readTalk(ID)).toEqual({ ok: false, why: 'tool' })
    expect(await ranWith()).toHaveLength(ran)
    expect(await left()).toEqual([])
  })
})

describe('a yt-dlp that never ends', () => {
  it.each([
    ['its details', { FAKE_HOLD_MS: '60000' }, { meta: 5000, captions: 60_000 }, 1],
    ['its captions', { FAKE_DELAY_MS: '60000' }, { meta: 60_000, captions: 5000 }, 2]
  ])('at %s: ended after its time, and called slow', async (_name, env, limits, run) => {
    const own = copy(env)
    const began = Date.now()
    expect(await readVideo(ID, { folder, linkTool: linkTool(own, { newer: own }), limits })).toEqual({ ok: false, why: 'slow' })
    // The answer comes only once the process has closed.
    expect(Date.now() - began).toBeLessThan(30_000)
    expect(await ranWith()).toHaveLength(run)
    expect(await left()).toEqual([])
  })
})

describe('"stop"', () => {
  it.each([
    ['while the details are read', { FAKE_HOLD_MS: '60000' }, 1],
    ['while the captions are', { FAKE_DELAY_MS: '60000' }, 2]
  ])('%s: stopped, and no file stays', async (_name, env, run) => {
    const stop = new AbortController()
    const reading = read(env, stop.signal)
    const until = Date.now() + 20_000
    while ((await ranWith()).length < run && Date.now() < until) await new Promise((r) => setTimeout(r, 20))
    stop.abort()
    expect(await reading).toEqual({ ok: false, why: 'stopped' })
    expect(await left()).toEqual([])
  })
})

describe('the URL tile\'s own read of a link', () => {
  it('a private video is refused, and no longer "has no captions"', async () => {
    const env = { FAKE_META: JSON.stringify({ duration: null, language: null }), FAKE_SUBS: '', FAKE_WARN: `WARNING: [youtube] ${ID}: Private video. Sign in if you've been granted access to this video` }
    const failure = await metaHandler(new LinkRuns(), async () => tool(env))({ url: `https://www.youtube.com/watch?v=${ID}` }).then(() => null, (err: Error) => err)
    expect(failure?.message).toMatch(/^Private video/)
    expect(plainError(failure?.message ?? '')).toBe('This video needs a sign-in, which the app cannot do. Try another link.')
  })
})
