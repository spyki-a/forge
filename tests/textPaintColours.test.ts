import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { drawTextOnto, glowColour } from '@shared/render/textPaint'
import { TEXT_ANIMATIONS, animationFrames, textAnimationById } from '@shared/render/textAnimation'
import { TEXT_STYLES, styleGlow, textStyleById } from '@shared/render/textStyle'
import { DEFAULT_TEXT, type TextSpec } from '@shared/timeline'
import { recordingCanvas, type Drawn } from './fixtures/recordingCanvas'

/*
 * Words in a colour of their own and a glow round them, as the painter lays
 * them down (render/textPaint.ts): through all four of its routes (a plain
 * row, a styled one, one with a word painted differently, and moving), in
 * every style. And a card with neither, which is drawn as it always was.
 */

const W = 1080
const H = 1920
const NONE = undefined
const STYLES = [NONE, ...TEXT_STYLES.map((s) => s.id)]
const spec = (over: Partial<TextSpec>): TextSpec => ({ ...DEFAULT_TEXT, size: 0.05, tracking: 0, uppercase: false, version: 1, ...over })
type Clock = { frame: number; fps: number }
const draw = (over: Partial<TextSpec>, clock?: Clock, asShape = false): Drawn[] => {
  const { ctx, drawn } = recordingCanvas()
  drawTextOnto(ctx, spec(over), W, H, clock, asShape)
  return drawn
}
const named = (id: string | undefined): string => id ?? 'no style'
/** The settled words, and one move of each kind in the middle and at rest. */
const CLOCKS: [string, Partial<TextSpec>, Clock | undefined][] = [
  ['still', {}, undefined],
  ...['fade', 'pop', 'bounce'].flatMap((animationId): [string, Partial<TextSpec>, Clock][] => [
    [`${animationId}, moving`, { animationId }, { frame: 9, fps: 30 }],
    [`${animationId}, arrived`, { animationId }, { frame: 60, fps: 30 }]
  ])
]

describe('a card with no colour and no glow of its own', () => {
  /*
   * What every style drew before a card could have either, one digest a style:
   * a row and three, the three alignments, with a word lit and without, still
   * and in each of the nine moves. A style that is changed on purpose changes
   * its own digest and no other's; the painter must change none.
   */
  const { digests } = JSON.parse(readFileSync(join(__dirname, 'fixtures/textPaintCalls.json'), 'utf8')) as { digests: Record<string, string> }
  const digest = (styleId: string | undefined): string => {
    const hash = createHash('sha256')
    const moves: [string | undefined, Clock | undefined][] = [
      [undefined, undefined],
      ...TEXT_ANIMATIONS.flatMap(({ id }): [string, Clock][] => [[id, { frame: 4, fps: 30 }], [id, { frame: animationFrames(textAnimationById(id)!, 30, 9) - 1, fps: 30 }]])
    ]
    for (const content of ['We turn long videos', 'We turn long\nvideos into\nshort clips']) {
      for (const align of ['left', 'center', 'right'] as const) {
        for (const highlight of [undefined, { word: 1, color: '#ffd400', scale: 1.2 }]) {
          for (const [animationId, clock] of moves) hash.update(JSON.stringify(draw({ content, align, highlight, animationId, styleId }, clock)))
        }
      }
    }
    return hash.digest('hex').slice(0, 16)
  }

  it('there is a digest for every style of 0.1.0-beta.1 and for none', () => {
    expect(Object.keys(digests).length).toBeGreaterThan(42)
    for (const id of Object.keys(digests)) expect(STYLES.map(named)).toContain(id)
  })

  it.each(STYLES.filter((id) => named(id) in digests).map((id) => [named(id), id] as const))('%s: every call as it was', (name, id) => {
    expect(digest(id)).toBe(digests[name])
  })
})

