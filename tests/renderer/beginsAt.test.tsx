import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createElement } from 'react'
import type { MediaAsset } from '@shared/timeline'
import { fire, mountTree, wordsOf, type El, type Mounted } from './cardRunner'

/*
 * Begins at: which part of a video its poster shows (components/tools/BeginsAt.tsx),
 * and the one frame it is chosen by (VideoFrame.tsx). The strip is 240 px wide
 * here, for a video of a minute in a poster of 2.5 s: a pixel is a quarter of a second.
 */
vi.mock('react', async (original) => (await import('./cardRunner')).standInReact(await original<typeof import('react')>()))
vi.mock('../../src/renderer/src/store', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../src/renderer/src/store')>()
  const store = { ...real.useEditor }
  return { ...real, useEditor: Object.assign((select: (s: ReturnType<typeof store.getState>) => unknown) => select(store.getState()), store) }
})
const { useEditor } = await import('../../src/renderer/src/store')
const { BeginsAt, beginText, ENDS_TOO_SOON } = await import('../../src/renderer/src/components/tools/BeginsAt')
const { VideoFrame } = await import('../../src/renderer/src/components/tools/VideoFrame')

const MINUTE = 60
const video = (seconds: number, more: Partial<MediaAsset> = {}): MediaAsset => ({ id: 'film', name: 'film.mov', path: '/films/film.mov', kind: 'video', durationFrames: seconds * 30, width: 1920, height: 1080, fps: 25, hasVideo: true, hasAudio: true, size: 10, ...more })

let page: EventTarget
let m: Mounted
/** Where it begins, as the store would keep it, and every place it was given. */
let from = 0
let given: number[] = []
const WIDE = 240
/** The strip 100 px in from the window's edge. */
const strip = { clientWidth: WIDE, getBoundingClientRect: () => ({ left: 100, top: 0, width: WIDE, height: 36 }) }
const element = (seconds: number, stays: number, more: Partial<MediaAsset>): ReturnType<typeof createElement> => createElement(BeginsAt, { asset: video(seconds, more), from, seconds: stays, onChange: (to: number) => void (given.push(to), (from = to)) })
let drawn: () => void
function open(seconds = MINUTE, at = 0, stays = 2.5, more: Partial<MediaAsset> = {}): void {
  m?.unmount()
  ;[from, given] = [at, []]
  m = mountTree(element(seconds, stays, more), (el) => ('onPointerDown' in el.props ? strip : null))
  drawn = () => m.render(element(seconds, stays, more))
}
const find = (test: (el: El) => boolean): El => {
  const found = m.all().filter(test)
  if (found.length !== 1) throw new Error(`${found.length} of them`)
  return found[0]
}
const says = (): string => wordsOf(find((el) => 'data-begins' in el.props))
const slider = (): El => find((el) => el.props.role === 'slider')
/** Its left edge on the strip, and how wide it is. */
const stands = (): number[] => ['left', 'width'].map((side) => Math.round((slider().props.style as Record<string, number>)[side]))
const press = (named: string): El => find((el) => el.type === 'button' && el.props.title === named)
const down = (x: number): void => {
  fire(m, find((el) => 'onPointerDown' in el.props), 'onPointerDown', { button: 0, pointerId: 3, clientX: 100 + x, preventDefault: () => undefined })
}
const pointer = (type: 'pointermove' | 'pointerup', x: number, pointerId = 3): void => {
  page.dispatchEvent(Object.assign(new Event(type), { pointerId, clientX: 100 + x }))
  drawn()
}
const key = (name: string, more: object = {}): { stopped: boolean } => {
  const event = { key: name, shiftKey: false, altKey: false, ctrlKey: false, metaKey: false, stopped: false, preventDefault: () => undefined, stopPropagation() { this.stopped = true }, ...more }
  fire(m, slider(), 'onKeyDown', event)
  return event
}
const letGo = (): void => {
  fire(m, slider(), 'onKeyUp')
  drawn()
}

