import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { join } from 'node:path'
import { writeFile } from 'node:fs/promises'
import sharp from 'sharp'
import type { PrintLook } from '@shared/cutout'
import { cellOf, printSize } from '@shared/render/dots'
import { buildRenderPlan } from '@shared/render/plan'
import { emptyProject, type Clip, type MediaAsset, type Project } from '@shared/timeline'
import { printDots } from '../../src/main/render/dotsPrint'
import { FFMPEG, outputDir, run, writeNote } from './output'

/*
 * A printed cut-out in the exported file: a drawn head and shoulders with a
 * drawn matte, printed as the app prints (main/render/dotsPrint.ts), then
 * through the real plan and the bundled ffmpeg, small, large, turned and under
 * a slow zoom. The frames are left in tests/output/dots/ to be looked at:
 * sheet.png has all of them side by side.
 */

const W = 540
const H = 960
const FPS = 30
const FRAMES = 8
const RED = [0xe5, 0x28, 0x1e]
const LOOK: PrintLook = { kind: 'dots', dot: 0.0118, ink: '#14110f', paper: '#faf4e2' }
/** One colour alone, ink and paper: whatever else is then in the frame is a fault at the print's edge. */
const BLANK: PrintLook = { ...LOOK, ink: '#faf4e2' }

const HOW: { name: string; place?: Partial<Clip['transform']>; clip?: Partial<Clip> }[] = [
  { name: 'at 40', place: { scale: 0.4 } },
  { name: 'at 70', place: { scale: 0.7 } },
  { name: 'at 130', place: { scale: 1.3 } },
  { name: 'turned 5', place: { scale: 0.8, rotation: 5 } },
  { name: 'slow zoom', place: { scale: 0.7 }, clip: { motion: { kind: 'kenburns', direction: 'in', amount: 0.15 } } }
]

let dir = ''
const files = { photo: '', matte: '', print: '', blank: '', red: '', cream: '' }
let size = { width: 0, height: 0 }
const sheet: { input: Buffer; left: number; top: number }[] = []
const rows: string[] = []

const person = (fill: string, face: string): string =>
  `<g fill="${fill}"><path d="M60 1200C70 900 200 800 400 790C600 800 730 900 740 1200Z"/></g><g fill="${face}"><rect x="320" y="620" width="160" height="200"/><ellipse cx="400" cy="450" rx="190" ry="250"/></g>`

