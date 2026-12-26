import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createElement, type ReactNode } from 'react'
import { PAD_AGAIN_MS, PAD_ITEMS_MAX, PAD_PROBLEMS, PAD_REMINDER_MAX, PAD_WORDS, emptyPad, localMinute, withChange, type Pad, type PadAnswer, type PadChange, type PadProblem } from '@shared/notepad'
import { pageWindow } from './pageWindow'
import { fire, mountTree, wordsOf, type El, type Mounted } from './cardRunner'

/*
 * What the Notepad shows and keeps (components/Notepad.tsx, ReminderCard.tsx,
 * src/renderer/src/notepad.ts), over cardRunner.ts and the real stores, with a
 * main that keeps a pad as the real one does. The keyboard is
 * notepadKeys.test.tsx's, the file tests/notepadFile.test.ts's.
 */

vi.mock('react', async (original) => (await import('./cardRunner')).standInReact(await original<typeof import('react')>()))
vi.mock('../../src/renderer/src/store', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../src/renderer/src/store')>()
  const store = { ...real.useEditor }
  return { ...real, useEditor: Object.assign((select: (s: ReturnType<typeof store.getState>) => unknown) => select(store.getState()), store) }
})
vi.mock('../../src/renderer/src/notepad', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../src/renderer/src/notepad')>()
  const store = { ...real.usePad }
  return { ...real, usePad: Object.assign((select: (s: ReturnType<typeof store.getState>) => unknown) => select(store.getState()), store) }
})

const { usePad, PAD_TICK_MS } = await import('../../src/renderer/src/notepad')
const { useEditor } = await import('../../src/renderer/src/store')
const { NotepadButton, roomUnder } = await import('../../src/renderer/src/components/Notepad')
const { ReminderCard } = await import('../../src/renderer/src/components/ReminderCard')
const state = () => usePad.getState()

const zone = process.env.TZ
/** Main: what it holds, what it answers, every change it was handed. */
let kept: Pad = emptyPad()
let problem: PadProblem | null = null
let answers: (change: PadChange) => PadProblem | null = () => null
let puts: PadChange[] = []
let windowPresses = pageWindow()
let resized: (() => void)[] = []
let top = 40
let focused: string[] = []
/** What listens for the window and the page coming back, by the event. */
let heard: Record<string, (() => void)[]> = {}

const at = (minute: string): void => void vi.setSystemTime(new Date(`${minute}:00`))
const settle = async (): Promise<void> => void (await vi.advanceTimersByTimeAsync(0))

beforeEach(() => {
  process.env.TZ = 'Asia/Kolkata'
  vi.useFakeTimers()
  at('2026-12-25T18:05')
  kept = emptyPad()
  problem = null
  answers = () => null
  puts = []
  windowPresses = pageWindow()
  resized = []
  top = 40
  focused = []
  heard = {}
  vi.stubGlobal('document', { activeElement: null, body: {}, hidden: false, addEventListener: (type: string, fn: () => void) => void (heard[type] ??= []).push(fn), removeEventListener: () => undefined })
  vi.stubGlobal('MutationObserver', class { observe(): void {} disconnect(): void {} })
  vi.stubGlobal('window', {
    addEventListener: (type: string, fn: never, way?: boolean) => (type === 'resize' ? void resized.push(fn) : type === 'mousedown' || type === 'click' ? windowPresses.window.addEventListener(type, fn, way) : void (heard[type] ??= []).push(fn)),
    removeEventListener: (type: string, fn: never, way?: boolean) => (type === 'resize' ? void (resized = resized.filter((f) => f !== fn)) : type === 'mousedown' || type === 'click' ? windowPresses.window.removeEventListener(type, fn, way) : undefined),
    innerHeight: 652,
    forge: {
      readPad: async (): Promise<PadAnswer> => ({ pad: problem === 'unread' ? emptyPad() : kept, problem, firstDay: 1 }),
      putPad: async (change: PadChange) => {
        puts.push(change)
        const why = answers(change)
        if (why === null || why === 'disk') kept = withChange(kept, change)
        return why
      }
    }
  })
  usePad.setState({ ...usePad.getInitialState(), now: localMinute(new Date()), startedAt: localMinute(new Date()) }, true)
  useEditor.setState({ ...useEditor.getInitialState() })
})
afterEach(() => {
  vi.unstubAllGlobals()
  vi.useRealTimers()
})
afterAll(() => {
  if (zone === undefined) delete process.env.TZ
  else process.env.TZ = zone
})

