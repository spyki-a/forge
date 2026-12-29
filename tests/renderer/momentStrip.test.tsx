import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { cutsKey } from '@shared/automation/reelItems'
import { emptyProject, type Clip, type MediaAsset } from '@shared/timeline'
import { fire, mountTree, wordsOf, type El, type Mounted } from './cardRunner'

/*
 * The Trimmer's Moment strip (components/MomentStrip.tsx) over the real store:
 * which moment of its video a clip shows, chosen by the hand or by the keys.
 * The bar is 210 px wide here, for a video of 14 s at 30 frames a second: a
 * pixel is two frames.
 */
vi.mock('react', async (original) => (await import('./cardRunner')).standInReact(await original<typeof import('react')>()))
vi.mock('../../src/renderer/src/store', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../src/renderer/src/store')>()
  const store = { ...real.useEditor }
  return { ...real, useEditor: Object.assign((select: (s: ReturnType<typeof store.getState>) => unknown) => select(store.getState()), store) }
})
const { useEditor } = await import('../../src/renderer/src/store')
const { MOMENT_TITLE, MomentStrip, WHOLE_VIDEO } = await import('../../src/renderer/src/components/MomentStrip')
const { TrimmerDock } = await import('../../src/renderer/src/components/TrimmerDock')

const state = useEditor.getState
const film: MediaAsset = { id: 'film', name: 'film.mov', path: '/films/film.mov', kind: 'video', durationFrames: 420, width: 1920, height: 1080, fps: 25, hasVideo: true, hasAudio: true, size: 10 }
const clip = (id: string, start: number, more: Partial<Clip> = {}): Clip => ({
  id, assetId: 'film', trackId: 'v1', start, duration: 60, inPoint: 186, volume: 1, transform: { x: 0, y: 0, scale: 1, rotation: 0, opacity: 1 }, color: { brightness: 0, contrast: 1, saturation: 1 }, ...more
})

/** The window, with no bridge on it: the strip asks main for nothing. */
let page: EventTarget
let m: Mounted
let focused = 0
let blurred = 0
/** The bar 100 px in from the window's edge. */
const bar = { getBoundingClientRect: () => ({ left: 100, top: 0, width: 210, height: 14 }), focus: () => void focused++ }
function open(clips: Clip[] = [clip('a', 30), clip('b', 300)], asset: Partial<MediaAsset> = {}): void {
  m?.unmount()
  const base = emptyProject('moments')
  useEditor.setState({ ...useEditor.getInitialState(), project: { ...base, settings: { ...base.settings, fps: 30 }, assets: [{ ...film, ...asset }], clips }, selectedClipId: 'a', selectedClipIds: ['a'], playhead: 7, playing: true, past: [], future: [] })
  ;[focused, blurred] = [0, 0]
  m = mountTree(createElement(MomentStrip), (el) => (el.props.role === 'slider' ? { focus: () => void focused++, blur: () => void blurred++ } : 'onPointerDown' in el.props ? bar : null))
}
const find = (test: (el: El) => boolean): El => {
  const found = m.all().filter(test)
  if (found.length !== 1) throw new Error(`${found.length} of them`)
  return found[0]
}
/** Its line: the name, then the time. */
const says = (): string[] => m.all().filter((el) => el.type === 'span' && !('data-video-cut' in el.props)).map(wordsOf)
const slider = (): El => find((el) => el.props.role === 'slider')
const at = (): number => state().project.clips.find((c) => c.id === 'a')!.inPoint
const down = (x: number, button = 0): void => fire(m, find((el) => 'onPointerDown' in el.props), 'onPointerDown', { button, pointerId: 3, clientX: 100 + x, preventDefault: () => undefined }) as unknown as void
const pointer = (type: 'pointermove' | 'pointerup' | 'pointercancel', x: number, pointerId = 3): void => {
  page.dispatchEvent(Object.assign(new Event(type), { pointerId, clientX: 100 + x }))
  m.render()
}
const key = (name: string, more: object = {}): boolean => {
  const event = { key: name, repeat: false, shiftKey: false, altKey: false, ctrlKey: false, metaKey: false, stopped: false, preventDefault: () => undefined, stopPropagation() { this.stopped = true }, ...more }
  fire(m, slider(), 'onKeyDown', event)
  m.render()
  return event.stopped
}

beforeEach(() => {
  page = new EventTarget()
  const remove = page.removeEventListener.bind(page)
  // Node reads `true` here as no capture, and leaves the listener where it is.
  page.removeEventListener = (type, listener, options) => remove(type, listener, typeof options === 'boolean' ? { capture: options } : options)
  vi.stubGlobal('window', page)
})
afterEach(() => {
  m?.unmount()
  // A test that failed in the middle of a drag leaves none open for the next.
  state().commit()
  vi.unstubAllGlobals()
})

