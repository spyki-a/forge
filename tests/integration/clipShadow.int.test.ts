import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { buildRenderPlan, clipBox, type RenderRequest } from '@shared/render/plan'
import { defaultMask, type Mask } from '@shared/render/mask'
import { GLOW, SHADOW, type ClipShadow } from '@shared/render/shadow'
import { emptyProject, splitClip, type Clip, type MediaAsset, type Project, type Track } from '@shared/timeline'
import { FFMPEG } from './output'

/*
 * A shadow under a clip and a glow round it (render/shadow.ts), through ffmpeg
 * on every kind of clip that casts. As text each of them looks right; whether
 * the cast is there, where it lies, and that the clip itself is not touched,
 * only the frames say. All pictures are drawn here.
 */

const run = promisify(execFile)
const QUIET = ['-hide_banner', '-loglevel', 'error', '-y']
const W = 320
const H = 240
const FPS = 10
const FRAMES = 20
/** The grey everything stands on. */
const BACK = 0x80
const BLUE: ClipShadow = { ...GLOW, color: '#0000ff' }

let dir = ''
const at = (name: string): string => join(dir, name)

beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), 'forge-clip-shadow-'))
  const make = (source: string, vf: string, out: string, ...more: string[]): Promise<unknown> =>
    run(FFMPEG, [...QUIET, '-f', 'lavfi', '-i', source, '-vf', vf, ...more, at(out)])
  const one = ['-frames:v', '1']
  await make(`color=c=0x808080:size=${W}x${H}`, 'null', 'grey.png', ...one)
  // Red on the left, green on the right, so a picture that moved or changed colour is seen.
  await make('color=c=red:size=400x300', 'drawbox=x=200:y=0:w=200:h=300:color=0x00a000:t=fill', 'photo.png', ...one)
  await make('color=c=white:size=1000x1000', 'null', 'white.png', ...one)
  // A disc on a clear canvas, as a palette picture: the kind the app's own props are.
  await make('color=c=0xe0c000:size=160x160:rate=10:duration=0.1', "format=rgba,geq=r='r(X,Y)':g='g(X,Y)':b='b(X,Y)':a='255*lte(hypot(X-80,Y-80),70)',split[a][b];[a]palettegen[p];[b][p]paletteuse", 'prop.png', ...one)
  // The left half of a frame lit: a word's ink, and the cut-out of a clip sticker.
  await make(`color=c=black:size=${W}x${H}`, `drawbox=x=${W / 4}:y=${H / 4}:w=${W / 2}:h=${H / 2}:color=white:t=fill`, 'word.png', ...one)
  await make('color=c=0x00c0c0:size=160x160:rate=10:duration=2', 'null', 'sticker.mp4', '-pix_fmt', 'yuv420p')
  await make('color=c=black:size=160x160:rate=10:duration=2', 'drawbox=x=40:y=40:w=80:h=80:color=white:t=fill', 'sticker.matte.mp4', '-pix_fmt', 'yuv420p')
  await make(`color=c=black:size=${W}x${H}`, "format=gray,geq=lum='255*X/W'", 'wipe.png', ...one)
  await make('color=c=0xa04020:size=300x300', 'format=rgba', 'far.png', ...one)
  await make('color=c=white@0:size=300x300,format=rgba', 'drawbox=x=100:y=100:w=100:h=100:color=yellow@1:t=fill:replace=1', 'near.png', ...one)
}, 180_000)

afterAll(async () => {
  await rm(dir, { recursive: true, force: true }).catch(() => undefined)
})

