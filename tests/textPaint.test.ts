import { describe, expect, it } from 'vitest'
import { drawTextOnto, drawnRows, facesFor, indicFontsFor, INDIC_FONTS } from '@shared/render/textPaint'
import { APP_FONT_FILES, fontFamilyFromFilename } from '@shared/assets/catalog'
import { ASCENT, LINE_HEIGHT, layoutText } from '@shared/render/textLayout'
import { STILL, TEXT_ANIMATIONS, animationFrames, stepAt, textAnimationById } from '@shared/render/textAnimation'
import { DEFAULT_TEXT, type TextSpec } from '@shared/timeline'
import { TEXT_STYLES, textStyleById } from '@shared/render/textStyle'
import { recordingCanvas, type Drawn } from './fixtures/recordingCanvas'

/**
 * Where the painter puts each row — found on the first real ad (2026-09-26).
 *
 * The Hero style is a small lead-in over a big italic line. The end card
 * "Good Molecules Hyaluronic Acid Serum / Shop now" drew SHOP NOW straight
 * through the product's name: the painter stepped from the small row to the
 * big one by the SMALL row's line height, and the big caps, 0.82 of a big size
 * tall, climbed over the small words above them. A canvas with the fonts is
 * only in the renderer, so the painter is driven here with a stand-in context
 * that measures type by its size and records where every row lands.
 */

interface Placed {
  text: string
  y: number
  px: number
  /** The fillStyle set when this fillText ran. */
  fill: string
  /** The font shorthand set when this fillText ran. */
  font: string
}

/** A 2D context that measures a glyph as 0.6 of the font size and remembers each fillText. */
function fakeContext(): { ctx: CanvasRenderingContext2D; placed: Placed[] } {
  const placed: Placed[] = []
  const state: Record<string | symbol, unknown> = { font: '10px sans-serif', textAlign: 'left' }
  const pxOf = (): number => Number(/(\d+(?:\.\d+)?)px/.exec(String(state.font))?.[1] ?? 10)
  // Anything else — a gradient, save/restore, a stroke — is a stub that answers with itself.
  const stub: unknown = new Proxy(function stub() {}, { get: () => stub, apply: () => stub })
  const ctx = new Proxy(
    {},
    {
      get(_target, key) {
        if (key === 'measureText') return (text: string) => ({ width: text.length * pxOf() * 0.6 })
        if (key === 'fillText')
          return (text: string, _x: number, y: number) =>
            placed.push({
              text,
              y,
              px: pxOf(),
              // A gradient here is the stub, which has no string form.
              fill: typeof state.fillStyle === 'string' ? state.fillStyle : 'not a colour',
              font: String(state.font)
            })
        if (key in state) return state[key]
        return () => stub
      },
      set(_target, key, value) {
        state[key] = value
        return true
      }
    }
  ) as unknown as CanvasRenderingContext2D
  return { ctx, placed }
}

/** Each row once, in order — a row is filled several times (glow passes, the shadow, the fill), all at one baseline. */
function rowsOf(placed: Placed[]): Placed[] {
  const seen = new Map<string, Placed>()
  for (const p of placed) {
    const key = `${p.text}@${p.y}`
    if (!seen.has(key)) seen.set(key, p)
  }
  return [...seen.values()].sort((a, b) => a.y - b.y)
}

const spec = (over: Partial<TextSpec>): TextSpec => ({ ...DEFAULT_TEXT, size: 0.1, position: 'center', version: 1, ...over })
const W = 1080
const H = 1920