beforeEach(() => {
  page = new EventTarget()
  const remove = page.removeEventListener.bind(page)
  // Node reads `true` here as no capture, and leaves the listener where it is.
  page.removeEventListener = (type, listener, options) => remove(type, listener, typeof options === 'boolean' ? { capture: options } : options)
  vi.stubGlobal('window', page)
  vi.stubGlobal('ResizeObserver', class { observe(): void {} disconnect(): void {} })
  useEditor.setState({ ...useEditor.getInitialState() })
  useEditor.getState().update((p) => ({ ...p, settings: { ...p.settings, fps: 30 } }))
})
afterEach(() => {
  m?.unmount()
  vi.unstubAllGlobals()
})

it('is told as a clock, with the half second where there is one', () => {
  expect([0, 12, 12.5, 59.96, 75.5, 600].map(beginText)).toEqual(['0:00', '0:12', '0:12.5', '1:00', '1:15.5', '10:00'])
})

describe('by the hand', () => {
  it('goes with the pointer from where it was taken hold of, and is given once, when it is let go', () => {
    open()
    expect([says(), stands()]).toEqual(['0:00', [0, 10]])
    down(6)
    expect(says()).toBe('0:00')
    pointer('pointermove', 60)
    pointer('pointermove', 121)
    // 115 of the 230 px it can go, of the 57.5 s it can begin at
    expect([says(), stands(), given]).toEqual(['0:29', [116, 10], []])
    expect(m.all().some((el) => 'data-begins-look' in el.props)).toBe(true)
    pointer('pointermove', 40, 9)
    expect(says()).toBe('0:29')
    pointer('pointerup', 121)
    expect([given, says()]).toEqual([[29], '0:29'])
    expect(m.all().some((el) => 'data-begins-look' in el.props)).toBe(false)
    pointer('pointermove', 200)
    expect(says()).toBe('0:29')
  })

  it('comes to where it is pressed, never begins past the end, and the last place is at the end of the strip', () => {
    open()
    down(115)
    pointer('pointerup', 115)
    expect(given).toEqual([29])
    down(120)
    pointer('pointermove', 900)
    expect([says(), stands()]).toEqual(['0:57.5', [230, 10]])
    pointer('pointerup', 900)
    down(235)
    pointer('pointermove', -400)
    pointer('pointerup', -400)
    expect(given).toEqual([29, 57.5, 0])
  })

  it('pressed and let go where it stands is no change', () => {
    open(MINUTE, 12)
    down(stands()[0] + 2)
    pointer('pointerup', stands()[0] + 2)
    expect(given).toEqual([])
  })

  it('with the other button does nothing', () => {
    open()
    fire(m, find((el) => 'onPointerDown' in el.props), 'onPointerDown', { button: 2, pointerId: 3, clientX: 220, preventDefault: () => undefined })
    pointer('pointermove', 220)
    expect(says()).toBe('0:00')
  })
})

describe('by the keys and the two presses', () => {
  it('goes half a second at a time, five with Shift, and to both ends; the window never hears of it', () => {
    open(MINUTE, 12)
    const steps: [string, object, number][] = [['ArrowRight', {}, 12.5], ['ArrowLeft', {}, 12], ['ArrowRight', { shiftKey: true }, 17], ['PageUp', {}, 22], ['PageDown', {}, 17], ['End', {}, 57.5], ['ArrowRight', {}, 57.5], ['Home', {}, 0], ['ArrowDown', {}, 0]]
    for (const [name, more, to] of steps) {
      expect(key(name, more).stopped, name).toBe(true)
      letGo()
      expect(from, name).toBe(to)
    }
    expect(given).toEqual([12.5, 12, 17, 22, 17, 57.5, 0])
    expect([key('s').stopped, key('ArrowRight', { metaKey: true }).stopped]).toEqual([false, false])
    letGo()
    expect(from).toBe(0)
  })

  it('a key held down is given once, when it is let go or the focus is taken from it', () => {
    open()
    for (let i = 0; i < 8; i++) key('ArrowRight')
    expect([says(), given]).toEqual(['0:04', []])
    letGo()
    expect(given).toEqual([4])
    key('End')
    fire(m, slider(), 'onBlur')
    expect(given).toEqual([4, 57.5])
  })

  it('the presses stop at both ends', () => {
    open(MINUTE, 0.5)
    fire(m, press('Half a second earlier'), 'onClick')
    drawn()
    expect([from, press('Half a second earlier').props.disabled, press('Half a second later').props.disabled]).toEqual([0, true, false])
    open(MINUTE, 57)
    fire(m, press('Half a second later'), 'onClick')
    drawn()
    expect([from, press('Half a second later').props.disabled]).toEqual([57.5, true])
  })
})

