import { describe, expect, it } from 'vitest'
import { deserializeProject, serializeProject, type ProjectFile } from '@shared/project'
import { CLIP_KEY_MAX, isClipKey } from '@shared/project/sanitize'
import { emptyProject, splitClip, type Clip, type Project } from '@shared/timeline'
import { GRAPHIC_SPECS, boundaryProject, richProject } from './fixtures/richProject'
import { buildAss } from '@shared/captions/ass'
import { DEFAULT_CAPTION_STYLE, resolveStyle } from '@shared/captions/style'
import { segmentIntoSentences, type Word } from '@shared/transcript'
import { CARD_SHAPES } from '@shared/render/cardShape'

const WORDS: Word[] = [['Our', 0, 400], ['day', 400, 900], ['began.', 900, 1500]].map(([text, startMs, endMs], index) => ({ index, text: text as string, startMs: startMs as number, endMs: endMs as number, confidence: 0.9 }))
const SEGMENTS = segmentIntoSentences(WORDS)

/*
 * The loader as the one door a project comes in by (security review B3, B4,
 * B5; src/shared/project/sanitize.ts), from the side of someone who wrote the
 * file: a string where a number goes, a word where a fixed choice goes, an id
 * that climbs out of a folder, a path that names a share or an address. And
 * from the owner's side: a project this app made comes back exactly as it
 * went in.
 */

const MARK = '0,metadata=mode=print:file=PWNED,rotate=0'

/**
 * A clip cut `times` times, each time the right half cut again, through the
 * real `splitClip` and the store's own id rule for the right half
 * (store.ts splitAt: `${right.id}-${Date.now().toString(36)}`).
 */
function razorChain(id: string, times: number): Clip {
  const base = richProject().clips.find((c) => c.text)!
  let clip: Clip = { ...base, id, start: 0, duration: 4 * (times + 1) }
  for (let i = 0; i < times; i++) {
    const halves = splitClip(clip, clip.start + 2)!
    clip = { ...halves[1], id: `${halves[1].id}-${Date.now().toString(36)}` }
  }
  return clip
}

type Leaf = { path: (string | number)[]; value: unknown }

function leaves(value: unknown, path: (string | number)[] = [], out: Leaf[] = []): Leaf[] {
  if (Array.isArray(value)) value.forEach((v, i) => leaves(v, [...path, i], out))
  else if (typeof value === 'object' && value !== null) for (const [k, v] of Object.entries(value)) leaves(v, [...path, k], out)
  else out.push({ path, value })
  return out
}

function at(root: unknown, path: (string | number)[]): unknown {
  let here: unknown = root
  for (const step of path) {
    if (typeof here !== 'object' || here === null) return undefined
    here = (here as Record<string | number, unknown>)[step]
  }
  return here
}

function setAt(root: unknown, path: (string | number)[], value: unknown): void {
  const parent = at(root, path.slice(0, -1)) as Record<string | number, unknown>
  parent[path[path.length - 1]] = value
}

function fileOf(project: Project): ProjectFile {
  return JSON.parse(JSON.stringify(serializeProject(project, { appVersion: '0.1.0', now: new Date(0) })))
}

/** The project's own leaves; `decisions` (opaque, never read by the export) and the three settings the loader refuses outright are not this test's. */
function projectLeaves(file: ProjectFile, kinds: string[]): Leaf[] {
  return leaves(file.project, ['project']).filter(
    (l) =>
      kinds.includes(typeof l.value) && !(l.path[1] === 'settings' && ['width', 'height', 'fps'].includes(String(l.path[2])))
  )
}

/** The fields whose words are a fixed set (each of these keys holds one in the rich project). */
const CHOICE_KEYS = new Set(['fit', 'kind', 'direction', 'anchor', 'mode', 'ease', 'align', 'position', 'reveal', 'depth', 'template', 'third', 'id', 'planes', 'placement', 'looks', 'part', 'centre', 'way'])

