import { describe, expect, it } from 'vitest'
import { cardColour, cardGradient, gradientEnds, isCardColour, lookKey, sameLook, secondColour } from '@shared/render/cardColour'
import { gradientVector } from '@shared/render/textStyle'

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
      { ...mixed, gradient: { ...mixed.gradient, angle: 90 } }
    ]
    for (const other of others) {
      expect(sameLook(mixed, other), JSON.stringify(other)).toBe(false)
      expect(sameLook(other, mixed), JSON.stringify(other)).toBe(false)
    }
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