const still = (id: string, file: string, width: number, height: number, more: Partial<MediaAsset> = {}): MediaAsset => ({
  id, path: at(file), name: id, kind: 'image', durationFrames: FRAMES, width, height, fps: null, hasVideo: true, hasAudio: false, size: 0, ...more
})
const clip = (id: string, assetId: string, trackId: string, more: Partial<Clip> = {}, place: Partial<Clip['transform']> = {}): Clip => ({
  id, assetId, trackId, start: 0, duration: FRAMES, inPoint: 0, volume: 1,
  transform: { x: 0, y: 0, scale: 1, rotation: 0, opacity: 1, fit: 'cover', ...place },
  color: { brightness: 0, contrast: 1, saturation: 1 },
  ...more
})
function projectOf(clips: Clip[], canvas = { width: W, height: H }): Project {
  const empty = emptyProject()
  const track = (id: string): Track => ({ id, kind: 'video', name: id, muted: false, hidden: false, locked: false })
  return {
    ...empty,
    settings: { ...canvas, fps: FPS, sampleRate: 48000 },
    tracks: ['v1', 'v2', 'v3'].map(track),
    assets: [
      still('grey', 'grey.png', W, H),
      still('photo', 'photo.png', 400, 300),
      still('white', 'white.png', 1000, 1000),
      still('prop', 'prop.png', 160, 160),
      still('word', 'word.png', W, H),
      still('person', 'far.png', 300, 300),
      still('sticker', 'sticker.mp4', 160, 160, { kind: 'video', fps: FPS, matte: at('sticker.matte.mp4') })
    ],
    parallax: { person: { width: 300, height: 300, separated: true, spread: 1, subject: true, layers: [{ file: at('far.png'), index: 0, depth: 0, coverage: 1 }, { file: at('near.png'), index: 1, depth: 1, coverage: 0.1 }] } },
    captions: { ...empty.captions, enabled: false },
    clips: [clip('back', 'grey', 'v1'), ...clips]
  }
}

type Read = (x: number, y: number) => [number, number, number]
/** Frames `ns` of the export, before it is encoded: each a reader of one pixel. */
async function frames(clips: Clip[], ns: number[], more: { graph?: (text: string) => string; canvas?: { width: number; height: number }; range?: RenderRequest['range'] } = {}): Promise<Read[]> {
  const canvas = more.canvas ?? { width: W, height: H }
  const { args } = buildRenderPlan({
    project: projectOf(clips, canvas),
    outputPath: at('never.mp4'),
    resolveAsset: () => at('wipe.png'),
    extraTransitions: [{ id: 'wipe', label: 'Wipe', family: 'smooth', tier: 1, defaultFrames: 4, mask: 'wipe.png' }],
    ...(more.range ? { range: more.range } : {})
  })
  const from = args.indexOf('-filter_complex')
  const graph = (more.graph ?? ((text) => text))(args[from + 1])
  const picked = `select='${ns.map((n) => `eq(n,${n})`).join('+')}'[vout]`
  expect(graph.split('[vout]')).toHaveLength(2)
  const { stdout } = await run(
    FFMPEG,
    [...args.slice(0, from), '-filter_complex', graph.replace('[vout]', `,${picked}`), '-map', '[vout]', '-vsync', '0', '-frames:v', `${ns.length}`, '-f', 'rawvideo', '-pix_fmt', 'rgb24', 'pipe:1', '-map', '[aout]', '-t', '0.1', '-f', 'null', '-'],
    { encoding: 'buffer', maxBuffer: 256 * 1024 * 1024 }
  )
  const all = stdout as unknown as Buffer
  const size = canvas.width * canvas.height * 3
  expect(all.length, 'every frame asked for is there').toBe(size * ns.length)
  return ns.map((_, i) => (x, y) => {
    const o = i * size + (Math.round(y) * canvas.width + Math.round(x)) * 3
    return [all[o], all[o + 1], all[o + 2]]
  })
}
const apart = (a: readonly number[], b: readonly number[]): number => Math.max(...a.map((v, i) => Math.abs(v - b[i])))
const light = ([r, g, b]: number[]): number => 0.299 * r + 0.587 * g + 0.114 * b
const blue = ([r, g, b]: number[]): number => b - (r + g) / 2
/** How many pixels of two frames differ at all, and by how much at most. */
function difference(a: Read, b: Read): { pixels: number; most: number } {
  let pixels = 0
  let most = 0
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const d = apart(a(x, y), b(x, y))
      if (d > 0) pixels++
      if (d > most) most = d
    }
  }
  return { pixels, most }
}

const rounded: Mask = { ...defaultMask('reveal'), shape: { ...defaultMask().shape, kind: 'rectangle', x: 0.5, y: 0.5, width: 0.5, height: 0.5, radius: 0.3, feather: 0 } }
const small = { scale: 0.5, scaleY: 0.5 }
const over = (id: string, durationFrames: number): Partial<Clip> => ({ transitionIn: { id, durationFrames } })

