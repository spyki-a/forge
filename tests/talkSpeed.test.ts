import { describe, expect, it } from 'vitest'
import { captionClips, wordsBetween } from '@shared/captions/quiet'
import { captionedAt } from '@shared/captions/timeline'
import { bigSaid } from '@shared/posters/gets'
import { wordsHeard } from '@shared/posters/heard'
import { sweepPosters } from '@shared/posters/lay'
import { hearLines, talkClips, talkTimes } from '@shared/posters/talk'
import { picturesFollow, talkFollows } from '@shared/posters/talkFollow'
import type { TalkPick } from '@shared/posters/types'
import { clipEnd, type Clip, type Project } from '@shared/timeline'
import type { Transcript, Word } from '@shared/transcript'
import { newId } from './fixtures/posters/laid'
import { builtTalk, cutAt, filmed, heard, takeOut } from './fixtures/posters/talk'
import { TALKS } from './fixtures/talks'

/*
 * A long talk in many pieces does not stutter. Of 25 minutes in 302 pieces a
 * step of a drag took 76 ms, and one frame that plays 50 ms, for each piece was
 * held against every word there is. What is counted here is what is read and
 * what is laid anew, and no time: a computer that is busy fails none of it.
 */
const LONG = Object.values(TALKS).join(' ')
/** A transcript that counts how often one of its words is looked at. */
function counting(transcript: Transcript): { transcript: Transcript; reads: () => number; none: () => void } {
  let n = 0
  const words = transcript.words.map((w) => new Proxy(w, { get: (of, key) => (key === 'startMs' && n++, of[key as keyof Word]) }))
  return { transcript: { ...transcript, words }, reads: () => n, none: () => void (n = 0) }
}
const edited = (before: Project, after: Project, found: Project): Project => sweepPosters(before, picturesFollow(before, talkFollows(before, after, found), found))
const cutUp = (p: Project, pieces: number): Project => {
  const end = Math.max(...talkClips(p).map(clipEnd))
  return cutAt(p, Array.from({ length: pieces - 1 }, (_, i) => Math.round(((i + 1) * end) / pieces)))
}
const posters = (p: Project): Clip[] => p.clips.filter((c) => c.poster?.talk)

const built = builtTalk(filmed('', LONG))
const words = built.transcripts.film.words.length
const many = cutUp(built, 200)

