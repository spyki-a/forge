import { readFile, writeFile, mkdir, rm, stat } from 'node:fs/promises'
import { createHash } from 'node:crypto'
import { buildSolidSvg, buildTextSvg } from '@shared/render/text'
import { cardGradient } from '@shared/render/cardColour'
import { glowPainter, type CardPainter } from '@shared/render/cardPixels'
import { cardShape, shapeBox, shapePainter } from '@shared/render/cardShape'
import type { CardGradient, CardShape, TextSpec } from '@shared/timeline'
import { dirname, extname, join, relative, resolve, isAbsolute } from 'node:path'
import { app } from 'electron'
import sharp, { type Sharp } from 'sharp'
import { assetsRoot, bundledAssetsRoot, resolveAssetFile } from './assets/scan'
import { isLocalAbsolutePath } from '@shared/localPath'
import { isClipKey } from '@shared/project/sanitize'
import { SOMETHING_WENT_WRONG } from '@shared/errorText'
import { titleEdge, type TitleEdge } from '@shared/render/titleEdge'

/**
 * Title templates.
 *
 * The library's titles are Inkscape SVGs shaped `<text><tspan>copy</tspan></text>`,
 * so each tspan is an editable slot. Substituting the copy and rasterising gives
 * a designed title card driven by data — which is the shape the director will
 * eventually emit, not a flat image.
 */

const TSPAN = /(<tspan\b[^>]*>)([\s\S]*?)(<\/tspan>)/g

/** XML-escape, or an ampersand in the user's copy produces invalid SVG. */
function escapeXml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
}

export interface TitleSlot {
  index: number
  /** The template's own placeholder copy, e.g. "The Title". */
  placeholder: string
}

/**
 * A title template's file: an .svg inside the app's library, and nowhere
 * else. The template comes from the project, and a project can come from
 * anyone: named as a share it made the bake reach that host, and named as
 * `../../…` or from the root it drew any picture on the disk into the export
 * (security review B5). The loader takes such a template off
 * (project/sanitize.ts); this is the second lock, where it is read.
 */
export function templateFile(template: unknown): string {
  if (typeof template !== 'string' || template === '') throw new Error(SOMETHING_WENT_WRONG)
  // A share (two separators in front, either way) or an address is refused as written: on Windows it is absolute and would be read as it stands.
  if (/^[\\/][\\/]/.test(template) || (/^[A-Za-z][A-Za-z0-9+.-]*:/.test(template) && !/^[A-Za-z]:[\\/]/.test(template))) {
    throw new Error(SOMETHING_WENT_WRONG)
  }
  const file = resolveAssetFile(template)
  const inside = (root: string): boolean => {
    const rel = relative(resolve(root), resolve(file))
    return rel !== '' && rel.split(/[\\/]/)[0] !== '..' && !isAbsolute(rel)
  }
  if (!isLocalAbsolutePath(file) || extname(file).toLowerCase() !== '.svg') throw new Error(SOMETHING_WENT_WRONG)
  if (!inside(assetsRoot()) && !inside(bundledAssetsRoot())) throw new Error(SOMETHING_WENT_WRONG)
  return file
}

export async function readTitleSlots(relativePath: string): Promise<TitleSlot[]> {
  const svg = await readFile(templateFile(relativePath), 'utf8')
  const slots: TitleSlot[] = []
  let match: RegExpExecArray | null
  const pattern = new RegExp(TSPAN.source, 'g')

  while ((match = pattern.exec(svg)) !== null) {
    slots.push({
      index: slots.length,
      // Strip any nested markup: only the visible copy is editable.
      placeholder: match[2].replace(/<[^>]*>/g, '').trim()
    })
  }
  return slots
}

function substitute(svg: string, texts: string[]): string {
  let slot = 0
  return svg.replace(new RegExp(TSPAN.source, 'g'), (whole, open: string, body: string, close: string) => {
    const replacement = texts[slot]
    slot++
    // An omitted slot keeps the template's own copy rather than emptying it,
    // so a half-filled title still looks designed.
    if (replacement === undefined) return whole
    return `${open}${escapeXml(replacement)}${close}`
  })
}

/** The longest id a title file is named by as it stands (the old limit, `-export` included). */
export const TITLE_NAME_MAX = 160

function cacheDir(): string {
  return join(app.getPath('userData'), 'titles')
}

/**
 * A clip's file in the title cache: `<clip id><suffix>`, and nowhere else.
 *
 * The clip id comes from the project, and a project can come from anyone: an
 * id holding `../` wrote a picture outside the app's folders and removed a
 * folder ending in `.seq` (security review B4). The loader replaces such an
 * id (project/sanitize.ts); here, where the id becomes a file name, it is
 * checked again — the app's own shape, with room for the export's `-export`
 * — and the file it names must sit in the cache folder itself.
 */
