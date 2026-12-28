import { describe, expect, it } from 'vitest'
import { FILM_MOST } from '@shared/cutout'
import { typedNow, type HeardWord } from '@shared/posters/heard'
import { sourceMsAt } from '@shared/reframe/frameMap'
import { filmUnder, hearLines, putRight, secondsOfFilm, talkUnder, unsureIn } from '@shared/posters/talk'
import type { Clip, Project } from '@shared/timeline'
import { clip } from './fixtures/posters/laid'
import { cutAt, filmed, heard, SAID, takeOut } from './fixtures/posters/talk'

/*
 * "My video": which frames of the video are under a poster that shows the
 * person themselves (docs of `filmUnder`). A wrong answer is the lips of
 * another sentence.
 */
const said = (p: Project, from: number, to: number): number[] => secondsOfFilm(filmUnder(p, 'film', from, to)!)
/** What the export itself shows of the talk on each frame, in seconds: the middle of that picture. */
const shown = (p: Project, from: number, to: number): number[] =>
  Array.from({ length: to - from }, (_, i) => {
    const c = p.clips.find((one) => !one.poster && one.start <= from + i && one.start + one.duration > from + i)!
    return sourceMsAt(c, p.settings.fps, from + i - c.start)! / 1000
  })
const alike = (p: Project, from: number, to: number): void => {
  const [a, b] = [said(p, from, to), shown(p, from, to)]
  expect(a.length).toBe(to - from)
  a.forEach((at, i) => expect(Math.abs(at - b[i]), `frame ${from + i}: ${at} for ${b[i]}`).toBeLessThanOrEqual(1.01 / p.settings.fps))
}
const talk = (p: Project, more: Partial<Clip>): Project => ({ ...p, clips: p.clips.map((c) => (c.poster ? c : { ...c, ...more })) })

