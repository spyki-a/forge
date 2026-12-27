import { describe, it, expect } from 'vitest'
import {
  moveMany,
  removeMany,
  rippleDelete,
  gapAt,
  closeGap,
  copySelection,
  pasteClipboard,
  duplicateSelection,
  drawsItself,
  notPastedText,
  type Clipboard,
  type PasteResult
} from '@shared/edit/recipes'
import { collapsesIntoBurst } from '@shared/edit/coalesce'
import { crossfadeAt, emptyProject, MAX_TRACKS, PROP_SOUND_LANE_NAME, type Clip, type Project, type Track } from '@shared/timeline'

function clip(over: Partial<Clip>): Clip {
  return {
    id: 'c', assetId: 'a', trackId: 'v1', start: 0, duration: 30, inPoint: 0, volume: 1,
    transform: { x: 0, y: 0, scale: 1, rotation: 0, opacity: 1 },
    color: { brightness: 0, contrast: 1, saturation: 1 },
    ...over
  }
}

function project(clips: Clip[]): Project {
  return {
    ...emptyProject(),
    tracks: [
      { id: 'v1', kind: 'video', name: 'V1', muted: false, hidden: false, locked: false },
      { id: 'v2', kind: 'video', name: 'V2', muted: false, hidden: false, locked: false },
      { id: 'a1', kind: 'audio', name: 'A1', muted: false, hidden: false, locked: false }
    ],
    clips
  }
}

/** Three shots in a row on one track: 0-30, 30-60, 60-90. */
function row(): Project {
  return project([
    clip({ id: 'a', start: 0 }),
    clip({ id: 'b', start: 30 }),
    clip({ id: 'c', start: 60 })
  ])
}

const at = (p: Project, id: string): Clip => p.clips.find((c) => c.id === id)!

describe('moving several clips at once', () => {
  it('keeps the arrangement', () => {
    const next = moveMany(row(), ['a', 'c'], 15)
    expect(at(next, 'a').start).toBe(15)
    expect(at(next, 'c').start).toBe(75)
    // The gap between the two that moved is unchanged.
    expect(at(next, 'c').start - at(next, 'a').start).toBe(60)
    // And the one that was not selected has not moved.
    expect(at(next, 'b').start).toBe(30)
  })

  it('clamps at the start of the timeline as a GROUP, not one by one', () => {
    /*
     * The bug this is here to prevent: clamping each clip separately at zero
     * squashes the arrangement against the start, so two clips a second apart
     * arrive on top of each other and one of them is now hidden under the
     * other. The group stops when its EARLIEST member reaches zero.
     */
    const next = moveMany(row(), ['a', 'b'], -500)
    expect(at(next, 'a').start).toBe(0)
    expect(at(next, 'b').start).toBe(30)
    expect(at(next, 'b').start - at(next, 'a').start).toBe(30)
  })

  it('does nothing for an empty selection or a zero move', () => {
    const before = row()
    expect(moveMany(before, [], 20)).toBe(before)
    expect(moveMany(before, ['a'], 0)).toBe(before)
  })
})

