import { beforeEach, describe, expect, it } from 'vitest'
import { withPictures, withSeconds } from '@shared/posters/change'
import { divideLine, followPicks } from '@shared/posters/lines'
import { fillPicks, MOST_POSTERS } from '@shared/posters/pick'
import type { PosterPick } from '@shared/posters/types'
import { linesOf, MOST_TYPED } from '@shared/posters/words'
import { settingOf } from './fixtures/posters'

/*
 * What is typed in the box, and each line's picks when lines move, split, join
 * or go (lines.ts). Nothing here may change a letter of what was typed.
 */
let made = 0
beforeEach(() => void (made = 0))
const newId = (): string => `new-${made++}`
const LINES = ['The light was perfect', 'We opened our cafe in March', 'She said yes', 'We shot 40 weddings last year', 'Our team never sleeps in December']
const picks = fillPicks(LINES, LINES.map((_, i) => ({ id: `l${i}` })), settingOf(['bust', 'hung', 'couple']))
const follow = (now: string[], from = LINES, by: readonly PosterPick[] = picks): PosterPick[] => followPicks(from, now, by, newId)

it('a hand sets no poster shorter than a second or longer than ten, and no more than three pictures', () => {
  const at = (seconds: number): number | undefined => withSeconds({ id: 'a' }, seconds).seconds
  expect([at(0.2), at(2.54), at(60)]).toEqual([1, 2.5, 10])
  expect(withPictures({ id: 'a' }, ['fire', 'heart', 'crown', 'rocket'].map((prop) => ({ prop }))).pictures).toHaveLength(3)
})
it('the same video from another moment is a change, and the design it is in stays; pressed once more as it is, nothing is', () => {
  const chosen = withPictures({ id: 'a', design: 'circle.0' }, [{ asset: 'film', from: 1.5 }])
  expect(withPictures(chosen, [{ asset: 'film', from: 1.5 }])).toBe(chosen)
  expect(withPictures(chosen, [{ asset: 'film', from: 4 }])).toEqual({ ...chosen, pictures: [{ asset: 'film', from: 4 }] })
})

describe('the lines of the box', () => {
  it('a line break makes a line, an empty one makes none, and the spaces at its ends are no part of it', () => {
    expect(linesOf('hi im mira\n\n  called 3dit \r\n\t\nits  an album\u2028ok')).toEqual(['hi im mira', 'called 3dit', 'its  an album', 'ok'])
    expect(linesOf(' \n\n')).toEqual([])
  })

  it('a line that is too long is divided in its place, and only spaces become line breaks', () => {
    const typed = 'Stop\n  hi im mira i was building this tiny garden called 3dit its an photo albmu \n\nGo'
    const cut = divideLine(typed, 1)
    expect(linesOf(cut).length).toBeGreaterThan(3)
    expect(cut.replace(/\s/g, '')).toBe(typed.replace(/\s/g, ''))
    expect([cut.startsWith('Stop\n  hi im'), cut.endsWith(' \n\nGo')]).toEqual([true, true])
    // the places the model found are taken, and never its words
    const parts = ['hi im mira', 'i was building this tiny garden', 'called 3dit', 'its an photo albmu']
    expect(linesOf(divideLine(typed, 1, parts)).slice(1, 5)).toEqual(parts)
    const corrected = [...parts.slice(0, 3), 'its a photo album']
    expect(divideLine(typed, 1, corrected)).toBe(cut)
    // a press always divides what has two words, however short it is
    expect(divideLine('Wedding photographer in Hyderabad\nGo', 0)).toBe('Wedding photographer\nin Hyderabad\nGo')
    expect(linesOf(divideLine('Extraordinarily unforgettable', 0))).toEqual(['Extraordinarily', 'unforgettable'])
    expect(divideLine('Stop\nGo', 0)).toBe('Stop\nGo')
    expect(divideLine('Stop', 4)).toBe('Stop')
  })
})

