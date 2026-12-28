import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import {
  existsSync,
  lstatSync,
  lutimesSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  symlinkSync,
  utimesSync,
  writeFileSync
} from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, dirname, join } from 'node:path'

/*
 * Fine-tuning Round 8, item 9: the caches that grew forever.
 *
 * At launch main sweeps exactly three things under userData, each only when
 * untouched for 30 days (main/cacheSweep.ts): steady's `<24 hex>.trf` motion
 * files, the moments' `<24 hex>` frame folders, and the stray `.part` a quit
 * left in `converted/`. Every case here runs on the real file system in this
 * test's own temp folder, which stands in for userData; the hooks below only
 * make a file vanish, an entry unreadable or a move refused at a chosen name.
 */

const fake = vi.hoisted(() => ({
  /** Names whose lstat is refused (an unreadable entry). */
  lstatRefused: new Set<string>(),
  /** Names removed from disk right before their lstat (a file that vanishes mid-sweep). */
  vanish: new Set<string>(),
  /** Names whose rename is refused (Windows holding a file in the folder). */
  renameRefused: new Set<string>(),
  /** Folders whose listing is refused. */
  readdirRefused: new Set<string>(),
  /** Keys whose folder, once moved aside, will not be removed (a file in it still held). */
  rmRefusedAside: new Set<string>()
}))

vi.mock('node:fs/promises', async (original) => {
  const real = await original<typeof import('node:fs/promises')>()
  const { basename: base } = await import('node:path')
  return {
    ...real,
    readdir: vi.fn(async (path: string, ...rest: unknown[]) => {
      if (fake.readdirRefused.has(base(String(path)))) throw Object.assign(new Error('EACCES'), { code: 'EACCES' })
      return (real.readdir as (...a: unknown[]) => Promise<unknown>)(path, ...rest)
    }),
    lstat: vi.fn(async (path: string) => {
      const name = base(String(path))
      if (fake.lstatRefused.has(name)) throw Object.assign(new Error('EACCES'), { code: 'EACCES' })
      if (fake.vanish.has(name)) await real.rm(path, { recursive: true, force: true })
      return real.lstat(path)
    }),
    rm: vi.fn(async (path: string, ...rest: unknown[]) => {
      const name = base(String(path))
      if ([...fake.rmRefusedAside].some((key) => name.startsWith(`${key}.`))) throw Object.assign(new Error('EBUSY'), { code: 'EBUSY' })
      return (real.rm as (...a: unknown[]) => Promise<void>)(path, ...rest)
    }),
    rename: vi.fn(async (from: string, to: string) => {
      if (fake.renameRefused.has(base(String(from)))) throw Object.assign(new Error('EPERM'), { code: 'EPERM' })
      return real.rename(from, to)
    })
  }
})

import { CONVERTED_PARTIAL, IDLE_CACHE_MS, MOMENTS_FOLDER, PRINT_FILE, STEADY_FILE, sweepConverted, sweepFilms, sweepIdleCaches, sweepMoments, sweepSteady } from '../src/main/cacheSweep'

const DAY = 24 * 60 * 60 * 1000
const now = Date.now()
const OLD = 31 * DAY
const NEARLY = 29 * DAY
const H = '0123456789abcdef01234567'
const H2 = 'fedcba9876543210fedcba98'
const H3 = 'aaaaaaaaaaaaaaaaaaaaaaaa'

let root = ''
let n = 0

beforeAll(() => {
  root = mkdtempSync(join(tmpdir(), 'forge-idle-'))
})

afterEach(() => {
  fake.lstatRefused.clear()
  fake.vanish.clear()
  fake.renameRefused.clear()
  fake.readdirRefused.clear()
  fake.rmRefusedAside.clear()
  vi.restoreAllMocks()
})

afterAll(() => {
  rmSync(root, { recursive: true, force: true })
})

const age = (path: string, ms: number): void => utimesSync(path, (now - ms) / 1000, (now - ms) / 1000)

