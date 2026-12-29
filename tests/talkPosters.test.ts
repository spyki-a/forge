import { describe, expect, it } from 'vitest'
import { sanitizeProject } from '@shared/project/sanitize'
import { getsOf } from '@shared/posters/gets'
import { clearPosters, sweepPosters } from '@shared/posters/lay'
import { planPosters } from '@shared/posters/build'
import { readyRows } from '@shared/posters/build'
import { layPosters } from '@shared/posters/lay'
import { fillPicks } from '@shared/posters/pick'
import { inputsOf } from '@shared/posters/inputs'
import { linesOf } from '@shared/posters/words'
import { fromTalkView, fromTypedView, hearLines, talkClips, talkClock, talkEnds, talkFiles, talkTimes, talkView, typedView, withGets } from '@shared/posters/talk'
import { spansOf } from '@shared/posters/talkFill'
import { talkFollows } from '@shared/posters/talkFollow'
import { bigSaid } from '@shared/posters/gets'
import { captionClips, wordsShown } from '@shared/captions/quiet'
import { captionTrack } from '@shared/captions/timeline'
import type { TalkPick } from '@shared/posters/types'
import { splitClip, type Project } from '@shared/timeline'
import { segmentIntoSentences, type Transcript } from '@shared/transcript'
import { clip, filesFor, laid, newId, project, rowsOf, settingFor } from './fixtures/posters/laid'
import { LOOK } from './fixtures/posters'

const SAID = "I shot a wedding in Goa last year. Everything was perfect. And then the card was dead. Eleven hundred photos were gone. I called the couple that night. So here is what I do now. First, I shoot on two cards. Second, I copy everything the same night. Third, I never delete the photos. It costs me $40 a month. That is nothing beside a lost wedding. Buy a second card today."
function heard(asset: string, text = SAID): Transcript {
  let t = 300
  const words = text.split(' ').map((word, index) => { const startMs = t; t += 90 + 60 * word.length; const endMs = t; t += /[.?!]$/.test(word) ? 400 : 20; return { index, text: word, startMs, endMs, confidence: 1 } })
  return { assetId: asset, language: 'en', model: 'base.en', durationMs: t, words, segments: segmentIntoSentences(words) }
}
const film = (words = ''): Project => {
  const p = project(words)
  const v1 = p.tracks.find((t) => t.kind === 'video')!.id
  return { ...p, assets: p.assets.map((a) => (a.id === 'film' ? { ...a, hasAudio: true } : a)), transcripts: { film: heard('film') }, clips: [clip('talk', v1, 0, 900)] }
}
/** What the press Build does, with no label where the face is not known. */
function built(p: Project): Project {
  const { fps } = p.settings
  const list = p.talk ?? { lines: [], look: LOOK }
  const ends = talkEnds(p)
  const all = withGets(hearLines(p, list.lines, () => newId('said')), ends, fps)
  const spans = talkTimes(all, ends, fps)
  const own = all.lines.map((l, i) => ({ l, span: spans[i] })).filter(({ l }) => l.pick.gets === 'poster')
  const talk = { ...list, lines: all.lines.map((l) => l.pick) }
  const picks = fillPicks(own.map(({ l }) => l.text), own.map(({ l }) => ({ ...l.pick, big: bigSaid(l.text, l.pick)! })), settingFor({ ...p, posters: { words: '', lines: [], look: LOOK } }))
  const { rows, problem } = readyRows(own.map(({ l }) => l.text), picks, settingFor({ ...p, posters: { words: '', lines: [], look: LOOK } }))
  expect(problem).toBeNull()
  const filled = { ...talk, lines: talk.lines.map((l) => ({ ...l, ...picks.find((q) => q.id === l.id) })) }
  const got = layPosters(talkView(p, filled, own.map(({ l }, i) => ({ text: l.text, pick: { ...l.pick, ...picks[i] } }))), rows, filesFor(rows as never), { newId, clock: talkClock(own.map((o) => o.span), new Set()) })
  expect(got.done || got.note === 'Nothing has changed since the last Build.', got.note).toBe(true)
  return got.done ? fromTalkView(got.project, p, filled) : p
}
const lines = (p: Project, talk: boolean): string[] => [...new Set(p.clips.flatMap((c) => (c.poster && (c.poster.talk === true) === talk ? [c.poster.line] : [])))]
const theirs = (p: Project): unknown => p.clips.filter((c) => !c.poster)

