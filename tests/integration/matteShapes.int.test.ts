import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { mkdir, mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import ffmpegInstaller from '@ffmpeg-installer/ffmpeg'
import { buildRenderPlan, clipBox, type RenderRequest } from '@shared/render/plan'
import { DEFAULT_TEXT, emptyProject, splitClip, type Clip, type MediaAsset, type Project, type Track } from '@shared/timeline'

/*
 * A clip cut to a shape, wherever it sits and whatever was done to it since.
 *
 * "Fill with the picture below" worked in one case only: the picture filling
 * the frame, upright, whole, and still there. A smaller or a turned one, one
 * split after it was filled, one deleted, hidden or outside the exported range,
 * each failed the WHOLE export (EFFECTS.md §72). So did a turned clip sticker
 * and a turned clip with a wipe, by the same rotation. Every row here is run
 * through ffmpeg, because each of them looked right as text.
 */

const run = promisify(execFile)
const FFMPEG = ffmpegInstaller.path
const QUIET = ['-hide_banner', '-loglevel', 'error', '-y']
const W = 320
const H = 240
const FPS = 10
const FRAMES = 10

/** Colours a word is written in. By brightness they let 100, 29, 11 and 0 % of a picture through. */
const INKS = ['white', 'red', 'blue', 'black']

let dir = ''
const at = (name: string): string => join(dir, name)

beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), 'forge-matte-shapes-'))
  const make = (source: string, vf: string, out: string, ...more: string[]): Promise<unknown> =>
    run(FFMPEG, [...QUIET, '-f', 'lavfi', '-i', source, '-vf', vf, ...more, at(out)])
  await make(`color=c=white:size=${W}x${H}`, 'null', 'white.png', '-frames:v', '1')
  await make('color=c=white:size=640x160', 'null', 'wide.png', '-frames:v', '1')
  // White on the LEFT half: an ignored, inverted or stretched shape is visible.
  await make(`color=c=black:size=${W}x${H}`, `drawbox=x=0:y=0:w=${W / 2}:h=${H}:color=white:t=fill`, 'left.png', '-frames:v', '1')
  // Lit only in a stripe from 3/8 to 1/2 of its height.
  await make(`color=c=black:size=${W}x${H}`, `drawbox=x=0:y=${(H * 3) / 8}:w=${W}:h=${H / 8}:color=white:t=fill`, 'stripe.png', '-frames:v', '1')
  await make(`color=c=0x606060:size=${W}x${H}`, 'null', 'grey.png', '-frames:v', '1')
  // Words as the app bakes them: ink in one colour on a clear canvas, the left half solid and a stripe of it half clear.
  // White is stored under the clear part, which a reader of brightness would take for the brightest ink of all.
  for (const ink of INKS) {
    await make(
      `color=c=white@0:size=${W}x${H},format=rgba`,
      `drawbox=x=0:y=0:w=${W / 2}:h=${H}:color=${ink}@1:t=fill:replace=1,drawbox=x=0:y=0:w=${W / 2}:h=${H / 4}:color=${ink}@0.5:t=fill:replace=1`,
      `ink-${ink}.png`, '-frames:v', '1'
    )
  }
  // A wipe's pattern, drawn here: the library's own are not in the repository, so CI has none.
  await make(`color=c=black:size=${W}x${H}`, `format=gray,geq=lum='255*X/W'`, 'wipe.png', '-frames:v', '1')
  // A drawn animation of five frames, each with its own column lit: 32 px wide, at 32 × the frame.
  await mkdir(at('steps'))
  for (let n = 0; n < 5; n++) {
    await make(`color=c=black:size=${W}x${H}`, `drawbox=x=${n * 32}:y=0:w=32:h=${H}:color=white:t=fill`, `steps/f${n}.png`, '-frames:v', '1')
  }
  // A clip sticker: a white picture, and a cut-out that keeps its RIGHT half.
  await make(`color=c=white:size=${W}x${H}:rate=${FPS}:duration=1`, 'null', 'sticker.mp4', '-pix_fmt', 'yuv420p')
  await make(`color=c=white:size=${W}x${H}:rate=${FPS}:duration=1`, `drawbox=x=0:y=0:w=${W / 2}:h=${H}:color=black:t=fill`, 'sticker.matte.mp4', '-pix_fmt', 'yuv420p')
}, 180_000)