const host = (el: El): unknown => ({
  contains: () => false,
  focus: () => void focused.push(Object.keys(el.props).find((k) => k.startsWith('data-')) ?? String(el.type)),
  blur: () => undefined,
  getBoundingClientRect: () => ({ top }),
  querySelector: (selector: string) => ({ focus: () => void focused.push(selector) }),
  setSelectionRange: () => undefined,
  addEventListener: () => undefined,
  removeEventListener: () => undefined,
  value: ''
})
const open = async (pad: Partial<Pad> = {}): Promise<Mounted> => {
  kept = { ...emptyPad(), ...pad }
  await state().load()
  state().setOpen(true)
  return mountTree(createElement(NotepadButton), host)
}
const wordsIn = (m: Mounted): string => {
  m.render()
  const out: string[] = []
  const own = (node: ReactNode): void => {
    if (Array.isArray(node)) node.forEach((n) => own(n as ReactNode))
    else if (typeof node === 'string' || typeof node === 'number') out.push(String(node))
  }
  for (const el of m.all()) own(el.props.children)
  return out.join('|')
}
const find = (m: Mounted, test: (el: El) => boolean): El[] => {
  m.render()
  return m.all().filter(test)
}
const one = (m: Mounted, what: string | ((el: El) => boolean)): El => {
  const test = typeof what === 'function' ? what : (el: El) => el.type === 'button' && (wordsOf(el) === what || el.props['aria-label'] === what || el.props.title === what)
  const found = find(m, test)
  expect(found, String(what)).toHaveLength(1)
  return found[0]
}
/** A press as the browser sends it: only when nothing on the window dropped it first. */
const tap = (m: Mounted, what: string | ((el: El) => boolean), detail = 1): boolean => {
  const el = one(m, what)
  if (!windowPresses.press(detail)) return false
  fire(m, el, 'onClick', { detail })
  return true
}
const go = (m: Mounted, section: string): void => void tap(m, (el) => el.props['data-notepad-go'] === section, 0)
const box = (m: Mounted, name: 'Remind me to…' | 'Day' | 'Time'): El => one(m, (el) => el.type === 'input' && el.props['aria-label'] === name)
const type = (m: Mounted, el: El, value: string): void => fire(m, el, 'onChange', { target: { value } })
const add = (m: Mounted): void => fire(m, one(m, (el) => el.type === 'form'), 'onSubmit', { preventDefault: () => undefined })
const boxes = (m: Mounted): unknown[] => [box(m, 'Remind me to…').props.value, box(m, 'Day').props.value, box(m, 'Time').props.value]
const area = (m: Mounted): El => one(m, (el) => el.type === 'textarea')
const reminder = (id: string, when: string, doneAt: string | null = null, text = `do ${id}`): Pad['reminders'][number] => ({ id, text, at: when, doneAt })
const note = (id: string, text: string, changedAt = 1): Pad['notes'][number] => ({ id, text, changedAt })

describe('the button and the panel', () => {
  it('opens and shuts by its button and by its X, one press of a burst, and stays open for every other press', async () => {
    kept = emptyPad()
    await state().load()
    const m = mountTree(createElement(NotepadButton), host)
    expect(wordsIn(m)).toBe('Notepad')
    expect(tap(m, 'Reminders, calendar and notes')).toBe(true)
    expect(state().open).toBe(true)
    // The second of a double-click.
    expect(tap(m, 'Reminders, calendar and notes', 2)).toBe(false)
    expect(state().open).toBe(true)
    tap(m, 'Close the Notepad', 0)
    expect(state().open).toBe(false)
  })

  it('three sections, the one chosen said, moved between with the arrows', async () => {
    const m = await open()
    const tabs = (): unknown[] => find(m, (el) => el.props.role === 'tab').map((el) => [wordsOf(el), el.props['aria-selected'], el.props.tabIndex])
    expect(tabs()).toEqual([['Reminders', true, 0], ['Calendar', false, -1], ['Notes', false, -1]])
    const list = one(m, (el) => el.props.role === 'tablist')
    const key = (name: string): void => fire(m, list, 'onKeyDown', { key: name, preventDefault: () => undefined, currentTarget: host(list) })
    key('ArrowDown')
    expect([state().section, focused.at(-1)]).toEqual(['calendar', '[data-notepad-go="calendar"]'])
    key('ArrowUp')
    key('ArrowUp')
    expect(state().section).toBe('notes')
  })

  it('is never taller than the room under the header: opened, the window changed, a bar come and gone', async () => {
    const m = await open()
    const tall = (): unknown => (one(m, (el) => 'data-notepad' in el.props).props.style as { maxHeight: number }).maxHeight
    m.render()
    expect(tall()).toBe(roomUnder(40, 652))
    // 911 by 430, the smallest a Windows laptop gives, with both bars over the header.
    ;(window as { innerHeight: number }).innerHeight = 430
    resized.forEach((run) => run())
    expect(tall()).toBe(430 - 40 - 12)
    top = 76
    useEditor.setState({ recoveryOffer: { path: 'x', name: 'x' } as never })
    expect(tall()).toBe(430 - 76 - 12)
    top = 112
    useEditor.setState({ updateOffer: { version: '9' } as never })
    expect(tall()).toBe(306)
    expect(roomUnder(500, 430)).toBe(0)
    m.unmount()
    expect(resized).toEqual([])
  })

  it('no box of it underlines a word: a Telugu note on a Mac would be red all through', async () => {
    const m = await open({ notes: [note('a', 'words')] })
    const checked = (): unknown[] => find(m, (el) => el.type === 'textarea' || (el.type === 'input' && el.props.type === 'text')).map((el) => el.props.spellCheck)
    expect(checked()).toEqual([false])
    go(m, 'calendar')
    expect(checked()).toEqual([false])
    go(m, 'notes')
    tap(m, (el) => el.props['data-note'] === 'a', 0)
    expect(checked()).toEqual([false])
  })

  it('on a Mac a press on it does not drag the window, and the reminder’s box has room for a tall Telugu letter', async () => {
    const m = await open()
    for (const mark of ['data-notepad-button', 'data-notepad']) expect(String(one(m, (el) => mark in el.props).props.className).split(' '), mark).toContain('no-drag')
    expect(String(box(m, 'Remind me to…').props.className).split(' ')).toContain('leading-[20px]')
  })

  it('a section that throws leaves the panel, its X and the other sections', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined)
    const m = await open()
    usePad.setState({ pad: { ...emptyPad(), reminders: [null] as never } })
    expect(wordsIn(m)).toContain('Something in the interface crashed')
    expect(find(m, (el) => el.props.title === 'Close the Notepad')).toHaveLength(1)
    go(m, 'notes')
    expect(wordsIn(m)).toContain(PAD_WORDS.noNotes)
  })
})

