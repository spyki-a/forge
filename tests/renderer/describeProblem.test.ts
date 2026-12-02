import { describe, expect, it } from 'vitest'
import { describeProblem } from '../../src/renderer/src/store'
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
