import type { FilmRun, PrintLook } from '../cutout'
import { extOf } from '../media'
import { MAY_CHANGE_SIZE, NO_KEY_FRAME_INDEX } from './plan'
import { rampRate } from './speed'
import { AROUND_CELLS, LIFT_POWER, LIFT_REACH, LIFT_TO, RIM_CELLS, SOFT_CELLS, liftReader, lightReader, toneShape, type Lift } from './dots'

/** The small planes a stretch is judged by, a frame of each after the other: its light and its person, both 256 by 256 whatever the picture's shape. */
export const SMALL = 256

/** One plane's part `box` at `w` by `h`, between its points. */
export function partAt(plane: Uint8Array, box: { x: number; y: number; width: number; height: number }, w: number, h: number): Uint8Array {
  const out = new Uint8Array(w * h)
  const axis = (from: number, size: number, n: number): { a: Int32Array; b: Int32Array; t: Float32Array } => {
    const a = new Int32Array(n), b = new Int32Array(n), t = new Float32Array(n)
    for (let i = 0; i < n; i++) {
      const at = Math.min(SMALL - 1, Math.max(0, (from + ((i + 0.5) / n) * size) * SMALL - 0.5))
      a[i] = Math.floor(at); b[i] = Math.min(SMALL - 1, a[i] + 1); t[i] = at - a[i]
    }
    return { a, b, t }
  }
  const X = axis(box.x, box.width, w), Y = axis(box.y, box.height, h)
  for (let y = 0; y < h; y++) {
    const up = Y.a[y] * SMALL, down = Y.b[y] * SMALL, v = Y.t[y]
    for (let x = 0; x < w; x++) {
      const p = X.a[x], q = X.b[x], u = X.t[x]
      const one = plane[up + p] + (plane[up + q] - plane[up + p]) * u
      const two = plane[down + p] + (plane[down + q] - plane[down + p]) * u
      out[y * w + x] = one + (two - one) * v + 0.5
    }
  }
  return out
}

/** What is taken once for the whole stretch: where its black and its white begin, and how far round a place its light is judged. */
export interface FilmTone {
  low: number
  high: number
  bend: number
  /** In pixels of the print; 0: the light is left as it is. */
  reach: number
}

/** By every fifth frame, on planes an eighth of the print's size (dots.ts's own copy for the lift). */
export function toneOfFilm(frames: { light: Uint8Array; shape: Uint8Array | null }[], box: { x: number; y: number; width: number; height: number }, width: number, height: number, lifted: boolean, every = 5): FilmTone {
  const w = Math.ceil(width / 8), h = Math.ceil(height / 8)
  const counts = new Uint32Array(256)
  let area = 0, seen = 0
  for (let k = 0; k < frames.length; k += every) {
    const { light, shape } = frames[k]
    const l = partAt(light, box, w, h)
    const s = shape && partAt(shape, box, w, h).map((v) => Math.max(0, Math.min(255, 3 * v - 255)))
    let lift: Lift | null = null
    if (s && lifted) {
      const shade = liftReader(l, s, w, h, 1)
      for (let y = 0; y < h; y++) shade.row(y)
      lift = shade.lift()
      area += s.reduce((sum, v) => sum + v, 0) / 255
      seen++
    }
    const reader = lightReader(l, s, w, h, lift, counts)
    for (let y = 0; y < h; y++) reader.row(y)
  }
  return { ...toneShape(counts), reach: seen > 0 ? 8 * LIFT_REACH * Math.sqrt(area / seen) : 0 }
}

/** The dots' own screen: the height a grey has to pass at each place. It stands still, so it is drawn once. */
export function screenOf(width: number, height: number, cell: number): Uint8Array {
  const turn = (Math.PI * Math.SQRT1_2) / cell
  const one = Float32Array.from({ length: width + height }, (_, i) => 0.24 * Math.cos(i * turn))
  const other = Float32Array.from({ length: width + height }, (_, i) => 0.24 * Math.cos((i - width) * turn))
  const out = new Uint8Array(width * height)
  for (let y = 0, i = 0; y < height; y++) for (let x = 0; x < width; x++, i++) out[i] = 255 * (0.5 - one[x + y] - other[y - x + width]) + 0.5
  return out
}

const rgb = (colour: string): number[] => [1, 3, 5].map((at) => parseInt(colour.slice(at, at + 2), 16))
const bright = ([r, g, b]: number[]): number => 0.299 * r + 0.587 * g + 0.114 * b
const n = (v: number): string => String(Number(v.toFixed(5)))