describe('until the file is read', () => {
  it('every box is grey and nothing typed is taken; it is asked for again by itself', async () => {
    problem = 'unread'
    kept = { ...emptyPad(), notes: [note('a', 'was here')] }
    const m = mountTree(createElement('div', null, createElement(NotepadButton), createElement(ReminderCard)), host)
    await settle()
    // Said on its button too, with the panel shut.
    expect(one(m, (el) => 'data-notepad-dot' in el.props).props.title).toBe(PAD_PROBLEMS.unread)
    state().setOpen(true)
    const grey = (): unknown => one(m, (el) => el.type === 'fieldset').props.disabled
    expect([grey(), wordsIn(m).includes(PAD_PROBLEMS.unread)]).toEqual([true, true])
    go(m, 'notes')
    expect(puts).toEqual([])
    problem = null
    await vi.advanceTimersByTimeAsync(PAD_TICK_MS)
    expect([grey(), wordsIn(m).includes('was here'), wordsIn(m).includes(PAD_PROBLEMS.unread)]).toEqual([false, true, false])
    m.unmount()
  })

  it('and when main does not answer at all', async () => {
    ;(window as unknown as { forge: { readPad: () => Promise<never> } }).forge.readPad = async () => Promise.reject(new Error('gone'))
    await state().load()
    expect([state().ready, state().problem]).toEqual([false, 'unread'])
  })
})

describe('notes', () => {
  it('every letter goes to main as it is typed, and the box is never written into', async () => {
    const m = await open()
    go(m, 'notes')
    tap(m, 'New note')
    expect([focused.includes('data-notepad-note'), puts]).toEqual([true, []])
    for (const words of ['c', 'ca', 'call']) type(m, area(m), words)
    expect(puts.map((p) => 'item' in p && p.item)).toMatchObject([{ text: 'c' }, { text: 'ca' }, { text: 'call' }])
    // Uncontrolled: a value given back moves the caret and empties the box's undo.
    expect(['value' in area(m).props, area(m).props.defaultValue]).toEqual([false, 'call'])
    await settle()
    expect(wordsIn(m)).toContain('Saved')
  })

  it('says Saved only once main has it on the disk', async () => {
    let landed: (why: null) => void = () => undefined
    ;(window as unknown as { forge: { putPad: () => Promise<null> } }).forge.putPad = () => new Promise((answer) => (landed = answer))
    const m = await open({ notes: [note('a', 'words')] })
    go(m, 'notes')
    tap(m, (el) => el.props['data-note'] === 'a', 0)
    expect(wordsIn(m)).toContain('Saved')
    type(m, area(m), 'words!')
    expect(wordsIn(m)).not.toContain('Saved')
    landed(null)
    await settle()
    expect(wordsIn(m)).toContain('Saved')
  })

  it('each has a box of its own, so undo in one never brings another’s words', async () => {
    const m = await open({ notes: [note('a', 'first'), note('b', 'second')] })
    go(m, 'notes')
    const opened = (): El => {
      m.render()
      // The element the section draws: its key is what React tells two notes apart by.
      return m.all().find((el) => el.type === 'textarea')!
    }
    tap(m, (el) => el.props['data-note'] === 'a', 0)
    expect(opened().props.defaultValue).toBe('first')
    usePad.setState({ noteId: 'b' })
    expect(opened().props['data-notepad-note']).toBe('b')
    const source = readFileSync(resolve(__dirname, '../../src/renderer/src/components/Notepad.tsx'), 'utf8')
    expect([...source.matchAll(/<OpenNote\b[^>]*>/g)].map((m) => m[0])).toEqual(['<OpenNote key={open.id} note={open} />'])
  })

  it('the newest changed is first, called by its first line with words, and an empty one goes when it is left', async () => {
    const m = await open({ notes: [note('a', '\n  \nwedding list\nmore', 10), note('b', 'newer', 20)] })
    go(m, 'notes')
    const rows = (): string[] => find(m, (el) => 'data-note' in el.props).map((el) => wordsOf((el.props.children as El[])[0]))
    expect(rows()).toEqual(['newer', 'wedding list'])
    expect(wordsIn(m)).toContain('2 notes')
    for (const leave of [() => tap(m, 'All notes', 0), () => go(m, 'reminders'), () => state().setOpen(false)]) {
      state().setOpen(true)
      go(m, 'notes')
      tap(m, 'New note', 0)
      type(m, area(m), '  ')
      expect(state().pad.notes).toHaveLength(3)
      leave()
      expect(state().pad.notes.map((n) => n.id)).toEqual(['a', 'b'])
      expect(puts.at(-1)).toHaveProperty('gone')
    }
  })

  it('one with words is still open when the panel opens again', async () => {
    const m = await open({ notes: [note('a', 'words')] })
    go(m, 'notes')
    tap(m, (el) => el.props['data-note'] === 'a', 0)
    tap(m, 'Close the Notepad', 0)
    tap(m, 'Reminders, calendar and notes', 0)
    expect(area(m).props['data-notepad-note']).toBe('a')
  })

  it('is deleted only when asked twice, and the second click of a burst answers nothing', async () => {
    const m = await open({ notes: [note('a', 'words')] })
    go(m, 'notes')
    tap(m, (el) => el.props['data-note'] === 'a')
    expect(tap(m, 'Delete')).toBe(true)
    expect(tap(m, 'Delete it', 2)).toBe(false)
    tap(m, 'Keep it')
    expect(state().pad.notes).toHaveLength(1)
    tap(m, 'Delete')
    tap(m, 'Delete it')
    expect([state().pad.notes, puts]).toEqual([[], [{ list: 'notes', gone: 'a' }]])
    expect(wordsIn(m)).toContain(PAD_WORDS.noNotes)
  })
})

