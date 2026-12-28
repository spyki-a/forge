import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, dirname, join } from 'node:path'
import sharp from 'sharp'
import type { Cutout, PrintLook } from '@shared/cutout'
import { PRINTING_FAILED, isUncut, type CutoutProgress, type PrintAsk } from '@shared/cutoutCalls'
import type { SalientParams } from '@shared/sidecar/protocol'
import { createCutouts, type Cutouts } from '../src/main/cutouts'
import { printDots } from '../src/main/render/dotsPrint'
import { PLAIN_DISK_FULL } from '@shared/errorText'

/*
 * Cutting out and printing, main's half (main/cutouts.ts), with real pictures
 * drawn here, real sharp and a stand-in for the AI helper that writes the matte
 * it is asked for. What a print looks like in the exported file:
 * tests/integration/dotsRender.int.test.ts.
 */

const disk = vi.hoisted(() => ({ full: false }))
vi.mock('node:fs/promises', async (original) => {
  const real = await original<typeof import('node:fs/promises')>()
  const writeFile = async (...args: Parameters<typeof real.writeFile>): Promise<void> => {
    if (disk.full) throw Object.assign(new Error(`ENOSPC: no space left on device, write '${String(args[0])}'`), { code: 'ENOSPC' })
    return real.writeFile(...args)
  }
  return { ...real, writeFile }
})

const LOOK: PrintLook = { kind: 'dots', dot: 0.0118, ink: '#14110f', paper: '#faf4e2' }
const WHOLE = { x: 0, y: 0, width: 1, height: 1 }

let root = ''
let made = 0
/** A photo of a red man before a blue wall, 1600 by 900, standing left of its middle; its clear twin; a picture of nothing. */
const pictures = { photo: '', clear: '', prop: '', wall: '', aside: '' }

