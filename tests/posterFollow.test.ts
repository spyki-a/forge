import { describe, expect, it } from 'vitest'
import { closeGap, gapAt, removeMany, rippleDelete } from '@shared/edit/recipes'
import { postersFollow } from '@shared/posters/follow'
import { withClipSpeed } from '@shared/render/speed'
import { addTrack, addTransition, clipEnd, crossfadeAt, MAX_TRACKS, trackCount, type Clip, type Frames, type Project } from '@shared/timeline'
import { clip, frozen, IDS, laid, of, part, project, WORDS } from './fixtures/posters/laid'

/*
 * Posters on a track that an edit pushes (posters/follow.ts). They stand after
 * a talk of 300 frames, all the grounds on the talk's own track and the words
 * and pictures on those above it. The edits are the app's own, as the store
 * calls them; the store's half is tests/renderer/postersPush.test.ts.
 */
const TALK = [clip('t1', 'v1', 0, 100), clip('t2', 'v1', 100, 60, { inPoint: 100 }), clip('t3', 'v1', 160, 140, { inPoint: 160 })]
const film = (clips: Clip[] = []): Project => frozen(laid(project(WORDS, { clips: [...TALK, ...clips] })))
const edited = (p: Project, edit: (p: Project) => Project): Project => frozen(postersFollow(p, edit(p)))
const at = (p: Project, id: string): Clip => p.clips.find((c) => c.id === id)!
const grounds = (p: Project): Clip[] => IDS.map((line) => part(p, line, 'ground'))
const height = (p: Project, c: Clip): number => p.tracks.findIndex((t) => t.id === c.trackId)
const lap = (a: Clip, b: Clip): Frames => Math.min(clipEnd(a), clipEnd(b)) - Math.max(a.start, b.start)
/** How far each poster went, in the order of the lines; a list for one whose parts went different ways. */
const went = (before: Project, after: Project): (Frames | Frames[])[] =>
  IDS.map((line) => {
    const by = [...new Set(of(after, line).map((c) => c.start - at(before, c.id).start))]
    return by.length === 1 ? by[0] : by
  })
const each = <T>(value: T): T[] => IDS.map(() => value)

describe('an edit that pushes the track of the grounds', () => {
  it.each<[string, (p: Project) => Project, Frames]>([
    ['a talk sped up', (p) => withClipSpeed(p, 't1', 2), -50],
    ['a talk slowed down', (p) => withClipSpeed(p, 't1', 0.5), 100],
    ['a pause cut out', (p) => rippleDelete(p, ['t2']), -60],
    ['a gap closed', (p) => closeGap(removeMany(p, ['t2']), gapAt(removeMany(p, ['t2']), 'v1', 120)!), -60],
    ['a dissolve into the first poster', (p) => addTransition(p, grounds(p)[0].id, 'dissolve', 15), -15],
    ['a crossfade into the first poster', (p) => crossfadeAt(p, grounds(p)[0].id, 15), -15]
  ])('%s: every poster goes whole with its ground', (_, edit, by) => {
    const before = film()
    // The edit alone moves the grounds and nothing else of them.
    expect(went(before, edit(before)).every((w) => Array.isArray(w))).toBe(true)
    const after = edited(before, edit)
    expect(went(before, after)).toEqual(each(by))
    expect(after.tracks).toEqual(before.tracks)
    // Nothing but its place in time was touched.
    for (const c of after.clips.filter((c) => c.poster && c.poster.part !== 'ground')) expect({ ...c, start: 0 }).toEqual({ ...at(before, c.id), start: 0 })
  })

  it('one after the other, and the talk still ends where the first poster begins', () => {
    const before = film()
    const steps: ((p: Project) => Project)[] = [
      (p) => crossfadeAt(p, grounds(p)[0].id, 15),
      // Its ground begins before the talk ends now, and comes after it all the same.
      (p) => withClipSpeed(p, 't3', 0.5),
      (p) => rippleDelete(p, ['t2']),
      (p) => withClipSpeed(p, 't3', 2),
      (p) => rippleDelete(p, ['t1'])
    ]
    const after = steps.reduce(edited, before)
    expect(went(before, after)).toEqual(each(-15 - 60 - 70 - 100))
    expect([at(after, 't3').start, clipEnd(at(after, 't3')), grounds(after)[0].start]).toEqual([0, 70, 55])
  })

  it('a ground that was drawn over the one before it by hand is pushed with the others', () => {
    const before = film()
    const ground = part(before, 'l2', 'ground')
    // Seventeen frames under it, more than its own slide of seven: that made it a stack, which stayed behind.
    const moved = frozen({ ...before, clips: before.clips.map((c) => (c === ground ? { ...c, start: c.start - 10 } : c)) })
    expect(went(moved, edited(moved, (p) => rippleDelete(p, ['t2'])))).toEqual(each(-60))
  })

  it('from a poster on: those before it stay', () => {
    const before = film()
    expect(went(before, edited(before, (p) => addTransition(p, grounds(p)[3].id, 'dissolve', 12)))).toEqual([0, 0, 0, -5, -5, -5])
  })

  it('what the person moved from its ground keeps that distance', () => {
    const before = film()
    const word = part(before, 'l1', 'big')
    const moved = frozen({ ...before, clips: before.clips.map((c) => (c === word ? { ...c, start: c.start + 20 } : c)) })
    const after = edited(moved, (p) => withClipSpeed(p, 't1', 2))
    expect(at(after, word.id).start).toBe(word.start + 20 - 50)
    expect(went(moved, after)).toEqual(each(-50))
  })

  it('no part goes before the first frame: one that begins long before its ground loses what is before it', () => {
    const before = film()
    const word = part(before, 'l0', 'big')
    const moved = frozen({ ...before, clips: before.clips.map((c) => (c === word ? { ...c, start: 40 } : c)) })
    const after = at(edited(moved, (p) => rippleDelete(p, ['t1', 't2', 't3'])), word.id)
    expect([after.start, clipEnd(after)]).toEqual([0, 1])
  })
})

