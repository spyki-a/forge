import { describe, expect, it } from 'vitest'
import { sweepPosters } from '@shared/posters/lay'
import { behindNote, cutPictures, linesBehind, picturesFollow, talkBehind, talkFollows, wholePictures } from '@shared/posters/talkFollow'
import { laidFrom } from '@shared/posters/build'
import { bigSaid } from '@shared/posters/gets'
import { readInputs } from '@shared/posters/inputs'
import { goneBefore, pausesOf, withoutPauses } from '@shared/posters/pauses'
import { hearLines, talkEnds } from '@shared/posters/talk'
import { spansOf } from '@shared/posters/talkFill'
import { settlePropSounds, withPropSounds } from '@shared/edit/propSounds'
import { sanitizeProject } from '@shared/project/sanitize'
import { addTrack, clipEnd, isPropSound, MAX_TRACKS, trackCount, type Clip, type Project } from '@shared/timeline'
import type { TalkPick } from '@shared/posters/types'
import { wordsOf } from '@shared/posters/words'
import { frozen, newId } from './fixtures/posters/laid'
import { filmedWithPauses, laidOnEachOther } from './fixtures/posters/pauses'
import { builtTalk, filmed, lipsOff, SAID, takeOut } from './fixtures/posters/talk'
import { TALKS } from './fixtures/talks'

/*
 * The lips go with the voice. A poster that shows the person has the very
 * frames that stood under it at Build; whatever a cut does to the talk after
 * that, the picture is cut with it, and nothing is printed for it.
 */
const pictures = (p: Project): Clip[] => p.clips.filter((c) => c.poster?.part === 'picture' && p.assets.find((a) => a.id === c.assetId)?.cutout?.film).sort((a, b) => a.start - b.start)
/** As the store does an edit of the person's. `found`: where the gesture began. */
function edited(before: Project, after: Project, found: Project = before): Project {
  const now = frozen(sweepPosters(before, picturesFollow(before, talkFollows(before, after, found), found)))
  // Whatever was done: no two clips of theirs lie on one another, and a picture in pieces is one all the same.
  for (const track of now.tracks) {
    const on = now.clips.filter((c) => c.trackId === track.id && c.poster).sort((a, b) => a.start - b.start)
    on.slice(1).forEach((c, i) => c.poster!.line === on[i].poster!.line && expect(c.start, `${c.id} on ${on[i].id}`).toBeGreaterThanOrEqual(clipEnd(on[i])))
  }
  for (const line of new Set(pictures(now).map((c) => c.poster!.line))) {
    const own = pictures(now).filter((c) => c.poster!.line === line)
    own.slice(1).forEach((c, i) => expect([c.start, c.trackId, c.transitionIn], line).toEqual([clipEnd(own[i]), own[i].trackId, undefined]))
    expect(own[0].duration, line).toBeGreaterThan(Math.min(own[0].transitionIn?.durationFrames ?? 0, 7))
    expect(own.length, line).toBeLessThanOrEqual(4)
  }
  expect(new Set(now.clips.map((c) => c.id)).size).toBe(now.clips.length)
  return now
}
const theirs = (p: Project): Clip[] => p.clips.filter((c) => !c.poster)
const wordsAt = (p: Project, line: string): { from: number; to: number } => {
  const all = hearLines(p, p.talk!.lines, () => 'x')
  const l = all.lines.find((one) => one.pick.id === line)!
  return { from: all.words[l.from].at, to: all.words[l.to].to }
}
/** The lines whose poster has other words than are said of them now. */
const cutInto = (p: Project): string[] => {
  const said = new Map(hearLines(p, p.talk!.lines, () => 'x').lines.map((l) => [l.pick.id, l.text]))
  return [...laidFrom({ clips: p.clips.filter((c) => c.poster?.talk) })].flatMap(([line, of]) => (readInputs(of)!.line === said.get(line) ? [] : [line]))
}
const base = frozen(builtTalk(filmed()))

