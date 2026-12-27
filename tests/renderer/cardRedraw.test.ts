import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { emptyProject, type CardGradient, type CardShape, type Clip, type MediaAsset } from '@shared/timeline'
import { GRAPHIC_TRIM_REBAKE_MS, inOneStep, useEditor } from '../../src/renderer/src/store'
import { caughtError } from '@shared/errorText'
import { cardShape, shapeSize } from '@shared/render/cardShape'

/*
 * The colour card and the title's lines (docs/POLISH.md Round 3, items 11
 * and 12, and the undo/redo half of item 2), through the real store with a
 * fake bridge whose renders the test ends by hand, and a file per clip as
 * main writes it (titles.ts: one file per clip, overwritten in place).
 *
 * Before: setSolid and setTitleText rendered first and wrote the spec only
 * when the render came back, so the control snapped back under the pointer
 * (a title lost letters), every step was an undo step, renders finishing out
 * of order left an older picture under a newer version, and a paste of a
 * colour card took two undos.
 */

interface Render {
  clipId: string
  what: string
  width: number
  done: (path?: string) => void
  fail: (err: Error) => void
}

let renders: Render[]
/** Every render asked for in a test, kept to end the ones it left out (each clip's draws wait on the one before). */
const asked: Render[] = []
let inFlight: Map<string, number>
let worstOverlap: number
/** What main's one file per clip holds now: the last render that FINISHED. */
let files: Map<string, string>

function render(clipId: string, what: string, width: number): Promise<string> {
  inFlight.set(clipId, (inFlight.get(clipId) ?? 0) + 1)
  worstOverlap = Math.max(worstOverlap, inFlight.get(clipId)!)
  return new Promise<string>((resolve, reject) => {
    const settle = (): void => {
      inFlight.set(clipId, inFlight.get(clipId)! - 1)
    }
    const r: Render = {
      clipId,
      what,
      width,
      done: (path = `/drawn/${clipId}.png`) => {
        settle()
        files.set(clipId, what)
        resolve(path)
      },
      fail: (err) => {
        settle()
        reject(err)
      }
    }
    renders.push(r)
    asked.push(r)
  })
}

const drawnAsset = (id: string): MediaAsset => ({
  id, path: `/drawn/${id}.png`, name: id, kind: 'image', durationFrames: 90, width: 1920, height: 1080, fps: null, hasVideo: true, hasAudio: false, size: 0
})

const base = (id: string, assetId: string, start: number): Clip => ({
  id, assetId, trackId: 'v1', start, duration: 90, inPoint: 0, volume: 1,
  transform: { x: 0, y: 0, scale: 1, rotation: 0, opacity: 1 },
  color: { brightness: 0, contrast: 1, saturation: 1 }
})

const state = useEditor.getState
const clipNow = (id: string): Clip => state().project.clips.find((c) => c.id === id)!
/** How a render's `what` says a gradient. */
const mixed = (g: CardGradient | undefined): string =>
  ` to ${g?.to} by ${g?.via} at ${g?.angle}${g?.round ? ` round ${g.round.x} ${g.round.y} ${g.round.size} ${g.round.centre}` : ''}`
/** Lets the store's waits and the rest timer run. */
const rest = async (): Promise<void> => {
  await vi.advanceTimersByTimeAsync(GRAPHIC_TRIM_REBAKE_MS + 10)
}
const settle = async (): Promise<void> => {
  for (let i = 0; i < 10; i++) await Promise.resolve()
}
const pending = (): Render[] => renders.filter((r) => inFlight.get(r.clipId)! > 0 && !doneSet.has(r))
const doneSet = new Set<Render>()
function finish(r: Render): void {
  doneSet.add(r)
  r.done()
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
  renders = []
  inFlight = new Map()
  worstOverlap = 0
  files = new Map()
  doneSet.clear()
  vi.stubGlobal('window', {
    forge: {
      // A gradient is named only where there is one: a flat card that was sent one would read otherwise below.
      renderSolid: (o: { clipId: string; color: string; opacity: number; width: number; gradient?: CardGradient; shape?: CardShape }) =>
        render(o.clipId, `${o.color}@${o.opacity}${'gradient' in o ? mixed(o.gradient) : ''}${'shape' in o ? ` cut ${Object.values(o.shape ?? {})}` : ''}`, o.width),
      renderTitle: (o: { clipId: string; texts: string[]; width: number }) => render(o.clipId, o.texts.join('|'), o.width),
      placeAsset: async (file: string) => ({ ...drawnAsset(`asset-${file.split('/').pop()!.replace('.png', '')}`), path: file })
    }
  })
  useEditor.setState({
    project: {
      ...emptyProject(),
      assets: [drawnAsset('solid-asset'), drawnAsset('title-asset')],
      clips: [
        { ...base('s', 'solid-asset', 0), solid: { color: '#000000', opacity: 1, version: 1 } },
        { ...base('ti', 'title-asset', 90), title: { template: 'lower-third', texts: ['', ''], version: 1 } }
      ]
    },
    selectedClipId: 's',
    selectedClipIds: ['s'],
    past: [],
    future: [],
    dirty: false,
    notices: []
  })
})