describe('a string where a number goes (B3)', () => {
  it('never comes out of the loader: every number of a project holding everything is a number again, or gone', () => {
    const file = fileOf(richProject())
    const numbers = projectLeaves(file, ['number'])
    expect(numbers.length).toBeGreaterThan(150)
    const survived: string[] = []
    for (const leaf of numbers) {
      const hostile = JSON.parse(JSON.stringify(file))
      setAt(hostile, leaf.path, MARK)
      const opened = deserializeProject(hostile)
      const after = at(opened, leaf.path)
      if (typeof after !== 'number' && after !== undefined && after !== null) survived.push(`${leaf.path.join('.')} = ${JSON.stringify(after)}`)
    }
    expect(survived).toEqual([])
  })

  it('names the two fields the review fed it: the rotation and the sample rate come back as numbers', () => {
    const file = fileOf(richProject())
    file.project.settings.sampleRate = '48000,ametadata=mode=print:file=PWNED' as unknown as number
    file.project.clips[0].transform.rotation = MARK as unknown as number
    const opened = deserializeProject(file).project
    expect(opened.settings.sampleRate).toBe(48000)
    expect(opened.clips[0].transform.rotation).toBe(0)
    expect(JSON.stringify(opened)).not.toContain('PWNED')
  })

  it('a fixed choice holds one of its values, or its default, or goes', () => {
    const file = fileOf(richProject())
    const choices = projectLeaves(file, ['string']).filter((l) => CHOICE_KEYS.has(String(l.path[l.path.length - 1])))
    // Asset, clip, track and proposal ids are names, not choices, and a title's template is a file in the library.
    const real = choices.filter((l) => !(l.path[l.path.length - 1] === 'id' && !l.path.includes('voice')) && !l.path.includes('title'))
    expect(real.length).toBeGreaterThan(20)
    const survived: string[] = []
    for (const leaf of real) {
      const hostile = JSON.parse(JSON.stringify(file))
      setAt(hostile, leaf.path, MARK)
      const after = at(deserializeProject(hostile), leaf.path)
      if (after === MARK) survived.push(leaf.path.join('.'))
    }
    expect(survived).toEqual([])
  })

  it('a yes-or-no holds a yes or a no, or goes', () => {
    const file = fileOf(richProject())
    const flags = projectLeaves(file, ['boolean'])
    expect(flags.length).toBeGreaterThan(20)
    const survived: string[] = []
    for (const leaf of flags) {
      const hostile = JSON.parse(JSON.stringify(file))
      setAt(hostile, leaf.path, MARK)
      const after = at(deserializeProject(hostile), leaf.path)
      if (after === MARK) survived.push(leaf.path.join('.'))
    }
    expect(survived).toEqual([])
  })
})

describe('a clip id that climbs out of a folder (B4)', () => {
  it('is replaced by one of the app’s own shape, and everything that named it follows', () => {
    const file = fileOf(richProject())
    const bad = '../../../../Desktop/notes'
    const replace = (from: string): void => {
      const text = JSON.stringify(file).split(`"${from}"`).join(`"${bad}${from.length}"`)
      Object.assign(file, JSON.parse(text))
    }
    // The footage a moment, a graphic's subject, a proposal and a matte's text all name; and a graphic its sound names.
    replace('clip-footage-1')
    replace('text-mo3x2k-abcde')
    replace('graphic-mo3x2k-abcde')
    const opened = deserializeProject(file).project
    for (const c of opened.clips) expect(isClipKey(c.id), c.id).toBe(true)
    expect(JSON.stringify(opened)).not.toContain('../')
    const byOld = (n: number): string => opened.clips[n].id
    const footage = byOld(0)
    const text = opened.clips.find((c) => c.text)!.id
    const graphic = opened.clips.find((c) => c.graphic)!.id
    expect(opened.clips.find((c) => c.moment?.from)!.moment!.from!.clipId).toBe(footage)
    expect(opened.clips.find((c) => c.graphic)!.graphic!.subject!.clipId).toBe(footage)
    expect(opened.graphicProposals![0].clipId).toBe(footage)
    expect(opened.clips.find((c) => c.matte)!.matte!.clipId).toBe(text)
    expect(opened.clips.find((c) => c.forGraphic)!.forGraphic).toBe(graphic)
    // The same file opens with the same new ids every time.
    expect(deserializeProject(JSON.parse(JSON.stringify(file))).project.clips.map((c) => c.id)).toEqual(opened.clips.map((c) => c.id))
    // The ids that were the app's own are untouched.
    expect(opened.clips.map((c) => c.id)).toContain('auto-props.keyword-0-mo3x2k')
    expect(opened.clips.map((c) => c.id)).toContain('clip-footage-2')
  })

  it('refuses every hostile shape of id and accepts every shape the app mints', () => {
    for (const bad of ['', '..\\x', '../x', 'a/b', 'a\\b', 'x:stream', 'CON', 'nul', 'com1.x', 'a b', 'é', 'x'.repeat(CLIP_KEY_MAX + 1), 42, null]) {
      expect(isClipKey(bad), String(bad).slice(0, 40)).toBe(false)
    }
    for (const good of ['c1', 'clip-mo3x2k-abcde', 'auto-props.keyword-0-mo3x2k', 'front-0f8fad5b-d9cb-469f-a165-70867728950e-mo3x2k', 'graphic-sound-mo3x2k-1a2b3', 'console', razorChain('text-mo3x2k-abcde', 20).id]) {
      expect(isClipKey(good), good).toBe(true)
    }
  })
})

