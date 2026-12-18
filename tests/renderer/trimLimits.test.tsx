import { beforeEach, describe, expect, it, vi } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { DEFAULT_TEXT, clipEnd, emptyProject, type Clip, type MediaAsset, type Project } from '@shared/timeline'
import { sourceFramesFor } from '@shared/render/speed'
import { heldNudge } from '../../src/renderer/src/shortcutKeys'

/*
 * Round 4 of the fine-tuning, "the timeline does what you drag", its trim
 * limits (docs/POLISH.md Round 4, items 1, 7 and 4), against the REAL store:
 *
 *  1. a photo, or a clip that draws itself, is not cut to its asset's 5 or
 *     10 s by a trim, and its head reaches the timeline's frame 0; a video or
 *     a sound still stops at its footage;
 *  7. the Trimmer's waveform picks a SOURCE range, and the clip's length is
 *     that range at the clip's own speed or ramp;
 *  4. a hand trim, a Duration, a waveform handle, a nudge and a group move
 *     stop at a clip in their way on the track, applied last; an overlap that
 *     is already there never blocks; a step that is fully blocked writes no
 *     undo step.
 *
 * The Inspector is rendered once, through a store mocked to a plain selector
 * over the real store's state (as tests/renderer/graphicPanel.test.tsx does),
 * for the Duration range's top.
 */

vi.mock('../../src/renderer/src/store', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../src/renderer/src/store')>()
  const store = real.useEditor
  const useEditor = Object.assign((select: (s: unknown) => unknown) => select(store.getState()), {
    getState: store.getState,
    setState: store.setState,
    getInitialState: store.getInitialState,
    subscribe: store.subscribe
  })
  return { ...real, useEditor }
})
vi.mock('../../src/renderer/src/exportBakers', () => ({ liveBakers: {} }))
vi.mock('../../src/renderer/src/captionBake', () => ({ bakeCaptions: async () => null }))

const { useEditor, inOneStep } = await import('../../src/renderer/src/store')
const { Inspector } = await import('../../src/renderer/src/components/Inspector')

const FPS = 30
const state = useEditor.getState
const clipOf = (id: string): Clip => state().project.clips.find((c) => c.id === id)!
const history = (): number => state().past.length

const asset = (id: string, kind: MediaAsset['kind'], durationFrames: number): MediaAsset => ({
  id, path: `/media/${id}`, name: id, kind, durationFrames, width: kind === 'audio' ? null : 1080, height: kind === 'audio' ? null : 1920,
  fps: FPS, hasVideo: kind !== 'audio', hasAudio: kind !== 'image', size: 1
})
const clip = (id: string, assetId: string, start: number, duration: number, over: Partial<Clip> = {}): Clip => ({
  id, assetId, trackId: 'v1', start, duration, inPoint: 0, volume: 1,
  transform: { x: 0, y: 0, scale: 1, rotation: 0, opacity: 1 },
  color: { brightness: 0, contrast: 1, saturation: 1 },
  ...over
})

/** A photo (5 s asset), a video (20 s), a sound (20 s), a text and a colour card (10 s assets). */
const ASSETS = [asset('photo', 'image', 150), asset('film', 'video', 600), asset('song', 'audio', 600), asset('words', 'image', 300), asset('card', 'image', 300)]

function start(clips: Clip[]): void {
  const base = emptyProject('trims')
  const project: Project = { ...base, settings: { ...base.settings, fps: FPS }, assets: ASSETS, clips }
  useEditor.setState({
    ...useEditor.getInitialState(),
    project,
    selectedClipId: clips[0]?.id ?? null,
    selectedClipIds: clips[0] ? [clips[0].id] : [],
    playhead: 0,
    past: [],
    future: [],
    notices: []
  })
}

beforeEach(() => {
  vi.stubGlobal('window', { forge: {} })
})

/* ------------------------------------------------------------ item 1 */

