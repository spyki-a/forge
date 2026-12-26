import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import * as words from '@shared/phoneWords'
import type { Talk } from '@shared/talk'
import { bestParts } from '@shared/talkAsk'
import { chapterParts, firstWordsOf, partsOf } from '@shared/talkText'
import { AWAKE_EVERY_MS, createAwake } from '../src/main/phone/awake'
import { DISK, createStore, type PhoneDisk, type PhoneFile, type PhoneStore } from '../src/main/phone/store'
import { TALKS_MAX, createTalks } from '../src/main/phone/talks'
import { battery } from './fixtures/phoneComputer'
import { BREAD, TEA, pointsOf, talk } from './fixtures/phoneTalk'
import { KEY } from './fixtures/pretendTelegram'

/** What the phone keeps on the disk, and what keeps the computer awake. */

const root = mkdtempSync(join(tmpdir(), 'forge-phone-disk-'))
afterAll(() => rmSync(root, { recursive: true, force: true }))
let n = 0
let dir = ''
beforeEach(() => void (dir = join(root, String(++n), 'phone')))
afterEach(() => void vi.useRealTimers())

const SECRET = KEY.split(':')[1]
const FILE: PhoneFile = { v: 1, key: KEY, bot: 'made_up_bot', phone: { chat: 501, name: 'Priya' }, next: 12, waiting: [{ id: 4, text: 'hello', links: [], replyTo: null, tries: 0, step: 1, note: null, kind: 'points', had: ['question', 'noWords'] }], done: [3], video: BREAD, about: [[2, BREAD]], stay: true, heard: 1000 }
const path = (name = 'phone.json'): string => join(dir, name)
/** A disk that will not do one of its jobs, for a while or for good. */
const refusing = (what: Partial<Record<keyof PhoneDisk, string>>, when = (_path: string): boolean => true): PhoneDisk =>
  Object.fromEntries(
    Object.entries(DISK).map(([job, run]) => [
      job,
      (...args: [string, string]) => {
        const code = what[job as keyof PhoneDisk]
        if (code && when(args[0])) throw Object.assign(new Error(`${code}: made up, ${args[0]}`), { code })
        return (run as (...a: string[]) => unknown)(...args)
      }
    ])
  ) as unknown as PhoneDisk
const written = (file: PhoneFile = FILE): PhoneStore => {
  const store = createStore(dir)
  expect(store.create(file)).toBe(true)
  return store
}

