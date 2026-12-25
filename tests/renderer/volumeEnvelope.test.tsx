import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createElement } from 'react'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { clockStep } from '@shared/render/clock'
import { faderPosition, formatDb } from '@shared/render/audibility'
import { projectDuration, type Clip, type Project } from '@shared/timeline'
import { fire, mountTree, wordsOf, type Mounted } from './cardRunner'
import { bands, box, clip, openPage, partLine, pointer, project, titleOf, type TestPage } from './partFixture'

/*
 * The volume line on the clip, pulled between the marks: only that part
 * changes, one undo step a pull, and the marks go with the first one, so that
 * Play and Export have the whole film again.
 *
 * The store and the components are the real ones, over cardRunner.ts's hooks.
 * What a pull does to the points is tests/volumeStretch.test.ts, the slider in
 * the dock and how the part ends tests/renderer/partLevel.test.tsx.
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
vi.mock('../../src/renderer/src/components/Meter', () => ({ Meter: () => null }))

const { useEditor } = await import('../../src/renderer/src/store')
const { VolumeEnvelope } = await import('../../src/renderer/src/components/VolumeEnvelope')
const { Timeline } = await import('../../src/renderer/src/components/Timeline')
const { ExportStrip } = await import('../../src/renderer/src/components/ExportStrip')

const state = useEditor.getState
const clipOf = (id = 'c'): Clip => state().project.clips.find((c) => c.id === id)!
const points = (id = 'c'): string => (clipOf(id).keyframes?.volume ?? []).map((k) => `${k.frame} ${formatDb(k.value)}`).join(', ')
const steps = (): number => state().past.length

let page: TestPage
function open(p: Project): void {
  useEditor.setState({ ...useEditor.getInitialState(), project: p })
}
beforeEach(() => {
  page = openPage()
  open(project([clip()]))
})
afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

/** The line of one clip at one pixel a frame, 42 px from its bottom to its top: 46 dB. */
const line = (id = 'c'): Mounted => mountTree(createElement(VolumeEnvelope, { clip: clipOf(id), zoom: 1, height: 50 }), () => box())
/** Drawn again with the clip as it is now, as the timeline does. */
const again = (m: Mounted, id = 'c'): void => m.render(createElement(VolumeEnvelope, { clip: clipOf(id), zoom: 1, height: 50 }))
const send = (type: string, over: Record<string, unknown> = {}): void => void page.dispatchEvent(Object.assign(new Event(type), over))
const mark = (a: number | null, b: number | null): void => {
  if (a !== null) state().setRangeIn(a)
  if (b !== null) state().setRangeOut(b)
}
/** Twenty-one pixels are half the fader: 23 dB. */
const pull = (m: Mounted, by: number, id = 'c'): void => {
  fire(m, partLine(m)!, 'onPointerDown', pointer())
  for (const part of [0.3, 0.7, 1]) send('pointermove', { clientX: 100, clientY: 20 - by * part })
  send('pointerup', { clientX: 100, clientY: 20 - by })
  again(m, id)
}
const level = (m: Mounted): string | null => {
  const found = m.all().filter((el) => 'data-part-level' in el.props)
  expect(found.length).toBeLessThanOrEqual(1)
  return found[0] ? wordsOf(found[0].props.children) : null
}

