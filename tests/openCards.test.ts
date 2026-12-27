import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, dirname, join } from 'node:path'
import sharp from 'sharp'
import { DEFAULT_TEXT, emptyProject, type CardGradient, type CardShape, type Clip, type MediaAsset, type Project } from '@shared/timeline'
import { CARD_SHAPES } from '@shared/render/cardShape'

/*
 * What the app drew for a project, made here when it opens
 * (src/main/openCards.ts; docs/POLISH.md Round 10, 10.6 to 10.8). The real
 * drawing (sharp) in a folder of the test's own, with every draw written
 * down, and a draw, a rename or the Library's list made to fail or counted
 * where a case asks. The open itself is tests/projectOpenPaths.test.ts.
 */

const at = vi.hoisted(() => ({
  userData: '',
  /** `solid <colour>` or `title <first words>`, in the order drawn. */
  drawn: [] as string[],
  /** A draw that writes its file and then fails. */
  drawFails: false,
  renameFails: false,
  /** Another puts the file there just before the rename. */
  renameLate: false,
  catalogReads: 0
}))

vi.mock('electron', () => ({
  app: { isPackaged: false, getAppPath: () => at.userData, getPath: (name: string) => (name === 'userData' ? at.userData : join(at.userData, name)) }
}))

vi.mock('../src/main/titles', async (importOriginal) => {
  const real = await importOriginal<typeof import('../src/main/titles')>()
  const said = async (line: string, draw: () => Promise<string>): Promise<string> => {
    at.drawn.push(line)
    const file = await draw()
    if (at.drawFails) throw new Error('the disk is full')
    return file
  }
  return {
    ...real,
    renderSolid: (o: Parameters<typeof real.renderSolid>[0]) => said(`solid ${o.color}`, () => real.renderSolid(o)),
    renderTitle: (o: Parameters<typeof real.renderTitle>[0]) => said(`title ${o.texts[0]}`, () => real.renderTitle(o))
  }
})

vi.mock('../src/main/net/fetchFile', async (importOriginal) => {
  const real = await importOriginal<typeof import('../src/main/net/fetchFile')>()
  return {
    ...real,
    renameWithRetry: async (from: string, to: string) => {
      if (at.renameLate) writeFileSync(to, 'put there by another')
      if (at.renameFails) throw new Error('EPERM: held')
      return real.renameWithRetry(from, to)
    }
  }
})

vi.mock('../src/main/assets/scan', async (importOriginal) => {
  const real = await importOriginal<typeof import('../src/main/assets/scan')>()
  return {
    ...real,
    loadCatalog: async () => {
      at.catalogReads++
      return { entries: [] } as unknown as Awaited<ReturnType<typeof real.loadCatalog>>
    }
  }
})

import { PRESENT_CARDS_AT_ONCE, REDRAW_PRESENT_CARDS, drawOwnPictures } from '../src/main/openCards'

const scratch: string[] = []
const SVG =
  '<svg xmlns="http://www.w3.org/2000/svg" width="160" height="90"><rect width="160" height="30" fill="#00f"/>' +
  '<text x="5" y="60" font-size="20" fill="#fff"><tspan>The Title</tspan></text></svg>'
const inApp = (...rest: string[]): string => join(at.userData, ...rest)

beforeEach(() => {
  at.userData = mkdtempSync(join(tmpdir(), 'forge-open-cards-'))
  scratch.push(at.userData)
  at.drawn.length = 0
  at.drawFails = at.renameFails = at.renameLate = false
  at.catalogReads = 0
  mkdirSync(inApp('assets', 'titles'), { recursive: true })
  writeFileSync(inApp('assets', 'titles', 't.svg'), SVG)
})

afterAll(() => {
  for (const d of scratch) rmSync(d, { recursive: true, force: true })
})

