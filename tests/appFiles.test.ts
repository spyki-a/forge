import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, symlinkSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, relative, resolve, sep } from 'node:path'
import { createHash } from 'node:crypto'
import sharp from 'sharp'
import ts from 'typescript'
import {
  APP_FILES,
  CLEAR_NOTHING,
  FILES_CHANNELS,
  KEPT_NAMES,
  KEPT_ROWS,
  KEPT_WORDS,
  WORKING_WORDS,
  clearQuestion,
  clearedLine,
  type ClearAnswer
} from '@shared/appFiles'
import type { FootageRequest } from '@shared/render/moment'
import { momentFramesKey } from '@shared/render/momentFrames'
import { HEX24, KEPT_FILES, UUID, WORKING, put, snapshot, touchAll } from './fixtures/appFolder'
import { createNotepad, type Notepad } from '../src/main/notepad'

/*
 * Files 3dit made (shared/appFiles.ts, main/appFiles.ts): the sizes, and the
 * one part Clear takes. It deletes files on a person's computer, so nearly
 * every case here is about what is still there afterwards. The real file
 * system in this test's own folder, which stands in for userData; the hooks
 * below count what is read at once, and refuse a removal at a chosen name.
 * Through main's channels, with the exports and the previews it takes turns
 * with: tests/filesIpc.test.ts.
 */

const disk = vi.hoisted(() => ({
  now: 0,
  most: 0,
  /** A folder whose move Windows would refuse, with a file in it open. */
  held: new Set<string>(),
  /** A folder that may not be listed. */
  shut: new Set<string>(),
  /** Waited for by the next removal, so that a case can stand in the middle of a Clear. */
  gate: null as Promise<void> | null
}))
vi.mock('node:fs/promises', async (original) => {
  const real = await original<typeof import('node:fs/promises')>()
  const { basename: base } = await import('node:path')
  const counted =
    <A extends unknown[], R>(run: (...args: A) => Promise<R>) =>
    async (...args: A): Promise<R> => {
      disk.most = Math.max(disk.most, ++disk.now)
      try {
        return await run(...args)
      } finally {
        disk.now--
      }
    }
  return {
    ...real,
    lstat: counted(real.lstat as (...args: unknown[]) => Promise<unknown>),
    readdir: counted(async (...args: unknown[]) => {
      if (disk.shut.has(base(String(args[0])))) throw Object.assign(new Error('EACCES'), { code: 'EACCES' })
      return (real.readdir as (...args: unknown[]) => Promise<unknown>)(...args)
    }),
    rename: async (from: string, to: string) => {
      if (disk.held.has(base(from))) throw Object.assign(new Error('EPERM'), { code: 'EPERM' })
      return real.rename(from, to)
    },
    rm: async (path: string, options?: Parameters<typeof real.rm>[1]) => {
      await disk.gate
      return real.rm(path, options)
    }
  }
})

const { IN_USE_MS, createAppFiles, sizeUnder } = await import('../src/main/appFiles')
const { extractMomentFrames } = await import('../src/main/render/momentFrames')
const { IDLE_CACHE_MS, LEFT_PULL } = await import('../src/main/cacheSweep')

const MINUTE = 60_000
const HOUR = 60 * MINUTE
const now = Date.now()
let root = ''
let made = 0

beforeAll(() => {
  root = mkdtempSync(join(tmpdir(), 'forge-files-'))
})
afterEach(() => {
  disk.most = 0
  disk.held.clear()
  disk.shut.clear()
  disk.gate = null
})
afterAll(() => rmSync(root, { recursive: true, force: true }))

const folder = (): string => {
  const dir = join(root, `u${made++}`)
  mkdirSync(dir)
  return dir
}
const noPrintInUse = (): boolean => false
const filesIn = (userData: string, exportBusy: () => boolean = () => false, printInUse: (path: string) => boolean = noPrintInUse): ReturnType<typeof createAppFiles> =>
  createAppFiles({ userData, exportBusy, printInUse, now: () => now })
