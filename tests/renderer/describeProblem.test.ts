import { describe, expect, it } from 'vitest'
import { describeProblem, namedSlots, noteFor } from '../../src/renderer/src/store'
import type { Slot } from '@shared/director/menu'
import { BRAND_SCRIPT_NOTE } from '@shared/director/validate2'

/**
 * The Director's notes, as the panel shows them. A note about one field keeps
 * where it is; a note about the whole ad (the copy rules', docs/BETA.md R3,
 * at path '$') is its words alone — no colon, no path, no shot's name.
 */
describe('describeProblem', () => {
  it('a note about the whole ad is its words alone', () => {
    expect(describeProblem({ path: '$', message: BRAND_SCRIPT_NOTE })).toBe(BRAND_SCRIPT_NOTE)
  })

  it('a note about one field still says where', () => {
    expect(describeProblem({ path: '$.layout', message: 'ends at 12 s' })).toBe('layout: ends at 12 s')
    expect(describeProblem({ path: '$.shots[2].move', message: 'held still' })).toBe('shots[2].move: held still')
  })
})

/*
 * Fine-tuning Round 7, item 15: the Director's notes name the pictures, never
 * their codes, and never a field path; at display time only.
 */
describe('noteFor', () => {
  const slots = [
    { id: 'slot_01', label: 'first dance' },
    { id: 'slot_02', label: 'IMG 0412' }
  ] as unknown as Slot[]

  it('a note about a picture names it, without the path', () => {
    expect(noteFor({ path: '$.shots', message: 'slot_02 left out — the music is too short to hold every shot' }, slots)).toBe(
      'IMG 0412 left out — the music is too short to hold every shot'
    )
    expect(noteFor({ path: '$.shots[3].move', message: 'slot_01 would repeat "pushIn" — panLeft' }, slots)).toBe(
      'first dance would repeat "pushIn" — panLeft'
    )
    expect(noteFor({ path: '$.layout', message: 'ends at 12 s' }, slots)).toBe('ends at 12 s')
  })

  it('a code it does not know is "a picture", never the code', () => {
    expect(noteFor({ path: '$.shots', message: 'slot_09 left out — x' }, slots)).toBe('a picture left out — x')
  })

  it('nothing it gives holds a code or a path', () => {
    for (const p of [
      { path: '$.shots[2].move', message: 'slot_01 held still' },
      { path: '$.hero', message: "The model's hero is not a hero candidate, so slot_02 is the hero." },
      { path: '$.shots', message: 'slot_01 and slot_02 left out' }
    ]) {
      const note = noteFor(p, slots)
      expect(note).not.toMatch(/slot_\d|shots\[|^\w+(\.\w+)*: /)
    }
    expect(noteFor({ path: '$.hero', message: "The model's hero is not a hero candidate, so slot_02 is the hero." }, slots)).toBe(
      "The model's hero is not a hero candidate, so IMG 0412 is the hero."
    )
  })

  it('the reasoning line names its hero by the picture', () => {
    expect(namedSlots('Standard cut: Energy, 12 shots, slot_02 as the hero.', slots)).toBe('Standard cut: Energy, 12 shots, IMG 0412 as the hero.')
  })
})