describe('item 1: a photo’s length is not its asset’s', () => {
  it('a photo’s end trims past its 5 s asset', () => {
    start([clip('p', 'photo', 30, 150)])
    state().trimClipEnd('p', 30 + 600)
    expect(clipOf('p')).toMatchObject({ start: 30, duration: 600, inPoint: 0 })
  })

  it('a photo already longer than its asset is not cut back when its edge is touched', () => {
    start([clip('p', 'photo', 0, 1200)])
    state().trimClipEnd('p', 1199)
    expect(clipOf('p').duration).toBe(1199)
  })

  it('a photo’s start trims earlier, keeps its in-point, and stops at frame 0', () => {
    start([clip('p', 'photo', 100, 150)])
    state().trimClipStart('p', 40)
    expect(clipOf('p')).toMatchObject({ start: 40, duration: 210, inPoint: 0 })
    state().trimClipStart('p', -50)
    expect(clipOf('p')).toMatchObject({ start: 0, duration: 250, inPoint: 0 })
  })

  it('a text clip and a colour card trim past their asset’s ten seconds', () => {
    start([
      clip('t', 'words', 0, 300, { text: { ...DEFAULT_TEXT, version: 1 } }),
      clip('s', 'card', 0, 300, { trackId: 'v2', solid: { color: '#ff0000', opacity: 1, version: 1 } })
    ])
    state().trimClipEnd('t', 450)
    state().trimClipEnd('s', 500)
    expect(clipOf('t').duration).toBe(450)
    expect(clipOf('s').duration).toBe(500)
  })

  it('a video still stops at its footage on both edges', () => {
    start([clip('v', 'film', 100, 200, { inPoint: 30 })])
    state().trimClipEnd('v', 100 + 2000)
    expect(clipOf('v')).toMatchObject({ start: 100, duration: 570, inPoint: 30 })
    state().trimClipStart('v', 0)
    expect(clipOf('v')).toMatchObject({ start: 70, duration: 600, inPoint: 0 })
  })

  it('the Duration range’s top is never below the clip’s own length', () => {
    start([clip('p', 'photo', 0, 1200)])
    const html = renderToStaticMarkup(createElement(Inspector))
    const ranges = [...html.matchAll(/>Duration<\/span><input type="range"[^>]*?max="(\d+)"[^>]*?value="(\d+)"/g)]
    expect(ranges).toHaveLength(1)
    expect(Number(ranges[0][1])).toBeGreaterThanOrEqual(1200)
    expect(Number(ranges[0][2])).toBe(1200)
    // A short clip keeps the old top of fifteen seconds.
    start([clip('p', 'photo', 0, 60)])
    const short = [...renderToStaticMarkup(createElement(Inspector)).matchAll(/>Duration<\/span><input type="range"[^>]*?max="(\d+)"/g)]
    expect(short.map((m) => Number(m[1]))).toEqual([15 * FPS])
  })
})

/* ------------------------------------------------------------ item 7 */