describe('what main will not take, or cannot write', () => {
  it('stays on screen, says so, and is sent again when there is room', async () => {
    const m = await open({ notes: [note('a', 'old'), note('b', 'other')] })
    go(m, 'notes')
    tap(m, (el) => el.props['data-note'] === 'a', 0)
    answers = (c) => ('item' in c && c.item.id === 'a' ? 'full' : null)
    type(m, area(m), 'more than there is room for')
    await settle()
    expect([wordsIn(m).includes(PAD_PROBLEMS.full), wordsIn(m).includes('Saved')]).toEqual([true, false])
    expect([state().pad.notes[0].text, kept.notes[0].text]).toEqual(['more than there is room for', 'old'])
    answers = () => null
    state().remove('notes', 'b')
    await settle()
    await settle()
    expect(kept.notes).toMatchObject([{ id: 'a', text: 'more than there is room for' }])
    expect(wordsIn(m)).not.toContain(PAD_PROBLEMS.full)
  })

  it('only the answer to the last letter counts', async () => {
    const waiting: ((why: PadProblem | null) => void)[] = []
    const m = await open({ notes: [note('a', 'x')] })
    ;(window as unknown as { forge: { putPad: () => Promise<PadProblem | null> } }).forge.putPad = () => new Promise((answer) => waiting.push(answer))
    go(m, 'notes')
    tap(m, (el) => el.props['data-note'] === 'a', 0)
    type(m, area(m), 'too long')
    type(m, area(m), 'short')
    waiting[1](null)
    waiting[0]('long')
    await settle()
    expect(state().refused).toEqual({})
  })

  it('a disk that refuses is said in the panel, or as a message with the panel shut, until the words are on it', async () => {
    const m = await open({ notes: [note('a', 'x')] })
    answers = () => 'disk'
    problem = 'disk'
    state().typeNote('a', 'xy')
    await settle()
    expect([wordsIn(m).includes(PAD_PROBLEMS.disk), useEditor.getState().notices]).toEqual([true, []])
    state().setOpen(false)
    usePad.setState({ problem: null })
    state().typeNote('a', 'xyz')
    state().typeNote('a', 'xyz!')
    await settle()
    expect(useEditor.getState().notices.map((n) => [n.text, n.tone])).toEqual([[PAD_PROBLEMS.disk, 'error']])
    problem = null
    state().tick()
    await settle()
    expect(state().problem).toBeNull()
  })

  /** Main is asked every five seconds while a disk refuses, and what it would not take is on the screen alone. */
  it('what main holds is never put over what is on screen, however often it is asked', async () => {
    const m = await open({ notes: [note('a', 'short')] })
    go(m, 'notes')
    tap(m, (el) => el.props['data-note'] === 'a', 0)
    answers = () => 'long'
    type(m, area(m), 'long words only on screen')
    await settle()
    problem = 'disk'
    usePad.setState({ problem: 'disk' })
    state().tick()
    await settle()
    expect([kept.notes[0].text, state().pad.notes[0].text, area(m).props.defaultValue]).toEqual(['short', 'long words only on screen', 'long words only on screen'])
    expect([state().problem, wordsIn(m).includes(PAD_PROBLEMS.long)]).toEqual(['disk', true])
  })

  it('a damaged file is told once: gone when the panel that said it is shut', async () => {
    problem = 'recovered'
    const m = await open()
    expect(wordsIn(m)).toContain(PAD_PROBLEMS.recovered)
    // Words that are not being kept are the more pressing.
    usePad.setState({ refused: { 'notes:a': 'long' } })
    expect(wordsIn(m)).toContain(PAD_PROBLEMS.long)
    usePad.setState({ refused: {} })
    tap(m, 'Close the Notepad', 0)
    tap(m, 'Reminders, calendar and notes', 0)
    expect(wordsIn(m)).not.toContain(PAD_PROBLEMS.recovered)
    // Main says it for as long as it runs, and is asked again when a disk has refused a write and let go.
    usePad.setState({ problem: 'disk' })
    state().tick()
    await settle()
    expect(state().problem).toBeNull()
  })

  it('and is told still when it has not been read: a disk refused before the panel was opened', async () => {
    problem = 'recovered'
    await state().load()
    usePad.setState({ problem: 'disk' })
    state().tick()
    await settle()
    expect(state().problem).toBe('recovered')
  })
})