describe('a path that is not a file on this computer (B5)', () => {
  it('marks the file missing — never a crash — and takes off what would be read from a share', () => {
    const file = fileOf(richProject())
    const assets = file.project.assets
    assets[0].path = '\\\\attacker.example\\share\\a.mp4'
    assets[1].source = '//attacker.example/share/bride.heic'
    assets[2].path = 'https://attacker.example/t.m3u8'
    assets[2].size = 0
    assets[3].frames!.pattern = 'file:///etc/%05d.png'
    assets[4].matte = 'concat:/etc/hosts|/etc/hosts'
    assets[0].relativeTo = '../../outside/a.mp4'
    // `offline` is this computer's mark, never the file's: a file that says false is not believed either way.
    ;(assets[5] as { offline?: boolean }).offline = true
    file.project.parallax!['asset-photo'].layers[1].file = '\\\\attacker.example\\share\\plane.png'
    file.project.clips[0].color.lut!.file = '\\\\attacker.example\\share\\look.cube'

    const opened = deserializeProject(file).project
    expect(opened.assets.slice(0, 5).map((a) => a.offline)).toEqual([true, true, true, true, true])
    expect(opened.assets[5].offline).toBeUndefined()
    expect(opened.assets[0].relativeTo).toBeUndefined()
    expect(opened.parallax).toEqual({})
    expect(opened.clips[0].color.lut).toBeUndefined()
    // The rest of the grade stays.
    expect(opened.clips[0].color.temperature).toBe(0.2)
  })

  it('keeps a relative path that stays inside the project’s folder, in either separator', () => {
    const file = fileOf(richProject())
    file.project.assets[0].relativeTo = 'clips\\ceremony.mp4'
    expect(deserializeProject(file).project.assets[0].relativeTo).toBe('clips\\ceremony.mp4')
    // A Mac file whose name holds a colon (Finder shows "Bride 5/30pm.jpg"): still a name in the project's folder.
    for (const good of ['clips/Bride 5:30pm.jpg', 'Bride 5:30pm.jpg']) {
      const kept = fileOf(richProject())
      kept.project.assets[0].relativeTo = good
      expect(deserializeProject(kept).project.assets[0].relativeTo, good).toBe(good)
    }
    for (const bad of ['/abs/a.mp4', '\\abs\\a.mp4', 'C:\\a.mp4', 'C:a.mp4', 'clips/../../a.mp4', 'http://x/a.mp4', 'smb:\\x\\a.mp4']) {
      const hostile = fileOf(richProject())
      hostile.project.assets[0].relativeTo = bad
      expect(deserializeProject(hostile).project.assets[0].relativeTo, bad).toBeUndefined()
    }
  })
})

describe('a title whose template is not a file of the library (B5)', () => {
  it('loses its template, and keeps its picture, when the template names a share, a path from the root or climbs out', () => {
    for (const bad of ['\\\\attacker.example\\s\\t.svg', '//attacker.example/s/t.svg', '../../../Desktop/secret.svg', '/Users/someone/Desktop/secret.svg', 'C:\\Users\\x\\secret.svg', 'https://attacker.example/t.svg', '']) {
      const file = fileOf(richProject())
      const i = file.project.clips.findIndex((c) => c.title)
      file.project.clips[i].title!.template = bad
      const opened = deserializeProject(file).project.clips[i]
      expect(opened.title, bad).toBeUndefined()
      expect(opened.assetId, bad).toBe(file.project.clips[i].assetId)
    }
  })

  it('keeps a library template as it was', () => {
    const file = fileOf(richProject())
    const i = file.project.clips.findIndex((c) => c.title)
    expect(deserializeProject(file).project.clips[i].title).toEqual(file.project.clips[i].title)
  })
})

