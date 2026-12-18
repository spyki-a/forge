import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, dirname, join } from 'node:path'
import sharp from 'sharp'
import { PLAIN_FILE_GONE, PLAIN_FILE_LOCKED, PLAIN_FILE_UNREADABLE, plainError } from '@shared/errorText'
import { NOT_A_LOCAL_FILE } from '@shared/localPath'

/*
 * An iPhone's HEIC on import (POLISH.md Round 6 item 2), through
 * readableStill's seam: the platform and the way a program is started are
 * handed in, so no real sips runs here (this agent's sandbox cannot let sips
 * write; tests/integration/importHeic.int.test.ts runs the real one on a
 * Mac). And the sips call's own site, with execFile recorded: the absolute
 * path, windowsHide, a timeout, no shell, the checked path as its own
 * argument, and never for a path that is not this computer's.
 *
 * Every file here is made by the test (16 bytes of nothing named .heic is
 * what sharp refuses as it refuses a real HEVC HEIC: no decoder).
 */

const execs = vi.hoisted(() => [] as { file: string; args: string[]; options: Record<string, unknown> }[])

vi.mock('node:child_process', async (importOriginal) => {
  const real = await importOriginal<typeof import('node:child_process')>()
  return {
    ...real,
    execFile: ((file: string, args: string[], options: Record<string, unknown>, callback: (err: Error | null) => void) => {
      execs.push({ file, args, options })
      // As sips in a place it cannot write: it fails, and leaves nothing.
      setTimeout(() => callback(new Error('Error 13: Cannot write to file /private/var/folders/xx/T/abc')), 1)
      return {} as never
    }) as unknown as typeof real.execFile
  }
})

const { HEIC_ELSEWHERE, HEIC_ON_MAC, PICTURE_DAMAGED, SIPS, SIPS_TIMEOUT_MS, STILL_LIMIT, probeImports, readableStill, systemConverter } = await import(
  '../src/main/imports'
)
type Converter = typeof systemConverter

const scratch: string[] = []
let dir = ''
let cache = ''

beforeEach(() => {
  execs.length = 0
  dir = mkdtempSync(join(tmpdir(), 'forge-heic-'))
  cache = join(dir, 'converted')
  scratch.push(dir)
})

afterAll(() => {
  for (const d of scratch) rmSync(d, { recursive: true, force: true })
})

function fakeHeic(name = 'IMG_0001.HEIC'): string {
  const path = join(dir, name)
  writeFileSync(path, Buffer.alloc(16))
  return path
}

/** What the cache folder holds that is not a finished copy: sips's part file, sharp's part file. */
const leftovers = (): string[] => {
  try {
    return readdirSync(cache).filter((f) => f.endsWith('.sips.png') || f.endsWith('.part'))
  } catch {
    return []
  }
}

/** A runner that records each call and answers as `answer` says. */
function runner(platform: NodeJS.Platform, answer: (args: string[]) => Promise<void>): Converter & { calls: { file: string; args: string[]; options: unknown }[] } {
  const calls: { file: string; args: string[]; options: unknown }[] = []
  return {
    platform,
    calls,
    run: async (file, args, options) => {
      calls.push({ file, args, options })
      await answer(args)
    }
  }
}

/** The PNG sips writes: the STORED pixels, 60×30, red on the left and blue on the right, and the orientation carried in it (measured: sips-probe.txt). */
async function sipsWrites(out: string, orientation: number): Promise<void> {
  const red = await sharp({ create: { width: 30, height: 30, channels: 3, background: { r: 255, g: 0, b: 0 } } }).png().toBuffer()
  await sharp({ create: { width: 60, height: 30, channels: 3, background: { r: 0, g: 0, b: 255 } } })
    .composite([{ input: red, left: 0, top: 0 }])
    .withMetadata({ orientation })
    .png()
    .toFile(out)
}

async function colourAt(path: string, x: number, y: number): Promise<number[]> {
  const { data, info } = await sharp(path).removeAlpha().raw().toBuffer({ resolveWithObject: true })
  const i = (y * info.width + x) * info.channels
  return [data[i], data[i + 1], data[i + 2]]
}

