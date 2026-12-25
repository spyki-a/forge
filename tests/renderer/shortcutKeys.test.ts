import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createKeybindingsHandler } from 'tinykeys'
import { emptyProject, type Clip, type MediaAsset } from '@shared/timeline'
import {
  focusArrival,
  heldNudge,
  releaseFieldFocus,
  releaseFocusedField,
  runShortcut,
  selectGivesBackFocus,
  shortcutIgnored,
  type FocusArrival
} from '../../src/renderer/src/shortcutKeys'
import { inOneStep, useEditor } from '../../src/renderer/src/store'
import { startDrag } from '../../src/renderer/src/drag'

/*
 * The editor's keys against what has the focus (docs/POLISH.md, Round 3,
 * items 5, 6, 9 and 10), through tinykeys' own handler with plain events:
 *
 * - a slider, checkbox or colour well the POINTER focused gives Space, S and
 *   the arrows to the editor, and the key's default is cancelled so the
 *   control does not also move or toggle; reached with the KEYBOARD, it keeps
 *   them; a select and a text box always keep theirs, and so does a composition;
 * - only ArrowLeft and ArrowRight repeat; only a held Space (the editor's) has
 *   its default cancelled, nothing else;
 * - Option+X clears the marks on a Mac, where its `key` is a typed character;
 * (The menu's editing keys being cancelled on the page: tests/editMenuText.test.ts.)
 */

const root = resolve(__dirname, '../..')
const app = readFileSync(resolve(root, 'src/renderer/src/App.tsx'), 'utf8')
const timeline = readFileSync(resolve(root, 'src/renderer/src/components/Timeline.tsx'), 'utf8')
const count = (text: string, pattern: RegExp): number => [...text.matchAll(pattern)].length

/** tinykeys' own `$mod`: Meta where navigator.platform says Mac, Control elsewhere (Windows CI). */
const MAC = typeof navigator === 'object' && /Mac|iPod|iPhone|iPad/.test(navigator.platform)
const MOD = MAC ? { metaKey: true } : { ctrlKey: true }

/** The binding string App.tsx gives clearRange, read from the source (one anchor, counted). */
function clearRangeBinding(): string {
  const found = [...app.matchAll(/'([^']+)': \(\) => state\(\)\.clearRange\(\)/g)]
  expect(found).toHaveLength(1)
  return found[0][1]
}

const WINDOW = { name: 'window' }
const el = (tagName: string, extra: Record<string, unknown> = {}): Record<string, unknown> => ({ tagName, ...extra })
const slider = (): Record<string, unknown> => el('INPUT', { type: 'range' })
const checkbox = (): Record<string, unknown> => el('INPUT', { type: 'checkbox' })
const colour = (): Record<string, unknown> => el('INPUT', { type: 'color' })
const select = (): Record<string, unknown> => el('SELECT')

interface Press {
  key: string
  code: string
  target?: unknown
  repeat?: boolean
  isComposing?: boolean
  altKey?: boolean
  ctrlKey?: boolean
  metaKey?: boolean
  shiftKey?: boolean
}

/** A keydown as tinykeys reads it, with its default's cancel counted. */
function keydown(p: Press): KeyboardEvent & { prevented: number } {
  const e = {
    key: p.key,
    code: p.code,
    target: p.target ?? WINDOW,
    currentTarget: WINDOW,
    repeat: p.repeat ?? false,
    isComposing: p.isComposing ?? false,
    altKey: p.altKey ?? false,
    ctrlKey: p.ctrlKey ?? false,
    metaKey: p.metaKey ?? false,
    shiftKey: p.shiftKey ?? false,
    prevented: 0,
    preventDefault(): void {
      e.prevented++
    },
    getModifierState(mod: string): boolean {
      return ({ Alt: e.altKey, Control: e.ctrlKey, Meta: e.metaKey, Shift: e.shiftKey } as Record<string, boolean>)[mod] ?? false
    }
  }
  return e as unknown as KeyboardEvent & { prevented: number }
}

const SPACE = { key: ' ', code: 'Space' }
const S = { key: 's', code: 'KeyS' }
const RIGHT = { key: 'ArrowRight', code: 'ArrowRight' }
const LEFT = { key: 'ArrowLeft', code: 'ArrowLeft' }
const END = { key: 'End', code: 'End' }