describe('rows of different sizes', () => {
  it('a big row never climbs over the small row above it: each baseline steps by its own ascent', () => {
    const { ctx, placed } = fakeContext()
    drawTextOnto(ctx, spec({ content: 'Good Molecules Hyaluronic Acid Serum\nShop now', styleId: 'hero' }), W, H)
    const rows = rowsOf(placed)
    // The lead-in wraps into small rows; SHOP NOW into big ones.
    expect(rows.length).toBeGreaterThanOrEqual(3)
    const sizes = new Set(rows.map((r) => r.px))
    expect(sizes.size).toBe(2)
    for (let i = 1; i < rows.length; i++) {
      const above = rows[i - 1]
      const row = rows[i]
      const top = row.y - row.px * ASCENT
      // The row's caps start under the previous baseline, with that row's descent between them.
      expect(top, `row ${i} "${row.text}" (${row.px}px) under "${above.text}" (${above.px}px)`).toBeGreaterThanOrEqual(above.y + above.px * (LINE_HEIGHT - ASCENT) - 1)
    }
  })

  it('the styled block is centred where the layout promised, not where the nominal size would put it', () => {
    const { ctx, placed } = fakeContext()
    drawTextOnto(ctx, spec({ content: 'Good Molecules Hyaluronic Acid Serum\nShop now', styleId: 'hero' }), W, H)
    const rows = rowsOf(placed)
    const top = rows[0].y - rows[0].px * ASCENT
    const bottom = rows[rows.length - 1].y + rows[rows.length - 1].px * (LINE_HEIGHT - ASCENT)
    expect(Math.abs((top + bottom) / 2 - H / 2)).toBeLessThanOrEqual(3)
  })

  it('plain rows of one size keep the layout’s own line height and first baseline', () => {
    const s = spec({ content: 'One\nTwo', styleId: undefined })
    const { ctx, placed } = fakeContext()
    drawTextOnto(ctx, s, W, H)
    const rows = rowsOf(placed)
    const layout = layoutText(s, W, H)
    expect(rows.map((r) => r.text)).toEqual(['ONE', 'TWO'])
    expect(rows[0].y).toBe(layout.firstBaseline)
    expect(rows[1].y - rows[0].y).toBe(layout.lineHeight)
  })
})