describe('delete and ripple delete', () => {
  it('plain delete leaves the gap, deliberately', () => {
    /*
     * Not an oversight. Everything the automations place sits on a beat, and
     * rippling by default would drag the rest of the reel off the music — the
     * same reason `anchorTransition` exists. The gap is the honest result.
     */
    const next = removeMany(row(), ['b'])
    expect(next.clips.map((c) => c.id)).toEqual(['a', 'c'])
    expect(at(next, 'c').start).toBe(60)
  })

  it('ripple delete closes the hole on that track', () => {
    const next = rippleDelete(row(), ['b'])
    expect(at(next, 'a').start).toBe(0)
    expect(at(next, 'c').start).toBe(30)
  })

  it('ripples several holes without double-counting', () => {
    // Removing two of three leaves the third at the very start.
    const next = rippleDelete(row(), ['a', 'b'])
    expect(at(next, 'c').start).toBe(0)
  })

  it('never moves a clip on another track', () => {
    const p = project([
      clip({ id: 'a', start: 0 }),
      clip({ id: 'b', start: 30 }),
      clip({ id: 'music', trackId: 'a1', start: 0, duration: 200 }),
      clip({ id: 'title', trackId: 'v2', start: 45, duration: 20 })
    ])
    const next = rippleDelete(p, ['a'])
    expect(at(next, 'b').start).toBe(0)
    // The bed and the title stay exactly where the edit left them.
    expect(at(next, 'music').start).toBe(0)
    expect(at(next, 'title').start).toBe(45)
  })

  it('never moves a LAYER, which shares its frames on purpose', () => {
    /*
     * A grid piece, a sticker over a face: these overlap their neighbours by
     * design, and sliding one back to close a gap tears the arrangement apart.
     * The same distinction `moveClip` already makes for a drag. (The incoming
     * half of a transition is not one: see the block after this one.)
     */
    const p = project([
      clip({ id: 'gone', start: 0, duration: 30 }),
      clip({ id: 'piece1', start: 60, duration: 40 }),
      clip({ id: 'piece2', start: 70, duration: 40 })
    ])
    const next = rippleDelete(p, ['gone'])
    expect(at(next, 'piece1').start).toBe(60)
    expect(at(next, 'piece2').start).toBe(70)
  })

  it('leaves the project alone when nothing matches', () => {
    const before = row()
    expect(rippleDelete(before, ['nope'])).toBe(before)
    expect(removeMany(before, [])).toBe(before)
  })
})