/**
 * The editor's handler as App builds it: the bindings (the same strings App
 * uses, each a counter) wrapped in runShortcut, and shortcutIgnored as the ignore.
 */
function editor(): { handle: (e: KeyboardEvent) => void; ran: string[]; arrival: FocusArrival } {
  const ran: string[] = []
  const arrival = focusArrival()
  const names = ['Space', 'KeyS', 'ArrowLeft', 'ArrowRight', '$mod+ArrowRight', 'Home', 'End', 'Delete', '$mod+v', '$mod+z', 'Alt+ArrowLeft', 'Alt+Shift+ArrowRight', clearRangeBinding()]
  const bindings = Object.fromEntries(names.map((name) => [name, (e: KeyboardEvent) => runShortcut(e, () => void ran.push(name))]))
  const handle = createKeybindingsHandler(bindings, { ignore: (e) => shortcutIgnored(e, arrival.byPointer) })
  return { handle, ran, arrival }
}

/** Focus `target` as a click does: the press first (capture), then focusin; a later key press does not undo it. */
function clickFocus(arrival: FocusArrival, target: unknown): void {
  arrival.pointerDown()
  arrival.focusIn(target)
  arrival.keyDown()
}

/** Focus `target` as Tab does. */
function tabFocus(arrival: FocusArrival, target: unknown): void {
  arrival.keyDown()
  arrival.focusIn(target)
}

describe('a control the pointer focused gives the editor its keys', () => {
  for (const [name, make] of [['slider', slider], ['checkbox', checkbox], ['colour well', colour]] as const) {
    it(`${name}: Space, S, the arrows and End run, and the control does not also act`, () => {
      const { handle, ran, arrival } = editor()
      const target = make()
      clickFocus(arrival, target)
      for (const key of [SPACE, S, RIGHT, LEFT, END]) {
        const e = keydown({ ...key, target })
        handle(e)
        expect(e.prevented, key.code).toBe(1)
      }
      expect(ran).toEqual(['Space', 'KeyS', 'ArrowRight', 'ArrowLeft', 'End'])
    })
  }

  it('the same controls reached with the keyboard keep their keys, and their defaults', () => {
    for (const make of [slider, checkbox, colour]) {
      const { handle, ran, arrival } = editor()
      const target = make()
      tabFocus(arrival, target)
      for (const key of [SPACE, S, RIGHT, LEFT, END]) {
        const e = keydown({ ...key, target })
        handle(e)
        expect(e.prevented, key.code).toBe(0)
      }
      expect(ran).toEqual([])
    }
  })

  it('a control clicked, then left by Tab and come back to by Shift+Tab, is the keyboard’s', () => {
    const { handle, ran, arrival } = editor()
    const target = slider()
    clickFocus(arrival, target)
    tabFocus(arrival, el('BUTTON'))
    tabFocus(arrival, target)
    handle(keydown({ ...RIGHT, target }))
    expect(ran).toEqual([])
  })

  it('a select keeps its keys however it was focused', () => {
    for (const focus of [clickFocus, tabFocus]) {
      const { handle, ran, arrival } = editor()
      const target = select()
      focus(arrival, target)
      for (const key of [SPACE, S, RIGHT, END, { key: 'i', code: 'KeyI' }]) {
        const e = keydown({ ...key, target })
        handle(e)
        expect(e.prevented).toBe(0)
      }
      expect(ran).toEqual([])
    }
  })

  it('a text box keeps every key however it was focused, and an open composition is the text’s anywhere', () => {
    for (const target of [el('INPUT', { type: 'text' }), el('INPUT', { type: 'url' }), el('TEXTAREA'), el('DIV', { isContentEditable: true })]) {
      for (const focus of [clickFocus, tabFocus]) {
        const { handle, ran, arrival } = editor()
        focus(arrival, target)
        for (const key of [SPACE, S, RIGHT, { key: 'Delete', code: 'Delete' }]) {
          const e = keydown({ ...key, target })
          handle(e)
          expect(e.prevented).toBe(0)
        }
        expect(ran).toEqual([])
      }
    }
    const { handle, ran } = editor()
    handle(keydown({ ...SPACE, isComposing: true }))
    handle(keydown({ ...S, isComposing: true }))
    expect(ran).toEqual([])
  })

  it('a button and the window are the editor’s, as before, and nothing is cancelled for them by the wrapper', () => {
    const { handle, ran, arrival } = editor()
    const button = el('BUTTON')
    clickFocus(arrival, button)
    const onButton = keydown({ ...S, target: button })
    handle(onButton)
    const bare = keydown({ ...RIGHT })
    handle(bare)
    expect(ran).toEqual(['KeyS', 'ArrowRight'])
    expect(onButton.prevented).toBe(0)
    expect(bare.prevented).toBe(0)
  })
})