function userData(): { dir: string; put: (rel: string, ms?: number, body?: string) => string; folder: (rel: string, ms?: number) => string; there: (rel: string) => boolean } {
  const dir = join(root, `u${n++}`)
  mkdirSync(dir, { recursive: true })
  const put = (rel: string, ms = 0, body = rel): string => {
    const path = join(dir, rel)
    mkdirSync(dirname(path), { recursive: true })
    writeFileSync(path, body)
    if (ms) age(path, ms)
    return path
  }
  const folder = (rel: string, ms = 0): string => {
    const path = join(dir, rel)
    mkdirSync(path, { recursive: true })
    writeFileSync(join(path, '00001.png'), 'frame')
    writeFileSync(join(path, '00002.png'), 'frame')
    if (ms) {
      age(join(path, '00001.png'), ms)
      age(join(path, '00002.png'), ms)
      age(path, ms)
    }
    return path
  }
  return { dir, put, folder, there: (rel) => existsSync(join(dir, rel)) }
}

/** Every file and folder under `dir`, with its bytes and its time: what "untouched, byte for byte" compares. */
function snapshot(dir: string): Record<string, string> {
  const out: Record<string, string> = {}
  const walk = (at: string, rel: string): void => {
    for (const name of readdirSync(at).sort()) {
      const full = join(at, name)
      const key = rel ? `${rel}/${name}` : name
      const info = lstatSync(full)
      if (info.isDirectory()) {
        out[`${key}/`] = String(info.mtimeMs)
        walk(full, key)
      } else out[key] = `${info.mtimeMs}:${info.isFile() ? readFileSync(full, 'utf8') : 'link'}`
    }
  }
  walk(dir, '')
  return out
}

describe('the age: thirty days unused', () => {
  it('is thirty days', () => {
    expect(IDLE_CACHE_MS).toBe(30 * DAY)
  })

  it('takes a file a minute past thirty days, and keeps one at twenty-nine', async () => {
    const u = userData()
    u.put(`steady/${H}.trf`, IDLE_CACHE_MS + 60_000)
    u.put(`steady/${H2}.trf`, NEARLY)
    u.put(`steady/${H3}.trf`)
    expect(await sweepSteady(u.dir, IDLE_CACHE_MS, now)).toEqual([`steady/${H}.trf`])
    expect(u.there(`steady/${H2}.trf`)).toBe(true)
    expect(u.there(`steady/${H3}.trf`)).toBe(true)
  })
})

describe('steady: only an old motion file of its own whole name', () => {
  it('takes an old <24 hex>.trf and nothing of any other shape, however old', async () => {
    const u = userData()
    u.put(`steady/${H}.trf`, OLD)
    const near = [
      `${H}0.trf`, // a longer name
      `${H.slice(1)}.trf`, // a shorter one
      // (Upper case of a name no other here shares: on the Mac's file system a case twin is the same file.)
      `${'B'.repeat(24)}.trf`, // upper case
      `${H2}.trf.bak`, // another ending
      `${'c'.repeat(24)}.TRF`,
      `x${H2}.trf`,
      `${H2}.mp4`,
      'notes.txt'
    ]
    for (const name of near) u.put(`steady/${name}`, OLD)
    // A folder with a motion file's name is not a motion file.
    mkdirSync(join(u.dir, `steady/${H3}.trf`))
    writeFileSync(join(u.dir, `steady/${H3}.trf/inside.txt`), 'x')
    age(join(u.dir, `steady/${H3}.trf`), OLD)
    expect(await sweepSteady(u.dir, IDLE_CACHE_MS, now)).toEqual([`steady/${H}.trf`])
    expect(u.there(`steady/${H}.trf`)).toBe(false)
    for (const name of near) expect(u.there(`steady/${name}`), name).toBe(true)
    expect(u.there(`steady/${H3}.trf/inside.txt`)).toBe(true)
  })

  it('the shape is the steady file name the analysis writes', async () => {
    const { steadyFileName } = await import('../src/main/render/steady')
    expect(STEADY_FILE.test(steadyFileName('any clip, frames, asset and fps'))).toBe(true)
  })
})