describe('the phone’s file', () => {
  it('comes back as it was written, readable by this user alone', () => {
    written()
    expect(createStore(dir).read()).toEqual({ is: 'file', file: FILE })
    if (process.platform !== 'win32') {
      expect(statSync(path()).mode & 0o777).toBe(0o600)
      expect(statSync(dir).mode & 0o777).toBe(0o700)
    }
    expect(readdirSync(dir)).toEqual(['phone.json'])
  })

  it('none there: not connected, and nothing is made', () => {
    expect(createStore(dir).read()).toEqual({ is: 'none' })
    expect(existsSync(dir)).toBe(false)
  })

  it('a write that fails leaves the one before it whole, and says so', () => {
    written()
    for (const disk of [refusing({ write: 'ENOSPC' }), refusing({ rename: 'EPERM' }), refusing({ makeDir: 'EACCES' })]) expect(createStore(dir, disk).save({ ...FILE, next: 99 })).toBe('disk')
    expect(createStore(dir).read()).toEqual({ is: 'file', file: FILE })
  })

  it('held by another program for a moment is not "not connected", and nothing of it is touched', () => {
    written()
    for (const code of ['EBUSY', 'EPERM', 'EACCES']) for (const what of ['read', 'exists'] as const) expect(createStore(dir, refusing({ [what]: code })).read(), `${what} ${code}`).toEqual({ is: 'held' })
    expect(createStore(dir).read()).toEqual({ is: 'file', file: FILE })
  })

  it('one that cannot be read as the file it should be goes at once, with the key in it and the words of the videos beside it', () => {
    for (const text of ['{"v":1,"key":"', 'null', '[]', JSON.stringify({ ...FILE, key: 'x' }), JSON.stringify({ ...FILE, phone: null }), JSON.stringify({ ...FILE, next: 'x' })]) {
      mkdirSync(path('talks'), { recursive: true })
      writeFileSync(join(path('talks'), `${BREAD}.json`), 'the words of a video')
      writeFileSync(path(), text)
      const lines: string[] = []
      const store = createStore(dir, DISK, (code) => lines.push(code))
      expect(store.read(), text).toEqual({ is: 'none' })
      expect(existsSync(dir), text).toBe(false)
      expect(store.read()).toEqual({ is: 'none' })
      expect(lines).toEqual(['damaged'])
    }
  })

  it('and one that something holds then is asked for again, not forgotten with the key in it', () => {
    mkdirSync(dir, { recursive: true })
    writeFileSync(path(), `{"key":"${KEY}`)
    expect(createStore(dir, refusing({ remove: 'EBUSY' })).read()).toEqual({ is: 'held' })
    expect(createStore(dir).read()).toEqual({ is: 'none' })
    expect(existsSync(dir)).toBe(false)
  })

  it('what an older or a stranger file has wrong in the small is put right, and the rest is kept', () => {
    mkdirSync(dir, { recursive: true })
    writeFileSync(path(), JSON.stringify({ key: KEY, bot: 'b', phone: { chat: 5 }, next: 3, waiting: [null, { id: 'x' }, { id: 6, text: 'kept', links: [5, 'https://x.example'] }], done: ['x', 5], about: [[1], [2, 'a']], stay: 'yes' }))
    expect(createStore(dir).read()).toEqual({
      is: 'file',
      file: { v: 1, key: KEY, bot: 'b', phone: { chat: 5, name: '' }, next: 3, waiting: [{ id: 6, text: 'kept', links: ['https://x.example'], replyTo: null, tries: 0, step: 0, note: null, kind: null, had: [] }], done: [5], video: null, about: [[2, 'a']], stay: false, heard: 0 }
    })
  })

  it('left half written, or with the file gone: the rest goes at the next start, but for a lock another copy may hold', () => {
    written()
    writeFileSync(path('phone.json.tmp'), JSON.stringify(FILE))
    mkdirSync(path('reading-abc'), { recursive: true })
    mkdirSync(path('talks'), { recursive: true })
    writeFileSync(path('.lock'), '')
    createStore(dir).sweep()
    expect(readdirSync(dir).sort()).toEqual(['.lock', 'phone.json', 'talks'])
    // And where no connection came to be.
    rmSync(path())
    writeFileSync(path('phone.json.tmp'), JSON.stringify(FILE))
    expect(createStore(dir).read()).toEqual({ is: 'none' })
    expect(readdirSync(dir)).toEqual(['.lock'])
    rmSync(path('.lock'))
    expect(createStore(dir).read()).toEqual({ is: 'none' })
    expect(existsSync(dir)).toBe(false)
  })

  it('a new connection begins with nothing of the last one', () => {
    written()
    mkdirSync(path('talks'), { recursive: true })
    writeFileSync(join(path('talks'), `${TEA}.json`), 'the last phone’s')
    writeFileSync(path('.lock'), 'x')
    written({ ...FILE, waiting: [] })
    expect(readdirSync(dir).sort()).toEqual(['.lock', 'phone.json'])
  })
})

