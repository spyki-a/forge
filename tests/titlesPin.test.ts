import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import sharp from 'sharp'
import { titleEdge } from '@shared/render/titleEdge'

/*
 * Round 5 item 8: a Library title in a 9:16 or 1:1 project was fitted into a
 * band across the MIDDLE (sharp `fit: 'contain'`, centred), so a header was
 * not at the top nor a footer at the bottom. A title placed now carries
 * `pin` and is drawn at the edge its template draws at (`titleEdge`, the
 * thirds rule, read from the template's own picture); without `pin` every
 * title is drawn exactly as before, so a saved project's titles do not move.
 *
 * The library's templates are not in git, so these are synthetic 1920x1080
 * SVGs in a temp FORGE_ASSETS_DIR (the pattern of tests/titlesKey.test.ts),
 * which both CI runners draw. The table over the real templates runs only
 * where the library is.
 */

let root = ''
let titlesDir = ''

const band = (y0: number, y1: number): string =>
  `<svg xmlns="http://www.w3.org/2000/svg" width="1920" height="1080"><rect x="100" y="${y0}" width="1720" height="${y1 - y0}" fill="#ffffff"/><text x="960" y="${y0 + 10}"><tspan>Title</tspan></text></svg>`

const BANDS = { top: band(18, 78), bottom: band(954, 1014), middle: band(436, 648), full: band(0, 1080) } as const

beforeAll(() => {
  root = mkdtempSync(join(tmpdir(), 'forge-pin-'))
  process.env.FORGE_TEST_USERDATA = root
  process.env.FORGE_ASSETS_DIR = join(root, 'library')
  titlesDir = join(root, 'library', 'titles')
  mkdirSync(titlesDir, { recursive: true })
  for (const [name, svg] of Object.entries(BANDS)) writeFileSync(join(titlesDir, `${name}.svg`), svg)
})

afterAll(() => {
  delete process.env.FORGE_TEST_USERDATA
  delete process.env.FORGE_ASSETS_DIR
  rmSync(root, { recursive: true, force: true })
})

async function titles(): Promise<typeof import('../src/main/titles')> {
  return import('../src/main/titles')
}

/** The first and one-past-the-last rows with ink, read back from the PNG. */
async function inkRows(file: string): Promise<{ top: number; bottom: number; width: number; height: number }> {
  const { data, info } = await sharp(file).ensureAlpha().raw().toBuffer({ resolveWithObject: true })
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
  return { top, bottom, width: info.width, height: info.height }
}

let n = 0
async function draw(name: keyof typeof BANDS | string, width: number, height: number, pin?: boolean): Promise<string> {
  const t = await titles()
  return t.renderTitle({ template: `titles/${name}.svg`, texts: [], clipId: `title-pin-${n++}`, width, height, ...(pin === undefined ? {} : { pin }) })
}

/** What renderTitle drew before this round: the template fitted into the frame, centred. */
async function asBefore(name: string, width: number, height: number): Promise<Buffer> {
  // No words given: every slot keeps the template's own copy, so the file is drawn as it stands.
  const svg = readFileSync(join(titlesDir, `${name}.svg`), 'utf8')
  return sharp(Buffer.from(svg), { density: 200 })
    .resize({ width, height, fit: 'contain', background: { r: 0, g: 0, b: 0, alpha: 0 } })
    .png()
    .toBuffer()
}

describe('titleEdge: the thirds rule', () => {
  it('reads a header, a footer and a middle band at the boundaries', () => {
    expect(titleEdge(18, 78, 1080)).toBe('top')
    expect(titleEdge(954, 1014, 1080)).toBe('bottom')
    expect(titleEdge(436, 648, 1080)).toBe('centre')
    expect(titleEdge(0, 1080, 1080)).toBe('centre')
    // The middle of the drawn rows exactly on a third is not past it.
    expect(titleEdge(0, 720, 1080)).toBe('centre')
    expect(titleEdge(0, 719, 1080)).toBe('top')
    expect(titleEdge(360, 1080, 1080)).toBe('centre')
    expect(titleEdge(361, 1080, 1080)).toBe('bottom')
  })

  it('centres a template with nothing drawn, or a nonsense box', () => {
    expect(titleEdge(-1, -1, 270)).toBe('centre')
    expect(titleEdge(10, 10, 270)).toBe('centre')
    expect(titleEdge(10, 20, 0)).toBe('centre')
  })
})

