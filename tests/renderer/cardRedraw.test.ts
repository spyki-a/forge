import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { emptyProject, type Clip, type MediaAsset } from '@shared/timeline'
import { GRAPHIC_TRIM_REBAKE_MS, inOneStep, useEditor } from '../../src/renderer/src/store'
import { caughtError } from '@shared/errorText'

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
      renderSolid: (o: { clipId: string; color: string; opacity: number; width: number }) => render(o.clipId, `${o.color}@${o.opacity}`, o.width),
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