describe('the outline that is set beside a style', () => {
  /*
   * Captions have one by themselves (Pop's is a sixth of a letter's height), and
   * most styles have none of their own. It was laid over the letters after them:
   * a caption in Neon was a black bar with a green light round it.
   */
  const OUTLINE = '#010203'
  const outlined = TEXT_STYLES.filter((s) => s.base.fill.kind !== 'none').map((s) => s.id)

  it.each([['no style', undefined] as const, ...outlined.map((id) => [id, id] as const)])('%s: goes round the letters and never over them', (_name, styleId) => {
    let own = 0
    for (const [when, move, clock] of CLOCKS) {
      for (const highlight of [undefined, { word: 1, color: '#ffd400', scale: 1.18 }]) {
        const drawn = draw({ content: 'abc def ghi', styleId, stroke: 1 / 6, strokeColor: OUTLINE, highlight, ...move }, clock).filter((d) => d.shadow === '')
        drawn.forEach((d, i) => {
          if (d.op !== 'strokeText' || d.colour !== OUTLINE) return
          own++
          const over = drawn.slice(i + 1).find((other) => other.op === 'fillText' && other.what === d.what && other.left === d.left && other.y === d.y)
          expect(over, `${when}, lit ${highlight?.word ?? 'none'}: ${d.what} is painted over its outline`).toBeDefined()
        })
      }
    }
    const base = textStyleById(styleId)?.base
    // A style's own outline is the one that is drawn.
    if (!base?.stroke) expect(own).toBeGreaterThan(0)
  })

  it('there are many such styles, and Neon is one', () => {
    const without = TEXT_STYLES.filter((s) => s.base.fill.kind !== 'none' && !s.base.stroke).map((s) => s.id)
    expect(without.length).toBeGreaterThan(20)
    expect(without).toContain('neon-green')
  })
})