const GONE = '/Users/Someone Else/Library/Application Support/3dit'
const asset = (id: string, path: string, more: Partial<MediaAsset> = {}): MediaAsset => ({
  id, path, name: id, kind: 'image', durationFrames: 90, width: 160, height: 90, fps: null, hasVideo: true, hasAudio: false, size: 100, library: true, ...more
})
const clip = (id: string, assetId: string, more: Partial<Clip> = {}): Clip => ({
  id, assetId, trackId: 'v1', start: 0, duration: 30, inPoint: 0, volume: 1,
  transform: { x: 0, y: 0, scale: 1, rotation: 0, opacity: 1 }, color: { brightness: 0, contrast: 1, saturation: 1 }, ...more
})
const solid = (color: string, opacity = 1): Partial<Clip> => ({ solid: { color, opacity, version: 1 } })
const mixed = (color: string, gradient: CardGradient): Partial<Clip> => ({ solid: { color, opacity: 1, version: 1, gradient } })
const title = (words: string, template = 'titles/t.svg', more: { pin?: true } = {}): Partial<Clip> => ({ title: { template, texts: [words], version: 1, ...more } })
const project = (assets: MediaAsset[], clips: Clip[], size = { width: 160, height: 90 }): Project => {
  const base = emptyProject()
  return { ...base, settings: { ...base.settings, ...size }, assets, clips }
}
/** A file the app drew on this computer before, there under titles/. */
const present = (name: string): string => {
  mkdirSync(inApp('titles'), { recursive: true })
  writeFileSync(inApp('titles', name), 'an older picture')
  return inApp('titles', name)
}
const assetOf = (p: Project, clipId: string): MediaAsset => p.assets.find((a) => a.id === p.clips.find((c) => c.id === clipId)!.assetId)!
const kept = (): string[] => (existsSync(inApp('titles', 'kept')) ? readdirSync(inApp('titles', 'kept')) : [])
/** What titles/ holds beside the kept folder: a picture half made would be here. */
const loose = (): string[] => readdirSync(inApp('titles')).filter((n) => n !== 'kept')

describe('two cards over one record (an old project’s split card)', () => {
  it('of different colours: a record each, the record going to the clip it was named after', async () => {
    const out = await drawOwnPictures(
      project([asset('card', `${GONE}/titles/solid-2.png`, { offline: true })], [clip('solid-1', 'card', solid('#ff0000')), clip('solid-2', 'card', solid('#00ff00'))])
    )
    expect(out.assets).toHaveLength(2)
    expect(out.clips[1].assetId).toBe('card')
    expect(out.clips[0].assetId).not.toBe('card')
    expect(assetOf(out, 'solid-1').path).not.toBe(assetOf(out, 'solid-2').path)
    for (const id of ['solid-1', 'solid-2']) {
      expect(assetOf(out, id).offline).toBeUndefined()
      expect(existsSync(assetOf(out, id).path)).toBe(true)
    }
  })

  it('of one colour: one record and one drawing', async () => {
    const out = await drawOwnPictures(
      project([asset('card', `${GONE}/titles/solid-1.png`, { offline: true })], [clip('solid-1', 'card', solid('#ff0000')), clip('solid-2', 'card', solid('#ff0000'))])
    )
    expect(out.assets).toHaveLength(1)
    expect(out.clips.map((c) => c.assetId)).toEqual(['card', 'card'])
    expect(at.drawn).toEqual(['solid #ff0000'])
  })

  it('of one first colour and different second ones: a record and a picture each', async () => {
    const [first, second] = [mixed('#ff0000', { to: '#0000ff', angle: 45 }), mixed('#ff0000', { to: '#00ff00', angle: 45 })]
    const out = await drawOwnPictures(
      project(
        ['s1', 's2', 's3', 's4'].map((id) => asset(id, `${GONE}/titles/${id}.png`, { offline: true })),
        [clip('c1', 's1', first), clip('c2', 's2', second), clip('c3', 's3', solid('#ff0000')), clip('c4', 's4', first)]
      )
    )
    const paths = out.assets.map((a) => a.path)
    expect(new Set(paths).size).toBe(3)
    expect(paths[3]).toBe(paths[0])
    expect(at.drawn).toHaveLength(3)
    for (const path of paths) expect(existsSync(path)).toBe(true)
  })

  it('one of which could not be drawn: the drawn one gets its own, and the record stays as it was', async () => {
    const card = asset('card', `${GONE}/titles/solid-1.png`, { offline: true })
    const out = await drawOwnPictures(project([card], [clip('solid-1', 'card', solid('#ff0000')), clip('title-1', 'card', title('Priya', 'titles/none.svg'))]))
    expect(assetOf(out, 'title-1')).toBe(card)
    expect(assetOf(out, 'solid-1').id).not.toBe('card')
    expect(existsSync(assetOf(out, 'solid-1').path)).toBe(true)
  })

  it('and words over the same record, which the app draws live: the record stays theirs', async () => {
    const card = asset('card', `${GONE}/titles/text-1.png`, { size: 0 })
    const out = await drawOwnPictures(
      project([card], [clip('solid-1', 'card', solid('#ff0000')), clip('text-1', 'card', { text: { ...DEFAULT_TEXT, content: 'hello', version: 1 } })])
    )
    expect(assetOf(out, 'text-1')).toBe(card)
    expect(assetOf(out, 'solid-1').id).not.toBe('card')
  })
})

