import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createElement } from 'react'
import { fire, mountTree, wordsOf, type El, type Mounted } from './cardRunner'

/*
 * The messages at the window's foot (Notices.tsx, N20 of UI Round 2): one that
 * is not a failure leaves by itself after eight seconds, not while the pointer
 * or the keyboard is on it; an error stays until its X. Which messages are
 * errors is noticeTones.test.ts's.
 */

vi.mock('react', async (original) => (await import('./cardRunner')).standInReact(await original<typeof import('react')>()))
vi.mock('../../src/renderer/src/store', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../src/renderer/src/store')>()
  const store = { ...real.useEditor }
  return { ...real, useEditor: Object.assign((select: (s: ReturnType<typeof store.getState>) => unknown) => select(store.getState()), store) }
})

const { useEditor } = await import('../../src/renderer/src/store')
const { NOTICE_STAYS_MS, Notices } = await import('../../src/renderer/src/components/Notices')

beforeEach(() => {
  vi.stubGlobal('window', { forge: { onCutoutProgress: () => () => undefined } })
  vi.useFakeTimers()
  useEditor.setState(useEditor.getInitialState())
})
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

const say = (text: string, tone: 'info' | 'error'): void => useEditor.getState().notify(text, tone)
const mount = (): Mounted => mountTree(createElement(Notices))
const shown = (m: Mounted): string[] => {
  m.render()
  return m.all().filter((el) => el.type === 'span').map((el) => wordsOf(el))
}
const row = (m: Mounted, text: string): El => m.all().find((el) => 'onPointerEnter' in el.props && wordsOf(el) === text)!

describe('a message at the foot of the window', () => {
  it('of tone info leaves after eight seconds, not before', () => {
    expect(NOTICE_STAYS_MS).toBe(8000)
    say('The voice and the music now have their own lanes', 'info')
    const m = mount()
    vi.advanceTimersByTime(NOTICE_STAYS_MS - 1)
    expect(shown(m)).toHaveLength(1)
    vi.advanceTimersByTime(1)
    expect(shown(m)).toEqual([])
  })

  it('that is an error stays until its X', () => {
    say('The export failed', 'error')
    const m = mount()
    vi.advanceTimersByTime(NOTICE_STAYS_MS * 100)
    expect(shown(m)).toEqual(['The export failed'])
    fire(m, m.all().find((el) => el.type === 'button')!, 'onClick')
    expect(shown(m)).toEqual([])
  })

  it('waits while the pointer is on it, and has its whole time again when it leaves', () => {
    say('Saved', 'info')
    const m = mount()
    vi.advanceTimersByTime(NOTICE_STAYS_MS - 100)
    fire(m, row(m, 'Saved'), 'onPointerEnter')
    vi.advanceTimersByTime(NOTICE_STAYS_MS * 10)
    expect(shown(m)).toEqual(['Saved'])
    fire(m, row(m, 'Saved'), 'onPointerLeave')
    vi.advanceTimersByTime(NOTICE_STAYS_MS - 1)
    expect(shown(m)).toEqual(['Saved'])
    vi.advanceTimersByTime(1)
    expect(shown(m)).toEqual([])
  })

  it('waits while the keyboard is on its X, whatever the pointer does over it, and has its whole time again after', () => {
    say('Saved', 'info')
    const m = mount()
    fire(m, row(m, 'Saved'), 'onFocus')
    fire(m, row(m, 'Saved'), 'onPointerEnter')
    fire(m, row(m, 'Saved'), 'onPointerLeave')
    vi.advanceTimersByTime(NOTICE_STAYS_MS * 10)
    expect(shown(m)).toEqual(['Saved'])
    fire(m, row(m, 'Saved'), 'onBlur')
    vi.advanceTimersByTime(NOTICE_STAYS_MS - 1)
    expect(shown(m)).toEqual(['Saved'])
    vi.advanceTimersByTime(1)
    expect(shown(m)).toEqual([])
  })

  it('is drawn with the newest three beside it, and an older one comes back only if it still has time', () => {
    for (const n of [1, 2, 3, 4, 5]) say(`message ${n}`, 'info')
    const m = mount()
    expect(shown(m)).toEqual(['message 2', 'message 3', 'message 4', 'message 5'])
    fire(m, m.all().filter((el) => el.type === 'button')[3], 'onClick')
    expect(shown(m)).toEqual(['message 1', 'message 2', 'message 3', 'message 4'])
  })

  // Timed by their rows they came in waves, the newest first, and the last of ten left after 24 seconds.
  it('in a burst: ten at once are gone in the time of one, but a failure among them, which was pushed off and comes back', () => {
    say('The export failed', 'error')
    for (let n = 1; n <= 10; n++) say(`message ${n}`, 'info')
    const m = mount()
    expect(shown(m)).toHaveLength(4)
    expect(shown(m)).not.toContain('The export failed')
    vi.advanceTimersByTime(NOTICE_STAYS_MS)
    expect(shown(m)).toEqual(['The export failed'])
    vi.advanceTimersByTime(NOTICE_STAYS_MS * 10)
    expect(shown(m)).toEqual(['The export failed'])
  })

  it('read, then pushed off by newer ones: it does not come back when they go', () => {
    say('read already', 'info')
    const m = mount()
    vi.advanceTimersByTime(6000)
    for (const n of [1, 2, 3, 4]) say(`newer ${n}`, 'info')
    expect(shown(m)).not.toContain('read already')
    for (let second = 0; second < 20; second++) {
      vi.advanceTimersByTime(1000)
      expect(shown(m)).not.toContain('read already')
    }
    expect(shown(m)).toEqual([])
  })

  it('pushed off from under the pointer: it is not held for ever by a pointer that is no longer on it', () => {
    say('under the pointer', 'info')
    const m = mount()
    fire(m, row(m, 'under the pointer'), 'onPointerEnter')
    for (const n of [1, 2, 3, 4]) say(`newer ${n}`, 'info')
    m.render()
    vi.advanceTimersByTime(NOTICE_STAYS_MS)
    m.render()
    vi.advanceTimersByTime(NOTICE_STAYS_MS)
    expect(shown(m)).toEqual([])
  })

  it('is timed on its own: one that came later, or an error beside it, is not taken with it', () => {
    say('first', 'info')
    const m = mount()
    vi.advanceTimersByTime(5000)
    say('second', 'info')
    say('failed', 'error')
    expect(shown(m)).toEqual(['first', 'second', 'failed'])
    vi.advanceTimersByTime(3000)
    expect(shown(m)).toEqual(['second', 'failed'])
    vi.advanceTimersByTime(5000)
    expect(shown(m)).toEqual(['failed'])
  })

  it('leaves no timer behind when its X was pressed first', () => {
    say('Saved', 'info')
    const m = mount()
    expect(vi.getTimerCount()).toBe(1)
    fire(m, m.all().find((el) => el.type === 'button')!, 'onClick')
    m.render()
    expect(vi.getTimerCount()).toBe(0)
  })
})