describe('ripple delete around a transition (Round 4 item 2)', () => {
  /*
   * The incoming half of a transition overlaps the clip before it by its own
   * frames, and was taken for a stack: it stayed, the clip before it slid
   * back, and the clip after it landed on top of it. Clips a transition joins
   * are the sequence; they move together, one shift per hole.
   */
  const dissolve = (frames: number): Clip['transitionIn'] => ({ id: 'dissolve', durationFrames: frames })

  /** X 0-100 | A 100-200 | B 186-286, dissolving in from A over 14 | C 286-386. */
  const pair = (c: Partial<Clip> = {}): Project =>
    project([
      clip({ id: 'X', start: 0, duration: 100 }),
      clip({ id: 'A', start: 100, duration: 100 }),
      clip({ id: 'B', start: 186, duration: 100, transitionIn: dissolve(14) }),
      clip({ id: 'C', start: 286, duration: 100, ...c })
    ])

  /** Every two clips of a track that share frames, by their ids. */
  function overlaps(p: Project): string[] {
    const out: string[] = []
    for (const a of p.clips) {
      for (const b of p.clips) {
        if (a.id < b.id && a.trackId === b.trackId && a.start < b.start + b.duration && b.start < a.start + a.duration) {
          out.push(`${a.id}/${b.id}`)
        }
      }
    }
    return out
  }

  it('moves a transition pair with the sequence when a clip before it goes', () => {
    const next = rippleDelete(pair(), ['X'])
    expect(at(next, 'A').start).toBe(0)
    expect(at(next, 'B').start).toBe(86)
    expect(at(next, 'C').start).toBe(186)
    expect(at(next, 'B').transitionIn).toEqual(dissolve(14))
    expect(overlaps(next)).toEqual(['A/B'])
  })

  it('takes out the incoming half and closes only what it held alone', () => {
    // B's first 14 frames were A's too: the hole is 86, and C meets A's end.
    const plain = rippleDelete(pair(), ['B'])
    expect(at(plain, 'C').start).toBe(200)
    expect(overlaps(plain)).toEqual([])
    // A C that dissolved in from B now dissolves in from A, over its own frames.
    const joined = rippleDelete(pair({ start: 276, transitionIn: dissolve(10) }), ['B'])
    expect(at(joined, 'C').start).toBe(190)
    expect(at(joined, 'C').transitionIn).toEqual(dissolve(10))
    expect(overlaps(joined)).toEqual(['A/C'])
  })

  it('closes onto a tail trimmed in by hand: the hole is what the pair really shared, not the transition\u2019s length', () => {
    // A ends at 196, four frames short: B at 186 shares 10 frames with it under a 14-frame dissolve.
    const p = pair()
    const trimmed = { ...p, clips: p.clips.map((c) => (c.id === 'A' ? { ...c, duration: 96 } : c)) }
    const next = rippleDelete(trimmed, ['B'])
    expect(at(next, 'C').start).toBe(196)
    expect(overlaps(next)).toEqual([])
  })

  it('takes out the outgoing half after a plain cut: the transition now comes in from the clip before', () => {
    const next = rippleDelete(pair(), ['A'])
    expect(at(next, 'B').start).toBe(86)
    expect(at(next, 'B').transitionIn).toEqual(dissolve(14))
    expect(at(next, 'C').start).toBe(186)
    expect(overlaps(next)).toEqual(['B/X'])
  })

  it('takes out both halves at once', () => {
    const next = rippleDelete(pair(), ['A', 'B'])
    expect(at(next, 'C').start).toBe(100)
    expect(overlaps(next)).toEqual([])
    // A C that dissolved in from B dissolves in from X.
    const joined = rippleDelete(pair({ start: 276, transitionIn: dissolve(10) }), ['A', 'B'])
    expect(at(joined, 'C').start).toBe(90)
    expect(at(joined, 'C').transitionIn).toEqual(dissolve(10))
    expect(overlaps(joined)).toEqual(['C/X'])
  })

  it('makes a cut of a transition left with nothing to blend from, and lands nothing on anything', () => {
    // A gap before R: N dissolved in from R and has nothing to dissolve from once R goes.
    const p = project([
      clip({ id: 'X', start: 0, duration: 80 }),
      clip({ id: 'R', start: 100, duration: 100 }),
      clip({ id: 'N', start: 186, duration: 100, transitionIn: dissolve(14) }),
      clip({ id: 'M', start: 286, duration: 100 })
    ])
    const next = rippleDelete(p, ['R'])
    expect(at(next, 'N').start).toBe(100)
    expect(at(next, 'N').transitionIn).toBeUndefined()
    expect(at(next, 'M').start).toBe(200)
    expect(overlaps(next)).toEqual([])
    // The first clip of its track, the same: its follower takes its place, a cut.
    const first = rippleDelete(
      project([
        clip({ id: 'R', start: 0, duration: 100 }),
        clip({ id: 'N', start: 86, duration: 100, transitionIn: dissolve(14) }),
        clip({ id: 'M', start: 186, duration: 50 })
      ]),
      ['R']
    )
    expect(at(first, 'N').start).toBe(0)
    expect(at(first, 'N').transitionIn).toBeUndefined()
    expect(at(first, 'M').start).toBe(100)
    expect(overlaps(first)).toEqual([])
  })

  it('still leaves a true stack where it is, a transition over a stack included', () => {
    // piece2 overlaps piece1 by more than its transition's frames: a stack, not a join.
    const p = project([
      clip({ id: 'gone', start: 0, duration: 30 }),
      clip({ id: 'piece1', start: 60, duration: 40 }),
      clip({ id: 'piece2', start: 70, duration: 40, transitionIn: dissolve(5) })
    ])
    const next = rippleDelete(p, ['gone'])
    expect(at(next, 'piece1').start).toBe(60)
    expect(at(next, 'piece2').start).toBe(70)
  })
})

describe('ripple delete around a crossfade', () => {
  /** X 0-100 | A 100-200 | B 185-285, crossed over from A | C 285-385. */
  const crossed = (): Project =>
    crossfadeAt(project([clip({ id: 'X', duration: 100 }), clip({ id: 'A', start: 100, duration: 100 }), clip({ id: 'B', start: 200, duration: 100 }), clip({ id: 'C', start: 300, duration: 100 })]), 'B', 15)
  const starts = (p: Project): Record<string, number> => Object.fromEntries(p.clips.map((c) => [c.id, c.start]))

  it('the two are the sequence, as with a transition, and not a stack that stays behind', () => {
    expect(starts(crossed())).toEqual({ X: 0, A: 100, B: 185, C: 285 })
    expect(starts(rippleDelete(crossed(), ['X']))).toEqual({ A: 0, B: 85, C: 185 })
    // The hole is what A held alone, and B crosses over from X now.
    expect(starts(rippleDelete(crossed(), ['A']))).toEqual({ X: 0, B: 85, C: 185 })
    // With nothing left to cross over from, it stands where the hole was.
    expect(starts(rippleDelete(crossed(), ['X', 'A']))).toEqual({ B: 0, C: 100 })
  })

  it('a sound laid inside another, and one with no fade, are a stack still', () => {
    for (const over of [clip({ id: 'over', start: 60, duration: 20, fadeIn: 5 }), clip({ id: 'over', start: 90, duration: 60 })]) {
      const p = project([clip({ id: 'gone', duration: 30 }), clip({ id: 'under', start: 40, duration: 60, fadeOut: 5 }), over])
      expect(starts(rippleDelete(p, ['gone']))).toEqual({ under: 40, over: over.start })
    }
  })
})

