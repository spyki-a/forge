import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { emptyProject, type Clip, type MediaAsset, type Project } from '@shared/timeline'
import { clearPaletteOf, clearPalettes, stillsOf, type ReadAt, type WithFile } from '../src/main/render/stillFacts'

/*
 * What main reads of a still before an export (main/render/stillFacts.ts): is
 * it a PNG with a palette that has clear entries? Then that the export job
 * asks it, and that the answer reaches the plan. Real pictures are in
 * tests/integration/palettePng.int.test.ts.
 */

/** A chunk with the length it says, which may be a lie. The crc is not read. */
const chunk = (type: string, data = 0, says = data): Buffer => {
  const out = Buffer.alloc(12 + data)
  out.writeUInt32BE(says, 0)
  out.write(type, 4, 'latin1')
  return out
}
const SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
function png(colourType: number, ...chunks: Buffer[]): Buffer {
  const ihdr = chunk('IHDR', 13)
  // Width, height and depth, then the colour type.
  ihdr.set([0, 0, 0, 1, 0, 0, 0, 1, 8, colourType], 8)
  return Buffer.concat([SIGNATURE, ihdr, ...chunks])
}
const PLTE = chunk('PLTE', 6)
const TRNS = chunk('tRNS', 2)
const IDAT = chunk('IDAT', 20)
const IEND = chunk('IEND')

/** Reads a buffer as a file is read, and writes down what was asked for. */
const reader = (bytes: Buffer, asked: number[] = []): ReadAt => async (position, length) => {
  asked.push(length)
  return bytes.subarray(position, position + length)
}
const of = (bytes: Buffer): Promise<boolean | null> => clearPaletteOf(reader(bytes))

describe('a PNG with a palette and clear entries, told by its bytes', () => {
  it('a palette with tRNS before its data is one', async () => {
    expect(await of(png(3, PLTE, TRNS, IDAT, IEND))).toBe(true)
    expect(await of(png(3, chunk('gAMA', 4), PLTE, chunk('tEXt', 5000), TRNS, IDAT, IEND))).toBe(true)
  })

  it('a palette with none, or with one only after its data, is not', async () => {
    expect(await of(png(3, PLTE, IDAT, IEND))).toBe(false)
    expect(await of(png(3, PLTE, IDAT, TRNS, IEND))).toBe(false)
    expect(await of(png(3, PLTE, IEND, TRNS))).toBe(false)
    expect(await of(png(3, PLTE)), 'the file ends where a chunk does').toBe(false)
  })

  it('no other colour type is, whatever chunks it has', async () => {
    for (const type of [0, 2, 4, 6]) expect(await of(png(type, PLTE, TRNS, IDAT, IEND)), `colour type ${type}`).toBe(false)
  })

  it('no other file is: every byte of the signature counts, and a JPEG is one of them', async () => {
    const whole = png(3, PLTE, TRNS, IDAT, IEND)
    for (let i = 0; i < 8; i++) {
      const wrong = Buffer.from(whole)
      wrong[i] ^= 1
      expect(await of(wrong), `byte ${i}`).toBe(false)
    }
    const jpeg = Buffer.alloc(64, 3)
    jpeg.set([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00])
    expect(await of(jpeg)).toBe(false)
  })

  it('a file that ends before the colour type gives no answer', async () => {
    const whole = png(3, PLTE, TRNS, IDAT, IEND)
    for (const length of [0, 7, 8, 20, 25]) expect(await of(whole.subarray(0, length)), `${length} bytes`).toBeNull()
  })

  it('a palette whose chunks cannot be followed is taken as one with clear entries', async () => {
    const upToData = png(3, PLTE, IDAT, IEND)
    const plteAt = 33
    // Cut inside IHDR's crc, inside PLTE's header and inside its data.
    for (const length of [26, 32, plteAt + 3, plteAt + 7, plteAt + 12]) expect(await of(upToData.subarray(0, length)), `${length} bytes`).toBe(true)
    expect(await of(png(3, chunk('PLTE', 6, 5000), IDAT, IEND)), 'a length past the end').toBe(true)
    expect(await of(png(3, chunk('PLTE', 6, 0xffffffff), IDAT, IEND)), 'the largest length').toBe(true)
    // The disk fails after the header.
    const whole = reader(upToData)
    expect(await clearPaletteOf((at, length) => (at === 0 ? whole(at, length) : Promise.reject(new Error('EIO'))))).toBe(true)
  })

  it('but not one of another colour type', async () => {
    expect(await of(png(2, chunk('IDAT', 6, 5000)))).toBe(false)
    expect(await of(png(6).subarray(0, 30))).toBe(false)
  })

  it('64 chunks may stand before the data; at 65 it stops looking', async () => {
    const texts = (n: number): Buffer[] => Array.from({ length: n }, () => chunk('tEXt', 3))
    expect(await of(png(3, ...texts(64), IDAT, IEND))).toBe(false)
    expect(await of(png(3, ...texts(65), IDAT, IEND))).toBe(true)
    const asked: number[] = []
    await clearPaletteOf(reader(png(3, ...texts(5000), IDAT), asked))
    expect(asked.length).toBeLessThan(70)
  })

  it('reads a few dozen bytes at a time, never the file', async () => {
    const asked: number[] = []
    expect(await clearPaletteOf(reader(png(3, PLTE, chunk('iCCP', 100_000), IDAT, IEND), asked))).toBe(false)
    expect(asked.length).toBe(4)
    expect(Math.max(...asked)).toBeLessThanOrEqual(36)
  })
})

