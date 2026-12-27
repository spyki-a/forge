import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createElement } from 'react'
import { CUTS_LEFT_BEHIND, CUTTING_FAILED, CUT_NOT_HERE, MAKE_THEM_AGAIN, NEEDS_THE_FINDER, NOTHING_FOUND, NOT_MADE, NO_PRESS, PRINTING_FAILED, PRINTS_LEFT, WITHOUT_IT_WHOLE, ofTheProjectLine, type CutoutProgress, type FindRequest, type FoundPicture, type PrintRequest, type PrintedPicture, type WholeBecause } from '@shared/cutoutCalls'
import { wholePicture } from '@shared/cutoutFacts'
import { PLAIN_FILE_GONE } from '@shared/errorText'
import { FIRST_LOOK } from '@shared/edit/print'
import { deserializeProject, serializeProject } from '@shared/project'
import { buildRenderPlan } from '@shared/render/plan'
import { SIDECAR_METHODS } from '@shared/sidecar/protocol'
import { DEFAULT_COLOR, emptyProject, type Clip, type MediaAsset, type Project } from '@shared/timeline'
import { fire, mountTree, wordsOf, type El, type Mounted } from './cardRunner'

/*
 * Photo / Printed dots in the Trimmer: the panel, and the store's one press
 * from asking main to the print on the clip (components/PrintPanel.tsx,
 * printing.ts). The store is the real one; main is played here, answering as
 * src/main/cutouts.ts does. What a print does to a project is
 * tests/printEdit.test.ts.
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
const { PrintPanel } = await import('../../src/renderer/src/components/PrintPanel')
const { Inspector } = await import('../../src/renderer/src/components/Inspector')
const { MediaPool, PoolMenu } = await import('../../src/renderer/src/components/MediaPool')
const { Notices } = await import('../../src/renderer/src/components/Notices')
const { makeProjectRoutes } = await import('../../src/renderer/src/projectRoutes')
const { stepStarts, writeInStep } = await import('../../src/renderer/src/oneStep')

vi.setConfig({ testTimeout: 5_000 })

const state = useEditor.getState
const steps = (): number => state().past.length
const notices = (): string[] => state().notices.map((n) => n.text)
const flush = async (): Promise<void> => {
  for (let i = 0; i < 20; i++) await Promise.resolve()
}

const photo: MediaAsset = { id: 'photo', path: '/Users/x/a.jpg', name: 'a.jpg', kind: 'image', durationFrames: 90, width: 3000, height: 4000, fps: null, hasVideo: true, hasAudio: false, size: 5 }
const film: MediaAsset = { ...photo, id: 'film', path: '/Users/x/f.mp4', name: 'f.mp4', kind: 'video', fps: 30 }
const clip = (more: Partial<Clip> = {}): Clip => ({
  id: 'c', assetId: 'photo', trackId: 'v1', start: 0, duration: 90, inPoint: 0, volume: 1, transform: { x: 0, y: 0, scale: 1, rotation: 0, opacity: 1 }, color: DEFAULT_COLOR, ...more
})
function open(clips: Clip[] = [clip()], more: Record<string, unknown> = {}): void {
  const project: Project = { ...emptyProject('print'), settings: { width: 1080, height: 1920, fps: 30, sampleRate: 48000 }, assets: [photo, film], clips }
  useEditor.setState({ ...useEditor.getInitialState(), project, selectedClipId: clips[0].id, selectedClipIds: [clips[0].id], past: [], ...more })
}
const now = (id = 'c'): Clip => state().project.clips.find((c) => c.id === id)!
const shown = (id = 'c'): MediaAsset => state().project.assets.find((a) => a.id === now(id).assetId)!

/* ------------------------------------------------------------ main, played */