afterEach(async () => {
  for (const r of asked.splice(0)) if (!doneSet.has(r)) finish(r)
  await settle()
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

describe('the colour card (setSolid)', () => {
  it('the value is in the store before any render ends, and a drag of it is one step', async () => {
    const drag = {}
    for (const color of ['#111111', '#222222', '#333333']) {
      inOneStep(drag, () => state().setSolid('s', { color }))
      expect(clipNow('s').solid?.color, 'in the store at once').toBe(color)
      // Each move is its own event: the page's waits run between them.
      await settle()
    }
    expect(renders, 'nothing drawn while the control moves').toHaveLength(0)
    expect(state().past).toHaveLength(1)
    // The version names the bytes on disk: untouched until a picture lands.
    expect(clipNow('s').solid?.version).toBe(1)
  })

  it('changes made while a render runs: the LAST colour is drawn and landed, one draw at a time, never an older one over it', async () => {
    state().setSolid('s', { color: '#ff0000' })
    await rest()
    expect(renders.map((r) => r.what)).toEqual(['#ff0000@1'])
    // Two more changes while the red render is still out.
    state().setSolid('s', { color: '#00ff00' })
    await rest()
    state().setSolid('s', { color: '#0000ff' })
    await rest()
    expect(renders, 'the next draw waits for the one in flight').toHaveLength(1)
    finish(renders[0])
    await settle()
    // The red picture does not land over the newer spec.
    expect(clipNow('s').solid?.color).toBe('#0000ff')
    expect(clipNow('s').solid?.version).toBe(1)
    for (let i = 0; i < 5 && pending().length > 0; i++) {
      finish(pending()[0])
      await settle()
    }
    expect(worstOverlap, 'never two renders of one card at once').toBe(1)
    expect(renders.at(-1)?.what).toBe('#0000ff@1')
    expect(files.get('s'), 'the file holds the last colour').toBe('#0000ff@1')
    expect(clipNow('s').solid?.color).toBe('#0000ff')
    expect(clipNow('s').solid!.version).toBeGreaterThan(1)
  })

  it('the landing adds no undo step and keeps Redo', async () => {
    state().setSolid('s', { opacity: 0.5 })
    await rest()
    finish(renders[0])
    await settle()
    expect(state().past).toHaveLength(1)
    state().undo()
    expect(clipNow('s').solid?.opacity).toBe(1)
    expect(state().future).toHaveLength(1)
    // The undo draws the restored picture again (the file holds the 50% one): it lands, and Redo is still there.
    await settle()
    expect(renders.at(-1)?.what).toBe('#000000@1')
    finish(renders.at(-1)!)
    await settle()
    expect(files.get('s')).toBe('#000000@1')
    expect(state().future).toHaveLength(1)
    expect(state().past).toHaveLength(0)
    state().redo()
    expect(clipNow('s').solid?.opacity).toBe(0.5)
  })

  it('a patch that changes nothing writes nothing and draws nothing', async () => {
    state().setSolid('s', { color: '#000000' })
    state().setSolid('s', { color: '#000000', opacity: 1 })
    state().setSolid('s', {})
    await rest()
    expect(state().past).toHaveLength(0)
    expect(state().dirty).toBe(false)
    expect(renders).toHaveLength(0)
  })

  it('a render that fails is said on screen, through caughtError', async () => {
    state().setSolid('s', { color: '#ff0000' })
    await rest()
    const failure = new Error("Error invoking remote method 'titles:solid': Error: disk full")
    doneSet.add(renders[0])
    renders[0].fail(failure)
    await settle()
    expect(state().notices.map((n) => n.text)).toEqual([caughtError(failure)])
  })

  it('a pasted colour card is one undo step, and the copy is drawn under its own id', async () => {
    state().select('s')
    const done = state().duplicateSelection()
    await settle()
    const copy = state().project.clips.find((c) => c.solid && c.id !== 's')!
    expect(renders.map((r) => r.clipId)).toEqual([copy.id])
    finish(renders[0])
    await done
    expect(state().past).toHaveLength(1)
    expect(clipNow(copy.id).solid!.version).toBeGreaterThan(1)
    expect(state().project.assets.find((a) => a.id === copy.assetId)?.path).toBe(`/drawn/${copy.id}.png`)
    state().undo()
    expect(state().project.clips.some((c) => c.id === copy.id)).toBe(false)
  })
})

describe('a colour card cut to a shape', () => {
  const STAR: CardShape = { kind: 'burst', points: 20, deep: 0.82 }
  const star = (): void =>
    useEditor.setState((s) => ({ project: { ...s.project, clips: s.project.clips.map((c) => (c.id === 's' ? { ...c, solid: { ...c.solid!, shape: STAR } } : c)) } }))

  it('the same shape, or the same mix on it, as another object writes nothing; every number of it is a change', async () => {
    star()
    const before = state().project
    state().setSolid('s', { shape: { ...STAR } })
    state().setSolid('s', { gradient: undefined })
    expect(state().project).toBe(before)
    for (const shape of [{ ...STAR, points: 12 }, { ...STAR, points: 12, deep: 0.7 }, { kind: 'circle' }] as CardShape[]) {
      const steps = state().past.length
      state().setSolid('s', { shape })
      expect(clipNow('s').solid?.shape).toEqual(shape)
      expect(state().past, JSON.stringify(shape)).toHaveLength(steps + 1)
    }
    await rest()
    expect(renders.map((r) => r.what)).toEqual(['#000000@1 cut circle'])
  })

  it('keeps its shape through another colour, and is drawn with it', async () => {
    star()
    state().setSolid('s', { color: '#e5281e', gradient: { to: '#ffb35c', angle: 90 } })
    await rest()
    expect(renders.map((r) => r.what)).toEqual([`#e5281e@1${mixed({ to: '#ffb35c', angle: 90 })} cut burst,20,0.82`])
    finish(renders[0])
    await settle()
    expect(clipNow('s').solid?.shape).toEqual(STAR)
  })

  it('without one, or given what is none, it is saved as a card that never had one', () => {
    star()
    state().setSolid('s', { shape: undefined })
    expect(clipNow('s').solid).toStrictEqual({ color: '#000000', opacity: 1, version: 1 })
    star()
    state().setSolid('s', { shape: { kind: 'heart' } as never })
    expect(clipNow('s').solid).toStrictEqual({ color: '#000000', opacity: 1, version: 1 })
  })

  it('a shape only a newer build knows stays on the card through another colour, and goes for one of ours', () => {
    const heart = { kind: 'heart', beats: 2 } as never
    useEditor.setState((s) => ({ project: { ...s.project, clips: s.project.clips.map((c) => (c.id === 's' ? { ...c, solid: { ...c.solid!, shape: heart } } : c)) } }))
    state().setSolid('s', { color: '#e5281e' })
    expect(clipNow('s').solid).toStrictEqual({ color: '#e5281e', opacity: 1, version: 1, shape: heart })
    // It is drawn as the whole card, so Card is what it is already.
    const now = state().project
    state().setCardShape('s', null)
    expect(state().project).toBe(now)
    state().setCardShape('s', 'circle')
    expect(clipNow('s').solid!.shape).toEqual({ kind: 'circle' })
  })

  it('a change of the video’s shape draws it again at the new size, as the same shape', async () => {
    star()
    useEditor.setState((s) => ({ project: { ...s.project, settings: { ...s.project.settings, width: 1920, height: 1080 } } }))
    state().setAspect('9:16')
    for (let i = 0; i < 5 && !renders.some((r) => r.clipId === 's'); i++) await settle()
    expect(renders.filter((r) => r.clipId === 's').map((r) => [r.what, r.width])).toEqual([['#000000@1 cut burst,20,0.82', 1080]])
  })
})

describe('the row of shapes (setCardShape)', () => {
  /** The card at a place on a tall video, its history empty. */
  const at = (transform: Partial<Clip['transform']> = {}, solid: Partial<NonNullable<Clip['solid']>> = {}, id = `s-${Math.random()}`): string => {
    useEditor.setState((s) => ({
      project: {
        ...s.project,
        settings: { ...s.project.settings, width: 1080, height: 1920 },
        clips: [{ ...base(id, 'solid-asset', 0), transform: { ...base(id, '', 0).transform, ...transform }, solid: { color: '#e5281e', opacity: 1, version: 1, ...solid } }]
      },
      past: [],
      future: []
    }))
    return id
  }
  /** How large the shape on the clip is, in pixels of the picture. */
  const size = (id: string): [number, number] => {
    const { transform, solid } = clipNow(id)
    const { width, height } = shapeSize(cardShape(solid!.shape)!, state().project.settings, transform.scale)
    return [Math.round(width), Math.round(height)]
  }
  const BLOCK = { x: 0.1, y: 0.3, scale: 1, scaleY: 0.4, rotation: 6, fit: 'cover' } as const

  it('each shape is the largest the card holds, round and not stretched, in one step, and is drawn at once', async () => {
    const wants = { circle: [1080, 1080], round: [1080, 360], burst: [1080, 1080], brush: [1080, 200], fade: [1080, 1920] } as const
    for (const kind of Object.keys(wants) as (keyof typeof wants)[]) {
      const id = at()
      renders.length = 0
      state().setCardShape(id, kind)
      const { transform, solid } = clipNow(id)
      expect(size(id), kind).toEqual(wants[kind])
      expect(solid!.shape!.kind).toBe(kind)
      expect(transform, kind).toStrictEqual({ x: 0, y: 0, scale: expect.closeTo(1, 6), rotation: 0, opacity: 1, fit: 'contain' })
      expect(state().past, kind).toHaveLength(1)
      await settle()
      expect(renders.map((r) => [r.clipId, r.what.startsWith(`#e5281e@1 cut ${kind}`)]), kind).toEqual([[id, true]])
    }
  })

  it('a block two fifths of the frame high becomes a circle inside it, at its middle, and the block again where it was', async () => {
    const id = at({ ...BLOCK, opacity: 0.5 })
    state().setCardShape(id, 'circle')
    expect(size(id)).toEqual([768, 768])
    expect(clipNow(id).transform).toStrictEqual({ x: 0.1, y: 0.3, scale: expect.closeTo(768 / 1080, 6), rotation: 6, opacity: 0.5, fit: 'contain' })
    state().setCardShape(id, 'fade')
    expect(size(id)).toEqual([1080, 768])
    state().setTransform(id, { x: -0.5, opacity: 0.7 })
    state().setCardShape(id, null)
    expect(clipNow(id).transform).toStrictEqual({ ...BLOCK, opacity: 0.7 })
    expect(clipNow(id).solid).toStrictEqual({ color: '#e5281e', opacity: 1, version: 1 })
    expect(state().past).toHaveLength(4)
  })

  it('one that is not filled stands inside its box, and the shape inside it there', () => {
    const id = at({ scale: 1, scaleY: 0.4 })
    state().setCardShape(id, 'circle')
    // The card is 432 by 768 there.
    expect(size(id)).toEqual([432, 432])
  })

  it('a look at all six keeps the size the card gave the first one, and does not shrink it from press to press', () => {
    const id = at(BLOCK)
    for (const kind of ['circle', 'round', 'burst', 'brush', 'fade', 'circle'] as const) state().setCardShape(id, kind)
    expect(size(id)).toEqual([768, 768])
  })

  it('one made smaller since keeps its length through the next shapes, wherever it stands, and the card is still kept', () => {
    const id = at()
    state().setCardShape(id, 'circle')
    state().setTransform(id, { scale: 0.3, x: 0.5 })
    for (const [kind, want] of [['round', [324, 108]], ['burst', [324, 324]], ['brush', [324, 60]], ['circle', [324, 324]], ['fade', [324, 324]]] as const) {
      state().setCardShape(id, kind)
      expect(size(id), kind).toEqual(want)
      expect(clipNow(id).transform.x).toBe(0.5)
    }
    state().setCardShape(id, null)
    expect(clipNow(id).transform).toStrictEqual({ x: 0, y: 0, scale: 1, rotation: 0, opacity: 1 })
  })

  it('a shape of an opened project, whose card nobody has seen, is as long in the next one and fills the frame as a card', () => {
    const id = at({ x: 0.2, y: -0.4, scale: 1.3, rotation: -8, fit: 'contain' }, { shape: { kind: 'burst', points: 14, deep: 0.7 } })
    state().setCardShape(id, 'round')
    expect(size(id)).toEqual([1404, 468])
    expect(clipNow(id).solid!.shape).toEqual({ kind: 'round', ratio: 3, radius: 0.5 })
    state().setCardShape(id, null)
    expect(clipNow(id).transform).toStrictEqual({ x: 0, y: 0, scale: 1, rotation: 0, opacity: 1 })
  })

  it('the one it is already is nothing: a poster’s own stroke keeps its numbers, and a card its place', async () => {
    const stroke = at({ scale: 1.62 }, { shape: { kind: 'brush', ratio: 6.1, seed: 11 } })
    const was = state().project
    state().setCardShape(stroke, 'brush')
    expect(state().project).toBe(was)
    const card = at(BLOCK)
    const now = state().project
    state().setCardShape(card, null)
    expect(state().project).toBe(now)
    state().setCardShape('nobody', 'circle')
    expect(state().project).toBe(now)
    await settle()
    expect(renders).toHaveLength(0)
  })

  it('an undo is the card again, drawn, and the redo the shape', async () => {
    const id = at(BLOCK, { gradient: { to: '#ffb35c', angle: 90 } })
    state().setCardShape(id, 'burst')
    await settle()
    finish(renders.at(-1)!)
    await settle()
    const star = clipNow(id)
    expect(star.solid!.gradient).toEqual({ to: '#ffb35c', angle: 90 })
    state().undo()
    expect(clipNow(id).transform).toEqual({ ...BLOCK, opacity: 1 })
    await settle()
    expect(renders.at(-1)!.what).not.toContain('cut')
    finish(renders.at(-1)!)
    await settle()
    state().redo()
    expect(clipNow(id).transform).toEqual(star.transform)
    await settle()
    expect(renders.at(-1)!.what).toContain('cut burst,20,0.82')
  })

  it('a shape pressed again after an undo is the size it was the first time, whatever was pressed between', () => {
    const id = at(BLOCK)
    const press = (kind: CardShape['kind']): [number, number] => {
      state().setCardShape(id, kind)
      return size(id)
    }
    expect([press('circle'), press('round')]).toEqual([[768, 768], [1080, 360]])
    state().undo()
    expect(size(id)).toEqual([768, 768])
    expect(press('round')).toEqual([1080, 360])
    state().undo()
    expect(press('fade')).toEqual([1080, 768])
    state().undo()
    state().undo()
    // From the block itself, and a redo of it.
    expect([press('round'), press('circle')]).toEqual([[1080, 360], [768, 768]])
    state().undo()
    state().redo()
    expect(press('fade')).toEqual([1080, 768])
  })

  it('Card puts back the card this shape was cut from, not the one of a later cut that was undone', () => {
    const id = at({ ...BLOCK, x: -0.5 })
    state().setCardShape(id, 'circle')
    state().setCardShape(id, null)
    state().setTransform(id, { x: 0.5 })
    state().setCardShape(id, 'burst')
    for (let i = 0; i < 3; i++) state().undo()
    expect([clipNow(id).solid!.shape!.kind, clipNow(id).transform.x]).toEqual(['circle', -0.5])
    state().setCardShape(id, null)
    expect(clipNow(id).transform).toStrictEqual({ ...BLOCK, x: -0.5, opacity: 1 })
  })

  it('of two cards cut to the same shape, each goes back to its own place', () => {
    const one = at(BLOCK)
    const two = `${one}-two`
    useEditor.setState((s) => ({ project: { ...s.project, clips: [...s.project.clips, { ...s.project.clips[0], id: two, trackId: 'v2', transform: { ...s.project.clips[0].transform, y: -0.6, scaleY: 0.2 } }] } }))
    state().setCardShape(one, 'circle')
    state().setCardShape(two, 'circle')
    state().setCardShape(one, null)
    state().setCardShape(two, null)
    expect([one, two].map((id) => clipNow(id).transform)).toStrictEqual([{ ...BLOCK, opacity: 1 }, { ...BLOCK, opacity: 1, y: -0.6, scaleY: 0.2 }])
  })

  it('both halves of a split one know the card they were cut from, and so does one given another colour', () => {
    const id = at(BLOCK)
    state().setCardShape(id, 'circle')
    state().setSolid(id, { color: '#2a5bd7' })
    useEditor.setState({ playhead: 40, selectedClipId: id, selectedClipIds: [id] })
    state().splitAtPlayhead()
    const halves = state().project.clips.map((c) => c.id)
    expect(halves).toHaveLength(2)
    for (const half of halves) {
      state().setCardShape(half, null)
      expect(clipNow(half).transform).toStrictEqual({ ...BLOCK, opacity: 1 })
    }
  })

  it('dots of a turned video know theirs too', () => {
    const id = at(BLOCK)
    state().setCardShape(id, 'fade')
    state().setAspect('16:9')
    // Two fifths of the new frame, and the circle inside that.
    expect(size(id)).toEqual([1920, 432])
    state().setCardShape(id, 'circle')
    expect(size(id)).toEqual([432, 432])
    state().undo()
    state().setCardShape(id, null)
    expect(clipNow(id).transform).toStrictEqual({ ...BLOCK, opacity: 1 })
    // Pulled smaller first, half as wide as the frame is: the next shape is as long as they are.
    state().setCardShape(id, 'fade')
    state().setTransform(id, { scaleY: 0.5 })
    state().setAspect('9:16')
    expect(size(id)).toEqual([540, 384])
    state().setCardShape(id, 'circle')
    expect(size(id)).toEqual([540, 540])
  })

  it('dots that fill the frame fill it when the video turns', () => {
    const id = at()
    state().setCardShape(id, 'fade')
    state().setAspect('16:9')
    expect(size(id)).toEqual([1920, 1080])
    state().setAspect('1:1')
    expect(size(id)).toEqual([1080, 1080])
  })
})

describe('a mixed colour card (UI round 1, build 2)', () => {
  const DUSK: CardGradient = { via: '#d6457a', to: '#ffb35c', angle: 90 }
  const last = async (): Promise<void> => {
    finish(renders.at(-1)!)
    await settle()
  }
  /** The card as it is saved, dusk already: its picture landed, the history and the renders empty. */
  function dusk(): void {
    useEditor.setState((s) => ({
      project: { ...s.project, clips: s.project.clips.map((c) => (c.id === 's' ? { ...c, solid: { ...c.solid!, gradient: DUSK } } : c)) }
    }))
  }
  const DUSK_DRAWN = `#000000@1${mixed(DUSK)}`

  it('a second colour is in the store at once, drawn once at rest with it, and still there when the picture lands', async () => {
    const drag = {}
    for (const to of ['#111111', '#222222', '#333333']) {
      inOneStep(drag, () => state().setSolid('s', { gradient: { to, angle: 45 } }))
      expect(clipNow('s').solid?.gradient).toEqual({ to, angle: 45 })
      await settle()
    }
    expect(state().past).toHaveLength(1)
    expect(renders).toHaveLength(0)
    await rest()
    expect(renders.map((r) => r.what)).toEqual([`#000000@1${mixed({ to: '#333333', angle: 45 })}`])
    await last()
    const { version, ...look } = clipNow('s').solid!
    expect(look).toEqual({ color: '#000000', opacity: 1, gradient: { to: '#333333', angle: 45 } })
    expect(version).toBeGreaterThan(1)
    expect(state().past).toHaveLength(1)
  })

  it('the same mix again, as another object, writes nothing: no step and no drawing', async () => {
    dusk()
    const before = state().project
    state().setSolid('s', { gradient: { to: '#ffb35c', angle: 90, via: '#d6457a' } })
    state().setSolid('s', { color: '#000000', gradient: { ...DUSK } })
    await rest()
    expect(state().project).toBe(before)
    expect(state().past).toHaveLength(0)
    expect(renders).toHaveLength(0)
    // And each part of it is a change, alone.
    for (const gradient of [{ ...DUSK, to: '#ffb35d' }, { ...DUSK, via: '#d6457b' }, { ...DUSK, angle: 0 }, { to: DUSK.to, angle: DUSK.angle }]) {
      const steps = state().past.length
      state().setSolid('s', { gradient })
      expect(clipNow('s').solid?.gradient, JSON.stringify(gradient)).toEqual(gradient)
      expect(state().past, JSON.stringify(gradient)).toHaveLength(steps + 1)
    }
  })

  it('a glow moved, resized or turned inside out is a change each, drawn once at rest; the same one again is none', async () => {
    dusk()
    const round = { x: 0.5, y: 0.5, size: 0.8, centre: 'to' } as const
    state().setSolid('s', { gradient: { ...DUSK, round } })
    expect(state().past).toHaveLength(1)
    state().setSolid('s', { gradient: { ...DUSK, round: { ...round } } })
    expect(state().past).toHaveLength(1)
    for (const more of [{ x: 0.4 }, { y: 0.4 }, { size: 0.7 }, { centre: 'from' as const }]) {
      const steps = state().past.length
      state().setSolid('s', { gradient: { ...DUSK, round: { ...round, ...more } } })
      expect(clipNow('s').solid?.gradient?.round, JSON.stringify(more)).toEqual({ ...round, ...more })
      expect(state().past, JSON.stringify(more)).toHaveLength(steps + 1)
    }
    await rest()
    expect(renders.map((r) => r.what)).toEqual([`#000000@1${mixed({ ...DUSK, round: { ...round, centre: 'from' } })}`])
    await last()
    expect(clipNow('s').solid?.gradient?.round).toEqual({ ...round, centre: 'from' })
  })

  it('another first colour or opacity keeps the mix, and is drawn with it', async () => {
    dusk()
    state().setSolid('s', { color: '#3b1d6e' })
    state().setSolid('s', { opacity: 0.5 })
    await rest()
    expect(renders.map((r) => r.what)).toEqual([`#3b1d6e@0.5${mixed(DUSK)}`])
    expect(clipNow('s').solid?.gradient).toEqual(DUSK)
  })

  it('turned back to one colour, or given what is no gradient, it is saved as a card that never had two', async () => {
    dusk()
    state().setSolid('s', { gradient: undefined })
    expect(clipNow('s').solid).toStrictEqual({ color: '#000000', opacity: 1, version: 1 })
    expect(state().past).toHaveLength(1)
    await rest()
    expect(renders.map((r) => r.what)).toEqual(['#000000@1'])
    // Flat already: nothing to do.
    state().setSolid('s', { gradient: undefined })
    expect(state().past).toHaveLength(1)
    dusk()
    state().setSolid('s', { gradient: { to: 'url(#x)', angle: 0 } })
    expect(clipNow('s').solid).toStrictEqual({ color: '#000000', opacity: 1, version: 1 })
  })

  it('an undo draws the flat card again, and the redo the mix', async () => {
    state().setSolid('s', { gradient: DUSK })
    await rest()
    await last()
    state().undo()
    expect(clipNow('s').solid).toStrictEqual({ color: '#000000', opacity: 1, version: 1 })
    await settle()
    expect(renders.at(-1)!.what).toBe('#000000@1')
    await last()
    state().redo()
    expect(clipNow('s').solid?.gradient).toEqual(DUSK)
    await settle()
    expect(renders.at(-1)!.what).toBe(DUSK_DRAWN)
    await last()
    expect(files.get('s')).toBe(DUSK_DRAWN)
    expect(clipNow('s').solid?.gradient).toEqual(DUSK)
  })

  it('a pasted one and the right half of a split one are mixed, and drawn mixed under their own ids', async () => {
    dusk()
    state().select('s')
    const pasted = state().duplicateSelection()
    await settle()
    const copy = state().project.clips.find((c) => c.solid && c.id !== 's')!
    expect(renders.map((r) => [r.clipId, r.what])).toEqual([[copy.id, DUSK_DRAWN]])
    await last()
    await pasted
    expect(clipNow(copy.id).solid?.gradient).toEqual(DUSK)

    renders.length = 0
    state().splitAt(30, 's')
    await settle()
    const right = state().project.clips.find((c) => c.solid && c.id !== 's' && c.id !== copy.id)!
    expect(renders.map((r) => [r.clipId, r.what])).toEqual([[right.id, DUSK_DRAWN]])
    await last()
    expect(clipNow(right.id).solid?.gradient).toEqual(DUSK)
    expect(clipNow('s').solid?.gradient).toEqual(DUSK)
  })

  it('a change of shape draws it again, mixed, at the new size', async () => {
    dusk()
    // The card's picture is 1920x1080, so the project starts there and turns tall.
    useEditor.setState((s) => ({ project: { ...s.project, settings: { ...s.project.settings, width: 1920, height: 1080 } } }))
    state().setAspect('9:16')
    const { width, height } = state().project.settings
    expect([width, height]).toEqual([1080, 1920])
    for (let i = 0; i < 5 && !renders.some((r) => r.clipId === 's'); i++) await settle()
    expect(renders.filter((r) => r.clipId === 's').map((r) => [r.what, r.width])).toEqual([[DUSK_DRAWN, width]])
    finish(renders.find((r) => r.clipId === 's')!)
    await settle()
    expect(clipNow('s').solid?.gradient).toEqual(DUSK)
    expect(state().project.assets.find((a) => a.id === 'solid-asset')).toMatchObject({ width, height })
  })
})

describe('after an undo or a redo', () => {
  it('only the colour cards and titles whose spec changed are drawn again', async () => {
    state().setSolid('s', { color: '#ff0000' })
    await rest()
    finish(renders[0])
    await settle()
    // An unrelated edit, then its undo: no card's spec or the canvas moved, nothing is drawn.
    state().setClipVolume('s', 0.5)
    renders.length = 0
    state().undo()
    state().redo()
    await settle()
    expect(renders).toEqual([])
    // Undo the colour itself: the card is drawn again from the restored spec; the title is not.
    state().undo()
    state().undo()
    await settle()
    expect(renders.map((r) => [r.clipId, r.what])).toEqual([['s', '#000000@1']])
    // And a redo draws the redone picture again: the file holds the undone one.
    finish(renders[0])
    await settle()
    renders.length = 0
    state().redo()
    await settle()
    expect(renders.map((r) => [r.clipId, r.what])).toEqual([['s', '#ff0000@1']])
  })

  it('a card that comes back (a delete undone, a paste redone) is drawn again, from its own spec under its own id', async () => {
    // A paste undone BEFORE the copy’s own picture landed: the copy’s asset still points at the source’s file.
    state().select('s')
    const pasted = state().duplicateSelection()
    await settle()
    const copy = state().project.clips.find((c) => c.solid && c.id !== 's')!
    expect(renders.map((r) => r.clipId)).toEqual([copy.id])
    state().undo()
    finish(renders[0])
    await pasted
    await settle()
    renders.length = 0
    state().redo()
    await settle()
    expect(renders.map((r) => [r.clipId, r.what])).toEqual([[copy.id, '#000000@1']])
    finish(renders[0])
    await settle()
    expect(state().project.assets.find((a) => a.id === copy.assetId)?.path).toBe(`/drawn/${copy.id}.png`)
    expect(state().future).toEqual([])
    // A delete undone: the card is back, and drawn again.
    renders.length = 0
    state().select('ti')
    state().deleteSelection()
    expect(state().project.clips.some((c) => c.id === 'ti')).toBe(false)
    state().undo()
    await settle()
    expect(renders.map((r) => r.clipId)).toEqual(['ti'])
  })

  it('a card whose file gave it no version is a new picture at each redraw, not the first one for ever', async () => {
    useEditor.setState((s) => ({ project: { ...s.project, clips: s.project.clips.map((c) => (c.solid ? { ...c, solid: { ...c.solid, version: undefined as unknown as number } } : c)) } }))
    const id = state().project.clips.find((c) => c.solid)!.id
    const seen: (number | undefined)[] = []
    for (const kind of ['burst', 'brush', 'circle'] as const) {
      state().setCardShape(id, kind)
      await settle()
      finish(renders.at(-1)!)
      await settle()
      seen.push(clipNow(id).solid?.version)
    }
    expect(seen.every(Number.isFinite), String(seen)).toBe(true)
    expect(new Set(seen).size).toBe(3)
  })
})

describe('a title’s lines (setTitleText)', () => {
  it('the words are in the store at once, a run of typing in one line is one step, and the redraw uses the latest words', async () => {
    for (const typed of ['H', 'He', 'Hel', 'Hell', 'Hello']) {
      state().setTitleText('ti', 0, typed)
      expect(clipNow('ti').title?.texts[0], 'in the store at once').toBe(typed)
      // Each key is its own event: the page's waits run between them.
      await settle()
    }
    expect(state().past).toHaveLength(1)
    expect(renders).toHaveLength(0)
    await rest()
    expect(renders.map((r) => r.what)).toEqual(['Hello|'])
    finish(renders[0])
    await settle()
    expect(clipNow('ti').title?.texts).toEqual(['Hello', ''])
    expect(clipNow('ti').title!.version).toBeGreaterThan(1)
    expect(state().past).toHaveLength(1)
    state().undo()
    expect(clipNow('ti').title?.texts).toEqual(['', ''])
  })

  it('typing in another line starts another step, and neither line writes the other back', async () => {
    state().setTitleText('ti', 0, 'A')
    state().setTitleText('ti', 0, 'AB')
    state().setTitleText('ti', 1, 'x')
    state().setTitleText('ti', 1, 'xy')
    expect(clipNow('ti').title?.texts).toEqual(['AB', 'xy'])
    expect(state().past).toHaveLength(2)
    state().undo()
    expect(clipNow('ti').title?.texts).toEqual(['AB', ''])
  })

  it('a pause longer than the burst ends the step', async () => {
    state().setTitleText('ti', 0, 'A')
    await vi.advanceTimersByTimeAsync(400)
    state().setTitleText('ti', 0, 'AB')
    expect(state().past).toHaveLength(2)
  })
})