describe('moments: an old frame folder goes whole, renamed out of its key first', () => {
  it('takes an old <24 hex> folder, and never a .pulling- one, a near name, a file or a fresh folder', async () => {
    const u = userData()
    u.folder(`moments/${H}`, OLD)
    u.folder(`moments/${H}.pulling-1234`, OLD)
    u.folder(`moments/${H2.slice(1)}`, OLD)
    u.folder(`moments/${H2.toUpperCase()}x`, OLD)
    u.folder(`moments/${'D'.repeat(24)}`, OLD)
    u.folder(`moments/${H3}`, NEARLY)
    u.put(`moments/${H2}`, OLD) // a file of a folder's name
    expect(await sweepMoments(u.dir, IDLE_CACHE_MS, now)).toEqual([`moments/${H}`])
    const left = readdirSync(join(u.dir, 'moments')).sort()
    expect(left).toEqual([H2.slice(1), `${H2.toUpperCase()}x`, 'D'.repeat(24), H2, H3, `${H}.pulling-1234`].sort())
    expect(u.there(`moments/${H}.pulling-1234/00001.png`)).toBe(true)
    expect(u.there(`moments/${H3}/00002.png`)).toBe(true)
  })

  it('a folder that will not move is left whole under its key', async () => {
    const u = userData()
    u.folder(`moments/${H}`, OLD)
    fake.renameRefused.add(H)
    expect(await sweepMoments(u.dir, IDLE_CACHE_MS, now)).toEqual([])
    expect(readdirSync(join(u.dir, `moments/${H}`)).sort()).toEqual(['00001.png', '00002.png'])
  })

  it('a folder moved aside that will not go is left under a .pulling- name, which the pull’s own sweep clears', async () => {
    const u = userData()
    u.folder(`moments/${H}`, OLD)
    fake.rmRefusedAside.add(H)
    await sweepMoments(u.dir, IDLE_CACHE_MS, now)
    const left = readdirSync(join(u.dir, 'moments'))
    expect(left).toHaveLength(1)
    // momentFrames.ts clears a stale `.pulling-` folder; a name without it would stay for good.
    expect(left[0]).toMatch(new RegExp(`^${H}\\.pulling-`))
    expect(readdirSync(join(u.dir, 'moments', left[0])).sort()).toEqual(['00001.png', '00002.png'])
  })

  it('the shape is the pull’s own key', () => {
    expect(MOMENTS_FOLDER.test(H)).toBe(true)
    expect(MOMENTS_FOLDER.test(`${H}.pulling-${'0'.repeat(8)}`)).toBe(false)
  })
})

describe('converted: only a stray partial, never a copy', () => {
  it('takes an old .part, and keeps every copy however old, and the sips leftover', async () => {
    const u = userData()
    const copies = ['123-456-Bride 5.30pm.png', '77-88-IMG_2001.jpg', '9-9-photo.png.42-ab12cd.sips.png', '5-5-odd.part.png']
    for (const name of copies) u.put(`converted/${name}`, OLD * 10)
    u.put('converted/123-456-Bride 5.30pm.png.4242-ab12cd.part', OLD)
    u.put('converted/77-88-IMG_2001.jpg.4242-z9.part', OLD)
    u.put('converted/5-6-fresh.png.4242-ab12cd.part') // a quit mid-write a moment ago, or another import writing now
    u.put('converted/5-6-heic.png.4242-ab12cd.sips.png', OLD) // sips's leftover: a copy of an oddly named file can share this shape
    u.put('converted/old.part', OLD) // not the copy's shape
    mkdirSync(join(u.dir, 'converted/1-1-a.png.1-a.part'))
    age(join(u.dir, 'converted/1-1-a.png.1-a.part'), OLD)
    expect((await sweepConverted(u.dir, IDLE_CACHE_MS, now)).sort()).toEqual(
      ['converted/123-456-Bride 5.30pm.png.4242-ab12cd.part', 'converted/77-88-IMG_2001.jpg.4242-z9.part'].sort()
    )
    for (const name of copies) expect(u.there(`converted/${name}`), name).toBe(true)
    for (const name of ['5-6-fresh.png.4242-ab12cd.part', '5-6-heic.png.4242-ab12cd.sips.png', 'old.part', '1-1-a.png.1-a.part']) {
      expect(u.there(`converted/${name}`), name).toBe(true)
    }
  })

  it('no copy name can match the partial shape: a copy ends in .jpg or .png', () => {
    for (const copy of ['1-2-x.png', '1-2-x.part.jpg', '1-2-x.png.3-ab.png']) expect(CONVERTED_PARTIAL.test(copy), copy).toBe(false)
  })
})

