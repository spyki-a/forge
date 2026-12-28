import { describe, expect, it } from 'vitest'
import { captionFrameAt } from '@shared/captions/placement'
import { captionClips, LEAST_SECONDS, wordsRest, wordsShown } from '@shared/captions/quiet'
import { captionTrack } from '@shared/captions/timeline'
import { talkFollows } from '@shared/posters/talkFollow'
import { clipEnd, clipsOnTrack, splitClip, type Clip, type Project } from '@shared/timeline'
import { builtTalk, cutAt, filmed, takeOut } from './fixtures/posters/talk'
import { TALKS } from './fixtures/talks'

/*
 * The words of a line are never read twice (R95): not the end of it under a
 * poster that has just shown it whole, and not its beginning before its label.
 */

/** Each time a word is said on the timeline, and how many captions show it. */
interface Heard { line: string; text: string; at: number; captions: number }
function heardIn(p: Project): Heard[] {
  const { fps } = p.settings
  const track = captionTrack(p)!.id
  const pieces = captionClips(p, track)
  return clipsOnTrack(p, track).flatMap((clip) =>
    (p.transcripts[clip.assetId]?.words ?? []).flatMap((w) => {
      const [middle, at] = [(w.startMs + w.endMs) / 2, captionFrameAt(clip, (w.startMs + w.endMs) / 2, fps)]
      const line = p.talk!.lines.find(({ said }) => said.asset === clip.assetId && middle >= said.from && middle < said.to)
      if (at === null || at <= clip.start || at >= clipEnd(clip) || !line) return []
      return [{ line: line.id, text: w.text, at, captions: pieces.filter((c) => c.start <= at && clipEnd(c) > at).length }]
    })
  )
}
const of = (p: Project, line: string): Clip[] => p.clips.filter((c) => c.poster?.line === line)
const shownOf = (p: Project, line: string): { from: number; to: number } | undefined => wordsShown(p).find((s) => s.line === line)

/** At its own speed no line of these is long enough for its poster to leave before it is over: said half as fast some are. */
const slowly = (text: string): Project => {
  const [talk] = filmed('', text).clips
  return builtTalk(filmed('', text, { speed: 0.5, duration: 2 * talk.duration }))
}
/** The talks nobody gave, and a line whose poster leaves before it is said to its end. */
const built = Object.values(TALKS).flatMap((text) => [builtTalk(filmed('', text)), slowly(text)])
const beside = (which: 'after' | 'before'): { p: Project; line: string }[] =>
  built.flatMap((p) => wordsShown(p).flatMap(({ line, from, to }) => (heardIn(p).some((w) => w.line === line && (which === 'after' ? w.at >= to : w.at < from)) ? [{ p, line }] : [])))
const [early] = beside('after')
/** A label that stands from its third word on, and was put there: no Build waits for the big word any more, and a film may hold one that did. */
const late = ((): { p: Project; line: string } => {
  const p = built[0]
  const { fps } = p.settings
  const pick = p.talk!.lines.find((l) => l.gets === 'label' && l.at && heardIn(p).filter((w) => w.line === l.id).length > 5)!
  const from = heardIn(p).filter((w) => w.line === pick.id)[2].at - 4
  const clips = p.clips.map((c) => (c.poster?.line === pick.id && c.start < from ? splitClip(c, from)![1] : c))
  const lines = p.talk!.lines.map((l) => (l === pick ? { ...l, at: { ...l.at!, from: from / fps } } : l))
  return { p: { ...p, clips, talk: { ...p.talk!, lines } }, line: pick.id }
})()