describe('an edit that pushes another track alone', () => {
  it('a clip of the person’s before the posters, on the track of their pictures: ripple deleted, retimed, crossfaded, nothing of a poster moves', () => {
    const own = [clip('o1', 'v2', 0, 60), clip('o2', 'v2', 60, 50), clip('o3', 'v2', 900, 40)]
    const before = film(own)
    expect(of(before, 'l0').some((c) => c.trackId === 'v2')).toBe(true)
    for (const edit of [(p: Project) => rippleDelete(p, ['o1']), (p: Project) => withClipSpeed(p, 'o1', 2), (p: Project) => crossfadeAt(p, 'o2', 12)]) {
      expect(went(before, edit(before))).not.toEqual(each(0))
      const after = edited(before, edit)
      expect(after.clips.filter((c) => c.poster)).toEqual(before.clips.filter((c) => c.poster))
      // The person's own are pushed as they always were.
      expect(at(after, 'o3').start).toBeLessThan(900)
    }
  })

  it('a transition on a word of a later poster is put on where the word stands', () => {
    const before = film()
    const word = part(before, 'l2', 'big')
    const after = edited(before, (p) => addTransition(p, word.id, 'dissolve', 9))
    expect(at(after, word.id)).toEqual({ ...word, transitionIn: { id: 'dissolve', durationFrames: 9 } })
    expect(went(before, after)).toEqual(each(0))
  })
})

