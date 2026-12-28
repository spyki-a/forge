import type { CutoutProgress, FilmsRequest, FoundFilm, FoundPicture, PrintedPicture } from '@shared/cutoutCalls'
import { cutoutCancelRequest, findRequest, printRequest } from '@shared/cutoutCalls'
import type { FilmStretch } from '@shared/cutout'
import { factsOf, wholePicture } from '@shared/cutoutFacts'
import { AROUND_CELLS, RIM_CELLS, SOFT_CELLS, cellOf, dotsPainter, liftReader, lightReader, printSize } from '@shared/render/dots'
import { mediaUrl } from '@shared/mediaUrl'

/**
 * Printed dots with no main and no finder (main/cutouts.ts), so that a photo's
 * panel can be looked at here. The print is a real one, by the app's own
 * arithmetic with a canvas for sharp's blurs. A picture's own clear parts are
 * its cut-out, as in the app; for a photo the "finder" finds the oval of a head
 * and shoulders in the middle, in about a second. A video is read by its middle
 * picture, and "printed" as itself: a print that moves takes the app's ffmpeg.
 *
 * To see it: `__forgeHelperStub.set('ready')`, `__forgeSubjectStub.onDisk =
 * true`, then a photo on the timeline. `window.__forgeCutoutStub` is this
 * object.
 */
export const harnessCutouts = {
  /** ms a cut takes here. */
  cutMs: 1000,
  /** While true a cut waits half way, for its line to be read or its Stop pressed. */
  hold: false,
  /** The next cut finds nothing, or fails; then null again. */
  next: null as 'none' | 'failed' | null,
  /** The mattes that were "kept", by picture. Cleared, each print's cut-out is gone, as on another computer. */
  mattes: new Set<string>(),
  asked: [] as { call: 'find' | 'print' | 'cancel'; request: unknown }[],
  /** What main says while a project's own prints are made, which has no press here: `tell({ id: 'again:1', stage: 'print', at: 3, of: 12 })`, then `of: 0`. */
  tell: (update: CutoutProgress): void => listeners.forEach((listener) => listener(update)),
  reset(): void {
    Object.assign(harnessCutouts, { cutMs: 1000, hold: false, next: null, mattes: new Set<string>(), asked: [] })
    running.clear()
  }
}

const wait = (ms: number): Promise<void> => new Promise((done) => setTimeout(done, ms))
const running = new Map<string, { id: string }>()
const listeners = new Set<(update: CutoutProgress) => void>()

export function onHarnessCutouts(cb: (update: CutoutProgress) => void): () => void {
  listeners.add(cb)
  return () => listeners.delete(cb)
}

async function only<T>({ id, for: about }: { id: string; for: string }, work: (goOn: () => void) => Promise<T>): Promise<T> {
  const mine = { id }
  running.set(about, mine)
  const goOn = (): void => {
    if (running.get(about) !== mine) throw new Error('Cancelled')
  }
  const answer = await work(goOn)
  goOn()
  running.delete(about)
  return answer
}

/** This page's pictures are blob: and http: addresses, which main's own check refuses: it is given a stand-in for each. */
const unnamed = (list: unknown, name: string): unknown => (Array.isArray(list) ? list.map((item) => (typeof item === 'string' ? '/harness' : { ...item, [name]: '/harness' })) : list)

const picture = async (path: string): Promise<ImageBitmap> => {
  const blob = await (await fetch(mediaUrl(path))).blob()
  return blob.type.startsWith('video/') ? middleOf(path) : createImageBitmap(blob)
}

/** The middle picture of a video. */
async function middleOf(path: string): Promise<ImageBitmap> {
  const video = document.createElement('video')
  video.muted = true
  video.src = mediaUrl(path)
  const once = (event: string): Promise<void> => new Promise((done, failed) => {
    video.addEventListener(event, () => done(), { once: true })
    video.addEventListener('error', () => failed(new Error('This video cannot be read')), { once: true })
  })
  await once('loadeddata')
  // A recording of this page's says its length only at its end.
  const there = once('seeked')
  video.currentTime = Number.isFinite(video.duration) ? video.duration / 2 : 0.5
  await there
  return createImageBitmap(video)
}

function drawn(width: number, height: number, draw: (ctx: OffscreenCanvasRenderingContext2D) => void): Uint8ClampedArray {
  const ctx = new OffscreenCanvas(width, height).getContext('2d', { willReadFrequently: true })!
  draw(ctx)
  return ctx.getImageData(0, 0, width, height).data
}
const channel = (rgba: Uint8ClampedArray, at: number): Uint8Array => Uint8Array.from({ length: rgba.length / 4 }, (_, i) => rgba[i * 4 + at])
const grey = (rgba: Uint8ClampedArray): Uint8Array => Uint8Array.from({ length: rgba.length / 4 }, (_, i) => 0.299 * rgba[i * 4] + 0.587 * rgba[i * 4 + 1] + 0.114 * rgba[i * 4 + 2])

