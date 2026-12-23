import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createElement } from 'react'
import { REEL_RULE } from '@shared/automation/reel'
import { emptyProject, type Clip, type MediaAsset } from '@shared/timeline'
import { fire, mountTree, wordsOf, type El, type Mounted } from './cardRunner'
import { pageWindow } from './pageWindow'

/*
 * Beat sync's buttons under a double-click (UI round 1, decisions U21 and
 * U22). The same row as One photo's, with the same fault until 2026-12-23: the
 * press of Build brings Stop in at the right end of its row, and Clear gives
 * its place back to Build, so the second click of a double-click stopped the
 * build it had just started, or built again what it had just cleared. The row
 * takes the first click of a burst only, and the rest of the burst is dropped
 * wherever it lands (tools/shared.ts onePress), because Clear with a shot
 * selected closes the dock and the panel slides.
 *
 * The panel runs for real over cardRunner.ts's hooks; the store's build is a
 * stand-in that changes what the real one changes on the press.
 */

vi.mock('react', async (original) => (await import('./cardRunner')).standInReact(await original<typeof import('react')>()))
vi.mock('../../src/renderer/src/store', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../src/renderer/src/store')>()
  const { getState } = real.useEditor
  return { ...real, useEditor: Object.assign((select: (s: unknown) => unknown) => select(getState()), { ...real.useEditor }) }
})

// The song's waveform strip draws from a canvas and a decoded file: not this test's subject.
vi.mock('../../src/renderer/src/components/MusicRange', () => ({ MusicRange: () => null }))

const { useEditor } = await import('../../src/renderer/src/store')
const { BeatSync } = await import('../../src/renderer/src/components/tools/BeatSync')

const PHOTO: MediaAsset = {
  id: 'photo', path: '/p/photo.jpg', name: 'photo.jpg', kind: 'image', durationFrames: 150,
  width: 1600, height: 1067, fps: null, hasVideo: true, hasAudio: false, size: 10
}
const SONG: MediaAsset = {
  id: 'song', path: '/p/song.mp3', name: 'song.mp3', kind: 'audio', durationFrames: 900,
  width: null, height: null, fps: 30, hasVideo: false, hasAudio: true, size: 1
}
const clip = (id: string, assetId: string, trackId: string, over: Partial<Clip> = {}): Clip => ({
  id, assetId, trackId, start: 0, duration: 900, inPoint: 0, volume: 1,
  transform: { x: 0, y: 0, scale: 1, rotation: 0, opacity: 1 }, color: { brightness: 0, contrast: 1, saturation: 1 }, ...over
})

const build = vi.fn(async () => useEditor.setState({ reelBuilding: true, reelMaker: 'Beat sync' }))
const stop = vi.fn()

function open(shots: number): Mounted {
  useEditor.setState({
    ...useEditor.getInitialState(),
    buildReel: build,
    cancelReel: stop,
    project: {
      ...emptyProject(),
      assets: [PHOTO, SONG],
      clips: [
        clip('song', 'song', 'a1'),
        ...Array.from({ length: shots }, (_, i) =>
          clip(`s${i}`, 'photo', 'v1', { start: i * 30, duration: 30, generatedBy: { rule: REEL_RULE, reason: 'the bar' } }))
      ]
    }
  })
  return mountTree(createElement(BeatSync))
}

const button = (m: Mounted, label: string): El => {
  const found = m.all().filter((el) => el.type === 'button' && wordsOf(el) === label)
  expect(found, label).toHaveLength(1)
  return found[0]
}
/** The row the three buttons stand in: found by its buttons, so the test fails and does not throw while the row hears nothing. */
const row = (m: Mounted): El => {
  const found = m.all().filter((el) => el.type === 'div' && ['Analyse & build', 'Rebuild', 'Building'].some((w) => wordsOf(el).startsWith(w)))
  expect(found.length).toBeGreaterThan(0)
  // The innermost one: the row itself, not the panel around it.
  return found[found.length - 1]
}
/** A click as the page sends it: from the window down through the row, either of which may stop it there. */
function click(m: Mounted, label: string, detail: number): void {
  const el = button(m, label)
  expect(wordsOf(row(m))).toContain(label)
  if (!page.press(detail)) return
  let stopped = false
  const hears = row(m).props.onClickCapture as undefined | ((e: unknown) => void)
  if (hears) fire(m, row(m), 'onClickCapture', { detail, stopPropagation: () => (stopped = true) })
  if (!stopped && !el.props.disabled) fire(m, el, 'onClick', { detail })
}
const shots = (): number => useEditor.getState().project.clips.filter((c) => c.generatedBy?.rule === REEL_RULE).length

let page = pageWindow()
beforeEach(() => {
  page = pageWindow()
  vi.stubGlobal('window', page.window)
  build.mockClear()
  stop.mockClear()
})
afterEach(() => {
  vi.unstubAllGlobals()
  useEditor.setState(useEditor.getInitialState(), true)
})

describe('a double-click on Beat sync’s buttons is one press', () => {
  it('the row is the one element of the panel that hears a click before its children', () => {
    const m = open(3)
    const hearing = m.all().filter((el) => 'onClickCapture' in el.props)
    expect(hearing).toHaveLength(1)
    expect(hearing[0]).toBe(row(m))
  })

  it.each([['nothing built yet', 0, 'Analyse & build'], ['a reel already built', 3, 'Rebuild']])('Build, with %s: it builds once, and Stop, which comes in under it, is not pressed', (_name, n, label) => {
    const m = open(n)
    click(m, label, 1)
    expect(build).toHaveBeenCalledTimes(1)
    click(m, 'Stop', 2)
    click(m, 'Stop', 3)
    expect(stop).not.toHaveBeenCalled()
    // A press of its own stops it, by the pointer or by a key.
    click(m, 'Stop', 1)
    click(m, 'Stop', 0)
    expect(stop).toHaveBeenCalledTimes(2)
  })

  it('no button takes the second click of a burst that began outside the row', () => {
    const m = open(3)
    expect(page.listening()).toBe(0)
    click(m, 'Rebuild', 2)
    click(m, 'Clear', 2)
    expect(build).not.toHaveBeenCalled()
    expect(shots()).toBe(3)
  })

  it('Clear: the shots go, and Build, which takes its place, does not start', () => {
    const m = open(3)
    click(m, 'Clear', 1)
    expect(shots()).toBe(0)
    click(m, 'Analyse & build', 2)
    expect(build).not.toHaveBeenCalled()
    click(m, 'Analyse & build', 0)
    expect(build).toHaveBeenCalledTimes(1)
  })

  it('the rest of that double-click does nothing above the row either: with a shot selected Clear closes the dock and the panel slides', () => {
    const m = open(3)
    useEditor.getState().select('s0')
    click(m, 'Clear', 1)
    expect(shots()).toBe(0)
    // The sliders above move on the mousedown, so a press is heard whole or not at all.
    expect(page.press(2)).toBe(false)
    expect(page.press(1)).toBe(true)
    expect(page.press(2)).toBe(true)
    expect(page.listening()).toBe(0)
  })

  it('a key press arms nothing: the next double-click elsewhere on the page is heard whole', () => {
    const m = open(3)
    click(m, 'Clear', 0)
    expect(shots()).toBe(0)
    expect(page.listening()).toBe(0)
    expect(page.press(2)).toBe(true)
  })
})
