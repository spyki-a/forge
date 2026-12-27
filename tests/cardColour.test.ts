import { describe, expect, it } from 'vitest'
import { cardColour, cardGradient, glowColour, glowFrom, gradientEnds, isCardColour, lookKey, sameLook, secondColour } from '@shared/render/cardColour'
import { GLOW_COLOURS, MIXED_COLOURS } from '@shared/render/cardColours'
import { CARD_SHAPES } from '@shared/render/cardShape'
import { gradientVector } from '@shared/render/textStyle'
import type { CardGradient, CardRound } from '@shared/timeline'

/*
 * The one door a colour card's colours pass (UI round 1, build 2): the project
 * reader, 'titles:solid' and buildSolidSvg all ask this file, so what it lets
 * through is what can reach a drawing.
 */

describe('cardGradient', () => {
  it('gives a good one back as it is, with two stops or three', () => {
    expect(cardGradient({ to: '#0000ff', angle: 45 })).toEqual({ to: '#0000ff', angle: 45 })
    expect(cardGradient({ to: '#0000FF', via: '#00ff00', angle: 0 })).toEqual({ to: '#0000FF', via: '#00ff00', angle: 0 })
  })

  it('is nothing without a strict six-digit last colour', () => {
    const bad: unknown[] = [
      undefined, null, 0, 'x', '#0000ff', true, [], [{ to: '#0000ff', angle: 0 }], {}, { angle: 45 },
      ...[7, null, '', 'blue', '#00f', '#0000f', '#0000ff80', '0000ff', ' #0000ff', '#0000ff\n', '#0000gg', 'url(http://x)', '"/><image href="http://x"/>', ['#0000ff']]
        .map((to) => ({ to, angle: 45 }))
    ]
    for (const value of bad) expect(cardGradient(value), JSON.stringify(value)).toBeNull()
  })

  it('leaves a bad middle colour out, and keeps the two ends', () => {
    for (const via of [7, null, '#0f0', 'url(#x)', '"/><script/>', undefined]) {
      const got = cardGradient({ to: '#0000ff', via, angle: 45 })
      expect(got, String(via)).toEqual({ to: '#0000ff', angle: 45 })
      expect(Object.keys(got!), String(via)).not.toContain('via')
    }
  })

  it('wraps the angle into one turn, and takes 90 for what is no number', () => {
    const angleOf = (angle: unknown): number => cardGradient({ to: '#0000ff', angle })!.angle
    expect([0, 45, 359.5, 360, 450, -45, -720, -1e-20].map(angleOf)).toEqual([0, 45, 359.5, 0, 90, 315, 0, 0])
    expect(['45', NaN, Infinity, -Infinity, null, undefined, {}].map(angleOf)).toEqual([90, 90, 90, 90, 90, 90, 90])
  })

  it('builds a new object of the three keys, whatever else the value carries', () => {
    const value = { to: '#0000ff', via: '#00ff00', angle: 45, href: 'http://x', stops: ['#fff'] }
    const got = cardGradient(value)!
    expect(got).not.toBe(value)
    expect(Object.keys(got).sort()).toEqual(['angle', 'to', 'via'])
  })

  const MIX = { to: '#0000ff', angle: 45 }
  const roundOf = (round: unknown): CardRound | undefined => cardGradient({ ...MIX, round })!.round

  it('gives a good glow back as it is, as a new object of its four keys', () => {
    const round = { x: 0.25, y: 1, size: 1.4, centre: 'from', href: 'http://x' }
    const got = roundOf(round)!
    expect(got).toEqual({ x: 0.25, y: 1, size: 1.4, centre: 'from' })
    expect(got).not.toBe(round)
    // Beside it the mix is what it was.
    expect(cardGradient({ ...MIX, via: '#00ff00', round })).toEqual({ ...MIX, via: '#00ff00', round: got })
  })

  it('holds a glow’s numbers inside their bounds, and takes the ready ones for what is no number', () => {
    expect(roundOf({ x: -3, y: 7, size: 99, centre: 'to' })).toEqual({ x: 0, y: 1, size: 2, centre: 'to' })
    expect(roundOf({ x: 1.0001, y: -0.0001, size: 0, centre: 'to' })).toEqual({ x: 1, y: 0, size: 0.1, centre: 'to' })
    for (const bad of [undefined, null, NaN, Infinity, -Infinity, '0.2', '"/><image/>', {}, [0.2], true]) {
      expect(roundOf({ x: bad, y: bad, size: bad, centre: 'to' }), String(bad)).toEqual({ x: 0.5, y: 0.5, size: 0.8, centre: 'to' })
    }
    // Each alone: one bad number moves nothing else.
    expect(roundOf({ x: 'x', y: 0.1, size: 0.3, centre: 'from' })).toEqual({ x: 0.5, y: 0.1, size: 0.3, centre: 'from' })
  })

  it('takes a missing or a bad centre for the last colour', () => {
    for (const centre of [undefined, null, 'middle', 'From', 7, ['from']]) expect(roundOf({ x: 0, y: 0, size: 1, centre })!.centre, String(centre)).toBe('to')
  })

  it('leaves a glow that is no object out, and the card is a straight mix', () => {
    for (const round of [undefined, null, true, 1, 'round', [], [{ x: 0 }]]) {
      const got = cardGradient({ ...MIX, round })
      expect(got, String(round)).toEqual(MIX)
      expect(Object.keys(got!), String(round)).not.toContain('round')
    }
  })
})