describe('where they stand after it', () => {
  it('with the most tracks there can be, those beside one that a hand has moved are over their own words all the same', () => {
    let p: Project = base
    while (trackCount(p) < MAX_TRACKS) p = addTrack(p, 'audio')
    const [, one] = [...new Set(pictures(p).map((c) => c.poster!.line))]
    const lines = [...new Set(p.clips.filter((c) => c.poster?.talk).sort((a, b) => a.start - b.start).map((c) => c.poster!.line))]
    // It is over the next one by a second.
    const moved = frozen({ ...p, clips: p.clips.map((c) => (c.poster?.line === lines[2] ? { ...c, start: c.start + 30 } : c)) })
    expect(one).toBeDefined()
    const got = edited(moved, { ...moved, clips: moved.clips.map((c) => (c.id === 'talk' ? { ...c, speed: 2, duration: Math.floor(c.duration / 2) } : c)) })
    const now = hearLines(got, got.talk!.lines, () => 'x')
    const spans = spansOf(got, now)
    for (const [i, { pick }] of now.lines.entries()) {
      const own = got.clips.filter((c) => c.poster?.line === pick.id && c.poster.part !== 'ground')
      if (own.length === 0 || pick.id === lines[2]) continue
      expect(Math.abs(Math.min(...own.map((c) => c.start)) - spans[i].start), pick.id).toBeLessThanOrEqual(2)
      expect(Math.max(...own.map(clipEnd)), pick.id).toBeLessThanOrEqual(spans[i].start + spans[i].duration + 2)
      // And they are not taken for moved by hand at the next edit.
      expect(Math.abs(pick.at!.to * 30 - Math.max(...own.map(clipEnd))), pick.id).toBeLessThanOrEqual(2)
    }
  })
  it('one whose end lies under the next one, which a hand has pushed over it, goes with its words all the same', () => {
    const [, second, third] = [...new Set(base.clips.filter((c) => c.poster?.talk && c.poster.part === 'ground').sort((a, b) => a.start - b.start).map((c) => c.poster!.line))]
    const pushed = frozen({ ...base, clips: base.clips.map((c) => (c.poster?.line === third ? { ...c, start: c.start - 18 } : c)) })
    const own = (p: Project, line: string): Clip[] => p.clips.filter((c) => c.poster?.line === line && c.poster.part !== 'ground')
    expect(Math.max(...own(pushed, second).map(clipEnd))).toBeGreaterThan(Math.min(...own(pushed, third).map((c) => c.start)) + 10)
    const got = edited(pushed, { ...pushed, clips: pushed.clips.map((c) => (c.id === 'talk' ? { ...c, speed: 1.5, duration: Math.floor(c.duration / 1.5) } : c)) })
    const now = hearLines(got, got.talk!.lines, () => 'x')
    const span = spansOf(got, now)[now.lines.findIndex((l) => l.pick.id === second)]
    expect(Math.abs(Math.max(...own(got, second).map(clipEnd)) - (span.start + span.duration))).toBeLessThanOrEqual(2)
    // The one that was pushed keeps its length as far as the next one leaves it: they do not lie on each other.
    const next = Math.min(...got.clips.flatMap((c) => (c.poster && c.poster.line !== third && c.start > Math.min(...own(got, third).map((o) => o.start)) ? [c.start] : [])))
    expect(Math.abs(Math.max(...own(got, third).map(clipEnd)) - next)).toBeLessThanOrEqual(2)
    expect(laidOnEachOther(pushed, got)).toEqual([])
    // At a speed that leaves it all of its room it keeps it.
    const slower = edited(pushed, { ...pushed, clips: pushed.clips.map((c) => (c.id === 'talk' ? { ...c, speed: 0.8, duration: Math.floor(c.duration / 0.8) } : c)) })
    expect(own(slower, third).map((c) => c.duration)).toEqual(own(pushed, third).map((c) => c.duration))
  })
  it('one that a hand made longer makes room for what stood behind it on its track and came nearer', () => {
    const line = base.clips.filter((c) => c.poster?.talk).sort((a, b) => a.start - b.start)[0].poster!.line
    const own = (p: Project): Clip[] => p.clips.filter((c) => c.poster?.line === line)
    const end = Math.max(...own(base).map(clipEnd))
    const lead = own(base).find((c) => c.poster!.part === 'lead')!
    const photo: Clip = { ...lead, id: 'photo', poster: undefined, start: end + 40, duration: 25 }
    // A pause behind its last word goes.
    const { to } = wordsAt(base, line)
    const without = (p: Project): Project => takeOut(p, to + 1, to + 9)
    const long = frozen({ ...base, clips: [...base.clips.map((c) => (c.poster?.line === line && clipEnd(c) === end ? { ...c, duration: c.duration + 40 } : c)), photo] })
    // Beside the others, and as the only one.
    for (const p of [long, { ...long, clips: long.clips.filter((c) => !c.poster || c.poster.line === line) }]) {
      const got = edited(p, without(p))
      expect(got.clips.find((c) => c.id === 'photo')!.start).toBe(end + 32)
      expect(own(got).map((c) => c.id)).toEqual(own(p).map((c) => c.id))
      expect(Math.max(...own(got).map(clipEnd))).toBe(end + 32)
      expect(laidOnEachOther(p, got)).toEqual([])
    }
    // With nothing behind it, it is as long as it was made.
    const free = { ...long, clips: long.clips.filter((c) => c.id !== 'photo') }
    expect(Math.max(...own(edited(free, without(free))).map(clipEnd))).toBe(end + 40)
  })
  it('one whose first word the transcript let last into a pause waits for its print when that pause is cut', () => {
    // "We" is said before the pause and stood behind it, and its poster was printed from there.
    // "Buy" has one on either side of it, and its middle between them.
    for (const [script, line] of [['I shot a wedding in Goa last year. We |1.4 lost 1100 photos that night. So here is what I do now. Buy a second card today.', 1], ['I shot a wedding |1 in Goa last year. |1.4 Buy |1.5 a second card today.', 1]] as const) {
      const { p, levels } = filmedWithPauses({ script })
      const built = frozen(builtTalk(p))
      const { id } = built.talk!.lines[line]
      const [was] = pictures(built).filter((c) => c.poster!.line === id)
      const is = pausesOf(built, levels)
      const got = edited(built, withoutPauses(built, is).project)
      const [now] = pictures(got).filter((c) => c.poster!.line === id)
      expect(now.start, script).toBe(goneBefore(is.goes, was.start))
      expect([lipsOff(got), talkBehind(got)]).toEqual([[], 0])
      // And at the next edit it stands there still.
      const next = edited(got, takeOut(got, 12, 18))
      expect(pictures(next).find((c) => c.poster!.line === id)!.start).toBe(now.start - 6)
      expect([lipsOff(next), talkBehind(next)]).toEqual([[], 0])
    }
  })
  it('one that a hand has moved keeps its time in a saved project when it comes to the first frame', () => {
    // A third of a second has no end to its decimals, whatever frame it begins at.
    for (const later of [0, 1, 2]) {
      const p = filmed()
      const built = builtTalk({ ...p, clips: p.clips.map((c) => ({ ...c, start: later })) })
      const { poster, start } = built.clips.filter((c) => c.poster?.talk).reduce((a, b) => (b.start < a.start ? b : a))
      const q = frozen({ ...built, clips: built.clips.map((c) => (c.poster?.line === poster!.line ? { ...c, start: c.start + 20 } : c)) })
      const got = edited(q, takeOut(q, 0, start + 1))
      expect(got.talk!.lines.find((l) => l.id === poster!.line)!.at!.from).toBeLessThan(0.01)
      expect(got.talk!.lines.flatMap((l) => (l.at && l.at.from < 0 ? [l.at] : [])), `${later}`).toEqual([])
      expect((sanitizeProject(JSON.parse(JSON.stringify(got))) as unknown as Project).talk).toEqual(JSON.parse(JSON.stringify(got.talk)))
    }
  })
})