afterAll(async () => {
  await rm(dir, { recursive: true, force: true }).catch(() => undefined)
})

const still = (id: string, file: string, width = W, height = H): MediaAsset => ({
  id, path: at(file), name: id, kind: 'image', durationFrames: FRAMES, width, height, fps: FPS, hasVideo: true, hasAudio: false, size: 0
})

const placed = (p: Partial<Clip['transform']>): Pick<Clip, 'transform'> => ({
  transform: { x: 0, y: 0, scale: 1, rotation: 0, opacity: 1, fit: 'cover', ...p }
})

const clip = (id: string, assetId: string, trackId: string, extra: Partial<Clip> = {}): Clip => ({
  id, assetId, trackId, start: 0, duration: FRAMES, inPoint: 0, volume: 1,
  ...placed({}),
  color: { brightness: 0, contrast: 1, saturation: 1 },
  ...extra
})

const picture = (extra: Partial<Clip> = {}): Clip => clip('picture', 'white', 'v1', { matte: { clipId: 'word' }, ...extra })
const word = (extra: Partial<Clip> = {}): Clip => clip('word', 'left', 'v2', { matteOnly: true, ...extra })

function projectOf(clips: Clip[], hidden: string[] = []): Project {
  const empty = emptyProject()
  const track = (id: string): Track => ({ id, kind: 'video', name: id, muted: false, hidden: hidden.includes(id), locked: false })
  return {
    ...empty,
    settings: { width: W, height: H, fps: FPS, sampleRate: 48000 },
    tracks: [track('v1'), track('v2'), track('v3'), ...empty.tracks.filter((t) => t.kind === 'audio')],
    assets: [
      still('white', 'white.png'),
      still('wide', 'wide.png', 640, 160),
      still('left', 'left.png'),
      still('stripe', 'stripe.png'),
      still('grey', 'grey.png'),
      ...INKS.map((ink) => still(`ink-${ink}`, `ink-${ink}.png`)),
      { ...still('steps', 'steps/f0.png'), frames: { pattern: at(join('steps', 'f%d.png')), count: 5 } } as MediaAsset,
      { ...still('sticker', 'sticker.mp4'), kind: 'video', matte: at('sticker.matte.mp4') }
    ],
    captions: { ...empty.captions, enabled: false },
    clips
  }
}

let shot = 0
/** Export, and hand back a reader of the brightness round a point of one frame. */
async function exported(clips: Clip[], more: Partial<RenderRequest> & { hidden?: string[] } = {}): Promise<(frame: number) => Promise<(x: number, y: number) => number>> {
  const { hidden, ...request } = more
  const out = at(`out-${shot++}.mp4`)
  const plan = buildRenderPlan({
    project: projectOf(clips, hidden),
    outputPath: out,
    resolveAsset: () => at('wipe.png'),
    extraTransitions: [{ id: 'wipe', label: 'Wipe', family: 'smooth', tier: 1, defaultFrames: 4, mask: 'wipe.png' }],
    ...request
  })
  await run(FFMPEG, plan.args, { maxBuffer: 32 * 1024 * 1024 })
  return async (frame) => {
    const { stdout } = await run(
      FFMPEG,
      ['-hide_banner', '-loglevel', 'error', '-i', out, '-vf', `select='eq(n,${frame})'`, '-vsync', '0', '-frames:v', '1', '-f', 'rawvideo', '-pix_fmt', 'gray', 'pipe:1'],
      { encoding: 'buffer', maxBuffer: 4 * 1024 * 1024 }
    )
    const pixels = stdout as unknown as Buffer
    expect(pixels.length, 'the frame is there').toBe(W * H)
    return (x, y) => {
      let total = 0
      for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) total += pixels[(Math.round(y) + dy) * W + Math.round(x) + dx]
      return total / 25
    }
  }
}

/**
 * The lit half and the cut half of a clip's box, read where the box lands.
 *
 * `u` and `v` are fractions of the box; the point is turned with the clip, so
 * a shape that stays upright while the picture turns is caught.
 */
