import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { snapFrame, snapTargets, splitFrameAt, trimHandlePx } from '@shared/edit/snap'
import type { Clip } from '@shared/timeline'

/*
 * Round 4, items 5, 6 and 15: the timeline pointer's arithmetic
 * (src/shared/edit/snap.ts), which Timeline.tsx calls.
 */

const clip = (id: string, start: number, duration: number, over: Partial<Clip> = {}): Clip => ({
  id, assetId: `a-${id}`, trackId: 'v1', start, duration, inPoint: 0, volume: 1,
  transform: { x: 0, y: 0, scale: 1, rotation: 0, opacity: 1 },
  color: { brightness: 0, contrast: 1, saturation: 1 }, ...over
})

/** The default zoom, 0.6 px a frame, and the timeline's 7 px threshold: 11.67 frames. */
const THRESHOLD = 7 / 0.6

describe('what a drag snaps to', () => {
  const project = {
    clips: [
      clip('dragged', 101, 50),
      clip('next', 200, 40),
      clip('before', 0, 80),
      clip('graphic', 300, 60, { graphic: {} as NonNullable<Clip['graphic']> }),
      clip('whoosh', 300, 20, { forGraphic: 'graphic', trackId: 'a1' })
    ]
  }

  it('leaves out the dragged clips by id, keeps 0, the playhead and every other clip’s edges', () => {
    const targets = snapTargets(project, 77, new Set(['dragged']))
    expect(targets).toContain(0)
    expect(targets).toContain(77)
    for (const edge of [80, 200, 240, 300, 360, 320]) expect(targets).toContain(edge)
    // The dragged clip's own edges are not targets…
    expect(targets).not.toContain(151)
    // …but a neighbour's edge on the very frame the dragged clip sits on still is (left out by value, it was not).
    const abutting = { clips: [clip('dragged', 101, 50), clip('left', 0, 101)] }
    expect(snapTargets(abutting, 0, new Set(['dragged']))).toContain(101)
    expect(snapFrame(104, snapTargets(abutting, 0, new Set(['dragged'])), THRESHOLD)).toBe(101)
  })

  it('a group leaves out every member; a graphic leaves out its own sounds with it', () => {
    const group = snapTargets(project, 0, new Set(['dragged', 'next']))
    expect(group).not.toContain(151)
    expect(group).not.toContain(240)
    expect(group).toContain(300)
    const graphic = snapTargets(project, 0, new Set(['graphic']))
    expect(graphic).not.toContain(360)
    // The whoosh's end, 320, is no target while its graphic is dragged.
    expect(graphic).not.toContain(320)
    expect(graphic).toContain(200)
  })

  it('a one-frame move is not pulled back to where the clip already is', () => {
    // It started at 100 and is at 101 after the first step: the pointer now asks for 102.
    expect(snapFrame(102, snapTargets(project, 500, new Set(['dragged'])), THRESHOLD)).toBe(102)
    // And it still clicks onto a neighbour's edge and the playhead.
    expect(snapFrame(196, snapTargets(project, 500, new Set(['dragged'])), THRESHOLD)).toBe(200)
    expect(snapFrame(495, snapTargets(project, 500, new Set(['dragged'])), THRESHOLD)).toBe(500)
    expect(snapFrame(5, snapTargets({ clips: [clip('dragged', 30, 10)] }, 500, new Set(['dragged'])), THRESHOLD)).toBe(0)
  })

  it('snaps to the nearest target closer than the threshold, and otherwise to the whole frame', () => {
    expect(snapFrame(108.4, [0, 100, 120], THRESHOLD)).toBe(100)
    expect(snapFrame(116, [0, 100, 120], THRESHOLD)).toBe(120)
    expect(snapFrame(150.4, [0, 100, 120], THRESHOLD)).toBe(150)
  })

  it('Timeline.tsx snaps every drag against its dragged ids, not the origin’s edges by value', () => {
    const timeline = readFileSync(resolve(__dirname, '..', 'src/renderer/src/components/Timeline.tsx'), 'utf8')
    expect(timeline).not.toContain('ownEdges')
    expect(timeline).not.toContain('useSnapTargets')
    expect([...timeline.matchAll(/const dragged = new Set\(state\.group \?\? \[state\.clipId\]\)/g)]).toHaveLength(1)
    // The group move, the single move and the two trims.
    expect([...timeline.matchAll(/snap\([^()]*(?:\([^()]*\)[^()]*)*, dragged\)/g)]).toHaveLength(4)
    expect([...timeline.matchAll(/snapFrame\(frame, snapTargets\(project, playhead, skip\), SNAP_PX \/ zoom\)/g)]).toHaveLength(1)
  })
})

describe('a clip’s trim handles', () => {
  it('are eight pixels on a wide clip and a quarter of a narrow one, and none under two', () => {
    expect(trimHandlePx(6)).toBe(0)
    expect(trimHandlePx(7)).toBe(0)
    expect(trimHandlePx(8)).toBe(2)
    expect(trimHandlePx(12)).toBe(3)
    expect(trimHandlePx(16)).toBe(4)
    expect(trimHandlePx(31)).toBe(7)
    expect(trimHandlePx(32)).toBe(8)
    expect(trimHandlePx(400)).toBe(8)
  })

  it('never cover more than half the clip together', () => {
    for (let w = 6; w <= 64; w++) expect(2 * trimHandlePx(w), String(w)).toBeLessThanOrEqual(w / 2)
  })

  it('Timeline.tsx draws them at that width, only when there are any', () => {
    const timeline = readFileSync(resolve(__dirname, '..', 'src/renderer/src/components/Timeline.tsx'), 'utf8')
    expect([...timeline.matchAll(/const handle = trimHandlePx\(width\)/g)]).toHaveLength(1)
    expect([...timeline.matchAll(/\{handle > 0 && \(/g)]).toHaveLength(1)
    expect([...timeline.matchAll(/style=\{\{ width: handle \}\}/g)]).toHaveLength(2)
  })
})

describe('the frame "Split here" cuts at', () => {
  it('is the frame under the pointer', () => {
    expect(splitFrameAt({ start: 100, duration: 50 }, 40, 2)).toBe(120)
    expect(splitFrameAt({ start: 100, duration: 50 }, 21, 0.6)).toBe(135)
  })

  it('is kept one frame inside the clip at either edge', () => {
    expect(splitFrameAt({ start: 100, duration: 50 }, 0, 2)).toBe(101)
    expect(splitFrameAt({ start: 100, duration: 50 }, 500, 2)).toBe(149)
    // A three-frame clip is drawn at least 6 px wide: the far end of its box is past its last frame.
    expect(splitFrameAt({ start: 100, duration: 3 }, 6, 0.6)).toBe(102)
    expect(splitFrameAt({ start: 100, duration: 2 }, 3, 0.6)).toBe(101)
  })
})