describe('gaps', () => {
  const holed = (): Project =>
    project([clip({ id: 'a', start: 0, duration: 30 }), clip({ id: 'b', start: 90, duration: 30 })])

  it('finds the empty run between two clips', () => {
    expect(gapAt(holed(), 'v1', 50)).toEqual({ trackId: 'v1', start: 30, duration: 60 })
  })

  it('finds the run before the first clip', () => {
    const p = project([clip({ id: 'a', start: 40 })])
    expect(gapAt(p, 'v1', 10)).toEqual({ trackId: 'v1', start: 0, duration: 40 })
  })

  it('is not a gap inside a clip, or past the end of the track', () => {
    // Inside `a`, and after `b` — the second is not a hole, it is where the
    // track stops, and "closing" it would mean nothing.
    expect(gapAt(holed(), 'v1', 10)).toBeNull()
    expect(gapAt(holed(), 'v1', 500)).toBeNull()
    expect(gapAt(holed(), 'a1', 50)).toBeNull()
  })

  it('closing one pulls everything after it back', () => {
    const p = holed()
    const gap = gapAt(p, 'v1', 50)!
    const next = closeGap(p, gap)
    expect(at(next, 'a').start).toBe(0)
    expect(at(next, 'b').start).toBe(30)
  })
})

describe('copy, paste and duplicate', () => {
  it('pastes at the playhead keeping relative offsets', () => {
    const p = row()
    const board = copySelection(p, ['a', 'c'])!
    expect(board.anchor).toBe(0)

    const { project: next, ids } = pasteClipboard(p, board, 200)
    expect(ids).toHaveLength(2)
    const pasted = ids.map((id) => at(next, id))
    expect(pasted[0].start).toBe(200)
    // 'c' was 60 frames after 'a' and still is.
    expect(pasted[1].start).toBe(260)
  })

  it('gives every copy a new id and leaves the originals alone', () => {
    const p = row()
    const board = copySelection(p, ['a'])!
    const { project: next, ids } = pasteClipboard(p, board, 200)

    expect(ids[0]).not.toBe('a')
    expect(next.clips).toHaveLength(4)
    expect(at(next, 'a').start).toBe(0)
    // Every id in the project is still unique.
    expect(new Set(next.clips.map((c) => c.id)).size).toBe(next.clips.length)
  })

  it('does not overwrite what is already in the lane', () => {
    // Pasting onto an occupied stretch walks forward rather than landing on
    // top of a clip and hiding it.
    const p = row()
    const board = copySelection(p, ['a'])!
    const { project: next, ids } = pasteClipboard(p, board, 0)
    expect(at(next, ids[0]).start).toBeGreaterThanOrEqual(90)
  })

  it('drops the incoming transition, which described a neighbour it has left', () => {
    const p = project([clip({ id: 'a', start: 30, transitionIn: { id: 'dissolve', durationFrames: 10 } })])
    const board = copySelection(p, ['a'])!
    const { project: next, ids } = pasteClipboard(p, board, 300)
    expect(at(next, ids[0]).transitionIn).toBeUndefined()
    // The original keeps its own.
    expect(at(next, 'a').transitionIn).toBeDefined()
  })

  it('asks for a fresh bake for anything that draws itself', () => {
    /*
     * Two clips must never share one baked PNG: editing the words on one would
     * silently change the other, and deleting either would take the picture
     * out from under the survivor.
     */
    const p = project([
      clip({ id: 'plain', start: 0 }),
      clip({
        id: 'words', start: 60, trackId: 'v2',
        text: { ...({} as NonNullable<Clip['text']>), version: 1 }
      })
    ])
    expect(drawsItself(at(p, 'plain'))).toBe(false)
    expect(drawsItself(at(p, 'words'))).toBe(true)

    const board = copySelection(p, ['plain', 'words'])!
    const { toBake } = pasteClipboard(p, board, 300)
    expect(toBake).toHaveLength(1)
    expect(toBake[0].from.id).toBe('words')
  })

  it('gives a pasted self-drawn clip an asset of its own — a shot keeps sharing its file', () => {
    /*
     * The bake alone was not enough: the copy kept the source's `assetId`, so
     * its bake landed in the SHARED record and editing either card redrew the
     * other's export picture. The record is copied under a fresh id, keeping
     * the source's picture until the copy's own bake lands.
     */
    const asset = (id: string, path: string) => ({
      id, path, name: id, kind: 'image' as const, durationFrames: 90, width: 1920, height: 1080,
      fps: null, hasVideo: true, hasAudio: false, size: id === 'a' ? 10 : 0
    })
    const base = project([
      clip({ id: 'plain', start: 0 }),
      clip({
        id: 'words', start: 60, trackId: 'v2', assetId: 'words-asset',
        text: { ...({} as NonNullable<Clip['text']>), version: 1 }
      })
    ])
    const p: Project = { ...base, assets: [asset('a', '/media/a.jpg'), asset('words-asset', '/baked/words.png')] }

    for (const result of [
      pasteClipboard(p, copySelection(p, ['plain', 'words'])!, 300),
      duplicateSelection(p, ['plain', 'words'])
    ]) {
      const { project: next, ids } = result
      const [plainCopy, wordsCopy] = ids.map((id) => at(next, id))

      // The shot shares its real file; sharing is what a file is for.
      expect(plainCopy.assetId).toBe('a')
      // The card does not: a fresh record, with the source's picture for now.
      expect(wordsCopy.assetId).not.toBe('words-asset')
      const own = next.assets.find((a) => a.id === wordsCopy.assetId)
      expect(own).toBeDefined()
      expect(own).toMatchObject({ path: '/baked/words.png', kind: 'image', width: 1920, height: 1080 })
      // The source is untouched, and exactly one record was added.
      expect(at(next, 'words').assetId).toBe('words-asset')
      expect(next.assets).toHaveLength(p.assets.length + 1)
      expect(new Set(next.assets.map((a) => a.id)).size).toBe(next.assets.length)
    }
  })

  it('duplicates directly after the selection, not wherever there is room', () => {
    /*
     * The gesture means "one more of THESE, here". A contiguous row cannot
     * tell the two apart — the end of the selection and the first free frame
     * are the same place — so this leaves a hole earlier in the track that a
     * search for room would fall into. The mutation run is what found that;
     * the earlier fixture passed with the anchor deleted entirely.
     */
    const p = project([
      clip({ id: 'early', start: 0, duration: 30 }),
      clip({ id: 'late', start: 200, duration: 30 })
    ])
    const { project: next, ids } = duplicateSelection(p, ['late'])
    expect(at(next, ids[0]).start).toBe(230)
    expect(at(next, ids[0]).start).not.toBe(30)
  })

  it('copies nothing when nothing is selected', () => {
    expect(copySelection(row(), [])).toBeNull()
    expect(duplicateSelection(row(), []).ids).toEqual([])
  })

  it('keeps a layer stacked rather than turning it into a sequence', () => {
    /*
     * A sticker pasted over a shot should still be over a shot. Deciding from
     * whether it was stacked WHERE IT CAME FROM, because that is what makes it
     * a layer — not which track it happens to be on.
     */
    const p = project([
      clip({ id: 'shot', trackId: 'v1', start: 0, duration: 100 }),
      clip({ id: 'sticker', trackId: 'v1', start: 10, duration: 20 })
    ])
    const board = copySelection(p, ['sticker'])!
    const { project: next, ids } = pasteClipboard(p, board, 50)
    const pasted = at(next, ids[0])
    expect(pasted.start).toBe(50)
    // It climbed to another lane rather than being pushed past the shot.
    expect(pasted.trackId).not.toBe('v1')
  })
})