async function halves(read: (x: number, y: number) => number, c: Clip, lit: 'left' | 'right' = 'left'): Promise<void> {
  const box = clipBox(c, { width: W, height: H })
  const angle = (box.rotation * Math.PI) / 180
  const point = (u: number, v: number): [number, number] => {
    const dx = (u - 0.5) * box.width
    const dy = (v - 0.5) * box.height
    return [
      box.x + box.width / 2 + dx * Math.cos(angle) - dy * Math.sin(angle),
      box.y + box.height / 2 + dx * Math.sin(angle) + dy * Math.cos(angle)
    ]
  }
  let seen = 0
  for (const v of [0.12, 0.5, 0.88]) {
    for (const u of [0.1, 0.42, 0.58, 0.9]) {
      const [x, y] = point(u, v)
      if (x < 3 || y < 3 || x > W - 4 || y > H - 4) continue
      seen++
      const here = read(x, y)
      if ((u < 0.5) === (lit === 'left')) expect(here, `lit at ${u},${v}`).toBeGreaterThan(200)
      else expect(here, `cut at ${u},${v}`).toBeLessThan(40)
    }
  }
  expect(seen, 'points inside the frame').toBeGreaterThan(3)
}

describe('a clip filled into a shape, at any size and angle', () => {
  const rows: [string, Partial<Clip>][] = [
    ['filling the frame', placed({})],
    ['small', placed({ scale: 0.4 })],
    ['small and moved', placed({ scale: 0.4, x: 0.5, y: -0.5 })],
    ['larger than the frame', placed({ scale: 1.2 })],
    ['half as tall', placed({ scaleY: 0.5 })],
    ['turned, filling the frame', placed({ rotation: 30 })],
    ['turned and small', placed({ scale: 0.5, rotation: -50 })],
    [
      'turned, under a mask that shows nearly all of it',
      {
        ...placed({ scale: 0.7, rotation: 60 }),
        mask: { shape: { kind: 'rectangle', x: 0.5, y: 0.5, width: 0.47, height: 0.47, rotation: 0, feather: 0, invert: false }, mode: 'reveal', blur: 0 }
      }
    ],
    // Its scale and crop round to 538x958 where the box is 540x960, and to 126 or 130 where it is 128.
    ['small, punched in by its transition', { ...placed({ scale: 0.4 }), transitionIn: { id: 'zoom-in', durationFrames: 4 } }],
    ['turned and small, punched in by its transition', { ...placed({ scale: 0.37, rotation: 25 }), transitionIn: { id: 'zoom-in', durationFrames: 4 } }],
    ['small, with a grade and an opacity of its own', { ...placed({ scale: 0.4 }), color: { brightness: 0.05, contrast: 1.05, saturation: 1 } }]
  ]
  it.each(rows)('%s', async (_name, extra) => {
    const filled = picture(extra)
    await halves(await (await exported([filled, word()]))(4), filled)
  }, 60_000)

  it('a picture that does not fill its box: the shape is the box, not the band', async () => {
    // 640x160 in a 160x120 box is a band 40 high, 40 below the box's top. The stripe is the box's 45 to 60: the band's
    // 5 to 20, where a shape squeezed into the band would light its 15 to 20 and a shape on the canvas none of it.
    const filled = picture({ assetId: 'wide', ...placed({ scale: 0.5, fit: 'contain' }) })
    const read = await (await exported([filled, word({ assetId: 'stripe' })]))(4)
    const top = (H - 120) / 2
    expect(read(W / 2, top + 50), 'in the stripe').toBeGreaterThan(200)
    expect(read(W / 2, top + 70), 'in the band, under the stripe').toBeLessThan(40)
    expect(read(W / 2, top + 30), 'above the band').toBeLessThan(40)
  }, 60_000)

  it('with a wipe and a mask on it as well, all three cut it', async () => {
    const filled = picture({
      ...placed({ scale: 0.5, rotation: 20 }),
      transitionIn: { id: 'wipe', durationFrames: 4 },
      mask: { shape: { kind: 'rectangle', x: 0.5, y: 0.5, width: 0.5, height: 0.25, rotation: 0, feather: 0, invert: false }, mode: 'reveal', blur: 0 }
    })
    const frame = await exported([filled, word()])
    const read = await frame(8)
    expect((await frame(1))(W / 2 - 20, H / 2 - 8), 'the wipe has not come this far').toBeLessThan(150)
    expect(read(W / 2 - 20, H / 2 - 8), 'inside all three').toBeGreaterThan(200)
    expect(read(W / 2 + 20, H / 2 + 8), 'outside the shape').toBeLessThan(40)
    // Up the clip's own axis: inside the shape's left half, outside the mask's middle.
    expect(read(W / 2 - 20 + 16, H / 2 - 8 - 44), 'outside the mask').toBeLessThan(40)
  }, 60_000)
})