describe('a word in a colour of its own', () => {
  // No letter twice, so that a piece of one letter says which word it is of.
  const content = 'abc def ghi\njkl mno'
  const [BLUE, RED] = ['#2f6bff', '#ff3b30']
  const wordColors = [{ word: 1, color: BLUE }, { word: 4, color: RED }]
  /** The colour each letter is seen in: the last thing that painted it, less the blurs. A hollow one is seen by its outline. */
  const seen = (drawn: Drawn[]): Record<string, string> => {
    const out: Record<string, string> = {}
    for (const op of ['strokeText', 'fillText'] as const) {
      for (const d of drawn) if (d.op === op && d.shadow === '') for (const letter of d.what.toLowerCase().replace(/ /g, '')) out[letter] = d.colour
    }
    return out
  }
  const hollow = (id: string | undefined): boolean => textStyleById(id)?.base.fill.kind === 'none'
  /** So many characters on from there, at the size these cards are set in: 96 px. */
  const after = (left: number, characters: number): number => Math.round((left + characters * 96 * 0.6) * 1e4) / 1e4

  for (const [when, move, clock] of CLOCKS) {
    it(`${when}: is the word it was given to, whatever the style and whichever word is lit, and no other word is`, () => {
      for (const styleId of STYLES) {
        for (const highlight of [undefined, { word: 1, color: '#ffd400', scale: 1.2 }, { word: 0, color: '#ffd400' }]) {
          const what = `${named(styleId)}, lit ${highlight?.word ?? 'none'}`
          const plain = seen(draw({ content, styleId, highlight, ...move }, clock))
          const drawn = draw({ content, styleId, highlight, wordColors, ...move }, clock)
          const now = seen(drawn)
          const letters = Object.keys(plain)
          expect(Object.keys(now).sort(), what).toEqual(letters.sort())
          for (const letter of letters) {
            const wanted = 'def'.includes(letter) ? BLUE : 'mno'.includes(letter) ? RED : plain[letter]
            expect(now[letter], `${what}: ${letter}`).toBe(wanted)
          }
        }
      }
    })
  }

  it('the row stays whole: its bar, its rule, its outline, its depth and its ghosts are the ones it has', () => {
    for (const styleId of STYLES) {
      // A style whose one word differs is drawn word by word with or without a colour.
      const whole = (drawn: Drawn[]): Drawn[] =>
        drawn.filter((d) => d.op === 'fill' || d.op === 'stroke' || (d.op === 'strokeText' && !hollow(styleId)))
      expect(whole(draw({ content, styleId, stroke: 0.05, wordColors })), named(styleId)).toEqual(whole(draw({ content, styleId, stroke: 0.05 })))
    }
    // One bar and one rule a row, as ever.
    expect(draw({ content, styleId: 'highlight-bar', wordColors }).filter((d) => d.op === 'fill')).toHaveLength(2)
    expect(draw({ content, styleId: 'underline', wordColors }).filter((d) => d.op === 'stroke')).toHaveLength(2)
  })

  it('nothing moves: each run begins where its words stood, in every alignment', () => {
    for (const align of ['left', 'center', 'right'] as const) {
      const [row] = draw({ content: 'abc def ghi', align, shadow: 0 })
      expect(draw({ content: 'abc def ghi', align, shadow: 0, wordColors: [{ word: 1, color: BLUE }] }).map((d) => [d.what, d.left, d.colour])).toEqual([
        ['abc', row.left, DEFAULT_TEXT.color],
        ['def', after(row.left, 4), BLUE],
        ['ghi', after(row.left, 8), DEFAULT_TEXT.color]
      ])
    }
    // Neighbours of one colour are one run.
    expect(draw({ content: 'abc def ghi', shadow: 0, wordColors: [{ word: 0, color: BLUE }, { word: 1, color: BLUE }] }).map((d) => d.what)).toEqual(['abc def', 'ghi'])
  })

  it('a plain card’s soft shadow is drawn from letters of the word’s own colour: the card’s would show as a pale edge', () => {
    const shadows = draw({ content, wordColors }).filter((d) => d.shadow !== '')
    expect(shadows.map((d) => [d.what, d.colour])).toEqual([['abc', DEFAULT_TEXT.color], ['def', BLUE], ['ghi', DEFAULT_TEXT.color], ['jkl', DEFAULT_TEXT.color], ['mno', RED]])
  })

  it('a wrapped card counts on: the word is the same one wherever the row broke, and past the last there is none', () => {
    const words = Array.from({ length: 12 }, (_, i) => `word${String.fromCharCode(97 + i)}`)
    const drawn = draw({ content: words.join(' '), shadow: 0, wordColors: [{ word: 7, color: BLUE }, { word: 40, color: RED }] })
    expect(new Set(drawn.map((d) => d.y)).size, 'rows').toBeGreaterThan(2)
    expect(drawn.filter((d) => d.colour === BLUE).map((d) => d.what)).toEqual(['wordh'])
    expect(drawn.some((d) => d.colour === RED)).toBe(false)
    // An empty line between has no words to count.
    expect(draw({ content: 'one\n\ntwo', shadow: 0, wordColors: [{ word: 1, color: BLUE }] }).filter((d) => d.colour === BLUE).map((d) => d.what)).toEqual(['two'])
  })

  it('from the right in a right-to-left row; one that mixes the directions keeps the card’s colour, moving or not', () => {
    const hebrew = 'אבג דהוז חט'
    const [row] = draw({ content: hebrew, shadow: 0 })
    const [first, rest] = draw({ content: hebrew, shadow: 0, wordColors: [{ word: 0, color: BLUE }] })
    expect([first.what, first.colour, first.left]).toEqual(['אבג', BLUE, after(row.left, 8)])
    expect([rest.what, rest.left]).toEqual(['דהוז חט', row.left])
    for (const [, move, clock] of CLOCKS) {
      expect(draw({ content: 'אבג Reels חט', ...move, wordColors: [{ word: 0, color: BLUE }] }, clock).some((d) => d.colour === BLUE)).toBe(false)
    }
  })

  /*
   * A canvas lays a mark at the end of a right-to-left row at its other end,
   * and digits of ours at the start at its left. Cut into runs such a row came
   * apart: red letters beside their own black outline, and the mark in among
   * the words. Which signs do and do not was measured in Chromium, a row's runs
   * in the card's colour laid over the row in one call.
   */
  it.each([
    ['an exclamation mark', 'مرحبا بالعالم الجميل!'],
    ['a full stop', 'שלום עולם יפה.'],
    ['a comma', 'שלום, עולם יפה'],
    ['the Arabic comma', 'مرحبا، بالعالم الجميل'],
    ['a hash', '#مرحبا بالعالم الجميل'],
    ['quotes', '"مرحبا" بالعالم الجميل'],
    ['a dash', 'שלום - עולם יפה'],
    ['an emoji', 'مرحبا بالعالم 🚀'],
    ['digits', '50 שקל בלבד'],
    ['Persian digits', '۵۰ تومان فقط'],
    ['a per cent sign', 'خصم اليوم ٥٠٪']
  ])('a right-to-left row with %s in it stays in one piece, in the card’s colour; all of it in one colour it takes', (_what, content) => {
    // Small enough to stay one row: a row of one word is one colour whatever is in it.
    const plain = { content, size: 0.03, shadow: 0, stroke: 0.05 }
    const all = content.split(' ').map((_word, word) => ({ word, color: BLUE }))
    for (const own of all) expect(draw({ ...plain, wordColors: [own] })).toEqual(draw(plain))
    expect(draw({ ...plain, wordColors: all })).toEqual(draw({ ...plain, color: BLUE }))
  })

  it.each([
    ['vowel signs', 'مَرْحَبًا بِالعَالَمِ'],
    ['a stretched word', 'مرحـــبا بالعالم'],
    ['the Arabic question mark', 'مرحبا بالعالم؟'],
    ['the Arabic semicolon', 'مرحبا؛ بالعالم'],
    ['the Urdu full stop', 'یہ کتاب۔'],
    ['a joiner', 'این می‌خواهم'],
    ['a maqaf', 'בית־ספר יפה'],
    ['gershayim', 'צה״ל יפה'],
    ['Arabic digits', '٥٠ ريال'],
    ['Arabic digits with a decimal sign', 'فقط ٥٠٫٥']
  ])('but %s stand in their turn, and each word has its colour', (_what, content) => {
    for (const word of [0, 1]) {
      const other = draw({ content, size: 0.03, shadow: 0 })
      const drawn = draw({ content, size: 0.03, shadow: 0, wordColors: [{ word, color: BLUE }] })
      expect(drawn.filter((d) => d.colour === BLUE).map((d) => d.what)).toEqual([content.split(' ')[word]])
      // The first word is the one on the right.
      expect(drawn.find((d) => d.what === content.split(' ')[1])!.left).toBe(other[0].left)
    }
  })
})