describe('what a split half says it is a half of', () => {
  it('is kept whole or goes whole, and the file stays', () => {
    const opened = (half: unknown): Project['assets'][number] => {
      const file = fileOf(richProject())
      const vocals = file.project.assets.find((a) => a.half)! as unknown as Record<string, unknown>
      vocals.half = half
      return deserializeProject(file).project.assets.find((a) => a.id === 'asset-vocals')!
    }
    const good = { of: 'asset-video', part: 'music', fromMs: 0 }
    expect(opened(good).half).toEqual(good)
    // What a newer build put beside them is kept, as everywhere.
    expect(opened({ ...good, newer: 1 }).half).toEqual({ ...good, newer: 1 })
    const { of: _of, ...ofNothing } = good
    const bad = ['vocals', null, [], 7, ofNothing, { ...good, of: '' }, { ...good, of: 4 }, { ...good, part: 'drums' }, { ...good, part: undefined }, { ...good, fromMs: '0' }, { ...good, fromMs: -1000 }, { ...good, fromMs: 1e300 }, { of: 'asset-video', part: 'music' }]
    for (const half of bad) {
      const asset = opened(half)
      expect('half' in asset, JSON.stringify(half)).toBe(false)
      expect([asset.name, asset.size, asset.hasAudio]).toEqual(['ceremony (vocals)', 3528044, true])
    }
  })
})

describe('what a printed picture was made from', () => {
  it('is kept whole or goes whole, and the picture stays', () => {
    const opened = (cutout: unknown): Project['assets'][number] => {
      const file = fileOf(richProject())
      const print = file.project.assets.find((a) => a.id === 'asset-print')! as unknown as Record<string, unknown>
      print.cutout = cutout
      return deserializeProject(file).project.assets.find((a) => a.id === 'asset-print')!
    }
    const look = { kind: 'dots', dot: 0.009, ink: '#e5281e', paper: '#14110f' }
    const good = { of: 'asset-photo', cut: 'whole', box: { x: 0, y: 0, width: 1, height: 0.5 }, look }
    expect(opened(good).cutout).toEqual(good)
    expect(opened({ ...good, newer: 1 }).cutout).toEqual({ ...good, newer: 1 })
    // Of a video: which of its frames is held to what one print may be, for it is made again with nobody pressing.
    const run = { at: 2, frames: 90, speed: 2 }
    expect(opened({ ...good, film: { fps: 30, runs: [{ ...run, more: 'x' }] } }).cutout).toEqual({ ...good, film: { fps: 30, runs: [run] } })
    const films = [null, 'x', {}, { fps: 30, runs: [] }, { fps: 0, runs: [run] }, { fps: 30, runs: [{ ...run, frames: 901 }] }, { fps: 30, runs: [{ ...run, at: -1 }] }, { fps: 30, runs: [{ ...run, speed: 0 }] }]
    const bad = [
      ...films.map((film) => ({ ...good, film })),
      'print', null, [], { ...good, of: '' }, { ...good, of: undefined }, { ...good, cut: 'half' }, { ...good, box: undefined },
      { ...good, box: { ...good.box, width: 1.5 } }, { ...good, look: undefined }, { ...good, look: { ...look, kind: 'lines' } },
      { ...good, look: { ...look, dot: 0 } }, { ...good, look: { ...look, dot: '0.009' } }, { ...good, look: { ...look, ink: 'red' } }, { ...good, look: { ...look, ground: 'url(x)' } }
    ]
    for (const cutout of bad) {
      const asset = opened(cutout)
      expect('cutout' in asset, JSON.stringify(cutout)).toBe(false)
      expect([asset.name, asset.size, asset.library]).toEqual(['Bride 5_30pm.heic (printed dots)', 210000, true])
    }
  })
})

