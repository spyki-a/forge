import { afterAll, beforeAll, expect, it } from 'vitest'
import { copyFile, mkdir } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import type { Project } from '@shared/timeline'
import { prepareCaptions } from '../../src/main/captions'
import { builtTalk, filmed } from '../fixtures/posters/talk'
import { TALKS } from '../fixtures/talks'
import { FFMPEG, outputDir, run } from './output'

/*
 * THE CAPTIONS OF A TALK, BURNED IN (R93), into tests/output/talk-captions/:
 * main's own .ass of a talk nobody gave, by the bundled libass over a black
 * frame, read back four times a second. Whatever libass makes of the widths a
 * card is one row of letters, inside what a title keeps clear on both sides,
 * and under the chin of a face that fills the frame. The face is Anton, which
 * is in the app's own fonts folder, so CI burns the same letters.
 *
 * Before, on the same talk: up to three rows, the highest over the eyes.
 */
const FPS = 4
/** Hair to chin, as a phone held close shows it. */
const HEAD = { x: 0.1, y: 0.04, width: 0.8, height: 0.72 }
const saved = { fonts: process.env.FORGE_FONTS_DIR, assets: process.env.FORGE_ASSETS_DIR, userData: process.env.FORGE_TEST_USERDATA }
let dir = ''

beforeAll(async () => {
  dir = await outputDir('talk-captions')
  await mkdir(join(dir, 'fonts'), { recursive: true })
  await copyFile(resolve(__dirname, '../../assets/fonts/Anton-Regular.ttf'), join(dir, 'fonts', 'Anton-Regular.ttf'))
  process.env.FORGE_FONTS_DIR = join(dir, 'fonts')
  process.env.FORGE_TEST_USERDATA = join(dir, 'user')
  delete process.env.FORGE_ASSETS_DIR
}, 120_000)

afterAll(() => {
  for (const [key, value] of [['FORGE_FONTS_DIR', saved.fonts], ['FORGE_ASSETS_DIR', saved.assets], ['FORGE_TEST_USERDATA', saved.userData]] as const) {
    if (value === undefined) delete process.env[key]
    else process.env[key] = value
  }
})

/** The rows of letters on each frame, from where to where, and how far they reach to the sides: all of it in shares of the frame. */
async function burned(name: string, p: Project, size: { width: number; height: number }): Promise<{ rows: [number, number][]; left: number; right: number }[]> {
  const { width, height } = size
  const seconds = Math.ceil(Math.max(...p.clips.map((c) => c.start + c.duration)) / p.settings.fps)
  const { subtitlesPath } = (await prepareCaptions(p, size))!
  // Named from the folder it is in: how a path is written into a filter is tested elsewhere.
  await copyFile(subtitlesPath, join(dir, `${name}.ass`))
  const { stdout } = await run(
    FFMPEG,
    ['-hide_banner', '-loglevel', 'error', '-f', 'lavfi', '-i', `color=black:s=${width}x${height}:r=${FPS}:d=${seconds}`, '-vf', `subtitles=${name}.ass:fontsdir=fonts`, '-f', 'rawvideo', '-pix_fmt', 'gray', 'pipe:1'],
    { cwd: dir, encoding: 'buffer', maxBuffer: 256 * 1024 * 1024 }
  )
  const px = stdout as unknown as Buffer
  return Array.from({ length: Math.floor(px.length / (width * height)) }, (_, f) => {
    const rows: [number, number][] = []
    let [left, right, last] = [width, 0, -9]
    for (let y = 0; y < height; y++) {
      const line = px.subarray((f * height + y) * width, (f * height + y + 1) * width)
      const from = line.findIndex((v) => v > 90)
      if (from < 0) continue
      left = Math.min(left, from)
      right = Math.max(right, line.findLastIndex((v) => v > 90) + 1)
      if (y - last <= 2) rows[rows.length - 1][1] = (y + 1) / height
      else rows.push([y / height, (y + 1) / height])
      last = y
    }
    return { rows, left: left / width, right: right / width }
  })
}

it.each([['tall', 270, 480], ['square', 360, 360], ['wide', 480, 270]] as const)('%s: a card is one row on every frame, inside the frame, and under the chin', async (name, width, height) => {
  const talk = builtTalk(filmed('', TALKS.photographer))
  const p: Project = {
    ...talk, settings: { ...talk.settings, width: width * 4, height: height * 4 }, captions: { enabled: true, styleId: 'pop' },
    talk: { ...talk.talk!, lines: talk.talk!.lines.map((l) => (l.gets === 'nothing' ? l : { ...l, heads: [HEAD] })) }
  }
  const frames = await burned(name, p, { width, height })
  const shown = frames.filter((f) => f.rows.length > 0)
  expect(shown.length).toBeGreaterThan(40)
  // A comma under the letters may stand apart from them by a hair: a row of letters is higher than that.
  const letters = shown.map((f) => f.rows.filter(([from, to]) => to - from > 0.03))
  expect(letters.map((rows) => rows.length)).toEqual(shown.map(() => 1))
  for (const { left, right } of shown) {
    expect(left).toBeGreaterThanOrEqual(0.055)
    expect(right).toBeLessThanOrEqual(0.945)
  }
  if (name === 'tall') expect(Math.min(...letters.map(([[from]]) => from))).toBeGreaterThanOrEqual(HEAD.y + HEAD.height)
  expect(Math.max(...letters.map(([[, to]]) => to))).toBeLessThanOrEqual(name === 'tall' ? 0.88 : 0.93)
}, 120_000)