describe('a card’s picture placed again from Upload (a plain picture over the same record)', () => {
  const clips = [clip('plain', 'card'), clip('title-1', 'card', title('Priya'))]

  it('missing here: both show the drawn picture, so nothing is left to refuse the export', async () => {
    const out = await drawOwnPictures(project([asset('card', `${GONE}/titles/title-1.png`, { offline: true })], clips))
    expect(out.assets).toHaveLength(1)
    expect(out.assets[0].offline).toBeUndefined()
    expect(existsSync(out.assets[0].path)).toBe(true)
  })

  it('here: the plain one keeps the file it shows, and the title gets its own', async () => {
    const card = asset('card', present('title-1.png'))
    const out = await drawOwnPictures(project([card], clips))
    expect(assetOf(out, 'plain')).toBe(card)
    expect(dirname(assetOf(out, 'title-1').path)).toBe(inApp('titles', 'kept'))
    // And stays so: nothing more is added by the next open.
    expect(await drawOwnPictures(out)).toBe(out)
  })
})

describe('the Director’s cards and look layer (size 0, so never marked missing)', () => {
  it('get a file here, and stay size 0', async () => {
    const out = await drawOwnPictures(
      project(
        [
          asset('end', `${GONE}/titles/dir-black-1.png`, { size: 0, library: undefined }),
          asset('look', `${GONE}/titles/dir-look-1.png`, { size: 0, library: undefined, width: 16, height: 16 }),
          asset('empty', '', { size: 0, library: undefined, width: 16, height: 16 })
        ],
        [clip('dir-black-1', 'end', solid('#000000')), clip('dir-look-1', 'look', { adjustment: true }), clip('dir-look-2', 'empty', { adjustment: true })]
      )
    )
    for (const a of out.assets) {
      expect(existsSync(a.path), a.id).toBe(true)
      expect(a.size, a.id).toBe(0)
    }
    expect(out.assets[1].path).toBe(out.assets[2].path)
    expect(out.assets.map((a) => a.width)).toEqual([160, 16, 16])
  })
})

describe('a missing card with a look of the person’s own that is not here', () => {
  const graded = (intensity: number): Partial<Clip> => ({
    color: { brightness: 0, contrast: 1, saturation: 1, lut: { file: '/Users/Someone Else/LUTs/mine.cube', intensity } }
  })
  const lost = (id: string): MediaAsset => asset(id, `${GONE}/titles/${id}.png`, { offline: true })

  it('stays missing: Export says so, where a found one would start and die on the look; turned all the way down, it is drawn', async () => {
    const cards = (intensity: number): Project =>
      project([lost('s'), lost('t')], [clip('solid-1', 's', { ...solid('#ff0000'), ...graded(intensity) }), clip('title-1', 't', { ...title('Priya'), ...graded(intensity) })])
    const p = cards(1)
    expect(await drawOwnPictures(p)).toBe(p)
    expect(at.drawn).toEqual([])
    const off = await drawOwnPictures(cards(0))
    expect(off.assets.map((a) => a.offline)).toEqual([undefined, undefined])
  })

  it('does not hold back a card of the same drawing without the look, and one whose file is here is drawn as before', async () => {
    const out = await drawOwnPictures(
      project(
        [lost('s'), lost('plain'), asset('here', present('here.png'))],
        [clip('solid-1', 's', { ...solid('#ff0000'), ...graded(1) }), clip('solid-2', 'plain', solid('#ff0000')), clip('solid-3', 'here', { ...solid('#00ff00'), ...graded(1) })]
      )
    )
    expect(out.assets.map((a) => a.offline)).toEqual([true, undefined, undefined])
    expect(dirname(out.assets[2].path)).toBe(REDRAW_PRESENT_CARDS ? inApp('titles', 'kept') : inApp('titles'))
  })

  it('on the plain picture placed again from Upload: that one stays missing, and the card gets its own', async () => {
    const card = lost('title-1')
    const out = await drawOwnPictures(project([card], [clip('plain', 'title-1', graded(1)), clip('title-1', 'title-1', title('Priya'))]))
    expect(assetOf(out, 'plain')).toBe(card)
    expect(assetOf(out, 'title-1').offline).toBeUndefined()
  })
})