const man = (fill: string): string => `<g fill="${fill}"><ellipse cx="500" cy="250" rx="90" ry="120"/><rect x="455" y="330" width="90" height="80"/><path d="M300 900L320 520C360 420 420 390 500 390C580 390 640 420 680 520L700 900Z"/></g>`
const svg = (body: string, back = ''): Buffer => Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="1600" height="900">${back}${body}</svg>`)

beforeAll(async () => {
  root = mkdtempSync(join(tmpdir(), 'forge-cut-'))
  mkdirSync(join(root, 'app_props'))
  for (const name of Object.keys(pictures) as (keyof typeof pictures)[]) pictures[name] = join(root, name === 'prop' ? 'app_props' : '', `Bride 5.30pm ${name}.png`)
  await sharp(svg(man('#b03020'), '<rect width="1600" height="900" fill="#2040b0"/>')).png().toFile(pictures.photo)
  await sharp(svg(man('#b03020'))).png().toFile(pictures.clear)
  copyFileSync(pictures.clear, pictures.prop)
  await sharp(svg('', '<rect width="1600" height="900" fill="#777"/>')).png().toFile(pictures.wall)
  pictures.aside = pictures.aside.replace('.png', '.jpg')
  // As a phone writes it: the pixels lie on their side, and a number says which way is up.
  await sharp(await sharp(pictures.photo).rotate(-90).png().toBuffer()).withMetadata({ orientation: 6 }).jpeg({ quality: 95 }).toFile(pictures.aside)
})
afterAll(() => rmSync(root, { recursive: true, force: true }))

interface Helper {
  status: { present: boolean } | Error
  /** What the finder does with an item: draws the man, nothing, or fails. */
  cut: 'man' | 'nothing' | 'error' | 'throw'
  asked: SalientParams[]
  statusAsked: number
  /** Waited for in the middle of a cut. */
  gate: Promise<void> | null
  /** What it says of its progress before a cut: null while another job of its own goes first. */
  progress: (number | null)[]
}
let helper: Helper
let userData = ''
let told: CutoutProgress[] = []
let cut: Cutouts

beforeEach(() => {
  disk.full = false
  helper = { status: { present: true }, cut: 'man', asked: [], statusAsked: 0, gate: null, progress: [] }
  userData = join(root, `u${made++}`)
  told = []
  cut = createCutouts({
    userData,
    ffmpeg: 'ffmpeg',
    ffprobe: 'ffprobe',
    onProgress: (update) => told.push(update),
    sidecar: () => ({
      request: (async (method: string, params: SalientParams, options?: { signal?: AbortSignal; onProgress?: (p: number | null) => void }) => {
        if (method === 'vision.salientModel') {
          helper.statusAsked++
          if (helper.status instanceof Error) throw helper.status
          return { ...helper.status, bytes: 1, label: '', host: '' }
        }
        helper.asked.push(params)
        for (const progress of helper.progress) options?.onProgress?.(progress)
        const [{ path, matte }] = params.items
        // The helper holds the size it is told to the file's own.
        const { width, height } = await sharp(path).metadata()
        if (width !== params.width || height !== params.height) return { results: [{ ms: 0, error: `${path} is another size` }] }
        await helper.gate
        if (options?.signal?.aborted) throw new Error('Cancelled')
        if (helper.cut === 'throw') throw new Error(`No such file: ${path}`)
        if (helper.cut === 'error') return { results: [{ ms: 0, error: `could not read ${path}` }] }
        await sharp(svg(helper.cut === 'man' ? man('#fff') : '', '<rect width="1600" height="900"/>'))
          .resize(1024, 1024, { fit: 'fill' })
          .greyscale()
          .png()
          .toFile(matte!)
        return { results: [{ ms: 0, box: null, coverage: 0 }] }
      }) as never
    })
  })
})

const find = (...paths: string[]): ReturnType<Cutouts['find']> => cut.find({ id: 'p1', for: 'c1', pictures: paths })
const ask = (over: Partial<PrintAsk> = {}): PrintAsk => ({ picture: pictures.photo, cut: 'subject', box: WHOLE, look: LOOK, shown: 1080, side: 1080, ...over })
const print = (...prints: PrintAsk[]): ReturnType<Cutouts['print']> => cut.print({ id: 'p1', for: 'c1', prints })
const file = (answer: Awaited<ReturnType<Cutouts['print']>>[number]): string => {
  if (!('path' in answer)) throw new Error(`nothing was printed: ${answer.missing}`)
  return answer.path
}
/** The box of what is not clear, in shares of the print. */
async function boxOf(path: string): Promise<{ left: number; top: number; right: number; foot: number }> {
  const { data, info } = await sharp(path).extractChannel(3).raw().toBuffer({ resolveWithObject: true })
  let [left, top, right, foot] = [info.width, info.height, 0, 0]
  for (let y = 0, i = 0; y < info.height; y++) {
    for (let x = 0; x < info.width; x++, i++) {
      if (data[i] < 128) continue
      left = Math.min(left, x)
      right = Math.max(right, x + 1)
      top = Math.min(top, y)
      foot = Math.max(foot, y + 1)
    }
  }
  return { left: left / info.width, top: top / info.height, right: right / info.width, foot: foot / info.height }
}

describe('finding what is in a picture', () => {
  it('asks the finder once for a photo, keeps its matte, and never asks again', async () => {
    const [found] = await find(pictures.photo)
    expect(found).toMatchObject({ path: pictures.photo, cut: 'subject', facts: { width: 1600, height: 900, found: true, edges: { top: false, foot: true, left: false, right: false } } })
    expect('facts' in found && found.facts.heads).toHaveLength(1)
    expect(helper.asked).toHaveLength(1)
    expect(helper.asked[0]).toMatchObject({ width: 1600, height: 900, items: [{ path: pictures.photo, ms: 0 }] })
    expect(dirname(helper.asked[0].items[0].matte!)).toBe(join(userData, 'cutouts'))
    expect(await find(pictures.photo)).toEqual([found])
    // The same picture under another name is the same picture.
    const copy = join(root, `copy ${made}.png`)
    copyFileSync(pictures.photo, copy)
    expect(await find(copy)).toEqual([{ ...found, path: copy }])
    expect(helper.asked).toHaveLength(1)
    expect(helper.statusAsked).toBe(1)
  })

  it('needs no finder for a picture with clear parts of its own', async () => {
    helper.status = new Error('The AI helper is not installed')
    const [found] = await find(pictures.clear)
    expect(found).toMatchObject({ cut: 'clear', facts: { found: true, edges: { foot: true, top: false } } })
    expect('facts' in found && found.facts.heads).toHaveLength(1)
    expect([helper.statusAsked, helper.asked.length]).toEqual([0, 0])
  })

  it('sees a thing in each of the app’s own props, whatever its outline', async () => {
    const [found] = await find(pictures.prop)
    expect(found).toMatchObject({ cut: 'clear', facts: { heads: [] } })
  })

  it('says that a cut waits while the AI helper is at something else, and when it goes on', async () => {
    helper.progress = [null, 0.5]
    await find(pictures.photo)
    expect(told.map((update) => update.waiting ?? false)).toEqual([false, true, false])
  })

  it('says why a picture is used whole: no finder, no helper, nothing in it, or a cut that failed', async () => {
    const whole = { cut: 'whole', facts: { width: 1600, height: 900, found: false, heads: [] } }
    helper.status = { present: false }
    expect((await find(pictures.photo, pictures.wall)).map((f) => 'because' in f && f.because)).toEqual(['finder', 'finder'])
    expect([helper.statusAsked, helper.asked.length]).toEqual([1, 0])
    helper.status = new Error('The AI helper is not installed')
    expect((await find(pictures.photo))[0]).toMatchObject({ ...whole, because: 'helper' })
    helper.status = { present: true }
    helper.cut = 'nothing'
    expect((await find(pictures.wall))[0]).toMatchObject({ ...whole, because: 'none' })
    const warned = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    for (const how of ['error', 'throw'] as const) {
      helper.cut = how
      expect((await find(pictures.photo))[0]).toMatchObject({ ...whole, because: 'failed' })
    }
    // The helper's words name the file; the log's do not.
    expect(warned.mock.calls.flat().join(' ')).not.toMatch(/Bride|forge-cut/)
    warned.mockRestore()
  })

  it('goes on past a picture that is gone, in the order asked', async () => {
    const found = await find(join(root, 'nothing here.png'), pictures.clear)
    expect(found[0]).toEqual({ path: join(root, 'nothing here.png'), gone: true })
    expect(found[1]).toMatchObject({ cut: 'clear' })
    const torn = join(root, 'torn.png')
    writeFileSync(torn, 'not a picture')
    expect(await find(torn)).toEqual([{ path: torn, gone: true }])
  })

  it('stands a phone’s photo up before the finder sees it, and takes the copy away', async () => {
    const [found] = await find(pictures.aside)
    expect(found).toMatchObject({ cut: 'subject', facts: { width: 1600, height: 900 } })
    expect(helper.asked[0]).toMatchObject({ width: 1600, height: 900 })
    expect(readdirSync(join(userData, 'cutouts')).filter((name) => !/^[0-9a-f]{16}\.matte\.png$/.test(name))).toEqual([])
    const [answer] = await print(ask({ picture: pictures.aside }))
    expect(answer).toMatchObject({ width: 1350, height: 759 })
    expect(await boxOf(file(answer))).toMatchObject({ foot: 1 })
  })
})

describe('printing', () => {
  it('writes a print with real clear parts, never a palette, and says its size', async () => {
    await find(pictures.photo)
    const [answer] = await print(ask())
    expect(answer).toMatchObject({ width: 1350, height: 759 })
    const bytes = readFileSync(file(answer))
    // The PNG's own header: its width, its height, eight bits, colour type 6, which is RGBA.
    expect([bytes.readUInt32BE(16), bytes.readUInt32BE(20), bytes[24], bytes[25]]).toEqual([1350, 759, 8, 6])
    expect(answer).toMatchObject({ size: bytes.length })
    expect(dirname(file(answer))).toBe(join(userData, 'prints'))
    expect(basename(file(answer))).toMatch(/^[0-9a-f]{16}-1593\.png$/)
  })

  it('lays the finder’s square matte over a photo that is not square, and over the part that was asked for', async () => {
    await find(pictures.photo)
    const [all, part] = await print(ask(), ask({ box: { x: 0.1, y: 0.1, width: 0.4, height: 0.6 } }))
    // The man: from 300 to 700 of 1600 across, from 130 of 900 down, and a rim of paper round him.
    const whole = await boxOf(file(all))
    expect([whole.left, whole.right, whole.foot].map((v) => Math.round(v * 100) / 100)).toEqual([0.18, 0.44, 1])
    expect(whole.top).toBeCloseTo(130 / 900, 1)
    const cropped = await boxOf(file(part))
    expect(cropped.top).toBeCloseTo((130 / 900 - 0.1) / 0.6, 1)
    expect(cropped.foot).toBe(1)
    expect(part).toMatchObject({ width: 1350, height: Math.round((1350 * 0.6 * 900) / (0.4 * 1600)) })
  })

  it('never makes the same print twice, and never draws over one', async () => {
    await find(pictures.photo)
    const [one, fresh] = await print(ask(), ask({ look: { ...LOOK, ink: '#e5281e' } }))
    expect(file(fresh)).not.toBe(file(one))
    utimesSync(file(one), 1000, 1000)
    expect(await print(ask())).toEqual([one])
    expect(statSync(file(one)).mtimeMs).toBe(1_000_000)
    expect(readdirSync(join(userData, 'prints')).filter((name) => name.endsWith('.part'))).toEqual([])
  })

  it('says what is not there: the picture, or the matte of a cut-out', async () => {
    expect(await print(ask({ picture: join(root, 'nothing here.png') }), ask(), ask({ cut: 'whole' }))).toEqual([
      { missing: 'picture' },
      { missing: 'cut' },
      expect.objectContaining({ width: 1350 })
    ])
  })

  it('prints a picture whole on bare paper, its own clear parts as well', async () => {
    const [answer] = await print(ask({ picture: pictures.clear, cut: 'whole' }))
    expect(await boxOf(file(answer))).toEqual({ left: 0, top: 0, right: 1, foot: 1 })
    // What is hidden under them is black here, as it most often is: read as light, it was all ink.
    const [red] = (await sharp(await sharp(file(answer)).extract({ left: 1000, top: 100, width: 300, height: 300 }).png().toBuffer()).stats()).channels
    expect(red.mean).toBeGreaterThan(240)
  })

  it('lifts the shadows of a person’s own cut-out, and not of one of the app’s props that looks like one', async () => {
    // The man again, dark on his left side and light on his right.
    const shaded = svg(man('url(#side)'), '<defs><linearGradient id="side" gradientUnits="userSpaceOnUse" x1="300" x2="700" y1="0" y2="0"><stop offset=".35" stop-color="#303030"/><stop offset=".65" stop-color="#e0e0e0"/></linearGradient></defs>')
    const [own, prop] = ['shaded', 'app_props'].map((folder) => join(root, folder, `shaded ${made}.png`))
    mkdirSync(dirname(own), { recursive: true })
    await sharp(shaded).png().toFile(own)
    copyFileSync(own, prop)
    const paperOnTheDarkSide = async (path: string): Promise<number> => {
      const [answer] = await print(ask({ picture: path, cut: 'clear' }))
      const { width, height } = await sharp(file(answer)).metadata()
      const side = await sharp(file(answer)).extract({ left: Math.round(0.22 * width), top: Math.round(0.7 * height), width: Math.round(0.07 * width), height: Math.round(0.25 * height) }).png().toBuffer()
      return (await sharp(side).stats()).channels[0].mean
    }
    expect(await paperOnTheDarkSide(own)).toBeGreaterThan(20 + (await paperOnTheDarkSide(prop)))
  })

  it('prints what is in the file now: a photo saved over with another picture is not the old one', async () => {
    const own = join(root, 'Bride edited.png')
    copyFileSync(pictures.photo, own)
    const [before] = await print(ask({ picture: own, cut: 'whole' }))
    copyFileSync(pictures.wall, own)
    utimesSync(own, new Date(), new Date(Date.now() + 5000))
    const [after] = await print(ask({ picture: own, cut: 'whole' }))
    expect(file(after)).not.toBe(file(before))
  })

  it('says so when the disk is full, without the name of the file', async () => {
    disk.full = true
    const warned = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    await expect(print(ask({ cut: 'whole' }))).rejects.toThrow(PLAIN_DISK_FULL)
    expect(warned.mock.calls.flat().join(' ')).not.toMatch(/prints|forge-cut/)
    warned.mockRestore()
  })

  it('paints one at a time, whoever asked', async () => {
    const order: string[] = []
    const job = { picture: pictures.photo, matte: null, cut: 'whole' as const, box: WHOLE, look: LOOK, width: 900, height: 506, cell: 9 }
    await Promise.all(['a', 'b'].map((who) => printDots(job, () => void order.push(who))))
    // Asked more than once each, or one after the other would be all there is to see.
    expect(order.filter((who) => who === 'a').length).toBeGreaterThan(1)
    expect(order.join('')).toMatch(/^a+b+$/)
  })

  it('counts what it prints, and names no file when a print fails', async () => {
    await print(ask({ cut: 'whole' }), ask({ cut: 'whole', look: { ...LOOK, dot: 0.015 } }))
    expect(told).toEqual([
      { id: 'p1', stage: 'print', at: 1, of: 2 },
      { id: 'p1', stage: 'print', at: 2, of: 2 }
    ])
    rmSync(join(userData, 'prints'), { recursive: true })
    writeFileSync(join(userData, 'prints'), 'a file where the folder goes')
    const warned = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    await expect(print(ask({ cut: 'whole' }))).rejects.toThrow(PRINTING_FAILED)
    expect(warned.mock.calls.flat().join(' ')).not.toMatch(/Bride|prints|forge-cut/)
    warned.mockRestore()
  })
})

describe('one press after another', () => {
  const gate = (): (() => void) => {
    let open = (): void => undefined
    helper.gate = new Promise((done) => (open = done))
    return open
  }
  const settled = (): Promise<void> => new Promise((done) => setTimeout(done, 30))

  it('a newer call for the same clip stops the older, and one for another clip does not', async () => {
    const open = gate()
    const first = cut.find({ id: 'a', for: 'c1', pictures: [pictures.photo] })
    const other = cut.find({ id: 'b', for: 'c2', pictures: [pictures.photo] })
    const refused = expect(first).rejects.toThrow('Cancelled')
    await settled()
    const second = cut.find({ id: 'c', for: 'c1', pictures: [pictures.clear] })
    expect((await second)[0]).toMatchObject({ cut: 'clear' })
    open()
    await refused
    expect((await other)[0]).toMatchObject({ cut: 'subject' })
  })

  it('a Stop ends the press it names, also between its finding and its printing', async () => {
    const open = gate()
    const running = expect(cut.find({ id: 'a', for: 'c1', pictures: [pictures.photo] })).rejects.toThrow('Cancelled')
    await settled()
    cut.cancel({ id: 'another' })
    cut.cancel({ id: 'a' })
    open()
    await running
    await expect(cut.print({ id: 'a', for: 'c1', prints: [ask({ cut: 'whole' })] })).rejects.toThrow('Cancelled')
    expect(existsSync(join(userData, 'prints'))).toBe(false)
  })

  it('a page that is gone stops all of it', async () => {
    const open = gate()
    const all = Promise.all(['c1', 'c2'].map((about, i) => expect(cut.find({ id: `${i}`, for: about, pictures: [pictures.photo] })).rejects.toThrow('Cancelled')))
    await settled()
    cut.stop()
    open()
    await all
  })
})

describe('a print made again', () => {
  const record = (over: Partial<Cutout> = {}): Cutout => ({ of: 'a1', cut: 'subject', box: WHOLE, look: LOOK, ...over })

  it('is the same picture under the same name, in another folder of another computer', async () => {
    await find(pictures.photo)
    const [first] = await print(ask({ side: 1920 }))
    const bytes = readFileSync(file(first))
    rmSync(join(userData, 'prints'), { recursive: true })
    const elsewhere = `C:\\Users\\A\\AppData\\Roaming\\3dit\\prints\\${basename(file(first))}`
    const again = await cut.again({ path: elsewhere, width: 1350, height: 759, cutout: record() }, pictures.photo, 1080)
    expect(again).toEqual({ path: file(first), size: bytes.length })
    expect(readFileSync(file(first)).equals(bytes)).toBe(true)
  })

  it('is the photo printed whole while its matte is not here, and says so by its name', async () => {
    const path = join(userData, 'prints', '0123456789abcdef-1593.png')
    const standIn = await cut.again({ path, width: 1350, height: 759, cutout: record() }, pictures.photo, 1080)
    expect(isUncut(standIn!.path)).toBe(true)
    expect(await boxOf(standIn!.path)).toEqual({ left: 0, top: 0, right: 1, foot: 1 })
    await find(pictures.photo)
    const cutOut = await cut.again({ path: standIn!.path, width: 1350, height: 759, cutout: record() }, pictures.photo, 1080)
    expect(isUncut(cutOut!.path)).toBe(false)
    expect((await boxOf(cutOut!.path)).left).toBeGreaterThan(0.1)
  })

  it('is nothing without its picture, and is then left as it was', async () => {
    expect(await cut.again({ path: '/prints/x.png', width: 1350, height: 759, cutout: record() }, join(root, 'nothing here.png'), 1080)).toBeNull()
  })

  it('is held from Clear, as each print made in this run is', async () => {
    const [one] = await print(ask({ cut: 'whole' }))
    expect(cut.isHeld(file(one))).toBe(true)
    expect(cut.isHeld(join(userData, 'prints', '0123456789abcdef-1593.png'))).toBe(false)
    cut.hold(join(userData, 'prints', '0123456789abcdef-1593.png'))
    expect(cut.isHeld(join(userData, 'prints', '0123456789abcdef-1593.png'))).toBe(true)
  })
})

describe('across the bridge', () => {
  const source = (path: string): string => readFileSync(join(__dirname, '..', path), 'utf8')

  it('each channel has its handler, and a print is held apart from a Clear', () => {
    const ipc = source('src/main/ipc.ts')
    expect([...ipc.matchAll(/ipcMain\.handle\(CUTOUT_CHANNELS\.(\w+), (files\.pulling\()?/g)].map((m) => [m[1], m[2] !== undefined])).toEqual([
      ['find', false],
      ['films', true],
      ['print', true],
      ['cancel', false]
    ])
    // A page that is gone, and a quit, stop what runs for it.
    expect(ipc.slice(ipc.indexOf('export function cancelSplit()')).slice(0, 120)).toContain('cutouts?.stop()')
    expect([...source('src/preload/index.ts').matchAll(/ipcRenderer\.invoke\(CUTOUT_CHANNELS\.(\w+)/g)].map((m) => m[1])).toEqual(['find', 'films', 'print', 'cancel'])
  })
})