describe('prints: an old film, a row’s small picture of one, and all that stood there for a moment', () => {
  const [A, B, C] = ['aaaaaaaaaaaaaaaa', 'bbbbbbbbbbbbbbbb', 'cccccccccccccccc']
  const films = (key: string): string[] => [`${key}-1274.mp4`, `${key}-1274.matte.mp4`, `${key}-900.uncut.mp4`, `${key}.still.jpg`, `${key}.cut.png`]

  it('takes the old ones, and never a printed picture, a fresh film, or a name 3dit does not write', async () => {
    const u = userData()
    for (const name of films(A)) u.put(`prints/${name}`, OLD)
    for (const name of films(B)) u.put(`prints/${name}`, NEARLY)
    // A picture's print is made again when a project opens, before it is seen: a launch must not take it. (cutoutFilms.int.test.ts holds the shapes to the names main writes.)
    const stays = [`${C}-1274.png`, `${C}-1274.uncut.png`, `${C}-1274.png.0f8fad5b-d9cb-469f-a165-70867728950e.part`, `${C}.mp4`, `${C}-1274.MOV`, `my ${C}-1274.mp4`, `${C}-1274.mp4.txt`, `${C}.still.png`, 'Bride.mp4']
    for (const name of stays) u.put(`prints/${name}`, OLD)
    expect((await sweepFilms(u.dir, IDLE_CACHE_MS, now)).sort()).toEqual(films(A).map((name) => `prints/${name}`).sort())
    for (const name of [...films(B), ...stays]) expect(u.there(`prints/${name}`), name).toBe(true)
    for (const name of films(A)) expect(PRINT_FILE.test(name), name).toBe(true)
    expect(stays.filter((name) => PRINT_FILE.test(name))).toEqual(stays.slice(0, 3))
  })

  it('empties the working folder, however fresh what is in it', async () => {
    const u = userData()
    u.folder('prints/work/0f8fad5b-d9cb-469f-a165-70867728950e')
    u.put('prints/work/print.part')
    u.put(`prints/${A}-1274.mp4`)
    expect((await sweepFilms(u.dir, IDLE_CACHE_MS, now)).sort()).toEqual(['prints/work/0f8fad5b-d9cb-469f-a165-70867728950e', 'prints/work/print.part'])
    expect(readdirSync(join(u.dir, 'prints/work'))).toEqual([])
    expect(u.there(`prints/${A}-1274.mp4`)).toBe(true)
  })

  it('a working folder that is a link is not read: what it points at keeps every file', async (ctx) => {
    const u = userData()
    const mine = join(root, `mine${n++}`)
    mkdirSync(mine)
    writeFileSync(join(mine, 'wedding.mp4'), 'x')
    mkdirSync(join(u.dir, 'prints'))
    try {
      symlinkSync(mine, join(u.dir, 'prints/work'), process.platform === 'win32' ? 'junction' : 'dir')
    } catch {
      return ctx.skip()
    }
    expect(await sweepFilms(u.dir, IDLE_CACHE_MS, now)).toEqual([])
    expect(existsSync(join(mine, 'wedding.mp4'))).toBe(true)
  })
})