const cleared = (answer: ClearAnswer): Extract<ClearAnswer, { kind: 'cleared' }> => {
  if (answer.kind !== 'cleared') throw new Error(`refused: ${answer.with}`)
  return answer
}
/** A link to a folder: a junction on Windows, which needs no privilege. */
const linkTo = (target: string, path: string): void => symlinkSync(target, path, process.platform === 'win32' ? 'junction' : 'dir')
const sizeOfNames = (names: readonly string[]): number => names.reduce((sum, name) => sum + Buffer.byteLength(`the bytes of ${name}`), 0)

describe('what Clear takes', () => {
  it('only the working files: every other kind of file the app keeps is the same, byte for byte, however old', async () => {
    const dir = folder()
    put(dir, [...KEPT_FILES, ...WORKING])
    touchAll(dir, 400 * 24 * HOUR, now)
    const before = snapshot(dir)
    const { freed, sizes } = cleared(await filesIn(dir).clear())
    for (const gone of [...WORKING, `moments/${HEX24}/`, `moments/${HEX24}.pulling-${UUID}/`, `moments/${HEX24}.pulling-sweep-${UUID}/`]) {
      expect(before[gone], gone).toBeDefined()
      delete before[gone]
    }
    expect(snapshot(dir)).toEqual(before)
    expect(freed).toBe(sizeOfNames(WORKING))
    expect(sizes.working).toEqual({ bytes: 0, free: 0 })
  })

  it('the fixture has every kind: a file for each line of the table, and no line is only in the fixture', () => {
    const names = [...KEPT_FILES, ...WORKING]
    for (const place of Object.keys(APP_FILES)) expect(names.some((name) => name === place || name.startsWith(`${place}/`)), place).toBe(true)
  })

  it('nothing the Notepad itself writes: its file, the last start\'s, a damaged one, and a write with no rename', async () => {
    const dir = folder()
    const notepad = (disk = {}): Notepad => createNotepad({ dir, log: () => undefined, disk })
    const type = (into: Notepad, text: string): void => {
      into.read()
      void into.put({ list: 'notes', item: { id: 'a', text, changedAt: 1 } })
      into.flush()
    }
    type(notepad(), 'the album proofs by Friday')
    notepad().read()
    writeFileSync(join(dir, 'notepad.json'), '{"notepad":1,"notes":[{"id":"a","te')
    notepad().read()
    const refused = (): never => {
      throw Object.assign(new Error('refused'), { code: 'EPERM' })
    }
    // As on Windows while a scanner holds it: written in place, and the temporary one held as well.
    type(notepad({ rename: refused, remove: refused }), 'and the frames')
    const names = readdirSync(dir).sort()
    expect(names.map((name) => name.replace(/\d{14}/, ''))).toEqual(['notepad.damaged-.json', 'notepad.json', 'notepad.json.tmp', 'notepad.previous.json', 'notepad.previous.json.tmp'])
    // Never counted, never cleared: the two that are always there have their line, and the others are a copy of one or a write of it.
    for (const name of names.filter((name) => !/damaged|\.tmp$/.test(name))) expect(APP_FILES[name], name).toBeNull()

    put(dir, WORKING)
    touchAll(dir, 400 * 24 * HOUR, now)
    const before = snapshot(dir)
    const { freed, sizes } = cleared(await filesIn(dir).clear())
    expect([freed, sizes.working.bytes, Object.values(sizes.kept).map((row) => row.bytes)]).toEqual([sizeOfNames(WORKING), 0, [0, 0, 0, 0]])
    for (const name of names) expect(snapshot(dir)[name], name).toBe(before[name])
  })

  it('a working file’s name in any other folder is not a working file', async () => {
    const dir = folder()
    for (const place of ['', ...Object.keys(APP_FILES).filter((name) => APP_FILES[name] !== 'working' && !name.endsWith('.json'))]) {
      put(join(dir, place), [`${HEX24}.trf`, `${HEX24}/00001.png`, `steady/${HEX24}.trf`, `moments/${HEX24}/00001.png`])
    }
    // The real ones: everything else has the same names one folder deeper, or beside them.
    rmSync(join(dir, 'steady'), { recursive: true })
    rmSync(join(dir, 'moments'), { recursive: true })
    touchAll(dir, HOUR, now)
    const before = snapshot(dir)
    expect(cleared(await filesIn(dir).clear()).freed).toBe(0)
    expect(snapshot(dir)).toEqual(before)
  })

  /** Taken from under a project that is open, a printed picture is a hole in it until it is opened again. */
  it('no printed picture of a project that is open, however old, and never what was cut out', async () => {
    const dir = folder()
    const [open, other] = ['prints/aaaaaaaaaaaaaaaa-1274.png', 'prints/bbbbbbbbbbbbbbbb-1274.png']
    put(dir, [open, other, 'cutouts/aaaaaaaaaaaaaaaa.matte.png'])
    touchAll(dir, 90 * 24 * HOUR, now)
    const files = filesIn(dir, undefined, (path) => path === join(dir, open))
    expect((await files.measure()).working).toEqual({ bytes: sizeOfNames([open, other]), free: sizeOfNames([other]) })
    const answer = cleared(await files.clear())
    expect([answer.freed, answer.sizes.working]).toEqual([sizeOfNames([other]), { bytes: sizeOfNames([open]), free: 0 }])
    expect(existsSync(join(dir, open))).toBe(true)
    expect(existsSync(join(dir, 'cutouts/aaaaaaaaaaaaaaaa.matte.png'))).toBe(true)
  })

  it('nothing used in the last ten minutes: a motion file, a moment’s folder, a pull’s', async () => {
    const dir = folder()
    const [old, fresh] = ['a'.repeat(24), 'b'.repeat(24)]
    put(dir, [old, fresh].flatMap((key) => [`steady/${key}.trf`, `moments/${key}/00001.png`, `moments/${key}.pulling-${UUID}/00001.png`]))
    // The frames are old in both: a used folder has its own time set, not its files'.
    touchAll(dir, HOUR, now)
    const at = (name: string, ago: number): void => utimesSync(join(dir, name), (now - ago) / 1000, (now - ago) / 1000)
    expect(IN_USE_MS).toBe(10 * MINUTE)
    for (const [key, ago] of [[old, IN_USE_MS + MINUTE], [fresh, IN_USE_MS - MINUTE]] as const) {
      for (const name of [`steady/${key}.trf`, `moments/${key}`, `moments/${key}.pulling-${UUID}`]) at(name, ago)
    }
    const files = filesIn(dir)
    const each = (key: string): number => sizeOfNames([`steady/${key}.trf`, `moments/${key}/00001.png`, `moments/${key}.pulling-${UUID}/00001.png`])
    expect((await files.measure()).working).toEqual({ bytes: each(old) + each(fresh), free: each(old) })
    const answer = cleared(await files.clear())
    expect([answer.freed, answer.sizes.working]).toEqual([each(old), { bytes: each(fresh), free: 0 }])
    expect(readdirSync(join(dir, 'steady'))).toEqual([`${fresh}.trf`])
    expect(readdirSync(join(dir, 'moments')).sort()).toEqual([fresh, `${fresh}.pulling-${UUID}`])
    // The launch's own sweep keeps its thirty days.
    expect(IDLE_CACHE_MS).toBe(30 * 24 * HOUR)
  })

  /** From the moment of the press: counted from when 3dit was opened, a file used an hour ago stayed in use until it was shut. */
  it('the ten minutes are counted back from the press, not from when 3dit was opened', async () => {
    const dir = folder()
    put(dir, WORKING)
    touchAll(dir, 0, now)
    let clock = now
    const files = createAppFiles({ userData: dir, exportBusy: () => false, printInUse: noPrintInUse, now: () => clock })
    expect((await files.measure()).working.free).toBe(0)
    clock += IN_USE_MS + MINUTE
    expect((await files.measure()).working.free).toBe(sizeOfNames(WORKING))
    expect(cleared(await files.clear()).freed).toBe(sizeOfNames(WORKING))
  })

  it('a preview’s frames read again are used again, so ten minutes run from the last look and not from the pull', async () => {
    const dir = folder()
    const video = join(root, 'Bride.mp4')
    put(root, ['Bride.mp4'])
    const req = { path: video, inPoint: 0, duration: 30, first: 0, count: 2, fps: 30, size: { width: 16, height: 16 }, maxEdge: 960 } as FootageRequest
    const key = createHash('sha1').update(momentFramesKey(req, statSync(video))).digest('hex').slice(0, 24)
    const at = join(dir, 'moments', key)
    mkdirSync(at, { recursive: true })
    for (const n of ['00001', '00002']) await sharp({ create: { width: 16, height: 16, channels: 3, background: '#fff' } }).png().toFile(join(at, `${n}.png`))
    touchAll(dir, 9 * 24 * HOUR)
    const files = createAppFiles({ userData: dir, exportBusy: () => false, printInUse: noPrintInUse })
    expect((await files.measure()).working.free).toBeGreaterThan(0)
    expect((await extractMomentFrames(req, join(dir, 'moments'))).files).toHaveLength(2)
    expect((await files.measure()).working.free).toBe(0)
    expect(cleared(await files.clear()).freed).toBe(0)
    expect(readdirSync(at)).toEqual(['00001.png', '00002.png'])
  })

  it('no link: not one of a working file’s name, not a folder that is one, and none inside a moment’s folder is followed', async () => {
    const dir = folder()
    const person = folder()
    put(person, ['wedding/00001.png', `wedding/${HEX24}.trf`, `wedding/${HEX24}/00001.png`])
    touchAll(person, HOUR, now)
    const before = snapshot(person)

    // Inside a folder that goes: the link goes with it, what it points at stays.
    put(dir, [`moments/${'c'.repeat(24)}/00001.png`])
    linkTo(join(person, 'wedding'), join(dir, 'moments', 'c'.repeat(24), 'link'))
    // Under a moment's own name.
    linkTo(join(person, 'wedding'), join(dir, 'moments', HEX24))
    touchAll(dir, HOUR, now)
    const files = filesIn(dir)
    expect((await files.measure()).working.bytes).toBe(sizeOfNames([`moments/${'c'.repeat(24)}/00001.png`]))
    await files.clear()
    expect(readdirSync(join(dir, 'moments'))).toEqual([HEX24])
    expect(lstatSync(join(dir, 'moments', HEX24)).isSymbolicLink()).toBe(true)
    expect(snapshot(person)).toEqual(before)

    // The two folders themselves are links to a person's own, which hold just what a real one would lose.
    const other = folder()
    linkTo(join(person, 'wedding'), join(other, 'steady'))
    linkTo(join(person, 'wedding'), join(other, 'moments'))
    const answer = cleared(await filesIn(other).clear())
    expect([answer.freed, answer.sizes.working]).toEqual([0, { bytes: 0, free: 0 }])
    expect(snapshot(person)).toEqual(before)
  })

  it('a folder Windows will not let go is left whole and counted as in use', async () => {
    const dir = folder()
    put(dir, WORKING)
    touchAll(dir, HOUR, now)
    disk.held.add(HEX24)
    const held = [`moments/${HEX24}/00001.png`, `moments/${HEX24}/00002.png`]
    const answer = cleared(await filesIn(dir).clear())
    expect(answer.freed).toBe(sizeOfNames(WORKING.filter((name) => !held.includes(name))))
    expect(answer.sizes.working.bytes).toBe(sizeOfNames(held))
    expect(Object.keys(snapshot(dir)).filter((name) => !name.endsWith('/'))).toEqual(held)
  })

  it('a folder with nothing in it, and one that is not there, are cleared without a word', async () => {
    const words = (['log', 'warn', 'error'] as const).map((name) => vi.spyOn(console, name).mockImplementation(() => undefined))
    const empty = { kind: 'cleared', freed: 0, sizes: { working: { bytes: 0, free: 0 }, kept: Object.fromEntries(KEPT_ROWS.map((row) => [row, { bytes: 0, folder: null }])) } }
    expect(await filesIn(folder()).clear()).toEqual(empty)
    expect(await filesIn(join(root, 'nothing here')).clear()).toEqual(empty)
    for (const word of words) expect(word).not.toHaveBeenCalled()
    vi.restoreAllMocks()
  })

  it('a pull’s leftover is named as the pull and the sweep name it, and a moment’s own folder is not one', () => {
    const [pulls, sweeps] = ['src/main/render/momentFrames.ts', 'src/main/cacheSweep.ts'].map((file) => readFileSync(resolve(__dirname, '..', file), 'utf8'))
    expect(pulls).toContain('`${dir}.pulling-${randomUUID()}`')
    expect(sweeps).toContain('`${name}.pulling-sweep-${randomUUID()}`')
    for (const [name, is] of [[`${HEX24}.pulling-${UUID}`, true], [`${HEX24}.pulling-sweep-${UUID}`, true], [HEX24, false], [`x${HEX24}.pulling-${UUID}`, false], [`${HEX24}.pulling-${UUID}.bak`, false]] as const) {
      expect(LEFT_PULL.test(name), name).toBe(is)
    }
  })
})