describe('how the focus arrived', () => {
  it('a press marks the next focus as the pointer’s; a key press, the next as the keyboard’s', () => {
    const arrival = focusArrival()
    const a = slider()
    const b = checkbox()
    arrival.pointerDown()
    arrival.focusIn(a)
    expect(arrival.byPointer(a)).toBe(true)
    // A key pressed on it does not change how it got the focus.
    arrival.keyDown()
    expect(arrival.byPointer(a)).toBe(true)
    arrival.focusIn(b)
    expect(arrival.byPointer(b)).toBe(false)
    expect(arrival.byPointer(a)).toBe(false)
    expect(arrival.byPointer(null)).toBe(false)
  })

  it('a control reached with Tab and then pressed with the pointer is the pointer’s: no focusin follows, the press itself says so', () => {
    const { handle, ran, arrival } = editor()
    const target = slider()
    tabFocus(arrival, target)
    expect(arrival.byPointer(target)).toBe(false)
    // The press lands on the element that already has the focus.
    arrival.pointerDown(target, target)
    expect(arrival.byPointer(target)).toBe(true)
    const e = keydown({ ...SPACE, target })
    handle(e)
    expect(ran).toEqual(['Space'])
    expect(e.prevented).toBe(1)
    // A press somewhere else (a clip on the timeline, which keeps the focus where it is) changes nothing for a Tab-focused control.
    const other = editor()
    const tabbed = slider()
    tabFocus(other.arrival, tabbed)
    other.arrival.pointerDown(el('DIV'), tabbed)
    expect(other.arrival.byPointer(tabbed)).toBe(false)
    // Nor for a control the pointer focused: it stays the pointer’s.
    const third = editor()
    const clicked = slider()
    clickFocus(third.arrival, clicked)
    third.arrival.pointerDown(el('DIV'), clicked)
    expect(third.arrival.byPointer(clicked)).toBe(true)
    other.arrival.pointerDown(null, null)
    other.arrival.pointerDown(undefined, undefined)
    expect(other.arrival.byPointer(null)).toBe(false)
  })

  it('the same element focused again with nothing in between (the window came back from another app) stays as it was', () => {
    const arrival = focusArrival()
    const clicked = slider()
    clickFocus(arrival, clicked)
    // Cmd+Tab away and back: a key, then the focus lands on the same element again.
    arrival.keyDown()
    arrival.focusIn(clicked)
    expect(arrival.byPointer(clicked)).toBe(true)
    // One reached with Tab stays the keyboard’s through the same trip.
    const tabbed = checkbox()
    tabFocus(arrival, tabbed)
    arrival.keyDown()
    arrival.focusIn(tabbed)
    expect(arrival.byPointer(tabbed)).toBe(false)
    expect(arrival.byPointer(clicked)).toBe(false)
  })

  it('a select the pointer focused gives the focus back on a change; one reached with Tab, or another control, does not', () => {
    const arrival = focusArrival()
    const s = select()
    clickFocus(arrival, s)
    expect(selectGivesBackFocus(s, arrival.byPointer)).toBe(true)
    // Left with Tab and come back to with Shift+Tab: the keyboard’s now.
    tabFocus(arrival, el('BUTTON'))
    tabFocus(arrival, s)
    expect(selectGivesBackFocus(s, arrival.byPointer)).toBe(false)
    const box = checkbox()
    clickFocus(arrival, box)
    expect(selectGivesBackFocus(box, arrival.byPointer)).toBe(false)
  })

  it('App wires it: a capture press, a capture key, a focusin, and a capture change that blurs the select', () => {
    for (const listen of [
      "window.addEventListener('pointerdown', onPointer, true)",
      "window.addEventListener('keydown', onKey, true)",
      "window.addEventListener('focusin', onFocus, true)",
      "window.addEventListener('change', onChange, true)"
    ]) {
      expect(count(app, new RegExp(listen.replace(/[.()]/g, '\\$&'), 'g')), listen).toBe(1)
      expect(app, listen).toContain(listen.replace('addEventListener', 'removeEventListener'))
    }
    expect(app).toMatch(/if \(selectGivesBackFocus\(e\.target, arrival\.byPointer\)\) \(e\.target as HTMLElement\)\.blur\(\)/)
    // The press tells the record what was pressed and what had the focus then.
    expect(count(app, /const onPointer = \(e: Event\): void => arrival\.pointerDown\(e\.target, document\.activeElement\)/g)).toBe(1)
  })
})