describe('nothing else under userData is read or touched', () => {
  it('leaves every other folder byte for byte, however old and however named', async () => {
    const u = userData()
    for (const folder of ['titles', 'raster', 'stems', 'voice', 'voiceover', 'downloads', 'autosave', 'url/k', 'helper-cache/faces', 'tmp', 'caption-bake', 'assets', 'models']) {
      u.put(`${folder}/${H}.trf`, OLD)
      u.put(`${folder}/x.png.1-ab.part`, OLD)
      u.folder(`${folder}/${H}`, OLD)
    }
    u.put(`${H}.trf`, OLD) // at the top of userData itself
    u.folder(H, OLD)
    u.put('settings.json', OLD)
    const before = snapshot(u.dir)
    const sweeps = sweepIdleCaches(u.dir, IDLE_CACHE_MS, now)
    expect(await sweeps.steady).toEqual([])
    expect(await sweeps.moments).toEqual([])
    expect(await sweeps.converted).toEqual([])
    expect(await sweeps.films).toEqual([])
    expect(snapshot(u.dir)).toEqual(before)
  })

  it('reads only the four folders it names', async () => {
    const fs = await import('node:fs/promises')
    const u = userData()
    for (const folder of ['steady', 'moments', 'converted', 'prints', 'titles', 'raster', 'cutouts']) mkdirSync(join(u.dir, folder))
    vi.mocked(fs.readdir).mockClear()
    const sweeps = sweepIdleCaches(u.dir, IDLE_CACHE_MS, now)
    await Promise.all([sweeps.steady, sweeps.moments, sweeps.converted, sweeps.films])
    const read = vi.mocked(fs.readdir).mock.calls.map(([path]) => basename(String(path))).sort()
    expect(read).toEqual(['converted', 'moments', 'prints', 'steady'])
  })
})

describe('a link is neither followed nor removed as what it points at', () => {
  const link = (target: string, path: string, type: 'file' | 'dir' | 'junction'): boolean => {
    try {
      symlinkSync(target, path, type)
      return true
    } catch {
      return false
    }
  }
  const ageLink = (path: string): void => {
    try {
      lutimesSync(path, (now - OLD) / 1000, (now - OLD) / 1000)
    } catch {
      // A platform that cannot set a link's own time: the link is fresh, which proves no less.
    }
  }

  it('a file link named like a motion file stays, and so does its target', async (ctx) => {
    const u = userData()
    const target = u.put(`outside/${H}.trf`, OLD, 'the target')
    mkdirSync(join(u.dir, 'steady'))
    // Windows needs a privilege for a file link: where it cannot be made, there is nothing to sweep.
    if (!link(target, join(u.dir, `steady/${H}.trf`), 'file')) return ctx.skip()
    ageLink(join(u.dir, `steady/${H}.trf`))
    expect(await sweepSteady(u.dir, IDLE_CACHE_MS, now)).toEqual([])
    expect(lstatSync(join(u.dir, `steady/${H}.trf`)).isSymbolicLink()).toBe(true)
    expect(readFileSync(target, 'utf8')).toBe('the target')
  })

  it('a folder link named like a moment stays, and the folder it points at keeps every file', async () => {
    const u = userData()
    const target = u.folder('outside-frames', OLD)
    mkdirSync(join(u.dir, 'moments'))
    // A junction on Windows (no privilege needed), a folder symlink elsewhere.
    expect(link(target, join(u.dir, `moments/${H}`), process.platform === 'win32' ? 'junction' : 'dir')).toBe(true)
    ageLink(join(u.dir, `moments/${H}`))
    expect(await sweepMoments(u.dir, IDLE_CACHE_MS, now)).toEqual([])
    expect(lstatSync(join(u.dir, `moments/${H}`)).isSymbolicLink()).toBe(true)
    expect(readdirSync(target).sort()).toEqual(['00001.png', '00002.png'])
  })

  it('a steady, moments or converted folder that is itself a link is not read: what it points at keeps every file', async () => {
    const u = userData()
    const type = process.platform === 'win32' ? 'junction' : 'dir'
    // Each target holds exactly what the sweep would take from a real folder.
    u.put(`elsewhere-steady/${H}.trf`, OLD)
    u.folder(`elsewhere-moments/${H}`, OLD)
    u.put('elsewhere-converted/1-2-photo.jpg.4242-ab12cd.part', OLD)
    expect(link(join(u.dir, 'elsewhere-steady'), join(u.dir, 'steady'), type)).toBe(true)
    expect(link(join(u.dir, 'elsewhere-moments'), join(u.dir, 'moments'), type)).toBe(true)
    expect(link(join(u.dir, 'elsewhere-converted'), join(u.dir, 'converted'), type)).toBe(true)
    const before = snapshot(join(u.dir, 'elsewhere-steady'))
    const sweeps = sweepIdleCaches(u.dir, IDLE_CACHE_MS, now)
    expect(await sweeps.steady).toEqual([])
    expect(await sweeps.moments).toEqual([])
    expect(await sweeps.converted).toEqual([])
    expect(snapshot(join(u.dir, 'elsewhere-steady'))).toEqual(before)
    expect(u.there(`elsewhere-steady/${H}.trf`)).toBe(true)
    expect(readdirSync(join(u.dir, `elsewhere-moments/${H}`)).sort()).toEqual(['00001.png', '00002.png'])
    expect(readdirSync(join(u.dir, 'elsewhere-moments'))).toEqual([H])
    expect(u.there('elsewhere-converted/1-2-photo.jpg.4242-ab12cd.part')).toBe(true)
    // And the same files in a real folder do go: the case above is the link's doing, not the files'.
    const v = userData()
    v.put(`steady/${H}.trf`, OLD)
    expect(await sweepSteady(v.dir, IDLE_CACHE_MS, now)).toEqual([`steady/${H}.trf`])
  })
})

