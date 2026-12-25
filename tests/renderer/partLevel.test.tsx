import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createElement } from 'react'
import { formatDb } from '@shared/render/audibility'
import { formatTimecode, type Clip, type Project } from '@shared/timeline'
import { fire, mountTree, wordsOf, type El, type Mounted } from './cardRunner'
import { FPS, box, clip, openPage, project, type TestPage } from './partFixture'

/*
 * Only a part, in the dock: the words of each state, the slider that does what
 * a pull on the line does, and everything that ends the part.
 *
 * The store and the component are the real ones, over cardRunner.ts's hooks.
 * The pull itself, and that Play and Export have the whole film after it, are
 * tests/renderer/volumeEnvelope.test.tsx.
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
const { PartLevel } = await import('../../src/renderer/src/components/PartLevel')
const { Inspector } = await import('../../src/renderer/src/components/Inspector')

const state = useEditor.getState
const clipOf = (id = 'c'): Clip => state().project.clips.find((c) => c.id === id)!
const points = (id = 'c'): string => (clipOf(id).keyframes?.volume ?? []).map((k) => `${k.frame} ${formatDb(k.value)}`).join(', ')
const steps = (): number => state().past.length

const HOW = 'To lower only a part: put the playhead where it starts and press Mark in, then where it ends and press Mark out.'
const CLEARED = 'The marks are cleared, so Play and Export use the whole film.'

let page: TestPage
function open(p: Project, selected = 'c'): void {
  useEditor.setState({ ...useEditor.getInitialState(), project: p, selectedClipId: selected, selectedClipIds: [selected] })
}
beforeEach(() => {
  page = openPage()
  open(project([clip()]))
})
afterEach(() => {
  // The guards of a double-click are taken off by the next first press, as a person's would be.
  page.dispatchEvent(Object.assign(new Event('click'), { detail: 1 }))
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

const dock = (id = 'c'): Mounted => mountTree(createElement(PartLevel, { clip: clipOf(id) }))
/** Drawn again with the clip as it is now, as the dock does. */
const again = (m: Mounted, id = 'c'): void => m.render(createElement(PartLevel, { clip: clipOf(id) }))
const slider = (m: Mounted): El | null => m.all().find((el) => el.type === 'input' && el.props.type === 'range') ?? null
const button = (m: Mounted, label: string): El => {
  const found = m.all().filter((el) => el.type === 'button' && wordsOf(el.props.children) === label)
  if (found.length !== 1) throw new Error(`${found.length} buttons called ${label}`)
  return found[0]
}
const press = (m: Mounted, label: string): void => {
  fire(m, button(m, label), 'onClick', { detail: 1 })
  again(m)
}
const reading = (m: Mounted): string => wordsOf(m.all().filter((el) => el.type === 'span').at(-1)!.props.children)

/** A thumb, as the page hears it: the press on the wrapper first, then on the input itself. */
const thumb = {}
function begin(m: Mounted, how: 'pointer' | 'key' = 'pointer', repeat = false): void {
  const [capture, own] = how === 'pointer' ? ['onPointerDownCapture', 'onPointerDown'] : ['onKeyDownCapture', 'onKeyDown']
  fire(m, m.all().find((el) => capture in el.props)!, capture, { repeat })
  fire(m, slider(m)!, own, { currentTarget: thumb, repeat })
}
const to = (m: Mounted, value: number, id = 'c'): void => {
  fire(m, slider(m)!, 'onChange', { currentTarget: thumb, target: { value: String(value) } })
  again(m, id)
}
const slide = (m: Mounted, ...values: number[]): void => {
  begin(m)
  for (const v of values) to(m, v)
}
const mark = (a: number | null, b: number | null): void => {
  if (a !== null) state().setRangeIn(a)
  if (b !== null) state().setRangeOut(b)
}

