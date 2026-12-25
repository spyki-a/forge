import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createElement } from 'react'
import { MAX_GAIN, clipLevelAt, dbToGain, faderPosition, formatDb, gainAtPosition, gainToDb } from '@shared/render/audibility'
import { valueAt, type Keyframe } from '@shared/render/keyframes'
import type { Clip } from '@shared/timeline'
import { fire, mountTree, wordsOf, type El, type Mounted } from './cardRunner'
import { box, clip, openPage, project, type TestPage } from './partFixture'

/*
 * Level in the dock, on a clip with a volume line and on one without: the line
 * replaces the clip's fader, so there Level moves the line, all of it, and a
 * part made in it goes on reading its own change.
 *
 * The store and the dock are the real ones, over cardRunner.ts's hooks. What a
 * move does to the points is tests/volumeStretch.test.ts.
 */

vi.mock('react', async (original) => (await import('./cardRunner')).standInReact(await original<typeof import('react')>()))
vi.mock('../../src/renderer/src/store', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../src/renderer/src/store')>()
  const store = { ...real.useEditor }
  return { ...real, useEditor: Object.assign((select: (s: ReturnType<typeof store.getState>) => unknown) => select(store.getState()), store) }
})
vi.mock('../../src/renderer/src/catalog', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../src/renderer/src/catalog')>()
  const store = { ...real.useCatalog }
  return { ...real, useCatalog: Object.assign((select: (s: ReturnType<typeof store.getState>) => unknown) => select(store.getState()), store) }
})
vi.mock('../../src/renderer/src/exportBakers', () => ({ liveBakers: {} }))
vi.mock('../../src/renderer/src/captionBake', () => ({ bakeCaptions: async () => null }))

const { useEditor } = await import('../../src/renderer/src/store')
const { Inspector } = await import('../../src/renderer/src/components/Inspector')

const SAYS = 'Level moves the whole volume line.'
const state = useEditor.getState
const clipOf = (): Clip => state().project.clips.find((c) => c.id === 'c')!
const steps = (): number => state().past.length
const points = (): string => (clipOf().keyframes?.volume ?? []).map((k) => `${k.frame} ${formatDb(k.value)}`).join(', ')
/** The clip's level at a frame, in dB, by the rule the preview and the export share. */
const db = (c: Clip, frame: number): number => gainToDb(clipLevelAt(c, frame, (keys, f, d) => valueAt(keys, f, d, 1)))
/** Where the thumb stands for a level in dB. */
const thumbAt = (level: number): number => Math.round(faderPosition(dbToGain(level)) * 1000)

/** Up and down, and every ease: a flat line would hide a shape that was lost. */
const LINE: Keyframe[] = [
  { frame: 0, value: dbToGain(-12), ease: 'linear' },
  { frame: 90, value: 1, ease: 'smooth' },
  { frame: 200, value: dbToGain(-20), ease: 'hold' },
  { frame: 260, value: dbToGain(-6), ease: 'linear' }
]