describe('it never throws and never speaks', () => {
  it('a userData with none of the folders, or that is not there, sweeps nothing without complaint', async () => {
    const missing = join(root, 'nothing-here')
    const sweeps = sweepIdleCaches(missing, IDLE_CACHE_MS, now)
    expect([await sweeps.steady, await sweeps.moments, await sweeps.converted]).toEqual([[], [], []])
    const u = userData()
    expect(await sweepSteady(u.dir, IDLE_CACHE_MS, now)).toEqual([])
  })

  it('a file that vanishes mid-sweep, an unreadable entry and an unreadable folder are passed over', async () => {
    const u = userData()
    u.put(`steady/${H}.trf`, OLD)
    u.put(`steady/${H2}.trf`, OLD)
    u.put(`steady/${H3}.trf`, OLD)
    u.folder(`moments/${H}`, OLD)
    u.put('converted/1-1-a.png.1-ab.part', OLD)
    fake.vanish.add(`${H}.trf`)
    fake.lstatRefused.add(`${H2}.trf`)
    fake.readdirRefused.add('moments')
    const sweeps = sweepIdleCaches(u.dir, IDLE_CACHE_MS, now)
    await expect(sweeps.steady).resolves.toEqual([`steady/${H3}.trf`])
    await expect(sweeps.moments).resolves.toEqual([])
    await expect(sweeps.converted).resolves.toEqual(['converted/1-1-a.png.1-ab.part'])
    expect(u.there(`steady/${H2}.trf`)).toBe(true)
    expect(u.there(`moments/${H}/00001.png`)).toBe(true)
  })

  it('logs nothing: no name, no count', async () => {
    const spies = (['log', 'info', 'warn', 'error', 'debug'] as const).map((m) => vi.spyOn(console, m).mockImplementation(() => undefined))
    const u = userData()
    u.put(`steady/${H}.trf`, OLD)
    u.folder(`moments/${H}`, OLD)
    u.put('converted/1-1-a.png.1-ab.part', OLD)
    fake.lstatRefused.add(`${H2}.trf`)
    u.put(`steady/${H2}.trf`, OLD)
    const sweeps = sweepIdleCaches(u.dir, IDLE_CACHE_MS, now)
    expect((await Promise.all([sweeps.steady, sweeps.moments, sweeps.converted])).flat()).toHaveLength(3)
    for (const spy of spies) expect(spy).not.toHaveBeenCalled()
  })

  it('the module has no console line and no log call', () => {
    const source = readFileSync(join(__dirname, '../src/main/cacheSweep.ts'), 'utf8')
    expect(source).not.toMatch(/console\.|writeLog|from '\.\/log'|from 'electron'/)
  })
})