beforeAll(async () => {
  dir = await outputDir('dots')
  for (const name of Object.keys(files) as (keyof typeof files)[]) files[name] = join(dir, `${name}.png`)
  const svg = (body: string): Buffer => Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="800" height="1200">${body}</svg>`)
  await sharp(svg(`<defs><linearGradient id="skin"><stop offset="0" stop-color="#5a3b2a"/><stop offset=".45" stop-color="#a87856"/><stop offset="1" stop-color="#ecc6a4"/></linearGradient><linearGradient id="shirt"><stop offset="0" stop-color="#1c2a44"/><stop offset="1" stop-color="#7f93b8"/></linearGradient></defs>
    <rect width="800" height="1200" fill="#cfd8dc"/>${person('url(#shirt)', 'url(#skin)')}
    <path d="M205 420C200 210 600 210 595 420C560 300 500 290 400 300C300 290 240 300 205 420Z" fill="#17110d"/><g fill="#120c09"><ellipse cx="325" cy="450" rx="28" ry="14"/><ellipse cx="475" cy="450" rx="28" ry="14"/><path d="M330 580Q400 620 470 580Q400 600 330 580Z"/></g>`))
    .png()
    .toFile(files.photo)
  await sharp(svg(`<rect width="800" height="1200"/>${person('#fff', '#fff')}`)).resize(1024, 1024, { fit: 'fill' }).greyscale().png().toFile(files.matte)

  size = printSize({ width: 800, height: 1200 }, W)
  const job = { picture: files.photo, matte: files.matte, cut: 'subject', box: { x: 0, y: 0, width: 1, height: 1 }, ...size, cell: cellOf(LOOK.dot, W, size.width, W) } as const
  await writeFile(files.print, await printDots({ ...job, look: LOOK }, () => undefined))
  await writeFile(files.blank, await printDots({ ...job, look: BLANK }, () => undefined))
  const card = (background: string, to: string): Promise<unknown> => sharp({ create: { width: W, height: H, channels: 3, background } }).png().toFile(to)
  await card('#e5281e', files.red)
  await card('#faf4e2', files.cream)
})

afterAll(async () => {
  if (!dir || sheet.length === 0) return
  await sharp({ create: { width: sheet.length * (W + 10), height: H, channels: 3, background: '#808080' } }).composite(sheet).png().toFile(join(dir, 'sheet.png'))
  await writeNote(dir, ['A drawn person printed in dots, in the last frame of an export of each kind: sheet.png.', '', ...rows])
})

const picture = (id: string, path: string, width: number, height: number): MediaAsset => ({
  id, path, name: id, kind: 'image', durationFrames: FRAMES, width, height, fps: null, hasVideo: true, hasAudio: false, size: 1
})

/** The first and the last frame of an export of this print on this ground. */
async function exported(ground: string, print: string, how: (typeof HOW)[number]): Promise<Buffer[]> {
  const base = emptyProject()
  const clip = (id: string, trackId: string, more: Partial<Clip> = {}): Clip => ({
    id, assetId: id, trackId, start: 0, duration: FRAMES, inPoint: 0, volume: 1,
    color: { brightness: 0, contrast: 1, saturation: 1 },
    ...more,
    transform: { x: 0, y: 0, scale: 1, rotation: 0, opacity: 1, ...more.transform }
  })
  const project: Project = {
    ...base,
    settings: { width: W, height: H, fps: FPS, sampleRate: 48000 },
    assets: [picture('ground', ground, W, H), picture('print', print, size.width, size.height)],
    clips: [clip('ground', 'v1'), clip('print', 'v2', { ...how.clip, transform: { x: 0, y: 0, scale: 1, rotation: 0, opacity: 1, ...how.place } })]
  }
  const out = join(dir, `${how.name.replace(/ /g, '-')}.mp4`)
  await run(FFMPEG, buildRenderPlan({ project, outputPath: out, crf: 8, preset: 'veryfast' }).args, { maxBuffer: 32 * 1024 * 1024, windowsHide: true })
  const { stdout } = await run(
    FFMPEG,
    ['-hide_banner', '-loglevel', 'error', '-i', out, '-vf', `select='eq(n,0)+eq(n,${FRAMES - 1})'`, '-vsync', '0', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-'],
    { encoding: 'buffer', maxBuffer: 64 * 1024 * 1024, windowsHide: true }
  )
  const bytes = stdout as unknown as Buffer
  expect(bytes.length).toBe(W * H * 3 * 2)
  return [bytes.subarray(0, W * H * 3), bytes.subarray(W * H * 3)]
}

describe('a printed cut-out in the exported file', () => {
  it.each(HOW)('$name: the ground shows round it, and it has ink and paper', async (how) => {
    const frames = await exported(files.red, files.print, how)
    for (const frame of frames) {
      for (const [x, y] of [[4, 4], [W - 5, 4]]) {
        const at = (y * W + x) * 3
        for (let c = 0; c < 3; c++) expect(Math.abs(frame[at + c] - RED[c])).toBeLessThan(14)
      }
      let [ink, paper] = [0, 0]
      for (let i = 0; i < frame.length; i += 3) {
        const light = (frame[i] + frame[i + 1] + frame[i + 2]) / 3
        if (light < 60) ink++
        if (light > 200) paper++
      }
      // At 40 % the print covers a tenth of the frame.
      expect(Math.min(ink, paper)).toBeGreaterThan(0.01 * W * H)
    }
    sheet.push({ input: await sharp(frames[1], { raw: { width: W, height: H, channels: 3 } }).png().toBuffer(), left: sheet.length * (W + 10), top: 0 })
  })

  it.each(HOW)('$name: no dark line where it ends', async (how) => {
    // A blank print on a ground of its own colour is not to be seen at all: with black under the clear part it had a grey outline.
    for (const whole of await exported(files.cream, files.blank, how)) {
      // Down to where a turned print is cut by its own picture's foot: the edge of any picture turned in an export is a little dark (rotationFilter), a photo's too.
      const frame = whole.subarray(0, (how.place?.rotation ? 760 : H) * W * 3)
      const darkest = frame.reduce((least, v, i) => (i % 3 === 0 ? Math.min(least, v) : least), 255)
      rows.push(`${how.name}: the darkest place of a blank print on its own colour reads ${darkest}`)
      expect(darkest).toBeGreaterThan(235)
    }
  })
})
