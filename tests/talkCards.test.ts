import { readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { buildTimelineCaptions, captionsTold, captionTrack } from '@shared/captions/timeline'
import type { FontMeasure } from '@shared/captions/cards'
import { underTheChin } from '@shared/captions/chin'
import { advanceReader } from '@shared/captions/fontMetrics'
import { captionFrameAt } from '@shared/captions/placement'
import { captionClips, LEAST_SECONDS, wordsShown } from '@shared/captions/quiet'
import { CAPTION_STYLES, resolveStyle, type CaptionStyle, type StyleOverrides } from '@shared/captions/style'
import { buildCaptionLayers, captionWords } from '@shared/graphics/fromTimeline'
import type { CaptionLayer } from '@shared/graphics/spec'
import { sanitizeProject } from '@shared/project/sanitize'
import { withHeads } from '@shared/posters/talkFill'
import { hearLines } from '@shared/posters/talk'
import { drawTextOnto } from '@shared/render/textPaint'
import { textInkReach, textStyleById, TEXT_STYLES } from '@shared/render/textStyle'
import { clipEnd, clipsOnTrack, splitClip, type Clip, type Project } from '@shared/timeline'
import { segmentIntoSentences, type Transcript } from '@shared/transcript'
import { recordingCanvas } from './fixtures/recordingCanvas'
import { builtTalk, cutAt, filmed, heard, SAID } from './fixtures/posters/talk'
import { TALKS } from './fixtures/talks'

/*
 * The captions of a talk My video has heard (R93): cards of one row, divided
 * once for the window, the drawn export and the burned-in one, and under the
 * chin of whoever talks. Every talk here is made up, and the Hindi and Telugu
 * are letters in a row and no sentences.
 */

/** Each face of the app's own, by its file. Any other is not known, as on a computer without the library. */
const own = (file: string): ((text: string) => number | null) => advanceReader(new Uint8Array(readFileSync(join(resolve(__dirname, '../assets/fonts'), file))))
const FACES: Record<string, (text: string) => number | null> = { Anton: own('Anton-Regular.ttf'), 'Noto Sans Devanagari': own('NotoSansDevanagari-Regular.ttf'), 'Noto Sans Telugu': own('NotoSansTelugu-Regular.ttf') }
const measure: FontMeasure = (family) => FACES[family]

const SHAPES = { tall: { width: 1080, height: 1920 }, square: { width: 1080, height: 1080 }, wide: { width: 1920, height: 1080 } }
const styled = (p: Project, styleId: string, overrides: StyleOverrides = {}): Project => ({ ...p, captions: { ...p.captions, enabled: true, styleId, overrides: overrides as Record<string, unknown> } })
const styleOf = (p: Project): CaptionStyle => resolveStyle(p.captions.styleId, p.captions.overrides as StyleOverrides)
const inShape = (p: Project, shape: keyof typeof SHAPES): Project => ({ ...p, settings: { ...p.settings, ...SHAPES[shape] } })

/** The talk as one line from its first word to its last. */
const asOne = (p: Project): Project => ({ ...p, talk: { look: photographer.talk!.look, lines: [{ id: 'one', said: { asset: 'film', from: 0, to: 600_000 }, gets: 'nothing' }] } })

interface Card { words: string[]; from: number; to: number }
function cardsOf(p: Project, by: FontMeasure | undefined = measure): Card[] {
  const { project, oneRow } = captionsTold(p, styleOf(p), by)
  expect(oneRow).toBe(true)
  const frame = (ms: number): number => Math.round((ms * p.settings.fps) / 1000)
  return Object.values(project.transcripts)[0].segments.map((s) => ({ words: s.text.split(' '), from: frame(s.startMs), to: frame(s.endMs) }))
}
/** A row in this look as wide as it can get: the spoken word at its size and the outline round the letters, as a share of the frame. */
function rowOf(p: Project, words: readonly string[]): number {
  const style = styleOf(p)
  const paint = textStyleById(style.textStyleId)?.base
  const px = (style.fontSize / 1080) * p.settings.height * (paint?.sizeScale ?? 1)
  const face = FACES[style.fontFamily]
  const cased = words.map((w) => (style.uppercase || paint?.uppercase ? w.toUpperCase() : w))
  const ems = face(cased.join(' '))! + (paint?.tracking ?? 0) * cased.join(' ').length + (style.highlightScale - 1) * Math.max(...cased.map((w) => face(w)!))
  const round = style.textStyleId ? textInkReach(style.textStyleId, px).user : { left: (style.outlineWidth / 1080) * p.settings.height, right: (style.outlineWidth / 1080) * p.settings.height }
  return (ems * px + round.left + round.right) / p.settings.width
}

/** The words the captions have, where they are heard. */
function wordsCaptioned(p: Project): { text: string; at: number }[] {
  const { fps } = p.settings
  return captionClips(p, captionTrack(p)!.id).flatMap((c) => (p.transcripts[c.assetId]?.words ?? []).flatMap((w) => {
    const at = captionFrameAt(c, (w.startMs + w.endMs) / 2, fps)
    return at !== null && at > c.start && at < clipEnd(c) ? [{ text: w.text, at }] : []
  }))
}

const talks = Object.entries(TALKS).map(([name, text]) => ({ name, p: builtTalk(filmed('', text)) }))
const photographer = talks.find((t) => t.name === 'photographer')!.p

/** Three looks that ship in the app's own faces or fall back to a guess, one of the text library, and a size of the person's own. */
const LOOKS: [string, string, StyleOverrides][] = [
  ['Pop', 'pop', {}],
  ['Kinetic', 'kinetic', {}],
  ['Pop, larger', 'pop', { fontSize: 120 }],
  ['Pop, five words', 'pop', { wordsPerLine: 5, fontSize: 60 }],
  ...TEXT_STYLES.filter((s) => ['clean', 'cinematic', 'sticker-3d', 'highlight-bar'].includes(s.id)).map((s): [string, string, StyleOverrides] => [s.name, 'pop', { textStyleId: s.id }])
]

describe('the captions of a talk are cards of one row', () => {
  for (const shape of ['tall', 'square', 'wide'] as const) {
    it.each(LOOKS)(`${shape}, %s: what does not fit goes on the next card, and no word is lost`, (_, styleId, overrides) => {
      for (const { name, p: talk } of talks) {
        const p = inShape(styled(talk, styleId, overrides), shape)
        const cards = cardsOf(p)
        const { wordsPerLine } = styleOf(p)
        expect(cards.flatMap((c) => c.words), name).toEqual(wordsCaptioned(p).map((w) => w.text))
        for (const { words } of cards) {
          expect(words.length).toBeLessThanOrEqual(wordsPerLine)
          // What a title keeps clear on both sides stays clear, with a hair of room, but beside one word that is too wide by itself.
          if (words.length > 1) expect(rowOf(p, words), `${name}: ${words.join(' ')}`).toBeLessThanOrEqual((1 - 2 * 0.06) * 0.99)
        }
        // And no more of them than have to be: two that stand beside each other in one sentence would not fit together, or are a card's fill.
        expect(cards.some((c) => c.words.length > 1), name).toBe(true)
      }
    })
  }

  it('a card ends where a line of the talk ends, and where a sentence does', () => {
    for (const { name, p } of talks) {
      const q = styled(p, 'pop')
      const { lines, words } = hearLines(q, q.talk!.lines, () => 'none')
      const line = words.map((_, w) => lines.findIndex((l) => w >= l.from && w <= l.to))
      const at = wordsCaptioned(q).map((w) => words.findIndex((h) => w.at >= h.at && w.at < h.to))
      let n = 0
      for (const card of cardsOf(q)) {
        const mine = at.slice(n, (n += card.words.length)).filter((i) => i >= 0)
        expect(new Set(mine.map((i) => line[i])).size, `${name}: ${card.words.join(' ')}`).toBe(1)
        for (const w of card.words.slice(0, -1)) expect(w, name).not.toMatch(/[.?!]$/)
      }
    }
  })

  it('and where a sentence ends inside a line, which a person made one of', () => {
    const p = styled(asOne(filmed('', TALKS.gym)), 'pop')
    const cards = cardsOf(p)
    expect(cards.length).toBeGreaterThan(20)
    for (const { words } of cards) for (const w of words.slice(0, -1)) expect(w, words.join(' ')).not.toMatch(/[.?!]$/)
  })

  it('with looks in turn it fits in every one of them, for which one a card gets goes by how many there are', () => {
    const p = { ...styled(photographer, 'pop'), captions: { enabled: true, styleId: 'pop', looks: 'smart3' as const } }
    // The second and the third face half as wide again as the first.
    const by: FontMeasure = (family) => (text) => FACES.Anton(text)! * (family === 'Anton' ? 1 : 1.5)
    const [plain, wider] = [cardsOf(styled(photographer, 'pop'), by), cardsOf(p, by)]
    expect(wider.length).toBeGreaterThan(plain.length)
    expect(wider.flatMap((c) => c.words)).toEqual(plain.flatMap((c) => c.words))
  })

  it('each comes with its words, and none flashes', () => {
    for (const { name, p } of talks) for (const fps of [24, 30, 60]) {
      const q = styled(fps === 30 ? p : builtTalk(filmed('', TALKS[name], {}, fps)), 'pop')
      const cards = cardsOf(q)
      const heardAt = wordsCaptioned(q)
      let n = 0
      cards.forEach((card, i) => {
        const [first] = heardAt.slice(n, (n += card.words.length))
        if (i > 0) expect(card.from, name).toBeGreaterThanOrEqual(cards[i - 1].to)
        expect(card.to - card.from, `${name} at ${fps}: ${card.words.join(' ')} at ${card.from}`).toBeGreaterThanOrEqual(LEAST_SECONDS * fps - 1e-9)
        expect(Math.abs(card.from - first.at), `${name} at ${fps}: ${card.words.join(' ')}`).toBeLessThanOrEqual(0.6 * fps)
      })
    }
  })

  it('and where a row of them is said faster than it can be read, each has its share', () => {
    const quick = filmed('', SAID.replace(/[.,]/g, ''))
    const words = quick.transcripts.film.words.map((w, i) => ({ ...w, text: `photographers${i}`, startMs: 300 + i * 120, endMs: 410 + i * 120 }))
    const film: Transcript = { ...quick.transcripts.film, words, segments: segmentIntoSentences(words) }
    const p = styled(asOne({ ...quick, transcripts: { film } }), 'pop')
    const cards = cardsOf(p)
    expect(cards).toHaveLength(words.length)
    const each = cards.map((c) => c.to - c.from)
    expect(Math.min(...each)).toBeGreaterThanOrEqual(3)
  })
})

describe('the window, the drawn export and the burned-in one', () => {
  // That they show the same card with the same word lit on every frame: tests/renderer/talkCardRoutes.test.ts.
  it('are all told that a card is one row, and none breaks it whatever it measures', () => {
    const p = styled(photographer, 'pop')
    const ass = buildTimelineCaptions(p, styleOf(p), SHAPES.tall, null, undefined, measure)!
    const lines = ass.split('\n').filter((l) => l.startsWith('Dialogue'))
    expect(lines.length).toBeGreaterThan(30)
    for (const l of lines) {
      expect(l).toContain('\\q2')
      expect(l).not.toContain('\\N')
    }
    // Nor with no measure at all, as for a face that nobody could read.
    const blind = buildTimelineCaptions(p, styleOf(p), SHAPES.tall)!.split('\n').filter((l) => l.startsWith('Dialogue'))
    for (const l of blind) expect(l).toContain('\\q2')
    // A canvas on which every letter is far wider than in the file: smaller, and one row still.
    const layers = buildCaptionLayers(p, { ...SHAPES.tall, fontMeasure: measure })!.layers as CaptionLayer[]
    for (const { spec } of layers) {
      const { ctx, drawn } = recordingCanvas()
      drawTextOnto(ctx, spec, 1080, 1920)
      expect(new Set(drawn.filter((d) => d.op === 'fillText').map((d) => d.y)).size, spec.content).toBe(1)
    }
  })

  it('make one word that is too wide by itself smaller, spoken or not, and no other', () => {
    const film = heard('film', 'So we met. Internationalisierungskommission. And we went home. It was late. I had a cold tea there.')
    const base = filmed()
    const p = styled(asOne({ ...base, transcripts: { film } }), 'pop')
    const lines = buildTimelineCaptions(p, styleOf(p), SHAPES.tall, null, undefined, measure)!.split('\n').filter((l) => l.startsWith('Dialogue'))
    const scales = (l: string): number[] => [...l.matchAll(/\\fscx(\d+)/g)].map((m) => Number(m[1]))
    const [long] = lines.filter((l) => /INTERNATIONAL/i.test(l))
    expect(scales(long)[0]).toBeLessThan(100)
    // At its size when it is spoken it is inside what the title keeps clear.
    expect((scales(long)[0] / 100) * FACES.Anton('INTERNATIONALISIERUNGSKOMMISSION.')! * (84 / 1080) * 1920).toBeLessThanOrEqual(0.89 * 1080)
    for (const l of lines) if (l !== long && !/INTERNATIONAL/i.test(l)) expect(Math.min(...scales(l))).toBeGreaterThanOrEqual(100)
    const spec = (buildCaptionLayers(p, { ...SHAPES.tall, fontMeasure: measure })!.layers as CaptionLayer[]).find((l) => /international/i.test(l.spec.content))!.spec
    const sizes = [undefined, { word: 0, scale: 1.18, color: '#FFD400' }].map((highlight) => {
      const { ctx, drawn } = recordingCanvas()
      drawTextOnto(ctx, { ...spec, highlight }, 1080, 1920)
      return Number(/([\d.]+)px/.exec(drawn.find((d) => d.op === 'fillText')!.font)![1])
    })
    expect(sizes[1] / sizes[0]).toBeCloseTo(1.18, 1)
    expect(sizes[1] * 0.6 * spec.content.length).toBeLessThanOrEqual(0.88 * 1080 + 1)
  })
})

describe('letters that join, and letters nobody has measured', () => {
  /** No sentences: letters of the two scripts in a row. */
  const HINDI = ['कखगघ', 'चछजझ', 'टठडढण', 'तथदधन', 'पफबभम', 'यरलव', 'शषसह', 'कखग', 'गघ', 'चछ'].join(' ')
  const TELUGU = ['కఖగఘ', 'చఛజఝ', 'టఠడఢణ', 'తథదధన', 'పఫబభమ', 'యరలవ', 'శషసహ', 'కఖగ', 'గఘ', 'చఛ'].join(' ')
  it.each([['Hindi', HINDI], ['Telugu', TELUGU]])('%s has cards of one row too', (_, letters) => {
    const film = heard('film', `${letters}. ${letters}.`)
    const base = filmed('', `${letters}. ${letters}.`)
    const p = styled(asOne({ ...base, transcripts: { film } }), 'pop')
    // The canvas measures them on the page. In a test the file does, letter by letter, which is wider and never narrower.
    const by: FontMeasure = () => (text) => FACES['Noto Sans Devanagari'](text) ?? FACES['Noto Sans Telugu'](text)
    for (const m of [by, undefined]) {
      const cards = cardsOf(p, m)
      expect(cards.flatMap((c) => c.words)).toEqual(film.words.map((w) => w.text))
      expect(cards.some((c) => c.words.length > 1)).toBe(true)
      expect(cards.length).toBeGreaterThan(5)
      for (const { words } of cards) if (words.length > 1) expect((by('', true)!(words.join(' '))! * 84) / 1080 * 1920).toBeLessThanOrEqual(0.88 * 1080)
    }
  })
  it('a face that is not here is held to be wider and not narrower than it mostly is', () => {
    const p = styled(photographer, 'clean')
    for (const { words } of cardsOf(p)) expect(words.length).toBeLessThanOrEqual(6)
    // With nothing known of Anton, no card gets more on it than its file says fits, but for a hair.
    const pop = styled(photographer, 'pop')
    for (const { words } of cardsOf(pop, undefined)) if (words.length > 1) expect(rowOf(pop, words)).toBeLessThanOrEqual(0.93)
  })
})

describe('what is not a talk, and what a person chose', () => {
  it('without My video every route gets the project itself', () => {
    const { talk: _, ...without } = styled(filmed('', TALKS.photographer), 'pop')
    const p = without as Project
    expect(captionsTold(p, styleOf(p), measure)).toEqual({ project: p, oneRow: false })
    expect(captionsTold(p, styleOf(p), measure).project).toBe(p)
    const style = styleOf(p)
    expect(underTheChin(p, style)).toBe(style)
    expect(buildCaptionLayers(p, SHAPES.tall)!.layers.every((l) => !('oneRow' in (l as CaptionLayer).spec))).toBe(true)
  })
  it('and of captions read from another video than the talk’s', () => {
    const p = styled(photographer, 'pop')
    const other = { ...p, assets: [...p.assets, { ...p.assets.find((a) => a.id === 'film')!, id: 'other' }], transcripts: { ...p.transcripts, other: { ...p.transcripts.film, assetId: 'other' } }, clips: p.clips.map((c) => (c.id === 'talk' ? { ...c, assetId: 'other' } : c)) }
    expect(captionsTold(other, styleOf(other), measure).project).toBe(other)
  })
  it('a list of a talk that holds no line changes nothing', () => {
    const p = styled(filmed('', TALKS.photographer), 'pop')
    const q = { ...p, talk: { look: photographer.talk!.look, lines: [] } }
    expect(captionsTold(q, styleOf(q), measure).project).toBe(q)
  })
  it('the same answer while nothing changed, and another one for another word, look or shape', () => {
    const p = styled(photographer, 'pop')
    const first = captionsTold(p, styleOf(p), measure)
    expect(captionsTold({ ...p }, styleOf(p), measure)).toBe(first)
    expect(captionsTold(p, { ...styleOf(p), fontSize: 100 }, measure)).not.toBe(first)
    expect(captionsTold(inShape(p, 'wide'), styleOf(p), measure)).not.toBe(first)
    // Nor by the widths there were before the face came.
    expect(cardsOf(p, () => (text) => text.length)).not.toEqual(cardsOf(p))
  })
  it('a split without a gap moves no card, in the middle of a word neither, and over a gap none stands', () => {
    const p = styled(asOne(filmed('', TALKS.photographer)), 'pop')
    const longest = p.transcripts.film.words.reduce((a, b) => (b.endMs - b.startMs > a.endMs - a.startMs ? b : a))
    expect(longest.endMs - longest.startMs).toBeGreaterThan(400)
    const middle = Math.round((((longest.startMs + longest.endMs) / 2) * 30) / 1000)
    expect(cardsOf(cutAt(p, [middle]))).toEqual(cardsOf(p))
    for (const by of [3, 10, 15]) {
      const holed = { ...p, clips: cutAt(p, [middle]).clips.map((c) => (c.start === middle ? { ...c, start: c.start + by } : c)) }
      for (const c of cardsOf(holed)) expect(c.to <= middle || c.from >= middle + by, `${c.words.join(' ')} ${c.from}-${c.to} over ${middle}`).toBe(true)
    }
    const cards = cardsOf(p)
    const long = cards.find((c) => c.words.length > 2)!
    expect(cardsOf(cutAt(p, [Math.round((long.from + long.to) / 2)]))).toEqual(cards)
    const at = Math.round((long.from + long.to) / 2)
    const apart: Project = { ...p, clips: p.clips.flatMap((c): Clip[] => (c.id !== 'talk' ? [c] : splitClip(c, at)!.map((half, i) => (i === 0 ? half : { ...half, id: 'later', start: half.start + 9000 })))) }
    expect(cardsOf(apart).some((c) => c.words.join(' ') === long.words.join(' '))).toBe(false)
  })
})

describe('under the chin of whoever talks', () => {
  /** Hair to chin, filling the frame as a phone held close does. */
  const CLOSE = { x: 0.1, y: 0.04, width: 0.8, height: 0.72 }
  const seen = (p: Project, head = CLOSE): Project => ({ ...p, talk: { ...p.talk!, lines: p.talk!.lines.map((l) => (l.gets === 'nothing' ? l : { ...l, heads: [head] })) } })
  /** The highest a letter of the captions reaches, as a share of the frame. */
  const top = (p: Project): number => {
    const style = underTheChin(p, styleOf(p))
    const px = style.fontSize / 1080
    return 1 - style.marginV / 1080 - px * (0.36 + 0.86 * style.highlightScale) - style.outlineWidth / 1080
  }
  it.each([['pop', 0.72], ['kinetic', 0.72], ['clean', 0.8]] as const)('%s stands lower there, and as low as a label may at the most', (id, height) => {
    const p = seen(styled(photographer, id), { ...CLOSE, height })
    const style = underTheChin(p, styleOf(p))
    expect(style.marginV).toBeLessThan(styleOf(p).marginV)
    expect(style.marginV).toBeGreaterThanOrEqual(0.12 * 1080 - 1e-6)
    expect({ ...style, marginV: 0 }).toEqual({ ...styleOf(p), marginV: 0 })
    // Where there is room under it, it is under it.
    const higher = seen(p, { ...CLOSE, height: 0.65 })
    expect(top(higher)).toBeGreaterThanOrEqual(CLOSE.y + 0.65)
  })
  it('stays where it was with a face that is higher, with none that is known, and where a person put it', () => {
    const p = styled(photographer, 'pop')
    const kept = (q: Project): void => expect(underTheChin(q, styleOf(q)).marginV).toBe(styleOf(q).marginV)
    kept(p)
    kept(seen(p, { ...CLOSE, height: 0.4 }))
    kept(seen(styled(photographer, 'pop', { position: 'top' })))
    kept(seen(styled(photographer, 'bold-center')))
    kept(seen(styled(photographer, 'pop', { marginV: 300 })))
  })
  it('all three routes ask for the same place, in the picture as the video is shown', () => {
    const p = seen(styled(photographer, 'pop'))
    const { marginV } = underTheChin(p, styleOf(p))
    const [layer] = buildCaptionLayers(p, { ...SHAPES.tall, fontMeasure: measure })!.layers as CaptionLayer[]
    expect(layer.spec.offsetY).toBeCloseTo(0.05 - marginV / 1080, 6)
    // Shown half as large in the middle, the same face ends higher up the frame.
    const small = { ...p, clips: p.clips.map((c) => (c.id === 'talk' ? { ...c, transform: { ...c.transform, scale: 0.5 } } : c)) }
    expect(underTheChin(small, styleOf(small)).marginV).toBe(styleOf(p).marginV)
    for (const file of ['src/main/captions.ts', 'src/renderer/src/components/Preview.tsx', 'src/shared/graphics/fromTimeline.ts']) {
      expect([...readFileSync(resolve(__dirname, '..', file), 'utf8').matchAll(/const style = underTheChin\(/g)], file).toHaveLength(1)
    }
  })
  it('the heads that were found are kept with their lines, and a file that somebody else wrote is read as far as they are heads', () => {
    const p = filmed('', TALKS.photographer)
    const lines = hearLines(p, photographer.talk!.lines, () => 'none')
    const found = withHeads(lines, (l) => (l.pick.gets === 'poster' ? [{ ...CLOSE, x: 0.123456 }] : null))
    for (const { pick } of found.lines) expect(pick.heads).toEqual(pick.gets === 'poster' ? [{ ...CLOSE, x: 0.1235 }] : undefined)
    expect(withHeads(found, () => [{ ...CLOSE, x: 0.123456 }]).lines.filter((l, i) => l !== found.lines[i]).every((l) => l.pick.gets === 'label')).toBe(true)
    const q = { ...photographer, talk: { ...photographer.talk!, lines: found.lines.map((l) => l.pick) } }
    const reread = (raw: Project): Project => sanitizeProject(JSON.parse(JSON.stringify(raw))) as unknown as Project
    expect(reread(q).talk!.lines).toEqual(q.talk.lines)
    const odd = [{ x: 1e9, y: 0, width: 1, height: 1 }, { x: 0, y: 0, width: -1, height: 1 }, { x: 'a' }, null, ...Array.from({ length: 40 }, () => CLOSE)]
    const [line] = reread({ ...q, talk: { ...q.talk, lines: [{ ...q.talk.lines[0], heads: odd as never }] } }).talk!.lines
    expect(line.heads!.length).toBeLessThanOrEqual(12)
    for (const head of line.heads!) expect(head).toEqual(CLOSE)
  })
})

it('a poster and a card never have the same words, and every other look has a face', () => {
  for (const { p } of talks) for (const { from, to } of wordsShown(p)) for (const card of cardsOf(styled(p, 'pop'))) expect(card.from >= to || card.to <= from + 1, `${card.words.join(' ')} at ${card.from}`).toBe(true)
  expect(CAPTION_STYLES.length).toBeGreaterThan(3)
  expect(clipsOnTrack(photographer, captionTrack(photographer)!.id)).toHaveLength(1)
})

it('the words of a recording are put into lines once, in however many pieces it lies on the timeline', () => {
  const p = filmed('', TALKS.photographer)
  const pieces = cutAt(p, Array.from({ length: 200 }, (_, i) => 5 * (i + 1)))
  let read = 0
  // Each sentence is looked for among all the words: the pieces times the sentences times the words were seconds after every press.
  const words = new Proxy(pieces.transcripts.film.words, { get: (all, key) => (key === 'filter' && read++, Reflect.get(all, key, all)) })
  const film = { ...pieces.transcripts.film, words }
  const asked = { ...pieces, transcripts: { film } }
  expect(asked.clips.length).toBe(201)
  expect(captionWords(asked).split(' ').length).toBeGreaterThan(words.length)
  expect(read).toBe(film.segments.length)
  // The next edit has other clips and the same recording.
  captionWords({ ...asked, clips: asked.clips.slice(1) })
  expect(read).toBe(film.segments.length)
})