describe('a project file that gives a photo and a card one clip id', () => {
  it('the photo keeps its own file', async () => {
    const photo = asset('photo', '/Users/x/bride.jpg', { offline: true, library: undefined })
    const card = asset('s', `${GONE}/titles/same.png`, { offline: true })
    const out = await drawOwnPictures(project([photo, card], [clip('same', 'photo'), clip('same', 's', solid('#ff0000'))]))
    expect(out.assets[0]).toBe(photo)
    expect(out.clips.map((c) => c.assetId)).toEqual(['photo', 's'])
    expect(out.assets[1].offline).toBeUndefined()
  })
})

describe('an adjustment layer', () => {
  const look = (file: string, intensity = 1): Partial<Clip> => ({ adjustment: true, color: { brightness: 0, contrast: 1, saturation: 1, lut: { file, intensity } } })
  const lost = (): MediaAsset => asset('adj', `${GONE}/titles/adjust-1.png`, { offline: true, width: 16, height: 16 })

  it('whose own look file is not here stays missing: Export says so, where a found one would start and die on the look', async () => {
    const p = project([lost()], [clip('adjust-1', 'adj', look('/Users/Someone Else/LUTs/mine.cube'))])
    expect(await drawOwnPictures(p)).toBe(p)
    // Turned all the way down, the look is not read.
    const off = await drawOwnPictures(project([lost()], [clip('adjust-1', 'adj', look('/Users/Someone Else/LUTs/mine.cube', 0))]))
    expect(off.assets[0].offline).toBeUndefined()
  })

  it('placed again from Upload follows; a photo that is missing is never given the clear square', async () => {
    const clips = [clip('adjust-1', 'adj', { adjustment: true }), clip('plain', 'adj')]
    expect((await drawOwnPictures(project([lost()], clips))).assets[0].offline).toBeUndefined()
    const photo = project([{ ...lost(), library: undefined }], clips)
    expect(await drawOwnPictures(photo)).toBe(photo)
  })

  it('whose square is here is left alone', async () => {
    const p = project([asset('adj', present('adjust-1.png'))], [clip('adjust-1', 'adj', { adjustment: true })])
    expect(await drawOwnPictures(p)).toBe(p)
    expect(at.drawn).toEqual([])
  })
})