describe('what the dock says', () => {
  it('with no marks: how, and the two buttons, which mark where the playhead is', () => {
    const m = dock()
    expect(wordsOf(m.all()[0].props.children)).toContain('Only a part')
    expect(m.all().filter((el) => el.type === 'p').map((el) => wordsOf(el.props.children))).toEqual([HOW])
    expect(slider(m)).toBeNull()
    expect([button(m, 'Mark in').props.title, button(m, 'Mark out').props.title]).toEqual(['Mark in at the playhead (I)', 'Mark out at the playhead (O)'])
    state().setPlayhead(160)
    press(m, 'Mark in')
    expect(state().rangeIn).toBe(160)
    // One mark covers the clip to its end already, and the other is still a press away.
    expect(wordsOf(m.all()[0].props.children)).toContain(`${formatTimecode(160, FPS)} → ${formatTimecode(360, FPS)}`)
    expect(m.all().filter((el) => el.type === 'button').map((el) => wordsOf(el.props.children))).toEqual(['Mark out', 'Clear marks'])
    state().setPlayhead(260)
    press(m, 'Mark out')
    expect([state().rangeIn, state().rangeOut]).toEqual([160, 260])
    // The out mark alone: the same, the other way round.
    state().clearRange()
    state().setRangeOut(260)
    again(m)
    expect(m.all().filter((el) => el.type === 'button').map((el) => wordsOf(el.props.children))).toEqual(['Mark in', 'Clear marks'])
    m.unmount()
  })

  it('with the marks on this clip: the two times, the slider at no change, the line as the other way, and Clear marks', () => {
    mark(160, 260)
    const m = dock()
    const words = wordsOf(m.all()[0].props.children)
    expect(words).toContain(`${formatTimecode(160, FPS)} → ${formatTimecode(260, FPS)}`)
    expect(wordsOf(m.all().filter((el) => el.type === 'span')[0].props.children)).toBe('This part')
    expect(reading(m)).toBe('0 dB')
    expect(m.all().filter((el) => el.type === 'p').map((el) => wordsOf(el.props.children))).toEqual(['Or pull the volume line on the clip.'])
    expect(m.all().filter((el) => el.type === 'button').map((el) => wordsOf(el.props.children))).toEqual(['Clear marks'])
    press(m, 'Clear marks')
    expect([state().rangeIn, state().rangeOut]).toEqual([null, null])
    expect(wordsOf(m.all().find((el) => el.type === 'p')!.props.children)).toBe(HOW)
    m.unmount()
  })

  it('after the first change: the times and the slider stay, the marks are cleared and it says why, and Done', () => {
    mark(160, 260)
    const m = dock()
    slide(m, 608)
    expect([state().rangeIn, state().rangeOut]).toEqual([null, null])
    expect(wordsOf(m.all()[0].props.children)).toContain(`${formatTimecode(160, FPS)} → ${formatTimecode(260, FPS)}`)
    expect(reading(m)).toBe('−12 dB')
    expect(m.all().filter((el) => el.type === 'p').map((el) => wordsOf(el.props.children))).toEqual([CLEARED])
    expect(m.all().filter((el) => el.type === 'button').map((el) => wordsOf(el.props.children))).toEqual(['Done'])
    press(m, 'Done')
    expect(state().volumePart).toBeNull()
    expect(points()).toBe('94 0 dB, 100 −12 dB, 200 −12 dB, 206 0 dB')
    m.unmount()
  })

  const only = (m: Mounted): string[] => m.all().filter((el) => el.type === 'p' || el.type === 'button' || el.type === 'input').map((el) => wordsOf(el.props.children))

  it('with the marks elsewhere, that they are, and the two buttons, which bring them here', () => {
    mark(400, 500)
    const m = dock()
    expect(only(m)).toEqual(['The marks are not on this clip.', 'Mark in', 'Mark out'])
    state().setPlayhead(160)
    press(m, 'Mark in')
    // The out mark is still the one beyond the clip: its button stays, or nothing here could bring it in.
    expect([state().rangeIn, state().rangeOut]).toEqual([160, 500])
    expect(only(m)).toEqual(['', 'Or pull the volume line on the clip.', 'Mark out', 'Clear marks'])
    state().setPlayhead(260)
    press(m, 'Mark out')
    expect([state().rangeIn, state().rangeOut]).toEqual([160, 260])
    expect(only(m)).toEqual(['', 'Or pull the volume line on the clip.', 'Clear marks'])
    m.unmount()
  })

  it('on a clip whose sound is off, that it is, and no control', () => {
    // Muted, detached, under a speed curve and a held frame: none of the four is heard.
    for (const quiet of [{ muted: true }, { audioDetached: true }, { ramp: { from: 1, to: 2 } }, { hold: true }] satisfies Partial<Clip>[]) {
      open(project([clip(quiet)]))
      mark(160, 260)
      const m = dock()
      expect(only(m), JSON.stringify(quiet)).toEqual(["This clip's sound is off."])
      m.unmount()
    }
  })

  it('stands under Level in the clip’s Sound, and not on a clip that has none', () => {
    const m = mountTree(createElement(Inspector), () => box())
    const drawn = m.all()
    const at = (find: (el: El) => boolean): number => {
      expect(drawn.filter(find)).toHaveLength(1)
      return drawn.findIndex(find)
    }
    const level = at((el) => el.type === 'span' && wordsOf(el.props.children) === 'Level')
    const part = at((el) => 'data-part-of-sound' in el.props)
    const cross = at((el) => el.type === 'button' && wordsOf(el.props.children) === 'Crossfade with the clip before')
    expect(level).toBeLessThan(part)
    expect(part).toBeLessThan(cross)
    state().select('p')
    m.render()
    expect(m.all().filter((el) => 'data-part-of-sound' in el.props)).toEqual([])
    m.unmount()
  })

  it.each(['Mark in', 'Clear marks', 'Done'])('a double-click on %s is one press: the rest of it reaches nothing that came under the pointer', (label) => {
    if (label !== 'Mark in') mark(160, 260)
    const m = dock()
    if (label === 'Done') slide(m, 608)
    fire(m, button(m, label), 'onClick', { detail: 1 })
    // A slider answers the mousedown, a button the click.
    for (const type of ['mousedown', 'click']) {
      const second = Object.assign(new Event(type, { cancelable: true }), { detail: 2 })
      page.dispatchEvent(second)
      expect(second.defaultPrevented, type).toBe(true)
    }
    m.unmount()
  })
})