describe('a caption face or colour that would rewrite the caption file (B3)', () => {
  const HOSTILE_FAMILY = 'Arial,999\n[Fonts]\nfontname: evil.ttf\n!!!!'
  const HOSTILE_COLOURS = ['#ff,\n[F', '#a{\\b}0', 'white', '#fff', 42]

  it('drops the face and each colour at the loader, and the caption file has one style line per look and no section of its own', () => {
    for (const colour of HOSTILE_COLOURS) {
      const file = fileOf(richProject())
      file.project.captions!.looks = undefined
      file.project.captions!.overrides = { fontFamily: HOSTILE_FAMILY, primaryColor: colour, highlightColor: colour, outlineColor: colour } as never
      const opened = deserializeProject(file).project
      expect(opened.captions!.overrides, String(colour)).toEqual({})
      const style = resolveStyle(opened.captions!.styleId, opened.captions!.overrides)
      const ass = buildAss(SEGMENTS, WORDS, { width: 1080, height: 1920, style })
      expect(ass.split('\n').filter((l) => l.startsWith('Style:')), String(colour)).toHaveLength(1)
      expect(ass, String(colour)).not.toContain('[Fonts]')
      expect(ass).not.toContain('evil')
    }
  })

  it('keeps a face and colours the app writes', () => {
    const file = fileOf(richProject())
    const overrides = { fontFamily: 'Paytone One', primaryColor: '#ff40c0', highlightColor: '#FFD400', outlineColor: '#000000' }
    file.project.captions!.overrides = overrides as never
    expect(deserializeProject(file).project.captions!.overrides).toEqual(overrides)
  })

  it('the caption file’s own lock: a face or colour that never met the loader is not written', () => {
    for (const colour of HOSTILE_COLOURS) {
      const style = { ...DEFAULT_CAPTION_STYLE, fontFamily: HOSTILE_FAMILY, primaryColor: colour, highlightColor: colour, outlineColor: colour } as never
      const ass = buildAss(SEGMENTS, WORDS, { width: 1080, height: 1920, style })
      const lines = ass.split('\n')
      expect(lines.filter((l) => l.startsWith('Style:')), String(colour)).toHaveLength(1)
      // The style line has its 23 fields, the face the style's own.
      const styleLine = lines.find((l) => l.startsWith('Style:'))!
      expect(styleLine.split(','), String(colour)).toHaveLength(23)
      expect(ass, String(colour)).not.toContain('[Fonts]')
      expect(ass).not.toContain('evil')
      // Every colour written is &H and eight hex digits.
      for (const m of ass.matchAll(/&H([^,\\}\s]*)/g)) expect(m[1], String(colour)).toMatch(/^[0-9A-F]{8}&?$/)
    }
  })
})