describe('pasting a clip whose track has left the project since', () => {
  const track = (id: string, over: Partial<Track> = {}): Track => ({ id, kind: id.startsWith('a') ? 'audio' : 'video', name: id.toUpperCase(), muted: false, hidden: false, locked: false, ...over })
  const on = (tracks: Track[], clips: Clip[]): Project => ({ ...project(clips), tracks })
  /** Four clips at once, on V1 to V4, and what was copied of them. */
  const pile = ['v1', 'v2', 'v3', 'v4'].map((id) => clip({ id: `on-${id}`, trackId: id, start: 10, duration: 40 }))
  const board = (ids = pile.map((c) => c.id)): Clipboard => copySelection(on([...['v1', 'v2', 'v3', 'v4'].map((id) => track(id)), track('a1')], pile), ids)!
  /** Where each copy landed: its track's name, back to front, and when. */
  const landed = ({ project: p, ids }: PasteResult): [string, number][] => {
    const place = (c: Clip): number => p.tracks.findIndex((t) => t.id === c.trackId)
    return ids.map((id) => at(p, id)).sort((a, b) => place(a) - place(b)).map((c) => [p.tracks[place(c)]?.name ?? 'NO TRACK', c.start])
  }
  /** The same four, each known by its volume: a copy has an id of its own. */
  const marked = pile.map((c, i) => ({ ...c, volume: 0.1 * (i + 1) }))
  /** Which clips the copies are of, back to front. */
  const order = ({ project: p, ids }: PasteResult, from: Clip[] = marked): string[] => {
    const place = (c: Clip): number => p.tracks.findIndex((t) => t.id === c.trackId)
    return ids.map((id) => at(p, id)).sort((a, b) => place(a) - place(b)).map((copy) => from.find((c) => c.volume === copy.volume)!.id)
  }

  it('a sound lands on a track for sounds that can be heard, or on one made for it, at its frame', () => {
    const from = on([track('v1'), track('a1'), track('a2')], [clip({ id: 'song', trackId: 'a1', duration: 500 }), clip({ id: 'cut', trackId: 'a2', start: 60, duration: 20 })])
    const cut = copySelection(from, ['cut'])!
    const there = (tracks: Track[]): PasteResult => pasteClipboard(on(tracks, [from.clips[0]]), cut, 30)
    expect(landed(there([track('v1'), track('a1'), track('a3')]))).toEqual([['A3', 30]])
    // Not after the song, not on the track of the props' sounds, not where nothing is heard: on one of its own.
    const made = there([track('v1'), track('a1'), track('a3', { muted: true }), track('a4', { name: PROP_SOUND_LANE_NAME })])
    expect(landed(made).map(([, start]) => start)).toEqual([30])
    expect(made.project.tracks).toHaveLength(5)
    expect(made.project.tracks[4]).toMatchObject({ id: at(made.project, made.ids[0]).trackId, kind: 'audio' })
  })

  it('a word alone lands over what is there then, and not under it', () => {
    const word = board(['on-v4'])
    const film = (tracks: string[], busy: string[]): Project => on(tracks.map((id) => track(id)), busy.map((id) => clip({ id: `film-${id}`, trackId: id, duration: 200 })))
    expect(landed(pasteClipboard(film(['v1', 'v2', 'v3'], ['v2']), word, 30))).toEqual([['V3', 30]])
    const made = pasteClipboard(film(['v1', 'v2'], ['v2']), word, 30)
    expect(made.project.tracks.map((t) => t.kind)).toEqual(['video', 'video', 'video'])
    expect(at(made.project, made.ids[0]).trackId).toBe(made.project.tracks[2].id)
  })

  it('what was copied together keeps its order back to front, whichever of the tracks are gone', () => {
    const from = { ...board(), clips: marked }
    for (let gone = 1; gone < 16; gone++) {
      const rest = ['v1', 'v2', 'v3', 'v4'].filter((_, i) => !(gone & (1 << i)))
      for (const more of [[], ['v8'], ['v8', 'v9']]) {
        const p = on([...rest, ...more, ...(rest.length + more.length === 0 ? ['v7'] : [])].map((id) => track(id)), [])
        const got = pasteClipboard(p, from, 100)
        expect(order(got), `without ${gone}, with ${more}`).toEqual(pile.map((c) => c.id))
        expect(new Set(got.ids.map((id) => at(got.project, id).trackId)).size).toBe(4)
        expect(landed(got).every(([name, start]) => name !== 'NO TRACK' && start === 100)).toBe(true)
        expect(got.left).toBe(0)
      }
    }
  })

  it('a sound copied with them is no neighbour of theirs', () => {
    const with4 = on([...['v1', 'v2', 'v3', 'v4'].map((id) => track(id)), track('a1')], [...marked, clip({ id: 'song', trackId: 'a1', start: 10, duration: 40, volume: 0.9 })])
    const got = pasteClipboard(on([track('v1'), track('v4'), track('v8'), track('a1')], []), copySelection(with4, with4.clips.map((c) => c.id))!, 100)
    expect(order(got, with4.clips)).toEqual(['on-v1', 'on-v2', 'on-v3', 'on-v4', 'song'])
  })

  it('two that were stacked on one track are stacked the same way', () => {
    const three = on([track('v1'), track('v5')], [clip({ id: 'film', duration: 50 }), clip({ id: 'under', trackId: 'v5', duration: 50, volume: 0.2 }), clip({ id: 'over', trackId: 'v5', start: 10, duration: 20, volume: 0.4 })])
    const got = pasteClipboard(on([track('v1')], []), copySelection(three, ['film', 'under', 'over'])!, 0)
    expect(order(got, three.clips)).toEqual(['film', 'under', 'over'])
  })

  it('with the most tracks there can be, what finds none is left out and counted, and nothing pasted is no edit', () => {
    const tracks = Array.from({ length: MAX_TRACKS }, (_, i) => track(`v${i + 20}`))
    const full = on(tracks, tracks.slice(2).map((t) => clip({ id: `busy-${t.id}`, trackId: t.id, duration: 300 })))
    const none = pasteClipboard(full, board(), 30)
    expect(none).toEqual({ project: full, ids: [], toBake: [], left: 4 })
    expect(none.project).toBe(full)
    // Once the film is past, there is room for all of them.
    expect(pasteClipboard(full, board(), 400)).toMatchObject({ left: 0 })
    expect(notPastedText(4)).toBe('4 clips were not pasted: no track is free there, and the timeline already has the most it can hold (12).')
    expect(notPastedText(1)).toMatch(/^1 clip was not pasted/)
  })
})

