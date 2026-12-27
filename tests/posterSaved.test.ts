import { describe, expect, it } from 'vitest'
import { readyRows } from '@shared/posters/build'
import { readInputs } from '@shared/posters/inputs'
import { followPicks } from '@shared/posters/lines'
import { FIRST_LOOK } from '@shared/posters/looks'
import { fillPicks } from '@shared/posters/pick'
import { MOST_ADDED } from '@shared/posters/saved'
import type { PosterList, PosterPart } from '@shared/posters/types'
import { linesOf, MOST_TYPED, splitWords } from '@shared/posters/words'
import { deserializeProject, serializeProject } from '@shared/project'
import { isClipKey } from '@shared/project/sanitize'
import type { Project } from '@shared/timeline'
import { settingOf } from './fixtures/posters'
import { laid, project, WORDS } from './fixtures/posters/laid'

/*
 * The posters of a project somebody else may have written (posters/saved.ts,
 * by the one door, project/sanitize.ts): every choice is one the tile could
 * have made, or it is gone.
 */
const opened = (posters: unknown, clipMark?: unknown): Project => {
  const file = JSON.parse(JSON.stringify(serializeProject(project('Stop')))) as { project: Record<string, unknown> }
  file.project.posters = posters
  if (clipMark !== undefined) file.project.clips = [{ id: 'c1', assetId: 'film', trackId: 'v1', start: 0, duration: 30, inPoint: 0, volume: 1, poster: clipMark }]
  return deserializeProject(JSON.parse(JSON.stringify(file))).project
}
const list = (more: object = {}): Record<string, unknown> => ({ words: 'Your photos deserve better\nStop scrolling', lines: [{ id: 'a' }, { id: 'b' }], look: FIRST_LOOK, ...more })
const pick = (value: object): PosterList['lines'][number] => opened(list({ lines: [{ id: 'a', ...value }, { id: 'b' }] })).posters!.lines[0]