describe('forgetting', () => {
  it('takes the whole folder, and nothing written afterwards comes back', () => {
    const store = written()
    const beside = join(dir, '..', 'projects')
    mkdirSync(beside)
    mkdirSync(path('talks'), { recursive: true })
    expect(store.forget()).toBe(true)
    expect(readdirSync(join(dir, '..'))).toEqual(['projects'])
    expect(store.save(FILE)).toBe('gone')
    expect(store.create(FILE)).toBe(false)
    expect(existsSync(dir)).toBe(false)
  })

  it('a file somebody removed by hand is not made again', () => {
    const store = written()
    expect(store.gone()).toBe(false)
    rmSync(path())
    expect(store.gone()).toBe(true)
    expect(store.save(FILE)).toBe('gone')
    expect(existsSync(path())).toBe(false)
  })

  it('a folder that will not go: the key is out of it all the same, and the next start does the rest', () => {
    const store = written()
    writeFileSync(path('phone.json.tmp'), KEY)
    // What is refused is the folder's own going.
    const stuck = createStore(dir, refusing({ remove: 'EBUSY' }))
    expect(stuck.forget()).toBe(false)
    for (const name of readdirSync(dir)) expect(readFileSync(path(name), 'utf8'), name).not.toContain(SECRET)
    expect(createStore(dir).read()).toEqual({ is: 'left' })
    expect(createStore(dir).forget()).toBe(true)
    expect(createStore(dir).read()).toEqual({ is: 'none' })
    expect(store.save(FILE)).toBe('gone')
  })

  it('a file held whole: it is not connected again by the next start', () => {
    written()
    const held = createStore(dir, refusing({ write: 'EBUSY', remove: 'EBUSY' }, (p) => !p.endsWith('disconnected')))
    expect(held.forget()).toBe(false)
    expect(createStore(dir).read()).toEqual({ is: 'left' })
  })

  it('stopped between emptying the file and removing it: not a damaged file, and not a connection', () => {
    written()
    writeFileSync(path(), '')
    expect(createStore(dir).read()).toEqual({ is: 'left' })
  })
})