describe('which lines of a talk get a poster', () => {
  it('never more than one in three, rounded up, and always one', () => {
    for (const n of [1, 2, 3, 4, 7, 40, 200]) {
      const got = getsOf(Array.from({ length: n }, (_, i) => ({ text: `We shot ${40 + i} weddings.`, from: i * 3, to: i * 3 + 3, opens: true, ends: true })))
      const count = got.filter((g) => g.gets === 'poster').length
      expect(count, `${n}`).toBeLessThanOrEqual(Math.min(30, Math.ceil(n / 3)))
      expect(count, `${n}`).toBeGreaterThanOrEqual(1)
    }
  })
  it('a list gets its posters all together', () => {
    const p = built(film())
    const list = p.talk!.lines.slice(6, 9)
    expect(list.map((l) => l.gets)).toEqual(['poster', 'poster', 'poster'])
  })
  it('what a person chose stays', () => {
    const own = (gets: 'nothing' | 'poster', text: string, i: number) => ({ text, from: i * 3, to: i * 3 + 3, opens: true, ends: true, gets })
    const got = getsOf([own('nothing', 'It costs $900.', 0), own('poster', 'so and', 1), { text: 'It costs $900.', from: 6, to: 9, opens: true, ends: true }])
    expect(got.map((g) => g.gets).slice(0, 2)).toEqual(['nothing', 'poster'])
  })
})