describe('a held key', () => {
  it('ArrowRight and ArrowLeft repeat, bare, with the platform modifier, with Alt and with Alt+Shift', () => {
    const { handle, ran } = editor()
    handle(keydown({ ...RIGHT, repeat: true }))
    handle(keydown({ ...LEFT, repeat: true }))
    handle(keydown({ ...RIGHT, ...MOD, repeat: true }))
    handle(keydown({ ...LEFT, altKey: true, repeat: true }))
    handle(keydown({ ...RIGHT, altKey: true, shiftKey: true, repeat: true }))
    expect(ran).toEqual(['ArrowRight', 'ArrowLeft', '$mod+ArrowRight', 'Alt+ArrowLeft', 'Alt+Shift+ArrowRight'])
  })

  it('S, Space, Delete and the platform modifier with V do not repeat', () => {
    const { handle, ran } = editor()
    handle(keydown({ ...S, repeat: true }))
    handle(keydown({ ...SPACE, repeat: true }))
    handle(keydown({ key: 'Delete', code: 'Delete', repeat: true }))
    handle(keydown({ key: 'v', code: 'KeyV', ...MOD, repeat: true }))
    expect(ran).toEqual([])
    // Their first press runs.
    handle(keydown({ ...S }))
    expect(ran).toEqual(['KeyS'])
  })

  it('a held Space the editor had is cancelled; nothing else held is', () => {
    const { handle, arrival } = editor()
    const space = keydown({ ...SPACE, repeat: true })
    handle(space)
    expect(space.prevented).toBe(1)
    // On a control the pointer focused, its first press was the editor's too.
    const box = checkbox()
    clickFocus(arrival, box)
    const onBox = keydown({ ...SPACE, target: box, repeat: true })
    handle(onBox)
    expect(onBox.prevented).toBe(1)
    // Stepping back through history, Tab, a scroll: as they always were.
    for (const held of [
      { key: 'z', code: 'KeyZ', ...MOD },
      { key: 'Tab', code: 'Tab' },
      { key: 'ArrowDown', code: 'ArrowDown' },
      { key: 's', code: 'KeyS' },
      { key: 'v', code: 'KeyV', ...MOD },
      { ...SPACE, shiftKey: true }
    ]) {
      const e = keydown({ ...held, repeat: true })
      handle(e)
      expect(e.prevented, held.code).toBe(0)
    }
  })

  it('a held Home or End on a slider the pointer focused is cancelled (its first press was the editor’s); reached with Tab, or on the window, it is not', () => {
    const { handle, ran, arrival } = editor()
    const range = slider()
    clickFocus(arrival, range)
    for (const key of [END, { key: 'Home', code: 'Home' }]) {
      const first = keydown({ ...key, target: range })
      handle(first)
      expect(first.prevented, key.code).toBe(1)
      const held = keydown({ ...key, target: range, repeat: true })
      handle(held)
      expect(held.prevented, `${key.code} held`).toBe(1)
    }
    expect(ran).toEqual(['End', 'Home'])
    const tabbed = slider()
    tabFocus(arrival, tabbed)
    const kept = keydown({ ...END, target: tabbed, repeat: true })
    handle(kept)
    expect(kept.prevented).toBe(0)
    const onWindow = keydown({ ...END, repeat: true })
    handle(onWindow)
    expect(onWindow.prevented).toBe(0)
  })

  it('a held Space in a text box, a select or a control reached with Tab is theirs, not cancelled', () => {
    const { handle, arrival } = editor()
    for (const target of [el('INPUT', { type: 'text' }), el('TEXTAREA'), select()]) {
      const e = keydown({ ...SPACE, target, repeat: true })
      handle(e)
      expect(e.prevented).toBe(0)
    }
    const box = checkbox()
    tabFocus(arrival, box)
    const e = keydown({ ...SPACE, target: box, repeat: true })
    handle(e)
    expect(e.prevented).toBe(0)
  })
})