describe('a picture is there whole or not at all', () => {
  const one = (): Project => project([asset('card', `${GONE}/titles/solid-1.png`, { offline: true })], [clip('solid-1', 'card', solid('#ff0000'))])

  for (const [what, set] of [['the draw fails after writing', 'drawFails'], ['the rename fails', 'renameFails']] as const) {
    it(`${what}: the clip stays as it came, nothing is left, and the next open draws it`, async () => {
      at[set] = true
      const p = one()
      expect(await drawOwnPictures(p)).toBe(p)
      expect(kept()).toEqual([])
      expect(loose()).toEqual([])
      at[set] = false
      const out = await drawOwnPictures(p)
      expect(existsSync(out.assets[0].path)).toBe(true)
      expect(loose()).toEqual([])
    })
  }

  it('a rename refused because the picture is there already takes that picture', async () => {
    at.renameFails = at.renameLate = true
    const out = await drawOwnPictures(one())
    expect(out.assets[0].offline).toBeUndefined()
    expect(kept()).toEqual([basename(out.assets[0].path)])
    expect(loose()).toEqual([])
  })

  it('two templates of the same drawing, and two opens at once: one drawing, every clip found', async () => {
    writeFileSync(inApp('assets', 'titles', 'twin.svg'), SVG)
    const p = project(
      [asset('a', `${GONE}/titles/title-1.png`, { offline: true }), asset('b', `${GONE}/titles/title-2.png`, { offline: true })],
      [clip('title-1', 'a', title('Priya')), clip('title-2', 'b', title('Priya', 'titles/twin.svg'))]
    )
    const outs = await Promise.all([drawOwnPictures(p), drawOwnPictures(p)])
    expect(at.drawn).toEqual(['title Priya'])
    for (const out of outs) for (const a of out.assets) expect(existsSync(a.path)).toBe(true)
  })

  it('no clip id can name a kept picture: they are in a folder of their own', async () => {
    const { isClipKey } = await import('@shared/project/sanitize')
    const { titleFile } = await import('../src/main/titles')
    const file = (await drawOwnPictures(one())).assets[0].path
    expect(isClipKey(`kept/${basename(file, '.png')}`)).toBe(false)
    expect(titleFile(basename(file, '.png'), '.png')).not.toBe(file)
  })
})