describe('the words of the videos', () => {
  const talks = (): string => join(dir, 'talks')
  const id = (i: number): string => `video_${String(i).padStart(5, '0')}`

  it('come back with their points, also after a start', () => {
    const kept = { talk: talk(), points: pointsOf(talk()) }
    createTalks(talks()).put(kept)
    expect(createTalks(talks()).get(BREAD)).toEqual(kept)
    expect(createTalks(talks()).get(TEA)).toBeNull()
  })

  it('points that were made another way are not there, and the words are: they are made anew, and then kept', () => {
    const t = talk()
    mkdirSync(talks(), { recursive: true })
    // As the first builds wrote it, and as one to come might.
    for (const way of [{}, { way: 1 }, { way: 99 }]) {
      writeFileSync(join(talks(), `${BREAD}.json`), JSON.stringify({ talk: t, points: pointsOf(t), ...way }))
      expect(createTalks(talks()).get(BREAD)).toEqual({ talk: t, points: null })
    }
    const small = pointsOf(t).map((p) => ({ ...p, small: true as const }))
    createTalks(talks()).put({ talk: t, points: small })
    expect(createTalks(talks()).get(BREAD)).toEqual({ talk: t, points: small })
  })

  // The parts of such a talk are looked for without end, and the whole app stands still with it.
  it('a file with a time that is missing, or is none, is not there', () => {
    const t = talk()
    mkdirSync(talks(), { recursive: true })
    const whole = JSON.stringify({ talk: t, points: null, way: 2 })
    const last = t.lines.length - 1
    for (const [what, damaged] of Object.entries({
      'the last line has no end': whole.replace(`,"end":${t.lines[last].end}`, ''),
      'the first line has no start': whole.replace('"start":0,', ''),
      'an end that is a word': whole.replace(`"end":${t.lines[last].end}`, '"end":"late"'),
      'an end without an end': whole.replace(`"end":${t.lines[last].end}`, '"end":1e999'),
      'an end in ten thousand years': whole.replace(`"end":${t.lines[last].end}`, '"end":3e11'),
      'a chapter has no end': whole.replace(`,"end":${t.chapters[1].end},"name"`, ',"name"'),
      'no chapters at all': whole.replace('"chapters"', '"others"')
    })) {
      expect(damaged, what).not.toBe(whole)
      writeFileSync(join(talks(), `${BREAD}.json`), damaged)
      expect(createTalks(talks()).get(BREAD), what).toBeNull()
    }
    writeFileSync(join(talks(), `${BREAD}.json`), whole)
    expect(createTalks(talks()).get(BREAD)).toEqual({ talk: t, points: null })
  })

  // Such a file stayed, and "Something went wrong" came back for that video for ever.
  it('a file damaged anywhere else is not there either: whatever is taken for a talk can be told of', () => {
    const t = talk(BREAD, { replays: [{ start: 60, end: 66, value: 0.9 }], laughs: Array.from({ length: 9 }, (_, i) => 100 + i), claps: [5] })
    const whole = { talk: t, points: pointsOf(t), way: 2 }
    mkdirSync(talks(), { recursive: true })
    /** The file with the value at `at` replaced, or taken out, and what is read of it. */
    const read = (at: (string | number)[], value?: unknown): ReturnType<ReturnType<typeof createTalks>['get']> => {
      const file = structuredClone(whole)
      const last = at.at(-1)!
      const inside = at.slice(0, -1).reduce<Record<string | number, unknown>>((o, key) => o[key] as Record<string | number, unknown>, file as never)
      if (value === undefined) delete inside[last]
      else inside[last] = value
      writeFileSync(join(talks(), `${BREAD}.json`), JSON.stringify(file))
      return createTalks(talks()).get(BREAD)
    }
    expect(read(['way'], 2)).toEqual({ talk: t, points: whole.points })
    for (const at of [['talk', 'lines', 2, 'text'], ['talk', 'laughs'], ['talk', 'claps'], ['talk', 'replays'], ['talk', 'title'], ['talk', 'channel'], ['talk', 'length'], ['talk', 'chapters', 1, 'name'], ['points', 0, 'words'], ['points']]) expect(read(at), at.join('.')).toBeNull()
    // These can be told of, as "NaN:NaN": it is the check that keeps them from the phone.
    for (const at of [['talk', 'replays', 0, 'start'], ['talk', 'replays', 0, 'end'], ['talk', 'replays', 0, 'value'], ['talk', 'laughs', 0], ['talk', 'claps', 0], ['points', 0, 'start'], ['points', 0, 'end']]) expect(read(at), at.join('.')).toBeNull()
    expect(read(['talk', 'lines'], [])).toBeNull()
    expect(read(['talk', 'lines', 0, 'start'], -3e11)).toBeNull()
    expect(read(['talk', 'v'], 2)).toBeNull()

    const everyPlace = (value: unknown, at: (string | number)[] = []): (string | number)[][] =>
      typeof value === 'object' && value !== null ? Object.keys(value).flatMap((key) => [[...at, key], ...everyPlace((value as Record<string, unknown>)[key], [...at, key])]) : []
    const tell = (told: Talk, points: typeof whole.points | null): void => {
      const best = bestParts(told)
      words.lookingWords(told)
      words.bestMessages(told, best)
      words.pointsMessages(told, points ?? [], best)
      words.moreMessages(told, (points ?? []).map((p) => ({ ...p, small: true as const })))
      words.chaptersMessages(told, chapterParts(told).map((part) => firstWordsOf(told, part)), best, 'none', null)
      partsOf(told)
    }
    for (const at of everyPlace(whole)) {
      for (const value of [undefined, null, 'x', '', 7, true, [], {}, [null]]) {
        const got = read(at, value)
        if (got) expect(() => tell(got.talk, got.points), `${at.join('.')}: ${JSON.stringify(value)}`).not.toThrow()
      }
    }
  })

  it('are the last 20 asked about, and none that was not for 30 days', () => {
    vi.useFakeTimers({ toFake: ['Date'], now: new Date(2026, 0, 1) })
    const all = createTalks(talks())
    for (let i = 0; i < TALKS_MAX + 3; i++) {
      vi.setSystemTime(Date.now() + 60_000)
      all.put({ talk: talk(id(i)), points: null })
      // The first one is asked about all the time.
      if (i > 0) vi.setSystemTime(Date.now() + 1000)
      expect(all.get(id(0))).not.toBeNull()
    }
    expect(readdirSync(talks())).toHaveLength(TALKS_MAX)
    expect(existsSync(join(talks(), `${id(0)}.json`))).toBe(true)
    for (const gone of [1, 2, 3]) expect(all.get(id(gone)), `${gone}`).toBeNull()
    expect(all.get(id(4))).not.toBeNull()

    vi.setSystemTime(Date.now() + 29 * 86_400_000)
    expect(all.get(id(5))).not.toBeNull()
    vi.setSystemTime(Date.now() + 2 * 86_400_000)
    createTalks(talks()).sweep()
    expect(readdirSync(talks())).toEqual([`${id(5)}.json`])
  })

  it('two videos whose ids differ in capitals alone are one file on both systems’ disks, and never each other’s words', () => {
    const upper = 'ABCDEF12345'
    const all = createTalks(talks())
    all.put({ talk: talk('abcdef12345'), points: null })
    if (existsSync(join(talks(), `${upper}.json`))) expect(createTalks(talks()).get(upper)).toBeNull()
    writeFileSync(join(talks(), `${upper}.json`), JSON.stringify({ talk: talk('abcdef12345'), points: null }))
    expect(createTalks(talks()).get(upper)).toBeNull()
  })

  it('a full disk: the video in hand can still be asked about; a file that is no talk is none', () => {
    const all = createTalks(talks(), refusing({ write: 'ENOSPC' }))
    all.put({ talk: talk(), points: null })
    expect(all.get(BREAD)?.talk.id).toBe(BREAD)
    mkdirSync(talks(), { recursive: true })
    for (const text of ['', '{', '{}', '{"talk":{"v":2}}']) {
      writeFileSync(join(talks(), `${TEA}.json`), text)
      expect(createTalks(talks()).get(TEA), text).toBeNull()
    }
  })

  it('no name but a video’s becomes a file', () => {
    const all = createTalks(talks())
    for (const bad of ['../../x', '', 'a/b_talk_01', 'phone.json', '...........']) {
      all.put({ talk: talk(bad), points: null })
      expect(all.get(bad)).toBeNull()
    }
    expect(existsSync(talks())).toBe(false)
    expect(existsSync(dir)).toBe(false)
  })

  it('after the end nothing is written and nothing is kept in memory', () => {
    const all = createTalks(talks())
    all.put({ talk: talk(), points: null })
    all.close()
    expect(all.get(BREAD)).toBeNull()
    rmSync(dir, { recursive: true })
    all.put({ talk: talk(TEA), points: null })
    all.sweep()
    expect(existsSync(dir)).toBe(false)
  })
})