describe('cardColour', () => {
  it('keeps a colour in three, six or eight digits, and makes anything else black', () => {
    for (const good of ['#fff', '#2663e9', '#2663E9', '#ff000080']) {
      expect(isCardColour(good), good).toBe(true)
      expect(cardColour(good), good).toBe(good)
    }
    for (const bad of ['red', '', '#ffff', '#12', '#2663e', '2663e9', '#2663e9\n', 'none', 'url(#x)', '"/><image/>', 7, null, undefined, ['#fff']]) {
      expect(isCardColour(bad), String(bad)).toBe(false)
      expect(cardColour(bad), String(bad)).toBe('#000000')
    }
  })
})

describe('gradientEnds, on the unit square', () => {
  it('runs edge to edge and corner to corner in the dock’s four directions', () => {
    expect(gradientEnds(0)).toEqual({ x1: 0, y1: 0.5, x2: 1, y2: 0.5 })
    expect(gradientEnds(45)).toEqual({ x1: 0, y1: 0, x2: 1, y2: 1 })
    expect(gradientEnds(90)).toEqual({ x1: 0.5, y1: 0, x2: 0.5, y2: 1 })
    expect(gradientEnds(135)).toEqual({ x1: 1, y1: 0, x2: 0, y2: 1 })
    // And back the other way.
    expect(gradientEnds(180)).toEqual({ x1: 1, y1: 0.5, x2: 0, y2: 0.5 })
    expect(gradientEnds(225)).toEqual({ x1: 1, y1: 1, x2: 0, y2: 0 })
  })

  it('turns the way the text styles’ gradients turn', () => {
    for (const angle of [0, 90, 180, 270]) {
      const v = gradientVector(angle, 1, 1)
      const ends = gradientEnds(angle)
      expect(ends.x1, String(angle)).toBeCloseTo(v.x0 + 0.5, 6)
      expect(ends.y1, String(angle)).toBeCloseTo(v.y0 + 0.5, 6)
      expect(ends.x2, String(angle)).toBeCloseTo(v.x1 + 0.5, 6)
      expect(ends.y2, String(angle)).toBeCloseTo(v.y1 + 0.5, 6)
    }
  })
})

describe('sameLook', () => {
  const mixed = { color: '#ff0000', gradient: { to: '#0000ff', via: '#00ff00', angle: 45 } }

  it('compares by contents, a letter’s case and a whole turn aside', () => {
    expect(sameLook(mixed, structuredClone(mixed))).toBe(true)
    expect(sameLook(mixed, { color: '#FF0000', gradient: { to: '#0000FF', via: '#00FF00', angle: 405 } })).toBe(true)
    expect(sameLook({ color: '#ff0000' }, { color: '#ff0000', gradient: undefined })).toBe(true)
  })

  it('tells apart each thing that is drawn', () => {
    const others = [
      { ...mixed, color: '#fe0000' },
      { color: '#ff0000' },
      { ...mixed, gradient: { ...mixed.gradient, to: '#0000fe' } },
      { ...mixed, gradient: { ...mixed.gradient, via: '#00fe00' } },
      { ...mixed, gradient: { to: '#0000ff', angle: 45 } },
      { ...mixed, gradient: { ...mixed.gradient, angle: 90 } },
      { ...mixed, gradient: { ...mixed.gradient, round: { x: 0.5, y: 0.5, size: 0.8, centre: 'to' as const } } }
    ]
    for (const other of others) {
      expect(sameLook(mixed, other), JSON.stringify(other)).toBe(false)
      expect(sameLook(other, mixed), JSON.stringify(other)).toBe(false)
    }
  })

  it('tells apart a glow that was moved, resized or turned inside out, and not a bad number from the one drawn for it', () => {
    const round: CardRound = { x: 0.5, y: 0.5, size: 0.8, centre: 'to' }
    const glow = (more: object): { color: string; gradient: CardGradient } => ({ ...mixed, gradient: { ...mixed.gradient, round: { ...round, ...more } } })
    for (const more of [{ x: 0.51 }, { y: 0.51 }, { size: 0.81 }, { centre: 'from' }]) expect(sameLook(glow({}), glow(more)), JSON.stringify(more)).toBe(false)
    expect(sameLook(glow({}), glow({}))).toBe(true)
    expect(sameLook(glow({}), glow({ x: 'x', centre: 'middle' }))).toBe(true)
  })
})