/** Y, U and V of a colour, as ffmpeg makes them of a card's picture: BT.601, 16 to 235. */
export function yuvOf(colour: string): [number, number, number] {
  const [r, g, b] = rgb(colour).map((v) => v / 255)
  const y = 0.299 * r + 0.587 * g + 0.114 * b
  return [16 + 219 * y, 128 + (224 * (b - y)) / 1.772, 128 + (224 * (r - y)) / 1.402]
}

/**
 * dots.ts's rule as a filter graph: `film` is the light at the print's size,
 * `person` the shape at any size, `screen` the plane above. Every blur is made
 * on a copy so much smaller that it is a pixel or two there: a fifteenth of the
 * time, and no eye tells. What was cut away is clear, and then there is a
 * `[matte]` beside the `[colour]`, or it is the look's `ground`, and then there is none.
 */
export function dotsGraph(o: { film: string; person: string | null; screen: string; width: number; height: number; cell: number; look: PrintLook; tone: FilmTone }): string {
  const { width: W, height: H, cell, look, tone } = o
  const ink = rgb(look.ink), paper = rgb(look.paper)
  const printsLight = bright(ink) > bright(paper)
  const white = `pow(clip((clip(x+y-128,0,255)-${n(tone.low)})/${n(tone.high - tone.low)},0,1),${n(tone.bend)})`
  const even = (v: number): number => Math.max(2, Math.round(v / 2) * 2)
  const small = (by: number): string => `scale=${even(W / by)}:${even(H / by)}:flags=area`
  const soft = (pixels: number): string => `gblur=sigma=${n(pixels)}:steps=3`
  const full = `scale=${W}:${H}:flags=bicubic`
  const g: string[] = []
  const cut = o.person !== null
  const lifted = cut && tone.reach > 0
  if (cut) g.push(`${o.person}${full},lut=c0='clip(3*val-255,0,255)',split=${lifted ? 5 : 4}[s1][s2][s3][s4]${lifted ? '[s0]' : ''}`)
  if (lifted) {
    g.push(`${o.film}split[f0][f1]`, `[f1]${small(16)}[f2]`, `[s0]${small(16)},split[p0][p1]`)
    g.push(`[f2][p0]blend=all_mode=multiply,${soft(tone.reach / 16)}[lit]`, `[p1]${soft(tone.reach / 16)}[there]`)
    g.push(`[lit][there]lut2=c0='clip(255*sqrt(x/max(13,y)),0,255)',scale=${W}:${H}:flags=bilinear[round]`)
    g.push(`[f0][round]lut2=c0='clip(x*pow(${LIFT_TO}/max(10,y*y/255),${LIFT_POWER})+0.5,0,255)',split=3[l1][l2][l3]`)
  } else g.push(`${o.film}split=3[l1][l2][l3]`)
  g.push(`[l1]${small(2)},${soft((SOFT_CELLS * cell) / 2)},${full}[soft]`)
  if (cut) {
    g.push(`[l2]${small(4)}[l4]`, `[s1]${small(4)},split[q0][q1]`)
    g.push(`[l4][q0]blend=all_mode=multiply,${soft((AROUND_CELLS * cell) / 4)}[in]`, `[q1]${soft((AROUND_CELLS * cell) / 4)}[wi]`)
    g.push(`[in][wi]lut2=c0='clip(255*x/max(1,y)+0.5,0,255)',${full}[be]`)
  } else g.push(`[l2]${small(4)},${soft((AROUND_CELLS * cell) / 4)},${full}[be]`)
  g.push(`[l3][be]lut2=c0='clip(128.5+0.9*(x-y),0,255)'[d]`)
  g.push(`[soft][d]lut2=c0='255*${printsLight ? white : `(1-${white})`}+0.5'[w0]`)
  if (cut) g.push(`[w0][s2]blend=all_mode=multiply[w1]`)
  g.push(`[${cut ? 'w1' : 'w0'}]${o.screen}lut2=c0='255*clip((x-y)/255*${n(0.53 * cell)}+0.5,0,1)+0.5',split[dy][dc]`)
  const from = yuvOf(look.paper), to = yuvOf(look.ink)
  const plane = (c: number): string => `lut=c0='${n(from[c])}+(${n(to[c] - from[c])})*val/255+0.5'`
  const ground = cut && look.ground !== undefined ? yuvOf(look.ground) : null
  const as = ground ? 'p' : ''
  g.push(`[dy]${plane(0)}[y${as}]`, `[dc]scale=${W / 2}:${H / 2}:flags=area,split[du][dv]`, `[du]${plane(1)}[u${as}]`, `[dv]${plane(2)}[v${as}]`)
  if (cut) {
    g.push(`[s3]${small(2)},${soft((RIM_CELLS * cell) / 2)},${full}[ri]`)
    g.push(`[s4][ri]lut2=c0='max(x,255*clip((y/255-0.17)*${n(RIM_CELLS * cell * 2.2)}+0.5,0,1))'${ground ? '[m]' : ',format=yuv420p[matte]'}`)
  }
  if (ground) {
    const over = (c: number): string => `lut2=c0='${n(ground[c])}+(x-(${n(ground[c])}))*y/255+0.5'`
    g.push('[m]split[m0][mc]', `[mc]scale=${W / 2}:${H / 2}:flags=area,split[m1][m2]`)
    g.push(`[yp][m0]${over(0)}[y]`, `[up][m1]${over(1)}[u]`, `[vp][m2]${over(2)}[v]`)
  }
  g.push(`[y][u][v]mergeplanes=0x001020:yuv420p[colour]`)
  return g.join(';')
}