describe('what it shows', () => {
  it('the whole video, the part the clip shows of it, and its time', () => {
    open()
    expect(says()).toEqual(['Moment', '0:06.2 to 0:08.2 of 0:14'])
    // 186 and 60 of 420 frames.
    expect(slider().props.style).toMatchObject({ left: `min(${(186 / 420) * 100}%, 100% - 8px)`, width: `${(60 / 420) * 100}%` })
    expect(slider().props).toMatchObject({ 'aria-valuemin': 0, 'aria-valuemax': 360, 'aria-valuenow': 186, 'aria-valuetext': '0:06.2 to 0:08.2 of 0:14', tabIndex: 0 })
    expect(find((el) => 'onPointerDown' in el.props).props.title).toBe(MOMENT_TITLE)
    // Twice as fast it is twice as wide.
    open([clip('a', 0, { speed: 2 })])
    expect(slider().props.style).toMatchObject({ width: `${(120 / 420) * 100}%` })
  })

  it('only as much of the video as there is a picture for, once a Build has found where that ends: nobody can drag into what is behind it', () => {
    open()
    useEditor.setState({ videoCuts: { [cutsKey(film)]: { cuts: [], ends: 13_600 }, [cutsKey({ ...film, size: 11 })]: { cuts: [], ends: 3000 } } })
    m.render()
    expect(slider().props).toMatchObject({ 'aria-valuemax': 348, 'aria-valuetext': '0:06.2 to 0:08.2 of 0:13.6' })
    expect(slider().props.style).toMatchObject({ width: `${(60 / 408) * 100}%` })
    down(100)
    pointer('pointermove', 900)
    expect([at(), says()]).toEqual([348, ['Moment', '0:11.6 to 0:13.6 of 0:13.6']])
    pointer('pointerup', 900)
    // By the keys too.
    key('ArrowRight')
    expect(at()).toBe(348)
  })

  it('that there is nothing to choose where the clip is the whole video, and no bar', () => {
    open([clip('a', 0, { inPoint: 0, duration: 420 })])
    expect(says()).toEqual(['Moment', WHOLE_VIDEO])
    expect(m.all().some((el) => 'onPointerDown' in el.props || el.props.role === 'slider')).toBe(false)
  })

  it('nothing for a clip whose moment is not chosen by hand, or for none', () => {
    open([clip('a', 0, { hold: true })])
    expect(m.all()).toEqual([])
    useEditor.setState({ selectedClipId: null })
    m.render()
    expect(m.all()).toEqual([])
  })

  it('of several clips the one the Trimmer is on, and of another clip that one: its keys move nothing else', () => {
    open([clip('a', 30), clip('b', 300, { inPoint: 90 })])
    key('ArrowRight')
    expect(at()).toBe(187)
    useEditor.setState({ selectedClipIds: ['a', 'b'], selectedClipId: 'b' })
    m.render()
    expect(says()).toEqual(['Moment', '0:03.0 to 0:05.0 of 0:14'])
    key('ArrowRight')
    expect(state().project.clips.map((c) => c.inPoint)).toEqual([187, 91])
  })

  it('a mark at each of the video’s own cuts, as soon as a Build has found them; none of another file’s', () => {
    open()
    const marks = (): string[] => m.all().filter((el) => 'data-video-cut' in el.props).map((el) => (el.props.style as { left: string }).left)
    expect(marks()).toEqual([])
    useEditor.setState({ videoCuts: { [cutsKey(film)]: { cuts: [3500, 10_000], ends: null }, [cutsKey({ ...film, size: 11 })]: { cuts: [7000], ends: null } } })
    m.render()
    expect(marks()).toEqual(['25%', `${(300 / 420) * 100}%`])
    // They are the video's: they stay where they are while its moment is moved.
    down(100)
    pointer('pointermove', 60)
    expect(marks()).toEqual(['25%', `${(300 / 420) * 100}%`])
    pointer('pointerup', 60)
  })
})