describe('reminders', () => {
  it('a new one is for the next whole hour, is added by its words, and stands under Coming up', async () => {
    const m = await open()
    expect(boxes(m)).toEqual(['', '2026-12-25', '19:00'])
    expect(one(m, 'Add').props.disabled).toBe(true)
    type(m, box(m, 'Remind me to…'), ' call the venue ')
    type(m, box(m, 'Time'), '20:15')
    expect(one(m, 'Add').props.disabled).toBe(false)
    add(m)
    expect(kept.reminders).toMatchObject([{ text: 'call the venue', at: '2026-12-25T20:15', doneAt: null }])
    expect(kept.drafts).toEqual([])
    expect(boxes(m)[0]).toBe('')
    expect(wordsIn(m)).toMatch(/Coming up\|call the venue\|Today, /)
  })

  /** The next hour alone could be a minute away: it had passed before the words were typed. */
  it.each([['17:30', '19:00'], ['17:58', '19:00'], ['17:59', '19:00'], ['18:00', '19:00'], ['18:29', '19:00'], ['18:30', '20:00']])('at %s it is for %s: half an hour away at the least', async (now, offered) => {
    at(`2026-12-25T${now}`)
    expect(boxes(await open())).toEqual(['', '2026-12-25', offered])
  })

  it('late in the evening the next hour is tomorrow’s', async () => {
    at('2026-12-31T23:20')
    expect(boxes(await open())).toEqual(['', '2027-01-01', '00:00'])
  })

  it('a time that has passed, or none, or too many words, is answered and nothing is lost', async () => {
    const m = await open()
    type(m, box(m, 'Remind me to…'), 'late')
    type(m, box(m, 'Time'), '18:05')
    add(m)
    expect([wordsIn(m).includes(PAD_WORDS.passed), kept.reminders, boxes(m)]).toEqual([true, [], ['late', '2026-12-25', '18:05']])
    type(m, box(m, 'Day'), '')
    expect(wordsIn(m)).not.toContain(PAD_WORDS.passed)
    add(m)
    expect([wordsIn(m).includes(PAD_WORDS.noTime), kept.reminders]).toEqual([true, []])
    type(m, box(m, 'Day'), '2026-12-26')
    type(m, box(m, 'Remind me to…'), 'x'.repeat(PAD_REMINDER_MAX + 1))
    add(m)
    expect([wordsIn(m).includes(PAD_WORDS.tooLongToRemind), kept.reminders, String(boxes(m)[0]).length]).toEqual([true, [], PAD_REMINDER_MAX + 1])
    usePad.setState((s) => ({ pad: { ...s.pad, reminders: Array.from({ length: PAD_ITEMS_MAX }, (_, i) => reminder(`r${i}`, '2027-01-01T10:00')) } }))
    type(m, box(m, 'Remind me to…'), 'one more')
    add(m)
    expect([wordsIn(m).includes(PAD_PROBLEMS.full), boxes(m)[0]]).toEqual([true, 'one more'])
  })

  it('half written, it is kept by main, and is there after the panel, a crash or a restart', async () => {
    const m = await open()
    type(m, box(m, 'Remind me to…'), 'half a rem')
    type(m, box(m, 'Day'), '2026-12-28')
    expect(kept.drafts).toEqual([{ id: 'new', text: 'half a rem', day: '2026-12-28', time: '19:00' }])
    m.unmount()
    usePad.setState(usePad.getInitialState(), true)
    expect(boxes(await open(kept))).toEqual(['half a rem', '2026-12-28', '19:00'])
    // A day alone, for nothing written, is not: weeks later it would still stand there.
    state().setOpen(false)
    state().fill({ text: '' })
    state().setOpen(true)
    expect(kept.drafts).toEqual([])
  })

  it('a year being typed is no reason to lose the words beside it', async () => {
    const m = await open()
    type(m, box(m, 'Remind me to…'), 'words')
    for (const day of ['0002-12-25', '12026-12-25', 'x']) type(m, box(m, 'Day'), day)
    expect(kept.drafts).toEqual([{ id: 'new', text: 'words', day: '', time: '19:00' }])
    expect(box(m, 'Day').props.max).toBe('9999-12-31')
  })

  it('one is changed in the same three boxes, and a new one half written comes back after', async () => {
    const m = await open({ reminders: [reminder('a', '2026-12-26T10:00')] })
    type(m, box(m, 'Remind me to…'), 'a new one')
    tap(m, 'Change it', 0)
    expect([boxes(m), find(m, (el) => el.type === 'button' && wordsOf(el) === 'Save').length]).toEqual([['do a', '2026-12-26', '10:00'], 1])
    type(m, box(m, 'Remind me to…'), 'do a later')
    tap(m, 'Cancel', 0)
    expect([boxes(m)[0], kept.reminders[0].text, kept.drafts.map((d) => d.id)]).toEqual(['a new one', 'do a', ['new']])
    tap(m, 'Change it', 0)
    type(m, box(m, 'Remind me to…'), 'do a later')
    type(m, box(m, 'Time'), '11:00')
    add(m)
    expect([kept.reminders, boxes(m)[0]]).toEqual([[reminder('a', '2026-12-26T11:00', null, 'do a later')], 'a new one'])
  })

  it('a missed one keeps its time when its words alone are changed, and is open again when its time is', async () => {
    const m = await open({ reminders: [reminder('a', '2026-12-24T10:00'), reminder('b', '2026-12-24T09:00', '2026-12-24T09:05')] })
    state().edit('a')
    state().fill({ text: 'corrected' })
    add(m)
    expect(kept.reminders[0]).toEqual(reminder('a', '2026-12-24T10:00', null, 'corrected'))
    state().edit('b')
    state().fill({ text: 'words' })
    add(m)
    expect(kept.reminders[1].doneAt).toBe('2026-12-24T09:05')
    state().edit('b')
    state().fill({ day: '2026-12-30' })
    add(m)
    expect(kept.reminders[1]).toEqual(reminder('b', '2026-12-30T09:00', null, 'words'))
  })

  it('stand in their groups, each with its when, and the tab counts what is due', async () => {
    const m = await open({ reminders: [reminder('later', '2026-12-28T11:30'), reminder('missed', '2026-12-24T20:00'), reminder('did', '2026-12-25T08:00', '2026-12-25T09:12'), reminder('soon', '2026-12-26T10:00')] })
    const said = wordsIn(m)
    expect(said).toMatch(/Due\|do missed\|Missed\. It was for yesterday, .*Coming up\|do soon\|Tomorrow, .*\|do later\|Mon.*Done\|do did\|Done \|today, /)
    expect(wordsOf(one(m, (el) => el.props['data-notepad-go'] === 'reminders'))).toBe('Reminders1')
    tap(m, 'Done: do missed', 0)
    expect(kept.reminders.find((r) => r.id === 'missed')!.doneAt).toBe('2026-12-25T18:05')
    expect(wordsOf(one(m, (el) => el.props['data-notepad-go'] === 'reminders'))).toBe('Reminders')
    // Ticked by mistake.
    tap(m, 'Done: do missed', 0)
    expect(kept.reminders.find((r) => r.id === 'missed')!.doneAt).toBeNull()
  })

  it('is deleted only when asked twice, with the boxes it was open in', async () => {
    const m = await open({ reminders: [reminder('a', '2026-12-26T10:00')] })
    state().edit('a')
    state().fill({ text: 'half' })
    tap(m, 'Delete: do a')
    tap(m, 'Keep it')
    expect(kept.reminders).toHaveLength(1)
    tap(m, 'Delete: do a')
    tap(m, 'Delete it')
    expect([kept.reminders, kept.drafts, state().editing]).toEqual([[], [], null])
  })
})