describe('a word lets the whole picture through, whatever its colour', () => {
  const typed = { text: { ...DEFAULT_TEXT, content: 'PLAY', version: 1 } }
  it.each(INKS)('%s', async (ink) => {
    const filled = picture(placed({ scale: 0.5 }))
    const read = await (await exported([filled, word({ assetId: `ink-${ink}`, ...typed })]))(4)
    const box = clipBox(filled, { width: W, height: H })
    const seen = (u: number, v: number): number => read(box.x + u * box.width, box.y + v * box.height)
    expect(seen(0.25, 0.6), 'in the letters').toBeGreaterThan(240)
    expect(seen(0.75, 0.6), 'beside them').toBeLessThan(15)
    // A letter's edge is half clear, and half the picture is seen there.
    expect(seen(0.25, 0.12), 'on their edge').toBeGreaterThan(105)
    expect(seen(0.25, 0.12), 'on their edge').toBeLessThan(150)
  }, 60_000)

  it('a file is read by its brightness: it has no other shape', async () => {
    const graph = (shape: Clip): string => buildRenderPlan({ project: projectOf([picture(), shape]), outputPath: at('x.mp4') }).args.join(' ')
    expect(graph(word())).toMatch(/\]format=gray,scale=320:240,setsar=1,fps=10,trim=end_frame=1\[sh0\]/)
    expect(graph(word(typed))).toMatch(/\]format=yuva420p,alphaextract,scale=320:240,setsar=1,fps=10,trim=end_frame=1\[sh0\]/)
    expect(graph(word({ assetId: 'steps', ...typed }))).toMatch(/setpts=PTS-STARTPTS,format=yuva420p,alphaextract,scale=320:240/)
  })
})

describe('a clip filled into a shape, edited afterwards', () => {
  it('split in two: both halves are cut', async () => {
    const [left, right] = splitClip(picture(), 5)!
    const frame = await exported([left, right, word()])
    await halves(await frame(2), left)
    await halves(await frame(7), right)
  }, 60_000)

  it('copied: one shape cuts two clips, each at its own size', async () => {
    const small = clip('copy', 'white', 'v3', { ...placed({ scale: 0.4, x: 0.5 }), matte: { clipId: 'word' } })
    const read = await (await exported([picture(), small, word()]))(4)
    await halves(read, small)
    expect(read(20, 120)).toBeGreaterThan(200)
  }, 60_000)

  it('the shape split in two: the half nothing is cut by is left out', async () => {
    const [left, right] = splitClip(word(), 5)!
    const frame = await exported([picture(), left, right])
    await halves(await frame(2), picture())
    await halves(await frame(7), picture())
  }, 60_000)

  const other = clip('other', 'white', 'v3', placed({ scale: 0.4, x: 0.6 }))
  const whole = async (read: (x: number, y: number) => number): Promise<void> => {
    const box = clipBox(other, { width: W, height: H })
    for (const u of [0.1, 0.9]) expect(read(box.x + u * box.width, box.y + box.height / 2)).toBeGreaterThan(200)
    expect(read(20, 20), 'nothing else is drawn').toBeLessThan(40)
  }

  it('deleted, its shape still on the timeline', async () => {
    await whole(await (await exported([other, word()]))(4))
  }, 60_000)

  it('on a hidden track', async () => {
    await whole(await (await exported([other, picture(), word()], { hidden: ['v1'] }))(4))
  }, 60_000)

  it('outside the exported range, its shape inside it', async () => {
    const clips = [{ ...other, duration: 20 }, picture({ duration: 5 }), word({ duration: 20 })]
    await whole(await (await exported(clips, { range: { start: 10, end: 20 } }))(4))
  }, 60_000)

  it('itself made into a shape', async () => {
    const chain = [other, word({ trackId: 'v1', matte: { clipId: 'over' } }), clip('over', 'left', 'v2', { matteOnly: true })]
    await whole(await (await exported(chain))(4))
  }, 60_000)

  it('a Look layer: it grades, and the shape changes nothing', async () => {
    const below = clip('below', 'grey', 'v1')
    const look = (brightness: number): Clip => clip('look', 'white', 'v2', { adjustment: true, matte: { clipId: 'word' }, color: { brightness, contrast: 1, saturation: 1 } })
    const at4 = async (brightness: number): Promise<(x: number, y: number) => number> => (await exported([below, look(brightness), word({ trackId: 'v3' })]))(4)
    const [plain, graded] = [await at4(0), await at4(0.2)]
    // Brighter on both sides of the shape: a grade has no picture to cut.
    for (const x of [40, 280]) expect(graded(x, 120) - plain(x, 120), `at ${x}`).toBeGreaterThan(30)
  }, 60_000)
})