const EARLY = 0.2
/** The same of a film with no index of its key frames, which begins at the next one after the place it is opened at: a fifth of a second before, the person stood still for up to 11 pictures, and where no other key frame came ffmpeg crashed. x264 puts one every 250 pictures by itself, 10.4 seconds at 24. */
const EARLY_WITH_NO_INDEX = 12
const LEAD = 4

/**
 * How one run is opened: `frames` frames of the timeline at `fps`, the very
 * ones that stand on it. The film is opened a little early and its frames are
 * counted from the run's own first moment: `fps` counts from the first frame it
 * is handed, which is up to one late at a cut, and the lips would be with it.
 * The last picture is held before the early ones are taken off: a run that
 * begins on it had none left, and a hold of nothing crashes ffmpeg.
 *
 * The clock is the file's own again before anything is reckoned, and then one
 * of millionths: ffmpeg takes off what it opened at in whole ticks of the
 * file, and an AVI's tick is a picture long. The one and a half is for a
 * moment half way between two frames, which goes to the later one, as in the
 * export.
 */
export function openRun({ at, frames, speed = 1, to = speed }: FilmRun, path: string, fps: number): { input: string[]; picture: string } {
  // The two kinds the export opens otherwise (plan.ts `openFilm`).
  const kind = extOf(path)
  const resizes = MAY_CHANGE_SIZE.has(kind)
  const early = Math.min(at, NO_KEY_FRAME_INDEX.has(kind) ? EARLY_WITH_NO_INDEX : EARLY)
  const long = (frames / fps) * rampRate(speed, to)
  const more = to - speed
  const time = `(T-${at.toFixed(6)})`
  const out = Math.abs(more) < 1e-6 ? `${time}/${n(speed)}` : `${n(long / more)}*log((${n(speed)}+(${n(more)})*${time}/${n(long)})/${n(speed)})`
  const opened = (at - early).toFixed(6)
  return {
    input: [...(resizes ? ['-reinit_filter:v', '0'] : []), ...(at > early ? ['-ss', opened] : []), '-t', (early + long + EARLY).toFixed(6), '-i', path],
    picture: `${resizes ? 'scale,' : ''}setpts=PTS+floor(${opened}/TB+0.500001),settb=AVTB,setpts='(${out}+${(LEAD / fps).toFixed(6)})/TB+1.5',fps=${n(fps)}:start_time=0,tpad=stop_mode=clone:stop=${LEAD + frames},trim=start_frame=${LEAD}:end_frame=${LEAD + frames},setpts=N/(${n(fps)}*TB)`
  }
}

/**
 * The runs one after the other as `out`, each through `then`. Counted again
 * after the join, so that a frame and its mask meet by their number.
 */
export function joinRuns(pictures: readonly string[], then: string, fps: number, out: string): string {
  const parts = pictures.map((picture, i) => `[${i}:v]${picture},${then}${pictures.length > 1 ? `[r${i}]` : out}`)
  return [...parts, ...(pictures.length > 1 ? [`${pictures.map((_, i) => `[r${i}]`).join('')}concat=n=${pictures.length}:v=1:a=0,setpts=N/(${n(fps)}*TB)${out}`] : [])].join(';')
}

/**
 * Each frame's light with its neighbours', one part, two and one: grain and the
 * film's own compression make dots come and go.
 *
 * tmix begins with its third frame, and in the Windows build of 2018 with its
 * fourth: there the face ran a picture ahead of its outline, and one more after
 * every cut. So one more is held in front, and what it makes is told by its
 * clock and not counted: that is the first of its three frames' in both.
 */
export const calm = (fps: number): string =>
  `tpad=start=2:start_mode=clone:stop=1:stop_mode=clone,tmix=frames=3:weights='1 2 1',trim=start=${(0.75 / fps).toFixed(6)},setpts=PTS-STARTPTS`