describe('between the marks', () => {
  it('there is a band and a thicker piece of line, where the marks are on this clip, and neither without marks', () => {
    const m = line()
    expect(bands(m)).toEqual([])
    expect(partLine(m)).toBeNull()
    // The clip begins at 60.
    mark(160, 260)
    again(m)
    expect(bands(m).map((el) => [el.props.x, el.props.width, el.props.height])).toEqual([[100, 100, 50]])
    expect(titleOf(partLine(m)!)).toBe('Pull up or down to change only this part. Click to add a point')
    const widths = m.all().filter((el) => el.type === 'path' && el.props.stroke === '#1B4CD5').map((el) => [el.props.strokeWidth, el.props.d])
    const y = 4 + (1 - faderPosition(1)) * 42
    expect(widths[1][1]).toBe(`M 100 ${y} L 200 ${y}`)
    expect(Number(widths[1][0])).toBeGreaterThan(Number(widths[0][0]))
    m.unmount()
  })

  it('takes no pointer but on the line itself, so the clip under it still drags and trims', () => {
    mark(160, 260)
    const m = line()
    expect(bands(m)[0].props.className).toBe('pointer-events-none')
    // What hears a press: the two lines, each by its stroke alone.
    const hears = m.all().filter((el) => typeof el.props.onPointerDown === 'function')
    expect(hears.map((el) => [el.type, (el.props.style as { pointerEvents?: string }).pointerEvents])).toEqual([['path', 'stroke'], ['path', 'stroke']])
    // The part's lies over the whole clip's: under it, every press between the marks would add a point and none would pull.
    expect(hears.map((el) => titleOf(el).split(' ')[0])).toEqual(['Click', 'Pull'])
    m.unmount()
  })

  it('is on every heard clip the marks cross, and on none whose own sound is off or that has none', () => {
    open(project([
      clip(),
      clip({ id: 'd', trackId: 'a2', start: 200 }),
      clip({ id: 'muted', trackId: 'a2', start: 600, muted: true }),
      clip({ id: 'far', start: 700 })
    ]))
    mark(250, 650)
    const m = mountTree(createElement(Timeline), (el) => (el.type === 'canvas' ? null : box()))
    const owners = m.all().filter((el) => String(el.props.className ?? '').startsWith('group/clip')).map((el) => el.key)
    expect(owners).toEqual(expect.arrayContaining(['p', 'c', 'd', 'muted', 'far']))
    // c to its own end, d to its own: neither has a mark after it.
    const zoom = state().zoom
    expect(bands(m).map((el) => [el.props.x, (el.props.width as number) / zoom])).toEqual([[190 * zoom, 110], [50 * zoom, 250]])
    m.unmount()
  })
})