describe('by the hand', () => {
  it('goes with the pointer from where it was taken hold of; thirty steps are one undo, and only the moment changed', () => {
    open()
    const before = state().project
    down(100)
    // Taken hold of, not moved: 93 to 123 px is where it stands.
    expect(at()).toBe(186)
    for (let i = 1; i <= 30; i++) {
      pointer('pointermove', 100 - i)
      expect(at()).toBe(186 - 2 * i)
    }
    expect(says()).toEqual(['Moment', '0:04.2 to 0:06.2 of 0:14'])
    pointer('pointerup', 70)
    pointer('pointermove', 20)
    expect(state().past).toHaveLength(1)
    expect(state().project).toEqual({ ...before, clips: before.clips.map((c) => (c.id === 'a' ? { ...c, inPoint: 126 } : c)) })
    state().undo()
    expect(state().project.clips).toEqual(before.clips)
    // The group is closed: what comes next is a step of its own.
    state().slideMoment('a', 10)
    expect([at(), state().past.length]).toEqual([10, 1])
  })

  it('stops at both ends, and comes with its middle to where it is pressed beside', () => {
    open()
    down(20)
    // 40 frames in, half of its 60 before that.
    expect(at()).toBe(10)
    pointer('pointermove', -400)
    expect(at()).toBe(0)
    pointer('pointermove', 900)
    expect(at()).toBe(360)
    pointer('pointercancel', 900)
    expect(state().past).toHaveLength(1)
  })

  it('the big picture stands on the first frame of the clip from the press on; under a transition on the first that is whole', () => {
    open()
    down(100)
    expect([state().playhead, state().playing]).toEqual([30, false])
    pointer('pointerup', 100)
    // Pressed and let go where it stands is no change.
    expect(state().past).toHaveLength(0)
    open([clip('b', 0), clip('a', 46, { transitionIn: { id: 'dissolve', durationFrames: 14 } })])
    down(100)
    expect(state().playhead).toBe(60)
    pointer('pointerup', 100)
  })

  it('leaves a step open that somebody else began, for them to close', () => {
    open()
    expect(state().begin()).toBe(true)
    down(100)
    pointer('pointermove', 90)
    pointer('pointerup', 90)
    // Still the same step.
    state().slideMoment('b', 10)
    state().commit()
    expect(state().past).toHaveLength(1)
    state().undo()
    expect(state().project.clips.map((c) => c.inPoint)).toEqual([186, 186])
  })

  it('takes the keys from a text box, as a press anywhere else does', () => {
    open()
    let left = 0
    vi.stubGlobal('document', { activeElement: { tagName: 'INPUT', type: 'text', blur: () => void left++ } })
    down(100)
    expect(left).toBe(1)
    pointer('pointerup', 100)
  })

  it('another finger, and the other button, move nothing', () => {
    open()
    down(150, 2)
    pointer('pointermove', 20)
    expect([at(), state().playhead]).toEqual([186, 7])
    down(100)
    pointer('pointermove', 20, 9)
    expect(at()).toBe(186)
    pointer('pointerup', 20, 9)
    pointer('pointermove', 99)
    expect(at()).toBe(184)
    pointer('pointerup', 99)
  })

  it('of a very long video it can still be taken hold of at its end, and does not jump', () => {
    open([clip('a', 0, { inPoint: 108_000 - 60 })], { durationFrames: 108_000 })
    // It is drawn 8 px wide at the bar's end, though its two seconds are a tenth of a pixel.
    down(204)
    expect(at()).toBe(108_000 - 60)
    pointer('pointermove', 203)
    expect(at()).toBe(108_000 - 60 - Math.round(108_000 / 210))
    pointer('pointerup', 203)
  })
})

describe('by the keys', () => {
  it('a frame, a second with Shift; the window never hears of it', () => {
    open()
    expect(key('ArrowRight')).toBe(true)
    expect([at(), state().playhead, state().playing]).toEqual([187, 30, false])
    expect(key('ArrowLeft', { shiftKey: true })).toBe(true)
    expect(at()).toBe(157)
    expect(state().past).toHaveLength(2)
    expect([key('ArrowRight', { altKey: true }), key('ArrowRight', { metaKey: true }), key(' '), key('s')]).toEqual([false, false, false, false])
    expect(at()).toBe(157)
  })

  it('only where somebody went there with the keys: after a drag they are the playhead’s again', () => {
    open()
    down(100)
    pointer('pointermove', 80)
    pointer('pointerup', 80)
    // One that Tab had reached gives them back: the press is cancelled, so the focus would stay where it was.
    expect([focused, blurred]).toEqual([0, 1])
  })

  it('held down it is one undo step, and the next press another', () => {
    open()
    key('ArrowRight')
    for (let i = 0; i < 9; i++) key('ArrowRight', { repeat: true })
    expect([at(), state().past.length]).toEqual([196, 1])
    key('ArrowRight')
    expect([at(), state().past.length]).toEqual([197, 2])
  })
})

it('stands in the waveform’s own box, over the waveform: nothing under the two is moved', () => {
  open()
  m.unmount()
  const html = renderToStaticMarkup(createElement(TrimmerDock))
  // The box that is 112 px high whatever stands in it, the strip as high as it is, the waveform in what is left, and then the clip's settings.
  expect(html).toMatch(/<div class="flex h-28 flex-col [^"]*"><div data-moment-strip="" class="shrink-0 [^"]*">.*<\/div><div class="min-h-0 flex-1">.*data-wave-box="".*>Clip<\/div>/s)
})