function blurred(plane: Uint8Array, width: number, height: number, spread: number): Uint8Array {
  const rgba = new ImageData(width, height)
  plane.forEach((v, i) => rgba.data.set([v, v, v, 255], i * 4))
  const from = new OffscreenCanvas(width, height)
  from.getContext('2d')!.putImageData(rgba, 0, 0)
  return channel(drawn(width, height, (ctx) => {
    ctx.filter = `blur(${spread}px)`
    ctx.drawImage(from, 0, 0)
  }), 0)
}

/** What the "finder" cuts: a head and shoulders in the middle of any photo. */
function person(ctx: OffscreenCanvasRenderingContext2D, width: number, height: number): void {
  ctx.fillStyle = '#000'
  ctx.fillRect(0, 0, width, height)
  ctx.fillStyle = '#fff'
  const r = 0.2 * Math.min(width, height)
  ctx.beginPath()
  ctx.ellipse(width / 2, 0.38 * height, 0.78 * r, r, 0, 0, 7)
  ctx.rect(width / 2 - 0.4 * r, 0.38 * height, 0.8 * r, 1.4 * r)
  ctx.ellipse(width / 2, 0.38 * height + 3.4 * r, 2.1 * r, 2.2 * r, 0, 0, 7)
  ctx.rect(width / 2 - 2.1 * r, 0.38 * height + 3.4 * r, 4.2 * r, height)
  ctx.fill()
}

function ownShape(image: ImageBitmap): Uint8Array | null {
  const alpha = channel(drawn(image.width, image.height, (ctx) => ctx.drawImage(image, 0, 0)), 3)
  return alpha.filter((v) => v < 128).length >= 0.01 * alpha.length ? alpha : null
}

/** `finder`: whether it is on this "computer", asked by the bridge, which holds the helper and the model. */
export async function harnessFindCutouts(request: unknown, finder: () => 'here' | 'finder' | 'helper'): Promise<FoundPicture[]> {
  const { pictures } = request as { pictures: string[] }
  const press = findRequest({ ...(request as object), pictures: unnamed(pictures, '') })
  harnessCutouts.asked.push({ call: 'find', request })
  return only(press, async (goOn) => {
    const found: FoundPicture[] = []
    for (const [index, path] of pictures.entries()) {
      for (const listener of listeners) listener({ id: press.id, stage: 'find', at: index + 1, of: pictures.length })
      const image = await picture(path).catch(() => null)
      goOn()
      if (!image) {
        found.push({ path, gone: true })
        continue
      }
      const { width, height } = image
      const own = ownShape(image)
      const state = finder()
      const whole = (because: 'none' | 'finder' | 'helper' | 'failed'): FoundPicture => ({ path, cut: 'whole', facts: wholePicture(width, height), because })
      if (own) found.push({ path, cut: 'clear', facts: factsOf(own, width, height, width, height, true) })
      else if (state !== 'here' && !harnessCutouts.mattes.has(path)) found.push(whole(state))
      else {
        if (!harnessCutouts.mattes.has(path)) {
          await wait(harnessCutouts.cutMs / 2)
          while (harnessCutouts.hold && running.get(press.for)?.id === press.id) await wait(50)
          goOn()
          await wait(harnessCutouts.cutMs / 2)
          goOn()
        }
        const { next } = harnessCutouts
        harnessCutouts.next = null
        if (next) found.push(whole(next))
        else {
          harnessCutouts.mattes.add(path)
          found.push({ path, cut: 'subject', facts: factsOf(channel(drawn(width, height, (ctx) => person(ctx, width, height)), 0), width, height, width, height) })
        }
      }
    }
    return found
  })
}