/** What casts, and at which frame it is looked at. */
interface Kind {
  clips: Clip[]
  frame: number
  /** Whether the clip can be seen through on that frame. */
  faint?: boolean
  range?: RenderRequest['range']
}
const word = clip('word', 'word', 'v3', { matteOnly: true })
const half = splitClip(clip('c', 'photo', 'v2', over('dissolve', 4), small), 10)!
const KINDS: Record<string, Kind> = {
  'a letterboxed photo': { clips: [clip('c', 'photo', 'v2', {}, { scale: 0.5, scaleY: 0.7, fit: 'contain' })], frame: 5 },
  'a clear-edged prop that shakes, from a palette picture': { clips: [clip('c', 'prop', 'v2', { motion: { kind: 'shake', amount: 0.2, hz: 4, decay: 1 } }, { scale: 0.5, fit: 'contain' })], frame: 3 },
  'a rounded window': { clips: [clip('c', 'photo', 'v2', { mask: rounded }, small)], frame: 5 },
  'a turned rounded window': { clips: [clip('c', 'photo', 'v2', { mask: rounded }, { ...small, rotation: 30 })], frame: 5 },
  'a clip sticker': { clips: [clip('c', 'sticker', 'v2', {}, { scale: 1, fit: 'contain' })], frame: 5 },
  'a turned clip sticker at 50 %': { clips: [clip('c', 'sticker', 'v2', {}, { scale: 1, fit: 'contain', rotation: 20, opacity: 0.5 })], frame: 5, faint: true },
  'a depth photo': { clips: [clip('c', 'person', 'v2', { motion: { kind: 'parallax', direction: 'in', amount: 0.2 } }, { scale: 0.5, fit: 'contain' })], frame: 5 },
  'a filled word': { clips: [clip('c', 'photo', 'v2', { matte: { clipId: 'word' } }), word], frame: 5 },
  'a filled word, zooming in, with keys': {
    clips: [clip('c', 'photo', 'v2', { matte: { clipId: 'word' }, ...over('zoom-in', 10), keyframes: { opacity: [{ frame: 0, value: 0.3 }, { frame: 10, value: 0.8 }] } }), word], frame: 6, faint: true
  },
  'a clip at 40 %': { clips: [clip('c', 'photo', 'v2', {}, { ...small, opacity: 0.4 })], frame: 5, faint: true },
  'opacity keys': { clips: [clip('c', 'photo', 'v2', { keyframes: { opacity: [{ frame: 0, value: 0 }, { frame: 10, value: 1 }] } }, small)], frame: 5, faint: true },
  'a dissolve, rounded and turned': { clips: [clip('c', 'photo', 'v2', { mask: rounded, ...over('dissolve', 10) }, { ...small, rotation: 30 })], frame: 5, faint: true },
  'a wipe': { clips: [clip('c', 'photo', 'v2', over('wipe', 10), small)], frame: 5, faint: true },
  'a wipe, rounded': { clips: [clip('c', 'photo', 'v2', { mask: rounded, ...over('wipe', 10) }, small)], frame: 5, faint: true },
  'a slide': { clips: [clip('c', 'photo', 'v2', over('slide-left', 10), small)], frame: 9 },
  'a path': { clips: [clip('c', 'photo', 'v2', { path: [{ frame: 0, x: -0.2, y: -0.2 }, { frame: 10, x: 0.2, y: 0.2 }] }, small)], frame: 5 },
  'the first half of a split': { clips: [half[0]], frame: 2, faint: true },
  'the second half of a split': { clips: [{ ...half[1], id: 'c' }], frame: 15 },
  'a range that opens in it': { clips: [clip('c', 'photo', 'v2', {}, small)], frame: 2, range: { start: 5, end: 12 } }
}
const casting = (clips: Clip[], shadow: ClipShadow): Clip[] => clips.map((c) => (c.id === 'c' ? { ...c, shadow } : c))
/** The graph with the shadow's strength taken down to nothing: it is all still there and still run. */
const nothing = (shadow: ClipShadow) => (text: string): string => {
  const strength = `*${shadow.opacity.toFixed(3)}`
  expect(text.split(strength), strength).toHaveLength(2)
  return text.replace(strength, '*0.000')
}