describe('sameLook and a shape', () => {
  it('tells a ground from a circle of its colour, and one stroke from another', () => {
    const red = { color: '#e5281e' }
    expect(sameLook(red, { ...red, shape: CARD_SHAPES.circle })).toBe(false)
    expect(sameLook({ ...red, shape: CARD_SHAPES.brush }, { ...red, shape: { ...CARD_SHAPES.brush, seed: 4 } })).toBe(false)
    expect(sameLook({ ...red, shape: CARD_SHAPES.burst }, { ...red, shape: { ...CARD_SHAPES.burst } })).toBe(true)
  })
})

describe('glowFrom', () => {
  const light = (hex: string): number => 0.299 * parseInt(hex.slice(1, 3), 16) + 0.587 * parseInt(hex.slice(3, 5), 16) + 0.114 * parseInt(hex.slice(5, 7), 16)
  /** The Trimmer's own two writes, without the rest of the dock (colourCardDock.test.tsx presses the buttons). */
  const pressRound = (g: CardGradient, color: string): CardGradient => ({ ...g, round: glowFrom(color, g.to) })
  const pressArrow = ({ round: _, ...straight }: CardGradient, angle: number): CardGradient => ({ ...straight, angle })

  it('puts the lighter end of every ready mix in the middle of the card', () => {
    for (const { name, color, gradient } of MIXED_COLOURS) {
      const round = glowFrom(color, gradient.to)
      expect(round, name).toEqual({ x: 0.5, y: 0.5, size: 0.8, centre: light(color) > light(gradient.to) ? 'from' : 'to' })
      const [middle, edge] = [glowColour(color, { ...gradient, round }, 0), glowColour(color, { ...gradient, round }, 1)]
      expect(light(`#${middle.map((v) => v.toString(16).padStart(2, '0')).join('')}`), name).toBeGreaterThanOrEqual(
        light(`#${edge.map((v) => v.toString(16).padStart(2, '0')).join('')}`)
      )
    }
    // Both ends are met with, so neither answer is the only one.
    expect(new Set(MIXED_COLOURS.map((m) => glowFrom(m.color, m.gradient.to).centre))).toEqual(new Set(['from', 'to']))
  })

  it('reads a colour of three or eight digits', () => {
    expect(glowFrom('#fff', '#000000').centre).toBe('from')
    expect(glowFrom('#ffffff80', '#000000').centre).toBe('from')
    expect(glowFrom('#000', '#010101').centre).toBe('to')
  })

  it('through all five directions and back is the start, for every ready mix and for ones a person made', () => {
    const made = [
      { name: 'light first', color: '#fff', gradient: { to: '#101010', via: '#c02030', angle: 45 } },
      { name: 'dark first', color: '#101010', gradient: { to: '#fefefe', angle: 135 } },
      { name: 'a middle lighter than both', color: '#203040', gradient: { to: '#302010', via: '#ffffff', angle: 0 } }
    ]
    for (const { name, color, gradient } of [...MIXED_COLOURS, ...made]) {
      let mix: CardGradient = gradient
      for (const angle of [0, 45, 90, 135]) {
        mix = pressRound(mix, color)
        expect([mix.to, mix.via], name).toEqual([gradient.to, gradient.via])
        mix = pressArrow(mix, angle)
      }
      mix = pressArrow(pressRound(mix, color), gradient.angle)
      expect(sameLook({ color, gradient: mix }, { color, gradient }), name).toBe(true)
      expect(mix, name).toStrictEqual(gradient)
    }
  })
})