describe('the wiring (ipc.ts)', () => {
  const ipc = readFileSync(join(__dirname, '../src/main/ipc.ts'), 'utf8')
  const count = (re: RegExp): number => [...ipc.matchAll(re)].length
  const handler = (channel: string): string => {
    expect(count(new RegExp(`ipcMain\\.handle\\('${channel}'`, 'g')), channel).toBe(1)
    const at = ipc.indexOf(`ipcMain.handle('${channel}'`)
    return ipc.slice(at, ipc.indexOf('\n  })', at))
  }

  it('starts the four sweeps once at launch, beside the export’s, and awaits none of them there', () => {
    expect(count(/sweepIdleCaches\(/g)).toBe(1)
    expect(count(/const idleCaches = sweepIdleCaches\(app\.getPath\('userData'\), IDLE_CACHE_MS\)\n/g)).toBe(1)
    const prep = ipc.indexOf("void sweepPreparations(app.getPath('userData'), 7 * 24 * 60 * 60 * 1000)")
    const start = ipc.indexOf('const idleCaches = sweepIdleCaches(')
    expect(prep).toBeGreaterThan(-1)
    expect(start).toBeGreaterThan(prep)
    // Nothing between the two but its comment: still the top of registerIpc.
    expect(ipc.slice(prep, start).split('\n').filter((l) => l.trim() && !l.trim().startsWith('*') && !l.trim().startsWith('/*')).length).toBe(1)
  })

  it('an export waits only for the steady sweep, before the analysis is set up', () => {
    const body = handler('render:start')
    expect([...body.matchAll(/await idleCaches\.steady\n/g)]).toHaveLength(1)
    expect(body).not.toContain('idleCaches.moments')
    expect(body).not.toContain('idleCaches.converted')
    expect(body.indexOf('await idleCaches.steady')).toBeLessThan(body.indexOf("steadyDir: join(app.getPath('userData'), 'steady')"))
    expect(count(/idleCaches\.steady/g)).toBe(1)
  })

  it('a moment’s pull waits only for the moments sweep, before it pulls', () => {
    const body = handler('moments:frames')
    expect([...body.matchAll(/await idleCaches\.moments\n/g)]).toHaveLength(1)
    expect(body).not.toContain('idleCaches.steady')
    expect(body.indexOf('await idleCaches.moments')).toBeLessThan(body.indexOf('return extractMomentFrames('))
    expect(count(/idleCaches\.moments/g)).toBe(1)
  })

  it('a project that opens waits for the films’ sweep, and then touches its own: a sweep under way would take one it had just seen', () => {
    for (const channel of ['project:open', 'project:recover']) {
      const body = handler(channel)
      expect([...body.matchAll(/await idleCaches\.films\n\s+\w+\.project = await withPrintsHere\(/g)], channel).toHaveLength(1)
    }
    expect(count(/idleCaches\.films/g)).toBe(2)
    expect(count(/await withPrintsHere\(/g)).toBe(2)
  })

  it('nothing waits for the partial copies’ sweep, and the window never waits for any', () => {
    expect(count(/idleCaches\.converted/g)).toBe(0)
    const index = readFileSync(join(__dirname, '../src/main/index.ts'), 'utf8')
    expect(index).not.toMatch(/idleCaches|sweepIdleCaches|cacheSweep/)
  })
})