describe('a pinned title in a tall or square frame', () => {
  it('sits at its edge: a header at the top, a footer at the bottom, at the frame’s full width', async () => {
    for (const [width, height] of [[1080, 1920], [1080, 1080]]) {
      // The template's own margin to its edge, at the frame's scale (1920 wide into `width`), and no more.
      const scale = width / 1920
      const head = await inkRows(await draw('top', width, height, true))
      expect(Math.abs(head.top - 18 * scale), `${width}x${height}`).toBeLessThanOrEqual(2)
      const foot = await inkRows(await draw('bottom', width, height, true))
      expect(Math.abs(foot.bottom - (height - (1080 - 1014) * scale)), `${width}x${height}`).toBeLessThanOrEqual(2)
      expect(foot.width).toBe(width)
      expect(foot.height).toBe(height)
    }
  })

  it('keeps a middle band and a full-frame card centred, byte for byte as before', async () => {
    for (const [width, height] of [[1080, 1920], [1080, 1080]]) {
      for (const name of ['middle', 'full']) {
        expect(readFileSync(await draw(name, width, height, true)).equals(await asBefore(name, width, height)), `${name} ${width}x${height}`).toBe(true)
      }
    }
  })

  it('draws every template exactly as before without pin (a title in a saved project), or with a pin that is not true', async () => {
    for (const [width, height] of [[1080, 1920], [1080, 1080], [1920, 1080]]) {
      for (const name of Object.keys(BANDS)) {
        const before = await asBefore(name, width, height)
        expect(readFileSync(await draw(name, width, height)).equals(before), `${name} ${width}x${height}`).toBe(true)
        expect(readFileSync(await draw(name, width, height, false)).equals(before), `${name} ${width}x${height} false`).toBe(true)
      }
    }
    // The header, unpinned in 9:16, is still the band across the middle.
    const head = await inkRows(await draw('top', 1080, 1920))
    expect(head.top).toBeGreaterThan(0.3 * 1920)
  })

  it('changes no byte in a 16:9 frame', async () => {
    for (const name of Object.keys(BANDS)) {
      expect(readFileSync(await draw(name, 1920, 1080, true)).equals(readFileSync(await draw(name, 1920, 1080))), name).toBe(true)
    }
  })

  it('reads the template again when its file changes, by size or by time', async () => {
    const t = await titles()
    const file = join(titlesDir, 'swap.svg')
    writeFileSync(file, BANDS.top)
    expect(await t.templateEdge(file, readFileSync(file, 'utf8'))).toBe('top')
    // Another size.
    writeFileSync(file, BANDS.bottom)
    expect(await t.templateEdge(file, readFileSync(file, 'utf8'))).toBe('bottom')
    expect((await inkRows(await draw('swap', 1080, 1920, true))).bottom).toBeGreaterThan(0.95 * 1920)
    // The same size, another time: a header again, with as many characters.
    const header = band(118, 178)
    expect(header.length).toBe(BANDS.bottom.length)
    writeFileSync(file, header)
    utimesSync(file, new Date(2030, 0, 1), new Date(2030, 0, 1))
    expect(await t.templateEdge(file, readFileSync(file, 'utf8'))).toBe('top')
  })
})

describe('the local library’s templates', () => {
  const here = dirname(fileURLToPath(import.meta.url))
  const library = resolve(here, '..', 'assets', 'titles')
  const present = existsSync(join(library, 'Header_1.svg'))
  if (!present) console.log('titlesPin: the local title library (assets/titles) is not here; the table over its templates is skipped')

  it.skipIf(!present)('sorts the headers and the footers to their edges and leaves the rest centred', async () => {
    const t = await titles()
    const TOP = ['Header_1', 'Header_2', 'Header_3', 'Gold_Top', 'Gray_Box_1', 'Gray_Box_2', 'Ribbon_2', 'TV_Rating', 'Bubbles_1', 'Smoke_1']
    const BOTTOM = ['Footer_1', 'Footer_2', 'Footer_3', 'Gold_Bottom', 'Bar_3', 'Gray_Box_3', 'Gray_Box_4', 'Bubbles_2', 'Flames']
    const got: Record<string, string> = {}
    for (const name of readdirSync(library).filter((f) => f.endsWith('.svg'))) {
      const file = join(library, name)
      got[name.replace('.svg', '')] = await t.templateEdge(file, readFileSync(file, 'utf8'))
    }
    for (const name of TOP) expect(got[name], name).toBe('top')
    for (const name of BOTTOM) expect(got[name], name).toBe('bottom')
    for (const name of ['Standard_1', 'Box', 'Oval_1', 'Solid_Color', 'Sunset', 'Post_it', 'Bar_1']) expect(got[name], name).toBe('centre')
  })
})