describe('the typed lines and what was chosen for them', () => {
  it('a list this app made, and the posters laid from it, come back as they were', () => {
    const p = laid(project(WORDS))
    const back = deserializeProject(JSON.parse(JSON.stringify(serializeProject(p)))).project
    expect(back.posters).toEqual(p.posters)
    expect(back.clips.map((c) => c.poster)).toEqual(p.clips.map((c) => c.poster))
    expect(back.tracks.map((t) => t.posters)).toEqual(p.tracks.map((t) => t.posters))
  })

  it('big words stand inside their line, or there are none', () => {
    expect(pick({ big: { from: 2, count: 2 } }).big).toEqual({ from: 2, count: 2 })
    for (const big of [{ from: 3, count: 2 }, { from: 4, count: 1 }, { from: -1, count: 1 }, { from: 1e300, count: 1 }, { from: 0, count: 0 }, { from: 0, count: 4 }, { from: 0.5, count: 1 }, { from: '0', count: 1 }, 'x', null, []]) {
      expect('big' in pick({ big }), JSON.stringify(big)).toBe(false)
    }
  })

  it('a poster stays between one and ten seconds', () => {
    expect([0, -5, 0.99, 1, 2.5, 10, 11, 1e300].map((seconds) => pick({ seconds }).seconds)).toEqual([1, 1, 1, 1, 2.5, 10, 10, 10])
    for (const seconds of ['3', null, {}]) expect('seconds' in pick({ seconds })).toBe(false)
  })

  it('what the person chose is there in their order, each once', () => {
    const chosen = { big: { from: 1, count: 1 }, design: 'disc.2', pictures: [{ prop: 'clock' }] }
    expect(pick({ ...chosen, own: ['design', 'pictures', 'big', 'design', 'seconds', 'x', 7] }).own).toEqual(['design', 'pictures', 'big'])
  })

  it('the photos added in the tile are names, each once, and not without end', () => {
    expect(opened(list({ photos: ['b', 'a', 'b', 7, '', { asset: 'c' }, 'x'.repeat(300)] })).posters!.photos).toEqual(['b', 'a'])
    expect(opened(list({ photos: Array.from({ length: 5000 }, (_, i) => `p${i}`) })).posters!.photos).toHaveLength(MOST_ADDED)
    for (const photos of [[], 'a', { 0: 'a' }, null]) expect(opened(list({ photos })).posters!, JSON.stringify(photos)).not.toHaveProperty('photos')
  })

  it('a design is one of the table', () => {
    expect(pick({ design: 'disc.2' }).design).toBe('disc.2')
    for (const design of ['disc', 'disc.3', 'disc.00', 'constructor.0', '__proto__.0', '', 7, 'x'.repeat(1e5)]) expect('design' in pick({ design }), String(design).slice(0, 20)).toBe(false)
  })

  it('pictures are named, three at most; none is words only, and what cannot be read is not chosen yet', () => {
    expect(pick({ pictures: [] }).pictures).toEqual([])
    expect(pick({ pictures: [{ asset: 'x', path: '\\\\share\\a' }, { prop: 'clock' }, 7, { asset: 'y' }] }).pictures).toEqual([{ asset: 'x' }, { prop: 'clock' }])
    expect(pick({ pictures: Array.from({ length: 50 }, () => ({ prop: 'clock' })) }).pictures).toHaveLength(3)
    for (const pictures of [[7], [{ prop: '' }], [{ asset: 'x'.repeat(300) }], 'clock', { 0: { prop: 'clock' } }]) expect('pictures' in pick({ pictures }), JSON.stringify(pictures).slice(0, 40)).toBe(false)
  })

  it('what the person is said to have chosen is there', () => {
    expect(pick({ own: ['design', 'big', 'path', 7], design: 'wall.0', big: { from: 9, count: 1 } }).own).toEqual(['design'])
    expect('own' in pick({ own: ['seconds'] })).toBe(false)
    expect('built' in pick({ built: 'x'.repeat(5000) })).toBe(false)
  })

  it('a pick for every line and none more, each with an id of its own', () => {
    const lines = (picks: unknown): string[] => opened(list({ lines: picks })).posters!.lines.map((p) => p.id)
    const twins = lines([{ id: 'a' }, { id: 'a' }])
    expect([twins[0], new Set(twins).size]).toEqual(['a', 2])
    expect(lines([{ id: 'line-1' }, { id: '../../x' }])).toEqual(['line-1', 'line-1-1'])
    expect(lines([{ id: 'a' }])).toEqual(['a', 'line-1'])
    expect(lines(Array.from({ length: 9 }, (_, i) => ({ id: `p${i}` })))).toEqual(['p0', 'p1'])
    for (const none of [null, 'x', { length: 3 }]) expect(lines(none)).toEqual(['line-0', 'line-1'])
    // one that is no pick does not hand its line the next one's
    expect(opened(list({ lines: [7, { id: 'b', design: 'wall.0', pictures: [] }] })).posters!.lines).toEqual([{ id: 'line-0' }, { id: 'b', design: 'wall.0', pictures: [] }])
    for (const id of lines([{ id: 'CON' }, { id: 'x'.repeat(500) }])) expect(isClipKey(id) && id.length < 100).toBe(true)
  })

  it('the look is colours, a dot a phone can show, and one of the two letters', () => {
    const look = (value: unknown): PosterList['look'] => opened(list({ look: value })).posters!.look
    expect(look(undefined)).toEqual(FIRST_LOOK)
    expect(look({ id: 'x', paper: 'red', accent: '#12345', ink: '#abcdef', light: 'url(x)', dot: 9, letters: 'LOUD' })).toEqual({ id: 'dots', paper: FIRST_LOOK.paper, accent: FIRST_LOOK.accent, ink: '#abcdef', dot: 0.04, letters: 'capitals' })
    expect(look({ ...FIRST_LOOK, dot: 0, letters: 'typed' })).toMatchObject({ dot: 0.004, letters: 'typed' })
    expect('timing' in opened(list({ timing: 'moon' })).posters!).toBe(false)
  })

  it('a box is cut where it is full, and what is no list is none', () => {
    const p = opened(list({ words: 'ab\n'.repeat(100_000), lines: [] })).posters!
    expect(p.words).toHaveLength(MOST_TYPED)
    expect(p.lines).toHaveLength(linesOf(p.words).length)
    for (const value of [null, 'x', 7, [], {}, { words: 7 }]) expect('posters' in opened(value), JSON.stringify(value)).toBe(false)
  })

  it('what a newer version put beside them is kept', () => {
    const p = opened(list({ newer: 1, lines: [{ id: 'a', newer: 2 }, { id: 'b' }], look: { ...FIRST_LOOK, newer: 3 } }), { line: 'a', part: 'big', design: 'disc.0', of: '', newer: 4 })
    expect([p.posters, p.posters!.lines[0], p.posters!.look, p.clips[0].poster].map((v) => (v as unknown as { newer: number }).newer)).toEqual([1, 2, 3, 4])
  })
})