describe('posters over a talk', () => {
  it('nothing of the person\'s is touched', () => {
    const p = film()
    const q = built(p)
    expect(lines(q, true).length).toBeGreaterThan(2)
    expect(theirs(q)).toEqual(theirs(p))
    expect(built(q).clips).toEqual(q.clips)
  })
  it('go with their words when a silence is cut out, and one whose words are gone goes', () => {
    // Forty clips are one talk, as one is.
    const whole = film()
    const pieces: Project['clips'] = [...whole.clips]
    for (let f = 90; f < 900; f += 90) pieces.push(...splitClip(pieces.pop()!, f)!.map((c) => ({ ...c, id: `piece-${c.start}` })))
    const q = built({ ...whole, clips: pieces })
    const at = Math.min(...q.clips.filter((c) => c.poster?.talk).map((c) => c.start)) + 5
    const taken = q.clips.flatMap((c) => {
      if (c.poster) return [c]
      const before = c.start >= at ? null : (splitClip(c, at)?.[0] ?? c)
      const after = c.start + c.duration <= at + 200 ? null : (splitClip(c, at + 200)?.[1] ?? c)
      return [...(before ? [before] : []), ...(after ? [{ ...after, start: after.start - 200 }] : [])]
    })
    const edited = { ...q, clips: taken }
    const cut = sweepPosters(q, talkFollows(q, edited))
    // The posters go to the words, and never the words with the posters.
    expect(theirs(cut)).toEqual(theirs(edited))
    const now = hearLines(cut, cut.talk!.lines, () => newId('x'))
    const spans = talkTimes(now, talkEnds(cut), 30)
    expect(lines(cut, true).length).toBeGreaterThan(0)
    expect(lines(cut, true).length).toBeLessThan(lines(q, true).length)
    for (const id of lines(cut, true)) {
      const i = now.lines.findIndex((l) => l.pick.id === id)
      expect(i).toBeGreaterThanOrEqual(0)
      const first = Math.min(...cut.clips.filter((c) => c.poster?.line === id).map((c) => c.start + (c.transitionIn ? 1 : 0)))
      expect(Math.abs(first - spans[i].start)).toBeLessThanOrEqual(1)
    }
  })
  it('the last one holds on after the video, until what the person put behind it', () => {
    // Its last word is hardly over when the video is.
    const whole = film()
    const says = hearLines(whole, [], () => newId('x')).words
    const short = { ...whole, clips: whole.clips.map((c) => ({ ...c, duration: says[says.length - 1].to + 4 })) }
    const ends = talkEnds(short)
    const stays = (gets: 'poster' | 'label', ...more: ReturnType<typeof clip>[]): number => {
      const p = { ...short, clips: [...short.clips, ...more] }
      const heard = hearLines(p, [], () => newId('x'))
      const last = spansOf(p, { ...heard, lines: heard.lines.map((l) => ({ ...l, pick: { ...l.pick, gets } })) }).at(-1)!
      return last.start + last.duration - ends
    }
    const track = short.clips[0].trackId
    expect([stays('poster'), stays('label')]).toEqual([26, 0])
    expect([0, 8, 40].map((later) => stays('poster', clip('outro', track, ends + later, 60, { assetId: 'cake' })))).toEqual([0, 8, 26])
    // One that slides in begins a frame early. A picture that was there before is not behind it, and nor is a song.
    expect(stays('poster', clip('outro', track, ends - 1, 60, { assetId: 'cake' }))).toBe(0)
    expect(stays('poster', clip('logo', track, ends - 40, 90, { assetId: 'cake' }))).toBe(26)
    expect(stays('poster', clip('song', short.tracks.find((t) => t.kind === 'audio')!.id, ends, 60, { assetId: 'cake' }))).toBe(26)
  })
  it('go along when the talk is moved, and do not push it on', () => {
    const q = built(film())
    const later = { ...q, clips: q.clips.map((c) => (c.poster ? c : { ...c, start: 300 })) }
    const got = talkFollows(q, later)
    expect(theirs(got)).toEqual(theirs(later))
    expect(got.clips.filter((c) => c.poster).map((c) => c.start)).toEqual(q.clips.filter((c) => c.poster).map((c) => c.start + 300))
  })
  it('an edge pulled in and out again in one drag loses none', () => {
    const q = built(film())
    const to = (p: Project, duration: number): Project => ({ ...p, clips: p.clips.map((c) => (c.id === 'talk' ? { ...c, duration } : c)) })
    let now = q
    for (const d of [500, 200, 450, 900]) {
      now = sweepPosters(now, talkFollows(now, to(now, d), q))
      if (d !== 200) continue
      expect(lines(now, true).length).toBeLessThan(lines(q, true).length)
      // Nor does one that ends halfway leave the cards of what has gone.
      const shown = new Set(now.clips.map((c) => c.assetId))
      const once = sweepPosters(q, talkFollows(q, to(q, 200)))
      expect(now.assets.length).toBe(once.assets.length)
      const theirs = new Set(film().assets.map((a) => a.id))
      const from = new Set(now.assets.map((a) => a.cutout?.of))
      expect(now.assets.filter((a) => !theirs.has(a.id) && !shown.has(a.id) && !from.has(a.id)).map((a) => a.name)).toEqual([])
    }
    const own = (p: Project): unknown => p.clips.filter((c) => c.poster).sort((a, b) => a.id.localeCompare(b.id))
    expect(own(now)).toEqual(own(q))
    expect(now.assets.map((a) => a.id).sort()).toEqual(q.assets.map((a) => a.id).sort())
  })
  it('the captions of a line are not there twice', () => {
    const q = built(film())
    const shown = wordsShown(q)
    expect(shown.length).toBe(lines(q, true).length)
    for (const c of captionClips(q, captionTrack(q)!.id)) for (const s of shown) expect(c.start < s.to && c.start + c.duration > s.from).toBe(false)
  })
})