/** A video's stretch, by its middle picture alone. `asked` notes it as a 'find'. */
export async function harnessFindFilms(request: unknown, finder: () => 'here' | 'finder' | 'helper'): Promise<FoundFilm[]> {
  const press = request as FilmsRequest
  harnessCutouts.asked.push({ call: 'find', request })
  return only(press, async (goOn) => {
    const found: FoundFilm[] = []
    for (const [index, { path }] of press.films.entries()) {
      for (const listener of listeners) listener({ id: press.id, stage: 'find', at: index + 1, of: press.films.length, film: true })
      const image = await picture(path).catch(() => null)
      if (image) await wait(harnessCutouts.cutMs / 4)
      goOn()
      if (!image) {
        found.push({ gone: true })
        continue
      }
      const { width, height } = image
      const still = async (cut: boolean): Promise<string> => {
        const canvas = new OffscreenCanvas(width, height)
        const ctx = canvas.getContext('2d')!
        ctx.drawImage(image, 0, 0)
        if (cut) {
          const pixels = ctx.getImageData(0, 0, width, height)
          channel(drawn(width, height, (on) => person(on, width, height)), 0).forEach((v, i) => (pixels.data[i * 4 + 3] = v))
          ctx.putImageData(pixels, 0, 0)
        }
        return URL.createObjectURL(await canvas.convertToBlob({ type: 'image/png' }))
      }
      const state = finder()
      const { next } = harnessCutouts
      harnessCutouts.next = null
      if (state !== 'here' || next) found.push({ cut: 'whole', facts: wholePicture(width, height), still: { whole: await still(false) }, because: next ?? (state === 'here' ? 'none' : state) })
      else {
        const stills = { whole: await still(false), cut: await still(true) }
        // Each of the three may be what is printed next.
        for (const one of [path, stills.whole, stills.cut]) harnessCutouts.mattes.add(one)
        found.push({ cut: 'subject', facts: factsOf(channel(drawn(width, height, (on) => person(on, width, height)), 0), width, height, width, height), still: stills })
      }
      goOn()
    }
    return found
  })
}

export async function harnessPrintCutouts(request: unknown): Promise<PrintedPicture[]> {
  const asked = (request as { prints: { picture: string; film?: FilmStretch }[] }).prints
  const press = printRequest({ ...(request as object), prints: unnamed(asked, 'picture') })
  harnessCutouts.asked.push({ call: 'print', request })
  return only(press, async (goOn) => {
    const made: PrintedPicture[] = []
    for (const [index, { cut, box, look, shown, side }] of press.prints.entries()) {
      for (const listener of listeners) listener({ id: press.id, stage: 'print', at: index + 1, of: asked.length })
      const path = asked[index].picture
      const image = await picture(path).catch(() => null)
      goOn()
      if (!image || (cut === 'subject' && !harnessCutouts.mattes.has(path))) {
        made.push({ missing: image ? 'cut' : 'picture' })
        continue
      }
      const { film } = asked[index]
      if (film) {
        await wait(harnessCutouts.cutMs / 4)
        goOn()
        made.push({ path, width: image.width, height: image.height, size: 1000, frames: film.runs.reduce((n, run) => n + run.frames, 0) })
        continue
      }
      const part = { x: box.x * image.width, y: box.y * image.height, width: box.width * image.width, height: box.height * image.height }
      const { width, height } = printSize(part, shown)
      const place = (ctx: OffscreenCanvasRenderingContext2D, from: CanvasImageSource): void => ctx.drawImage(from, part.x, part.y, part.width, part.height, 0, 0, width, height)
      const matte = new OffscreenCanvas(image.width, image.height)
      person(matte.getContext('2d')!, image.width, image.height)
      const light = grey(drawn(width, height, (ctx) => {
        ctx.fillStyle = '#fff'
        ctx.fillRect(0, 0, width, height)
        place(ctx, image)
      }))
      const shape = cut === 'whole' ? null : channel(drawn(width, height, (ctx) => place(ctx, cut === 'clear' ? image : matte)), cut === 'clear' ? 3 : 0)
      const shade = cut === 'subject' && shape ? liftReader(light, shape, width, height) : null
      for (let y = 0; y < height; y++) shade?.row(y)
      const reader = lightReader(light, shape, width, height, shade?.lift() ?? null)
      for (let y = 0; y < height; y++) reader.row(y)
      const cell = cellOf(look.dot, side, width, shown)
      const soft = (plane: Uint8Array, cells: number): Uint8Array => blurred(plane, width, height, cells * cell)
      const { pixels, row } = dotsPainter(
        {
          width,
          height,
          light,
          soft: soft(light, SOFT_CELLS),
          around: soft(reader.inside ?? light, AROUND_CELLS),
          cut: shape && { shape, within: soft(shape, AROUND_CELLS), rim: soft(shape, RIM_CELLS) }
        },
        reader.tone(),
        cell,
        look
      )
      for (let y = 0; y < height; y++) row(y)
      const canvas = new OffscreenCanvas(width, height)
      canvas.getContext('2d')!.putImageData(new ImageData(new Uint8ClampedArray(pixels), width, height), 0, 0)
      const blob = await canvas.convertToBlob({ type: 'image/png' })
      goOn()
      made.push({ path: URL.createObjectURL(blob), width, height, size: blob.size })
    }
    return made
  })
}

export function harnessCancelCutouts(request: unknown): void {
  const id = cutoutCancelRequest(request)
  harnessCutouts.asked.push({ call: 'cancel', request })
  for (const [about, run] of running) if (run.id === id) running.delete(about)
}