const temp = mkdtempSync(join(tmpdir(), 'forge-stills-'))
afterAll(() => rmSync(temp, { recursive: true, force: true }))
const file = (name: string, bytes: Buffer): string => {
  const path = join(temp, name)
  writeFileSync(path, bytes)
  return path
}
const CLEAR = png(3, PLTE, TRNS, IDAT, IEND)
const OPAQUE = png(2, IDAT, IEND)

describe('reading a project’s stills', () => {
  it('answers by asset id, and says nothing of a file it could not read', async () => {
    mkdirSync(join(temp, 'folder.png'))
    const stills = [
      { id: 'clear', path: file('clear.jpg', CLEAR) },
      { id: 'opaque', path: file('opaque.png', OPAQUE) },
      { id: 'empty', path: file('empty.png', Buffer.alloc(0)) },
      { id: 'missing', path: join(temp, 'missing.png') },
      { id: 'folder', path: join(temp, 'folder.png') },
      { id: '__proto__', path: join(temp, 'clear.jpg') }
    ]
    const read = await clearPalettes(stills)
    expect(Object.entries(read).sort()).toEqual([['__proto__', true], ['clear', true], ['opaque', false]])
  })

  /*
   * A device is not a file, though it answers a read: /dev/zero gives zeros
   * for ever, and a terminal would wait for a key. The folder above cannot
   * show the check, because reading a folder fails by itself; this can. With
   * the check taken out the answer here is { device: false }.
   */
  it.skipIf(process.platform === 'win32')('a device is not read, though it would answer', async () => {
    expect(await clearPalettes([{ id: 'device', path: '/dev/zero' }])).toEqual({})
  })

  it('never opens a path that is not a file of this computer', async () => {
    const opened: string[] = []
    const never: WithFile = (path) => {
      opened.push(path)
      throw new Error('opened')
    }
    const paths = ['\\\\host\\share\\a.png', '//host/share/a.png', 'a.png', '..\\a.png', 'https://host/a.png', '']
    expect(await clearPalettes(paths.map((path, i) => ({ id: String(i), path })), never)).toEqual({})
    expect(opened).toEqual([])
  })

  it('reads several at once, never hundreds, and every one', async () => {
    let now = 0
    let most = 0
    const counting: WithFile = async (_, use) => {
      most = Math.max(most, ++now)
      await new Promise((r) => setTimeout(r, 1))
      now--
      return use(reader(CLEAR))
    }
    const stills = Array.from({ length: 100 }, (_, i) => ({ id: String(i), path: `/m/${i}.png` }))
    expect(Object.keys(await clearPalettes(stills, counting))).toHaveLength(100)
    expect(most).toBeGreaterThan(1)
    expect(most).toBeLessThanOrEqual(8)
  })
})