describe('a shadow and a glow in the file', () => {
  it.each(Object.entries(KINDS))('%s: it is there, and the clip is the picture it was', async (_name, { clips, frame, faint, range }) => {
    const [plain] = await frames(clips, [frame], { range })
    for (const look of [SHADOW, BLUE]) {
      const shadowed = casting(clips, look)
      if (look === SHADOW) {
        const [none] = await frames(shadowed, [frame], { range, graph: nothing(look) })
        expect(difference(plain, none), 'the picture with the strength at nought').toEqual({ pixels: 0, most: 0 })
      }

      const [read] = await frames(shadowed, [frame], { range })
      let cast = 0
      let wrong = 0
      let strongest = 0
      for (let y = 0; y < H; y++) {
        for (let x = 0; x < W; x++) {
          const was = plain(x, y)
          const is = read(x, y)
          const d = apart(was, is)
          if (d < 2) continue
          cast++
          strongest = Math.max(strongest, d)
          // Darker for a shadow and bluer for a glow. Over all three: at the clip's own edge they share one colour between two pixels.
          const towards = look === SHADOW ? light(is) - light(was) : blue(was) - blue(is)
          if (towards > 3) wrong++
        }
      }
      expect(cast, 'pixels it falls on').toBeGreaterThan(400)
      expect(strongest).toBeGreaterThan(faint ? 5 : 20)
      expect(wrong, 'pixels it changed the wrong way').toBeLessThan(cast / 200)

      // The clip's own middle, whether it covers the frame behind or lets it through.
      const c = shadowed.find((one) => one.id === 'c')!
      if (!c.path && !c.transitionIn?.id.startsWith('slide')) {
        const box = clipBox(c, { width: W, height: H })
        const middle = [box.x + box.width * 0.45, box.y + box.height * 0.45] as const
        expect(apart(read(...middle), plain(...middle)), 'inside').toBeLessThanOrEqual(3)
      }
    }
  }, 60_000)

  it('goes with a clip that moves, on the very pixels that one is on', async () => {
    // Hard, black and far below its clip; see-through by a hair, so it has the margin that a softened one has.
    const hard: ClipShadow = { kind: 'shadow', color: '#000000', opacity: 1, blur: 0, y: 0.1 }
    const path = [{ frame: 0, x: -1.2, y: -0.4 }, { frame: 19, x: 0.9, y: 0.3 }]
    const ns = Array.from({ length: 16 }, (_, i) => i + 3)
    const read = await frames([clip('c', 'white', 'v2', { path, shadow: hard }, { scale: 0.4, scaleY: 0.3, opacity: 0.995 })], ns)
    const edges = (one: Read, is: (level: number) => boolean): [number, number] | null => {
      for (let y = 0; y < H; y++) {
        const on = Array.from({ length: W }, (_, x) => x).filter((x) => is(one(x, y)[1]))
        if (on.length > 20) return [on[0], on[on.length - 1]]
      }
      return null
    }
    const seen = read.map((one) => [edges(one, (g) => g > 220), edges(one, (g) => g < 40)])
    expect(seen.filter(([own]) => own !== null).length).toBeGreaterThan(12)
    for (const [own, under] of seen) expect(under).toEqual(own)
  }, 60_000)

  it('stays under one window while the next dissolves in over it: nothing shows through, and neither shadow drops', async () => {
    const pair = (shadow?: ClipShadow): Clip[] => [
      clip('a', 'white', 'v2', { duration: 12, ...(shadow ? { shadow } : {}) }, { scale: 0.4, scaleY: 0.4 }),
      clip('b', 'photo', 'v2', { start: 6, duration: 14, ...over('dissolve', 6), ...(shadow ? { shadow } : {}) }, { scale: 0.4, scaleY: 0.4 })
    ]
    const ns = Array.from({ length: 11 }, (_, i) => i + 4)
    const box = clipBox(pair()[0], { width: W, height: H })
    const plain = await frames(pair(), ns)
    for (const look of [SHADOW, BLUE]) {
      const read = await frames(pair(look), ns)
      ns.forEach((n, i) => {
        // Over the one before it, whose own shape is whole until its last frame.
        for (const [u, v] of [[0.1, 0.1], [0.3, 0.5], [0.8, 0.8]]) {
          const point = [box.x + u * box.width, box.y + v * box.height] as const
          expect(apart(read[i](...point), plain[i](...point)), `inside, frame ${n}`).toBeLessThanOrEqual(3)
        }
      })
      // Below the window, from before the dissolve to after the first clip is gone.
      const below = read.map((one) => one(W / 2, box.y + box.height + 6)[0])
      expect(Math.abs(below[0] - BACK), 'there is a cast there').toBeGreaterThan(20)
      for (let i = 1; i < below.length; i++) expect(Math.abs(below[i] - below[i - 1]), `frame ${ns[i]}: ${below.join(' ')}`).toBeLessThanOrEqual(6)
      expect(Math.max(...below) - Math.min(...below), below.join(' ')).toBeLessThanOrEqual(18)
    }
  }, 60_000)

  it('comes up with a wipe over its length, and nothing of it shows where the clip is still to come', async () => {
    const wiped = (shadow?: ClipShadow): Clip[] => [clip('c', 'photo', 'v2', { ...over('wipe', 10), ...(shadow ? { shadow } : {}) }, small)]
    const ns = [0, 3, 5, 8, 12]
    const box = clipBox(wiped()[0], { width: W, height: H })
    const plain = await frames(wiped(), ns)
    const read = await frames(wiped({ ...GLOW, color: '#ffffff' }), ns)
    ns.forEach((n, i) => {
      for (const u of [0.05, 0.5, 0.95]) {
        const point = [box.x + u * box.width, box.y + 0.5 * box.height] as const
        expect(apart(read[i](...point), plain[i](...point)), `inside, frame ${n}`).toBeLessThanOrEqual(3)
      }
    })
    const beside = read.map((one, i) => one(box.x - 6, H / 2)[1] - plain[i](box.x - 6, H / 2)[1])
    expect(beside[4]).toBeGreaterThan(40)
    ;[0, 3, 5, 8].forEach((n, i) => expect(beside[i] / beside[4], beside.join(' ')).toBeCloseTo(n / 10, 1))
  }, 60_000)

  it.each([SHADOW, { ...GLOW, color: '#ffffff' }])('is the true curve at full size, where it is made on its smallest copies ($kind)', async (look) => {
    const canvas = { width: 1080, height: 1920 }
    const c = clip('c', 'photo', 'v2', { shadow: look }, { scale: 0.56, scaleY: 0.26 })
    const [read] = await frames([c], [0], { canvas })
    const box = clipBox(c, canvas)
    const sigma = look.blur * 1080
    const down = look.y * 1080
    /** How much of a gaussian lies below z (Abramowitz and Stegun, 7.1.26). */
    const below = (z: number): number => {
      const t = 1 / (1 + (0.3275911 * Math.abs(z)) / Math.SQRT2)
      const tail = ((((1.061405429 * t - 1.453152027) * t + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp((-z * z) / 2)
      return z >= 0 ? 1 - tail / 2 : tail / 2
    }
    const along = (at: number, from: number, size: number): number => below((at - from) / sigma) - below((at - from - size) / sigma)
    const ink = look.kind === 'glow' ? 255 : 0
    const apartFrom = (x: number, y: number): number => {
      const a = along(x + 0.5, box.x, box.width) * along(y + 0.5, box.y + down, box.height)
      const curve = look.kind === 'glow' ? 1 - (1 - a) ** 2 : a
      return read(x, y)[1] - (BACK + (ink - BACK) * look.opacity * curve)
    }
    const off: number[] = []
    for (const away of [4, 20, 40, 60, 90]) {
      for (const [x, y] of [[540, box.y + box.height + away], [540, box.y - away - 1], [box.x + box.width + away, 960], [box.x - away - 1, 960], [box.x - away / 2, box.y - away / 2]]) {
        off.push(apartFrom(Math.round(x), Math.round(y)))
      }
    }
    expect(Math.max(...off.map(Math.abs)), off.map((v) => v.toFixed(1)).join(' ')).toBeLessThan(5)
  }, 60_000)

  it('is in the file itself, written by the whole command', async () => {
    const out = at('whole.mp4')
    const clips = [clip('c', 'photo', 'v2', { mask: rounded, ...over('dissolve', 5), shadow: SHADOW }, small)]
    await run(FFMPEG, buildRenderPlan({ project: projectOf(clips), outputPath: out, resolveAsset: () => at('wipe.png') }).args, { maxBuffer: 32 * 1024 * 1024 })
    const { stdout } = await run(FFMPEG, ['-hide_banner', '-loglevel', 'error', '-i', out, '-vf', "select='eq(n,12)'", '-vsync', '0', '-frames:v', '1', '-f', 'rawvideo', '-pix_fmt', 'gray', 'pipe:1'], { encoding: 'buffer', maxBuffer: 1 << 22 })
    const grey = stdout as unknown as Buffer
    expect(grey.length).toBe(W * H)
    expect(grey[(H * 3 / 4 + 5) * W + W / 2]).toBeLessThan(BACK - 20)
    expect(Math.abs(grey[5 * W + 5] - BACK)).toBeLessThanOrEqual(3)
  }, 60_000)
})