describe('the person on a poster says what is heard', () => {
  it('as it was built: in one piece each, and none is from before a cut', () => {
    expect(pictures(base).length).toBeGreaterThan(1)
    expect(lipsOff(base)).toEqual([])
    expect(talkBehind(base)).toBe(0)
    expect(builtTalk(base).clips).toEqual(base.clips)
  })
  it('after a pause was cut out of its line, before it, behind it, at its edge', () => {
    for (const poster of pictures(base)) {
      const { from, to } = wordsAt(base, poster.poster!.line)
      for (const [a, b] of [[from + 20, from + 32], [from - 14, from - 6], [to + 1, to + 9], [poster.start - 4, poster.start + 12], [clipEnd(poster) - 10, clipEnd(poster) + 6], [from + 11, from + 14], [poster.start + 4, poster.start + 12]]) {
        if (a < 1) continue
        const now = edited(base, takeOut(base, a, b))
        const [names, was] = [theirs(now).map((c) => [c.start, c.inPoint, c.duration]), theirs(takeOut(base, a, b)).map((c) => [c.start, c.inPoint, c.duration])]
        expect(names).toEqual(was)
        expect(lipsOff(now), `${poster.poster!.line} without ${a} to ${b}`).toEqual([])
        // Told is only one that a word was cut out of.
        expect(talkBehind(now), `${a} to ${b}`).toBe(cutInto(now).length)
      }
    }
  })
  it('after two cuts one behind the other, and it is one piece again when both are closed', () => {
    const line = pictures(base).at(-1)!.poster!.line
    const { from } = wordsAt(base, line)
    const one = edited(base, takeOut(base, from + 23, from + 28))
    const two = edited(one, takeOut(one, from + 43, from + 48))
    expect(talkBehind(two)).toBe(0)
    expect(lipsOff(two)).toEqual([])
    const own = pictures(two).filter((c) => c.poster!.line === line)
    expect(own.length).toBeGreaterThan(1)
    // Nearly all of the line goes: what is left of its picture is shorter than its first piece was.
    const other = pictures(base)[0].poster!.line
    const at = wordsAt(base, other)
    const late = edited(base, takeOut(base, at.to - 5, at.to - 1))
    const short = edited(late, takeOut(late, at.from + 10, at.from + 44))
    expect(pictures(short).filter((c) => c.poster!.line === other).length).toBeGreaterThan(1)
    expect(lipsOff(short)).toEqual([])
    const whole = wholePictures(two, new Set([line]))
    expect(pictures(whole).filter((c) => c.poster!.line === line).length).toBe(1)
    expect(cutPictures(whole, new Set([line])).clips).toEqual(two.clips)
  })
  it('in more pieces than four it is printed anew instead, and that is counted', () => {
    const line = pictures(base).at(-1)!.poster!.line
    const { from } = wordsAt(base, line)
    let now: Project = base
    for (let k = 0; k < 6; k++) now = edited(now, takeOut(now, from + 6 + 8 * k, from + 10 + 8 * k))
    expect(talkBehind(now)).toBe(1)
    expect([talkBehind(builtTalk(now)), lipsOff(builtTalk(now))]).toEqual([0, []])
  })
  it('a long line keeps its poster for as long as the person says it, at every cut elsewhere', () => {
    const p = frozen(builtTalk(filmed('', `Forty guests were with me in the old town and so was my old dog. ${SAID}`, { speed: 0.6 })))
    const [first] = pictures(p)
    expect(first.duration).toBeGreaterThan(6 * 30)
    const all = hearLines(p, p.talk!.lines, () => 'x').lines
    const later = wordsAt(p, all.at(-2)!.pick.id)
    const now = edited(p, takeOut(p, later.from, later.from + 9))
    expect(pictures(now)[0]).toEqual(first)
  })
  it('when the talk plays faster, slower, or is moved', () => {
    const [talk] = theirs(base)
    const speed = (v: number): Project => ({ ...base, clips: base.clips.map((c) => (c === talk ? { ...c, speed: v, duration: Math.floor(talk.duration / v) } : c)) })
    for (const v of [1.25, 1.5, 2, 0.8, 0.5]) {
      const now = edited(base, speed(v))
      expect(pictures(now).length, `${v}`).toBeGreaterThan(0)
      expect(lipsOff(now), `${v}`).toEqual([])
    }
    // Too fast for the frames there are, and slow again: each is one picture for all that, and as it was.
    const fast = edited(base, speed(8))
    expect(talkBehind(fast)).toBeGreaterThan(0)
    const back = edited(fast, { ...fast, clips: fast.clips.map((c) => (c.id === talk.id ? talk : c)) })
    expect([lipsOff(back), talkBehind(back)]).toEqual([[], 0])
    expect(pictures(back).map((c) => [c.start, c.duration, c.inPoint, c.speed])).toEqual(pictures(base).map((c) => [c.start, c.duration, c.inPoint, c.speed]))
    const later = edited(base, { ...base, clips: base.clips.map((c) => (c === talk ? { ...c, start: 100 } : c)) })
    expect(lipsOff(later)).toEqual([])
    expect(pictures(later).map((c) => [c.duration, c.inPoint])).toEqual(pictures(base).map((c) => [c.duration, c.inPoint]))
  })
  it.each([['whole', false], ['in pieces', true]] as const)('an end pulled in and out again in one drag is as it was, to the last clip: %s', (_, pieces) => {
    const line = pictures(base)[1].poster!.line
    const { from } = wordsAt(base, line)
    const p = pieces ? edited(base, takeOut(base, from + 12, from + 22)) : base
    expect(pictures(p).length > pictures(base).length).toBe(pieces)
    const talk = theirs(p).at(-1)!
    let now = p
    for (const duration of [talk.duration - 40, 150, talk.duration - 300, 20, talk.duration - 90, talk.duration]) {
      now = edited(now, { ...now, clips: now.clips.map((c) => (c.id === talk.id ? { ...c, duration } : c)) }, p)
      expect(lipsOff(now)).toEqual([])
    }
    const sorted = (p: Project): Clip[] => [...p.clips].sort((a, b) => a.id.localeCompare(b.id))
    expect(sorted(now)).toEqual(sorted(p))
    expect(now.tracks).toEqual(p.tracks)
  })
  it('a poster that went and came back in one drag has the sound of its prop again', () => {
    const p = builtTalk(filmed('', 'We cooked for forty people that night. ' + SAID + ' I never go out without my camera and two cards.'))
    const props = p.clips.filter((c) => c.poster?.talk && c.poster.part === 'picture' && !pictures(p).includes(c))
    expect(props.length).toBeGreaterThan(0)
    // Its sound, turned down by hand.
    const loud = withPropSounds({ ...p, assets: p.assets.map((a) => (props.some((c) => c.assetId === a.id) ? { ...a, cutout: { ...a.cutout!, of: 'prop' } } : a)).concat({ ...p.assets[0], id: 'prop', library: true, path: '/Applications/3dit.app/Contents/Resources/assets/app_props/camera.png', name: 'camera' }) }, props.map((c) => c.id))
    const heard = { ...loud, clips: loud.clips.map((c) => (isPropSound(c) ? { ...c, volume: 0.2 } : c)) }
    const sounds = (q: Project): unknown => q.clips.filter(isPropSound).map((c) => [c.forGraphic, c.start, c.duration, c.volume]).sort()
    expect(sounds(heard)).toHaveLength(props.length)
    const [talk] = theirs(heard).filter((c) => c.assetId === 'film')
    let now: Project = heard
    for (const duration of [40, talk.duration]) {
      const step = { ...now, clips: now.clips.map((c) => (c.id === talk.id ? { ...c, duration } : c)) }
      now = settlePropSounds(now, sweepPosters(now, picturesFollow(now, talkFollows(now, step, heard), heard)))
      if (duration === 40) expect(sounds(now)).toEqual([])
    }
    expect(sounds(now)).toEqual(sounds(heard))
    expect(now.clips.some((c) => c.propSoundWas)).toBe(false)
  })
  it('where the film has frames the print has not, that is counted, and Build again prints them', () => {
    // Built while some words of the line were cut out, and then its cut is taken back: a roll of its edge.
    const line = pictures(base).at(-1)!.poster!.line
    const { from } = wordsAt(base, line)
    const cut = frozen(builtTalk({ ...takeOut({ ...base, clips: theirs(base) }, from + 12, from + 40), talk: base.talk }))
    expect([talkBehind(cut), lipsOff(cut)]).toEqual([0, []])
    const whole = edited(cut, { ...cut, clips: [...theirs(base), ...cut.clips.filter((c) => c.poster)] })
    expect(talkBehind(whole)).toBe(1)
    expect(new Set(lipsOff(whole).map((at) => at.split(' ')[0]))).toEqual(new Set([line]))
    const again = builtTalk(whole)
    expect([talkBehind(again), lipsOff(again)]).toEqual([0, []])
  })
  it('one a hand has put elsewhere stays as it was put, whatever is cut beside it', () => {
    const line = pictures(base)[0].poster!.line
    const moved: Project = frozen({ ...base, clips: base.clips.map((c) => (c.poster?.line === line ? { ...c, start: c.start + 40 } : c)) })
    expect(talkBehind(moved)).toBe(1)
    const at = pictures(moved).at(-1)!.start
    const after = edited(moved, takeOut(moved, at + 30, at + 36))
    const own = (p: Project): unknown => pictures(p).filter((c) => c.poster!.line === line).map((c) => [c.start, c.duration, c.inPoint, c.speed])
    expect(own(after)).toEqual(own(moved))
  })
  it('and after a picture stood still at its end it follows the next cut too: nobody has put it elsewhere', () => {
    const base = builtTalk(filmed('', TALKS.cook))
    const heard = (p: Project): ReturnType<typeof hearLines> => hearLines(p, p.talk!.lines, () => 'x')
    const { words } = heard(base)
    const now = words.findIndex((w, i) => w.text === 'Now' && edited(base, takeOut(base, w.at, words[Math.min(words.length - 1, i + 7)].to)).clips.some((c) => c.poster?.part === 'picture' && c.duration > 1.1 * (base.clips.find((o) => o.id === c.id)?.duration ?? Infinity)))
    expect(now).toBeGreaterThan(0)
    const held = edited(base, takeOut(base, words[now].at, words[now + 7].to))
    const line = heard(held).lines.find((l) => l.text === "Don't skip this.")!
    const first = heard(held).words[line.from]
    expect(lipsOff(held)).toEqual([])
    expect(lipsOff(edited(held, takeOut(held, first.at, first.to)))).toEqual([])
  })
  it('beside the live face there is never a second one: a poster with the person slides in over another, and else is just there', () => {
    /** The posters with the person that slide in where no ground of another runs on under them. */
    const twice = (p: Project): string[] => {
      const grounds = p.clips.filter((c) => c.poster?.part === 'ground')
      return pictures(p).flatMap(({ poster }) => {
        const own = grounds.find((g) => g.poster!.line === poster!.line)!
        const slides = own.transitionIn?.durationFrames
        return slides && !grounds.some((g) => g !== own && g.start < own.start && clipEnd(g) >= own.start + slides) ? [poster!.line] : []
      })
    }
    const slid = (p: Project): number => pictures(p).filter((c) => c.transitionIn).length
    // A list that closes the talk has the person on its last one, over the one before it.
    const base = frozen(builtTalk(filmed('', SAID.slice(0, SAID.indexOf(' It costs')))))
    expect(slid(base)).toBeGreaterThan(0)
    for (const p of [base, ...Object.values(TALKS).map((text) => builtTalk(filmed('', text)))]) expect(twice(p)).toEqual([])
    // The two before it go with their words, and the live face is there then.
    const second = pictures(base).find((c) => c.transitionIn)!.poster!.line
    const all = base.talk!.lines
    const [one, two] = [2, 1].map((n) => wordsAt(base, all[all.findIndex((l) => l.id === second) - n].id))
    const now = edited(base, takeOut(base, one.from - 4, two.to + 2))
    expect(pictures(now).some((c) => c.poster!.line === second)).toBe(true)
    expect([twice(now), slid(now), lipsOff(now)]).toEqual([[], slid(base) - 1, []])
  })
  it('no poster changes its track when the end of the talk is pulled in, whichever of two that meet it reaches', () => {
    for (const base of [SAID, ...Object.values(TALKS)].map((text) => builtTalk(filmed('', text)))) {
      const [talk] = theirs(base)
      const on = new Map(base.clips.map((c) => [c.id, c.trackId]))
      for (const by of [10, 20, 40, 80, 160]) {
        const now = edited(base, { ...base, clips: base.clips.map((c) => (c === talk ? { ...c, duration: c.duration - by } : c)) })
        expect(now.clips.filter((c) => c.trackId !== on.get(c.id.replace(/-\d$/, ''))).map((c) => c.id), `${by}`).toEqual([])
      }
    }
  })
  it('a poster that is shorter than its words need is as long as they do after the next edit, wherever that was', () => {
    const own = base.clips.filter((c) => c.poster?.talk)
    const { line } = own.find((c) => c.poster!.part === 'big')!.poster!
    const end = Math.max(...own.filter((c) => c.poster!.line === line).map(clipEnd))
    const at = (p: Project): number[][] => p.clips.filter((c) => c.poster?.line === line).map((c) => [c.start, clipEnd(c)])
    const short: Project = {
      ...base, clips: base.clips.map((c) => (c.poster?.line === line && clipEnd(c) === end ? { ...c, duration: c.duration - 10 } : c)),
      talk: { ...base.talk!, lines: base.talk!.lines.map((l) => (l.id === line ? { ...l, at: { ...l.at!, to: (end - 10) / 30 } } : l)) }
    }
    expect(at(short)).not.toEqual(at(base))
    const last = theirs(short).at(-1)!
    const pulled = edited(short, { ...short, clips: short.clips.map((c) => (c === last ? { ...c, duration: c.duration - 5 } : c)) })
    expect(at(pulled)).toEqual(at(base))
  })
  it('a cut in one line touches no other poster, and an edit beside the talk nothing at all', () => {
    const last = pictures(base).at(-1)!
    const { from } = wordsAt(base, last.poster!.line)
    const now = edited(base, takeOut(base, from + 10, from + 18))
    const before = (p: Project): Clip[] => p.clips.filter((c) => c.poster && c.poster.line !== last.poster!.line && clipEnd(c) < from)
    // A label beside it may begin a frame later, and its ground is there for it.
    const shape = (p: Project): unknown => before(p).map(({ duration: _, ...c }) => c)
    expect(shape(now)).toEqual(shape(base))
    before(now).forEach((c, i) => expect(Math.abs(c.duration - before(base)[i].duration)).toBeLessThanOrEqual(1))
    expect(before(now).length).toBeGreaterThan(10)
    const beside: Project = { ...base, clips: [...base.clips] }
    expect(picturesFollow(base, beside)).toBe(beside)
    const none = filmed()
    const cut = takeOut(none, 50, 60)
    expect(picturesFollow(none, cut)).toBe(cut)
  })
  it('the last card of a label comes with the words on it, however often there was a cut before it', () => {
    /** The labels on which a card stands without its words, or words without their card. */
    const bare = (p: Project): string[] => labels(p).filter((line) => {
      const own = p.clips.filter((c) => c.poster?.line === line)
      const [cards, words] = [own.filter((c) => c.poster!.part === 'shape'), own.filter((c) => c.text)].map((all) => [...new Set(all.map((c) => c.start))].sort((a, b) => a - b))
      return JSON.stringify(cards) !== JSON.stringify(words)
    })
    const labels = (p: Project): string[] => [...new Set(p.clips.flatMap((c) => (c.poster?.part === 'tail' && c.poster.design.startsWith('label-') ? [c.poster.line] : [])))]
    const p = frozen(builtTalk(filmed()))
    expect(labels(p).length).toBeGreaterThan(1)
    const once = edited(p, takeOut(p, 10, 13))
    const [talk] = theirs(p)
    // So fast that what follows the big word comes with it, and then slow again.
    const fast = edited(once, { ...once, clips: once.clips.map((c) => (c.poster || c.start > 0 ? c : { ...c, duration: 4 })).map((c) => (c.poster || c.start === 0 ? c : { ...c, start: 4, speed: 4, duration: Math.floor(c.duration / 4) })) })
    const slow = edited(fast, { ...fast, clips: fast.clips.map((c) => (c.poster || c.start === 0 ? c : { ...c, speed: undefined, duration: talk.duration - 13 })) })
    const start = (line: string, part: string): number => fast.clips.find((c) => c.poster?.line === line && c.poster.part === part)!.start
    expect(labels(fast).filter((line) => start(line, 'big') === start(line, 'tail')).length).toBeGreaterThan(0)
    for (const [name, q] of Object.entries({ p, once, twice: edited(once, takeOut(once, 20, 22)), fast, slow })) expect([labels(q).length, bare(q)], name).toEqual([labels(p).length, []])
  })
  it('every pause of a talk cut out: no lips are wrong but the ones that are counted, and there are not too many pieces', () => {
    for (const name of ['gym', 'photographer', 'nonumbers']) {
      let p = builtTalk(filmed('', TALKS[name]))
      expect(lipsOff(p), name).toEqual([])
      const pauses = p.transcripts.film.words.flatMap((w, i, all) => (all[i + 1] && all[i + 1].startMs - w.endMs > 150 ? [[Math.round((w.endMs / 1000) * 30) + 1, Math.round((all[i + 1].startMs / 1000) * 30) - 1]] : []))
      for (const [a, b] of pauses.reverse()) p = edited(p, takeOut(p, a, b))
      const lines = new Set(lipsOff(p).map((at) => at.split(' ')[0]))
      expect(lines.size, name).toBeLessThanOrEqual(talkBehind(p))
      expect(talkBehind(p), name).toBeLessThanOrEqual(1)
      const each = new Map<string, number>()
      for (const c of pictures(p)) each.set(c.poster!.line, (each.get(c.poster!.line) ?? 0) + 1)
      expect(Math.max(...each.values())).toBeLessThanOrEqual(4)
      expect(spansOf(p, hearLines(p, p.talk!.lines, () => 'x')).every((s) => s.start + s.duration <= talkEnds(p) + 60)).toBe(true)
      const again = builtTalk(p)
      expect(lipsOff(again), name).toEqual([])
      expect(talkBehind(again)).toBe(0)
    }
  })
})