describe('a pull', () => {
  it('moves only that part, from the clip’s own fader, as one undo step that leaves the part in place', () => {
    open(project([clip({ volume: 0.5 })]))
    mark(160, 260)
    const m = line()
    pull(m, -21)
    expect(points()).toBe('94 −6 dB, 100 −29 dB, 200 −29 dB, 206 −6 dB')
    expect(clipOf().volume).toBe(0.5)
    expect(steps()).toBe(1)

    // Again: the same four points, and a step of its own.
    pull(m, 10)
    expect(points()).toBe('94 −6 dB, 100 −18.1 dB, 200 −18.1 dB, 206 −6 dB')
    expect(steps()).toBe(2)

    state().undo()
    expect(points()).toBe('94 −6 dB, 100 −29 dB, 200 −29 dB, 206 −6 dB')
    state().undo()
    expect(clipOf().keyframes).toBeUndefined()
    // The part is still there to be pulled; the marks are not, and undo brings none back.
    expect(state().volumePart).toMatchObject({ clipId: 'c', from: 100, to: 200 })
    expect([state().rangeIn, state().rangeOut]).toEqual([null, null])
    again(m)
    expect(bands(m)).toHaveLength(1)
    pull(m, -21)
    expect(points()).toBe('94 −6 dB, 100 −29 dB, 200 −29 dB, 206 −6 dB')
    m.unmount()
  })

  it('is worked out from the line as it was at the press: down past silence and back up, a drawn shape is still there', () => {
    const shape = [{ frame: 0, value: 1, ease: 'linear' as const }, { frame: 150, value: 0.5, ease: 'linear' as const }, { frame: 299, value: 1, ease: 'linear' as const }]
    open(project([clip({ keyframes: { volume: shape } })]))
    mark(160, 260)
    const m = line()
    fire(m, partLine(m)!, 'onPointerDown', pointer())
    for (const y of [60, 200, 60, 26]) {
      send('pointermove', { clientX: 100, clientY: y })
      again(m)
    }
    const after = clipOf().keyframes!.volume!
    const at = (frame: number): number => after.find((k) => k.frame === frame)!.value
    expect(at(150) / at(100)).toBeCloseTo(0.5 / (1 - 100 / 300), 3)
    // And back where it began, the line is what it was, with no points left behind.
    send('pointermove', { clientX: 100, clientY: 20 })
    expect(clipOf().keyframes!.volume).toEqual(shape)
    send('pointerup')
    m.unmount()
  })

  it('is drawn where the part is: the thick piece and the line to pull, through every point in it, at the timeline’s scale', () => {
    const shape = [{ frame: 0, value: 1, ease: 'linear' as const }, { frame: 150, value: 0.5, ease: 'linear' as const }, { frame: 299, value: 1, ease: 'linear' as const }]
    open(project([clip({ keyframes: { volume: shape } })]))
    mark(160, 260)
    const drawn = (): ReturnType<typeof createElement> => createElement(VolumeEnvelope, { clip: clipOf(), zoom: 2, height: 50 })
    const m = mountTree(drawn(), () => box())
    const y = (gain: number): number => 4 + (1 - faderPosition(gain)) * 42
    const line = (from: number, inside: number, to: number): string => `M 200 ${y(from)} L 300 ${y(inside)} L 400 ${y(to)}`
    const pieces = (): unknown[] => m.all().filter((el) => el.type === 'path').map((el) => el.props.d).slice(2)
    /** The levels the store has, which are what is heard. */
    const heard = (): string => {
      const at = (frame: number): number => clipOf().keyframes!.volume!.find((k) => k.frame === frame)!.value
      return line(at(100), at(150), at(200))
    }
    // No point stands at the marks yet: the line there, between two of its points.
    const before = line(1 - 0.5 * (100 / 150), 0.5, 0.5 + 0.5 * (50 / 149))
    expect(partLine(m)!.props.d).toBe(before)
    expect(pieces()).toEqual([before, before])
    fire(m, partLine(m)!, 'onPointerDown', pointer())
    send('pointermove', { clientX: 100, clientY: 30 })
    m.render(drawn())
    expect(heard()).not.toBe(before)
    expect(pieces(), 'while it is pulled').toEqual([heard(), heard()])
    send('pointerup')
    m.render(drawn())
    expect(pieces(), 'after it').toEqual([heard(), heard()])
    m.unmount()
  })

  it('keeps the press from the clip under it, which would be dragged along the timeline with it', () => {
    mark(160, 260)
    const m = line()
    const stopped = vi.fn()
    fire(m, partLine(m)!, 'onPointerDown', pointer({ stopPropagation: stopped }))
    expect(stopped).toHaveBeenCalledTimes(1)
    send('pointercancel')
    m.unmount()
  })

  it('of a part that runs to the clip’s own start or end writes no edge there, the second time either', () => {
    mark(10, 260)
    const m = line()
    pull(m, -10)
    expect(state().volumePart).toMatchObject({ from: null, to: 200 })
    pull(m, -5)
    expect(clipOf().keyframes!.volume!.map((k) => k.frame)).toEqual([0, 200, 206])
    open(project([clip()]))
    mark(160, 500)
    again(m)
    pull(m, -10)
    expect(state().volumePart).toMatchObject({ from: 100, to: null })
    pull(m, -5)
    expect(clipOf().keyframes!.volume!.map((k) => k.frame)).toEqual([94, 100])
    m.unmount()
  })

  it('can be done again where the part is narrower than the points it left: they let the press through, and no others do', () => {
    open(project([clip({ keyframes: { volume: [{ frame: 20, value: 1, ease: 'linear' }, { frame: 280, value: 1, ease: 'linear' }] } })]))
    mark(160, 260)
    const at = (zoom: number): ReturnType<typeof createElement> => createElement(VolumeEnvelope, { clip: clipOf(), zoom, height: 50 })
    const m = mountTree(at(0.1), () => box())
    /** The points that take a press, by the frame they stand on. */
    const taking = (zoom: number): number[] =>
      m.all()
        .filter((el) => el.type === 'span' && typeof el.props.onDoubleClick === 'function')
        .map((el) => el.props.style as { left: number; pointerEvents?: string })
        .filter((style) => style.pointerEvents !== 'none')
        .map((style) => Math.round((style.left + 3.5) / zoom))
    fire(m, partLine(m)!, 'onPointerDown', pointer())
    send('pointermove', { clientX: 10, clientY: 30 })
    send('pointerup')
    expect(clipOf().keyframes!.volume!.map((k) => k.frame)).toEqual([20, 94, 100, 200, 206, 280])
    // A hundred frames are ten pixels, and a point is seven.
    m.render(at(0.1))
    expect(taking(0.1)).toEqual([20, 280])
    m.render(at(1))
    expect(taking(1)).toEqual([20, 94, 100, 200, 206, 280])
    // With the part done they are points like any other.
    state().endPart()
    m.render(at(0.1))
    expect(taking(0.1)).toEqual([20, 94, 100, 200, 206, 280])
    m.unmount()
  })

  it('selects the clip, and only the clip pulled is changed', () => {
    open(project([clip(), clip({ id: 'd', trackId: 'a2' })]))
    state().select('p')
    mark(160, 260)
    const m = line('d')
    pull(m, -10, 'd')
    expect(state().selectedClipIds).toEqual(['d'])
    expect(points('d')).not.toBe('')
    expect(points('c')).toBe('')
    // The part is that clip's: the other has no band any more.
    again(m, 'c')
    expect(bands(m)).toEqual([])
    m.unmount()
  })

  it('says beside the pointer what it changed by, while it is pulled and no longer', () => {
    open(project([clip({ volume: 0.5 })]))
    mark(160, 260)
    const m = line()
    expect(level(m)).toBeNull()
    fire(m, partLine(m)!, 'onPointerDown', pointer())
    expect(level(m)).toBeNull()
    send('pointermove', { clientX: 104, clientY: 41 })
    again(m)
    expect(level(m)).toBe('−23 dB')
    const tag = m.all().find((el) => 'data-part-level' in el.props)!
    // On the page, not in the clip, which cuts off what leaves it; and never between the hand and the line.
    expect(String(tag.props.className).split(' ')).toEqual(expect.arrayContaining(['fixed', 'pointer-events-none']))
    expect(tag.props.style).toEqual({ top: 31, left: 116 })
    send('pointermove', { clientX: 1200, clientY: 16 })
    again(m)
    expect(level(m)).toBe('+4.4 dB')
    expect(m.all().find((el) => 'data-part-level' in el.props)!.props.style).toEqual({ top: 6, right: 92 })
    send('pointerup')
    again(m)
    expect(level(m)).toBeNull()
    // Pulled again it is the part's whole change, as the dock's slider reads, and not this pull's alone.
    fire(m, partLine(m)!, 'onPointerDown', pointer())
    send('pointermove', { clientX: 104, clientY: 30 })
    again(m)
    expect(level(m)).toBe('−6.6 dB')
    send('pointerup')
    m.unmount()
  })

  it('of the next part, marked where one raised to the top ended, raises it, and says by how much', () => {
    mark(160, 260)
    const m = line()
    pull(m, 21)
    state().endPart()
    mark(260, 330)
    again(m)
    fire(m, partLine(m)!, 'onPointerDown', pointer())
    send('pointermove', { clientX: 100, clientY: 16 })
    again(m)
    expect(level(m)).toBe('+4.4 dB')
    expect(points()).toBe('94 0 dB, 100 +6 dB, 200 +6 dB, 206 +4.4 dB, 270 +4.4 dB, 276 0 dB')
    send('pointerup')
    m.unmount()
  })

  it('goes on nowhere once the clip has been deleted under it', () => {
    mark(160, 260)
    const m = line()
    fire(m, partLine(m)!, 'onPointerDown', pointer())
    send('pointermove', { clientX: 100, clientY: 40 })
    state().update((p) => ({ ...p, clips: p.clips.filter((c) => c.id !== 'c') }))
    const [before, past] = [state().project, steps()]
    send('pointermove', { clientX: 100, clientY: 44 })
    expect(state().project).toBe(before)
    expect(steps()).toBe(past)
    expect(state().volumePart).toBeNull()
    send('pointerup')
    m.unmount()
  })
})