let main: {
  finds: FindRequest[]
  prints: PrintRequest[]
  cancelled: unknown[]
  found: FoundPicture | 'subject'
  /** While set, a print waits for it, and a cut as well unless it holds prints only. */
  gate: { done: Promise<void>; prints: boolean } | null
  made: PrintedPicture | null | Error
  say: (update: CutoutProgress) => void
  model: { present: boolean; bytes: number }
}
const whole = (because: WholeBecause): FoundPicture => ({ path: photo.path, cut: 'whole', facts: wholePicture(3000, 4000), because })
/** Holds main's next answers; the function lets them go. */
function hold(what?: 'prints'): () => Promise<void> {
  let go = (): void => undefined
  main.gate = { done: new Promise((done) => (go = done)), prints: what === 'prints' }
  return async () => {
    main.gate = null
    go()
    await flush()
  }
}
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] })
  main = { finds: [], prints: [], cancelled: [], found: 'subject', gate: null, made: null, say: () => undefined, model: { present: false, bytes: 114_000_000 } }
  let n = 0
  const forge = {
    findCutouts: async (request: FindRequest): Promise<FoundPicture[]> => {
      main.finds.push(request)
      if (!main.gate?.prints) await main.gate?.done
      return [main.found === 'subject' ? { path: photo.path, cut: 'subject', facts: wholePicture(3000, 4000) } : main.found]
    },
    printCutouts: async (request: PrintRequest): Promise<PrintedPicture[]> => {
      main.prints.push(request)
      await main.gate?.done
      if (main.made instanceof Error) throw main.made
      return [main.made ?? { path: `/Users/x/prints/${String(++n).padStart(16, '0')}-1274.png`, width: 1350, height: 1800, size: 9 }]
    },
    cancelCutouts: async (request: unknown) => void main.cancelled.push(request),
    onCutoutProgress: (cb: (update: CutoutProgress) => void) => {
      main.say = cb
      return () => (main.say = () => undefined)
    },
    subjectModel: async (request: { download?: boolean }) => {
      if (request.download) main.model.present = true
      return { ...main.model, label: 'the subject finder', host: 'x.test' }
    },
    onSubjectModelProgress: () => () => undefined,
    cancelSplit: async () => undefined
  }
  vi.stubGlobal('window', Object.assign(new EventTarget(), { forge }))
  open()
})
afterEach(() => {
  state().stopPrinting()
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

/* --------------------------------------------------------------- the panel */

const panel = (): Mounted => mountTree(createElement(() => createElement(PrintPanel, { clip: now(), asset: shown() })))
const words = (m = panel()): string => m.all().filter((el) => ['p', 'span', 'label'].includes(el.type as string)).map((el) => wordsOf(el)).join(' | ')
const button = (m: Mounted, name: string): El => {
  const found = m.all().filter((el) => el.type === 'button' && wordsOf(el.props.children) === name)
  expect(found, name).toHaveLength(1)
  return found[0]
}
const press = (name: string, detail = 1): void => {
  const m = panel()
  fire(m, button(m, name), 'onClick', { detail })
}
const lit = (): string[] => panel().all().filter((el) => el.type === 'button' && el.props['aria-pressed'] === true).map((el) => wordsOf(el.props.children))
const wells = (): Record<string, unknown> => Object.fromEntries(panel().all().filter((el) => el.type === 'input' && el.props.type === 'color').map((el) => [el.props['aria-label'], el.props.value]))
const tick = (): El => panel().all().find((el) => el.props.type === 'checkbox')!
const printed = async (patch: Parameters<ReturnType<typeof state>['setPrintedDots']>[1] = {}, id = 'c'): Promise<void> => {
  const done = state().setPrintedDots(id, patch)
  await flush()
  await vi.runAllTimersAsync()
  await done
}

describe('where it stands', () => {
  const offered = (): number => {
    const m = mountTree(createElement(Inspector))
    const found = m.all().filter((el) => 'data-print-panel' in el.props).length
    m.unmount()
    return found
  }
  it('is under a photo and its print, and not under a video', async () => {
    expect(offered()).toBe(1)
    await printed()
    expect(offered()).toBe(1)
    open([clip({ assetId: 'film' })])
    expect(offered()).toBe(0)
  })
})

describe('a photo printed', () => {
  it('is two buttons; Printed dots cuts the person out and prints, in one undo step, and Photo takes it back', async () => {
    expect(lit()).toEqual(['Photo'])
    expect(wells()).toEqual({})
    press('Printed dots')
    await flush()
    expect(main.finds.map((f) => [f.for, f.pictures])).toEqual([['c', [photo.path]]])
    expect(main.prints[0]).toMatchObject({ for: 'c', prints: [{ picture: photo.path, cut: 'subject', box: { x: 0, y: 0, width: 1, height: 1 }, look: FIRST_LOOK, shown: 1080, side: 1080 }] })
    expect(shown().cutout).toEqual({ of: 'photo', cut: 'subject', box: { x: 0, y: 0, width: 1, height: 1 }, look: FIRST_LOOK })
    expect(state().printing).toEqual({})
    expect(steps()).toBe(1)
    expect(lit()).toEqual(['Printed dots', 'Medium'])
    expect(wells()).toEqual({ Ink: '#14110f', Paper: '#faf4e2' })
    expect(tick().props.checked).toBe(true)

    press('Photo')
    expect(shown()).toBe(photo)
    expect(state().project.assets.some((a) => a.cutout)).toBe(false)
    expect(steps()).toBe(2)
    state().undo()
    state().undo()
    expect(now().assetId).toBe('photo')
    state().redo()
    expect(shown().cutout).toBeDefined()
  })

  it('takes one press as one choice', async () => {
    press('Printed dots', 2)
    press('Photo')
    await flush()
    expect([main.finds.length, steps()]).toEqual([0, 0])
    press('Printed dots')
    press('Printed dots')
    await flush()
    expect(main.finds).toHaveLength(1)
    press('Printed dots')
    press('Medium')
    await flush()
    expect([main.prints.length, steps()]).toEqual([1, 1])
  })

  it('takes a new size of dot at once, printing the photo again and not its print', async () => {
    await printed()
    press('Large')
    await flush()
    expect(main.prints[1].prints[0]).toMatchObject({ picture: photo.path, cut: 'subject', look: { ...FIRST_LOOK, dot: 0.015 } })
    expect(lit()).toEqual(['Printed dots', 'Large'])
    expect(state().project.assets.filter((a) => a.cutout)).toHaveLength(1)
    expect(steps()).toBe(2)
  })

  it('whole, by the tick, asks for no person, and goes back', async () => {
    await printed()
    ;(tick().props.onChange as (e: unknown) => void)({ target: { checked: false } })
    await flush()
    expect(main.finds).toHaveLength(1)
    expect(shown().cutout?.cut).toBe('whole')
    expect(tick().props.checked).toBe(false)
    ;(tick().props.onChange as (e: unknown) => void)({ target: { checked: true } })
    await flush()
    expect(shown().cutout?.cut).toBe('subject')
  })

  it('put back to the photo and printed again, it is as the person had it', async () => {
    const wall = { dot: 0.015, ink: '#c00000', paper: '#ffffff' }
    await printed(wall)
    press('Photo')
    press('Printed dots')
    await flush()
    expect(shown().cutout).toMatchObject({ cut: 'subject', look: wall })
    // Unticked, it stays whole and no finder is asked.
    await printed({ cut: false })
    press('Photo')
    const asked = main.finds.length
    press('Printed dots')
    await flush()
    expect([shown().cutout?.cut, shown().cutout?.look.ink, main.finds.length]).toEqual(['whole', '#c00000', asked])
    // A colour still on its way at the press counts: it is what the panel showed.
    const go = hold('prints')
    press('Fine')
    press('Photo')
    await go()
    await printed()
    expect(shown().cutout?.look.dot).toBe(0.009)
    // Another photo on the same clip is not that one.
    press('Photo')
    useEditor.setState((s) => ({ project: { ...s.project, assets: [...s.project.assets, { ...photo, id: 'other' }], clips: s.project.clips.map((c) => ({ ...c, assetId: 'other' })) } }))
    await printed()
    expect(shown().cutout).toMatchObject({ of: 'other', cut: 'subject', look: FIRST_LOOK })
  })

  it('one that could not be cut out is asked for cut out again: nobody unticked it', async () => {
    main.found = whole('finder')
    await printed()
    press('Photo')
    main.found = 'subject'
    press('Printed dots')
    await flush()
    expect(shown().cutout?.cut).toBe('subject')
  })

  it('a part of a photo comes back as that part, its dots by how large the part stands', async () => {
    const box = { x: 0.25, y: 0, width: 0.25, height: 1 }
    await printed()
    useEditor.setState((s) => ({ project: { ...s.project, assets: s.project.assets.map((a) => (a.cutout ? { ...a, width: 375, height: 2000, cutout: { ...a.cutout, box } } : a)) } }))
    await printed({ dot: 0.009 })
    press('Photo')
    await printed()
    expect(main.prints[2].prints[0]).toEqual(main.prints[1].prints[0])
    expect(main.prints[2].prints[0]).toMatchObject({ box, shown: 360 })
  })

  it('a second photo takes the look the first one was given', async () => {
    open([clip(), clip({ id: 'd', start: 90 })])
    await printed({ ink: '#0000ff' })
    await printed({}, 'd')
    expect(shown('d').cutout?.look).toEqual({ ...FIRST_LOOK, ink: '#0000ff' })
  })

  it('a picture with a ground of its own has that colour to change too', async () => {
    await printed()
    expect('Behind' in wells()).toBe(false)
    useEditor.setState((s) => ({ project: { ...s.project, assets: s.project.assets.map((a) => (a.cutout ? { ...a, cutout: { ...a.cutout, look: { ...a.cutout.look, ground: '#e5281e' } } } : a)) } }))
    expect(wells().Behind).toBe('#e5281e')
    await printed({ ground: '#ffffff' })
    expect(shown().cutout?.look.ground).toBe('#ffffff')
  })
})

describe('a colour box under a hand', () => {
  it('prints the colour it rests on, shows the wanted one at once, and is one undo step for one gesture', async () => {
    await printed()
    const well = {}
    const drag = (ink: string): void => writeInStep({ currentTarget: well }, () => void state().setPrintedDots('c', { ink }))
    stepStarts.onPointerDown({ currentTarget: well })
    for (const ink of ['#100000', '#200000', '#300000']) {
      drag(ink)
      expect(wells().Ink).toBe(ink)
      await vi.advanceTimersByTimeAsync(50)
    }
    expect(main.prints).toHaveLength(1)
    await vi.runAllTimersAsync()
    expect(main.prints.map((p) => p.prints[0].look.ink)).toEqual(['#14110f', '#300000'])
    drag('#400000')
    await vi.runAllTimersAsync()
    expect(shown().cutout?.look.ink).toBe('#400000')
    expect(steps()).toBe(2)
    // Another press on the same box is another step.
    stepStarts.onPointerDown({ currentTarget: well })
    drag('#500000')
    await vi.runAllTimersAsync()
    expect(steps()).toBe(3)
    state().undo()
    expect(shown().cutout?.look.ink).toBe('#400000')
    state().undo()
    expect(shown().cutout?.look.ink).toBe('#14110f')
  })

  it('a change made while a print is on its way lands alone, and the photo is not cut twice for it', async () => {
    const go = hold()
    press('Printed dots')
    await flush()
    press('Fine')
    expect(lit()).toEqual(['Printed dots', 'Fine'])
    await go()
    expect(main.finds).toHaveLength(2)
    expect(main.prints.map((p) => p.prints[0].look.dot)).toEqual([0.009])
    expect(steps()).toBe(1)

    const later = hold('prints')
    press('Large')
    await flush()
    press('Medium')
    await later()
    expect(main.prints.map((p) => p.prints[0].look.dot)).toEqual([0.009, 0.015, 0.0118])
    expect(shown().cutout?.look.dot).toBe(0.0118)
    expect(steps()).toBe(2)
    // Every one under the press’s own id, so main shares the cut and drops the older print.
    expect(new Set([...main.finds, ...main.prints].map((r) => r.id)).size).toBe(2)
  })
})

describe('while it runs', () => {
  it('says what is being done with a Stop, and Stop leaves the photo with nothing said', async () => {
    const go = hold()
    press('Printed dots')
    await flush()
    // Most are over before a line could be read: none is drawn at first.
    await vi.advanceTimersByTimeAsync(700)
    expect(panel().all().some((el) => wordsOf(el.props.children) === 'Stop')).toBe(false)
    await vi.advanceTimersByTimeAsync(200)
    expect(words()).toContain('Finding the person or thing…')
    main.say({ id: 'another', stage: 'print', at: 1, of: 9 })
    expect(words()).toContain('Finding the person or thing…')
    main.say({ id: main.finds[0].id, stage: 'find', at: 1, of: 1, waiting: true })
    expect(words()).toContain('Waiting for the last picture to finish…')
    press('Stop')
    expect(main.cancelled).toEqual([{ id: main.finds[0].id }])
    expect(state().printing).toEqual({})
    expect(lit()).toEqual(['Photo'])
    await go()
    expect([main.prints.length, steps(), notices()]).toEqual([0, 0, []])
  })

  it('Photo pressed while it runs stops it too', async () => {
    const go = hold()
    press('Printed dots')
    await flush()
    press('Photo')
    await go()
    expect([now().assetId, steps(), main.cancelled.length]).toEqual(['photo', 0, 1])
  })

  it('nothing lands in a project opened meanwhile, nor on a clip that shows something else by then', async () => {
    const go = hold()
    press('Printed dots')
    await flush()
    const next = { ...state().project, name: 'next' }
    state().loadProject(next, '/Users/x/next.forge', [])
    expect(main.cancelled).toHaveLength(1)
    await go()
    expect([state().project, state().printing, steps()]).toEqual([next, {}, 0])

    const later = hold()
    press('Printed dots')
    await flush()
    state().update((p) => ({ ...p, clips: p.clips.map((c) => ({ ...c, assetId: 'film' })) }))
    await later()
    expect([now().assetId, steps()]).toEqual(['film', 1])
  })

  it('waits for a drag that is held, and is its own step after it', async () => {
    const go = hold()
    press('Printed dots')
    await flush()
    state().begin()
    state().setTransform('c', { x: 0.3 })
    await go()
    expect(shown().cutout).toBeUndefined()
    state().commit()
    await flush()
    expect(shown().cutout).toBeDefined()
    expect(now().transform.x).toBe(0.3)
    expect(steps()).toBe(2)
  })
})

describe('when it cannot be cut out, or not be printed', () => {
  it('nothing found: the whole photo is printed, and the panel says so under its open tick', async () => {
    main.found = whole('none')
    await printed()
    expect(shown().cutout?.cut).toBe('whole')
    expect(tick().props.checked).toBe(false)
    expect(words()).toContain(NOTHING_FOUND)
    // Asked for whole, there is nothing to explain.
    await printed({ cut: false })
    expect(words()).not.toContain(NOTHING_FOUND)
  })

  it('a failed cut says that instead', async () => {
    main.found = whole('failed')
    await printed()
    expect(words()).toContain(CUTTING_FAILED)
  })

  it('no finder: says what it is for, offers it with its size, and its press does what was asked', async () => {
    main.found = whole('finder')
    await printed()
    const m = panel()
    await flush()
    m.render()
    expect(words(m)).toContain(NEEDS_THE_FINDER)
    main.found = 'subject'
    fire(m, button(m, 'Get the subject finder · 109 MB'), 'onClick', { detail: 1 })
    await flush()
    await flush()
    expect(shown().cutout?.cut).toBe('subject')
    expect(words()).not.toContain(NEEDS_THE_FINDER)
  })

  it('no AI helper: the line has the button that opens Settings there', async () => {
    main.found = whole('helper')
    await printed()
    expect(words()).toContain(`Cutting out `)
    expect(words()).toContain(WITHOUT_IT_WHOLE)
    const m = panel()
    fire(m, button(m, 'needs the AI helper'), 'onClick', { detail: 0 })
    expect([state().settingsOpen, state().settingsPage]).toEqual([true, 'helper'])
  })

  it.each<WholeBecause>(['finder', 'helper', 'failed'])('a cut-out whose outline is not here is never made whole by a new colour (%s)', async (because) => {
    await printed()
    const before = shown()
    main.found = whole(because)
    await printed({ paper: '#ffffff' })
    expect(shown()).toBe(before)
    expect(steps()).toBe(1)
    expect(notices()).toEqual([CUT_NOT_HERE])
    expect(wells().Paper).toBe('#faf4e2')
    // But a finder that now sees nothing in it is an answer.
    main.found = whole('none')
    await printed({ dot: 0.009 })
    expect(shown().cutout?.cut).toBe('whole')
  })

  it.each<[string, () => void, string]>([
    ['the photo has gone', () => (main.found = { path: photo.path, gone: true }), PLAIN_FILE_GONE],
    ['it goes before its print', () => (main.made = { missing: 'picture' }), PLAIN_FILE_GONE],
    ['its outline goes before its print', () => (main.made = { missing: 'cut' }), PRINTING_FAILED],
    ['main could not print', () => (main.made = new Error(`Error invoking remote method 'cutout:print': Error: ${PRINTING_FAILED}`)), PRINTING_FAILED]
  ])('%s: it is said, and the photo stays', async (_what, arrange, line) => {
    arrange()
    await printed()
    expect([now().assetId, steps(), notices(), state().printing]).toEqual(['photo', 0, [line], {}])
  })

  it('is refused on a clip that cannot be printed, or whose photo has left the project', async () => {
    open([clip({ assetId: 'film' })])
    await printed()
    expect(main.finds).toHaveLength(0)
    open()
    await printed()
    useEditor.setState((s) => ({ project: { ...s.project, assets: s.project.assets.filter((a) => a.id !== 'photo') } }))
    await printed({ dot: 0.009 })
    expect(main.prints).toHaveLength(1)
    // And the panel has only the two buttons, the photo's greyed.
    const m = panel()
    expect(button(m, 'Photo').props.disabled).toBe(true)
    expect(m.all().some((el) => el.type === 'input')).toBe(false)
  })
})

/* ------------------------------------- a project from another computer */

const standIn = (id: string, more: Partial<MediaAsset> = {}): MediaAsset => ({
  ...photo, id, path: `/Users/x/prints/${id.padStart(16, '0')}-1274.uncut.png`, name: 'a.jpg (printed dots)', width: 1350, height: 1800, library: true,
  cutout: { of: 'photo', cut: 'subject', box: { x: 0, y: 0, width: 1, height: 1 }, look: FIRST_LOOK }, ...more
})
/** Two cut-outs on three clips, each standing whole: one with a crop. */
function openLeftBehind(): void {
  open([clip({ assetId: 'aa' }), clip({ id: 'd', assetId: 'bb', start: 90, crop: { x: 0, y: 0, width: 675, height: 900 } }), clip({ id: 'e', assetId: 'bb', start: 180 })])
  useEditor.setState((s) => ({ project: { ...s.project, assets: [photo, standIn('aa'), standIn('bb')] } }))
}
const bar = (): { m: Mounted; words: string } | null => {
  const m = mountTree(createElement(MediaPool))
  const at = m.all().find((el) => 'data-pool-cutouts' in el.props)
  return at ? { m, words: m.all().filter((el) => ['p', 'span'].includes(el.type as string)).map((el) => wordsOf(el)).join(' | ') } : null
}

describe('a clip that changes while its photo is printed', () => {
  it('split: both halves are printed, in one undo step, and both know why it stands whole', async () => {
    main.found = whole('none')
    const go = hold()
    press('Printed dots')
    await flush()
    state().splitAt(45, 'c')
    await go()
    await flush()
    const ids = state().project.clips.map((c) => c.id)
    expect(ids).toHaveLength(2)
    expect(ids.map((id) => shown(id).cutout?.of)).toEqual(['photo', 'photo'])
    expect(new Set(ids.map((id) => shown(id).path)).size).toBe(1)
    expect(state().printedWhole).toEqual(Object.fromEntries(ids.map((id) => [id, 'none'])))
    // The split and the print.
    expect(steps()).toBe(2)
  })

  it('split off before the press, a half is a clip of its own', async () => {
    open([clip(), clip({ id: 'c-bride', start: 90 })])
    const go = hold()
    press('Printed dots')
    await flush()
    await go()
    await flush()
    expect(['c', 'c-bride'].map((id) => Boolean(shown(id).cutout))).toEqual([true, false])
  })

  it.each<[string, () => void]>([
    ['Delete', () => state().removeClip('c')],
    ['Remove from project', () => (state().removeAsset('photo'), state().confirmRemoveAsset())]
  ])('gone, by %s: the looking stops, and nothing is said or printed', async (_how, take) => {
    const go = hold()
    press('Printed dots')
    await flush()
    const { id } = main.finds[0]
    take()
    expect(main.cancelled).toEqual([{ id }])
    expect(state().printing).toEqual({})
    await go()
    await flush()
    expect(main.prints).toEqual([])
    expect(state().notices).toEqual([])
  })
})

describe('cut-outs left on another computer', () => {
  it('have one line and one press over the files, which cuts them all again as one undo step', async () => {
    expect(bar()).toBeNull()
    openLeftBehind()
    expect(bar()!.words).toContain(CUT_NOT_HERE)
    // On the picture’s own panel as well.
    expect(words()).toContain(CUT_NOT_HERE)
    const go = hold()
    const { m } = bar()!
    fire(m, button(m, MAKE_THEM_AGAIN), 'onClick', { detail: 1 })
    await flush()
    expect(bar()!.words).toContain('Making them again… 3 left')
    await go()
    await vi.runAllTimersAsync()
    expect(main.finds.map((f) => f.for)).toEqual(['c', 'd', 'e'])
    expect(bar()).toBeNull()
    for (const id of ['c', 'd', 'e']) expect(shown(id).cutout, id).toEqual(standIn('aa').cutout)
    expect(now('d').crop).toEqual({ x: 0, y: 0, width: 675, height: 900 })
    // The three that stood whole have left the project with the change.
    expect(state().project.assets.map((a) => a.path).filter((path) => path.includes('uncut'))).toEqual([])
    expect(steps()).toBe(1)
    state().undo()
    expect(bar()).not.toBeNull()
  })

  it('say once what is missing to make them, and never change', async () => {
    openLeftBehind()
    main.found = whole('helper')
    const { m } = bar()!
    fire(m, button(m, MAKE_THEM_AGAIN), 'onClick', { detail: 1 })
    await flush()
    await vi.runAllTimersAsync()
    expect(notices()).toEqual([])
    expect(steps()).toBe(0)
    expect(bar()!.words).toContain('Cutting out ')
    // The AI helper is installed meanwhile: the press is back.
    useEditor.setState({ helperStatus: { state: 'ready', hello: { capabilities: [SIDECAR_METHODS.salient], degraded: {} } } as never })
    main.found = whole('finder')
    const next = bar()!
    fire(next.m, button(next.m, MAKE_THEM_AGAIN), 'onClick', { detail: 1 })
    await flush()
    await vi.runAllTimersAsync()
    const last = bar()!
    await flush()
    last.m.render()
    main.found = 'subject'
    fire(last.m, button(last.m, 'Get the subject finder · 109 MB'), 'onClick', { detail: 1 })
    await flush()
    await vi.runAllTimersAsync()
    expect(bar()).toBeNull()
    expect(steps()).toBe(1)
  })

  it('Stop leaves the rest whole', async () => {
    openLeftBehind()
    const go = hold()
    void state().makeCutOutsAgain()
    await flush()
    const { m } = bar()!
    fire(m, button(m, 'Stop'), 'onClick', { detail: 1 })
    expect(main.cancelled).toHaveLength(3)
    await go()
    expect([steps(), Object.keys(state().printing)]).toEqual([0, []])
    expect(bar()!.words).toContain(CUT_NOT_HERE)
  })

  it('are said once when the project opens, and not of a project that has all of its own', async () => {
    openLeftBehind()
    const left = state().project
    // Its Stop was pressed while they were made: that is another sentence.
    const unmade = { ...left, assets: left.assets.map((a) => (a.id === 'bb' ? { ...a, offline: true } : a)) }
    const said: string[] = []
    const routes = (project: Project): ReturnType<typeof makeProjectRoutes> =>
      makeProjectRoutes({
        current: () => ({ dirty: false, recording: false, projectId: null }),
        openProject: async () => ({ project, path: '/Users/x/edit.forge', decisions: [] }),
        recoverProject: async () => ({ project, path: null, decisions: [] }),
        load: () => undefined,
        rememberRecent: () => undefined,
        notify: (text: string) => said.push(text)
      } as unknown as Parameters<typeof makeProjectRoutes>[0])
    await routes(left).openFromFile()
    await routes(unmade).openFromFile()
    await routes(unmade).recover('/autosave/x.forge.json')
    expect(said).toEqual([CUTS_LEFT_BEHIND, PRINTS_LEFT, PRINTS_LEFT])
    open()
    await routes(state().project).openFromFile()
    expect(said).toHaveLength(3)
  })
})

describe('a print that was not made when its project opened', () => {
  /** On a clip, or in Upload alone. */
  const openNotMade = (on: 'clip' | 'upload'): void => {
    open(on === 'clip' ? [clip({ assetId: 'aa' })] : [clip()])
    useEditor.setState((s) => ({ project: { ...s.project, assets: [photo, standIn('aa', { offline: true, path: '/Users/x/prints/0123456789abcdef-1274.png' })] } }))
  }
  const menu = (id: string): string[] => {
    const m = mountTree(createElement(PoolMenu, { target: { assetId: id, x: 1, y: 1 }, why: null }))
    return m.all().filter((el) => el.type === 'button').map((el) => wordsOf(el))
  }

  it('is no file to look for in Upload: its tile says when it is made', () => {
    openNotMade('upload')
    const pool = mountTree(createElement(MediaPool))
    const said = pool.all().filter((el) => el.type === 'span').map((el) => wordsOf(el))
    expect(said).toContain(NOT_MADE)
    expect(said.join()).not.toMatch(/missing|Offline/)
    expect(menu('aa')).not.toContain('Relink…')
    expect(bar()).toBeNull()
    // With its photo missing as well, the photo is the file to find, and brings it.
    useEditor.setState((s) => ({ project: { ...s.project, assets: s.project.assets.map((a) => ({ ...a, offline: true })) } }))
    expect(menu('aa')).toContain('Relink…')
  })

  it.each<[string, () => void]>([
    ['Add to timeline', () => state().addAssetToTimeline('aa')],
    ['a drag onto a track', () => state().placePoolAsset('aa', 'v1', 200)]
  ])('is made when it is placed, by %s, in that same undo step', async (_how, place) => {
    openNotMade('upload')
    place()
    await flush()
    const [, placed] = state().project.clips
    expect(shown(placed.id)).toMatchObject({ cutout: standIn('aa').cutout })
    expect(shown(placed.id).offline).toBeUndefined()
    expect(state().project.assets.map((a) => a.id)).toEqual(['photo', placed.assetId])
    expect(steps()).toBe(1)
    state().undo()
    expect(state().project.clips.map((c) => c.id)).toEqual(['c'])
  })

  it('has the bar and the panel’s press on a clip, and is printed whole rather than not at all', async () => {
    openNotMade('clip')
    expect(bar()!.words).toContain(CUT_NOT_HERE)
    expect(words()).toContain(CUT_NOT_HERE)
    main.found = whole('finder')
    const { m } = bar()!
    fire(m, button(m, MAKE_THEM_AGAIN), 'onClick', { detail: 1 })
    await flush()
    expect(shown().cutout?.cut).toBe('whole')
    expect(shown().offline).toBeUndefined()
    expect(bar()).toBeNull()
    expect(state().printedWhole).toEqual({ c: 'finder' })
  })

  it('a photo that is found brings only the prints its clips show', async () => {
    open([clip({ assetId: 'aa' })])
    useEditor.setState((s) => ({ project: { ...s.project, assets: [{ ...photo, offline: true }, standIn('aa', { offline: true }), standIn('bb', { offline: true })] } }))
    const asked: Record<string, unknown>[][] = []
    Object.assign(window.forge, { relinkAssets: async (assets: Record<string, unknown>[]) => (asked.push(assets), {}) })
    await state().relinkMedia()
    expect(asked[0].map((a) => [a.id, a.cutout !== undefined])).toEqual([['photo', false], ['aa', true], ['bb', false]])
  })

  it('while a project makes its own, the window’s foot says which one it is at, with a Stop', () => {
    const foot = mountTree(createElement(Notices))
    const said = (): string[] => {
      foot.render()
      return foot.all().filter((el) => el.type === 'span').map((el) => wordsOf(el))
    }
    // A press’s own is said on its panel.
    main.say({ id: 'dots-1', stage: 'print', at: 1, of: 3 })
    expect(said()).toEqual([])
    main.say({ id: `${NO_PRESS}1`, stage: 'print', at: 3, of: 12 })
    expect(said()).toEqual([ofTheProjectLine({ at: 3, of: 12 })])
    fire(foot, button(foot, 'Stop'), 'onClick', { detail: 1 })
    expect(main.cancelled).toEqual([{ id: `${NO_PRESS}1` }])
    main.say({ id: `${NO_PRESS}1`, stage: 'print', at: 0, of: 0 })
    expect(said()).toEqual([])
  })
})

describe('a photo and its prints', () => {
  it.each<[string, () => Promise<void> | void]>([
    ['another colour', () => printed({ ink: '#0000ff' })],
    ['Photo', () => press('Photo')],
    ['Undo', () => state().undo()],
    ['Remove from project', () => {
      state().removeAsset('photo')
      state().confirmRemoveAsset()
    }]
  ])('a print that was copied is pasted as it was after %s, with its photo, in a project that exports, saves and opens', async (_what, change) => {
    await printed({ ink: '#c00000' })
    const copied = shown()
    state().copySelection()
    await change()
    expect(state().project.assets).not.toContain(copied)
    const before = steps()
    state().setPlayhead(200)
    await state().pasteClipboard()
    expect(steps()).toBe(before + 1)
    const pasted = state().selectedClipIds[0]
    expect(shown(pasted)).toBe(copied)
    expect(state().project.assets.filter((a) => a.id === 'photo')).toEqual([photo])
    expect(() => buildRenderPlan({ project: state().project, outputPath: '/x/o.mp4' })).not.toThrow()
    expect(deserializeProject(JSON.parse(JSON.stringify(serializeProject(state().project, { appVersion: '0' })))).project.clips.map((c) => c.id)).toContain(pasted)
    // And it is a print like any other: its photo is one press away.
    await state().setPrintedDots(pasted, null)
    expect(now(pasted).assetId).toBe('photo')
  })

  it('missing together, they are one file to find, and one that is found', async () => {
    open([clip({ assetId: 'aa' })])
    useEditor.setState((s) => ({ project: { ...s.project, assets: [{ ...photo, offline: true }, standIn('aa', { offline: true, path: '/Users/x/prints/0123456789abcdef-1274.png' })] } }))
    const pool = mountTree(createElement(MediaPool))
    expect(pool.all().filter((el) => el.type === 'span').map((el) => wordsOf(el))).toContain('1 file missing')
    const asked: unknown[][] = []
    Object.assign(window.forge, {
      relinkAssets: async (...args: unknown[]) => {
        asked.push(args)
        return { photo: '/Volumes/b/a.jpg', aa: '/Users/x/prints/new.png' }
      }
    })
    await state().relinkMedia()
    expect(asked[0][2]).toBe(1080)
    expect((asked[0][0] as Record<string, unknown>[]).map((a) => [a.id, a.width, (a.cutout as { of: string } | undefined)?.of])).toEqual([['photo', undefined, undefined], ['aa', 1350, 'photo']])
    expect(notices()).toEqual(['Relinked 1 file'])
    expect(state().project.assets.map((a) => [a.path, a.offline])).toEqual([['/Volumes/b/a.jpg', undefined], ['/Users/x/prints/new.png', undefined]])
  })

  it('a new shape for the video keeps a print whole, and one that is cropped fills it as its photo would', async () => {
    await printed()
    state().setAspect('16:9')
    expect(now().crop).toBeUndefined()
    useEditor.setState((s) => ({ project: { ...s.project, clips: s.project.clips.map((c) => ({ ...c, crop: { x: 0, y: 0, width: 1350, height: 760 } })) } }))
    state().setAspect('9:16')
    const { width, height } = now().crop!
    expect(width / height).toBeCloseTo(9 / 16, 2)
  })
})