export function titleFile(clipId: unknown, suffix: '.png' | '.seq'): string {
  if (!isClipKey(clipId)) throw new Error(SOMETHING_WENT_WRONG)
  const dir = cacheDir()
  /*
   * A long id is the app's own (each split of a right half adds eleven
   * characters): up to TITLE_NAME_MAX it is the name as it always was, so a
   * saved project's title files are where they were; past it, the name is a
   * hash of the id, so Windows' path limit is never reached.
   */
  const name = clipId.length <= TITLE_NAME_MAX ? clipId : `h-${createHash('sha1').update(clipId).digest('hex')}`
  const target = join(dir, `${name}${suffix}`)
  if (dirname(resolve(target)) !== resolve(dir)) throw new Error(SOMETHING_WENT_WRONG)
  return target
}

/** Each template's edge, by its file as it is on disk: a changed file is read again. */
const edges = new Map<string, TitleEdge>()

/**
 * The edge a template's drawing belongs at (`titleEdge`), read from the
 * template itself, unfilled, drawn small: once per file, its modified time
 * and its size.
 */
export async function templateEdge(file: string, svg: string): Promise<TitleEdge> {
  const { mtimeMs, size } = await stat(file)
  const key = `${file}|${mtimeMs}|${size}`
  const known = edges.get(key)
  if (known) return known
  const { data, info } = await sharp(Buffer.from(svg)).resize({ width: 480 }).ensureAlpha().raw().toBuffer({ resolveWithObject: true })
  let top = -1
  let bottom = -1
  for (let y = 0; y < info.height; y++) {
    for (let x = 0; x < info.width; x++) {
      if (data[(y * info.width + x) * info.channels + 3] > 8) {
        if (top < 0) top = y
        bottom = y + 1
        break
      }
    }
  }
  const edge = titleEdge(top, bottom, info.height)
  edges.set(key, edge)
  return edge
}

/**
 * Render a title to PNG.
 *
 * Written to a stable path per clip and overwritten in place, so a clip's asset
 * path never changes as its copy is edited — the preview just needs to be told
 * the bytes changed.
 *
 * `pin` (a title placed since Round 5, `Clip.title.pin`): a 16:9 template in a
 * taller frame goes to the edge its drawing belongs at (`templateEdge`)
 * rather than a band across the middle. Without it, or with a centred one,
 * the picture is exactly what it always was, and in a 16:9 frame the edge
 * changes nothing.
 */
export async function renderTitle(options: {
  template: string
  texts: string[]
  clipId: string
  width: number
  height: number
  pin?: boolean
}): Promise<string> {
  const { template, texts, clipId, width, height } = options
  const target = titleFile(clipId, '.png')
  const file = templateFile(template)
  const svg = await readFile(file, 'utf8')
  const filled = substitute(svg, texts)
  const edge = options.pin === true ? await templateEdge(file, svg) : 'centre'

  await mkdir(cacheDir(), { recursive: true })

  const png = await sharp(Buffer.from(filled), { density: 200 })
    .resize({
      width,
      height,
      fit: 'contain',
      ...(edge === 'centre' ? {} : { position: edge }),
      // Transparent: a title is an overlay, and a white card behind it would
      // hide the video it is supposed to sit on.
      background: { r: 0, g: 0, b: 0, alpha: 0 }
    })
    .png()
    .toBuffer()

  await writeFile(target, png)
  return target
}


/**
 * Plain text as a transparent PNG.
 *
 * The SVG itself is built in shared/render/text so the typography can be tested
 * without a rasteriser; this only turns it into pixels.
 */
export async function renderText(options: {
  spec: TextSpec
  clipId: string
  width: number
  height: number
}): Promise<string> {
  const { spec, clipId, width, height } = options
  const target = titleFile(clipId, '.png')
  await mkdir(cacheDir(), { recursive: true })
  const svg = buildTextSvg(spec, width, height)
  await writeFile(target, await sharp(Buffer.from(svg), { density: 200 }).png().toBuffer())
  return target
}

/**
 * Write an image the renderer already drew.
 *
 * Text is rasterised in the renderer because that is the only process where the
 * catalogue's fonts actually exist — librsvg, which sharp uses here, resolves
 * one face and ignores the family. So the pixels arrive finished and this only
 * puts them where every other generated picture lives.
 */
/**
 * One frame of an animated text clip.
 *
 * Written into a folder of its own, numbered, so ffmpeg can read the lot as an
 * image sequence. Only the frames that actually MOVE are written — the last is
 * held for the rest of the clip by `tpad` — so a three-second caption with a
 * third of a second of movement costs about ten files rather than ninety.
 *
 * Hands back the ffmpeg pattern rather than the folder: the separator is joined
 * here, where the platform is known, instead of being guessed in the renderer.
 */
export async function writeTitleFrame(
  clipId: string,
  frame: number,
  bytes: Buffer
): Promise<string> {
  const dir = titleFile(clipId, '.seq')
  await mkdir(dir, { recursive: true })
  await writeFile(join(dir, `${String(frame).padStart(5, '0')}.png`), bytes)
  return join(dir, '%05d.png')
}