describe('the name is made from everything that is drawn', () => {
  const pathOf = async (more: Partial<Clip>, size?: { width: number; height: number }): Promise<string> =>
    (await drawOwnPictures(project([asset('card', `${GONE}/titles/x.png`, { offline: true })], [clip('x', 'card', more)], size))).assets[0].path

  it('a colour card: its colour, its opacity and the canvas', async () => {
    const paths = [
      await pathOf(solid('#ff0000')),
      await pathOf(solid('#ff0001')),
      await pathOf(solid('#ff0000', 0.5)),
      await pathOf(solid('#ff0000'), { width: 90, height: 160 })
    ]
    expect(new Set(paths).size).toBe(4)
    expect(await pathOf(solid('#ff0000'))).toBe(paths[0])
  })

  it('a mixed card: its last colour, its middle one and its direction too', async () => {
    const paths = [
      await pathOf(solid('#ff0000')),
      await pathOf(mixed('#ff0000', { to: '#0000ff', angle: 45 })),
      await pathOf(mixed('#ff0000', { to: '#0000fe', angle: 45 })),
      await pathOf(mixed('#ff0000', { to: '#0000ff', via: '#00ff00', angle: 45 })),
      await pathOf(mixed('#ff0000', { to: '#0000ff', angle: 90 }))
    ]
    expect(new Set(paths).size).toBe(5)
    expect(await pathOf(mixed('#ff0000', { to: '#0000ff', angle: 45 }))).toBe(paths[1])
    expect(kept()).toHaveLength(5)
  })

  it('a flat and a straight mixed card are kept under the names they always had', async () => {
    const name = (...inputs: unknown[]): string => `${createHash('sha1').update(JSON.stringify([2, 'solid', ...inputs])).digest('hex')}.png`
    expect(basename(await pathOf(solid('#ff0000')))).toBe(name('#ff0000', 1, 160, 90))
    expect(basename(await pathOf(mixed('#ff0000', { to: '#0000ff', angle: 45 })))).toBe(name('#ff0000', 1, 160, 90, '#0000ff', null, 45))
  })

  it('a glow: where it is, how far it reaches and which end is in the middle, and not the straight mix’s picture', async () => {
    const round = { x: 0.5, y: 0.5, size: 0.8, centre: 'to' } as const
    const glow = (more: object = {}): Partial<Clip> => mixed('#ff0000', { to: '#0000ff', angle: 45, round: { ...round, ...more } })
    const paths = [await pathOf(mixed('#ff0000', { to: '#0000ff', angle: 45 }))]
    for (const more of [{}, { x: 0.4 }, { y: 0.4 }, { size: 0.7 }, { centre: 'from' }]) paths.push(await pathOf(glow(more)))
    expect(new Set(paths).size).toBe(6)
    expect(await pathOf(glow())).toBe(paths[1])
    // Two on one record, each with a glow of its own, are each given their own picture.
    const out = await drawOwnPictures(
      project([asset('card', `${GONE}/titles/solid-1.png`, { offline: true })], [clip('solid-1', 'card', glow()), clip('solid-2', 'card', glow({ x: 0.4 }))])
    )
    expect([assetOf(out, 'solid-1').path, assetOf(out, 'solid-2').path]).toEqual([paths[1], paths[2]])
  })

  it('a shape: a red ground and a red circle, saved and opened, still have two pictures, each its own', async () => {
    const red = (shape?: CardShape): Partial<Clip> => ({ solid: { color: '#e5281e', opacity: 1, version: 1, ...(shape ? { shape } : {}) } })
    const looks = [undefined, CARD_SHAPES.circle, CARD_SHAPES.burst, CARD_SHAPES.brush, { ...CARD_SHAPES.brush, seed: 11 }]
    const out = await drawOwnPictures(
      project(
        looks.map((_, i) => asset(`a${i}`, `${GONE}/titles/solid-${i}.png`, { offline: true })),
        // Both ways round: the pictures of a group are the first clip's.
        [...looks.map((shape, i) => clip(`solid-${i}`, `a${i}`, red(shape)))].reverse()
      )
    )
    const paths = looks.map((_, i) => assetOf(out, `solid-${i}`).path)
    expect(new Set(paths).size).toBe(looks.length)
    expect(at.drawn).toHaveLength(looks.length)
    // The ground is red to its corner; the circle is clear there, red in the middle, and the canvas's size like every card.
    const corner = async (path: string): Promise<number[]> => {
      const { data, info } = await sharp(path).ensureAlpha().raw().toBuffer({ resolveWithObject: true })
      expect([info.width, info.height]).toEqual([160, 90])
      return [data[3], data[(45 * 160 + 80) * 4 + 3]]
    }
    expect(await corner(paths[0])).toEqual([255, 255])
    expect(await corner(paths[1])).toEqual([0, 255])
    // The ground's name is the one it had before there were shapes.
    expect(basename(paths[0])).toBe(`${createHash('sha1').update(JSON.stringify([2, 'solid', '#e5281e', 1, 160, 90])).digest('hex')}.png`)
  })

  it('a colour card kept before its picture was the canvas’s own size (drawing 1) is drawn again', async () => {
    const old = createHash('sha1').update(JSON.stringify([1, 'solid', '#ff0000', 1, 160, 90])).digest('hex')
    mkdirSync(inApp('titles', 'kept'), { recursive: true })
    writeFileSync(inApp('titles', 'kept', `${old}.png`), 'drawn a third too large')
    const { width, height } = await sharp(await pathOf(solid('#ff0000'))).metadata()
    expect([width, height]).toEqual([160, 90])
    expect(at.drawn).toEqual(['solid #ff0000'])
  })

  it('and is drawn with them: the kept picture ends on its last colour', async () => {
    const { data, info } = await sharp(await pathOf(mixed('#ff0000', { to: '#0000ff', angle: 45 }))).ensureAlpha().raw().toBuffer({ resolveWithObject: true })
    expect([info.width, info.height]).toEqual([160, 90])
    expect([...data.subarray(0, 3)].map((v) => Math.round(v / 10))).toEqual([25, 0, 0])
    expect([...data.subarray(-4, -1)].map((v) => Math.round(v / 10))).toEqual([0, 0, 25])
  })

  it('a title: its words, its edge, the canvas and the template’s own drawing', async () => {
    const paths = [
      await pathOf(title('Priya')),
      await pathOf(title('Anna')),
      await pathOf(title('Priya', 'titles/t.svg', { pin: true })),
      await pathOf(title('Priya'), { width: 90, height: 160 })
    ]
    writeFileSync(inApp('assets', 'titles', 't.svg'), SVG.replace('#00f', '#0f0'))
    paths.push(await pathOf(title('Priya')))
    expect(new Set(paths).size).toBe(5)
  })
})