describe('line spacing', () => {
  /** The baselines something was drawn on, from the top. */
  const baselines = (over: Partial<TextSpec>, clock?: { frame: number; fps: number }): number[] => {
    const { ctx, placed } = fakeContext()
    drawTextOnto(ctx, spec({ content: 'One word', styleId: undefined, animationId: undefined, ...over }), W, H, clock)
    return [...new Set(placed.map((p) => p.y))].sort((a, b) => a - b)
  }
  const WAYS: [string, Partial<TextSpec>, { frame: number; fps: number }?][] = [
    ['plain', {}],
    ['a style', { styleId: 'gradient' }],
    ['a stroke', { stroke: 0.05 }],
    ['a highlight', { highlight: { word: 1, color: '#ffd400', scale: 1.2 } }],
    ['coloured words', { wordColors: [{ word: 0, color: '#2f6bff' }, { word: 3, color: '#ff3b30' }] }],
    ['a glow', { glow: 0.6 }],
    ['an animation, moving', { animationId: 'rise' }, { frame: 5, fps: 30 }],
    ['an animation, settled', { animationId: 'rise', styleId: 'gradient' }, { frame: 200, fps: 30 }]
  ]
  const ROWS = ['One word', 'One word\nand two', 'One word\nand two\nand three']

  it('the rows the painter draws are the rows the layout counts, for one, two and three, whatever is on the words', () => {
    for (const [name, on, clock] of WAYS) {
      for (const content of ROWS) {
        for (const position of ['top', 'center', 'lower'] as const) {
          for (const leading of [undefined, 0.7, 0.86, 1.6]) {
            const over = { ...on, content, position, size: 0.043, ...(leading ? { leading } : {}) }
            const layout = layoutText(spec(over), W, H)
            const want = layout.lines.map((_, i) => layout.firstBaseline + i * layout.lineHeight)
            expect(baselines(over, clock), `${name}, ${want.length} rows, ${position}, ${leading}`).toEqual(want)
          }
        }
      }
    }
  })

  it('the rows the box on the picture is given are the ones the painter draws, wrapped or not, whatever is on the words', () => {
    for (const [name, on, clock] of WAYS) {
      // A style has a face and sizes of its own, which the box has not; and an animation draws a row in pieces.
      if (on.styleId || clock) continue
      for (const content of [...ROWS, 'a long line of words that wraps over some rows by itself', 'one\n\nand   three', 'unbreakablewordthatisfartoowide for it']) {
        for (const uppercase of [true, false]) {
          const { ctx, drawn } = recordingCanvas()
          const s = spec({ content, uppercase, styleId: undefined, animationId: undefined, ...on })
          drawTextOnto(ctx, s, W, H)
          const rows = new Map<number, string[]>()
          for (const d of drawn) if (d.op === 'fillText') rows.set(d.y, [...(rows.get(d.y) ?? []), d.what])
          const said = drawnRows(ctx, s, W, H)
          expect(said, `${name}: ${content}`).toHaveLength(rows.size)
          // A row with a colour or a highlight in it is drawn in runs: each is a part of the row said.
          ;[...rows.values()].forEach((runs, i) => runs.forEach((run) => expect(said[i], `${name}: ${content}`).toContain(run.trim())))
        }
      }
    }
    // Two fifths of the size in its first row, a style draws more words in it: the box is in the card's own size.
    const long = spec({ content: 'a long line of words that wraps over some rows by itself' })
    const { ctx } = recordingCanvas()
    expect(drawnRows(ctx, { ...long, styleId: 'hero' }, W, H)).toEqual(drawnRows(ctx, { ...long, styleId: undefined }, W, H))
  })

  it('a card that wraps by itself is spaced the same, about the same middle', () => {
    const content = 'a long line of words that wraps over some rows by itself'
    const [was, now] = [baselines({ content }), baselines({ content, leading: 0.8 })]
    expect(was.length).toBeGreaterThan(2)
    expect(now).toHaveLength(was.length)
    const px = layoutText(spec({}), W, H).fontPx
    now.slice(1).forEach((y, i) => expect(Math.abs(y - now[i] - px * 0.8)).toBeLessThanOrEqual(0.5))
    expect(Math.abs(now[0] + now.at(-1)! - was[0] - was.at(-1)!)).toBeLessThanOrEqual(2)
  })

  it('rows of two sizes take it from what hangs under the row above: big caps keep their height over their own line', () => {
    const { ctx, placed } = fakeContext()
    drawTextOnto(ctx, spec({ content: 'Small words\nShop now', styleId: 'hero', size: 0.06, leading: 0.9 }), W, H)
    const rows = rowsOf(placed)
    expect(new Set(rows.map((r) => r.px)).size).toBe(2)
    for (let i = 1; i < rows.length; i++) {
      const [above, row] = [rows[i - 1], rows[i]]
      expect(Math.abs(row.y - above.y - (above.px * (0.9 - ASCENT) + row.px * ASCENT)), row.text).toBeLessThanOrEqual(0.5)
    }
    // And the block stands where the layout promised, its last row with a row's own room under it.
    const top = rows[0].y - rows[0].px * ASCENT
    const bottom = rows.at(-1)!.y + rows.at(-1)!.px * (LINE_HEIGHT - ASCENT)
    expect(Math.abs((top + bottom) / 2 - H / 2)).toBeLessThanOrEqual(3)
  })
})

/*
 * Letters in motion, in a script whose letters join (D8, CLIPS §6.20, §16.61).
 *
 * `bounce` moves each letter, and the painter drew each code point with a
 * fillText of its own: प्रिय went out as प, ्, र, ि and य, a conjunct pulled
 * apart and an i-matra after its consonant. Each call a canvas makes shapes
 * only the string it is given, so the test of the fix is what reaches fillText.
 */