let page: TestPage
let m: Mounted
function open(over: Partial<Clip> = {}, ...others: Clip[]): void {
  useEditor.setState({ ...useEditor.getInitialState(), project: project([clip(over), ...others]), selectedClipId: 'c', selectedClipIds: ['c'] })
  m?.unmount()
  m = mountTree(createElement(Inspector), () => box())
}
beforeEach(() => {
  page = openPage()
  open({ keyframes: { volume: LINE } })
})
afterEach(() => {
  // The guards of a double-click are taken off by the next first press, as a person's would be.
  page.dispatchEvent(Object.assign(new Event('click'), { detail: 1 }))
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

/** Where the slider of this name stands among what is drawn: its words, the input, its reading. */
function at(label: string): number {
  const found = m.all().flatMap((el, i) => (el.type === 'span' && wordsOf(el.props.children) === label ? [i] : []))
  if (found.length !== 1) throw new Error(`${found.length} sliders called ${label}`)
  return found[0]
}
const input = (label: string): El => m.all()[at(label) + 1]
const reading = (label = 'Level'): string => wordsOf(m.all()[at(label) + 2].props.children)
const thumb = (label = 'Level'): number => input(label).props.value as number

/** One element for each slider, as the page has: the run of its writes is kept by it. */
const elements: Record<string, object> = {}
const element = (label: string): object => (elements[label] ??= {})
function begin(label = 'Level', how: 'pointer' | 'key' = 'pointer', repeat = false): void {
  const [capture, own] = how === 'pointer' ? ['onPointerDownCapture', 'onPointerDown'] : ['onKeyDownCapture', 'onKeyDown']
  // The wrapper hears a press first, where there is one: it is two above the words.
  const wrapper = m.all()[at(label) - 2]
  if (capture in wrapper.props) fire(m, wrapper, capture, { repeat })
  fire(m, input(label), own, { currentTarget: element(label), repeat })
}
function to(value: number, label = 'Level'): void {
  fire(m, input(label), 'onChange', { currentTarget: element(label), target: { value: String(value) } })
  m.render()
}
function slide(label: string, ...values: number[]): void {
  begin(label)
  for (const v of values) to(v, label)
}
const button = (label: string): El => {
  const found = m.all().filter((el) => el.type === 'button' && wordsOf(el.props.children) === label)
  if (found.length !== 1) throw new Error(`${found.length} buttons called ${label}`)
  return found[0]
}
const press = (label: string): void => {
  fire(m, button(label), 'onClick', { detail: 1 })
  m.render()
}
const undo = (): void => {
  state().undo()
  m.render()
}
const redo = (): void => {
  state().redo()
  m.render()
}
const buttons = (): string[] => m.all().filter((el) => el.type === 'button').map((el) => wordsOf(el.props.children))
const sentences = (): string[] => m.all().filter((el) => el.type === 'p').map((el) => wordsOf(el.props.children))

describe('on a clip with no volume line', () => {
  it('Level is the clip’s fader, as it always was, and nothing is said of a line', () => {
    open({ volume: 0.5 })
    expect(input('Level').props).toMatchObject({ min: 0, max: 1000, value: 738 })
    expect(reading()).toBe('−6 dB')
    expect(sentences()).not.toContain(SAYS)
    expect(buttons()).not.toContain('Clear line')
    slide('Level', 800, thumbAt(-12))
    expect(clipOf().volume).toBe(gainAtPosition(thumbAt(-12) / 1000))
    expect(clipOf().keyframes).toBeUndefined()
    expect([reading(), steps()]).toEqual(['−12 dB', 1])
    // A project from before the line's last point was taken off: a list with nothing in it is no line.
    open({ keyframes: { volume: [] } })
    expect(buttons()).not.toContain('Clear line')
    slide('Level', thumbAt(-6))
    expect(clipOf().volume).toBe(gainAtPosition(thumbAt(-6) / 1000))
  })
})

describe('on a clip with a volume line', () => {
  it('stands at the line’s loudest place and reads it, says what it moves, and has Clear line beside that', () => {
    open({ volume: 0.25, keyframes: { volume: LINE.map((k) => ({ ...k, value: k.value / 2 })) } })
    // Not the fader's -12 dB, which nothing of this clip is heard at.
    expect(reading()).toBe('−6 dB')
    expect(input('Level').props).toMatchObject({ min: 0, max: 1000, value: 738 })
    const drawn = m.all()
    const says = drawn.findIndex((el) => el.type === 'p' && wordsOf(el.props.children) === SAYS)
    // The sentence and the button share a row, right under the slider and in the plain small text.
    expect(drawn.slice(at('Level') + 3, says + 2).map((el) => el.type)).toEqual(['div', 'p', 'button'])
    expect(wordsOf(drawn[says + 1].props.children)).toBe('Clear line')
    expect(String(drawn[says - 1].props.className)).toContain('text-ink-500')
    expect(says).toBeLessThan(drawn.findIndex((el) => 'data-part-of-sound' in el.props))
  })

  it('no word of the clip’s Sound is envelope or keyframe, and none is in the colour of a warning', () => {
    const drawn = m.all()
    const sound = drawn.slice(drawn.findIndex((el) => el.type === 'span' && wordsOf(el.props.children) === 'Sound'), drawn.indexOf(button('Crossfade with the clip before')) + 1)
    expect(sound.length).toBeGreaterThan(10)
    for (const el of sound) {
      expect([wordsOf(el.props.children), el.props.title ?? ''].join(' ')).not.toMatch(/envelope|key\s?frame/i)
      expect(String(el.props.className ?? '')).not.toMatch(/amber|orange|red-/)
    }
  })

  it('moves the whole of it by the same distance, leaves the clip’s own level alone, and one slide is one undo step', () => {
    open({ volume: 0.7, keyframes: { volume: LINE } })
    const was = clipOf()
    slide('Level', 800, 600, thumbAt(-9))
    const by = db(clipOf(), 90)
    expect(by).toBeCloseTo(-9, 1)
    for (let frame = 0; frame <= 300; frame += 10) expect(db(clipOf(), frame) - db(was, frame), `frame ${frame}`).toBeCloseTo(by, 6)
    expect(clipOf().keyframes!.volume!.map((k) => [k.frame, k.ease])).toEqual(LINE.map((k) => [k.frame, k.ease]))
    expect(clipOf().volume).toBe(0.7)
    expect([reading(), thumb(), steps()]).toEqual(['−9 dB', thumbAt(-9), 1])
    slide('Level', thumbAt(-3))
    expect([reading(), steps()]).toEqual(['−3 dB', 2])
    undo()
    expect(reading()).toBe('−9 dB')
    undo()
    expect(clipOf()).toEqual(was)
  })

  it('leaves the clip’s other points as they are', () => {
    const zoom: Keyframe[] = [{ frame: 0, value: 1 }, { frame: 60, value: 1.4 }]
    open({ keyframes: { volume: LINE, zoom } })
    slide('Level', 500)
    expect(clipOf().keyframes!.zoom).toEqual(zoom)
    press('Clear line')
    expect(clipOf().keyframes).toEqual({ zoom })
  })

  it('keeps the shape through a slide that touches silence; let go there, the line rises as one', () => {
    slide('Level', 400, 0)
    expect(points()).toBe('0 −∞ dB, 90 −∞ dB, 200 −∞ dB, 260 −∞ dB')
    expect([reading(), thumb()]).toEqual(['−∞ dB', 0])
    to(thumbAt(-6))
    const down = db(clipOf(), 90)
    for (const [frame, off] of [[0, -12], [90, 0], [200, -20], [260, -6]]) expect(db(clipOf(), frame) - down, `frame ${frame}`).toBeCloseTo(off, 4)
    to(0)
    slide('Level', thumbAt(-10))
    expect(points()).toBe('0 −10 dB, 90 −10 dB, 200 −10 dB, 260 −10 dB')
  })

  it('stops when its loudest place is at the top, with the shape as it was', () => {
    open({ keyframes: { volume: LINE.map((k) => ({ ...k, value: k.value / 4 })) } })
    slide('Level', 1000)
    expect(reading()).toBe('+6 dB')
    expect(points()).toBe('0 −6 dB, 90 +6 dB, 200 −14 dB, 260 0 dB')
  })

  it('slid away and back to where it stood, the clip is as it was', () => {
    // Between two thousandths of the fader, as most levels are.
    open({ keyframes: { volume: LINE.map((k) => ({ ...k, value: k.value * 0.613 })) } })
    const was = clipOf()
    slide('Level', 300, thumb())
    expect(clipOf()).toEqual(was)
  })

  it('a held arrow key is one slide, whatever it passes, and a new press of it another', () => {
    const was = clipOf()
    begin('Level', 'key')
    to(1)
    for (const value of [0, thumbAt(-6)]) {
      begin('Level', 'key', true)
      to(value)
    }
    expect(steps()).toBe(1)
    expect(db(clipOf(), 200) - db(clipOf(), 90)).toBeCloseTo(db(was, 200) - db(was, 90), 4)
    begin('Level', 'key')
    to(thumbAt(-6) - 1)
    expect(steps()).toBe(2)
  })

  it('a step after another edit starts from the clip as it then is', () => {
    slide('Level', thumbAt(-6))
    state().setKeyframe('c', 'volume', 150, 0.1)
    m.render()
    to(thumbAt(-12))
    expect(clipOf().keyframes!.volume!.map((k) => k.frame)).toEqual([0, 90, 150, 200, 260])
    expect(reading()).toBe('−12 dB')
  })

  it('goes the whole way on a clip cut through a rising line, by hand and by key', () => {
    open({ keyframes: { volume: [{ frame: 0, value: 0, ease: 'linear' }, { frame: 300, value: 1, ease: 'linear' }] } })
    state().trimClipEnd('c', 60 + 150)
    m.render()
    expect(reading()).toBe('−6 dB')
    const was = clipOf()
    for (const [level, reads] of [[0, '0 dB'], [3, '+3 dB']] as const) {
      slide('Level', thumbAt(level))
      expect([reading(), thumb()]).toEqual([reads, thumbAt(level)])
      // Half-way in, it is 6 dB under its end, as before.
      expect(db(clipOf(), 150) - db(clipOf(), 75)).toBeCloseTo(6.02, 2)
      expect(Math.max(...clipOf().keyframes!.volume!.map((k) => k.value))).toBeLessThanOrEqual(MAX_GAIN)
    }
    for (const next of [thumbAt(3) + 1, thumbAt(3) + 2]) {
      begin('Level', 'key')
      to(next)
      expect(thumb()).toBe(next)
    }
    slide('Level', 1000)
    expect([reading(), thumb()]).toEqual(['+6 dB', 1000])
    slide('Level', thumbAt(-6))
    expect(reading()).toBe('−6 dB')
    // The trim, and six slides.
    expect(steps()).toBe(7)
    for (let i = 0; i < 6; i++) undo()
    expect(clipOf()).toEqual(was)
  })

  it('moves the line of this clip and not of its copy, which has the very same points', () => {
    open({ keyframes: { volume: LINE } }, clip({ id: 'copy', start: 360, keyframes: { volume: LINE } }))
    const copy = (): Clip => state().project.clips.find((c) => c.id === 'copy')!
    slide('Level', thumbAt(-10))
    expect(reading()).toBe('−10 dB')
    expect(copy().keyframes!.volume).toEqual(LINE)
    press('Clear line')
    expect(copy().keyframes!.volume).toEqual(LINE)
  })

  it('moves it on a clip whose sound is detached too, for when the sound is back', () => {
    open({ audioDetached: true, keyframes: { volume: LINE } })
    expect(reading()).toBe('0 dB')
    slide('Level', thumbAt(-10))
    expect(reading()).toBe('−10 dB')
    expect(points()).toBe('0 −22 dB, 90 −10 dB, 200 −30 dB, 260 −16 dB')
    expect(clipOf().audioDetached).toBe(true)
  })

  it('leaves the marks where they are, and so does Clear line: a part is made only by a change to it', () => {
    state().setRangeIn(160)
    state().setRangeOut(260)
    m.render()
    const marks = (): unknown[] => [state().rangeIn, state().rangeOut, state().volumePart, reading('This part')]
    slide('Level', 500, thumbAt(-6))
    expect(marks()).toEqual([160, 260, null, '0 dB'])
    press('Clear line')
    expect(marks()).toEqual([160, 260, null, '0 dB'])
  })

  it('of a clip trimmed under the slide does nothing', () => {
    const was = clipOf()
    state().trimClipEnd('c', 200)
    const before = state().project
    state().moveVolumeLine(was, -0.2)
    expect(state().project).toBe(before)
    // And neither does it make a line on a clip that has none.
    open()
    state().moveVolumeLine(clipOf(), -0.2)
    expect(clipOf().keyframes).toBeUndefined()
    expect(steps()).toBe(0)
  })
})

describe('a muted clip with a volume line', () => {
  it('shows the line’s level, and moving it unmutes the clip with its shape kept, in one step', () => {
    open({ muted: true, keyframes: { volume: LINE } })
    const was = clipOf()
    expect([reading(), thumb()]).toEqual(['0 dB', thumbAt(0)])
    slide('Level', 700, thumbAt(-6))
    expect('muted' in clipOf()).toBe(false)
    expect(points()).toBe('0 −18 dB, 90 −6 dB, 200 −26 dB, 260 −12 dB')
    expect(steps()).toBe(1)
    undo()
    expect(clipOf()).toEqual(was)
  })

  it('stays muted at the bottom, and is muted again when the slide is put back', () => {
    open({ muted: true, keyframes: { volume: LINE } })
    const was = clipOf()
    slide('Level', 0)
    expect(clipOf().muted).toBe(true)
    slide('Level', 500)
    expect(clipOf().muted).toBeUndefined()
    open({ muted: true, keyframes: { volume: LINE } })
    slide('Level', 500, thumbAt(0))
    expect(clipOf()).toEqual(was)
  })
})

describe('a part in the line', () => {
  const PART = 'This part'
  /** A part on frames 100 to 200 of a clip with no line, 12 dB down. */
  function lowered(from = 0): void {
    open({ volume: dbToGain(from) })
    state().setRangeIn(160)
    state().setRangeOut(260)
    m.render()
    slide(PART, thumbAt(from - 12))
    expect(reading(PART)).toBe('−12 dB')
  }

  it('goes on reading its own change after Level moved, and is pulled on from there', () => {
    lowered()
    slide('Level', 800, thumbAt(-6))
    expect(points()).toBe('94 −6 dB, 100 −18 dB, 200 −18 dB, 206 −6 dB')
    expect([reading(), reading(PART), thumb(PART)]).toEqual(['−6 dB', '−12 dB', thumbAt(-18)])
    slide(PART, thumbAt(-14))
    expect([reading(), reading(PART)]).toEqual(['−6 dB', '−8 dB'])
    slide('Level', thumbAt(-3))
    expect(reading(PART)).toBe('−8 dB')
  })

  it('and after any undo and redo of it', () => {
    lowered()
    slide('Level', thumbAt(-6))
    slide('Level', thumbAt(-20))
    expect(reading(PART)).toBe('−12 dB')
    undo()
    expect([reading(), reading(PART)]).toEqual(['−6 dB', '−12 dB'])
    undo()
    expect([reading(), reading(PART)]).toEqual(['0 dB', '−12 dB'])
    undo()
    expect([reading(), reading(PART)]).toEqual(['0 dB', '0 dB'])
    redo()
    redo()
    expect([reading(), reading(PART)]).toEqual(['−6 dB', '−12 dB'])
  })

  it('and when Level touched silence, in the same slide or let go there and undone', () => {
    lowered()
    slide('Level', 0)
    expect(reading(PART)).toBe('−∞ dB')
    to(thumbAt(-6))
    expect(reading(PART)).toBe('−12 dB')
    to(0)
    undo()
    expect(reading(PART)).toBe('−12 dB')
    // Risen from silence as one, the part is no quieter than the rest of the clip.
    slide('Level', 0)
    slide('Level', thumbAt(-10))
    expect([reading(), reading(PART)]).toEqual(['−10 dB', '0 dB'])
  })

  it('however far down Level takes the clip: a part under the fader’s bottom is still played', () => {
    lowered()
    for (const level of [-19, -21, -29, -39]) {
      slide('Level', thumbAt(level))
      expect([reading(PART), db(clipOf(), 150) - db(clipOf(), 0)], `Level at ${level} dB`).toEqual(['−12 dB', expect.closeTo(-12, 1)])
    }
    // The other way round: the clip under the bottom, and a part raised in it.
    open({ volume: dbToGain(-14) })
    state().setRangeIn(160)
    state().setRangeOut(260)
    m.render()
    slide(PART, thumbAt(0))
    for (const level of [-24, -26, -28, -20]) {
      slide('Level', thumbAt(level))
      expect(reading(PART), `Level at ${level} dB`).toBe('+14 dB')
    }
  })

  it('and when the clip was muted and Level brought it back, and that was undone', () => {
    lowered()
    press('Mute')
    slide('Level', thumbAt(-6))
    expect([clipOf().muted, reading(), reading(PART)]).toEqual([undefined, '−6 dB', '−12 dB'])
    undo()
    expect(clipOf().muted).toBe(true)
    press('Muted')
    expect([clipOf().muted, reading(), reading(PART)]).toEqual([undefined, '0 dB', '−12 dB'])
    // Undone to a muted line from before the part, there is no change to read on it once it is heard.
    open({ muted: true, keyframes: { volume: LINE } })
    slide('Level', thumbAt(-6))
    state().setRangeIn(160)
    state().setRangeOut(260)
    m.render()
    slide(PART, thumb(PART) - 100)
    undo()
    undo()
    press('Muted')
    expect([reading(), reading(PART)]).toEqual(['0 dB', '0 dB'])
  })

  it('over the whole clip, raised past where its own level would pass the top', () => {
    open()
    state().setRangeIn(0)
    m.render()
    slide(PART, thumbAt(-20))
    slide('Level', 1000)
    expect([reading(), reading(PART)]).toEqual(['+6 dB', '−20 dB'])
  })

  it('undone further than the part itself, it reads no change: that line is from before it', () => {
    slide('Level', thumbAt(-12))
    state().setRangeIn(160)
    state().setRangeOut(260)
    m.render()
    slide(PART, thumb(PART) - 100)
    undo()
    expect([reading(), reading(PART)]).toEqual(['−12 dB', '0 dB'])
    undo()
    expect([reading(), reading(PART)]).toEqual(['0 dB', '0 dB'])
    // And back up to the line it was made on.
    redo()
    expect([reading(), reading(PART)]).toEqual(['−12 dB', '0 dB'])
  })

  it('is read against its own level, and not against one an earlier part had on the same line', () => {
    const quiet = [{ frame: 0, value: 1, ease: 'hold' as const }, { frame: 200, value: 0.25, ease: 'linear' as const }]
    open({ keyframes: { volume: quiet } })
    state().setRangeOut(200)
    m.render()
    slide(PART, thumbAt(-6))
    undo()
    press('Done')
    state().setRangeIn(280)
    m.render()
    slide(PART, thumbAt(-20))
    undo()
    expect(reading(PART)).toBe('0 dB')
  })

  it('keeps its change at another frame rate, whose points are new ones', () => {
    lowered()
    state().setFrameRate(60)
    m.render()
    slide('Level', 800, 700, thumbAt(-6))
    expect([reading(), reading(PART)]).toEqual(['−6 dB', '−12 dB'])
  })

  it('stays when the line is cleared, with no change left in it, and an undo of that brings its change back', () => {
    lowered(-6)
    slide('Level', thumbAt(-12))
    press('Clear line')
    expect([reading(), reading(PART), state().volumePart!.from]).toEqual(['−6 dB', '0 dB', 100])
    undo()
    expect([reading(), reading(PART)]).toEqual(['−12 dB', '−12 dB'])
  })
})

describe('Clear line', () => {
  it('takes every point off in one undo step: the clip is at its fader’s level, and Level is that fader again', () => {
    open({ volume: 0.5, keyframes: { volume: LINE } })
    slide('Level', thumbAt(-20))
    press('Clear line')
    expect(clipOf().keyframes).toBeUndefined()
    expect([reading(), clipOf().volume, steps()]).toEqual(['−6 dB', 0.5, 2])
    expect(sentences()).not.toContain(SAYS)
    expect(buttons()).not.toContain('Clear line')
    slide('Level', thumbAt(-3))
    expect(clipOf().volume).toBe(gainAtPosition(thumbAt(-3) / 1000))
    undo()
    undo()
    expect(points()).toBe('0 −32 dB, 90 −20 dB, 200 −40 dB, 260 −26 dB')
  })

  it('answers Enter and Space, which come as a click of no count, and guards nothing after them', () => {
    const was = clipOf()
    fire(m, button('Clear line'), 'onClick', { detail: 0 })
    m.render()
    expect([clipOf().keyframes, steps()]).toEqual([undefined, 1])
    const next = Object.assign(new Event('mousedown', { cancelable: true }), { detail: 2 })
    page.dispatchEvent(next)
    expect(next.defaultPrevented).toBe(false)
    undo()
    expect(clipOf()).toEqual(was)
  })

  it('a double-click on it is one press: the rest of it reaches nothing that came under the pointer', () => {
    fire(m, button('Clear line'), 'onClick', { detail: 1 })
    // A slider answers the mousedown, a button the click.
    for (const type of ['mousedown', 'click']) {
      const second = Object.assign(new Event(type, { cancelable: true }), { detail: 2 })
      page.dispatchEvent(second)
      expect(second.defaultPrevented, type).toBe(true)
    }
  })
})
