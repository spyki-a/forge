import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createElement } from 'react'
import { BUILT_IN_MANIFEST, type PackListing } from '@shared/assets/pack'
import { fire, mountTree, wordsOf, type El, type Mounted } from './cardRunner'

/*
 * A double-click on a pack's row is one press (UI round 1, U46). Get turns
 * into Cancel in the same place the moment it is pressed, so the second click
 * of a double-click cancelled the download the first had started; Cancel turns
 * back into Get, and Remove into its question. The row takes the first click
 * of a burst alone; a key press (detail 0) works.
 *
 * The row runs for real over cardRunner.ts's hooks and the real packs store,
 * so what is counted here is what main is asked.
 */

vi.mock('react', async (original) => (await import('./cardRunner')).standInReact(await original<typeof import('react')>()))
vi.mock('../../src/renderer/src/packs', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../src/renderer/src/packs')>()
  const store = { ...real.usePacks }
  return { ...real, usePacks: Object.assign((select: (s: ReturnType<typeof store.getState>) => unknown) => select(store.getState()), store) }
})

const { PackList } = await import('../../src/renderer/src/components/PackList')
const { usePacks } = await import('../../src/renderer/src/packs')

const pack = (state: PackListing['state']): PackListing => ({ ...BUILT_IN_MANIFEST.packs[0], state }) as PackListing
const AVAILABLE = { kind: 'available' } as PackListing['state']
const INSTALLED = { kind: 'installed', version: 2 } as PackListing['state']

let main = { install: vi.fn(), cancel: vi.fn(), remove: vi.fn() }
beforeEach(() => {
  main = {
    install: vi.fn(() => new Promise(() => undefined)),
    cancel: vi.fn(async () => undefined),
    remove: vi.fn(() => new Promise(() => undefined))
  }
  vi.stubGlobal('window', {
    forge: {
      installAssetPack: main.install,
      cancelAssetPack: main.cancel,
      removeAssetPack: main.remove,
      onPackProgress: () => () => undefined
    }
  })
  usePacks.setState(usePacks.getInitialState())
})
afterEach(() => vi.unstubAllGlobals())

const list = (state: PackListing['state']): Mounted => {
  usePacks.setState({ loaded: true, packs: [pack(state)] })
  return mountTree(createElement(PackList))
}
/** The row's button that begins with this word: Get has its size after it. */
const named = (m: Mounted, word: string): El => {
  const found = m.all().filter((el) => el.type === 'button' && (wordsOf(el.props.children) === word || wordsOf(el.props.children).startsWith(`${word} `)))
  expect(found, word).toHaveLength(1)
  return found[0]
}
const tap = (m: Mounted, word: string, detail: number): void => {
  fire(m, named(m, word), 'onClick', { detail })
  // The store is not React's here: draw what it holds now.
  m.render()
}
const asked = (): number[] => [main.install, main.cancel, main.remove].map((f) => f.mock.calls.length)

describe('a double-click on a pack’s row is one press', () => {
  it('Get starts the download, and the click after it on Cancel stops nothing; a press of its own does', () => {
    const m = list(AVAILABLE)
    tap(m, 'Get', 1)
    tap(m, 'Cancel', 2)
    tap(m, 'Cancel', 3)
    expect(asked()).toEqual([1, 0, 0])
    tap(m, 'Cancel', 1)
    expect(asked()).toEqual([1, 1, 0])
  })

  it('and the click after a Cancel starts no download again', () => {
    const m = list(AVAILABLE)
    tap(m, 'Get', 2)
    expect(asked()).toEqual([0, 0, 0])
  })

  it('a key press works on both', () => {
    const m = list(AVAILABLE)
    tap(m, 'Get', 0)
    expect(asked()).toEqual([1, 0, 0])
    tap(m, 'Cancel', 0)
    expect(asked()).toEqual([1, 1, 0])
  })

  it.each([['Remove it', [0, 0, 1]], ['Keep it', [0, 0, 0]]] as const)('Remove asks, and the click after it does not answer: %s waits for a press of its own', (answer, then) => {
    const m = list(INSTALLED)
    tap(m, 'Remove', 1)
    tap(m, answer, 2)
    expect(asked()).toEqual([0, 0, 0])
    // Still asking.
    named(m, 'Remove it')
    named(m, 'Keep it')
    tap(m, answer, 1)
    expect(asked()).toEqual(then)
    // Answered: the row is back, and the click after the answer asks nothing again.
    tap(m, 'Remove', 2)
    named(m, 'Remove')
  })

  it.each([['Remove it', [0, 0, 1]], ['Keep it', [0, 0, 0]]] as const)('a key press asks, and answers %s', (answer, then) => {
    const m = list(INSTALLED)
    tap(m, 'Remove', 0)
    tap(m, answer, 0)
    expect(asked()).toEqual(then)
    named(m, 'Remove')
  })
})