describe('a HEIC sharp cannot decode', () => {
  it('on Windows: no program is started, and the Windows sentence is said, with no name in it', async () => {
    const heic = fakeHeic()
    const convert = runner('win32', async () => undefined)
    await expect(readableStill(heic, cache, convert)).rejects.toThrow(HEIC_ELSEWHERE)
    expect(convert.calls).toEqual([])
    expect(leftovers()).toEqual([])
    expect(HEIC_ELSEWHERE).not.toContain('IMG_0001')
  })

  it('on a Mac, when sips fails too: the Mac sentence, and its part file is gone', async () => {
    const heic = fakeHeic()
    // A sips that wrote half its file and then failed.
    const convert = runner('darwin', async (args) => {
      writeFileSync(args[5], 'half a png')
      throw new Error('sips: Error 13')
    })
    const failed = await readableStill(heic, cache, convert).catch((err: Error) => err.message)
    expect(failed).toBe(HEIC_ON_MAC)
    expect(convert.calls).toHaveLength(1)
    expect(leftovers()).toEqual([])
    // Nothing of sips's own words or of the path.
    expect(failed).not.toMatch(/Error 13|IMG_0001|forge-heic/)
  })

  it('on a Mac, sips’s PNG goes through sharp’s turn and lands under the usual cache name', async () => {
    const heic = fakeHeic('Bride 5.30pm.heic')
    const convert = runner('darwin', (args) => sipsWrites(args[5], 6))
    const got = await readableStill(heic, cache, convert)
    expect(convert.calls).toHaveLength(1)
    // The cache's own name for it, beside every other converted still: size, mtime, the stem.
    expect(dirname(got.path)).toBe(cache)
    expect(basename(got.path)).toMatch(/^16-\d+-Bride 5\.30pm\.png$/)
    expect(got.source).toBe(heic)
    expect(got.name).toBe('Bride 5.30pm.heic')
    // Orientation 6 turned: 30 wide, 60 high, red on top, blue at the foot.
    const meta = await sharp(got.path).metadata()
    expect([meta.width, meta.height]).toEqual([30, 60])
    const top = await colourAt(got.path, 15, 5)
    const foot = await colourAt(got.path, 15, 55)
    expect(top[0]).toBeGreaterThan(200)
    expect(top[2]).toBeLessThan(50)
    expect(foot[2]).toBeGreaterThan(200)
    expect(foot[0]).toBeLessThan(50)
    expect(leftovers()).toEqual([])
    // Imported again, sips is not asked twice.
    await readableStill(heic, cache, convert)
    expect(convert.calls).toHaveLength(1)
  })

  it('a .avif or a .gif that will not convert never asks sips, and says the damaged-picture sentence', async () => {
    for (const name of ['broken.avif', 'broken.gif']) {
      const path = join(dir, name)
      writeFileSync(path, Buffer.alloc(16))
      const convert = runner('darwin', async () => undefined)
      const failed = await readableStill(path, cache, convert).catch((err: Error) => err.message)
      expect(failed, name).toBe(PICTURE_DAMAGED)
      expect(failed).not.toContain('broken')
      expect(convert.calls, name).toEqual([])
    }
  })

  it('a picture that is gone says the file sentence, with no name or folder in it', async () => {
    const gone = join(dir, 'Bride 5.30pm.heic')
    const failed = await readableStill(gone, cache, runner('darwin', async () => undefined)).catch((err: Error) => err.message)
    expect(failed).toBe(PLAIN_FILE_GONE)
    expect(failed).not.toMatch(/Bride|forge-heic/)
  })

  it('each new sentence passes through plainError as written: no dash, no name, nothing of a program', () => {
    for (const sentence of [HEIC_ON_MAC, HEIC_ELSEWHERE, PICTURE_DAMAGED]) {
      expect(plainError(sentence), sentence).toBe(sentence)
      expect(plainError(new Error(sentence)), sentence).toBe(sentence)
      expect(sentence).not.toMatch(/—|–/)
    }
  })
})

describe('the sips call’s own site (CLAUDE.md, Spawning; docs/SECURITY.md B5)', () => {
  it('starts /usr/bin/sips by its absolute path, hidden, with a timeout and no shell, the path as its own argument', async () => {
    const heic = fakeHeic('Bride 5:30pm; rm -rf.heic'.replace(':', '.'))
    const failed = await readableStill(heic, cache, { ...systemConverter, platform: 'darwin' }).catch((err: Error) => err.message)
    expect(failed).toBe(HEIC_ON_MAC)
    expect(execs).toHaveLength(1)
    const [call] = execs
    expect(call.file).toBe('/usr/bin/sips')
    expect(SIPS).toBe('/usr/bin/sips')
    expect(call.args.slice(0, 3)).toEqual(['-s', 'format', 'png'])
    expect(call.args[3]).toBe(heic)
    expect(call.args[4]).toBe('--out')
    expect(dirname(call.args[5])).toBe(cache)
    expect(basename(call.args[5])).toMatch(/\.sips\.png$/)
    expect(call.args).toHaveLength(6)
    expect(call.options.windowsHide).toBe(true)
    expect(call.options.timeout).toBe(SIPS_TIMEOUT_MS)
    expect(SIPS_TIMEOUT_MS).toBeGreaterThan(0)
    expect('shell' in call.options).toBe(false)
    expect(leftovers()).toEqual([])
  })

  it('is never reached for a path that is not this computer’s: the local-path check comes first', async () => {
    const convert = runner('darwin', async () => undefined)
    const share = ['\\\\host.example\\photos\\IMG_0001.HEIC', '//host.example/photos/IMG_0002.HEIC', 'https://host.example/IMG_0003.heic']
    const local = fakeHeic()
    const probe = async (paths: string[]) => ({ ok: [], failed: paths.map((path) => ({ path, error: 'x' })) })
    const { failed } = await probeImports([...share, local], 30, cache, probe, convert)
    expect(failed.slice(0, 3)).toEqual(share.map((path) => ({ path, error: NOT_A_LOCAL_FILE })))
    // Only the local one was handed to sips (its stand-in succeeds without writing, so sharp then fails: the Mac sentence).
    expect(convert.calls.map((c) => c.args[3])).toEqual([local])
    expect(failed[3]).toEqual({ path: local, error: HEIC_ON_MAC })
  })
})

