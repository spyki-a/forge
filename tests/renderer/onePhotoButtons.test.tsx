import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createElement } from 'react'
import { ONE_PHOTO_RULE } from '@shared/automation/onePhoto'
import { emptyProject, type Clip, type MediaAsset } from '@shared/timeline'
import { fire, mountTree, wordsOf, type El, type Mounted } from './cardRunner'
import { pageWindow } from './pageWindow'

/*
 * One photo's buttons under a double-click (UI round 1, decision U21). The
 * press of Build brings Stop in at the right end of its row, and Clear gives
 * its place back to Build: the second click of a double-click then stopped the
 * build it had just started, or built again what it had just cleared. The row
 * takes the first click of a burst only.
 *
 * The panel runs for real over cardRunner.ts's hooks; the store's two builds
 * are stand-ins that change what the real ones change on the press.
 */

vi.mock('react', async (original) => (await import('./cardRunner')).standInReact(await original<typeof import('react')>()))
vi.mock('../../src/renderer/src/store', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../src/renderer/src/store')>()
  const { getState } = real.useEditor
  return { ...real, useEditor: Object.assign((select: (s: unknown) => unknown) => select(getState()), { ...real.useEditor }) }
})

const { useEditor } = await import('../../src/renderer/src/store')
const { OnePhoto } = await import('../../src/renderer/src/components/tools/OnePhoto')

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

const build = vi.fn(async () => useEditor.setState({ reelBuilding: true, reelMaker: 'One photo' }))
const stop = vi.fn()

function open(shots: number): Mounted {
  useEditor.setState({
    ...useEditor.getInitialState(),
    buildOnePhotoReel: build,
    cancelReel: stop,
    project: {
      ...emptyProject(),
      assets: [PHOTO, SONG],
      clips: [
        clip('song', 'song', 'a1'),
        ...Array.from({ length: shots }, (_, i) =>
          clip(`s${i}`, 'photo', 'v1', { start: i * 30, duration: 30, generatedBy: { rule: ONE_PHOTO_RULE, reason: 'the bar' } }))
      ]
    }
  })
  return mountTree(createElement(OnePhoto))
}

const button = (m: Mounted, label: string): El => {
  const found = m.all().filter((el) => el.type === 'button' && wordsOf(el) === label)
  expect(found, label).toHaveLength(1)
  return found[0]
}
/** The row the buttons stand in: the one element that hears a click before its children. */
const row = (m: Mounted): El => {
  const found = m.all().filter((el) => 'onClickCapture' in el.props)
  expect(found).toHaveLength(1)
  return found[0]
}
/** A click as the page sends it: from the window down through the row, either of which may stop it there. */
function click(m: Mounted, label: string, detail: number): void {
  const el = button(m, label)
  expect(wordsOf(row(m))).toContain(label)
  if (!page.press(detail)) return
  let stopped = false
  fire(m, row(m), 'onClickCapture', { detail, stopPropagation: () => (stopped = true) })
  if (!stopped && !el.props.disabled) fire(m, el, 'onClick', { detail })
}
const shots = (): number => useEditor.getState().project.clips.filter((c) => c.generatedBy?.rule === ONE_PHOTO_RULE).length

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

describe('a double-click on One photo’s buttons is one press', () => {
  it.each([['nothing built yet', 0, 'Build from one photo'], ['a reel already built', 3, 'Rebuild']])('Build, with %s: it builds once, and Stop, which comes in under it, is not pressed', (_name, n, label) => {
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
    click(m, 'Build from one photo', 2)
    expect(build).not.toHaveBeenCalled()
    click(m, 'Build from one photo', 0)
    expect(build).toHaveBeenCalledTimes(1)
  })

  it('the rest of that double-click does nothing above the row either: with a shot selected Clear closes the dock and the panel slides', () => {
    const m = open(3)
    useEditor.getState().select('s0')
    click(m, 'Clear', 1)
    expect(shots()).toBe(0)
    // The Transitions slider moves on the mousedown, so a press is heard whole or not at all.
    expect(page.press(2)).toBe(false)
    expect(page.press(1)).toBe(true)
    expect(page.press(2)).toBe(true)
    expect(page.listening()).toBe(0)
  })

  it('the note over the row is always there: before a build, while one runs, and for a photo already baked', () => {
    const notes = (m: Mounted): number => {
      const all = m.all()
      return all.filter((el, i) => 'data-one-photo-note' in el.props && i < all.indexOf(row(m))).length
    }
    expect(notes(open(0))).toBe(1)
    const m = open(3)
    expect(notes(m)).toBe(1)
    useEditor.setState((s) => ({
      reelBuilding: true,
      reelMaker: 'One photo',
      project: { ...s.project, parallax: { photo: { width: 1600, height: 1067, separated: true, spread: 0.5, layers: [] } } }
    }))
    m.render()
    expect(notes(m)).toBe(1)
  })

  it('a press changes nothing above the row: the progress and the wait line come below it', () => {
    /** What is drawn before the row, by element, class and words; the header's count of shots is one line either way. */
    const above = (m: Mounted): unknown[] => {
      const all = m.all()
      const at = all.indexOf(row(m))
      expect(at).toBeGreaterThan(10)
      return all
        .slice(1, at)
        .filter((el) => !wordsOf(el).endsWith('photo + song + words') && !wordsOf(el).endsWith(' shots'))
        .map((el) => [el.type, el.props.className, wordsOf(el)])
    }
    const m = open(3)
    const before = above(m)
    click(m, 'Rebuild', 1)
    expect(m.all().filter((el) => wordsOf(el) === 'analysing the music').length).toBeGreaterThan(0)
    expect(above(m)).toEqual(before)
    useEditor.setState({ reelMaker: 'Beat sync' })
    m.render()
    expect(m.all().filter((el) => 'data-build-waits' in el.props)).toHaveLength(1)
    expect(above(m)).toEqual(before)
    useEditor.setState({ reelBuilding: false, reelMaker: null })
    m.render()
    click(m, 'Clear', 1)
    expect(shots()).toBe(0)
    expect(above(m)).toEqual(before)
  })
})
