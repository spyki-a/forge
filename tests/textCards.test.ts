import { describe, expect, it } from 'vitest'
import { DEFAULT_TEXT, type TextSpec } from '@shared/timeline'
import { PLAIN_TEXT_CARD, textCardSpec, textForStyle } from '@shared/render/textCards'
import { drawTextOnto } from '@shared/render/textPaint'
import { TEXT_STYLES, type TextStyle } from '@shared/render/textStyle'

/*
 * The Text tile's cards (UI round 1): the words a style's clip gets, and what
 * its card draws. The default 'YOUR TEXT' hides two kinds of style: one that
 * paints its second line differently (there is one line), and one that paints a
 * word of a row differently (in a tall project the words wrap to a word a row).
 */

const scoped = (s: TextStyle): boolean => s.accentScope === 'lastWord' || s.accentScope === 'firstWord'
const WORD = TEXT_STYLES.filter((s) => s.accent && scoped(s))
const LINE = TEXT_STYLES.filter((s) => s.accent && !scoped(s))
const ONE_LOOK = TEXT_STYLES.filter((s) => !s.accent)

/** The project shapes, and one of each tall and wide size. */
const CANVASES = [
  [1920, 1080],
  [1080, 1920],
  [1080, 1080],
  [1080, 1350]
] as const

/** Arial Black's advances over its em of 2048, read from the font's own file: the widest face these words are drawn in. */
const ARIAL_BLACK: Record<string, number> = { Y: 1593, O: 1706, U: 1706, R: 1593, ' ': 683, T: 1479, E: 1479, X: 1593 }

interface Drawn {
  text: string
  y: number
  px: number
  fill: string
}

/** A 2D context as wide as Arial Black, that remembers each word drawn and counts the rules drawn. */
function recorder(): { ctx: CanvasRenderingContext2D; drawn: Drawn[]; rules: () => number } {
  const drawn: Drawn[] = []
  let rules = 0
  let gradients = 0
  const state: Record<string, unknown> = { font: '10px x', letterSpacing: '0px', textAlign: 'left', globalAlpha: 1 }
  const saved: Record<string, unknown>[] = []
  const px = (): number => Number(/(\d+(?:\.\d+)?)px/.exec(String(state.font))![1])
  const calls: Record<string, (...args: never[]) => unknown> = {
    save: () => saved.push({ ...state }),
    restore: () => Object.assign(state, saved.pop()),
    measureText: (text: string) => ({
      width: [...text].reduce((sum, c) => sum + (ARIAL_BLACK[c] / 2048) * px() + parseFloat(String(state.letterSpacing)), 0)
    }),
    fillText: (text: string, _x: number, y: number) => drawn.push({ text, y, px: px(), fill: String(state.fillStyle) }),
    // Hollow letters are an outline and no fill.
    strokeText: (text: string, _x: number, y: number) => drawn.push({ text, y, px: px(), fill: 'outline' }),
    createLinearGradient: () => {
      const name = `gradient ${++gradients}`
      return { addColorStop: () => undefined, toString: () => name }
    },
    stroke: () => rules++
  }
  const ctx = new Proxy(state, {
    get: (_t, key: string) => (key in calls ? calls[key] : key in state ? state[key] : () => undefined),
    set: (_t, key: string, value) => {
      state[key] = value
      return true
    }
  }) as unknown as CanvasRenderingContext2D
  return { ctx, drawn, rules: () => rules }
}

/** What each word was last drawn with (its own fill comes after its glow, shadow and outline), and the rows they stand on. */
function wordsDrawn(spec: TextSpec, width: number, height: number) {
  const { ctx, drawn, rules } = recorder()
  drawTextOnto(ctx, spec, width, height)
  const last = (text: string): Drawn | undefined => drawn.filter((d) => d.text === text).at(-1)
  return { drawn, your: last('YOUR'), text: last('TEXT'), rules: rules(), rows: new Set(drawn.map((d) => d.y)).size }
}

/** The two words are drawn apart, on one row, in two paints (Struck out's second one is its rule). */
function expectOneWordPickedOut(spec: TextSpec, width: number, height: number, what: string): void {
  const { your, text, rules, rows } = wordsDrawn(spec, width, height)
  expect(your, what).toBeDefined()
  expect(text, what).toBeDefined()
  expect(rows, `${what}: one row`).toBe(1)
  expect(your!.fill !== text!.fill || rules === 1, `${what}: two paints`).toBe(true)
}