describe('a colour card’s colours (UI round 1)', () => {
  /** The rich project's own colour card, read with this for its `solid`. */
  const read = (solid: unknown): { solid: Record<string, unknown>; file: ProjectFile } => {
    const file = fileOf(richProject())
    const card = file.project.clips.find((c) => c.solid)!
    ;(card as unknown as { solid: unknown }).solid = solid
    const opened = deserializeProject(file)
    return { solid: opened.project.clips.find((c) => c.id === card.id)!.solid as unknown as Record<string, unknown>, file: opened }
  }
  const FLAT = { color: '#202020', opacity: 0.6, version: 2 }

  it('a good gradient comes back as it was, read and saved and read again, with what a newer build put in it', () => {
    for (const gradient of [
      { to: '#0000ff', angle: 45 },
      { to: '#0000FF', via: '#00ff00', angle: 0 },
      { to: '#0000ff', angle: 90, later: { kind: 'round' } },
      { to: '#0000ff', angle: 90, round: { x: 0.2, y: 0, size: 1.4, centre: 'from', later: 1 } }
    ]) {
      const once = read({ ...FLAT, gradient })
      expect(once.solid).toEqual({ ...FLAT, gradient })
      const again = deserializeProject(JSON.parse(JSON.stringify(serializeProject(once.file.project))))
      expect(again.project.clips.find((c) => c.solid)!.solid).toEqual({ ...FLAT, gradient })
    }
  })

  it('a bad gradient goes, and the card stays, flat', () => {
    const markup = '"/><image href="http://x"/>'
    for (const gradient of ['x', 7, null, [], {}, { angle: 45 }, { to: 7, angle: 45 }, { to: 'url(http://x)', angle: 45 }, { to: markup, angle: 45 }, { to: '#00f', angle: 45 }]) {
      const { solid } = read({ ...FLAT, gradient })
      expect(solid, JSON.stringify(gradient)).toEqual(FLAT)
      expect(Object.keys(solid), JSON.stringify(gradient)).not.toContain('gradient')
    }
    // A middle colour that is not one goes alone; an angle that is none, or more than a turn, becomes one.
    expect(read({ ...FLAT, gradient: { to: '#0000ff', via: markup, angle: '45' } }).solid).toEqual({ ...FLAT, gradient: { to: '#0000ff', angle: 90 } })
    expect(read({ ...FLAT, gradient: { to: '#0000ff', angle: -45 } }).solid).toEqual({ ...FLAT, gradient: { to: '#0000ff', angle: 315 } })
    // A glow that is no object goes, and the mix is straight; one with a bad number keeps its good ones.
    for (const round of ['x', 7, null, [], true]) {
      const { solid } = read({ ...FLAT, gradient: { to: '#0000ff', angle: 45, round } })
      expect(solid, JSON.stringify(round)).toStrictEqual({ ...FLAT, gradient: { to: '#0000ff', angle: 45 } })
    }
    expect(read({ ...FLAT, gradient: { to: '#0000ff', angle: 45, round: { x: markup, y: 9, size: 0.4 } } }).solid).toEqual({
      ...FLAT,
      gradient: { to: '#0000ff', angle: 45, round: { x: 0.5, y: 1, size: 0.4, centre: 'to' } }
    })
  })

  it('a card’s own colour is a colour, or black', () => {
    for (const color of ['#fff', '#2663E9', '#ff000080']) expect(read({ ...FLAT, color }).solid.color).toBe(color)
    for (const color of ['red', '', 7, 'url(#x)', '"/><image href="http://x"/>']) expect(read({ ...FLAT, color }).solid.color, String(color)).toBe('#000000')
  })

  it('a flat card gains nothing', () => {
    expect(Object.keys(read(FLAT).solid).sort()).toEqual(['color', 'opacity', 'version'])
  })

  it('its shape comes back as it was, with what a newer build put in it; a bad number is held, and one that is no shape goes', () => {
    for (const shape of [...Object.values(CARD_SHAPES), { kind: 'burst', points: 12, deep: 0.7, later: 1 }]) {
      const once = read({ ...FLAT, shape })
      expect(once.solid).toEqual({ ...FLAT, shape })
      const again = deserializeProject(JSON.parse(JSON.stringify(serializeProject(once.file.project))))
      expect(again.project.clips.find((c) => c.solid)!.solid).toEqual({ ...FLAT, shape })
    }
    expect(read({ ...FLAT, shape: { kind: 'burst', points: 1e12, deep: '0,metadata=mode=print' } }).solid).toEqual({ ...FLAT, shape: { kind: 'burst', points: 60, deep: 0.82 } })
    // A kind only a newer build knows stays in the file, whole, however often it is opened and saved here.
    const heart = { kind: 'heart', beats: [1, 2], cell: 1e9 }
    const kept = read({ ...FLAT, shape: heart })
    expect(kept.solid).toEqual({ ...FLAT, shape: heart })
    expect(deserializeProject(JSON.parse(JSON.stringify(serializeProject(kept.file.project)))).project.clips.find((c) => c.solid)!.solid).toEqual({ ...FLAT, shape: heart })
    for (const shape of ['circle', 7, null, [], {}, { kind: 7 }, { kind: '../circle' }, { kind: 'heart,metadata=mode=print' }]) {
      const { solid } = read({ ...FLAT, shape })
      expect(Object.keys(solid).sort(), JSON.stringify(shape)).toEqual(['color', 'opacity', 'version'])
    }
  })
})