describe('a shape that moves, on the clock of the timeline', () => {
  /** Which step of the animation the picture is seen through at a frame: its column's number. */
  const step = async (frame: (n: number) => Promise<(x: number, y: number) => number>, n: number): Promise<number[]> => {
    const read = await frame(n)
    const columns = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9].map((k) => read(k * 32 + 16, 120))
    // Fully open or fully shut: a mask squeezed to video levels on its way would be neither.
    for (const lit of columns) expect(lit > 230 || lit < 20, `a column at ${lit}`).toBe(true)
    return columns.flatMap((lit, k) => (lit > 230 ? [k] : []))
  }
  const steps = (extra: Partial<Clip>): Clip => word({ assetId: 'steps', ...extra })

  it('starting with the picture', async () => {
    const frame = await exported([picture(), steps({})])
    expect([await step(frame, 0), await step(frame, 3), await step(frame, 9)]).toEqual([[0], [3], [4]])
  }, 60_000)

  it('starting after it: the first frame waits', async () => {
    const frame = await exported([picture(), steps({ start: 3, duration: 7 })])
    expect([await step(frame, 0), await step(frame, 3), await step(frame, 5), await step(frame, 9)]).toEqual([[0], [0], [2], [4]])
  }, 60_000)

  it('starting before it: entered part-way', async () => {
    const frame = await exported([picture({ start: 2, duration: 8 }), steps({})])
    expect([await step(frame, 2), await step(frame, 3), await step(frame, 8)]).toEqual([[2], [3], [4]])
  }, 60_000)

  it('a split picture: the right half carries on, it does not begin again', async () => {
    const [left, right] = splitClip(picture(), 2)!
    const frame = await exported([left, right, steps({})])
    expect([await step(frame, 1), await step(frame, 2), await step(frame, 3)]).toEqual([[1], [2], [3]])
  }, 60_000)

  it('a still is the same picture on every frame, so nothing is put on a clock for it', () => {
    const graph = (shape: Clip): string => buildRenderPlan({ project: projectOf([picture(), shape]), outputPath: at('x.mp4') }).args.join(' ')
    // One frame, held: read whole, each piece of a split shot kept ten seconds of the same picture in memory.
    expect(graph(word({ start: 3, duration: 4 }))).toMatch(/fps=10,trim=end_frame=1\[sh0\]/)
    expect(graph(word({ start: 3, duration: 4 }))).not.toContain('tpad')
    expect(graph(steps({ start: 3, duration: 4 }))).toMatch(/fps=10,tpad=start_mode=clone:start=3\[sh0\]/)
  })

  it('no more of a moving shape is read than the clip shows', () => {
    const graph = (filled: Clip, shape: Clip): string => buildRenderPlan({ project: projectOf([filled, shape]), outputPath: at('x.mp4') }).args.join(' ')
    // Five drawn frames under a clip that begins at 900: past the fifth nothing moves, so 900 are not stepped through.
    expect(graph(picture({ start: 900 }), steps({ duration: 1000 }))).toContain('tpad=stop_mode=clone:stop=5,trim=start_frame=5:end_frame=15,setpts=PTS-STARTPTS[sh0]')
    expect(graph(picture({ start: 2, duration: 3 }), steps({}))).toContain('trim=start_frame=2:end_frame=5,')
    expect(graph(picture({ duration: 3 }), steps({}))).toMatch(/fps=10,trim=end_frame=3\[sh0\]/)
    // One that begins after the clip is over waits for the clip's length and no longer.
    expect(graph(picture({ duration: 3 }), steps({ start: 500 }))).toMatch(/tpad=start_mode=clone:start=3,trim=end_frame=3\[sh0\]/)
    expect(graph(picture(), steps({}))).toMatch(/fps=10\[sh0\]/)
  })

  it('over before the picture begins: held on its last frame', async () => {
    const frame = await exported([picture({ start: 12, duration: 6 }), steps({ duration: 6 })])
    expect([await step(frame, 12), await step(frame, 17)]).toEqual([[4], [4]])
  }, 60_000)
})