describe('a shaped line under a letter animation', () => {
  const HINDI = 'प्रिय मित्र किताब'
  const WORDS = HINDI.split(' ')
  const ACCENT = '#ff0000'
  // 0.3 s in: bounce's three word starts are 0, 0.125 and 0.25 s apart, so all
  // three are in flight and none has settled.
  const MID = { frame: 9, fps: 30 }
  // Small enough that the line stays one row: the accent is counted along a row.
  const hindi = (over: Partial<TextSpec> = {}): TextSpec =>
    spec({ content: HINDI, size: 0.03, styleId: undefined, animationId: 'bounce', ...over })

  it('the frame chosen is mid-flight for every word', () => {
    const bounce = textAnimationById('bounce')!
    expect(bounce.scope).toBe('char')
    for (let index = 0; index < WORDS.length; index++) {
      const step = stepAt(bounce, MID.frame, MID.fps, index, WORDS.length)
      expect(step, `word ${index}`).not.toEqual(STILL)
      expect(step.alpha, `word ${index}`).toBeGreaterThan(0.002)
    }
  })

  it('a Hindi line under bounce at a mid frame draws only whole words', () => {
    const { ctx, placed } = fakeContext()
    drawTextOnto(ctx, hindi(), W, H, MID)
    expect(new Set(placed.map((p) => p.y)).size, 'one row').toBe(1)
    expect(placed.length).toBeGreaterThan(0)
    for (const p of placed) expect(WORDS, `fillText("${p.text}")`).toContain(p.text)
    expect(new Set(placed.map((p) => p.text))).toEqual(new Set(WORDS))
  })

  it('an accent on word 1 lands on the second word’s call', () => {
    const { ctx, placed } = fakeContext()
    drawTextOnto(ctx, hindi({ highlight: { word: 1, color: ACCENT } }), W, H, MID)
    expect(new Set(placed.map((p) => p.y)).size, 'one row').toBe(1)
    const accented = placed.filter((p) => p.fill === ACCENT)
    expect(accented.length).toBeGreaterThan(0)
    for (const p of accented) expect(p.text).toBe(WORDS[1])
    for (const word of [WORDS[0], WORDS[2]]) {
      expect(placed.some((p) => p.text === word && p.fill !== ACCENT), word).toBe(true)
    }
  })

  it('a Latin line under bounce still draws letter by letter, its accent on each letter of its word', () => {
    // The fallback is for shaped scripts alone: Latin keeps its per-letter
    // bounce, and the accent still becomes "every letter of word two".
    const { ctx, placed } = fakeContext()
    drawTextOnto(ctx, hindi({ content: 'ab cd', highlight: { word: 1, color: ACCENT } }), W, H, MID)
    expect(new Set(placed.map((p) => p.text))).toEqual(new Set(['A', 'B', 'C', 'D']))
    expect(new Set(placed.filter((p) => p.fill === ACCENT).map((p) => p.text))).toEqual(new Set(['C', 'D']))
  })
})

/*
 * Fade, Slide and Zoom out move a line as one piece, and a piece had one paint:
 * a style's own word (the last of "Smooth Ocean") and the word a caption
 * lights were plain while the line moved AND in the frame the export holds,
 * and when it was the line's first word the whole line took its paint.
 */
describe('a line that moves whole keeps its one word that is painted differently', () => {
  const drawnBy = (over: Partial<TextSpec>, clock?: { frame: number; fps: number }): Drawn[] => {
    const { ctx, drawn } = recordingCanvas()
    drawTextOnto(ctx, spec({ size: 0.05, tracking: 0, ...over }), W, H, clock)
    return drawn
  }
  /** What is painted and with what, less where the move has put it: its shift, its size and its fading in. */
  const still = (drawn: Drawn[]): Omit<Drawn, 'alpha' | 'matrix'>[] => drawn.map(({ alpha: _alpha, matrix: _matrix, ...rest }) => rest)
  const WAYS = TEXT_ANIMATIONS.filter((a) => a.scope === 'block').map((a) => a.id)
  const lit = { word: 1, color: '#ffd400', scale: 1.25 }
  const LOOKS: [string, Partial<TextSpec>][] = [
    ['a style’s first word', { styleId: 'first-word' }],
    ['a style’s last word', { styleId: 'ocean-word' }],
    ['a style’s last word on a bar', { styleId: 'highlight-word' }],
    ['a lit word', { highlight: lit }],
    ['a lit first word', { highlight: { ...lit, word: 0 } }],
    ['a lit word in a style', { styleId: 'neon-green', highlight: lit }]
  ]
  const ROWS: [string, string][] = [
    ['one row', 'We turn long videos'],
    ['two rows', 'We turn long videos\ninto short ones']
  ]

  it('there is such a move, and it is the three it was found on', () => {
    expect(WAYS).toEqual(expect.arrayContaining(['fade', 'slide', 'zoom-out']))
  })

  for (const animationId of WAYS) {
    for (const [name, look] of LOOKS) {
      for (const [rows, content] of ROWS) {
        it(`${animationId}, ${name}, ${rows}: every frame is the settled words, moved`, () => {
          const animation = textAnimationById(animationId)!
          const settled = drawnBy({ content, ...look })
          // The word is another paint than its neighbours at rest, or the case shows nothing.
          expect(new Set(settled.filter((d) => d.op === 'fillText').map((d) => d.what)).size).toBeGreaterThan(rows === 'one row' ? 3 : 4)
          const last = animationFrames(animation, 30, 1) - 1
          const end = drawnBy({ content, ...look, animationId }, { frame: last, fps: 30 })
          expect(end).toEqual(settled)
          for (const frame of [3, 6]) {
            const moving = drawnBy({ content, ...look, animationId }, { frame, fps: 30 })
            expect(still(moving), `frame ${frame}`).toEqual(still(settled))
            // It is moving: seen through, shifted or larger, and all of a row alike.
            expect(moving.every((d) => d.alpha < 1 || d.matrix !== '1 0 0'), `frame ${frame}`).toBe(true)
          }
        })
      }
    }
  }
})

