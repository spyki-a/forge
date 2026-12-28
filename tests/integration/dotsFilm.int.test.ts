import { mkdtemp, readdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import ffprobeInstaller from '@ffprobe-installer/ffprobe'
import sharp from 'sharp'
import { beforeAll, describe, expect, it } from 'vitest'
import { SMALL, calm } from '@shared/render/dotsFilm'
import { planesOf, printFilm, smallFrames, type FilmPrint, type FilmStretch } from '../../src/main/render/dotsFilm'
import { printDots } from '../../src/main/render/dotsPrint'
import { rampSourceAt } from '@shared/render/speed'
import { ciNotice } from './helperDiag'
import { FFMPEG, outputDir, run } from './output'

/*
 * A moving person in dots: a made-up one, a head and shoulders that walk to
 * the right, a step a frame, so that every frame says which it is.
 */
const [W, H, FPS] = [240, 320, 30]
const LOOK = { kind: 'dots', dot: 0.03, ink: '#14110f', paper: '#faf4e2' } as const
const WHOLE = { x: 0, y: 0, width: 1, height: 1 }
const goes = new AbortController().signal
let dir = ''
let film = ''

const person = (x: number, ink: string, ground: string, skin: string): string =>
  `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}"><defs><radialGradient id="s" cx=".35" cy=".35" r=".8"><stop offset="0" stop-color="${skin}"/><stop offset="1" stop-color="${ink}"/></radialGradient></defs>
  <rect width="100%" height="100%" fill="${ground}"/><rect x="${x - 60}" y="190" width="120" height="140" rx="40" fill="url(#s)"/><ellipse cx="${x}" cy="130" rx="42" ry="56" fill="url(#s)"/>${ink === '#fff' ? '' : [-16, 16].map((e) => `<ellipse cx="${x + e}" cy="120" rx="9" ry="4" fill="#201410"/><path d="M${x + e - 12} 210h24M${x + e - 12} 224h24M${x + e - 12} 238h24" stroke="#e8e4da" stroke-width="5"/>`).join('')}</svg>`
const xAt = (frame: number): number => 70 + 2 * frame
const maskOf = (frame: number): Promise<Buffer> =>
  sharp(Buffer.from(person(xAt(frame), '#fff', '#000', '#fff'))).resize(SMALL, SMALL, { fit: 'fill' }).extractChannel(0).raw().toBuffer()

beforeAll(async () => {
  dir = await outputDir('dots-film')
  for (let i = 0; i < 45; i++) await sharp(Buffer.from(person(xAt(i), '#301810', '#8a93a0', '#f2c9a8'))).png().toFile(join(dir, `in-${String(i).padStart(2, '0')}.png`))
  film = join(dir, 'in.mp4')
  await run(FFMPEG, ['-v', 'error', '-y', '-framerate', String(FPS), '-i', join(dir, 'in-%02d.png'), '-c:v', 'libx264', '-crf', '8', '-pix_fmt', 'yuv420p', film])
})

const pixels = async (path: string, format: 'rgb24' | 'gray'): Promise<Buffer> =>
  (await run(FFMPEG, ['-v', 'error', '-i', path, '-f', 'rawvideo', '-pix_fmt', format, '-'], { encoding: 'buffer', maxBuffer: 1 << 28 })).stdout as unknown as Buffer

/** Frames of the film `shown`, cut by their own masks, printed. */
async function made(name: string, runs: FilmStretch['film']['runs'], shown: number[], more: Partial<FilmPrint> = {}): Promise<{ colour: Buffer; matte: Buffer | null }> {
  const stretch: FilmStretch = { path: film, width: W, height: H, film: { fps: FPS, runs } }
  const [rgb, light, mask] = ['rgb', 'light', 'person'].map((kind) => join(dir, `${name}.${kind}`))
  await smallFrames(stretch, { rgb, light }, goes)
  expect((await planesOf(light)).length).toBe(shown.length)
  await writeFile(mask, Buffer.concat(await Promise.all(shown.map(maskOf))))
  const to = { colour: join(dir, `${name}.mp4`), matte: join(dir, `${name}-matte.mp4`), work: dir }
  const whole = more.person === null
  await printFilm(stretch, { light, person: mask, box: WHOLE, look: LOOK, width: W, height: H, cell: 7.2, ...more }, to, goes)
  return { colour: await pixels(to.colour, 'rgb24'), matte: whole || more.look?.ground ? null : await pixels(to.matte, 'gray') }
}
/** The middle of what is seen in each frame, across. */
const middles = (matte: Buffer): number[] =>
  Array.from({ length: matte.length / (W * H) }, (_, f) => {
    let [sum, n] = [0, 0]
    for (let x = 0; x < W; x++) if (matte[(f * H + 130) * W + x] > 127) [sum, n] = [sum + x, n + 1]
    return sum / n
  })
/** Where the head's own shadow side is printed: the picture's place, told from its ink. */
const range = (from: number, count: number): number[] => Array.from({ length: count }, (_, i) => from + i)

describe('a moving print', () => {
  it('is the still print of the same frame, dot for dot, but for the pixels at the edges of dots', async () => {
    const { colour, matte } = await made('one', [{ at: 0, frames: 45 }], range(0, 45))
    const frame = 12
    const still = join(dir, 'still.matte.png')
    await sharp(await maskOf(frame), { raw: { width: SMALL, height: SMALL, channels: 1 } }).png().toFile(still)
    const print = await printDots({ picture: join(dir, `in-${frame}.png`), matte: still, cut: 'subject', box: WHOLE, look: LOOK, width: W, height: H, cell: 7.2 }, () => undefined)
    const own = await sharp(print).ensureAlpha().raw().toBuffer()
    let [other, both, outline] = [0, 0, 0]
    for (let i = 0; i < W * H; i++) {
      const [seen, seenThere] = [matte![frame * W * H + i] / 255, own[i * 4 + 3] / 255]
      if (Math.abs(seen - seenThere) > 0.5) outline++
      if (seen < 0.98 || seenThere < 0.98) continue
      both++
      if (Math.abs(colour[(frame * W * H + i) * 3 + 1] - own[i * 4 + 1]) > 96) other++
    }
    console.info(`other colour ${((100 * other) / both).toFixed(2)} %, outline ${((100 * outline) / (W * H)).toFixed(2)} %`)
    expect(both).toBeGreaterThan(0.2 * W * H)
    expect(other / both, `${((100 * other) / both).toFixed(2)} %`).toBeLessThan(0.012)
    expect(outline / (W * H)).toBeLessThan(0.01)
    // The paper is a colour card's, as the export makes one of its picture, to a level.
    const card = join(dir, 'card.png')
    await sharp({ create: { width: 16, height: 16, channels: 4, background: LOOK.paper } }).png().toFile(card)
    const yuv = async (path: string, w: number, h: number): Promise<number[]> => {
      const planes = (await run(FFMPEG, ['-v', 'error', '-i', path, '-vf', 'format=yuva420p,format=yuv420p', '-frames:v', '1', '-f', 'rawvideo', '-'], { encoding: 'buffer' })).stdout as unknown as Buffer
      // The middle one of a patch: a dot begins in it, faintly, in the still as here.
      const middle = (at: number, wide: number): number => [0, 1, 2, 3, 4, 5].flatMap((y) => [...planes.subarray(at + (y + 1) * wide + 1, at + (y + 1) * wide + 7)]).sort((a, b) => a - b)[18]
      return [middle(0, w), middle(w * h, w / 2), middle((w * h * 5) / 4, w / 2)]
    }
    const [printed, wanted] = [await yuv(join(dir, 'one.mp4'), W, H), await yuv(card, 16, 16)]
    expect(printed).toEqual(wanted)
  })

  it('over three cuts, one of them a single frame after the last, has each frame once, and each with its own outline', async () => {
    const runs = [{ at: 30 / FPS, frames: 9 }, { at: 4 / FPS, frames: 7 }, { at: 12 / FPS, frames: 1 }, { at: 20 / FPS, frames: 5 }]
    const shown = [...range(30, 9), ...range(4, 7), 12, ...range(20, 5)]
    const { matte, colour } = await made('cuts', runs, shown)
    expect(colour.length / (W * H * 3)).toBe(shown.length)
    middles(matte!).forEach((x, i) => expect(Math.abs(x - xAt(shown[i])), `outline of frame ${i}`).toBeLessThan(2.5))
    // The person inside it: printed whole, their dark side is where they are.
    const { colour: open } = await made('cuts-whole', runs, shown, { person: null })
    const first = await made('whole', [{ at: 0, frames: 45 }], range(0, 45), { person: null })
    const apart = (i: number, frame: number): number => {
      let off = 0
      for (let p = 1; p < W * H * 3; p += 3) if (Math.abs(open[i * W * H * 3 + p] - first.colour[frame * W * H * 3 + p]) > 96) off++
      return off
    }
    shown.forEach((frame, i) => {
      const near = [frame - 2, frame - 1, frame, frame + 1, frame + 2].filter((f) => f >= 0 && f < 45)
      expect(near.reduce((a, b) => (apart(i, b) < apart(i, a) ? b : a)), `picture of frame ${i}`).toBe(frame)
    })
  })
})

/*
 * Which frame of the film stands where: films whose every frame says its own
 * number, twelve squares of black and white, so that a print's lips are held
 * to a frame and not to a feeling.
 */
describe('the frames of a print are the timeline’s own', () => {
  const [CW, CH, BITS] = [192, 64, 12]
  const counting = async (name: string, rate: string, frames: number, size = `${CW}:${CH}`, folder = dir, apart = 48): Promise<string> => {
    const raw = Buffer.alloc(CW * CH * frames)
    for (let f = 0; f < frames; f++) for (let i = 0; i < CW * CH; i++) raw[f * CW * CH + i] = (f >> Math.floor((i % CW) / (CW / BITS))) & 1 ? 235 : 20
    const [plain, path] = [join(dir, 'counting.gray'), join(folder, name)]
    await writeFile(plain, raw)
    await run(FFMPEG, ['-v', 'error', '-y', '-f', 'rawvideo', '-pix_fmt', 'gray', '-s', `${CW}x${CH}`, '-r', rate, '-i', plain, '-vf', `scale=${size}`, ...(name.endsWith('.avi') ? ['-c:v', 'mpeg4', '-q:v', '2'] : ['-c:v', 'libx264', '-preset', 'veryfast', '-crf', '12', '-g', String(apart)]), '-pix_fmt', 'yuv420p', path])
    return path
  }
  const numberOf = (plane: Uint8Array): number => Array.from({ length: BITS }, (_, b) => (plane[SMALL * (SMALL / 2) + Math.floor(((b + 0.5) * SMALL) / BITS)] > 128 ? 1 << b : 0)).reduce((a, b) => a + b)
  const numbers = async (path: string, film: FilmStretch['film'], name: string): Promise<number[]> => {
    const to = { rgb: join(dir, `${name}.rgb`), light: join(dir, `${name}.light`) }
    await smallFrames({ path, width: CW, height: CH, film }, to, goes)
    return (await planesOf(to.light)).map(numberOf)
  }
  /** The film's frame the timeline shows `k` of its own after the cut: the last one whose moment is nearer to this frame of it, or an earlier, than to the next. By arithmetic, and none of the graph's. */
  const shows = (rate: number, { at, frames, speed = 1, to = speed }: FilmStretch['film']['runs'][number], k: number): number => {
    const long = (frames / FPS) * (to === speed ? speed : (to - speed) / Math.log(to / speed))
    const until = at + rampSourceAt(speed, to, long, (k + 0.5) / FPS)
    return Math.ceil(until * rate - 1e-3) - 1
  }

  it.each([['24', 24, 'mp4'], ['25', 25, 'mp4'], ['30000/1001', 30000 / 1001, 'mp4'], ['30', 30, 'mp4'], ['50', 50, 'mp4'], ['60', 60, 'mp4'], ['25', 25, 'avi']] as const)('of a film of %s pictures a second, at its own speed, at twice it and on a ramp', async (rate, per, kind) => {
    const path = await counting(`counting-${Math.round(per)}.${kind}`, rate, Math.ceil(per * 5))
    const runs = [{ at: 39 / FPS, frames: 4 }, { at: 61 / FPS, frames: 4, speed: 2 }, { at: 80 / FPS, frames: 4, speed: 1.2, to: 1.4 }, { at: 0, frames: 4 }]
    const seen = await numbers(path, { fps: FPS, runs }, `n${Math.round(per)}${kind}`)
    expect(seen).toEqual(runs.flatMap((one) => [0, 1, 2, 3].map((k) => shows(per, one, k))))
  })

  // The second kind is x264's own habit: opened a moment early, it had no key frame to come, and ffmpeg crashed.
  it.each([['half a second', 15], ['eight seconds', 250]] as const)('of a file with no index of its key frames, one every %s, wherever it is cut', async (_name, apart) => {
    // Not beside the others: the type checker reads every .ts under tests.
    const folder = await mkdtemp(join(tmpdir(), 'forge-dots-'))
    const path = await counting('counting.ts', '30', 540, undefined, folder, apart)
    const places = [0, 0.05, 0.4, 1.7, 2.03, 4.4, 7.77, 15.9].map((at) => Math.round(at * FPS))
    const seen = await numbers(path, { fps: FPS, runs: places.map((place) => ({ at: place / FPS, frames: 40 })) }, 'ts')
    expect(seen).toEqual(places.flatMap((place) => range(place, 40)))
    await rm(folder, { recursive: true, force: true })
  })

  it('are each mixed with their neighbours, and none is lost or late, also where ffmpeg keeps its first mix to itself as the build of 2018 does', async () => {
    const frames = 9
    const raw = Buffer.alloc(CW * CH * frames)
    // Each a step of light, and the steps are not alike: a mix says which three it is of.
    const light = (f: number): number => 20 + 3 * f * f
    for (let f = 0; f < frames; f++) raw.fill(light(f), f * CW * CH, (f + 1) * CW * CH)
    const path = join(dir, 'steps.gray')
    await writeFile(path, raw)
    const mixed = async (count: number, rate: number, graph: string): Promise<number[]> => {
      const { stdout } = await run(FFMPEG, ['-v', 'error', '-f', 'rawvideo', '-pix_fmt', 'gray', '-s', `${CW}x${CH}`, '-r', String(rate), '-i', path, '-vf', `trim=end_frame=${count},${graph}`, '-vsync', '0', '-f', 'rawvideo', '-pix_fmt', 'gray', '-'], { encoding: 'buffer' })
      const out = stdout as unknown as Buffer
      return Array.from({ length: out.length / (CW * CH) }, (_, f) => out[f * CW * CH])
    }
    // Three frames are one mix, or none where the first is kept: then what is asked for by hand here is how this ffmpeg is.
    const own = (await mixed(3, FPS, 'tmix=frames=3')).length
    expect([0, 1]).toContain(own)
    const keeps = (graph: string): string => graph.replace(/(tmix=[^,]*)/, '$1,trim=start_frame=1')
    for (const count of [1, 2, frames]) {
      for (const rate of [24, 30, 30000 / 1001, 60]) {
        const at = (f: number): number => light(Math.max(0, Math.min(count - 1, f)))
        const wanted = range(0, count).map((f) => Math.floor((at(f - 1) + 2 * at(f) + at(f + 1)) / 4))
        expect(keeps(calm(rate))).not.toBe(calm(rate))
        expect(await mixed(count, rate, calm(rate)), `${count} at ${rate}`).toEqual(wanted)
        if (own === 1) expect(await mixed(count, rate, keeps(calm(rate))), `${count} at ${rate}, the first mix kept`).toEqual(wanted)
      }
    }
  })

  it('of a recorded window that was made larger in the middle', async () => {
    const parts = [await counting('small.mkv', '30', 60), await counting('wide.mkv', '30', 60, '384:128')]
    const [list, path] = [join(dir, 'parts.txt'), join(dir, 'window.mkv')]
    await writeFile(list, parts.map((part) => `file '${part.replace(/\\/g, '/').replace(/'/g, "'\\''")}'`).join('\n'))
    await run(FFMPEG, ['-v', 'error', '-y', '-f', 'concat', '-safe', '0', '-i', list, '-c', 'copy', path])
    const { stdout } = await run(FFMPEG, ['-v', 'error', '-reinit_filter:v', '0', '-i', path, '-vf', "scale,select='eq(n,0)'", '-vsync', '0', '-f', 'framemd5', '-'])
    if (String(stdout).split('\n').filter((l) => l !== '' && !l.startsWith('#')).length !== 1) return ciNotice('dotsFilm.int: -reinit_filter', 'this build of ffmpeg builds the graph again whatever -reinit_filter says: a print of a recorded window that changes size is not checked.')
    // Its second half counts from 0 again.
    const seen = await numbers(path, { fps: FPS, runs: [{ at: 55 / FPS, frames: 12 }] }, 'window')
    expect(seen).toEqual([...range(55, 5), ...range(0, 7)])
  })
})

describe('a print as a file', () => {
  const stretch = (runs: FilmStretch['film']['runs']): FilmStretch => ({ path: film, width: W, height: H, film: { fps: FPS, runs } })
  const parts = (name: string): { rgb: string; light: string; person: string } => ({ rgb: join(dir, `${name}.rgb`), light: join(dir, `${name}.light`), person: join(dir, `${name}.person`) })
  const ready = async (name: string, runs: FilmStretch['film']['runs'], shown: number[]): Promise<Omit<FilmPrint, 'width' | 'height'>> => {
    const p = parts(name)
    await smallFrames(stretch(runs), p, goes)
    await writeFile(p.person, Buffer.concat(await Promise.all(shown.map(maskOf))))
    return { light: p.light, person: p.person, box: WHOLE, look: LOOK, cell: 7.2 }
  }

  it('says its colours in both of its files, as a card’s picture has them: the picture alone does not show a wrong word', async () => {
    await made('said', [{ at: 0, frames: 10 }], range(0, 10))
    for (const name of ['said.mp4', 'said-matte.mp4']) {
      const { stdout } = await run(ffprobeInstaller.path, ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=color_space,color_transfer,color_primaries,color_range', '-of', 'json', join(dir, name)])
      expect(JSON.parse(String(stdout)).streams[0], name).toEqual({ color_range: 'tv', color_space: 'smpte170m', color_transfer: 'iec61966-2-1', color_primaries: 'bt709' })
    }
  })

  it('is refused at an odd size, and leaves nothing', async () => {
    const what = await ready('odd', [{ at: 0, frames: 3 }], range(0, 3))
    for (const [width, height] of [[W - 1, H], [W, H - 1]])
      await expect(printFilm(stretch([{ at: 0, frames: 3 }]), { ...what, width, height }, { colour: join(dir, 'odd.mp4'), matte: join(dir, 'odd-matte.mp4'), work: dir }, goes)).rejects.toThrow('even size')
    expect((await readdir(dir)).filter((name) => /^odd.*mp4$|part$|screen$/.test(name))).toEqual([])
  })

  it('stopped, and made again at once under the same name: the first one takes nothing of the second’s with it', async () => {
    const what = await ready('again', [{ at: 0, frames: 45 }], range(0, 45))
    const to = { colour: join(dir, 'again.mp4'), matte: join(dir, 'again-matte.mp4'), work: dir }
    const once = (signal: AbortSignal): Promise<string> => printFilm(stretch([{ at: 0, frames: 45 }]), { ...what, width: 2 * W, height: 2 * H }, to, signal).then(() => 'made', (err: Error) => err.name)
    const first = new AbortController()
    const one = once(first.signal)
    while (!(await readdir(dir)).some((name) => name.endsWith('.part'))) await new Promise((done) => setTimeout(done, 5))
    first.abort()
    const two = once(goes)
    expect([await one, await two]).toEqual(['CancelledError', 'made'])
    expect((await readdir(dir)).filter((name) => /^again.*mp4$|part$|screen$/.test(name)).sort()).toEqual(['again-matte.mp4', 'again.mp4'])
    for (const name of [to.colour, to.matte]) expect((await run(FFMPEG, ['-v', 'error', '-i', name, '-f', 'framemd5', '-'])).stdout.toString().split('\n').filter((l) => /^0,/.test(l)).length).toBe(45)
  })

  it('on a ground of its own is the still’s, beside it, for the cards that have no clip under them', async () => {
    const look = { ...LOOK, ground: '#e4572e' }
    const { colour } = await made('ground', [{ at: 0, frames: 15 }], range(0, 15), { look })
    const matte = join(dir, 'ground.matte.png')
    await sharp(await maskOf(7), { raw: { width: SMALL, height: SMALL, channels: 1 } }).png().toFile(matte)
    const still = await sharp(await printDots({ picture: join(dir, 'in-07.png'), matte, cut: 'subject', box: WHOLE, look, width: W, height: H, cell: 7.2 }, () => undefined)).removeAlpha().raw().toBuffer()
    // An edge is half a colour coarser in a film: whole places are held, a pixel in from any edge of the still.
    let [held, off] = [0, 0]
    for (let y = 2; y < H - 2; y++) for (let x = 2; x < W - 2; x++) {
      const i = y * W + x
      const same = [1, 2].every((d) => [i - d, i + d, i - d * W, i + d * W].every((n) => Math.abs(still[n * 3 + 1] - still[i * 3 + 1]) < 8))
      if (!same) continue
      held++
      if ([0, 1, 2].some((c) => Math.abs(colour[(7 * W * H + i) * 3 + c] - still[i * 3 + c]) > 40)) off++
    }
    expect(held).toBeGreaterThan(0.3 * W * H)
    expect(off / held).toBeLessThan(0.01)
  })
})