describe('what is drawn at all', () => {
  it('nothing on a canvas past the bound: the project opens, and its cards stay as they came', async () => {
    const p = project(
      [asset('s', `${GONE}/titles/solid-1.png`, { offline: true }), asset('t', `${GONE}/titles/title-1.png`, { offline: true })],
      [clip('solid-1', 's', solid('#ff0000')), clip('title-1', 't', title('Priya'))],
      { width: 1_000_000, height: 1_000_000 }
    )
    expect(await drawOwnPictures(p)).toBe(p)
    expect(at.drawn).toEqual([])
  })

  it('nothing for a project with no cards, which comes back as the very object', async () => {
    const p = project([asset('photo', '/Users/x/bride.jpg', { offline: true, library: undefined })], [clip('c1', 'photo')])
    expect(await drawOwnPictures(p)).toBe(p)
    expect(existsSync(inApp('titles'))).toBe(false)
    expect(at.catalogReads).toBe(0)
  })

  it('a project that is not one does not stop the open', async () => {
    const broken = { settings: {}, assets: [null], clips: [null] } as unknown as Project
    expect(await drawOwnPictures(broken)).toBe(broken)
  })

  it('at most so many different cards whose file is there; every missing one; and the rest at the next open', async () => {
    const file = present('solid.png')
    const colour = (i: number): string => `#${i.toString(16).padStart(6, '0')}`
    const many = PRESENT_CARDS_AT_ONCE + 5
    const assets = Array.from({ length: many }, (_, i) => asset(`a${i}`, file))
    const clips = assets.map((a, i) => clip(`c${i}`, a.id, solid(colour(i))))
    assets.push(asset('gone', `${GONE}/titles/last.png`, { offline: true }))
    clips.push(clip('last', 'gone', solid('#ffffff')))
    const small = { width: 16, height: 16 }
    const out = await drawOwnPictures(project(assets, clips, small))
    expect(at.drawn).toHaveLength(PRESENT_CARDS_AT_ONCE + 1)
    expect(assetOf(out, 'last').offline).toBeUndefined()
    expect(out.assets.filter((a) => a.path === file)).toHaveLength(5)
    const next = await drawOwnPictures(out)
    expect(at.drawn).toHaveLength(many + 1)
    expect(next.assets.filter((a) => a.path === file)).toEqual([])
  }, 60_000)

  it('writes over nothing: the picture named after the clip is byte for byte what it was', async () => {
    const file = present('title-1.png')
    const [bytes, when] = [readFileSync(file), statSync(file).mtimeMs]
    const out = await drawOwnPictures(project([asset('t', file)], [clip('title-1', 't', title('Priya'))]))
    expect(out.assets[0].path).not.toBe(file)
    expect(readFileSync(file).equals(bytes)).toBe(true)
    expect(statSync(file).mtimeMs).toBe(when)
  })
})

describe('an emoji’s missing picture: the Library is asked only for a name the app gives one', () => {
  const HEX = '0123456789abcdef.png'
  const asks = async (a: MediaAsset): Promise<number> => {
    at.catalogReads = 0
    const p = project([a], [clip('c1', a.id)])
    expect(await drawOwnPictures(p)).toBe(p)
    return at.catalogReads
  }

  it('is asked for that name, in either system’s shape', async () => {
    expect(await asks(asset('e', `${GONE}/raster/${HEX}`, { offline: true }))).toBe(1)
    expect(await asks(asset('e', `C:\\Users\\x\\AppData\\Roaming\\3dit\\raster\\${HEX}`, { offline: true }))).toBe(1)
  })

  it('is not asked for any other', async () => {
    const others: MediaAsset[] = [
      asset('e', `${GONE}/raster/bride.png`, { offline: true }),
      asset('e', `${GONE}/raster/0123456789abcdef0.png`, { offline: true }),
      asset('e', `${GONE}/titles/${HEX}`, { offline: true }),
      asset('e', `\\\\host\\s\\raster\\${HEX}`, { offline: true }),
      asset('e', `${GONE}/raster/${HEX}`, { offline: true, source: '/Users/x/a.heic' }),
      asset('e', `${GONE}/raster/${HEX}`, { offline: true, kind: 'video' }),
      asset('e', `${GONE}/raster/${HEX}`)
    ]
    for (const a of others) expect(await asks(a), `${a.path} ${a.kind} ${a.source} ${a.offline}`).toBe(0)
  })
})