describe('a plain card whose letters move one by one', () => {
  /** As the recording canvas writes a number. */
  const to4 = (v: number): number => Math.round(v * 1e4) / 1e4 + 0
  it.each(['bounce', 'wave'])('%s: each letter once for its shadow and once for itself, at its resting place, moved by its own step, to the last frame', (animationId) => {
    const s = spec({ content: 'AB C', size: 0.1, tracking: 0, styleId: undefined, animationId })
    const { fontPx, x, firstBaseline, shadow } = layoutText(s, W, H)
    const animation = textAnimationById(animationId)!
    const wide = fontPx * 0.6
    const font = `700 ${fontPx}px "sans-serif", "sans-serif", "Noto Sans Devanagari", "Noto Sans Telugu", sans-serif`
    for (const frame of [4, 9, animationFrames(animation, 30, 3) - 1]) {
      const { ctx, drawn } = recordingCanvas()
      drawTextOnto(ctx, s, W, H, { frame, fps: 30 })
      const expected = [...'ABC'].flatMap((letter, i): Drawn[] => {
        const step = stepAt(animation, frame, 30, i, 3)
        if (step.alpha <= 0.002) return []
        const at = {
          op: 'fillText' as const, what: letter, left: x - 2 * wide + [0, 1, 3][i] * wide, y: firstBaseline, font, spacing: '0.00px', colour: s.color, lineWidth: 0,
          alpha: expect.closeTo(step.alpha, 3) as unknown as number,
          matrix: `1 ${to4(step.dx * fontPx)} ${to4(step.dy * fontPx)}`
        }
        return [{ ...at, shadow: `rgba(0,0,0,${shadow!.opacity}) ${to4(shadow!.blur)} 0 ${to4(shadow!.dy)}` }, { ...at, shadow: '' }]
      })
      expect(expected.length).toBeGreaterThan(0)
      expect(drawn, `frame ${frame}`).toEqual(expected)
    }
  })
})

/*
 * The Hindi and Telugu faces (docs/CLIPS.md §6.20, D10): Noto Sans Devanagari
 * and Noto Sans Telugu ship in the app's own assets/fonts, and the painter's
 * chain falls back to them after the clip's own faces, so a caption or a text
 * clip draws the same letters on both systems instead of whatever each
 * resolves. A family in the chain resolves only once it is registered, so the
 * sites that load a text face load these too, for text holding their script
 * (`indicFontsFor`; the sites' own cases are tests/renderer/indicFontSites).
 * Membership throughout, never the list: a third script added is not a bug.
 */