describe('a glow', () => {
  const content = 'abc def\nghi jkl'
  const GLOW = '#123456'
  const OWN = 'rgba(18,52,86,'
  const glows = (drawn: Drawn[]): Drawn[] => drawn.filter((d) => d.shadow.startsWith(OWN))

  for (const [when, move, clock] of CLOCKS) {
    it(`${when}: is under everything else the card draws, its bars included, in every style`, () => {
      for (const styleId of STYLES) {
        for (const highlight of [undefined, { word: 1, color: '#ffd400', scale: 1.2 }]) {
          const what = `${named(styleId)}, lit ${highlight?.word ?? 'none'}`
          const drawn = draw({ content, styleId, highlight, glow: 0.49, glowColor: GLOW, ...move }, clock)
          const mine = glows(drawn)
          // Some of every row glows, and in the middle of a move whatever has begun to come in.
          expect(new Set(mine.map((d) => d.y)).size, what).toBe(2)
          expect(drawn.slice(0, mine.length), what).toEqual(mine)
          expect(drawn.length, what).toBeGreaterThan(mine.length)
        }
      }
    })
  }

  it('is the same under words that move whole once they have arrived as under the words at rest', () => {
    for (const styleId of STYLES) {
      const look = { content, styleId, glow: 0.49, glowColor: GLOW, align: 'left' as const }
      expect(draw({ ...look, animationId: 'fade' }, { frame: 60, fps: 30 }), named(styleId)).toEqual(draw(look))
    }
  })

  it('is never a filled letter where the letters are hollow: it is their outline’s', () => {
    const empty = TEXT_STYLES.filter((s) => s.base.fill.kind === 'none')
    expect(empty.length).toBeGreaterThan(1)
    for (const { id } of empty) {
      for (const [when, move, clock] of CLOCKS) {
        const first = glows(draw({ content, styleId: id, glow: 0.49, glowColor: GLOW, ...move }, clock))
        const top = Math.min(...first.map((d) => d.y))
        const row = first.filter((d) => d.y === top)
        expect(new Set(row.map((d) => d.op)), `${id}, ${when}`).toEqual(new Set(['strokeText']))
        expect(row.every((d) => d.lineWidth > 0)).toBe(true)
      }
    }
  })

  it('is laid on three times where the style says nothing else: once is far too faint to be seen as one', () => {
    for (const styleId of [NONE, 'clean', 'hollow']) {
      const drawn = glows(draw({ content: 'abc', styleId, glow: 0.49, glowColor: GLOW }))
      expect(drawn, named(styleId)).toHaveLength(3)
    }
  })

  it('under everything else also when only a word’s colour is the card’s own: a red word’s glow would fall on the row above', () => {
    for (const styleId of ['white-glow', 'flames']) {
      const own = textStyleById(styleId)!.base.glow!
      const isGlow = (d: Drawn): boolean => d.shadow.includes(`,${own.opacity}) `) && d.shadow.endsWith(' 0 0')
      const kinds = draw({ content, styleId, wordColors: [{ word: 2, color: '#ff2020' }] }).map(isGlow)
      expect(kinds.filter(Boolean).length, styleId).toBeGreaterThan(2)
      expect(kinds.lastIndexOf(true), styleId).toBe(kinds.filter(Boolean).length - 1)
      expect(kinds.length, styleId).toBeGreaterThan(kinds.filter(Boolean).length)
    }
  })

  it('is as strong as it says: laid on twice, so the root of it, and from nought nothing', () => {
    for (const styleId of STYLES) {
      for (const glow of [0.01, 0.25, 0.49, 1]) {
        for (const d of glows(draw({ content, styleId, glow, glowColor: GLOW }))) {
          expect(d.shadow, named(styleId)).toContain(`${OWN}${Math.sqrt(glow)})`)
          expect(d.colour).toBe(`${OWN}${Math.sqrt(glow)})`)
        }
      }
      const off = draw({ content, styleId, glow: 0, glowColor: GLOW })
      expect(glows(off), named(styleId)).toEqual([])
      // And the style's own with it: what is left has no glow of any colour, only what falls or lies behind.
      const bare = textStyleById(styleId)
      const own = [bare?.base.glow, bare?.accent?.glow].flatMap((g) => (g ? [`rgba(${[1, 3, 5].map((i) => parseInt(g.color.slice(i, i + 2), 16)).join(',')},${g.opacity})`] : []))
      for (const d of off) for (const colour of own) expect(d.shadow, named(styleId)).not.toContain(colour)
    }
  })

  it('round a word shrunk to fit is as wide as that word asks, not the size it was typed at', () => {
    for (const styleId of [NONE, 'white-glow']) {
      const drawn = glows(draw({ content: 'Donaudampfschifffahrt', size: 0.2, styleId, glow: 0.49, glowColor: GLOW }))
      expect(drawn.length).toBeGreaterThan(0)
      for (const d of drawn) {
        const px = Number(/([\d.]+)px/.exec(d.font)![1])
        expect(px).toBeLessThan(200)
        expect(Number(d.shadow.split(') ')[1].split(' ')[0]), named(styleId)).toBeCloseTo(px * 0.5, 3)
      }
    }
  })

  it('its colour: the card’s own for every word, else each word’s, else the style’s, else the letters’', () => {
    const lit = (over: Partial<TextSpec>): Record<string, string> =>
      Object.fromEntries(draw({ content: 'abc def', shadow: 0, glow: 1, ...over }).filter((d) => d.shadow !== '' && d.colour.endsWith(',1)')).flatMap((d) => d.what.split(' ').map((w) => [w.toLowerCase(), d.colour])))
    const wordColors = [{ word: 1, color: '#2f6bff' }]
    expect(lit({ wordColors, color: '#ffffff' })).toEqual({ abc: 'rgba(255,255,255,1)', def: 'rgba(47,107,255,1)' })
    expect(lit({ wordColors, glowColor: GLOW })).toEqual({ abc: `${OWN}1)`, def: `${OWN}1)` })
    expect(lit({ styleId: 'neon-green', wordColors })).toEqual({ abc: 'rgba(99,217,47,1)', def: 'rgba(47,107,255,1)' })
    // Gold's ramp stands for its letters when its glow does not: a ramp's second stop.
    expect(lit({ styleId: 'gradient-sunset' })).toEqual({ abc: 'rgba(244,119,44,1)', def: 'rgba(244,119,44,1)' })
    expect(lit({ styleId: 'hollow-accent' })).toEqual({ abc: 'rgba(255,255,255,1)', def: 'rgba(255,255,255,1)' })
  })

  it('a word’s own colour takes the place of the style’s glow with no Glow set, and leaves its neighbours theirs', () => {
    const drawn = draw({ content: 'abc def', styleId: 'white-glow', wordColors: [{ word: 1, color: '#2f6bff' }] }).filter((d) => d.shadow.includes(',0.5) 48'))
    expect(new Set(drawn.map((d) => `${d.what} ${d.colour}`))).toEqual(new Set(['abc rgba(255,255,255,0.5)', 'def rgba(47,107,255,0.5)']))
  })

  it('the slider’s number for a style is of the glow it draws, in its accent alone as well, and 0 only for a style with none', () => {
    let some = 0
    for (const { id, base, accent } of TEXT_STYLES) {
      // Two rows of two words: a second line and a one-word accent are both there.
      const colours = new Set([base.glow, accent?.glow].flatMap((g) => (g ? [g.color] : [])))
      const drawsOne = draw({ content, styleId: id }).some((d) => [...colours].some((c) => d.shadow.startsWith(`rgba(${[1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16)).join(',')},`)))
      expect(Math.round(styleGlow(id) * 100) > 0, id).toBe(drawsOne)
      if (drawsOne) some++
    }
    expect(some).toBe(21)
    expect(styleGlow(undefined)).toBe(0)
    expect(styleGlow('neon-green')).toBeCloseTo(0.4225, 6)
    expect(styleGlow('ocean-word')).toBeCloseTo(0.2025, 6)
  })

  it('the well beside it shows the colour it has', () => {
    expect(glowColour(spec({ color: '#abcdef' }))).toBe('#abcdef')
    expect(glowColour(spec({ styleId: 'neon-green' }))).toBe('#63d92f')
    expect(glowColour(spec({ styleId: 'ocean-word' }))).toBe('#37a8e8')
    expect(glowColour(spec({ styleId: 'hollow' }))).toBe('#ffffff')
    expect(glowColour(spec({ styleId: 'neon-green', glowColor: GLOW }))).toBe(GLOW)
  })
})

describe('a word that is another clip’s shape', () => {
  it('is its letters alone, whatever colours and glow it had: the same as without them, in every style, still and moving', () => {
    for (const styleId of STYLES) {
      for (const [when, move, clock] of CLOCKS) {
        const look = { content: 'abc def\nghi jkl', styleId, ...move }
        expect(draw({ ...look, glow: 0.7, glowColor: '#123456', wordColors: [{ word: 1, color: '#2f6bff' }] }, clock, true), `${named(styleId)}, ${when}`).toEqual(draw(look, clock, true))
      }
    }
  })
})