describe('the still step of an import, STILL_LIMIT at a time (Round 6 item 5)', () => {
  it('converts at most four at once, and gives every failure back in the order the files came', async () => {
    expect(STILL_LIMIT).toBe(4)
    const files = Array.from({ length: 10 }, (_, i) => fakeHeic(`IMG_${i}.HEIC`))
    let now = 0
    let most = 0
    const convert = runner('darwin', async () => {
      now++
      most = Math.max(most, now)
      await new Promise((r) => setTimeout(r, 15))
      now--
      throw new Error('sips refused')
    })
    const probe = async (paths: string[]) => ({ ok: [], failed: paths.map((path) => ({ path, error: 'x' })) })
    const { failed } = await probeImports(files, 30, cache, probe, convert)
    expect(most).toBe(4)
    expect(failed.map((f) => basename(f.path))).toEqual(files.map((f) => basename(f)))
    expect(new Set(failed.map((f) => f.error))).toEqual(new Set([HEIC_ON_MAC]))
  })

  it('the step itself is limited, not only sips: a JPEG or an AVIF is a libvips decode too', () => {
    // sips has its own limit (below), which would hide an unlimited step in the count above; so the step's own site is read.
    const source = readFileSync(join(__dirname, '../src/main/imports.ts'), 'utf8')
    const steps = [...source.matchAll(/await mapLimit\(paths, (\w+), async \(source\)/g)]
    expect(steps).toHaveLength(1)
    expect(steps[0][1]).toBe('STILL_LIMIT')
  })
})

describe('sips, STILL_LIMIT at once whoever asks', () => {
  it('a project open that remakes many lost copies at once (locateAsset’s Promise.all) runs at most four sips', async () => {
    const files = Array.from({ length: 12 }, (_, i) => fakeHeic(`OPEN_${i}.HEIC`))
    let now = 0
    let most = 0
    const convert = runner('darwin', async () => {
      now++
      most = Math.max(most, now)
      await new Promise((r) => setTimeout(r, 15))
      now--
      throw new Error('sips refused')
    })
    // Not through probeImports' own limit: every one asked at the same moment, as project:open does.
    const ends = await Promise.allSettled(files.map((f) => readableStill(f, cache, convert)))
    expect(convert.calls).toHaveLength(12)
    expect(most).toBe(STILL_LIMIT)
    for (const end of ends) expect(end.status === 'rejected' && (end.reason as Error).message).toBe(HEIC_ON_MAC)
    expect(leftovers()).toEqual([])
  })
})

describe('a copy the disk refuses', () => {
  it('says the disk’s or the folder’s sentence, not "It may be damaged", and no folder or name', async () => {
    // A turned JPEG, which sharp converts; a FOLDER (not empty) where its copy goes, so the move into place is refused on every platform.
    const path = join(dir, 'Bride 5.30pm.jpg')
    await sharp({ create: { width: 8, height: 4, channels: 3, background: { r: 200, g: 10, b: 10 } } }).withMetadata({ orientation: 6 }).jpeg().toFile(path)
    const info = statSync(path)
    const out = join(cache, `${info.size}-${Math.round(info.mtimeMs)}-Bride 5.30pm.jpg`)
    mkdirSync(out, { recursive: true })
    writeFileSync(join(out, 'keep'), 'x')
    const why = await readableStill(path, cache, runner('darwin', async () => undefined)).then(
      () => 'converted',
      (err: Error) => err.message
    )
    expect(why).not.toBe(PICTURE_DAMAGED)
    expect(why).not.toMatch(/Bride|[\\/]/)
    expect(plainError(why)).toBe(PLAIN_FILE_LOCKED)
    expect(leftovers()).toEqual([])
  })
})

describe('a file the probe answered nothing for', () => {
  it('is a failure in its own place, said as a file that will not read, never dropped', async () => {
    const files = ['a.mp4', 'b.mp4', 'c.mp4'].map((name) => {
      const path = join(dir, name)
      writeFileSync(path, 'x')
      return path
    })
    // A stand-in that answers for the first and the last only.
    const probe = async (paths: string[]) => ({ ok: [], failed: [paths[0], paths[2]].map((path) => ({ path, error: 'x' })) })
    const { assets, failed } = await probeImports(files, 30, cache, probe, runner('darwin', async () => undefined))
    expect(assets).toEqual([])
    expect(failed.map((f) => basename(f.path))).toEqual(['a.mp4', 'b.mp4', 'c.mp4'])
    expect(plainError(failed[1].error)).toBe(PLAIN_FILE_UNREADABLE)
  })
})