describe('item 7: the waveform’s range at the clip’s speed', () => {
  it('at 2× a source range of 120 frames plays for 60', () => {
    start([clip('v', 'film', 0, 100, { speed: 2 })])
    state().setSourceRange('v', 30, 150)
    expect(clipOf('v')).toMatchObject({ inPoint: 30, duration: 60 })
    expect(sourceFramesFor(clipOf('v'))).toBe(120)
  })

  it('at 0.5× a source range of 60 frames plays for 120', () => {
    start([clip('v', 'film', 0, 100, { speed: 0.5 })])
    state().setSourceRange('v', 0, 60)
    expect(clipOf('v')).toMatchObject({ inPoint: 0, duration: 120 })
    expect(sourceFramesFor(clipOf('v'))).toBe(60)
  })

  it('a ramp keeps its rates, and its length reads no more footage than the range', () => {
    start([clip('v', 'film', 0, 100, { ramp: { from: 1, to: 0.25 } })])
    state().setSourceRange('v', 60, 180)
    const c = clipOf('v')
    expect(c.ramp).toEqual({ from: 1, to: 0.25 })
    expect(c.inPoint).toBe(60)
    // Slower than 1× on average, so longer than the 120 frames of footage.
    expect(c.duration).toBeGreaterThan(120)
    expect(sourceFramesFor(c)).toBeLessThanOrEqual(120)
    expect(sourceFramesFor(c)).toBeGreaterThanOrEqual(119)
  })

  it('never more footage than the file holds, at 2× to the file’s end', () => {
    start([clip('v', 'film', 0, 100, { speed: 2 })])
    state().setSourceRange('v', 479, 9999)
    const c = clipOf('v')
    expect(c.inPoint).toBe(479)
    expect(c.inPoint + sourceFramesFor(c)).toBeLessThanOrEqual(600)
    expect(c.duration).toBe(60)
  })

  it('at 1× the numbers are as before: the range is the length', () => {
    start([clip('v', 'film', 0, 100)])
    state().setSourceRange('v', 30, 150)
    expect(clipOf('v')).toMatchObject({ inPoint: 30, duration: 120 })
  })

  it('the Trimmer’s waveform and the music range read the source end through sourceFramesFor, at every site', () => {
    const read = (name: string): string => readFileSync(resolve(__dirname, `../../src/renderer/src/components/${name}`), 'utf8')
    const wave = read('Waveform.tsx')
    const music = read('MusicRange.tsx')
    // The timeline length taken as a source length: none left in either.
    expect([...wave.matchAll(/clip\.inPoint \+ clip\.duration/g)]).toHaveLength(0)
    expect([...music.matchAll(/clip\.inPoint \+ clip\.duration/g)]).toHaveLength(0)
    // The waveform: the kept region's end, the handle, the timecode and the in handle's press.
    expect([...wave.matchAll(/clip\.inPoint \+ sourceFramesFor\(clip\)/g)]).toHaveLength(4)
    // Its playhead line maps through the clip's speed.
    expect([...wave.matchAll(/const sourceFrame = sourceFrameFor\(clip, playhead\)/g)]).toHaveLength(1)
    // The music range: one kept span, and no clip.duration read at all.
    expect([...music.matchAll(/const kept = sourceFramesFor\(clip\)/g)]).toHaveLength(1)
    expect([...music.matchAll(/clip\.duration/g)]).toHaveLength(0)
  })

  it('an in-handle drag, move by move, trims: the range’s end held from the press does not slide (2×, 1.5×, 1×)', () => {
    for (const speed of [2, 1.5, 1]) {
      start([clip('v', 'film', 0, 50, { speed })])
      // What the Waveform and the music range do: the end taken once, at the press.
      const end = clipOf('v').inPoint + sourceFramesFor(clipOf('v'))
      const lengths = new Set<number>()
      for (let frame = 11; frame <= 30; frame++) {
        state().setSourceRange('v', frame, end, 'in')
        const c = clipOf('v')
        expect(c.inPoint).toBe(frame)
        // Never past the end, and at most one frame short of it (an odd range at 2×).
        expect(c.inPoint + sourceFramesFor(c)).toBeLessThanOrEqual(end)
        expect(c.inPoint + sourceFramesFor(c)).toBeGreaterThanOrEqual(end - 1)
        lengths.add(c.duration)
      }
      // The clip shortens as the in point moves up: a trim, not a slip.
      expect(lengths.size).toBeGreaterThan(5)
    }
  })

  it('the Waveform and the music range hold the range’s end from the press and name the in handle', () => {
    const read = (name: string): string => readFileSync(resolve(__dirname, `../../src/renderer/src/components/${name}`), 'utf8')
    const wave = read('Waveform.tsx')
    const music = read('MusicRange.tsx')
    expect([...wave.matchAll(/setSourceRange\(clip\.id, frame, heldEnd\.current, 'in'\)/g)]).toHaveLength(1)
    expect([...wave.matchAll(/heldEnd\.current = clip\.inPoint \+ sourceFramesFor\(clip\)/g)]).toHaveLength(1)
    expect([...music.matchAll(/const out = heldEnd\.current\n/g)]).toHaveLength(1)
    expect([...music.matchAll(/setSourceRange\(clip\.id, Math\.min\(frame, out - minimum\), out, 'in'\)/g)]).toHaveLength(1)
    expect([...music.matchAll(/heldEnd\.current = clip\.inPoint \+ kept/g)]).toHaveLength(1)
  })

  it('a held frame is left alone', () => {
    start([clip('v', 'film', 0, 90, { hold: true, inPoint: 40 })])
    const before = state().project
    state().setSourceRange('v', 0, 300)
    expect(state().project).toBe(before)
  })
})