describe('the Indic faces', () => {
  const DEVANAGARI = 'Noto Sans Devanagari'
  const TELUGU = 'Noto Sans Telugu'

  it('each is the family the catalogue lists for one of the app’s own font files', () => {
    const listed = APP_FONT_FILES.map((file) => fontFamilyFromFilename(file))
    for (const face of [DEVANAGARI, TELUGU]) {
      expect(INDIC_FONTS).toContain(face)
      expect(listed).toContain(face)
    }
  })

  it('Hindi gives Devanagari’s face, Telugu gives Telugu’s, Latin neither', () => {
    expect(indicFontsFor('प्रिय मित्र')).toContain(DEVANAGARI)
    expect(indicFontsFor('प्रिय मित्र')).not.toContain(TELUGU)
    expect(indicFontsFor('నమస్కారం')).toContain(TELUGU)
    expect(indicFontsFor('నమస్కారం')).not.toContain(DEVANAGARI)
    for (const face of INDIC_FONTS) expect(indicFontsFor('Good Molecules, 2 for 1')).not.toContain(face)
  })

  it('a mixed line gives the faces it holds: Latin with one Hindi word, and Hindi with Telugu', () => {
    expect(indicFontsFor('Shop now किताब')).toContain(DEVANAGARI)
    expect(indicFontsFor('Shop now किताब')).not.toContain(TELUGU)
    const both = indicFontsFor('किताब నమస్కారం')
    expect(both).toContain(DEVANAGARI)
    expect(both).toContain(TELUGU)
  })

  it('a lone vowel sign or a digit of the script is enough', () => {
    // U+093F (ि, a combining mark) and U+0C67 (Telugu digit one).
    expect(indicFontsFor('xि')).toContain(DEVANAGARI)
    expect(indicFontsFor('Take ౧')).toContain(TELUGU)
  })

  it('facesFor loads the clip’s own face first and the script’s with it', () => {
    const faces = facesFor('Anton', 'Shop now किताब')
    expect(faces[0]).toBe('Anton')
    expect(faces).toContain(DEVANAGARI)
    expect(facesFor('Anton', 'Shop now')).toEqual(['Anton'])
  })

  /** The families of a font shorthand, in order, unquoted. */
  const familiesOf = (font: string): string[] =>
    font
      .slice(font.indexOf('px ') + 3)
      .split(',')
      .map((family) => family.trim().replace(/^"|"$/g, ''))

  const HINDI = 'प्रिय मित्र किताब'
  const cases: [string, Partial<TextSpec>, { frame: number; fps: number } | undefined][] = [
    ['plain', { styleId: undefined }, undefined],
    ['styled (hero)', { styleId: 'hero' }, undefined],
    ['animated (bounce, mid-flight)', { styleId: undefined, animationId: 'bounce', size: 0.03 }, { frame: 9, fps: 30 }]
  ]
  for (const [name, over, clock] of cases) {
    it(`every fillText of a ${name} Hindi line names the Indic faces after the clip’s own and before sans-serif`, () => {
      const { ctx, placed } = fakeContext()
      drawTextOnto(ctx, spec({ content: HINDI, font: 'Anton', ...over }), W, H, clock)
      expect(placed.length).toBeGreaterThan(0)
      for (const p of placed) {
        const families = familiesOf(p.font)
        const own = families.indexOf('Anton')
        const fallback = families.indexOf('sans-serif')
        expect(own, p.font).toBeGreaterThanOrEqual(0)
        for (const face of [DEVANAGARI, TELUGU]) {
          const at = families.indexOf(face)
          expect(at, `${face} in ${p.font}`).toBeGreaterThan(own)
          expect(at, `${face} in ${p.font}`).toBeLessThan(fallback)
        }
      }
    })
  }

  it('with a paint face of its own, the Indic faces sit after both the paint face and the clip’s', () => {
    // No built-in style sets a face (Face.font), so the paint face equals the
    // clip's in every case above: one is lent here for this case alone.
    const hero = textStyleById('hero')!
    const lent = { ...hero, id: 'indic-chain-test', base: { ...hero.base, font: 'Bebas Neue' } }
    TEXT_STYLES.push(lent)
    try {
      const { ctx, placed } = fakeContext()
      drawTextOnto(ctx, spec({ content: `${HINDI}\nमित्र`, font: 'Anton', styleId: lent.id }), W, H)
      expect(placed.length).toBeGreaterThan(0)
      for (const p of placed) {
        const families = familiesOf(p.font)
        const paintFace = families.indexOf('Bebas Neue')
        const own = families.indexOf('Anton')
        expect(paintFace, p.font).toBeGreaterThanOrEqual(0)
        expect(own, p.font).toBeGreaterThanOrEqual(0)
        for (const face of [DEVANAGARI, TELUGU]) {
          const at = families.indexOf(face)
          expect(at, `${face} in ${p.font}`).toBeGreaterThan(paintFace)
          expect(at, `${face} in ${p.font}`).toBeGreaterThan(own)
          expect(at, `${face} in ${p.font}`).toBeLessThan(families.indexOf('sans-serif'))
        }
      }
    } finally {
      TEXT_STYLES.splice(TEXT_STYLES.indexOf(lent), 1)
    }
  })
})