describe('the slider', () => {
  it('starts at the part’s own level on Level’s scale, and one slide is one undo step', () => {
    open(project([clip({ volume: 0.5 })]))
    mark(160, 260)
    const m = dock()
    expect(slider(m)!.props).toMatchObject({ min: 0, max: 1000, value: 738 })
    slide(m, 700, 600, 478)
    expect(points()).toBe('94 −6 dB, 100 −18 dB, 200 −18 dB, 206 −6 dB')
    expect(reading(m)).toBe('−12 dB')
    expect(slider(m)!.props.value).toBe(478)
    expect(steps()).toBe(1)
    slide(m, 565)
    expect(steps()).toBe(2)
    expect(reading(m)).toBe('−8 dB')
    // Undone, the part is where it was and reads what it reads.
    state().undo()
    again(m)
    expect([reading(m), slider(m)!.props.value]).toEqual(['−12 dB', 478])
    state().undo()
    again(m)
    expect([reading(m), slider(m)!.props.value, clipOf().keyframes]).toEqual(['0 dB', 738, undefined])
    expect(state().volumePart).toMatchObject({ from: 100, to: 200 })
    m.unmount()
  })

  it('keeps a drawn shape through a slide that touches silence, and the next slide starts from what was left', () => {
    const shape = [{ frame: 0, value: 1, ease: 'linear' as const }, { frame: 150, value: 0.5, ease: 'linear' as const }, { frame: 299, value: 1, ease: 'linear' as const }]
    open(project([clip({ keyframes: { volume: shape } })]))
    mark(160, 260)
    const at = (frame: number): number => clipOf().keyframes!.volume!.find((k) => k.frame === frame)!.value
    const m = dock()
    slide(m, 400, 0)
    expect([at(100), at(150), at(200)]).toEqual([0, 0, 0])
    expect(reading(m)).toBe('−∞ dB')
    to(m, 600)
    expect(at(150) / at(100)).toBeCloseTo(0.5 / (2 / 3), 3)
    // Let go at the bottom: silent all over, and a new slide lifts it as one.
    to(m, 0)
    slide(m, 600)
    expect(at(150)).toBe(at(100))
    expect(at(150)).toBeGreaterThan(0)
    m.unmount()
  })

  it('of the next part, marked where one raised to the top ended, stands at that part’s own level and raises it', () => {
    mark(160, 260)
    const m = dock()
    slide(m, 1000)
    press(m, 'Done')
    mark(260, 330)
    again(m)
    expect([reading(m), slider(m)!.props.value]).toEqual(['0 dB', 869])
    slide(m, 934)
    expect(points()).toBe('94 0 dB, 100 +6 dB, 200 +6 dB, 206 +3 dB, 270 +3 dB, 276 0 dB')
    expect([reading(m), slider(m)!.props.value]).toEqual(['+3 dB', 934])
    m.unmount()
  })

  it('a held arrow key is one slide, and a new press of it another', () => {
    mark(160, 260)
    const m = dock()
    begin(m, 'key')
    to(m, 868)
    begin(m, 'key', true)
    to(m, 867)
    expect(steps()).toBe(1)
    begin(m, 'key')
    to(m, 866)
    expect(steps()).toBe(2)
    m.unmount()
  })

  it('a key held down to the bottom and back keeps the shape drawn in the part', () => {
    const shape = [{ frame: 0, value: 1, ease: 'linear' as const }, { frame: 150, value: 0.5, ease: 'linear' as const }, { frame: 299, value: 1, ease: 'linear' as const }]
    open(project([clip({ keyframes: { volume: shape } })]))
    mark(160, 260)
    const at = (frame: number): number => clipOf().keyframes!.volume!.find((k) => k.frame === frame)!.value
    const m = dock()
    begin(m, 'key')
    to(m, 1)
    for (const value of [0, 600]) {
      begin(m, 'key', true)
      to(m, value)
    }
    expect(at(150) / at(100)).toBeCloseTo(0.5 / (2 / 3), 3)
    m.unmount()
  })

  it('slid away and back to where it stood, the line is what it was, as after a pull put back', () => {
    mark(160, 260)
    const m = dock()
    const stood = slider(m)!.props.value as number
    slide(m, 600, stood)
    // Four points a hundredth of a dB down read 0 dB too, and would take the clip's Level fader away.
    expect(clipOf().keyframes).toBeUndefined()
    expect(reading(m)).toBe('0 dB')
    m.unmount()
  })

  it('a step that no press began keeps a point added since the last slide', () => {
    mark(160, 260)
    const m = dock()
    slide(m, 608)
    state().setKeyframe('c', 'volume', 150, 0.1)
    again(m)
    to(m, 565)
    expect(clipOf().keyframes!.volume!.map((k) => k.frame)).toEqual([94, 100, 150, 200, 206])
    m.unmount()
  })

  it('after an undo and a move of Level, the change reads from the level the clip has now', () => {
    mark(160, 260)
    const m = dock()
    slide(m, 608)
    state().undo()
    state().setClipVolume('c', 0.5)
    again(m)
    expect(reading(m)).toBe('0 dB')
    slide(m, 478)
    expect(reading(m)).toBe('−12 dB')
    m.unmount()
  })

  it('and still does once a point was added by hand at that level', () => {
    mark(160, 260)
    const m = dock()
    slide(m, 608)
    state().undo()
    state().setClipVolume('c', 0.5)
    // Quiet for a while is not a level to read against.
    state().toggleClipMute('c')
    expect(state().volumePart!.own).toBe(0.5)
    state().setKeyframe('c', 'volume', 150, 0.5)
    state().toggleClipMute('c')
    again(m)
    expect(reading(m)).toBe('0 dB')
    slide(m, 478)
    expect(reading(m)).toBe('−12 dB')
    m.unmount()
  })
})