describe('staying awake', () => {
  beforeEach(() => void vi.useFakeTimers())

  it('only while it is wanted and plugged in, looked at every half minute, and let go of at the end', async () => {
    const power = battery()
    let wanted = false
    const told: string[] = []
    const awake = createAwake(power, () => wanted, () => told.push(awake.held()))
    awake.check()
    awake.start()
    expect([awake.held(), power.held.size]).toEqual(['no', 0])
    wanted = true
    await vi.advanceTimersByTimeAsync(AWAKE_EVERY_MS)
    expect([awake.held(), power.held.size]).toEqual(['yes', 1])
    // Unplugged, with nobody telling it so: within the half minute.
    power.battery = true
    await vi.advanceTimersByTimeAsync(AWAKE_EVERY_MS)
    expect([awake.held(), power.held.size]).toEqual(['battery', 0])
    power.battery = false
    await vi.advanceTimersByTimeAsync(3 * AWAKE_EVERY_MS)
    // One hold, however often it was looked at.
    expect([awake.held(), power.held.size]).toEqual(['yes', 1])
    expect(told).toEqual(['yes', 'battery', 'yes'])
    awake.stop()
    expect([awake.held(), power.held.size]).toEqual(['no', 0])
    awake.check()
    expect(power.held.size).toBe(0)
    expect(vi.getTimerCount()).toBe(0)
  })
})