describe('the calendar', () => {
  const days = (m: Mounted): El[] => find(m, (el) => 'data-day' in el.props)
  const chosen = (m: Mounted): unknown[] => days(m).filter((el) => el.props['aria-pressed'] === true).map((el) => el.props['data-day'])

  it('opens on today, six weeks, with a day’s reminders said on it and under it', async () => {
    const m = await open({ reminders: [reminder('a', '2026-12-28T11:30'), reminder('b', '2026-12-28T09:00', '2026-12-25T10:00')] })
    go(m, 'calendar')
    expect([days(m).length, days(m)[0].props['data-day'], chosen(m)]).toEqual([42, '2026-11-30', ['2026-12-25']])
    expect(days(m).filter((el) => el.props['aria-current'] === 'date').map((el) => el.props['data-day'])).toEqual(['2026-12-25'])
    expect(days(m).filter((el) => el.props.tabIndex === 0)).toHaveLength(1)
    const monday = one(m, (el) => el.props['data-day'] === '2026-12-28')
    expect(monday.props['aria-label']).toMatch(/, 2 reminders$/)
    tap(m, (el) => el.props['data-day'] === '2026-12-28')
    expect(wordsIn(m)).toMatch(/do b\|.*do a\|/)
  })

  it('a reminder made there is for the day chosen, at nine, or for the next hour today', async () => {
    const m = await open()
    go(m, 'calendar')
    expect(boxes(m).slice(1)).toEqual(['2026-12-25', '19:00'])
    tap(m, (el) => el.props['data-day'] === '2026-12-30')
    expect(boxes(m).slice(1)).toEqual(['2026-12-30', '09:00'])
    type(m, box(m, 'Remind me to…'), 'album')
    // Words already written go with the day.
    tap(m, (el) => el.props['data-day'] === '2026-12-31')
    expect(boxes(m)).toEqual(['album', '2026-12-31', '09:00'])
    add(m)
    expect([kept.reminders[0].at, chosen(m)]).toEqual(['2026-12-31T09:00', ['2026-12-31']])
  })

  const press = (m: Mounted, d: string): void => void tap(m, (el) => el.props['data-day'] === d, 0)

  /** Under the three boxes they were below the panel's foot in the smallest window. */
  it('the pressed day’s reminders come right under the month, before the boxes', async () => {
    const m = await open({ reminders: [reminder('a', '2026-12-28T11:30')] })
    go(m, 'calendar')
    press(m, '2026-12-28')
    m.render()
    const all = m.all()
    const first = (test: (el: El) => boolean): number => all.findIndex(test)
    const order = [first((el) => 'data-day' in el.props), first((el) => el.type === 'li'), first((el) => el.type === 'form')]
    expect(order).toEqual([...order].sort((a, b) => a - b))
    expect(order[0]).toBeGreaterThan(-1)
    // Six weeks of 28 px, so that the first of them and the boxes are both in sight there.
    for (const el of days(m)) expect(String(el.props.className)).toMatch(/(?:^| )h-7 .*xl:h-9(?: |$)/)
  })

  /*
   * Looking at another day moved a reminder half written to it: words typed in
   * Reminders for the 28th were added for the 3rd.
   */
  it.each([
    ['begun in Reminders', (m: Mounted) => {
      type(m, box(m, 'Remind me to…'), 'call the studio')
      go(m, 'calendar')
    }, '2026-12-25'],
    ['its day put in by hand, here', (m: Mounted) => {
      go(m, 'calendar')
      type(m, box(m, 'Remind me to…'), 'call the studio')
      type(m, box(m, 'Day'), '2026-12-28')
    }, '2026-12-28'],
    ['begun here, and left for another section', (m: Mounted) => {
      go(m, 'calendar')
      press(m, '2026-12-28')
      type(m, box(m, 'Remind me to…'), 'call the studio')
      go(m, 'reminders')
      go(m, 'calendar')
    }, '2026-12-28'],
    ['begun before 3dit was shut', (m: Mounted) => {
      go(m, 'calendar')
      usePad.setState((s) => ({ pad: withChange(s.pad, { list: 'drafts', item: { id: 'new', text: 'call the studio', day: '2026-12-28', time: '09:00' } }) }))
    }, '2026-12-28']
  ] as const)('one half written keeps its day when another is looked at: %s', async (_how, begin, day) => {
    const m = await open()
    begin(m)
    for (const look of [() => press(m, '2026-12-30'), () => tap(m, 'Today', 0), () => press(m, '2026-12-03')]) {
      look()
      expect(boxes(m).slice(0, 2)).toEqual(['call the studio', day])
    }
    expect(chosen(m)).toEqual(['2026-12-03'])
    go(m, 'reminders')
    expect(boxes(m)[1]).toBe(day)
  })

  it('with no words in the boxes yet, the day is the one pressed, though a time or a day was put in', async () => {
    const m = await open()
    go(m, 'calendar')
    type(m, box(m, 'Time'), '20:30')
    type(m, box(m, 'Day'), '2026-12-27')
    press(m, '2026-12-30')
    expect(boxes(m)).toEqual(['', '2026-12-30', '20:30'])
  })

  it('a day pressed while an old one is being changed moves neither that one nor a new one waiting behind it', async () => {
    const m = await open({ reminders: [reminder('a', '2026-12-25T21:00')] })
    go(m, 'calendar')
    type(m, box(m, 'Remind me to…'), 'a new one')
    tap(m, 'Change it', 0)
    press(m, '2026-12-30')
    expect(boxes(m)).toEqual(['do a', '2026-12-25', '21:00'])
    type(m, box(m, 'Day'), '2026-12-29')
    add(m)
    expect([kept.reminders[0].at, chosen(m), boxes(m)]).toEqual(['2026-12-29T21:00', ['2026-12-29'], ['a new one', '2026-12-25', '19:00']])
  })

  it('Add for another day, or month, goes to it, and opened again it is today’s', async () => {
    const m = await open()
    go(m, 'calendar')
    type(m, box(m, 'Remind me to…'), 'renew the site')
    type(m, box(m, 'Day'), '2027-02-10')
    add(m)
    expect([state().month, chosen(m), wordsIn(m).includes('renew the site')]).toEqual(['2027-02', ['2027-02-10'], true])
    tap(m, 'Close the Notepad', 0)
    tap(m, 'Reminders, calendar and notes', 0)
    expect([state().section, state().month, chosen(m)]).toEqual(['calendar', null, ['2026-12-25']])
  })

  it('the arrows go day by day and week by week into the next month, and the focus goes along', async () => {
    const m = await open()
    go(m, 'calendar')
    const press = (key: string): void => {
      const from = chosen(m)[0]
      const group = one(m, (el) => el.props['aria-label'] === 'Days')
      fire(m, group, 'onKeyDown', { key, preventDefault: () => undefined, target: { closest: () => ({ dataset: { day: from } }) } })
    }
    press('ArrowRight')
    expect([chosen(m), focused.at(-1)]).toEqual([['2026-12-26'], '[data-day="2026-12-26"]'])
    press('ArrowDown')
    press('ArrowDown')
    press('ArrowDown')
    expect([chosen(m), state().month]).toEqual([['2027-01-16'], '2027-01'])
    press('ArrowUp')
    press('ArrowLeft')
    expect(chosen(m)).toEqual(['2027-01-08'])
  })

  it('turns a month at a time without moving the day, and Today comes back', async () => {
    const m = await open()
    go(m, 'calendar')
    for (let i = 0; i < 3; i++) tap(m, 'The month after', i + 1)
    expect([state().month, chosen(m)]).toEqual(['2027-03', []])
    // No day chosen in sight: Tab still has one to stop at.
    expect(days(m).filter((el) => el.props.tabIndex === 0).map((el) => el.props['data-day'])).toEqual(['2027-03-01'])
    tap(m, 'The month before', 0)
    tap(m, 'Today', 0)
    expect([state().month, chosen(m)]).toEqual(['2026-12', ['2026-12-25']])
  })

  it('at midnight today is the next day, by itself', async () => {
    at('2026-12-25T23:59')
    const m = await open()
    go(m, 'calendar')
    vi.setSystemTime(new Date('2026-12-26T00:00:02'))
    state().tick()
    expect([days(m).find((el) => el.props['aria-current'] === 'date')!.props['data-day'], chosen(m)]).toEqual(['2026-12-26', ['2026-12-26']])
  })
})