describe('a press that is not a pull', () => {
  it('adds a point where it was pressed, when it is let go, and leaves the marks as they are', () => {
    mark(160, 260)
    const m = line()
    // Three pixels, and a wander along the line: still a click.
    fire(m, partLine(m)!, 'onPointerDown', pointer({ clientX: 150 }))
    expect(points()).toBe('')
    send('pointermove', { clientX: 158, clientY: 23 })
    send('pointermove', { clientX: 156, clientY: 17 })
    expect(points()).toBe('')
    send('pointerup', { clientX: 156, clientY: 17 })
    // On a line not drawn yet it starts from the fader, wherever the pointer was.
    expect(points()).toBe('150 0 dB')
    expect(steps()).toBe(1)
    expect([state().rangeIn, state().rangeOut, state().volumePart]).toEqual([160, 260, null])
    // The press is over: a move after it does nothing.
    send('pointermove', { clientX: 150, clientY: 60 })
    expect(points()).toBe('150 0 dB')
    m.unmount()
  })

  it('on a part that was pulled adds its point on the line there, not at the fader’s level, and the part stays', () => {
    mark(160, 260)
    const m = line()
    pull(m, -21)
    const low = clipOf().keyframes!.volume!.find((k) => k.frame === 100)!.value
    fire(m, partLine(m)!, 'onPointerDown', pointer({ clientX: 150, clientY: 4 + (1 - faderPosition(low)) * 42 }))
    send('pointerup')
    expect(points()).toBe('94 0 dB, 100 −23 dB, 150 −23 dB, 200 −23 dB, 206 0 dB')
    expect(state().volumePart).toMatchObject({ clipId: 'c', from: 100, to: 200 })
    m.unmount()
  })

  it('one the system takes away adds none, and four pixels is a pull', () => {
    mark(160, 260)
    const m = line()
    fire(m, partLine(m)!, 'onPointerDown', pointer())
    send('pointercancel')
    send('pointerup')
    expect(points()).toBe('')
    fire(m, partLine(m)!, 'onPointerDown', pointer())
    send('pointermove', { clientX: 100, clientY: 24 })
    expect(points()).toBe('94 0 dB, 100 −4.4 dB, 200 −4.4 dB, 206 0 dB')
    send('pointerup')
    m.unmount()
  })

  it('outside the marks, and with a part, is what it was: a point at the press, and a pull that does nothing', () => {
    mark(160, 260)
    const m = line()
    pull(m, -10)
    const whole = m.all().find((el) => el.type === 'path' && titleOf(el).startsWith('Click the line'))!
    fire(m, whole, 'onPointerDown', pointer({ clientX: 250, clientY: 9 }))
    expect(clipOf().keyframes!.volume!.map((k) => k.frame)).toEqual([94, 100, 200, 206, 250])
    const before = points()
    send('pointermove', { clientX: 250, clientY: 40 })
    send('pointerup')
    expect(points()).toBe(before)
    expect(state().volumePart).toMatchObject({ from: 100, to: 200 })
    m.unmount()
  })

  it.each<[string, Record<string, unknown>]>([
    ['the right button', { button: 2, buttons: 2 }],
    ['Ctrl+click on a Mac', { ctrlKey: true }]
  ])('%s opens the menu: it goes on to the clip, pulls nothing and adds nothing', (_what, how) => {
    mark(160, 260)
    const m = line()
    const stopped = vi.fn()
    fire(m, partLine(m)!, 'onPointerDown', pointer({ ...how, stopPropagation: stopped }))
    send('pointermove', { clientX: 100, clientY: 45 })
    send('pointerup')
    expect(stopped).not.toHaveBeenCalled()
    expect(points()).toBe('')
    expect(state().rangeIn).toBe(160)
    m.unmount()
  })
})