describe('the mark on a clip', () => {
  const mark = (value: unknown): PosterPart | undefined => opened(undefined, value).clips[0].poster
  const good = { line: 'a', part: 'big', design: 'disc.0', of: '[]', role: 'ink', edge: 'paper' }

  it('names a line and a part, or it is none and the clip is one like any other', () => {
    expect(mark(good)).toEqual(good)
    for (const bad of [null, 7, 'x', [], { ...good, line: '../x' }, { ...good, line: 7 }, { ...good, part: 'path' }, { ...good, part: undefined }]) expect(mark(bad), JSON.stringify(bad)).toBeUndefined()
  })

  it('a role that is none goes; inputs that are too long are nothing it was laid from', () => {
    expect(mark({ ...good, role: 'red', edge: 7 })).toEqual({ line: 'a', part: 'big', design: 'disc.0', of: '[]' })
    expect(mark({ ...good, of: 'x'.repeat(1e6), design: 7 })).toEqual({ ...good, of: '', design: '' })
  })

  it('the inputs are read back as a stranger\'s too', () => {
    const read = (big: unknown, pictures: unknown, design: unknown, seconds: unknown): unknown => readInputs(JSON.stringify(['Stop now', big, pictures, design, seconds, 0.563]))!.pick
    expect(read({ from: 1, count: 1 }, [{ prop: 'clock' }], 'night.0', 3)).toEqual({ big: { from: 1, count: 1 }, pictures: [{ prop: 'clock' }], design: 'night.0', seconds: 3 })
    expect(read({ from: 9, count: 1 }, [null], 'x.0', 1e9)).toEqual({ seconds: 10 })
  })
})

/*
 * 200,000 of the worst character must not hold the window (docs/SECURITY.md
 * §13, rule 23). Counted at a tenth and at the whole of it: time that grows
 * with the square of the length is a hundred times more, and not ten.
 */
describe('time by the length alone', () => {
  const WORST: Record<string, string> = { emoji: '🎉', dashes: '-', dots: '.', quotes: '”', accents: 'é', 'marks on one letter': '\u0301', Telugu: 'పె', digits: '9', spaces: 'a ', breaks: 'a\n', 'joined emoji': '👩‍👩‍👧' }
  const took = (work: () => void): number => {
    const start = performance.now()
    work()
    return performance.now() - start
  }
  for (const [name, one] of Object.entries(WORST)) {
    it(name, () => {
      const text = one.repeat(Math.ceil(200_000 / one.length))
      const work = (typed: string): void => {
        const p = opened(list({ words: typed })).posters!
        const lines = linesOf(p.words)
        const picks = fillPicks(lines, p.lines, settingOf(['bust']))
        readyRows(lines, picks, settingOf(['bust']))
        followPicks(lines, [...lines.slice(1), typed.slice(0, 50)], picks)
        splitWords(typed)
      }
      expect(took(() => work(text.slice(0, 20_000)))).toBeLessThan(2000)
      expect(took(() => work(text))).toBeLessThan(5000)
    }, 60_000)
  }
})