describe('a clip of the person’s where a part would stand', () => {
  /**
   * The person's sticker on the track of a part of the last poster, where that
   * part comes to stand when the talk is sped up. Its small words have the
   * picture's track right below them and the big word's right above.
   */
  const inTheWay = (name: string, tracks = 0): { before: Project; it: Clip } => {
    let p: Project = film()
    while (trackCount(p) < tracks) p = addTrack(p, 'audio')
    const it = part(p, 'l5', name)
    // The posters before it stand there now, and leave that track to the sticker.
    const clips = p.clips.filter((c) => c === it || c.trackId !== it.trackId)
    return { before: frozen({ ...p, clips: [...clips, clip('sticker', it.trackId, it.start - 50, 30)] }), it }
  }
  const faster = (p: Project): Project => withClipSpeed(p, 't1', 2)

  it('the part takes a track between its neighbours, and the poster keeps its order back to front', () => {
    const { before, it: word } = inTheWay('lead')
    const after = edited(before, faster)
    const now = at(after, word.id)
    expect(went(before, after)).toEqual(each(-50))
    expect(at(after, 'sticker')).toEqual(at(before, 'sticker'))
    expect(now.trackId).not.toBe(word.trackId)
    expect(after.clips.filter((c) => c !== now && c.trackId === now.trackId && lap(c, now) > 0)).toEqual([])
    const [order, was] = [after, before].map((p) => of(p, 'l5').sort((a, b) => height(p, a) - height(p, b)).map((c) => c.id))
    expect(order).toEqual(was)
    // The track made for it is one of the posters', and goes with the last of them.
    expect(after.tracks.filter((t) => !before.tracks.some((b) => b.id === t.id)).map((t) => t.posters)).toEqual([true])
  })

  it('a free track that is there is taken before one is made', () => {
    // Its big word is the one furthest in front, and nothing stands above it then.
    const { before, it: word } = inTheWay('big')
    const after = edited(before, faster)
    expect(after.tracks).toEqual(before.tracks)
    expect(height(after, at(after, word.id))).toBe(height(before, word) + 1)
    expect(went(before, after)).toEqual(each(-50))
  })

  it('what the person laid over the part still lies over it', () => {
    const { before, it: word } = inTheWay('big')
    const above = before.tracks[height(before, word) + 1].id
    const covered = frozen({ ...before, clips: [...before.clips.filter((c) => c.trackId !== above), clip('logo', above, 0, 2000)] })
    const after = edited(covered, faster)
    expect(at(after, word.id).trackId).not.toBe(word.trackId)
    expect(height(after, at(after, word.id))).toBeLessThan(height(after, at(after, 'logo')))
  })

  it('with the most tracks there can be it stays as the edit left it, and the rest of its poster goes', () => {
    const { before, it: word } = inTheWay('lead', MAX_TRACKS)
    const after = edited(before, faster)
    expect(at(after, word.id)).toEqual(word)
    expect(of(after, 'l5').map((c) => c.start - at(before, c.id).start)).toEqual(of(before, 'l5').map((c) => (c.id === word.id ? 0 : -50)))
    expect(trackCount(after)).toBe(MAX_TRACKS)
  })

  it('a sticker that lay over a part before the edit, or beside it, is in nobody’s way', () => {
    const p = film()
    const word = part(p, 'l2', 'big')
    const before = frozen({ ...p, clips: [...p.clips, clip('over', word.trackId, word.start + 5, 10), clip('beside', word.trackId, 1000, 10)] })
    const after = edited(before, (q) => addTransition(q, part(q, 'l4', 'ground').id, 'dissolve', 12))
    expect(after.tracks).toEqual(before.tracks)
    expect(of(after, 'l2')).toEqual(of(before, 'l2'))
    expect(went(before, after)).toEqual([0, 0, 0, 0, -5, -5])
  })

  it('a slider that is drawn over it and back leaves everything as it was', () => {
    const { before } = inTheWay('lead')
    const over = postersFollow(before, faster(before))
    expect(over.tracks.length).toBeGreaterThan(before.tracks.length)
    const further = postersFollow(before, withClipSpeed(over, 't1', 4))
    expect(went(before, further)).toEqual(each(-75))
    const back = postersFollow(before, withClipSpeed(further, 't1', 1))
    expect(back.tracks).toEqual(before.tracks)
    expect(back.clips).toEqual(before.clips)
  })
})

describe('a poster whose ground was deleted', () => {
  it('stands still while the grounds of the others are pushed, and goes whole with the part furthest back', () => {
    const whole = film([clip('o1', 'v2', 0, 60)])
    const before = frozen(removeMany(whole, [part(whole, 'l0', 'ground').id]))
    const rest = of(before, 'l0')
    expect(rest.map((c) => c.trackId)).toContain('v2')
    expect(went(before, edited(before, (p) => withClipSpeed(p, 't1', 2)))).toEqual([0, ...each(-50).slice(1)])
    // Its lowest part stands on V2, which closes up by 60; the others have their grounds and stay.
    expect(went(before, edited(before, (p) => rippleDelete(p, ['o1'])))).toEqual([-60, ...each(0).slice(1)])
  })

  it('by the very edit: its other parts stay where they are', () => {
    const before = film()
    const after = edited(before, (p) => rippleDelete(p, [part(p, 'l5', 'ground').id]))
    expect(of(after, 'l5')).toEqual(of(before, 'l5').filter((c) => c.poster!.part !== 'ground'))
  })
})

it('with no poster, or none that is out of its place, it is the edit’s own project', () => {
  const none = { ...film(), clips: TALK }
  const pushed = withClipSpeed(none, 't1', 2)
  expect(postersFollow(none, pushed)).toBe(pushed)
  const p = film()
  const last = { ...p, clips: [...p.clips, clip('end', 'v1', 3000, 30)] }
  const alone = rippleDelete(last, ['end'])
  expect(postersFollow(last, alone)).toBe(alone)
})