describe('the captions rest for the whole of a line that a poster or a label shows', () => {
  it('before a label comes, and after a poster has left', () => {
    // Nothing is said before what shows it comes: a label came up to two seconds after its line began.
    expect(beside('before').map(({ line }) => line)).toEqual([])
    expect(beside('after').length).toBeGreaterThan(1)
    expect(heardIn(late.p).filter((w) => w.line === late.line && w.at < shownOf(late.p, late.line)!.from).length).toBe(2)
    for (const p of [...built, late.p]) {
      const lines = new Set(wordsShown(p).map((s) => s.line))
      const words = heardIn(p)
      expect(words.filter((w) => lines.has(w.line) && w.captions > 0)).toEqual([])
      // Of the lines with nothing beside them no word is lost, but under the next poster, which comes a moment early, and where two leave less than anybody can read.
      const { fps } = p.settings
      const rest = wordsRest(p, clipsOnTrack(p, captionTrack(p)!.id))
      const lost = words.filter((w) => !lines.has(w.line) && w.captions !== 1)
      for (const w of lost) expect(rest.some((s, i) => (w.at >= s.from && w.at < s.to) || (w.at >= s.to && rest[i + 1] && w.at < rest[i + 1].from && rest[i + 1].from - s.to < LEAST_SECONDS * fps + 4)), `${w.text} at ${w.at}`).toBe(true)
      for (const c of captionClips(p, captionTrack(p)!.id)) if (words.some((w) => w.at >= c.start && w.at < clipEnd(c))) expect(c.duration).toBeGreaterThanOrEqual(LEAST_SECONDS * fps)
    }
  })

  it.each([24, 25, 50, 60])('at %i frames a second too', (fps) => {
    for (const text of Object.values(TALKS)) {
      const p = builtTalk(filmed('', text, {}, fps))
      const lines = new Set(wordsShown(p).map((s) => s.line))
      expect(heardIn(p).filter((w) => lines.has(w.line) && w.captions > 0)).toEqual([])
    }
  })

  it.each([0.75, 1.5, 2])('and in a talk that is played at %f', (speed) => {
    const p = builtTalk(filmed('', TALKS.photographer, { speed }))
    const lines = new Set(wordsShown(p).map((s) => s.line))
    expect(lines.size).toBeGreaterThan(2)
    expect(heardIn(p).filter((w) => lines.has(w.line) && w.captions > 0)).toEqual([])
    expect(heardIn(p).some((w) => w.captions === 1)).toBe(true)
  })

  it('where its line is cut, and where a piece of it was taken out and the posters followed', () => {
    for (const { p, line } of [early, late]) {
      const words = heardIn(p).filter((w) => w.line === line)
      const [first, last] = [words[1].at + 2, words[words.length - 1].at - 2]
      const cut = cutAt(p, [first, last])
      expect(cut.clips.length).toBe(p.clips.length + 2)
      expect(heardIn(cut).filter((w) => w.line === line && w.captions > 0)).toEqual([])
      const [from, to] = [words[1].at, words[2].at]
      const short = talkFollows(p, takeOut(p, from, to))
      expect(heardIn(short).filter((w) => w.line === line).length).toBeLessThan(words.length)
      expect(heardIn(short).filter((w) => w.line === line && w.captions > 0)).toEqual([])
    }
  })

  it('and only where the poster stands: said in a second take, with nothing over it, the line is there', () => {
    const { p, line } = early
    const talk = p.clips.find((c) => c.id === 'talk')!
    const twice = { ...p, clips: [...p.clips, { ...talk, id: 'again', start: clipEnd(talk) }] }
    const words = heardIn(twice).filter((w) => w.line === line)
    expect(words.filter((w) => w.at < clipEnd(talk)).every((w) => w.captions === 0)).toBe(true)
    expect(words.filter((w) => w.at >= clipEnd(talk)).length).toBeGreaterThan(2)
    expect(words.filter((w) => w.at >= clipEnd(talk)).every((w) => w.captions === 1)).toBe(true)
  })
})

describe('a poster or a label that a hand gave another place', () => {
  it('and one that nobody knows the place of rests only what lies under it', () => {
    for (const { p, line } of [early, late]) {
      expect(heardIn(p).some((w) => w.line === line && w.captions > 0)).toBe(false)
      const unknown = { ...p, talk: { ...p.talk!, lines: p.talk!.lines.map(({ at: _, ...rest }) => rest) } }
      expect(heardIn(unknown).some((w) => w.line === line && w.captions > 0)).toBe(true)
    }
  })

  it('deleted, or moved off its line, gives all of the line back', () => {
    for (const { p, line } of [early, late]) {
      const all = (q: Project): boolean => heardIn(q).filter((w) => w.line === line).every((w) => w.captions === 1)
      expect(all({ ...p, clips: p.clips.filter((c) => c.poster?.line !== line) })).toBe(true)
      expect(all({ ...p, clips: p.clips.map((c) => (c.poster?.line === line ? { ...c, start: c.start + 30_000 } : c)) })).toBe(true)
    }
  })

  it('shortened gives back what comes after it, and moved on what comes before it', () => {
    for (const { p, line } of [early, late]) {
      const { from, to } = shownOf(p, line)!
      const words = heardIn(p).filter((w) => w.line === line)
      const until = Math.max(from + 6, Math.min(to - 12, words[words.length - 1].at - 8))
      const short = { ...p, clips: p.clips.flatMap((c) => (c.poster?.line !== line || clipEnd(c) <= until ? [c] : c.start >= until ? [] : [splitClip(c, until)![0]])) }
      const back = heardIn(short).filter((w) => w.line === line)
      expect(shownOf(short, line)).toMatchObject({ from, to: until })
      expect(back.filter((w) => w.at < until).every((w) => w.captions === 0)).toBe(true)
      expect(back[back.length - 1].captions).toBe(1)

      const by = 20
      const moved = { ...p, clips: p.clips.map((c) => (c.poster?.line === line ? { ...c, start: c.start + by } : c)) }
      const now = heardIn(moved).filter((w) => w.line === line)
      expect(of(moved, line).length).toBe(of(p, line).length)
      for (const w of now) if (w.at < from + by - LEAST_SECONDS * 30) expect(w.captions, `${w.text} at ${w.at} of ${from}`).toBe(1)
      for (const w of now) if (w.at >= from + by && w.at < to + by) expect(w.captions, w.text).toBe(0)
    }
  })
})
