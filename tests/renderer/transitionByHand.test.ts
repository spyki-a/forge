import { beforeEach, describe, expect, it } from 'vitest'
import { emptyProject, type Clip, type MediaAsset, type Project } from '@shared/timeline'
import { inOneStep, useEditor } from '../../src/renderer/src/store'

/*
 * Round 4 of the fine-tuning, item 11 (docs/POLISH.md 4.11), with the REAL
 * store: a Dissolve chosen in Transition in, its Length dragged and Cut
 * pressed. Where the clip before has the room, nothing on any track moves, the
 * drag is one undo step, and Cut puts the project back as it was. Without the
 * room, today's closing-up and today's Cut, exactly.
 */

const state = useEditor.getState

const asset = (id: string, kind: MediaAsset['kind'], durationFrames: number): MediaAsset => ({
  id, path: `/media/${id}`, name: id, kind, durationFrames, width: kind === 'audio' ? null : 1920, height: kind === 'audio' ? null : 1080,
  fps: 30, hasVideo: kind !== 'audio', hasAudio: kind !== 'image', size: 1
})
const clip = (id: string, assetId: string, trackId: string, start: number, duration: number, over: Partial<Clip> = {}): Clip => ({
  id, assetId, trackId, start, duration, inPoint: 0, volume: 1,
  transform: { x: 0, y: 0, scale: 1, rotation: 0, opacity: 1 },
  color: { brightness: 0, contrast: 1, saturation: 1 },
  ...over
})

/** Two clips on V1 (the first over `first`), a third after them, a title on V2 and music on A1. */
function start(first: Partial<Clip> = {}): Project {
  const project: Project = {
    ...emptyProject('by hand'),
    assets: [asset('photo', 'image', 150), asset('film', 'video', 200), asset('song', 'audio', 900), asset('card', 'image', 300)],
    clips: [
      clip('A', 'film', 'v1', 0, 100, first),
      clip('B', 'photo', 'v1', 100, 100),
      clip('C', 'photo', 'v1', 200, 60),
      clip('T', 'card', 'v2', 150, 40, { solid: { color: '#ffffff', opacity: 1, version: 1 } }),
      clip('M', 'song', 'a1', 0, 600)
    ]
  }
  useEditor.setState({ ...useEditor.getInitialState(), project, selectedClipId: 'B', selectedClipIds: ['B'], past: [], future: [], notices: [] })
  return project
}

const at = (id: string): Clip => state().project.clips.find((c) => c.id === id)!
const starts = (p: Project): Record<string, number> => Object.fromEntries(p.clips.map((c) => [c.id, c.start]))

beforeEach(() => {
  start()
})

describe('a Dissolve chosen by hand', () => {
  it('moves no clip on any track when the clip before has footage to spare, in one undo step', () => {
    const before = start()
    state().setTransition('B', 'dissolve')
    expect(starts(state().project)).toEqual(starts(before))
    expect(at('T').start).toBe(150)
    expect(at('M').start).toBe(0)
    expect(at('A').duration).toBe(115)
    expect(at('B').transitionIn).toEqual({ id: 'dissolve', durationFrames: 15, anchored: true })
    expect(state().past).toHaveLength(1)
  })

  it('a Length drag up to its stop and back is one undo step that moves nothing, and Cut puts everything back', () => {
    // 30 frames of film after A's out point.
    const before = start({ inPoint: 70 })
    state().setTransition('B', 'dissolve', 10)
    const drag = {}
    for (const frames of [12, 20, 35, 60, 25, 8]) {
      inOneStep(drag, () => state().setTransition('B', 'dissolve', frames))
      expect(starts(state().project), `length ${frames}`).toEqual(starts(before))
    }
    expect(state().past).toHaveLength(2)
    expect(at('B').transitionIn?.durationFrames).toBe(8)
    expect(at('A').duration).toBe(108)
    state().clearTransition('B')
    expect(state().project).toEqual(before)
    // Undo of the Cut, the drag and the Dissolve, one step each.
    state().undo()
    expect(at('B').transitionIn?.durationFrames).toBe(8)
    state().undo()
    expect(at('B').transitionIn?.durationFrames).toBe(10)
    state().undo()
    expect(state().project).toEqual(before)
  })

  it('a Length pushed past the footage changes nothing more and writes no step', () => {
    start({ inPoint: 80 })
    state().setTransition('B', 'dissolve', 20)
    expect(at('B').transitionIn?.durationFrames).toBe(20)
    const project = state().project
    state().setTransition('B', 'dissolve', 30)
    expect(state().project).toBe(project)
    expect(state().past).toHaveLength(1)
  })

  it('without the footage closes its own track up as it always did, and Cut is the same round trip', () => {
    const before = start({ inPoint: 100 })
    state().setTransition('B', 'dissolve', 14)
    expect(at('A').duration).toBe(100)
    expect(at('B').start).toBe(86)
    expect(at('C').start).toBe(186)
    // Other tracks stay where they were, as they always did.
    expect(at('T').start).toBe(150)
    expect(at('B').transitionIn).toEqual({ id: 'dissolve', durationFrames: 14 })
    state().setTransition('B', 'dissolve', 20)
    expect(at('B').start).toBe(80)
    expect(at('A').duration).toBe(100)
    state().clearTransition('B')
    expect(state().project).toEqual(before)
  })
})