/* -------------------------------------------------------------------- the job */

const spawned = vi.hoisted(() => ({ scripts: [] as string[] }))
/** A drive that has stopped answering: a file named stalled-… does not open until `release`. */
const drive = vi.hoisted(() => ({ asked: 0, waiting: [] as (() => void)[] }))
vi.mock('node:fs/promises', async (importOriginal) => {
  const real = await importOriginal<typeof import('node:fs/promises')>()
  const open = async (...args: Parameters<typeof real.open>): ReturnType<typeof real.open> => {
    if (String(args[0]).includes('stalled-')) {
      drive.asked++
      await new Promise<void>((release) => drive.waiting.push(release))
    }
    return real.open(...args)
  }
  return { ...real, open, default: { ...real, open } }
})
vi.mock('../src/main/ffmpeg/run', async (importOriginal) => {
  const real = await importOriginal<typeof import('../src/main/ffmpeg/run')>()
  const { readFileSync: read, writeFileSync: write } = await import('node:fs')
  return {
    ...real,
    runFfmpeg: (options: { args: string[] }) => {
      spawned.scripts.push(read(options.args[options.args.indexOf('-filter_complex_script') + 1], 'utf8'))
      write(options.args[options.args.length - 1], 'NEW')
      return { promise: Promise.resolve(), cancel: () => undefined }
    }
  }
})

const still = (id: string, path: string, more: Partial<MediaAsset> = {}): MediaAsset => ({
  id, path, name: id, kind: 'image', durationFrames: 60, width: 768, height: 768, fps: null, hasVideo: true, hasAudio: false, size: 0, ...more
})
const shaken = (assetId: string): Clip => ({
  id: `c-${assetId}`, assetId, trackId: 'v1', start: 0, duration: 60, inPoint: 0, volume: 1,
  transform: { x: 0, y: 0, scale: 1, rotation: 0, opacity: 1 }, color: { brightness: 0, contrast: 1, saturation: 1 },
  motion: { kind: 'shake', amount: 0.41, hz: 17, decay: 0.46 }
})
const projectOf = (asset: MediaAsset): Project => ({ ...emptyProject(), assets: [asset], clips: [shaken(asset.id)] })

describe('which pictures are read', () => {
  it('the stills a clip uses, each once: not a video, not drawn frames, not one that is only in the pool', () => {
    const assets = [
      still('used', '/m/a.png'), still('pool', '/m/b.png'), still('film', '/m/c.mov', { kind: 'video', fps: 30 }),
      still('drawn', '/m/d.png', { frames: { pattern: '/m/%d.png', count: 3 } }), still('other', '/m/e.jpg')
    ]
    const clips = ['used', 'film', 'drawn', 'other', 'used'].map(shaken)
    expect(stillsOf({ ...emptyProject(), assets, clips }).map((a) => a.id)).toEqual(['used', 'other'])
  })
})

