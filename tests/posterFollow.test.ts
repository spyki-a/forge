import { describe, expect, it } from 'vitest'
import { closeGap, gapAt, handTransition, removeMany, rippleDelete } from '@shared/edit/recipes'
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
  const inTheWay = (name: string, tracks = 0, line = 'l5'): { before: Project; it: Clip } => {
    let p: Project = film()
    while (trackCount(p) < tracks) p = addTrack(p, 'audio')
    const it = part(p, line, name)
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

  it('and one on which the posters beside it lie over it by no more than they slide', () => {
    // Its small words are its top, and on the track above them the one before ends and the one after begins.
    const { before, it: word } = inTheWay('lead', 0, 'l2')
    const above = before.tracks[height(before, word) + 1].id
    expect(before.clips.filter((c) => c.trackId === above && lap(c, word) > 0).map((c) => [c.poster?.line, lap(c, word)])).toEqual([['l1', 1], ['l3', 1]])
    const after = edited(before, faster)
    expect([at(after, word.id).trackId, after.tracks]).toEqual([above, before.tracks])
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

  it('one that was slowed down until it runs into a part: the part goes to a track of its own', () => {
    const before = film([clip('o1', 'v2', 240, 40)])
    const shape = of(before, 'l0').find((c) => c.trackId === 'v2')!
    for (const speed of [0.8, 0.5]) {
      const after = edited(before, (p) => withClipSpeed(p, 'o1', speed))
      const [now, o1] = [at(after, shape.id), at(after, 'o1')]
      expect([lap(o1, now) > 0, now.trackId === o1.trackId]).toEqual([speed === 0.5, speed !== 0.5])
      expect(went(before, after)).toEqual(each(0))
      expect(after.clips.filter((c) => c.poster && c.trackId === o1.trackId && lap(o1, c) > 0)).toEqual([])
    }
  })

  it('but one that a transition put on the part made longer is joined to it, and one that lay over it is no news', () => {
    const before = film()
    const shape = part(before, 'l0', 'shape') ?? of(before, 'l0').find((c) => c.poster!.part !== 'ground')!
    const joined = frozen({ ...before, clips: [...before.clips, clip('o1', shape.trackId, shape.start - 50, 50)] })
    const after = edited(joined, (p) => handTransition(p, shape.id, 'dissolve', 12))
    expect([clipEnd(at(after, 'o1')), at(after, shape.id)]).toEqual([shape.start + 12, { ...shape, transitionIn: { id: 'dissolve', durationFrames: 12, anchored: true } }])
    expect(after.tracks).toEqual(joined.tracks)
    const over = frozen({ ...before, clips: [...before.clips, clip('o1', shape.trackId, shape.start + 5, 20)] })
    const slower = edited(over, (p) => withClipSpeed(p, 'o1', 0.5))
    expect([at(slower, shape.id), slower.tracks]).toEqual([shape, over.tracks])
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

  it('a slider wears nothing off a part that comes to begin before the first frame, and gives it back', () => {
    const p = film()
    const word = part(p, 'l0', 'big')
    const before = frozen({ ...p, clips: p.clips.map((c) => (c === word ? { ...c, start: 60 } : c)) })
    const draw = (from: Project, ...speeds: number[]): Project => speeds.reduce((q, speed) => postersFollow(before, withClipSpeed(q, 't3', speed)), from)
    const there = draw(before, 2, 2.5, 4)
    expect([at(there, word.id).start, at(there, word.id).duration]).toEqual([0, word.duration - 45])
    // As far as one press takes it.
    expect(at(there, word.id)).toEqual(at(draw(before, 4), word.id))
    expect(draw(there, 2.5, 1).clips).toEqual(before.clips)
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

describe('a poster of the row whose own ground says nothing of it', () => {
  /** The posters with the ground of this one gone, dragged away to the end of its track by hand, or on a track above the others, as a Build lays it over the end of the talk. */
  const deleted = (p: Project, line: string): Project => frozen(removeMany(p, [part(p, line, 'ground').id]))
  const dragged = (p: Project, line: string): Project => frozen({ ...p, clips: p.clips.map((c) => (c.id === part(p, line, 'ground').id ? { ...c, start: 2000 } : c)) })
  const above = (p: Project, line: string, place = 'v2'): Project => {
    const grown = addTrack(p, 'video', { below: place })
    const made = grown.tracks.find((t) => !p.tracks.includes(t))!.id
    return frozen({ ...grown, clips: p.clips.map((c) => (c.id === part(p, line, 'ground').id ? { ...c, trackId: made } : c)) })
  }
  const below = (p: Project, line: string): Project => above(p, line, 'v1')
  /** As far as each went, but for a ground that was dragged away. */
  const steps = (before: Project, edit: (p: Project) => Project): (Frames | Frames[])[] => went(before, { ...edited(before, edit), clips: edited(before, edit).clips.filter((c) => at(before, c.id).start < 2000) })

  it.each<[string, (p: Project, line: string) => Project]>([['deleted', deleted], ['dragged away', dragged], ['on a track above', above], ['on a track below', below]])('%s: it goes with the row, the first of it and the last', (_, how) => {
    for (const line of ['l0', 'l2', 'l5']) {
      const before = how(film([clip('o1', 'v2', 0, 60)]), line)
      expect(at(before, 't3').start + 140).toBe(300)
      expect(steps(before, (p) => withClipSpeed(p, 't1', 2)), line).toEqual(each(-50))
      expect(steps(before, (p) => rippleDelete(p, ['t2'])), line).toEqual(each(-60))
      // The clip that ends where the first of them begins, made faster: its start stays.
      expect(steps(before, (p) => withClipSpeed(p, 't3', 2)), line).toEqual(each(-70))
      // What was right before it is gone: as what comes after it.
      expect(steps(before, (p) => rippleDelete(p, ['t3'])), line).toEqual(each(-140))
      // A clip on the track of its own parts, or of its ground, is not the row.
      expect(steps(before, (p) => rippleDelete(p, ['o1'])), line).toEqual(each(0))
    }
  })

  it.each<[string, (p: Project, line: string) => Project]>([['deleted', deleted], ['on another track', above]])('%s: an edit after it leaves it, and a poster taken out before it takes it along', (_, how) => {
    const first = how(film(), 'l0')
    expect(steps(first, (p) => addTransition(p, part(p, 'l1', 'ground').id, 'dissolve', 12))).toEqual([0, ...each(-5).slice(1)])
    const third = how(film(), 'l2')
    expect(steps(third, (p) => addTransition(p, part(p, 'l3', 'ground').id, 'dissolve', 12))).toEqual([0, 0, 0, -5, -5, -5])
    const whole = of(third, 'l1')
    const out = edited(third, (p) => rippleDelete(p, whole.map((c) => c.id)))
    const by = part(out, 'l3', 'ground').start - part(third, 'l3', 'ground').start
    expect(by).toBeLessThan(-50)
    for (const line of ['l2', 'l3', 'l4', 'l5']) for (const c of of(out, line)) expect(c.start - at(third, c.id).start, line).toBe(by)
  })

  it('of two posters on two tracks the row is on the one that was not made for them', () => {
    const p = film()
    const two = frozen({ ...p, clips: p.clips.filter((c) => !c.poster || ['l0', 'l1'].includes(c.poster.line)) })
    for (const how of [above, below]) {
      const split = how(two, 'l0')
      const made = split.tracks.find((t) => !two.tracks.some((o) => o.id === t.id))!.id
      const before = frozen({ ...split, tracks: split.tracks.map((t) => (t.id === made ? { ...t, posters: true as const } : t)) })
      const after = edited(before, (q) => rippleDelete(q, ['t2']))
      for (const c of after.clips.filter((c) => c.poster)) expect(c.start - at(before, c.id).start).toBe(-60)
    }
  })

  it('one that stands by itself goes with its own ground, and with that gone with the part furthest back', () => {
    // Far behind the others, on the tracks it was on; its lowest part shares V2 with a clip of the person's.
    const p = film([clip('o1', 'v2', 0, 60)])
    const alone = (q: Project): Project => frozen({ ...q, clips: q.clips.map((c) => (c.poster?.line === 'l5' ? { ...c, start: c.start + 1000 } : c)) })
    expect(of(p, 'l5').filter((c) => c.poster!.part !== 'ground').map((c) => c.trackId)).toContain('v2')
    expect(steps(alone(above(p, 'l5')), (q) => withClipSpeed(q, 't1', 2))).toEqual([...each(-50).slice(1), 0])
    expect(steps(alone(deleted(p, 'l5')), (q) => withClipSpeed(q, 't1', 2))).toEqual([...each(-50).slice(1), 0])
    expect(steps(alone(deleted(p, 'l5')), (q) => rippleDelete(q, ['o1']))).toEqual([...each(0).slice(1), -60])
    expect(steps(alone(p), (q) => withClipSpeed(q, 't1', 2))).toEqual(each(-50))
  })

  it('taken out by the very edit, it alone goes: nothing closes up over the words that stand there', () => {
    const before = film()
    for (const line of IDS) {
      const ground = part(before, line, 'ground').id
      expect(rippleDelete(before, [ground])).toEqual(removeMany(before, [ground]))
      expect(edited(before, (p) => rippleDelete(p, [ground])).clips).toEqual(before.clips.filter((c) => c.id !== ground))
    }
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