describe('a talk in two hundred pieces', () => {
  it('is long enough to tell', () => {
    expect([words > 1000, talkClips(many).length, posters(many).length > 100]).toEqual([true, 200, true])
  })
  it('has its words found by their time, and all of those that are heard', () => {
    const { transcript, reads, none } = counting(many.transcripts.film)
    const got = wordsHeard(talkClips(many), { film: transcript }, 30)
    expect(reads()).toBeLessThan(12 * words)
    // Whoever hands them over in another order is read whole, and is heard the same.
    const turned = { ...transcript, words: [...transcript.words].reverse() }
    expect(wordsHeard(talkClips(many), { film: turned }, 30)).toEqual(got)
    expect(got.map((w) => w.index)).toEqual(built.transcripts.film.words.map((w) => w.index))
    // And between two moments there is every word that touches them.
    const at = transcript.words[500].startMs
    none()
    const some = wordsBetween(transcript, at, at + 3000)
    expect(reads()).toBeLessThan(40)
    expect(some.map((w) => w.index)).toEqual(expect.arrayContaining(transcript.words.filter((w) => w.endMs > at && w.startMs < at + 3000).map((w) => w.index)))
    expect(some.length).toBeLessThan(20)
  })
  it('a pull at its end reads the edge and lays the posters there: those before it are the very clips they were', () => {
    const { transcript, reads, none } = counting(many.transcripts.film)
    const found: Project = { ...many, transcripts: { film: transcript } }
    const last = talkClips(found).at(-2)!
    const pulled = (by: number): Project => ({ ...found, clips: found.clips.map((c) => (c.id === last.id ? { ...c, duration: c.duration - by } : c)) })
    const first = edited(found, pulled(4), found)
    none()
    const next = edited(first, { ...first, clips: pulled(9).clips.map((c) => (c.poster ? first.clips.find((o) => o.id === c.id) ?? c : c)) }, found)
    expect(reads()).toBeLessThan(12 * words)
    const was = new Map(found.clips.map((c) => [c.id, c]))
    const early = posters(next).filter((c) => clipEnd(c) < last.start - 300)
    expect(early.length).toBeGreaterThan(100)
    expect(early.filter((c) => was.get(c.id) !== c)).toEqual([])
    // And their rows on the page are not drawn again.
    const stand = new Set(early.map((c) => c.poster!.line))
    expect(next.talk!.lines.filter((l) => stand.has(l.id) && !found.talk!.lines.includes(l))).toEqual([])
  })
  it('and what the drag began with is read at its first step only', () => {
    let reads = 0
    const lines = many.talk!.lines.map((pick) => new Proxy(pick, { get: (of, key) => (key === 'said' && reads++, Reflect.get(of, key)) }))
    const found: Project = { ...many, talk: { ...many.talk!, lines } }
    const last = talkClips(found).at(-2)!
    const pulled = (by: number): Project => ({ ...found, clips: found.clips.map((c) => (c.id === last.id ? { ...c, duration: c.duration - by } : c)) })
    const steps = [4, 9, 14].map((by) => {
      reads = 0
      talkFollows(found, pulled(by), found)
      return reads
    })
    for (const later of steps.slice(1)) expect(later).toBeLessThan(0.7 * steps[0])
  })
  it('a line that lost a word is read for its big words again, and not only once', () => {
    const p = filmed()
    const picks = hearLines(p, [], () => newId('l')).lines.map((l) => ({ ...l.pick, gets: 'poster' as const }))
    const bigs = (q: Project, of: readonly TalkPick[]): (number | undefined)[] => talkTimes(hearLines(q, of, () => 'x'), 1000, 30).map((span) => span.start + span.bigAt!)
    const { words, lines } = hearLines(p, picks, () => 'x')
    let moved = 0
    for (const { from, text } of lines) {
      const big = words[from + bigSaid(text, {})!.from]
      const cut = takeOut(p, big.at, big.to)
      const was = bigs(p, picks)
      const now = bigs(cut, picks)
      expect(now, text).toEqual(bigs(cut, picks.map((pick) => ({ ...pick }))))
      if (now.length === was.length && now.some((at, i) => at !== was[i])) moved++
    }
    expect(moved).toBeGreaterThan(5)
  })
  it('while it plays nothing is read at all, and after an edit only the words beside a poster', () => {
    const { transcript, reads, none } = counting(many.transcripts.film)
    const p: Project = { ...many, transcripts: { film: transcript } }
    const track = talkClips(p)[0].trackId
    const once = captionClips(p, track)
    expect(reads()).toBeLessThan(12 * words)
    expect(once.length).toBeGreaterThan(20)
    none()
    for (let frame = 0; frame < 90; frame++) captionedAt(p, 3000 + frame)
    expect(reads()).toBe(0)
    // A poster that is taken off has its captions back all the same.
    const line = posters(p)[0].poster!.line
    const less = { ...p, clips: p.clips.filter((c) => c.poster?.line !== line) }
    expect(captionClips(less, track)).not.toEqual(once)
    expect(captionClips({ ...p, tracks: p.tracks.map((t) => (t.id === track ? t : { ...t, hidden: true })) }, track)).toEqual(talkClips(p))
  })
})
it('a talk of one long piece is no other: every word of it once', () => {
  const p = filmed('', LONG)
  expect(wordsHeard(talkClips(p), p.transcripts, 30).map((w) => w.text)).toEqual(heard('film', LONG).words.map((w) => w.text))
})