describe('the export job reads them and the plan gets the answer', () => {
  let n = 0
  beforeEach(() => {
    spawned.scripts.length = 0
  })
  afterEach(() => vi.restoreAllMocks())

  async function start(asset: MediaAsset, smuggled?: Record<string, boolean>): Promise<{ handle: { promise: Promise<unknown>; cancel: () => void }; out: string }> {
    const { startRender } = await import('../src/main/render/renderJob')
    const out = join(temp, `out-${++n}`)
    mkdirSync(out)
    const options = { project: projectOf(asset), outputPath: join(out, 'Final.mp4'), tempDir: join(temp, 'tmp'), ...(smuggled ? { clearPalette: smuggled } : {}) }
    return { handle: startRender(options as Parameters<typeof startRender>[0], () => undefined), out }
  }
  async function graph(asset: MediaAsset, smuggled?: Record<string, boolean>): Promise<string> {
    await (await start(asset, smuggled)).handle.promise
    expect(spawned.scripts).toHaveLength(1)
    expect(spawned.scripts[0]).toContain('zoompan=')
    return spawned.scripts[0]
  }

  it('a palette picture saved as .jpg is converted', async () => {
    expect(await graph(still('p', file('logo.jpg', CLEAR)))).toContain('[0:v]format=rgba,')
  })

  it('an opaque .png is not', async () => {
    expect(await graph(still('p', file('photo.png', OPAQUE)))).not.toContain('format=rgba')
  })

  it('a value the caller’s options carry never reaches the plan, read or not', async () => {
    expect(await graph(still('p', file('photo.png', OPAQUE)), { p: true })).not.toContain('format=rgba')
    spawned.scripts.length = 0
    // Not there to be read: no answer, so the name decides, not the caller.
    expect(await graph(still('p', join(temp, 'gone.png')), { p: false })).toContain('[0:v]format=rgba,')
  })

  it('a file it cannot read is passed over without a word', async () => {
    const said = (['log', 'warn', 'error', 'info', 'debug'] as const).map((level) => vi.spyOn(console, level).mockImplementation(() => undefined))
    await graph(still('p', join(temp, 'gone.png')))
    for (const spy of said) expect(spy).not.toHaveBeenCalled()
  })

  it('a cancel while they are read: cancelled, and no ffmpeg', async () => {
    const { handle, out } = await start(still('p', file('logo.jpg', CLEAR)))
    writeFileSync(join(out, 'Final.mp4'), 'OLD')
    handle.cancel()
    const err = await handle.promise.then(() => null, (e: unknown) => e)
    expect((err as Error)?.name).toBe('CancelledError')
    expect(spawned.scripts).toHaveLength(0)
    expect(readdirSync(out)).toEqual(['Final.mp4'])
    expect(readFileSync(join(out, 'Final.mp4'), 'utf8')).toBe('OLD')
  })

  it('a cancel does not wait for a drive that has stopped answering, and opens nothing more', async () => {
    const { startRender } = await import('../src/main/render/renderJob')
    const assets = Array.from({ length: 20 }, (_, i) => still(`s${i}`, join(temp, `stalled-${i}.png`)))
    const project = { ...emptyProject(), assets, clips: assets.map((a) => shaken(a.id)) }
    const handle = startRender({ project, outputPath: join(temp, 'Stalled.mp4'), tempDir: join(temp, 'tmp') }, () => undefined)
    await vi.waitFor(() => expect(drive.asked).toBeGreaterThan(0))
    const asked = drive.asked
    expect(asked).toBeLessThan(20)
    handle.cancel()
    const outcome = await Promise.race([
      handle.promise.then(() => 'finished', (e: unknown) => (e as Error).name),
      new Promise((r) => setTimeout(() => r('still waiting'), 2000))
    ])
    expect(outcome).toBe('CancelledError')
    // The drive comes back: the reads already asked for end, and no other file is opened.
    drive.waiting.splice(0).forEach((release) => release())
    await new Promise((r) => setTimeout(r, 100))
    expect(drive.asked).toBe(asked)
    expect(spawned.scripts).toHaveLength(0)
  })

  it('with no still to read, ffmpeg starts at once, as it did', async () => {
    const { handle } = await start(still('v', '/m/a.mp4', { kind: 'video', fps: 30 }))
    expect(spawned.scripts).toHaveLength(1)
    await handle.promise
  })
})