describe('no poster says what was cut out of the talk', () => {
  /** The words that stand on the timeline, by their line, and the big ones. */
  const standing = (p: Project): Map<string, { text: string; big: string; at: number }> => new Map(p.clips.flatMap((c) => {
    if (!c.poster?.talk || c.poster.part !== 'big') return []
    const { line, pick } = readInputs(c.poster.of)!
    return [[c.poster.line, { text: line, big: wordsOf(line).slice(pick.big!.from, pick.big!.from + pick.big!.count).join(' '), at: pick.big!.from }] as const]
  }))
  const said = (p: Project): Map<string, string> => new Map(hearLines(p, p.talk!.lines, () => 'x').lines.map((l) => [l.pick.id, l.text]))
  /** Without this word of it, or the one at this place, as somebody takes it out: from its first frame to its last. */
  const without = (p: Project, line: string, ...out: (string | number)[]): Project => out.reduce((q: Project, one) => {
    const { lines, words } = hearLines(q, q.talk!.lines, () => 'x')
    const { from, to } = lines.find((l) => l.pick.id === line)!
    const own = words.slice(from, to + 1)
    const w = typeof one === 'number' ? own[one] : own.find((word) => word.text === one)!
    return edited(q, takeOut(q, w.at, w.to))
  }, p)
  /** Nothing big stands there that is not said, and whatever else of it is not is told. */
  const honest = (p: Project): void => {
    const now = said(p)
    for (const [line, { text, big }] of standing(p)) expect(` ${now.get(line)} `, `${big} of ${text}`).toContain(` ${big} `)
    const old = cutInto(p)
    expect([...linesBehind(p)]).toEqual(old)
    expect(behindNote(p) === null).toBe(old.length === 0)
  }
  it.each([SAID, TALKS.hands])('with its big word goes the poster, or the label, in the same step; and Build makes it anew: %.20s', (text) => {
    const p = frozen(builtTalk(filmed('', text)))
    const all = [...standing(p)]
    let gone = 0
    for (const [line, { text, big, at }] of all) for (const [i, word] of big.split(' ').entries()) {
      const now = without(p, line, at + i)
      // "Show the cake, show the result": without the first of them it is said still.
      if (` ${wordsOf(text).filter((_, k) => k !== at + i).join(' ')} `.toLowerCase().includes(` ${big.toLowerCase()} `)) {
        honest(now)
        continue
      }
      gone++
      expect(standing(now).has(line), `${text} without ${word}`).toBe(false)
      expect([...standing(now).keys()], text).toEqual(all.map(([id]) => id).filter((id) => id !== line))
      expect(now.talk!.lines.find((l) => l.id === line)!.built).toBeUndefined()
      honest(now)
      if (!said(now).has(line)) continue
      const again = builtTalk(now)
      honest(again)
      expect(talkBehind(again)).toBe(0)
    }
    expect(gone).toBeGreaterThan(5)
  })
  it.each([SAID, TALKS.hands])('with another word it stays, and is told at Export until it is made again: %.20s', (text) => {
    const p = frozen(builtTalk(filmed('', text)))
    expect(behindNote(p)).toBeNull()
    for (const [line, { text, big, at }] of standing(p)) {
      const out = at === 0 ? big.split(' ').length : 0
      if (out >= wordsOf(text).length) continue
      const now = without(p, line, out)
      expect(standing(now).get(line), `${text} without ${wordsOf(text)[out]}`).toEqual({ text, big, at })
      honest(now)
      expect(talkBehind(now)).toBe(1)
      expect(behindNote(now)).toMatch(/^1 (poster|label) is from before your last change\. Press Build again in My video\.$/)
      // Said again it is as it was, and no word is told.
      const [talk] = theirs(p)
      expect(behindNote(edited(now, { ...now, clips: [talk, ...now.clips.filter((c) => c.poster)] }))).toBeNull()
      expect(behindNote(builtTalk(now))).toBeNull()
    }
  })
  it('of words that were put right by hand too, and big words that were chosen stay the ones that were', () => {
    const p = filmed()
    const first = hearLines(p, [], () => newId('l')).lines
    const at = first.findIndex((l) => l.text.startsWith('I called'))
    const lines = first.map((l, i): TalkPick => (i === at ? { ...l.pick, gets: 'poster', getsOwn: true, words: 'I phoned the lovely couple that very night.', big: { from: 3, count: 2 }, own: ['big'] } : l.pick))
    const built = frozen(builtTalk({ ...p, talk: { look: p.posters!.look, lines } }))
    const { id } = lines[at]
    expect(standing(built).get(id)!.big).toBe('lovely couple')
    // A word before the big ones, and one behind them.
    const less = without(built, id, 'the', 'night.')
    expect(said(less).get(id)).toBe('I phoned lovely couple that very')
    expect(bigSaid(said(less).get(id)!, less.talk!.lines[at])).toEqual({ from: 2, count: 2 })
    expect(standing(less).get(id)!.big).toBe('lovely couple')
    honest(less)
    const [talk] = theirs(built)
    const back = edited(less, { ...less, clips: [talk, ...less.clips.filter((c) => c.poster)] })
    expect([said(back).get(id), back.talk!.lines[at].big, talkBehind(back)]).toEqual([lines[at].words, { from: 3, count: 2 }, 0])
    expect(standing(without(built, id, 'couple')).has(id)).toBe(false)
  })
})