describe('the frames of the talk under a stretch of the timeline', () => {
  it('are the ones that stand there: whole, cut, faster, slower, on a ramp, at any rate', () => {
    for (const fps of [24, 25, 30, 60]) {
      const p = filmed('', SAID, { inPoint: 7 }, fps)
      alike(p, 40, 160)
      alike(talk(p, { speed: 2, duration: 200 }), 41, 160)
      alike(talk(p, { speed: 0.5 }), 41, 160)
      alike(talk(p, { ramp: { from: 0.5, to: 2 }, duration: 200 }), 33, 170)
      alike(takeOut(p, 90, 130), 40, 160)
    }
  })
  it('are one run where it was only cut with S, and a run each where something was taken out', () => {
    const p = filmed()
    expect(filmUnder(cutAt(p, [50, 60, 70, 80, 90, 100]), 'film', 40, 160)).toEqual({ fps: 30, runs: [{ at: r(40 / 30), frames: 120 }] })
    expect(filmUnder(takeOut(p, 90, 130), 'film', 40, 160)!.runs).toEqual([{ at: r(40 / 30), frames: 50 }, { at: r(130 / 30), frames: 70 }])
    const fast = talk(p, { speed: 1.5, duration: 300 })
    // At another speed a cut begins on a whole frame of the file: half a one off is the same run.
    expect(filmUnder(cutAt(fast, [51]), 'film', 40, 160)!.runs).toHaveLength(1)
    alike(cutAt(fast, [51, 60, 73, 81, 90, 101]), 40, 160)
  })
  it('stay on the last picture where there is a hole, and are none where the film is not', () => {
    const p = takeOut(filmed(), 90, 130)
    const apart = { ...p, clips: p.clips.map((c) => (c.start >= 90 ? { ...c, start: c.start + 8 } : c)) }
    const got = said(apart, 80, 110)
    expect(got.slice(10, 18).every((at) => Math.abs(at - 89 / 30) < 0.03)).toBe(true)
    expect(got[18]).toBeCloseTo(130 / 30, 3)
    // A poster begins a frame before its cut, and the film may begin on it.
    const later = { ...p, clips: p.clips.map((c) => ({ ...c, start: c.start + 5 })) }
    expect(said(later, 2, 20).slice(0, 4)).toEqual([0, 0.003333, 0.006667, 0].map((v) => expect.closeTo(v, 1)))
    expect(filmUnder(p, 'film', 9000, 9100)).toBeNull()
    expect(filmUnder(p, 'bust', 40, 160)).toBeNull()
    expect(filmUnder(talk(filmed(), { hold: true }), 'film', 40, 160)).toBeNull()
  })
  it('end with the film: past it the last picture stays', () => {
    const p = filmed()
    const end = p.clips[0].duration
    expect(filmUnder(p, 'film', end - 20, end + 40)!.runs).toEqual([{ at: r((end - 20) / 30), frames: 20 }])
  })
  it('of two files are each its own', () => {
    const p = filmed()
    const two: Project = {
      ...p, assets: [...p.assets, { ...p.assets.find((a) => a.id === 'film')!, id: 'other', path: '/v/other.mp4' }], transcripts: { ...p.transcripts, other: heard('other') },
      clips: [{ ...p.clips[0], duration: 100 }, clip('second', p.clips[0].trackId, 100, 300, { assetId: 'other', inPoint: 50 })]
    }
    expect(filmUnder(two, 'film', 80, 120)!.runs).toEqual([{ at: r(80 / 30), frames: 20 }])
    expect(filmUnder(two, 'other', 110, 120)!.runs).toEqual([{ at: r(60 / 30), frames: 10 }])
  })
  it('where the next piece dissolves in are its own', () => {
    const p = cutAt(filmed(), [100])
    const over = { ...p, clips: p.clips.map((c) => (c.start >= 100 ? { ...c, start: c.start - 12, transitionIn: { id: 'dissolve', durationFrames: 12 } } : c)) }
    expect(filmUnder(over, 'film', 80, 100)!.runs).toEqual([{ at: r(80 / 30), frames: 8 }, { at: r(100 / 30), frames: 12 }])
  })
  it('are never more than one print holds', () => {
    const p = filmed('', SAID, { speed: 0.1, duration: 9000 })
    expect(said(p, 0, 9000).length).toBe(FILM_MOST.seconds * 30)
    const many = { ...p, clips: Array.from({ length: 300 }, (_, i) => clip(`c${i}`, p.clips[0].trackId, i * 2, 2, { inPoint: (i * 37) % 500 })) }
    expect(filmUnder(many, 'film', 0, 600)!.runs.length).toBe(FILM_MOST.runs)
  })
})

describe('which frames belong on a picture of a talk', () => {
  const film = { fps: 30, runs: [{ at: r(60 / 30), frames: 60 }] }
  const print = { id: 'print', path: '/p/print.mp4', cutout: { of: 'film', cut: 'subject' as const, box: { x: 0, y: 0, width: 1, height: 1 }, look: { kind: 'dots' as const, dot: 0.01, ink: '#000000', paper: '#ffffff' }, film } }
  const of = (p: Project, more: Partial<Clip> = {}): { p: Project; c: Clip } => {
    const c = clip('me', 'top', 60, 60, { assetId: 'print', poster: { line: 'a', part: 'picture', design: '', of: 'x', talk: true }, ...more })
    return { p: { ...p, assets: [...p.assets, { ...p.assets[0], ...print }], clips: [...p.clips, c], talk: { lines: [{ id: 'a', said: { asset: 'film', from: 0, to: 20_000 } }], look: p.posters!.look } }, c }
  }
  it('none, where it shows them already: whole, in pieces, longer than its print', () => {
    for (const more of [{}, { start: 80, duration: 20, inPoint: 20 }, { duration: 40 }]) {
      const { p, c } = of(filmed(), more)
      expect(talkUnder(p)(c), JSON.stringify(more)).toBeNull()
    }
    const { p, c } = of(takeOut(filmed(), 200, 300), {})
    expect(talkUnder(p)(c)).toBeNull()
  })
  it('those under it, where it stands still while the person talks on, though none of its own words are said', () => {
    // Slowed to a tenth between two lines: for a third of a second nobody sees it, for a second everybody does.
    for (const [duration, still] of [[8, false], [30, true]] as const) {
      const p = { ...filmed(), transcripts: { film: { ...heard('film'), words: [] } } }
      const c = of(p, { duration, speed: 0.1 })
      expect(talkUnder(c.p)(c.c) !== null, `${duration}`).toBe(still)
    }
  })
  it('those under it, where it stands on others', () => {
    const { p, c } = of(filmed(), { start: 90 })
    expect(talkUnder(p)(c)).toEqual({ fps: 30, runs: [{ at: r(90 / 30), frames: 60 }] })
    // A clip of the typed list, a card and a prop are not the talk's business.
    expect(talkUnder(p)({ ...c, poster: { ...c.poster!, talk: undefined } })).toBeNull()
    expect(talkUnder(p)({ ...c, assetId: 'bust' })).toBeNull()
  })
})