describe('glowColour', () => {
  const round: CardRound = { x: 0.5, y: 0.5, size: 0.8, centre: 'to' }

  it('is the centre’s own colour in the middle, and the other’s from where the glow ends', () => {
    for (const [centre, middle, around] of [['to', [0, 0, 255], [255, 0, 0]], ['from', [255, 0, 0], [0, 0, 255]]] as const) {
      const mix: CardGradient = { to: '#0000ff', angle: 90, round: { ...round, centre } }
      expect(glowColour('#ff0000', mix, 0), centre).toEqual(middle)
      for (const t of [1, 1.5, 40]) expect(glowColour('#ff0000', mix, t), `${centre} ${t}`).toEqual(around)
    }
  })

  it('goes one way all the way out, flat at both ends, through its middle colour half way', () => {
    const at = (t: number): number => glowColour('#000000', { to: '#ffffff', angle: 90, round }, t)[0]
    const down = Array.from({ length: 101 }, (_, i) => at(i / 100))
    down.slice(1).forEach((v, i) => expect(v, String(i)).toBeLessThan(down[i]))
    expect(255 - at(0.05)).toBeLessThan(2.5)
    expect(at(0.95)).toBeLessThan(2.5)
    // (1 - t²)³ is a half here.
    const half = Math.sqrt(1 - Math.cbrt(0.5))
    expect(at(half)).toBeCloseTo(127.5, 6)
    const three = glowColour('#000000', { to: '#ffffff', via: '#ff0000', angle: 90, round }, half)
    ;[255, 0, 0].forEach((v, i) => expect(three[i], String(three)).toBeCloseTo(v, 6))
  })
})

describe('lookKey', () => {
  it('is empty for a flat card, and for one whose gradient is not one', () => {
    expect(lookKey({})).toEqual([])
    expect(lookKey({ gradient: undefined })).toEqual([])
    expect(lookKey({ gradient: { to: 'blue', angle: 45 } })).toEqual([])
  })

  it('holds the last colour, the middle one or null, and the angle', () => {
    expect(lookKey({ gradient: { to: '#0000ff', angle: 45 } })).toEqual(['#0000ff', null, 45])
    expect(lookKey({ gradient: { to: '#0000ff', via: '#00ff00', angle: 90 } })).toEqual(['#0000ff', '#00ff00', 90])
    // No straight card of the tile gains a thing: a kept picture is found by this.
    for (const { gradient } of MIXED_COLOURS) expect(lookKey({ gradient })).toHaveLength(3)
  })

  it('and for a glow where it is, how far it reaches and which end is in the middle', () => {
    expect(lookKey({ gradient: { to: '#0000ff', angle: 90, round: { x: 0.25, y: 0, size: 1.4, centre: 'from' } } })).toEqual(['#0000ff', null, 90, 'round', 0.25, 0, 1.4, 'from'])
    expect(new Set(GLOW_COLOURS.map((c) => JSON.stringify([c.color, ...lookKey(c)]))).size).toBe(GLOW_COLOURS.length)
  })

  it('and for a shape its kind and every number of it, after the colours', () => {
    expect(lookKey({ shape: { kind: 'circle' } })).toEqual(['shape', 'circle'])
    expect(lookKey({ gradient: { to: '#0000ff', angle: 45 }, shape: { kind: 'brush', ratio: 5, seed: 3 } })).toEqual(['#0000ff', null, 45, 'shape', 'brush', 5, 3])
    // A shape that is none is the whole card, under the name it always had.
    expect(lookKey({ shape: { kind: 'heart' } as never })).toEqual([])
    const dots = CARD_SHAPES.fade
    const each = [
      undefined, CARD_SHAPES.circle, CARD_SHAPES.round, { ...CARD_SHAPES.round, ratio: 2 }, { ...CARD_SHAPES.round, radius: 0.2 }, CARD_SHAPES.burst, { ...CARD_SHAPES.burst, points: 12 }, { ...CARD_SHAPES.burst, deep: 0.7 },
      CARD_SHAPES.brush, { ...CARD_SHAPES.brush, ratio: 4 }, { ...CARD_SHAPES.brush, seed: 11 }, dots, { ...dots, ratio: 2 }, { ...dots, cell: 0.02 }, { ...dots, from: 0.1 }, { ...dots, to: 0.5 }, { ...dots, way: 'up' as const }
    ]
    expect(new Set(each.map((shape) => JSON.stringify(lookKey({ shape })))).size).toBe(each.length)
  })
})

describe('secondColour', () => {
  const light = (hex: string): number => [1, 3, 5].reduce((sum, i) => sum + parseInt(hex.slice(i, i + 2), 16), 0)

  it('goes half way to white from a dark colour and half way to black from a light one', () => {
    expect(secondColour('#000000')).toBe('#808080')
    expect(secondColour('#ffffff')).toBe('#808080')
    expect(light(secondColour('#0f1f47'))).toBeGreaterThan(light('#0f1f47'))
    expect(light(secondColour('#fdeeb0'))).toBeLessThan(light('#fdeeb0'))
  })

  it('is always a colour a gradient may end on, whatever the card holds', () => {
    for (const color of ['#000', '#fff', '#2663e9', '#ff000080', 'red', '']) {
      const to = secondColour(color)
      expect(cardGradient({ to, angle: 90 }), color).toEqual({ to, angle: 90 })
    }
    expect(secondColour('#fff')).toBe(secondColour('#ffffff'))
  })
})