describe('Option+X clears the marks', () => {
  it('as a Mac sends it (a typed character as its key) and as Windows does; a plain X does not', () => {
    const { handle, ran } = editor()
    const binding = clearRangeBinding()
    handle(keydown({ key: '≈', code: 'KeyX', altKey: true }))
    expect(ran).toEqual([binding])
    handle(keydown({ key: 'x', code: 'KeyX', altKey: true }))
    expect(ran).toEqual([binding, binding])
    handle(keydown({ key: 'x', code: 'KeyX' }))
    handle(keydown({ key: 'X', code: 'KeyX', shiftKey: true }))
    expect(ran).toEqual([binding, binding])
  })
})

describe('the timeline’s cancelled presses give a field’s focus up', () => {
  it('a focused text box, number box, select or control is blurred; a button, the body or nothing is left alone', () => {
    for (const make of [() => el('INPUT', { type: 'text' }), () => el('INPUT', { type: 'number' }), () => el('TEXTAREA'), select, slider, checkbox, () => el('DIV', { isContentEditable: true })]) {
      const field = { ...make(), blur: vi.fn() }
      expect(releaseFieldFocus(field)).toBe(true)
      expect(field.blur).toHaveBeenCalledTimes(1)
    }
    for (const other of [el('BUTTON'), el('BODY'), el('DIV')]) {
      const kept = { ...other, blur: vi.fn() }
      expect(releaseFieldFocus(kept)).toBe(false)
      expect(kept.blur).not.toHaveBeenCalled()
    }
    expect(releaseFieldFocus(null)).toBe(false)
  })

  it('the ruler, a clip and the playhead call it; the empty lane (which moves the focus itself) does not', () => {
    const call = /releaseFieldFocus\(document\.activeElement\)/g
    expect(count(timeline, call)).toBe(3)
    expect(count(timeline, /const onRulerPointer = useCallback\(/g)).toBe(1)
    expect(count(timeline, /const onRulerMove = useCallback\(/g)).toBe(1)
    const ruler = timeline.slice(timeline.indexOf('const onRulerPointer = useCallback('), timeline.indexOf('const onRulerMove = useCallback('))
    expect(count(ruler, call)).toBe(1)
    expect(count(timeline, /const startDrag = useCallback\(/g)).toBe(1)
    const clipDrag = timeline.slice(timeline.indexOf('const startDrag = useCallback('), timeline.indexOf('const selection = useEditor.getState().selectedClipIds'))
    expect(count(clipDrag, call)).toBe(1)
    expect(count(timeline, /scrubbingHead\.current = true/g)).toBe(1)
    const head = timeline.slice(timeline.lastIndexOf('onPointerDown={(e) => {', timeline.indexOf('scrubbingHead.current = true')), timeline.indexOf('scrubbingHead.current = true'))
    expect(count(head, call)).toBe(1)
    expect(count(timeline, /Empty lane: either pick the gap/g)).toBe(1)
    const lane = timeline.slice(timeline.indexOf('Empty lane: either pick the gap'), timeline.indexOf('marqueeTrack.current = track.id'))
    expect(count(lane, call)).toBe(0)
  })
})

describe('the other cancelled presses give a field’s focus up too', () => {
  afterEach(() => vi.unstubAllGlobals())

  /*
   * Measured: a press whose pointerdown is cancelled leaves a text box
   * focused. Since Undo in a text box is the text's (item 7), Cmd+Z after a
   * caption dragged in the Preview, a crop, a fade, the volume line, a curve
   * or a range handle undid the box's typing instead of the drag.
   */
  it('each such press calls it: the Preview’s drags (startDrag), the crop, fades, volume line, curves and range handles', () => {
    const sites: Record<string, number> = {
      'drag.ts': 1,
      'components/TextOverlay.tsx': 1,
      'components/CropOverlay.tsx': 2,
      'components/FadeHandles.tsx': 2,
      'components/VolumeEnvelope.tsx': 3,
      'components/ColourCurve.tsx': 1,
      'components/CurveEditor.tsx': 2,
      'components/MusicRange.tsx': 1,
      'components/Waveform.tsx': 2
    }
    for (const [file, n] of Object.entries(sites)) {
      const text = readFileSync(resolve(root, 'src/renderer/src', file), 'utf8')
      expect(count(text, /^\s*releaseFocusedField\(\)$/gm), file).toBe(n)
    }
  })

  it('it blurs the focused text box, and nothing without a document', () => {
    expect(releaseFocusedField()).toBe(false)
    const box = { ...el('INPUT', { type: 'text' }), blur: vi.fn() }
    vi.stubGlobal('document', { activeElement: box })
    expect(releaseFocusedField()).toBe(true)
    expect(box.blur).toHaveBeenCalledTimes(1)
  })

  it('startDrag (a Preview move, a mask, a transform) gives the text box’s focus up at the press', () => {
    const box = { ...el('TEXTAREA'), blur: vi.fn() }
    vi.stubGlobal('document', { activeElement: box })
    vi.stubGlobal('window', { addEventListener: () => undefined, removeEventListener: () => undefined })
    startDrag({ preventDefault: () => undefined, stopPropagation: () => undefined }, { onFrame: () => undefined })
    expect(box.blur).toHaveBeenCalledTimes(1)
  })
})

describe('a held nudge is one undo step', () => {
  const asset: MediaAsset = {
    id: 'a', path: '/v/a.mov', name: 'a.mov', kind: 'video', durationFrames: 300, width: 1920, height: 1080, fps: 30, hasVideo: true, hasAudio: true, size: 10
  }
  const clip = (start: number): Clip => ({
    id: 'c', assetId: 'a', trackId: 'v1', start, duration: 30, inPoint: 0, volume: 1,
    transform: { x: 0, y: 0, scale: 1, rotation: 0, opacity: 1 },
    color: { brightness: 0, contrast: 1, saturation: 1 }
  })
  const state = useEditor.getState
  const start = (): number => state().project.clips.find((c) => c.id === 'c')!.start

  beforeEach(() => {
    const project = { ...emptyProject(), assets: [asset], clips: [clip(100)] }
    useEditor.setState({ project, past: [], future: [], selectedClipIds: ['c'] })
  })

  it('a press and its repeats are one step; a second press is another; one undo takes a hold back whole', () => {
    const nudge = heldNudge(inOneStep, (frames) => state().nudgeSelection(frames))
    const press = (repeat: boolean): { prevented: number } => {
      const e = { repeat, prevented: 0, preventDefault: () => void e.prevented++ }
      nudge(e, 1)
      return e
    }
    expect(press(false).prevented).toBe(1)
    expect(press(true).prevented).toBe(1)
    press(true)
    expect(start()).toBe(103)
    expect(state().past).toHaveLength(1)
    press(false)
    press(true)
    expect(start()).toBe(105)
    expect(state().past).toHaveLength(2)
    state().undo()
    expect(start()).toBe(103)
    state().undo()
    expect(start()).toBe(100)
  })

  it('App’s four nudge bindings go through it', () => {
    expect(count(app, /const nudge = heldNudge\(inOneStep, \(frames\) => state\(\)\.nudgeSelection\(frames\)\)/g)).toBe(1)
    for (const [key, frames] of [['Alt+ArrowLeft', -1], ['Alt+ArrowRight', 1], ['Alt+Shift+ArrowLeft', -10], ['Alt+Shift+ArrowRight', 10]] as const) {
      expect(count(app, new RegExp(`'${key.replace(/\+/g, '\\+')}': \\(e\\) => nudge\\(e, ${frames}\\),`, 'g')), key).toBe(1)
    }
    // No nudge is made anywhere else on the page's keys.
    expect(count(app, /nudgeSelection\(/g)).toBe(1)
  })
})