describe('a line put right', () => {
  const at = (p: Project, i: number): ReturnType<typeof hearLines>['lines'][number] => hearLines(p, [], () => 'x').lines[i]
  it('word for word is the transcript put right, and the doubt is gone', () => {
    const p = { ...filmed(), transcripts: { film: heard('film', SAID.replace('Goa', 'Goer'), ['Goer']) } }
    const all = hearLines(p, [], () => 'x')
    expect(unsureIn(all.words, all.lines[0]).size).toBe(1)
    const got = putRight(p, all.lines[0], ' I shot a  wedding in Goa last year. ')
    expect(got.words).toBeUndefined()
    expect(got.project.transcripts.film.words.map((w) => w.text).join(' ')).toBe(SAID)
    const now = hearLines(got.project, [], () => 'x')
    expect(unsureIn(now.words, now.lines[0]).size).toBe(0)
    // The other lines are the same words.
    expect(now.lines.map((l) => l.text).slice(1)).toEqual(all.lines.map((l) => l.text).slice(1))
  })
  it('with more words or fewer is its own, and nothing else is touched', () => {
    const p = filmed()
    const got = putRight(p, at(p, 3), 'All of our photos were gone.')
    expect(got.project).toBe(p)
    expect(got.words).toBe('All of our photos were gone.')
  })
  it('after a cut has the words that were typed for what is still said', () => {
    const words = (text: string): HeardWord[] => text.split(' ').map((one, i) => ({ text: one, at: i * 10, to: i * 10 + 9, asset: 'film', index: i, fromMs: i * 300, toMs: i * 300 + 290 }))
    const cut = (typed: string, said: string, ...out: number[]): string => typedNow(typed, words(said), words(said).filter((w) => !out.includes(w.index)))
    // A name that was heard as two words is there while one of them is.
    expect([cut('Ask Chaitra today', 'Ask chai tree today', 1), cut('Ask Chaitra today', 'Ask chai tree today', 1, 2)]).toEqual(['Ask Chaitra today', 'Ask today'])
    // A number is said in several.
    expect([cut('It cost $2,500 that year', 'It cost twenty five hundred that year', 3), cut('It cost $2,500 that year', 'It cost twenty five hundred that year', 2, 3, 4)]).toEqual(['It cost $2,500 that year', 'It cost that year'])
    // A word nobody said stays while one beside it is said.
    expect([cut('I always shoot on cards', 'I shoot on cards', 0), cut('I always shoot on cards', 'I shoot on cards', 0, 1)]).toEqual(['always shoot on cards', 'on cards'])
    // Nothing of what was typed is left, and something is said.
    expect(cut('really good', 'fine words', 0, 1)).toBe('')
    // Said again, a word is there as it was heard.
    expect(typedNow('We flew', words('We went'), words('We went home'))).toBe('We flew home')
  })
  it('emptied, or typed as it was, changes nothing', () => {
    const p = filmed()
    expect(putRight(p, at(p, 1), '  ')).toEqual({ project: p })
    expect(putRight(p, at(p, 1), 'Everything was perfect.')).toEqual({ project: p })
  })
})

function r(v: number): number {
  return Math.round(v * 1e6) / 1e6
}