describe('a word that is another clip’s shape', () => {
  /** What was painted round the letters (blurs, and boxes behind them), and the letters: each row, and at how many places. */
  const painted = (over: Partial<TextSpec>, asShape: boolean, clock?: { frame: number; fps: number }): { blurs: number; boxes: number; rows: string[]; places: number } => {
    const { ctx } = fakeContext()
    let blurs = 0
    let boxes = 0
    const rows = new Set<string>()
    const at = new Map<string, Set<number>>()
    const letters = (text: string, x: number, y: number): void => {
      const row = `${text}@${Math.round(y)} ${ctx.font}`
      rows.add(row)
      at.set(row, (at.get(row) ?? new Set()).add(Math.round(x * 100)))
    }
    const watched = new Proxy(ctx, {
      get(target, key) {
        if (key === 'fillText' || key === 'strokeText') return letters
        if (key === 'roundRect') return () => void boxes++
        return Reflect.get(target, key, target) as unknown
      },
      set(target, key, value) {
        if (key === 'shadowBlur' && (value as number) > 0) blurs++
        return Reflect.set(target, key, value, target)
      }
    })
    drawTextOnto(watched, spec({ content: 'Play it\nloud now', ...over }), W, H, clock, asShape)
    return { blurs, boxes, rows: [...rows].sort(), places: Math.max(...[...at.values()].map((xs) => xs.size)) }
  }
  const highlight = { word: 1, color: '#ffd400', scale: 1.2 }

  it.each([
    ['with no style', {}],
    ['with a word lit', { highlight }],
    ...TEXT_STYLES.map((s): [string, Partial<TextSpec>] => [`in the ${s.id} style`, { styleId: s.id }]),
    ...TEXT_STYLES.map((s): [string, Partial<TextSpec>] => [`in the ${s.id} style, a word lit`, { styleId: s.id, highlight }])
  ])('%s: its letters, where they always were, and nothing round them', (_name, over) => {
    const [seen, shape] = [painted(over, false), painted(over, true)]
    expect(shape.blurs, 'no shadow and no glow').toBe(0)
    expect(shape.boxes, 'no box').toBe(0)
    const style = textStyleById(over.styleId)
    // Depth is steps of the letters themselves, and stays; a colour split is two ghosts beside them.
    if (!style?.base.extrude && !style?.accent?.extrude) {
      expect(shape.places, 'each row at one place').toBe(1)
      for (const row of shape.rows) expect(seen.rows).toContain(row)
    }
    expect(shape.rows.length).toBeGreaterThan(1)
  })

  it('while it moves as well', () => {
    for (const styleId of [undefined, 'shadow-pop']) {
      const clock = { frame: 9, fps: 30 }
      expect(painted({ styleId, animationId: 'rise' }, false, clock).blurs, 'an ordinary word').toBeGreaterThan(0)
      expect(painted({ styleId, animationId: 'rise' }, true, clock).blurs).toBe(0)
    }
  })

  it('an ordinary word keeps its shadow, its glow, its box and its ghosts', () => {
    for (const styleId of [undefined, 'clean', 'shadow-pop', 'neon-green']) expect(painted({ styleId }, false).blurs, String(styleId)).toBeGreaterThan(0)
    const boxed = TEXT_STYLES.filter((t) => t.base.box || t.accent?.box)
    const ghosts = TEXT_STYLES.filter((t) => t.base.split || t.accent?.split)
    expect([boxed.length > 0, ghosts.length > 0]).toEqual([true, true])
    for (const { id } of boxed) expect(painted({ styleId: id }, false).boxes, id).toBeGreaterThan(0)
    // A ghost stands beside its letters, or a little above and below them: another place, or another row.
    for (const { id } of ghosts) {
      const [seen, shape] = [painted({ styleId: id }, false), painted({ styleId: id }, true)]
      expect(seen.places + seen.rows.length, id).toBeGreaterThan(shape.places + shape.rows.length)
    }
  })
})
