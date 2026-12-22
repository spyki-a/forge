import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { titleLineStep, type TitleLineBox, type TitleLineEvent } from '../../src/renderer/src/titleLine'

/*
 * A title line's box (components/TitleLine.tsx; docs/POLISH.md Round 3,
 * item 12): what it shows and when it writes. The suite has no page, so the
 * rule is held here as the pure step the box runs on each event and on each
 * render (the store's words for its line). The compositions are made-up
 * events, not real words.
 */

/** Runs events from `box`, returning the box at the end and every write made. */
function run(box: TitleLineBox, events: TitleLineEvent[]): { box: TitleLineBox; writes: string[] } {
  const writes: string[] = []
  for (const event of events) {
    const next = titleLineStep(box, event)
    box = next.box
    if (next.write !== null) writes.push(next.write)
  }
  return { box, writes }
}

const empty: TitleLineBox = { draft: '', lastWritten: '', composing: false }

describe('a title line’s box', () => {
  it('writes each key, and its draft is not replaced by the store’s echo of what it wrote', () => {
    const { box, writes } = run(empty, [
      { kind: 'input', value: 'a', composing: false },
      { kind: 'store', text: 'a' },
      { kind: 'input', value: 'ab', composing: false }
    ])
    expect(writes).toEqual(['a', 'ab'])
    expect(box.draft).toBe('ab')
    // The store's echo of the last key: the very same box back, nothing taken in.
    expect(titleLineStep(box, { kind: 'store', text: 'ab' }).box).toBe(box)
  })

  it('a store text this box did not write (an undo) replaces the draft', () => {
    const typed = run(empty, [{ kind: 'input', value: 'abc', composing: false }]).box
    const { box, writes } = run(typed, [{ kind: 'store', text: 'xyz' }])
    expect(box.draft).toBe('xyz')
    expect(writes).toEqual([])
    // And a store text that is the box's own last write never does.
    expect(titleLineStep(typed, { kind: 'store', text: 'abc' }).box).toBe(typed)
  })

  it('never while a composition is open: nothing written, and the store’s words do not replace the draft', () => {
    const open = run(empty, [
      { kind: 'compositionstart' },
      { kind: 'input', value: 'k', composing: true },
      { kind: 'input', value: 'ka', composing: true },
      { kind: 'store', text: 'something else' }
    ])
    expect(open.box.draft, 'the composition is not cut by the store').toBe('ka')
    const { box, writes } = run(open.box, [
      // An input event that does not say it is composing, inside an open composition, still writes nothing.
      { kind: 'input', value: 'kan', composing: false }
    ])
    expect([...open.writes, ...writes]).toEqual([])
    expect(box.draft).toBe('kan')
    expect(box.composing).toBe(true)
  })

  it('a composition’s end writes once, whatever order the last input comes in', () => {
    const composing = run(empty, [
      { kind: 'compositionstart' },
      { kind: 'input', value: 'k', composing: true },
      { kind: 'input', value: 'K', composing: true }
    ]).box
    // The end, then an input event after it (one engine's order) carrying the same value.
    const after = run(composing, [
      { kind: 'compositionend', value: 'K' },
      { kind: 'input', value: 'K', composing: false }
    ])
    expect(after.writes).toEqual(['K'])
    expect(after.box.composing).toBe(false)
    // The end alone (the other order: the last input came inside the composition).
    expect(run(composing, [{ kind: 'compositionend', value: 'K' }]).writes).toEqual(['K'])
    // And the store's echo of it afterwards changes nothing.
    expect(titleLineStep(after.box, { kind: 'store', text: 'K' }).box.draft).toBe('K')
  })
})

describe('a box whose words are kept in capitals (Round 10, item 10.22)', () => {
  const capitals = (typed: string): string => typed.toUpperCase()

  it('writes capitals, keeps the draft as typed, and the store’s echo gives the very same box back', () => {
    const start: TitleLineBox = { draft: 'BC', lastWritten: 'BC', composing: false }
    const typed = titleLineStep(start, { kind: 'input', value: 'bxc', composing: false }, capitals)
    expect(typed.write).toBe('BXC')
    expect(typed.box.draft).toBe('bxc')
    expect(titleLineStep(typed.box, { kind: 'store', text: 'BXC' }, capitals).box).toBe(typed.box)
    // An undo's word is not the echo, and replaces it.
    expect(titleLineStep(typed.box, { kind: 'store', text: 'BC' }, capitals).box.draft).toBe('BC')
  })

  it('a letter that only changes its case writes nothing', () => {
    const start: TitleLineBox = { draft: 'BC', lastWritten: 'BC', composing: false }
    const typed = titleLineStep(start, { kind: 'input', value: 'bC', composing: false }, capitals)
    expect(typed.write).toBeNull()
    expect(typed.box.draft).toBe('bC')
  })
})

/*
 * The box's wiring to that step, read from TitleLine.tsx (no page here): each
 * event goes to the step it names, an input carries the browser's own
 * isComposing (an IME's keys are not written one by one), and the box shows
 * its draft, never the store's words directly.
 */
describe('TitleLine hands each event to the step', () => {
  const read = (file: string): string => readFileSync(resolve(__dirname, '../../src/renderer/src/components', file), 'utf8')
  const count = (text: string, needle: string): number => text.split(needle).length - 1

  it('input with isComposing from the native event, compositionstart, compositionend, and the store’s words on each render', () => {
    const line = read('TitleLine.tsx')
    expect(count(line, 'export function TitleLine(')).toBe(1)
    for (const wired of [
      "box.current = titleLineStep(box.current, { kind: 'store', text }).box",
      "apply({ kind: 'input', value: e.target.value, composing: (e.nativeEvent as { isComposing?: boolean }).isComposing === true })",
      "onCompositionStart={() => apply({ kind: 'compositionstart' })}",
      "onCompositionEnd={(e) => apply({ kind: 'compositionend', value: e.currentTarget.value })}",
      'value={box.current.draft}'
    ]) {
      expect(count(line, wired), wired).toBe(1)
    }
    // Every line of a title still goes through it, and writes its own line.
    const inspector = read('Inspector.tsx')
    expect(count(inspector, '<TitleLine')).toBe(1)
    expect(inspector).toMatch(/<TitleLine\s+key=\{`\$\{clip\.id\}:\$\{index\}`\}\s+text=\{text\}\s+placeholder=\{`Line \$\{index \+ 1\}`\}[^>]*\s+onWrite=\{\(typed\) => setTitleText\(clip\.id, index, typed\)\}/)
  })
})