describe('two lists in one project', () => {
  const WORDS = 'The light was perfect\nWe opened in March'
  it('Build of one and Clear of one leave the other as it is', () => {
    // After the talk, as a person has them: both at one moment would need a dozen tracks.
    const at = laid(film(WORDS))
    const typed = { ...at, clips: at.clips.map((c) => (c.poster ? { ...c, start: c.start + 900 } : c)) }
    const both = built(typed)
    expect(both.clips.filter((c) => c.poster && !c.poster.talk)).toEqual(typed.clips.filter((c) => c.poster))
    expect(both.posters).toEqual(typed.posters)
    // Build again of the typed ones: nothing to do, and the talk's are not "gone".
    const view = typedView(both)
    expect(planPosters(view, rowsOf(view)).problem).toBe('Nothing has changed since the last Build.')
    const cleared = fromTypedView(clearPosters(view), both)
    expect(lines(cleared, false)).toEqual([])
    expect(cleared.clips.filter((c) => c.poster?.talk)).toEqual(both.clips.filter((c) => c.poster?.talk))
    const other = fromTalkView(clearPosters(talkView(both, both.talk!, both.talk!.lines.map((pick) => ({ text: '', pick })))), both, both.talk!)
    expect(lines(other, true)).toEqual([])
    expect(other.clips.filter((c) => c.poster)).toEqual(both.clips.filter((c) => c.poster && !c.poster.talk))
    expect(linesOf(other.posters!.words).length).toBe(2)
  })
})

it('is the same after it was saved and opened', () => {
  const q = built(film())
  const opened = sanitizeProject(JSON.parse(JSON.stringify(q))) as unknown as Project
  expect(opened.talk).toEqual(JSON.parse(JSON.stringify(q.talk)))
  expect(opened.clips).toEqual(JSON.parse(JSON.stringify(q.clips)))
  expect(inputsOf('a', q.talk!.lines[0], q.settings).length).toBeGreaterThan(5)
  expect(talkClips(q).length).toBe(1)
})

it('where the long pauses were cut out is kept as far as it can be read, and a project without it gets none', () => {
  const q = built(film())
  const read = (talk: unknown): unknown => (sanitizeProject(JSON.parse(JSON.stringify({ ...q, talk }))) as unknown as Project).talk!.pauses
  const good = [{ asset: 'film', from: 1200, to: 1900 }, { asset: 'film', from: 0, to: 12.5 }]
  expect(q.talk).not.toHaveProperty('pauses')
  expect(read(q.talk)).toBeUndefined()
  expect(read({ ...q.talk, pauses: good })).toEqual(good)
  const bad = [null, 7, {}, { asset: '', from: 0, to: 1 }, { asset: 'film', from: 5, to: 5 }, { asset: 'film', from: -1, to: 5 }, { asset: 'film', from: 0, to: 1e12 }, { asset: 'film', from: '0', to: 5 }]
  expect(read({ ...q.talk, pauses: [...bad, { ...good[0], more: 'x' }] })).toEqual([good[0]])
  for (const pauses of [bad, 'all', { 0: good[0] }, null]) expect(read({ ...q.talk, pauses })).toBeUndefined()
})