describe('the part ends', () => {
  /** A part on frames 100 to 200 of the clip, made with the slider. */
  function made(clips: Clip[] = [clip(), clip({ id: 'd', trackId: 'a2' })]): void {
    open(project(clips))
    mark(160, 260)
    state().pullPart(clipOf(), { from: 100, to: 200 }, -0.2)
    expect(state().volumePart).toMatchObject({ clipId: 'c', from: 100, to: 200 })
  }

  it.each<[string, () => void]>([
    ['Done', () => state().endPart()],
    ['another clip selected', () => state().select('d')],
    ['another clip selected with a band', () => state().selectMany(['d', 'c'])],
    ['a new in mark', () => state().setRangeIn(30)],
    ['a new out mark', () => state().setRangeOut(90)],
    ['its end trimmed', () => state().trimClipEnd('c', 300)],
    ['its start trimmed', () => state().trimClipStart('c', 80)],
    ['moved in its file', () => state().update((p) => ({ ...p, clips: p.clips.map((c) => (c.id === 'c' ? { ...c, inPoint: 40 } : c)) }))],
    ['split', () => { state().setPlayhead(200); state().splitAtPlayhead() }],
    ['another speed', () => state().setClipSpeed('c', 2)],
    ['deleted', () => state().deleteSelection()],
    ['its file taken out of the project', () => state().update((p) => ({ ...p, clips: p.clips.filter((c) => c.assetId !== 'song') }))],
    ['New', () => state().newProject()],
    ['another project opened, even one with a clip of the same name in the same place', () => state().loadProject(project([clip()]), '/Users/x/b.forge', [])]
  ])('%s', (_what, end) => {
    made()
    end()
    expect(state().volumePart).toBeNull()
  })

  it('an undo that puts the clip’s length back ends it as the trim would', () => {
    open(project([clip()]))
    state().trimClipEnd('c', 300)
    mark(160, 260)
    state().pullPart(clipOf(), { from: 100, to: 200 }, -0.2)
    state().undo()
    expect(state().volumePart).not.toBeNull()
    state().undo()
    expect(clipOf().duration).toBe(300)
    expect(state().volumePart).toBeNull()
  })

  it.each<[string, () => void]>([
    ['the clip moved along the timeline', () => state().moveClip('c', 400)],
    ['the clip moved to another track', () => state().update((p) => ({ ...p, clips: p.clips.map((c) => (c.id === 'c' ? { ...c, trackId: 'a2', start: 500 } : c)) }))],
    ['another clip changed', () => state().trimClipEnd('d', 200)],
    ['the playhead moved and Play pressed', () => { state().setPlayhead(10); state().togglePlay() }],
    ['a point added to its line', () => state().setKeyframe('c', 'volume', 150, 0.5)],
    ['nothing selected', () => state().select(null)],
    ['its own clip selected', () => state().select('c')],
    ['Clear marks, of which there are none', () => state().clearRange()],
    ['Mute, though nothing of it is shown while the clip is quiet', () => state().toggleClipMute('c')]
  ])('and not by %s', (_what, change) => {
    made()
    change()
    expect(state().volumePart).toMatchObject({ clipId: 'c', from: 100, to: 200 })
  })

  it('its frames go with the project’s frame rate, as its points do', () => {
    made()
    state().setFrameRate(60)
    expect(state().volumePart).toMatchObject({ clipId: 'c', from: 200, to: 400, own: 1 })
    expect(clipOf().keyframes!.volume!.map((k) => k.frame)).toEqual([188, 200, 400, 412])
    // Pulled again it moves those points and leaves none beside them.
    state().pullPart(clipOf(), { from: 200, to: 400 }, -0.1)
    expect(clipOf().keyframes!.volume).toHaveLength(4)
  })

  it('and an open end stays open at another rate', () => {
    made()
    state().pullPart(clipOf(), { from: null, to: null }, -0.1)
    state().setFrameRate(60)
    expect(state().volumePart).toMatchObject({ clipId: 'c', from: null, to: null })
  })

  it('a pull of a clip that has changed under it does nothing', () => {
    made()
    const was = clipOf()
    state().trimClipEnd('c', 300)
    const before = state().project
    state().pullPart(was, { from: 100, to: 200 }, -0.5)
    expect(state().project).toBe(before)
    expect(state().volumePart).toBeNull()
  })
})