describe('collapsing a burst of keystrokes into one undo step', () => {
  const S0 = { n: 0 }
  const S1 = { n: 1 }

  it('keeps the first keystroke of a burst', () => {
    // Otherwise the whole edit has no undo point at all.
    expect(
      collapsesIntoBurst({
        burstDepth: undefined,
        depthBefore: 5,
        depthAfter: 6,
        topEntry: S0,
        stateBefore: S0
      })
    ).toBe(false)
  })

  it('collapses a keystroke that continues an uninterrupted run', () => {
    expect(
      collapsesIntoBurst({
        burstDepth: 5,
        depthBefore: 5,
        depthAfter: 6,
        topEntry: S0,
        stateBefore: S0
      })
    ).toBe(true)
  })

  it('ends the run when something else has edited in between', () => {
    /*
     * Measured in the harness: typing, moving a clip, then typing again used to
     * collapse across the move and throw ITS undo point away — one undo took
     * back the move as well as the keystroke.
     */
    expect(
      collapsesIntoBurst({
        burstDepth: 5,
        depthBefore: 6, // a move pushed an entry since this burst last did
        depthAfter: 7,
        topEntry: S0,
        stateBefore: S0
      })
    ).toBe(false)
  })

  it('refuses when the top of the stack is not the entry this edit made', () => {
    // Depth alone cannot tell one entry from another; identity can.
    expect(
      collapsesIntoBurst({
        burstDepth: 5,
        depthBefore: 5,
        depthAfter: 6,
        topEntry: S1,
        stateBefore: S0
      })
    ).toBe(false)
  })

  it('refuses when the edit pushed nothing, or pushed more than one', () => {
    for (const depthAfter of [5, 7]) {
      expect(
        collapsesIntoBurst({
          burstDepth: 5,
          depthBefore: 5,
          depthAfter,
          topEntry: S0,
          stateBefore: S0
        }),
        `depthAfter ${depthAfter}`
      ).toBe(false)
    }
  })
})