it('a list that somebody else wrote is read as far as it is one', () => {
  const q = built(film())
  const [line] = q.talk!.lines
  const bad = [
    null, 'x', {}, { id: 'a' }, { ...line, said: null }, { ...line, said: { asset: '', from: 0, to: 1 } }, { ...line, said: { asset: 'film', from: 5, to: 5 } }, { ...line, said: { asset: 'film', from: -1, to: 5 } },
    { ...line, id: 'with space/..', gets: 'everything', getsOwn: true, sure: 'yes', held: true, words: 'two\nlines', design: 'nothing.9', big: { from: -1, count: 9 } }, line, { ...line, sure: true, words: 'x'.repeat(9000) },
    { ...line, id: 'waits', gets: 'nothing', getsOwn: undefined, held: true }, { ...line, id: 'has', gets: 'poster', held: true }, { ...line, id: 'odd', gets: 'nothing', held: 1 }
  ]
  const read = (talk: unknown): Project => sanitizeProject(JSON.parse(JSON.stringify({ ...q, talk }))) as unknown as Project
  const { lines: got } = read({ ...q.talk, lines: bad }).talk!
  expect(got.length).toBe(6)
  expect(new Set(got.map((l) => l.id)).size).toBe(6)
  expect(got[0]).toMatchObject({ said: line.said })
  for (const key of ['gets', 'getsOwn', 'sure', 'held', 'words', 'design', 'big']) expect(got[0]).not.toHaveProperty(key)
  expect(got[1]).toEqual(JSON.parse(JSON.stringify(line)))
  expect(got[2].words!.length).toBeLessThanOrEqual(400)
  expect(got[2].sure).toBe(true)
  // Only a line that gets nothing waits for its words.
  expect(got.slice(3).map((l) => l.held)).toEqual([true, undefined, undefined])
  // A hundred thousand lines are read in a moment, and no more are kept than a talk has.
  const t = performance.now()
  const many = read({ ...q.talk, lines: Array.from({ length: 100_000 }, (_, i) => ({ ...line, id: `z${i % 7}` })) })
  expect(performance.now() - t).toBeLessThan(5000)
  expect(many.talk!.lines.length).toBeLessThanOrEqual(5000)
  expect(new Set(many.talk!.lines.map((l) => l.id)).size).toBe(many.talk!.lines.length)
  // The files it is told of: names, each once; none ticked is an answer, and no list is none.
  expect(read({ ...q.talk, of: ['film', 'film', '', 7, null, 'x'.repeat(300), 'gone'] }).talk!.of).toEqual(['film', 'gone'])
  expect(read({ ...q.talk, of: [] }).talk!.of).toEqual([])
  for (const of of ['film', 7, { film: true }, null]) expect(read({ ...q.talk, of }).talk).not.toHaveProperty('of')
  for (const talk of [null, 'x', 7, [], { lines: 'x' }]) expect(read(talk)).not.toHaveProperty('talk')
})

it('what a Build will do is said of how many, for the rows of a talk have no numbers', () => {
  const q = built(film())
  const ids = lines(q, true)
  const at = (line: string): { line: string; pick: TalkPick; poster: null; of: string } => {
    const pick = q.talk!.lines.find((l) => l.id === line)!
    return { line: 'x', pick, poster: null, of: q.clips.find((c) => c.poster?.line === line)!.poster!.of }
  }
  const say = (p: Project, of: string[], again: string[] = []): string[] =>
    planPosters(talkView(p, p.talk!, p.talk!.lines.map((pick) => ({ text: 'x', pick }))), of.map(at), { clock: talkClock(of.map(() => ({ start: 0, duration: 60 })), new Set()), again: new Set(again) }).notes
  expect(say(q, ids.slice(1)).join(' ')).toContain('1 poster is taken off.')
  expect(say(q, ids.slice(2)).join(' ')).toContain('2 posters are taken off.')
  expect(say(q, ids, ids.slice(0, 2)).join(' ')).toContain('2 posters are made again.')
  const without = { ...q, clips: q.clips.filter((c) => c.poster?.line !== ids[0]) }
  expect(say(without, ids)).toContain('1 poster was deleted on the timeline and stays away.')
  expect(say(without, ids, [ids[0]])).toContain('1 poster is new.')
  expect([say(q, ids.slice(1)), say(without, ids)].flat().join(' ')).not.toMatch(/Line/)
})
it('with one video on the timeline there is nothing to tick, and it is heard', () => {
  const p = film()
  const [talk] = p.clips
  const two: Project = { ...p, assets: [...p.assets, { ...p.assets.find((a) => a.id === 'film')!, id: 'other' }], clips: [talk, { ...talk, id: 'two', assetId: 'other', start: 900 }], talk: { lines: [], look: LOOK, of: ['other'] } }
  expect([...talkFiles(two)]).toEqual(['other'])
  expect([...talkFiles({ ...two, clips: [talk] })]).toEqual(['film'])
  expect([...talkFiles({ ...two, talk: { ...two.talk!, of: [] } })]).toEqual([])
})