describe('the sizes', () => {
  it('each row counts its own folders, however deep, and says where a single one is', async () => {
    const dir = folder()
    put(dir, [...KEPT_FILES, ...WORKING])
    const { working, kept } = await filesIn(dir).measure()
    const inRow = (row: string): number => sizeOfNames(KEPT_FILES.filter((name) => Object.keys(APP_FILES).some((place) => APP_FILES[place] === row && name.startsWith(`${place}/`))))
    for (const row of KEPT_ROWS) {
      expect(kept[row].bytes, row).toBe(inRow(row))
      expect(kept[row].bytes, row).toBeGreaterThan(0)
    }
    expect([kept.downloads.folder, kept.split.folder, kept.recordings.folder, kept.pictures.folder]).toEqual([join(dir, 'downloads'), join(dir, 'stems'), join(dir, 'voiceover'), null])
    // The working files alone: a person's own file put beside them is not one, and Clear would leave it.
    expect(working).toEqual({ bytes: sizeOfNames(WORKING), free: 0 })
  })

  it('the pictures are in five places, and each counts', async () => {
    const places = ['titles', 'raster', 'converted', 'cutouts', 'helper-cache/parallax']
    expect(Object.keys(APP_FILES).filter((name) => APP_FILES[name] === 'pictures').sort()).toEqual([...places].sort())
    for (const place of places) {
      const dir = folder()
      put(dir, [`${place}/a.png`])
      expect((await filesIn(dir).measure()).kept.pictures, place).toEqual({ bytes: sizeOfNames([`${place}/a.png`]), folder: null })
    }
  })

  it('a row with no files has no folder to show', async () => {
    const dir = folder()
    mkdirSync(join(dir, 'downloads'))
    expect((await filesIn(dir).measure()).kept.downloads).toEqual({ bytes: 0, folder: null })
  })

  it('follows no link, so a loop ends and a person’s own folder is not counted', async () => {
    const dir = folder()
    put(dir, ['downloads/a.mp4'])
    linkTo(join(dir, 'downloads'), join(dir, 'downloads', 'round'))
    linkTo(join(dir, 'downloads'), join(dir, 'stems'))
    const { kept } = await filesIn(dir).measure()
    expect([kept.downloads.bytes, kept.split.bytes]).toEqual([sizeOfNames(['downloads/a.mp4']), 0])
  })

  it('looks at a few files at a time, so what else main reads is not held up, and never waits on the disk in one breath', async () => {
    const dir = folder()
    put(dir, Array.from({ length: 300 }, (_, i) => `downloads/${i}.mp4`), 'x')
    disk.most = 0
    expect((await filesIn(dir).measure()).kept.downloads.bytes).toBe(300)
    expect(disk.most).toBeGreaterThan(1)
    expect(disk.most).toBeLessThanOrEqual(8)
    for (const file of ['appFiles.ts', 'cacheSweep.ts']) expect(readFileSync(resolve(__dirname, '../src/main', file), 'utf8')).not.toMatch(/\w+Sync\(|from 'node:fs'/)
  })

  it('a folder that cannot be read counts nothing and stops nothing', async () => {
    expect(await sizeUnder(join(root, 'nothing here'))).toBe(0)
    const dir = folder()
    put(dir, ['downloads/a.mp4', 'downloads/theirs/b.mp4', 'stems/c.wav'])
    disk.shut.add('theirs')
    const { kept } = await filesIn(dir).measure()
    expect([kept.downloads.bytes, kept.split.bytes]).toEqual([sizeOfNames(['downloads/a.mp4']), sizeOfNames(['stems/c.wav'])])
  })
})

describe('Clear, an export and a preview take turns', () => {
  const held = (): { run: () => Promise<string>; end: () => void; began: () => boolean } => {
    let end = (): void => undefined
    let began = false
    const until = new Promise<void>((done) => (end = done))
    return {
      run: async () => {
        began = true
        await until
        return 'done'
      },
      end: () => end(),
      began: () => began
    }
  }
  const settled = (): Promise<void> => new Promise((done) => setTimeout(done, 20))
  const working = (): string => {
    const dir = folder()
    put(dir, WORKING)
    touchAll(dir, HOUR, now)
    return dir
  }

  it.each([['exporting', 'export'], ['pulling', 'preview']] as const)('nothing goes while one is %s, however it ends', async (how, what) => {
    const dir = working()
    const before = snapshot(dir)
    const files = filesIn(dir)
    const one = held()
    const answer = files[how](one.run)()
    expect(await files.clear()).toEqual({ kind: 'busy', with: what })
    expect(snapshot(dir)).toEqual(before)
    one.end()
    // What it answers, and what it throws, are its own.
    expect(await answer).toBe('done')
    await expect(files[how](async () => Promise.reject(new Error('refused')))()).rejects.toThrow('refused')
    expect(cleared(await files.clear()).freed).toBe(sizeOfNames(WORKING))
  })

  it('nothing goes while an export waits or runs, and the export is what is said when a preview is made too', async () => {
    const dir = working()
    const before = snapshot(dir)
    let busy = true
    const files = filesIn(dir, () => busy)
    const pull = held()
    const pulled = files.pulling(pull.run)()
    expect(await files.clear()).toEqual({ kind: 'busy', with: 'export' })
    expect(snapshot(dir)).toEqual(before)
    busy = false
    pull.end()
    await pulled
    expect(cleared(await files.clear()).freed).toBeGreaterThan(0)
  })

  it.each(['exporting', 'pulling'] as const)('one that starts %s in the middle of a Clear waits for it, and the sizes do too', async (how) => {
    const dir = working()
    const files = filesIn(dir)
    let go = (): void => undefined
    disk.gate = new Promise((done) => (go = done))
    const clearing = files.clear()
    await settled()
    expect(existsSync(join(dir, WORKING[0]))).toBe(true)
    const one = held()
    const answer = files[how](one.run)()
    let measured = false
    const sizes = files.measure().then((s) => {
      measured = true
      return s
    })
    // A second Clear waits for the first, then is refused for the one that has started meanwhile.
    const again = files.clear()
    await settled()
    expect([one.began(), measured]).toEqual([false, false])
    go()
    expect(cleared(await clearing).freed).toBe(sizeOfNames(WORKING))
    expect(await again).toEqual({ kind: 'busy', with: how === 'exporting' ? 'export' : 'preview' })
    await settled()
    expect(one.began()).toBe(true)
    one.end()
    expect(await answer).toBe('done')
    expect((await sizes).working.bytes).toBe(0)
  })
})

describe('two Clears', () => {
  /** Left behind, the failed one was waited for by the next without end, and main with it. */
  it('one that failed holds up no other', async () => {
    const dir = folder()
    put(dir, WORKING)
    touchAll(dir, HOUR, now)
    let broken = true
    const files = createAppFiles({
      userData: dir,
      exportBusy: () => false,
      printInUse: noPrintInUse,
      now: () => {
        if (broken) throw new Error('refused')
        return now
      }
    })
    await expect(files.clear()).rejects.toThrow('refused')
    broken = false
    // Waited for without end it never lets go of the thread, so the test would hang and name nothing: here that throws.
    let waits = 0
    const real = Promise.prototype.catch
    Promise.prototype.catch = function (this: Promise<unknown>, ...args: Parameters<typeof real>) {
      if (++waits > 10_000) throw new Error('waited for without end')
      return real.apply(this, args)
    } as typeof real
    try {
      expect(cleared(await files.clear()).freed).toBe(sizeOfNames(WORKING))
    } finally {
      Promise.prototype.catch = real
    }
  })

  it('go one after the other: the second counts nothing the first took', async () => {
    const dir = folder()
    put(dir, WORKING)
    touchAll(dir, HOUR, now)
    let go = (): void => undefined
    disk.gate = new Promise((done) => (go = done))
    const files = filesIn(dir)
    // Both would have measured the same files before either removed one.
    const both = [files.clear(), files.clear()]
    await new Promise((done) => setTimeout(done, 20))
    go()
    expect((await Promise.all(both)).map((answer) => cleared(answer).freed)).toEqual([sizeOfNames(WORKING), 0])
  })
})

describe('the words', () => {
  it('the question names what goes, and the answer what went and what stays', () => {
    const MB = 1024 * 1024
    expect(clearQuestion(1.2 * 1024 * MB)).toBe(
      'Clear the working files? It frees about 1.2 GB. Your projects, videos, recordings, downloads and Notepad are not touched. Your next export, and opening a project with printed pictures, may take a little longer.'
    )
    expect(clearedLine(1.1 * 1024 * MB, 40 * MB)).toBe('Cleared 1.1 GB. 40 MB is in use and stays.')
    expect(clearedLine(1.2 * 1024 * MB, 0)).toBe('Cleared 1.2 GB.')
    expect(clearedLine(0, 40 * MB)).toBe('40 MB is in use and stays.')
    expect(clearedLine(0, 0)).toBe(CLEAR_NOTHING)
    expect(WORKING_WORDS).toBe('Made while you work, preview and export. 3dit makes them again when it needs them.')
    expect(KEPT_WORDS).toBe('Your projects use these, so 3dit never deletes them.')
    expect(Object.values(KEPT_NAMES)).toEqual(['Downloads from links', 'Split vocals and music', 'Voice recordings', 'Pictures for your projects'])
  })
})

describe('the table names every place', () => {
  const ROOT = resolve(__dirname, '..')
  const name = (path: string): string => relative(ROOT, path).split(sep).join('/')
  const walk = (dir: string, keep: RegExp): string[] =>
    readdirSync(dir, { withFileTypes: true }).flatMap((entry) => (entry.isDirectory() ? walk(join(dir, entry.name), keep) : keep.test(entry.name) ? [join(dir, entry.name)] : []))
  const sources = [...walk(join(ROOT, 'src/main'), /\.ts$/), ...walk(join(ROOT, 'src/shared'), /\.ts$/)].map((path) => ({ file: name(path), text: readFileSync(path, 'utf8') }))
  /** In the table itself, or a folder of something in it (helper-cache). */
  const listed = (place: string): boolean => Object.keys(APP_FILES).some((known) => known === place || known.startsWith(`${place}/`) || (place.startsWith(`${known}/`) && APP_FILES[known] !== undefined))

  /** `const NAME = '…'`, wherever it is written. */
  const constant = (id: string): string[] => sources.flatMap(({ text }) => [...text.matchAll(new RegExp(`\\bconst ${id} = '([^']+)'`, 'g'))].map((m) => m[1]))
  const isUserData = (at: ts.Node, file: ts.SourceFile): boolean => /(?:^|\.)userData$|getPath\('userData'\)$/.test(at.getText(file))
  /** Loops over names that each stand in a list of their own, by file: the lists are read below. */
  const LOOPS: Record<string, string> = {
    'src/main/ipc.ts': 'name',
    'src/main/cacheSweep.ts': 'folder',
    'src/main/render/exportPrep.ts': 'folder',
    'src/main/appFiles.ts': 'name'
  }

  /** The names joined onto userData, and what else is made of it under another name. */
  const read = (file: string, text: string): { places: string[]; unread: string[] } => {
    const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true)
    const places: string[] = []
    const unread: string[] = []
    const take = (at: ts.Node): void => {
      if (ts.isStringLiteralLike(at)) places.push(at.text)
      else if (ts.isParenthesizedExpression(at)) take(at.expression)
      else if (ts.isConditionalExpression(at)) [at.whenTrue, at.whenFalse].forEach(take)
      else if (ts.isIdentifier(at) && constant(at.text).length > 0) places.push(...constant(at.text))
      else if (!(ts.isIdentifier(at) && LOOPS[file] === at.text)) unread.push(`${file}: join(userData, ${at.getText(source)})`)
    }
    const visit = (node: ts.Node): void => {
      if (ts.isCallExpression(node) && node.expression.getText(source) === 'join' && node.arguments.length > 1 && isUserData(node.arguments[0], source)) take(node.arguments[1])
      if (ts.isPropertyAssignment(node) && isUserData(node.initializer, source) && node.name.getText(source) !== 'userData' && !/notepad/i.test(node.parent.parent.getText(source).split('(')[0])) {
        unread.push(`${file}: ${node.getText(source)}`)
      }
      ts.forEachChild(node, visit)
    }
    visit(source)
    return { places, unread }
  }

  it('that main joins onto its folder', () => {
    const all = sources.filter((s) => s.file.startsWith('src/main/')).map((s) => read(s.file, s.text))
    const places = [...new Set(all.flatMap((r) => r.places))]
    // The read found them: a scan that matched nothing would pass.
    expect(places).toEqual(expect.arrayContaining(['steady', 'moments', 'stems', 'voiceover', 'titles', 'raster', 'subjects', 'logs', 'settings.json', 'asset-catalog.json', 'models', 'helper-cache', 'python', 'python-dev', 'converted']))
    expect(places.filter((place) => !listed(place))).toEqual([])
    expect(all.flatMap((r) => r.unread), 'a new way to name a place in userData: give it a line in APP_FILES, and this test a way to read it').toEqual([])
  })

  it('and the scan sees a new one, by a string, a constant or either of two', () => {
    const seen = (line: string): string[] => read('src/main/new.ts', line).places
    expect(seen("mkdir(join(app.getPath('userData'), 'ideas'))")).toEqual(['ideas'])
    expect(seen("join(deps.userData, dev ? 'a' : 'b')")).toEqual(['a', 'b'])
    expect(seen('join(userData, LOG_FOLDER)')).toEqual(['logs'])
    expect(read('src/main/new.ts', 'join(userData, picked)').unread).toHaveLength(1)
    expect(read('src/main/new.ts', "keep({ dir: app.getPath('userData') })").unread).toHaveLength(1)
    expect(listed('ideas')).toBe(false)
  })

  it('and each cache of the AI helper’s has a line of its own: a new one must say whether a project points at it', () => {
    const helper = walk(join(ROOT, 'sidecar/forge_sidecar'), /\.py$/).map((path) => readFileSync(path, 'utf8')).join('\n')
    const caches = [...helper.matchAll(/\bcache_dir\((?!name)([^)]*)\)/g)].map((m) => m[1]).filter((arg) => !arg.includes('='))
    expect(caches.length).toBeGreaterThanOrEqual(3)
    for (const arg of caches) {
      expect(arg, 'a cache is named by a string').toMatch(/^"[\w-]+"$/)
      expect(Object.keys(APP_FILES)).toContain(`helper-cache/${arg.slice(1, -1)}`)
    }
    expect(APP_FILES['helper-cache/parallax']).toBe('pictures')
    expect(sources.find((s) => s.file === 'src/shared/sidecar/helperPython.ts')!.text).toContain("assetPath(cacheDir, 'numba')")
  })

  it('the phone’s is one of them, and neither cleared nor counted as something 3dit can make again: it holds a key', () => {
    expect(Object.entries(APP_FILES).filter(([place]) => place.startsWith('phone'))).toEqual([['phone', null]])
  })

  it('three of them are working files, and they are the three the sweeps know', () => {
    expect(Object.keys(APP_FILES).filter((place) => APP_FILES[place] === 'working')).toEqual(['steady', 'moments', 'prints'])
    expect([constant('STEADY'), constant('MOMENTS'), constant('PRINTS'), constant('PRINTS_FOLDER')]).toEqual([['steady'], ['moments'], ['prints'], ['prints']])
  })

  it('neither call hands main anything', () => {
    const preload = readFileSync(join(ROOT, 'src/preload/index.ts'), 'utf8')
    expect([...preload.matchAll(/ipcRenderer\.invoke\(FILES_CHANNELS\.(\w+)([^)]*)\)/g)].map((m) => [m[1], m[2]])).toEqual([['measure', ''], ['clear', '']])
    expect(FILES_CHANNELS).toEqual({ measure: 'files:measure', clear: 'files:clear' })
  })
})