describe('a video too short for its poster', () => {
  it('begins at its beginning and nowhere else, and it is said what is seen after it', () => {
    open(2, 0)
    expect(m.all().some((el) => wordsOf(el) === ENDS_TOO_SOON)).toBe(true)
    expect([slider().props['aria-valuemax'], stands(), press('Half a second later').props.disabled]).toEqual([0, [0, WIDE], true])
    down(200)
    pointer('pointermove', 20)
    pointer('pointerup', 20)
    key('End')
    letGo()
    expect(given).toEqual([])
  })

  it('and so is one the poster was made longer than; a video that is long enough says nothing', () => {
    open(MINUTE, 57.5, 4)
    expect(m.all().some((el) => wordsOf(el) === ENDS_TOO_SOON)).toBe(true)
    open(4, 3, 4)
    // The last second of the four: back from there it goes, and no further on.
    expect(stands()).toEqual([180, 60])
    key('ArrowRight')
    letGo()
    fire(m, press('Half a second earlier'), 'onClick')
    drawn()
    key('ArrowLeft')
    letGo()
    expect([given, stands()]).toEqual([[2.5, 2], [120, 120]])
    open(MINUTE, 56, 4)
    expect(m.all().some((el) => wordsOf(el) === ENDS_TOO_SOON)).toBe(false)
  })
})

describe('a frame of a video', () => {
  let seen: ((on: boolean) => void) | null = null
  const film = { readyState: 4, currentTime: 0 }
  const frame = (asset: MediaAsset, at: number): void => {
    m?.unmount()
    m = mountTree(createElement(VideoFrame, { asset, at }), (el) => (el.type === 'video' ? film : { closest: () => null }))
  }
  const players = (): El[] => m.all().filter((el) => el.type === 'video')
  beforeEach(() => {
    seen = null
    vi.stubGlobal('IntersectionObserver', class {
      constructor(run: (records: { isIntersecting: boolean }[]) => void) { seen = (on) => run([{ isIntersecting: on }]) }
      observe(): void {}
      disconnect(): void {}
    })
  })

  it('is a player only while it is on screen, and another moment of it is a seek in the same one', () => {
    const asset = video(MINUTE)
    frame(asset, 7)
    expect(players()).toHaveLength(0)
    seen!(true)
    m.render()
    const src = players()[0].props.src as string
    expect(src.endsWith('#t=7')).toBe(true)
    m.render(createElement(VideoFrame, { asset, at: 9 }))
    expect([players()[0].props.src, film.currentTime]).toEqual([src, 9])
    seen!(false)
    m.render()
    expect(players()).toHaveLength(0)
  })

  it('of a video that cannot be shown here is a sign, and the strip still says where it begins', () => {
    frame(video(MINUTE, { offline: true }), 7)
    // An icon is a leaf here: it is in its place's children, and never among what is drawn.
    expect([(m.all()[0].props.children as El).props['data-no-frame'], seen, players().length]).toEqual(['', null, 0])
    open(MINUTE, 12, 2.5, { offline: true })
    key('ArrowRight')
    letGo()
    expect(from).toBe(12.5)
  })
})