describe('each line keeps its picks', () => {
  it('put in, taken away, moved, or typed twice: the very same pick, and a new line an empty one', () => {
    expect(follow(LINES).every((pick, i) => pick === picks[i])).toBe(true)
    expect(follow(['Stop scrolling', ...LINES])).toEqual([{ id: 'new-0' }, ...picks])
    expect(follow([...LINES.slice(0, 2), 'Stop scrolling', ...LINES.slice(2)])[2]).toEqual({ id: 'new-1' })
    expect(follow(LINES.filter((_, i) => i !== 1))).toEqual(picks.filter((_, i) => i !== 1))
    const order = [4, 0, 2, 1, 3]
    expect(follow(order.map((i) => LINES[i])).map((pick) => pick.id)).toEqual(order.map((i) => `l${i}`))
    const twice = follow([...LINES, LINES[2]])
    expect(new Set(twice.map((pick) => pick.id)).size).toBe(6)
    expect(twice[2]).toBe(picks[2])
  })

  it('a letter typed in a line: the same line, its photo and its design', () => {
    const now = follow(LINES.map((line, i) => (i === 0 ? 'The light was perfekt' : line)))
    expect(now[0]).toMatchObject({ id: 'l0', pictures: picks[0].pictures, design: picks[0].design })
    // the rule finds its big word again
    expect(now[0].big).toBeUndefined()
    expect(now.slice(1).every((pick, i) => pick === picks[i + 1])).toBe(true)
  })

  it('a line cut in two leaves its picks with one half, and two joined keep the first one\'s', () => {
    const cut = follow([LINES[0], 'We opened our cafe', 'in March', ...LINES.slice(2)])
    expect(cut.map((pick) => pick.id)).toEqual(['l0', 'l1', 'new-0', 'l2', 'l3', 'l4'])
    const joined = follow([LINES[0], `${LINES[1]} ${LINES[2]}`, ...LINES.slice(3)])
    expect(joined.map((pick) => pick.id)).toEqual(['l0', 'l1', 'l3', 'l4'])
  })

  it('big words chosen by hand go with their words, wherever they stand now, and are let go with them', () => {
    const own: PosterPick[] = [{ id: 'a', big: { from: 2, count: 2 }, own: ['big', 'design'], design: 'wall.0' }]
    const now = (line: string): PosterPick => followPicks(['we made this together today'], [line], own, newId)[0]
    expect(now('last year we made this together today').big).toEqual({ from: 4, count: 2 })
    expect(now('this together')).toMatchObject({ big: { from: 0, count: 2 }, own: ['big', 'design'] })
    expect(now('we made that together today')).toEqual({ id: 'a', own: ['design'], design: 'wall.0' })
  })

  it('a prop that 3dit suggested goes when its word goes; a photo and what the person chose stay', () => {
    const by = (pick: Partial<PosterPick>): PosterPick => followPicks(['We opened our cafe in March'], ['We opened our bakery in March'], [{ id: 'a', pictures: [{ prop: 'coffee cup' }], design: 'night.0', ...pick }], newId)[0]
    expect(by({})).toEqual({ id: 'a' })
    expect(by({ own: ['pictures'] })).toMatchObject({ pictures: [{ prop: 'coffee cup' }], design: 'night.0' })
    expect(by({ own: ['design'] })).toEqual({ id: 'a', design: 'night.0', own: ['design'] })
    expect(by({ pictures: [{ asset: 'bust' }] })).toMatchObject({ pictures: [{ asset: 'bust' }], design: 'night.0' })
    const still = followPicks(['We opened our cafe in March'], ['We opened a cafe in March'], [{ id: 'a', pictures: [{ prop: 'coffee cup' }], design: 'night.0' }], newId)[0]
    expect(still).toMatchObject({ pictures: [{ prop: 'coffee cup' }], design: 'night.0' })
  })

  it('a line that turns into another kind of line gets its own design, but not where a poster was made or a person chose', () => {
    const by = (pick: Partial<PosterPick>, now = 'Did we open our cafe in March?'): PosterPick => followPicks(['We opened our cafe in March'], [now], [{ id: 'a', pictures: [{ asset: 'bust' }], design: 'night.0', ...pick }], newId)[0]
    expect(by({})).toEqual({ id: 'a', pictures: [{ asset: 'bust' }] })
    expect(by({}, 'Second, we opened our cafe in March').design).toBeUndefined()
    expect(by({}, 'We opened a cafe in March').design).toBe('night.0')
    for (const stays of [{ built: 'x' }, { own: ['seconds'] }, { own: ['design'] }] as Partial<PosterPick>[]) expect(by(stays).design).toBe('night.0')
    // A better picture came into its words, and the old one still is in them.
    const more = (pick: Partial<PosterPick>): PosterPick => followPicks(['We drank coffee'], ['We drank coffee and cut the cake'], [{ id: 'a', pictures: [{ prop: 'coffee cup' }], design: 'night.0', ...pick }], newId)[0]
    expect(more({})).toEqual({ id: 'a' })
    expect(more({ built: 'x' }).pictures).toEqual([{ prop: 'coffee cup' }])
  })

  it('no id comes twice, and none is lost, over 3,000 edits of a list', () => {
    let seed = 3
    const random = (n: number): number => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) % n
    const SAID = [...LINES, 'Stop scrolling', 'Now go', 'She said']
    let [lines, now]: [string[], PosterPick[]] = [LINES, [...picks]]
    for (let step = 0; step < 3000; step++) {
      const next = [...lines]
      const at = random(next.length + 1)
      if (random(2) && next.length > 1) next.splice(at, 1 + random(2))
      else next.splice(at, random(2), ...Array.from({ length: 1 + random(3) }, () => SAID[random(SAID.length)]))
      const got = followPicks(lines, next, now, newId)
      expect(got).toHaveLength(next.length)
      expect(new Set(got.map((pick) => pick.id)).size, `step ${step}`).toBe(next.length)
      for (const [i, line] of lines.entries()) {
        const there = next.indexOf(line)
        // a line that is still there once, as it was there once, has its own pick
        if (there >= 0 && lines.filter((l) => l === line).length === 1 && next.filter((l) => l === line).length === 1) expect(got[there], `step ${step}: ${line}`).toBe(now[i])
      }
      ;[lines, now] = [next.slice(0, 40), got.slice(0, 40)]
    }
  })

  it('time by the length alone: a full box of one-letter lines, all of them changed', () => {
    const lines = (letter: string): string[] => Array.from({ length: MOST_TYPED / 2 }, (_, i) => (i % 2 ? letter : 'x'))
    const from = lines('a')
    const by = from.map((_, i) => ({ id: `l${i}` }))
    const start = performance.now()
    // as many letters as are typed in a second
    for (let key = 0; key < 8; key++) expect(followPicks(from, lines('b'), by)).toHaveLength(MOST_TYPED / 2)
    expect(performance.now() - start).toBeLessThan(4000)
    const filled = fillPicks(from, by, settingOf())
    expect(performance.now() - start).toBeLessThan(7000)
    // those that cannot be built yet wait, and lose nothing
    expect([filled[MOST_POSTERS].design !== undefined, filled[5000]]).toEqual([true, by[5000]])
  })
})
