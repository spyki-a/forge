import { describe, expect, it } from 'vitest'
import { FLAT_COLOURS, cardColourById } from '@shared/render/cardColours'

/*
 * The Colour tile's flat colours (UI round 1). A colour may still change on the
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