describe('the pop-up', () => {
  const card = async (...reminders: Pad['reminders']): Promise<Mounted> => {
    kept = { ...emptyPad(), reminders }
    const m = mountTree(createElement(ReminderCard), host)
    await settle()
    return m
  }
  const shown = (m: Mounted): string[] => find(m, (el) => el.type === 'li').map((el) => wordsOf((el.props.children as El[])[1]))
  const wait = async (ms: number): Promise<void> => void (await vi.advanceTimersByTimeAsync(ms))

  it('comes in its minute, over everything, and stays until it is answered', async () => {
    const m = await card(reminder('a', '2026-12-25T18:06'))
    expect(shown(m)).toEqual([])
    await wait(60_000)
    expect(shown(m)).toEqual(['do a'])
    const at = one(m, (el) => 'data-reminder' in el.props)
    expect([at.props.role, String(at.props.className)]).toEqual(['alert', expect.stringContaining('z-[80]')])
    await wait(3 * 60 * 60_000)
    expect(shown(m)).toEqual(['do a'])
    tap(m, 'Done: do a')
    expect([shown(m), kept.reminders[0].doneAt]).toEqual([[], '2026-12-25T21:06'])
    m.unmount()
  })

  it('one missed while 3dit was shut is there when it opens, the oldest first', async () => {
    const m = await card(reminder('b', '2026-12-25T17:00'), reminder('a', '2026-12-20T10:00'), reminder('c', '2026-12-25T18:06'))
    expect(shown(m)).toEqual(['do a', 'do b'])
    const missed = (): number => wordsIn(m).split('Missed. It was for ').length - 1
    expect(missed()).toBe(2)
    // One that came due with 3dit open was not missed, however long it waits.
    await wait(30 * 60_000)
    expect([shown(m), missed()]).toEqual([['do a', 'do b', 'do c'], 2])
    m.unmount()
  })

  /** A page behind another window has its timers held to about one a minute, and the person came at the bounce. */
  it.each(['focus', 'visibilitychange'])('the clock is looked at the moment 3dit is come back to (%s), not at the next tick', async (event) => {
    const m = await card(reminder('a', '2026-12-25T18:10'))
    at('2026-12-25T18:10')
    expect([shown(m), heard[event]?.length]).toEqual([[], 1])
    ;(document as { hidden: boolean }).hidden = true
    heard[event][0]()
    expect(shown(m)).toEqual([])
    ;(document as { hidden: boolean }).hidden = false
    heard[event][0]()
    expect(shown(m)).toEqual(['do a'])
    m.unmount()
  })

  it('in ten minutes it is back, and not before', async () => {
    const m = await card(reminder('a', '2026-12-25T18:00'))
    tap(m, 'In 10 minutes: do a')
    expect([shown(m), kept.reminders[0].at]).toEqual([[], '2026-12-25T18:15'])
    await wait(PAD_AGAIN_MS - PAD_TICK_MS)
    expect(shown(m)).toEqual([])
    await wait(PAD_TICK_MS)
    expect(shown(m)).toEqual(['do a'])
    m.unmount()
  })

  /** Main bounces the Dock by the minute: a person who came at the bounce found nothing for as long as the press was past its own. */
  it('pressed late in its minute, it is back when the wall says the minute main goes by', async () => {
    vi.setSystemTime(new Date('2026-12-25T18:05:50'))
    const m = await card(reminder('a', '2026-12-25T18:00'))
    tap(m, 'In 10 minutes: do a')
    expect(kept.reminders[0].at).toBe('2026-12-25T18:15')
    await wait(9 * 60_000 + 5_000)
    expect([localMinute(new Date()), shown(m)]).toEqual(['2026-12-25T18:14', []])
    await wait(PAD_TICK_MS)
    expect([localMinute(new Date()), shown(m)]).toEqual(['2026-12-25T18:15', ['do a']])
    m.unmount()
  })

  it('ten minutes are ten also on the night the clock goes back over them', async () => {
    process.env.TZ = 'America/New_York'
    // 01:55, the first of the two: ten minutes on, the wall says 01:05.
    vi.setSystemTime(new Date('2026-11-01T05:55:00Z'))
    const m = await card(reminder('a', '2026-11-01T01:50'))
    tap(m, 'In 10 minutes: do a')
    expect(kept.reminders[0].at).toBe('2026-11-01T01:05')
    await wait(PAD_TICK_MS)
    expect(shown(m)).toEqual([])
    await wait(PAD_AGAIN_MS)
    expect(shown(m)).toEqual(['do a'])
    m.unmount()
  })

  it('one that is up stays up when the clock goes back over it', async () => {
    process.env.TZ = 'America/New_York'
    vi.setSystemTime(new Date('2026-11-01T05:59:00Z'))
    const m = await card(reminder('a', '2026-11-01T01:58'))
    expect(shown(m)).toEqual(['do a'])
    await wait(5 * 60_000)
    expect([localMinute(new Date()), shown(m)]).toEqual(['2026-11-01T01:04', ['do a']])
    m.unmount()
  })

  it('hidden, it is still due in the Notepad and on its button, and the next one comes up without it', async () => {
    const m = await card(reminder('a', '2026-12-25T18:00'), reminder('b', '2026-12-25T18:07'))
    tap(m, 'Hide until 3dit opens again')
    expect([shown(m), state().due, kept.reminders[0].doneAt]).toEqual([[], ['a'], null])
    const button = mountTree(createElement(NotepadButton), host)
    expect(one(button, (el) => 'data-notepad-dot' in el.props).props.title).toBe('A reminder is due')
    await wait(3 * 60_000)
    expect(shown(m)).toEqual(['do b'])
    m.unmount()
  })

  it('the second press of a burst answers nobody else’s', async () => {
    const m = await card(reminder('a', '2026-12-25T17:00'), reminder('b', '2026-12-25T18:00'))
    tap(m, 'Done: do a')
    expect(tap(m, 'Done: do b', 2)).toBe(false)
    expect(shown(m)).toEqual(['do b'])
    m.unmount()
  })

  it('a row that throws is a crash card in the pop-up, and the window stands', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined)
    const m = await card(reminder('a', '2026-12-25T17:00'))
    usePad.setState({ pad: { ...emptyPad(), reminders: [{ id: 'a' }] as never } })
    expect(wordsIn(m)).toContain('Something in the interface crashed')
    expect(find(m, (el) => el.props.title === 'Hide until 3dit opens again')).toHaveLength(1)
    m.unmount()
  })
})