describe('a text card’s coloured words, its glow and its line spacing', () => {
  const read = (over: Record<string, unknown>): Record<string, unknown> => {
    const file = fileOf(richProject())
    const card = file.project.clips.find((c) => c.text)! as unknown as { text: Record<string, unknown> }
    for (const field of NEW) delete card.text[field]
    Object.assign(card.text, over)
    return deserializeProject(JSON.parse(JSON.stringify(file))).project.clips.find((c) => c.text)!.text as unknown as Record<string, unknown>
  }
  const NEW = ['wordColors', 'glow', 'glowColor', 'leading']

  it('good ones come back as they were, and a card without them gains nothing', () => {
    const good = { wordColors: [{ word: 0, color: '#2f6bff' }, { word: 4, color: '#FF3B30' }], glow: 0, glowColor: '#00ff00', leading: 0.86 }
    expect(read(good)).toMatchObject(good)
    for (const field of NEW) expect(Object.keys(read({}))).not.toContain(field)
  })

  it('what is not a colour, a word or a strength goes, and the card stays', () => {
    const markup = '"/><image href="http://x"/>'
    for (const wordColors of ['x', 7, null, {}, [], [{ word: 1, color: markup }], [{ word: '1', color: '#ff0000' }], [{ word: 1, color: '#f00' }]]) {
      expect(Object.keys(read({ wordColors })), JSON.stringify(wordColors)).not.toContain('wordColors')
    }
    expect(read({ wordColors: [{ word: 3, color: '#ff0000', run: MARK }, MARK, { word: 1, color: '#00ff00' }] }).wordColors).toEqual([{ word: 1, color: '#00ff00' }, { word: 3, color: '#ff0000' }])
    for (const glowColor of ['red', '#fff', markup, 7, null]) expect(Object.keys(read({ glowColor })), String(glowColor)).not.toContain('glowColor')
    for (const glow of ['0.5', MARK, null, [1]]) expect(Object.keys(read({ glow })), String(glow)).not.toContain('glow')
    expect([read({ glow: 40 }).glow, read({ glow: -3 }).glow]).toEqual([1, 0])
    for (const leading of ['1', MARK, null, [1]]) expect(Object.keys(read({ leading })), String(leading)).not.toContain('leading')
    expect([read({ leading: 1e9 }).leading, read({ leading: -3 }).leading]).toEqual([2, 0.6])
  })
})

describe('a table key that would set its prototype', () => {
  it('is never taken: a transcript under `__proto__` is dropped, the others kept', () => {
    const file = fileOf(richProject())
    const text = JSON.stringify(file).replace('"transcripts":{', '"transcripts":{"__proto__":{"assetId":"asset-video","words":"not checked","segments":7},')
    expect(text).toContain('"__proto__":{"assetId"')
    expect(Object.hasOwn(JSON.parse(text).project.transcripts, '__proto__')).toBe(true)
    const opened = deserializeProject(JSON.parse(text)).project
    expect(Object.getPrototypeOf(opened.transcripts)).toBe(Object.prototype)
    expect(Object.hasOwn(opened.transcripts!, '__proto__')).toBe(false)
    expect((opened.transcripts as Record<string, unknown>)['asset-video']).toEqual(file.project.transcripts!['asset-video'])
  })
})

describe('a project this app made (the owner’s side)', () => {
  const same = (project: Project): void => {
    const file = fileOf(project)
    const opened = deserializeProject(JSON.parse(JSON.stringify(file)))
    expect(opened).toEqual(file)
  }

  it('opens exactly as it was saved: a project holding everything', () => {
    same(richProject())
  })

  it('opens exactly as it was saved: an empty one, and one holding each of the 27 drawn graphics', () => {
    same(emptyProject())
    const base = richProject()
    for (const { id, spec } of GRAPHIC_SPECS) {
      same({ ...base, clips: [...base.clips, { ...base.clips[15], id: `graphic-${id}`, graphic: spec }] })
    }
  })

  it('opens exactly as it was saved: a text clip cut twenty times from the left (each cut makes its id longer)', () => {
    const cut = razorChain('text-mo3x2k-abcde', 20)
    expect(cut.id.length).toBeGreaterThan(160)
    const base = richProject()
    same({ ...base, clips: [...base.clips, cut] })
  })

  it('opens exactly as it was saved: the values at the ends of what the app writes', () => {
    same(boundaryProject())
    // One fps and rate at a time, as the settings hold one each.
    for (const fps of [23.976, 29.97, 59.94, 120]) same({ ...boundaryProject(), settings: { ...boundaryProject().settings, fps } })
    for (const sampleRate of [44100, 96000]) same({ ...boundaryProject(), settings: { ...boundaryProject().settings, sampleRate } })
  })

  it('opens exactly as it was saved on the other computer: Windows paths on a Mac, Mac paths on Windows', () => {
    same(richProject('C:\\Users\\u\\Videos\\Wedding'))
    same(richProject('/Users/u/Movies/Wedding'))
  })
})