describe('a turned clip keeps the other shapes it is cut by', () => {
  it('and its own opacity, and a dissolve part-way', async () => {
    // Black below, white at a half: 128. Then the same through half of a ten-frame dissolve.
    const sticker = clip('sticker', 'sticker', 'v1', placed({ scale: 0.8, rotation: 90, opacity: 0.5 }))
    const filled = picture(placed({ scale: 0.8, rotation: 90, opacity: 0.5 }))
    // A quarter turn clockwise puts the right half below the middle and the left half above it.
    const middle = async (clips: Clip[], y: number, frame = 6): Promise<number> => (await (await exported(clips))(frame))(W / 2, y)
    for (const value of [await middle([sticker], 170), await middle([filled, word()], 70)]) {
      expect(value).toBeGreaterThan(110)
      expect(value).toBeLessThan(145)
    }
    const dissolving = { ...picture(placed({ scale: 0.8, rotation: 90 })), transitionIn: { id: 'dissolve', durationFrames: 10 } }
    const half = await middle([dissolving, word()], 70, 5)
    expect(half).toBeGreaterThan(90)
    expect(half).toBeLessThan(165)
  }, 60_000)

  it('a clip sticker, turned', async () => {
    const sticker = clip('sticker', 'sticker', 'v1', placed({ scale: 0.5, rotation: 35 }))
    await halves(await (await exported([sticker]))(4), sticker, 'right')
  }, 60_000)

  it('a clip sticker punched in by its transition, turned and not', async () => {
    for (const rotation of [0, 25]) {
      const sticker = clip('sticker', 'sticker', 'v1', { ...placed({ scale: 0.4, rotation }), transitionIn: { id: 'zoom-in', durationFrames: 4 } })
      await halves(await (await exported([sticker]))(8), sticker, 'right')
    }
  }, 60_000)

  it('a clip sticker with rotation keys: the cut-out turns with it', async () => {
    const keys = [{ frame: 0, value: 90 }, { frame: 9, value: 90 }]
    const sticker = clip('sticker', 'sticker', 'v1', { ...placed({ scale: 0.5 }), keyframes: { rotation: keys } })
    await halves(await (await exported([sticker]))(4), { ...sticker, ...placed({ scale: 0.5, rotation: 90 }) }, 'right')
  }, 60_000)

  it('a wipe on a turned clip: part-way through, then whole', async () => {
    const turned = clip('turned', 'white', 'v1', { ...placed({ scale: 0.6, rotation: 30 }), transitionIn: { id: 'wipe', durationFrames: 6 } })
    const frame = await exported([turned])
    const lit = async (n: number): Promise<number> => {
      const read = await frame(n)
      let count = 0
      for (let y = 5; y < H; y += 10) for (let x = 5; x < W; x += 10) if (read(x, y) > 128) count++
      return count
    }
    const [middle, done] = [await lit(3), await lit(8)]
    // 0.6 of the frame each way is 36 % of its 768 points.
    expect(done).toBeGreaterThan(250)
    expect(done).toBeLessThan(300)
    expect(middle).toBeGreaterThan(20)
    expect(middle).toBeLessThan(done - 20)
  }, 60_000)
})
