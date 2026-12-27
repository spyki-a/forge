import { describe, expect, it } from 'vitest'
import type { HeardWord } from '@shared/posters/heard'
import { silentTail, soundBegins } from '@shared/posters/head'
import { boxOf, linesSaid } from '@shared/posters/saidLines'
import { LINE_ROOM, MOST_TYPED } from '@shared/posters/words'

/* What somebody said, as lines for the box (saidLines.ts); and where in a file there is something to hear (head.ts). */
const FPS = 30
/** A word every .3 s; "|" is a pause of a second, "||" one of three. */
const said = (script: string): HeardWord[] => {
  let at = 0
  const words: HeardWord[] = []
  for (const text of script.split(/\s+/).filter(Boolean)) {
    if (/^\|+$/.test(text)) at += text.length === 1 ? 30 : 90
    else words.push({ text, asset: 'take', index: words.length, at, fromMs: at * 33, to: (at += 9) - 1, toMs: at * 33 })
  }
  return words
}
const lines = (script: string): string[] => linesSaid(said(script), FPS)

describe('what was said, as lines', () => {
  it('is a sentence a line, whatever the pauses, and no word is another', () => {
    expect(lines('So today I || planted a tree. It was | small! And then? | It grew.')).toEqual(['So today I planted a tree.', 'It was small!', 'And then?', 'It grew.'])
    expect(lines('')).toEqual([])
    expect(lines('Dr. Rao came at 5.30 p.m. | She smiled.')).toEqual(['Dr. Rao came at 5.30 p.m.', 'She smiled.'])
  })

  it('a long sentence is cut where a line is, and one that never ends at the pauses', () => {
    const long = 'We walked along the river in the rain for hours and nobody said a word until we reached the old bridge.'
    const cut = lines(long)
    expect(cut.length).toBeGreaterThan(2)
    expect(cut.join(' ')).toBe(long)
    for (const line of cut) expect(line.length).toBeLessThanOrEqual(LINE_ROOM + 12)
    // Without a mark in all of it.
    expect(lines('the river was high | we took the boat | nobody could swim | it was cold | my shoes were wet | and then we saw the light | far away').slice(0, 3)).toEqual(['the river was high', 'we took the boat', 'nobody could swim'])
  })

  it('is as much as the box holds, in whole lines', () => {
    const many = Array.from({ length: 2000 }, (_, i) => `This is the line ${i}`)
    const text = boxOf(many)
    expect(text.length).toBeLessThanOrEqual(MOST_TYPED)
    expect(many).toContain(text.split('\n').at(-1))
    expect(boxOf(['One', 'Two'])).toBe('One\nTwo')
  })
})

describe('where there is something to hear', () => {
  /** Twenty seconds as main draws them, each piece a level: `level(seconds)`. */
  const drawn = (level: (t: number) => number): Parameters<typeof soundBegins>[0] => ({ durationMs: 20_000, values: Array.from({ length: 4000 }, (_, i) => level(i / 200)).flatMap((v) => [-v, v]) })
  const talks = (from: number, room: number) => (t: number): number => (t >= from && t % 1 < 0.7 ? 0.4 : room)

  it('a song from its first sound, soft as it may be, and a voice a fifth of a second before it, over the room it is in', () => {
    expect(soundBegins(drawn((t) => (t < 1.4 ? 0 : 0.01 + t / 100)), 'song')).toBeCloseTo(1.4, 1)
    // And after its last.
    expect(silentTail(drawn((t) => (t < 17.6 ? 0.01 + t / 100 : 0)))).toBeCloseTo(2.4, 1)
    expect(silentTail({ durationMs: 20_000, values: Array.from({ length: 4000 }, (_, i) => (i < 3000 ? [0, 0.4] : [0, 0])).flat() })).toBeCloseTo(5, 1)
    for (const room of [0, 0.004, 0.04]) expect(soundBegins(drawn(talks(3, room)), 'voice'), `${room}`).toBeCloseTo(2.8, 1)
  })

  it('all of it where nothing is worth leaving out: a short silence, one that never ends, and a click before it', () => {
    expect(soundBegins(drawn(talks(0.4, 0.004)), 'voice')).toBe(0)
    expect(soundBegins(drawn(() => 0), 'song')).toBe(0)
    expect(soundBegins({ values: [], durationMs: 0 }, 'voice')).toBe(0)
    // Somebody who never rests: the room is not known, and nothing is taken for it.
    expect(soundBegins(drawn(() => 0.4), 'voice')).toBe(0)
    // The press on the red button.
    expect(soundBegins(drawn((t) => (t < 0.02 ? 0.5 : talks(3, 0.004)(t))), 'voice')).toBeCloseTo(2.8, 1)
  })
})