describe('the marks do not outlive the pull that used them', () => {
  /** The stretch the Export button hands main; undefined is the whole film. */
  async function exported(): Promise<unknown> {
    const asked: { range?: unknown }[] = []
    Object.assign(page.forge, {
      encoders: async () => [{ id: 'libx264', ok: true }],
      chooseExportPath: async () => '/Users/x/out.mp4',
      startRender: async (request: { range?: unknown }) => {
        asked.push(request)
        return { id: 'job' }
      }
    })
    const m = mountTree(createElement(ExportStrip), () => box())
    state().requestExport()
    m.render()
    await vi.waitFor(() => expect(asked).toHaveLength(1))
    await vi.waitFor(() => expect(state().exportPreparing).toBeNull())
    m.unmount()
    return asked[0].range
  }
  /** Where the preview's clock stops, played from the start: Preview.tsx's own call, with what it reads from the store. */
  function playedTo(): number {
    const { project: p, rangeIn, rangeOut } = state()
    const step = clockStep({ at: 0, frame: 0 }, 60_000, 30, rangeOut ?? projectDuration(p), false, rangeIn ?? 0)
    expect(step.kind).toBe('stop')
    return step.frame
  }

  it('so Export makes the whole film and Play runs to its end, which with the marks still on they do not', async () => {
    mark(160, 260)
    // What the marks do while they are on: this is what a person who lowered a part would get.
    expect(await exported()).toEqual({ start: 160, end: 260 })
    expect(playedTo()).toBe(260)

    const m = line()
    pull(m, -10)
    m.unmount()
    expect(await exported()).toBeUndefined()
    expect(playedTo()).toBe(600)
    // From the end of the part Play goes on, where the mark sent it back to the start of the stretch.
    state().setPlayhead(260)
    state().togglePlay()
    expect(state().playhead).toBe(260)
  })

  it('the preview’s clock is given the marks and never the part, and so is the export', () => {
    const read = (file: string): string => readFileSync(resolve(__dirname, '../../src/renderer/src/components', file), 'utf8')
    expect(read('Preview.tsx')).toContain('rangeOut ?? projectDuration(project)')
    for (const file of ['Preview.tsx', 'ExportStrip.tsx', 'ExportSettings.tsx']) expect(read(file), file).not.toContain('volumePart')
  })
})
