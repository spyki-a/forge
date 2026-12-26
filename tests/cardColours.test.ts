import { describe, expect, it } from 'vitest'
import { cardGradient } from '@shared/render/cardColour'
import { FLAT_COLOURS, GLOW_COLOURS, MIXED_COLOURS, cardColourById } from '@shared/render/cardColours'
import { LOOKS } from '@shared/render/looks'
import { TEXT_STYLES } from '@shared/render/textStyle'

/*
 * The Colour tile's colours (UI round 1). A colour may still change on the
 * owner's word, so this holds the set's shape and the few that something leans
 * on, never the whole list.
 */

describe('the flat colours', () => {
  it('are each a strict #rrggbb, with an id that is the name in plain words', () => {
    expect(FLAT_COLOURS.length).toBeGreaterThan(0)
    for (const { id, name, color } of FLAT_COLOURS) {
      expect(color, name).toMatch(/^#[0-9a-f]{6}$/)
      expect(name).toMatch(/^[A-Z][a-z]+( [a-z]+)*$/)
      expect(id, name).toBe(name.toLowerCase().replace(/ /g, '-'))
    }
  })

  it('have no id, name or colour twice', () => {
    for (const of of ['id', 'name', 'color'] as const) {
      const all = FLAT_COLOURS.map((c) => c[of])
      expect(new Set(all).size, of).toBe(all.length)
    }
  })

  it('fill whole rows of six', () => {
    expect(FLAT_COLOURS.length % 6).toBe(0)
  })

  it('begin with black, the card + Colour has always made, and hold white and the app’s own blue', () => {
    expect(FLAT_COLOURS[0]).toEqual({ id: 'black', name: 'Black', color: '#000000' })
    const colours = FLAT_COLOURS.map((c) => c.color)
    expect(colours).toContain('#ffffff')
    expect(colours).toContain('#2663e9')
  })

  it('are each found by their own id, and nothing is by another', () => {
    for (const colour of FLAT_COLOURS) expect(cardColourById(colour.id)).toBe(colour)
    expect(cardColourById('no-such-colour')).toBeUndefined()
    expect(cardColourById('')).toBeUndefined()
  })
})

describe('the mixed shades', () => {
  it('are each two or three strict #rrggbb colours, with an id that is the name in plain words', () => {
    expect(MIXED_COLOURS.length).toBeGreaterThan(0)
    for (const { id, name, color, gradient } of MIXED_COLOURS) {
      for (const stop of [color, gradient.to, ...('via' in gradient ? [gradient.via] : [])]) expect(stop, name).toMatch(/^#[0-9a-f]{6}$/)
      expect(name).toMatch(/^[A-Z][a-z]+( [a-z]+)*$/)
      expect(id, name).toBe(name.toLowerCase().replace(/ /g, '-'))
    }
  })

  it('pass the one checking door unchanged, and run one of the four ways the Trimmer has a button for', () => {
    for (const { name, gradient } of MIXED_COLOURS) {
      expect(cardGradient(gradient), name).toEqual(gradient)
      expect([0, 45, 90, 135], name).toContain(gradient.angle)
    }
  })

  it('are each a mix to look at: no colour is the one it runs into', () => {
    for (const { name, color, gradient } of MIXED_COLOURS) {
      const stops = [color, ...(gradient.via ? [gradient.via] : []), gradient.to]
      stops.slice(1).forEach((stop, i) => expect(stop, name).not.toBe(stops[i]))
    }
  })

  it('share no id or name with a flat colour or with each other, and no name with a text style or a look', () => {
    const all = [...FLAT_COLOURS, ...MIXED_COLOURS]
    for (const of of ['id', 'name'] as const) expect(new Set(all.map((c) => c[of])).size, of).toBe(all.length)
    // Those are names on screen too, for other things: one name for two of them would mislead.
    const taken = [...TEXT_STYLES, ...LOOKS].map((other) => other.name.toLowerCase())
    for (const { name } of MIXED_COLOURS) expect(taken, name).not.toContain(name.toLowerCase())
  })

  it('are no two the same picture', () => {
    const drawn = MIXED_COLOURS.map((c) => JSON.stringify([c.color, c.gradient.via, c.gradient.to, c.gradient.angle]))
    expect(new Set(drawn).size).toBe(MIXED_COLOURS.length)
  })

  it('are each found by their own id, with their mix, beside the flat ones', () => {
    for (const shade of MIXED_COLOURS) expect(cardColourById(shade.id)).toBe(shade)
    for (const colour of FLAT_COLOURS) expect(cardColourById(colour.id)).not.toHaveProperty('gradient')
  })
})

describe('the glows', () => {
  const light = (hex: string): number => 0.299 * parseInt(hex.slice(1, 3), 16) + 0.587 * parseInt(hex.slice(3, 5), 16) + 0.114 * parseInt(hex.slice(5, 7), 16)

  it('are each two strict #rrggbb colours, with an id that is the name in plain words, and pass the checking door unchanged', () => {
    expect(GLOW_COLOURS.length).toBeGreaterThan(0)
    for (const { id, name, color, gradient } of GLOW_COLOURS) {
      for (const stop of [color, gradient.to]) expect(stop, name).toMatch(/^#[0-9a-f]{6}$/)
      expect(name).toMatch(/^[A-Z][a-z]+( [a-z]+)*$/)
      expect(id, name).toBe(name.toLowerCase().replace(/ /g, '-'))
      expect(cardGradient(gradient), name).toEqual(gradient)
      expect(gradient.round, name).toBeDefined()
    }
  })

  /* 0.1.0-beta.1 draws a card's own colour flat and keeps the rest: around, that is a quiet card; the centre would be a loud one. */
  it('have their centre at the mix’s end, lighter than the card’s own colour around it', () => {
    for (const { name, color, gradient } of GLOW_COLOURS) {
      expect(gradient.round!.centre, name).toBe('to')
      expect(light(gradient.to), name).toBeGreaterThan(light(color))
    }
  })

  it('share no id or name with another card of the tile, and no name with a text style or a look', () => {
    const all = [...FLAT_COLOURS, ...MIXED_COLOURS, ...GLOW_COLOURS]
    for (const of of ['id', 'name'] as const) expect(new Set(all.map((c) => c[of])).size, of).toBe(all.length)
    const taken = [...TEXT_STYLES, ...LOOKS].map((other) => other.name.toLowerCase())
    for (const { name } of GLOW_COLOURS) expect(taken, name).not.toContain(name.toLowerCase())
  })

  it('are each found by their own id, with their glow', () => {
    for (const glow of GLOW_COLOURS) expect(cardColourById(glow.id)).toBe(glow)
  })
})