/** Throw away a clip's frames, so a shortened animation leaves none behind. */
export async function clearTitleFrames(clipId: string): Promise<void> {
  await rm(titleFile(clipId, '.seq'), { recursive: true, force: true }).catch(
    () => undefined
  )
}

export async function writeTitleImage(clipId: string, bytes: Buffer): Promise<string> {
  const target = titleFile(clipId, '.png')
  await mkdir(cacheDir(), { recursive: true })
  await writeFile(target, bytes)
  return target
}

/**
 * How long a glow is painted before the rest of the app has its turn. The
 * painting is on main's own thread, where every click and every other window
 * waits for it: 21 ms for a full HD card, 80 for a 4K one, measured. With this
 * the longest anything waited was 5 to 8 ms, four 4K cards at once included.
 */
const PAINT_MS = 4

/** A glow of 4K and a little more is painted, and none with a row too long to paint in one go. Past that, and for a size that is not one, it is the SVG's, which sharp draws or refuses on a thread of its own. */
const PAINTED_PIXELS = 9_000_000
const PAINTED_SIDE = 8192
const canPaint = (width: number, height: number): boolean =>
  [width, height].every((side) => Number.isInteger(side) && side > 0 && side <= PAINTED_SIDE) && width * height <= PAINTED_PIXELS

/** The rest of the app's turn. */
const giveWay = (): Promise<void> => new Promise((done) => setImmediate(done))

/** One glow or one shape at a time, each begun on a turn of its own: several side by side (openCards.ts draws four) would each take their time out of the same turn. */
let painting: Promise<void> = Promise.resolve()

function inTurns(painter: () => CardPainter, height: number): Promise<Uint8Array> {
  const painted = painting.then(async () => {
    let until = performance.now() + PAINT_MS
    const { pixels, row } = painter()
    for (let y = 0; y < height; y++) {
      if (performance.now() >= until) {
        await giveWay()
        until = performance.now() + PAINT_MS
      }
      row(y)
    }
    return pixels
  })
  // Not `painted` itself, which holds the picture: 33 MB for a 4K card, until the next glow.
  painting = painted.then(giveWay, giveWay)
  return painted
}

interface CardDrawing {
  color: string
  opacity: number
  gradient?: CardGradient
  width: number
  height: number
}

/** A card that fills its picture. */
async function wholeCard({ color, opacity, gradient, width, height }: CardDrawing): Promise<Sharp> {
  const mix = cardGradient(gradient)
  const round = mix?.round
  return round && canPaint(width, height)
    ? sharp(await inTurns(() => glowPainter(color, opacity, { ...mix, round }, width, height), height), { raw: { width, height, channels: 4 } })
    : sharp(Buffer.from(buildSolidSvg(color, opacity, width, height, gradient)), { density: 72 })
}

/** The card, drawn whole at the size of the shape's box, cut to it. A canvas too large to paint is painted smaller and enlarged, and one sharp would not open is refused as it refuses a whole card. */
async function cutCard(shape: CardShape, card: CardDrawing): Promise<Sharp> {
  const asked = { width: card.width, height: card.height }
  if (!(asked.width * asked.height <= 2 ** 28)) throw new Error('A colour card is too large to draw')
  const k = Math.min(1, Math.sqrt(PAINTED_PIXELS / (asked.width * asked.height)), PAINTED_SIDE / Math.max(asked.width, asked.height))
  const [width, height] = [asked.width, asked.height].map((side) => Math.max(1, Math.round(side * k)))
  const box = shapeBox(shape, width, height)
  const whole = await (await wholeCard({ ...card, width: box.width, height: box.height })).ensureAlpha().raw().toBuffer()
  const cut = sharp(await inTurns(() => shapePainter(shape, whole, width, height), height), { raw: { width, height, channels: 4 } })
  return k < 1 ? cut.resize({ ...asked, fit: 'fill' }) : cut
}

/**
 * A card of colour, flat or mixed, as a PNG so it is an ordinary clip like any
 * other. A glow is painted here, with grain (render/cardPixels.ts), and so is
 * a shape (render/cardShape.ts), clear round it; every other card is its SVG,
 * and its bytes are what they always were.
 *
 * At density 72, an SVG's own, so the file is EXACTLY the size asked for: the
 * edit records that size, and the preview cuts its source in recorded pixels.
 * At 96 it was a third too large, and the preview of a mixed card never
 * reached its last colour (tests/cardPicture.test.ts).
 */
export async function renderSolid(options: CardDrawing & { shape?: CardShape; clipId: string }): Promise<string> {
  const target = titleFile(options.clipId, '.png')
  const shape = cardShape(options.shape)
  const picture = await (shape ? cutCard(shape, options) : wholeCard(options))

  await mkdir(cacheDir(), { recursive: true })
  await writeFile(target, await picture.png().toBuffer())
  return target
}