/* ------------------------------------------------------------ item 4 */

describe('item 4: a hand edit stops at a neighbour', () => {
  /** A@0-100, B@100-200, C@250-350, all photos on V1: B has 0 frames before it and 50 after. */
  const row = (): Clip[] => [clip('A', 'photo', 0, 100), clip('B', 'photo', 100, 100), clip('C', 'photo', 250, 100)]

  it('a tail trim stops at the next clip’s start; fully blocked, no undo step', () => {
    start(row())
    state().trimClipEnd('B', 400)
    expect(clipEnd(clipOf('B'))).toBe(250)
    expect(history()).toBe(1)
    state().trimClipEnd('B', 500)
    expect(history()).toBe(1)
  })

  it('a head trim stops at the clip before; fully blocked, no undo step', () => {
    start([clip('A', 'photo', 0, 100), clip('B', 'photo', 160, 100)])
    state().trimClipStart('B', 20)
    expect(clipOf('B')).toMatchObject({ start: 100, duration: 160 })
    expect(history()).toBe(1)
    state().trimClipStart('B', 0)
    expect(history()).toBe(1)
  })

  it('the Duration slider stops at the next clip; fully blocked, no undo step', () => {
    start(row())
    state().setClipDuration('B', 100 + 500)
    expect(clipOf('B').duration).toBe(150)
    expect(history()).toBe(1)
    state().setClipDuration('B', 900)
    expect(history()).toBe(1)
    // Shorter is never blocked.
    state().setClipDuration('B', 40)
    expect(clipOf('B').duration).toBe(40)
  })

  it('the waveform’s out handle lowers the out point at the next clip', () => {
    start([clip('v', 'film', 0, 100), clip('n', 'film', 150, 100)])
    state().setSourceRange('v', 0, 400)
    expect(clipOf('v')).toMatchObject({ inPoint: 0, duration: 150 })
    expect(history()).toBe(1)
    state().setSourceRange('v', 0, 500)
    expect(history()).toBe(1)
  })

  it('the waveform’s in handle raises the in point at the next clip, the range’s end kept', () => {
    start([clip('v', 'film', 0, 100, { inPoint: 300 }), clip('n', 'film', 150, 100)])
    // The in handle pulled from 300 to 0, its end where it was (400): 400 frames would reach 250 over the neighbour.
    state().setSourceRange('v', 0, 400, 'in')
    expect(clipOf('v')).toMatchObject({ inPoint: 250, duration: 150 })
    expect(clipOf('v').inPoint + sourceFramesFor(clipOf('v'))).toBe(400)
  })

  it('the in handle, held end and all, still raises the in point at the next clip after an odd range at 2×', () => {
    start([clip('v', 'film', 0, 50, { speed: 2, inPoint: 301 }), clip('n', 'film', 80, 100)])
    const end = 301 + sourceFramesFor(clipOf('v'))
    // An odd range first: it plays one frame short of the held end.
    state().setSourceRange('v', 300, end, 'in')
    expect(clipOf('v').inPoint + sourceFramesFor(clipOf('v'))).toBe(end - 1)
    // Then far enough to reach the neighbour: the in point stops, the end stays.
    state().setSourceRange('v', 100, end, 'in')
    expect(clipOf('v')).toMatchObject({ inPoint: end - 160, duration: 80 })
  })

  it('at 2× the waveform’s stop is in timeline frames', () => {
    start([clip('v', 'film', 0, 50, { speed: 2 }), clip('n', 'film', 80, 100)])
    state().setSourceRange('v', 0, 400)
    expect(clipOf('v')).toMatchObject({ inPoint: 0, duration: 80 })
    expect(sourceFramesFor(clipOf('v'))).toBe(160)
  })

  it('a nudge stops at the next clip; fully blocked, no undo step', () => {
    start([clip('A', 'photo', 0, 100), clip('B', 'photo', 103, 100)])
    state().selectMany(['A'])
    state().nudgeSelection(10)
    expect(clipOf('A').start).toBe(3)
    expect(history()).toBe(1)
    state().nudgeSelection(10)
    expect(history()).toBe(1)
    state().nudgeSelection(-1)
    expect(clipOf('A').start).toBe(2)
  })

  it('a held nudge into a wall is one step, and a fully blocked hold leaves the history as it was', () => {
    start([clip('A', 'photo', 0, 100), clip('B', 'photo', 102, 100)])
    state().selectMany(['A'])
    const nudge = heldNudge(inOneStep, (frames) => state().nudgeSelection(frames))
    const press = (repeat: boolean): void => nudge({ repeat, preventDefault: () => undefined }, 1)
    press(false)
    press(true)
    press(true)
    press(true)
    expect(clipOf('A').start).toBe(2)
    expect(history()).toBe(1)
    // A new hold against the wall: nothing moves and nothing is written.
    press(false)
    press(true)
    expect(clipOf('A').start).toBe(2)
    expect(history()).toBe(1)
    state().undo()
    expect(clipOf('A').start).toBe(0)
  })

  it('a group move stops at a clip in its way, and a step back still works', () => {
    start([clip('A', 'photo', 0, 50), clip('B', 'photo', 60, 40), clip('C', 'photo', 130, 50), clip('D', 'photo', 0, 50, { trackId: 'v2' })])
    const origins = new Map([['A', 0], ['B', 60], ['D', 0]])
    const opened = state().begin()
    state().moveSelectionTo(origins, 100)
    expect([clipOf('A').start, clipOf('B').start, clipOf('D').start]).toEqual([30, 90, 30])
    state().moveSelectionTo(origins, 10)
    expect([clipOf('A').start, clipOf('B').start, clipOf('D').start]).toEqual([10, 70, 10])
    if (opened) state().commit()
    expect(history()).toBe(1)
  })

  it('a group move fully blocked writes no undo step', () => {
    start([clip('A', 'photo', 0, 50), clip('B', 'photo', 50, 50)])
    state().moveSelectionTo(new Map([['A', 0]]), 20)
    expect(clipOf('A').start).toBe(0)
    expect(history()).toBe(0)
  })

  it('a transition pair can still be trimmed into each other', () => {
    // B dissolves in over A's last 14 frames; C sits after B.
    start([clip('A', 'film', 0, 100), clip('B', 'film', 86, 100, { inPoint: 100, transitionIn: { id: 'dissolve', durationFrames: 14 } }), clip('C', 'film', 300, 50)])
    state().trimClipStart('B', 70)
    expect(clipOf('B').start).toBe(70)
    state().trimClipEnd('A', 120)
    expect(clipEnd(clipOf('A'))).toBe(120)
    // B's tail still stops at C.
    state().trimClipEnd('B', 900)
    expect(clipEnd(clipOf('B'))).toBe(300)
  })

  it('a deliberate stack loaded as it was stays editable', () => {
    // Two photos stacked on one track (a project's own overlap): each grows over the other freely.
    start([clip('A', 'photo', 0, 100), clip('B', 'photo', 50, 100)])
    state().trimClipEnd('A', 140)
    state().trimClipStart('B', 10)
    expect(clipOf('A')).toMatchObject({ start: 0, duration: 140 })
    expect(clipOf('B')).toMatchObject({ start: 10, duration: 140 })
  })
})