describe('the words a style’s clip gets', () => {
  it('has all three kinds of style to answer for', () => {
    expect(WORD.length).toBeGreaterThan(0)
    expect(LINE.length).toBeGreaterThan(0)
    expect(ONE_LOOK.length).toBeGreaterThan(0)
  })

  it('no style, Plain’s own id and one nobody knows are today’s words and size, with no style', () => {
    for (const [w, h] of CANVASES) {
      for (const id of [undefined, PLAIN_TEXT_CARD, 'no-such-style']) {
        const got = textForStyle(id, w, h)
        expect(got).toEqual({ content: DEFAULT_TEXT.content, size: DEFAULT_TEXT.size })
        expect('styleId' in got, String(id)).toBe(false)
      }
    }
    expect(TEXT_STYLES.map((s) => s.id)).not.toContain(PLAIN_TEXT_CARD)
  })

  it('a style that changes the second line gets two lines, at the size of today’s text', () => {
    for (const { id } of LINE) {
      expect(textForStyle(id, 1080, 1920), id).toEqual({ content: 'YOUR\nTEXT', size: DEFAULT_TEXT.size, styleId: id })
    }
  })

  it('every other style keeps today’s one line, and a one-look style its size', () => {
    for (const [w, h] of CANVASES) {
      for (const { id } of ONE_LOOK) expect(textForStyle(id, w, h), id).toEqual({ content: DEFAULT_TEXT.content, size: DEFAULT_TEXT.size, styleId: id })
      for (const { id } of WORD) expect(textForStyle(id, w, h), id).toMatchObject({ content: DEFAULT_TEXT.content, styleId: id })
    }
  })

  it('a one-word style is small enough for one row and no larger than today’s text', () => {
    const { id } = WORD[0]
    const size = (w: number, h: number): number => textForStyle(id, w, h).size
    expect(size(1920, 1080)).toBe(0.1)
    expect(size(1080, 1080)).toBe(0.1)
    expect(size(1080, 1350)).toBe(0.09)
    expect(size(1080, 1920)).toBe(0.06)
  })

  it('a one-word style’s word is picked out at every project shape, in the widest face', () => {
    for (const [w, h] of CANVASES) {
      for (const { id } of WORD) {
        expectOneWordPickedOut({ ...DEFAULT_TEXT, version: 1, ...textForStyle(id, w, h) }, w, h, `${id} at ${w}x${h}`)
      }
    }
  })
})

describe('what a style’s card draws', () => {
  it('is the clip it makes, but for the size: the same words, the same style, nothing else changed', () => {
    for (const id of [PLAIN_TEXT_CARD, ...TEXT_STYLES.map((s) => s.id)]) {
      const { size, ...card } = textCardSpec(id, 100, 50)
      const { size: clipSize, ...clip } = { ...DEFAULT_TEXT, version: 1, ...textForStyle(id, 1080, 1920) }
      expect(card, id).toEqual(clip)
      expect(size, id).toBeGreaterThan(clipSize)
    }
  })

  it('has letters of at least 9 px on a 100x50 card, a one-word style’s still on one row', () => {
    for (const { id } of WORD) {
      const { drawn } = wordsDrawn(textCardSpec(id, 100, 50), 100, 50)
      expect(Math.min(...drawn.map((d) => d.px)), id).toBeGreaterThanOrEqual(9)
    }
    // The box as the panel's widths give it: a 2:1 card inside its 1 px edge.
    for (let width = 96; width <= 148; width++) {
      const [w, h] = [width - 2, Math.round(width / 2) - 2]
      for (const { id } of WORD) expectOneWordPickedOut(textCardSpec(id, w, h), w, h, `${id} at ${w}x${h}`)
    }
  })

  it('shows a two-line style’s second line in its own paint', () => {
    for (const { id } of LINE) {
      const { your, text, rows } = wordsDrawn(textCardSpec(id, 100, 50), 100, 50)
      expect(rows, id).toBeGreaterThanOrEqual(2)
      expect(`${your?.fill} ${your?.px}`, id).not.toBe(`${text?.fill} ${text?.px}`)
    }
  })
})
