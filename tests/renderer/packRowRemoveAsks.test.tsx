import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { isValidElement, type ReactNode } from 'react'
import { PACK_REMOVE_ASK, PACK_REMOVE_ASK_HELD, type PackListing } from '@shared/assets/pack'

/*
 * Remove asks first, in the row (fine-tuning Round 8, item 8): a press on
 * Remove deleted the pack at once, and clips made from its files went
 * missing with nothing said. Now the row asks, with "Remove it" and "Keep
 * it" (the Media pool's and Settings' words), and only "Remove it" removes.
 * The question is the row's own state: nothing reaches a store or a project.
 *
 * PackRow is called as a function, its one useState stood in for (the
 * question shown or not), and its buttons pressed from the elements it
 * returns, as tests/renderer/libraryPacksRefresh.test.tsx presses the
 * Library's.
 */

const stand = vi.hoisted(() => ({
  asking: false,
  setters: [] as unknown[],
  remove: null as unknown as ReturnType<typeof import('vitest').vi.fn>,
  install: null as unknown as ReturnType<typeof import('vitest').vi.fn>,
  cancel: null as unknown as ReturnType<typeof import('vitest').vi.fn>
}))

vi.mock('react', async (importOriginal) => {
  const real = await importOriginal<typeof import('react')>()
  return {
    ...real,
    useState: (initial: unknown) => [initial === false ? stand.asking : initial, (next: unknown) => void stand.setters.push(next)],
    useEffect: () => undefined
  }
})

vi.mock('../../src/renderer/src/packs', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../src/renderer/src/packs')>()
  const usePacks = (select: (s: unknown) => unknown) =>
    select({ ...real.usePacks.getState(), remove: stand.remove, install: stand.install, cancel: stand.cancel })
  return { ...real, usePacks }
})

const { PackRow } = await import('../../src/renderer/src/components/PackList')

type Host = { type: string; props: Record<string, unknown> }
const hostsOf = (node: ReactNode): Host[] => {
  if (Array.isArray(node)) return node.flatMap((n) => hostsOf(n as ReactNode))
  if (!isValidElement(node)) return []
  const props = node.props as Record<string, unknown> & { children?: ReactNode }
  const own = typeof node.type === 'string' ? [{ type: node.type, props }] : []
  return [...own, ...hostsOf(props.children)]
}
const textOf = (node: unknown): string =>
  Array.isArray(node) ? node.map(textOf).join('') : typeof node === 'string' || typeof node === 'number' ? String(node) : ''

const pack = (state: PackListing['state']): PackListing => ({
  id: 'library',
  name: 'Asset library',
  summary: 'fonts',
  group: 'library',
  version: 2,
  url: 'https://downloads.3dit.meme/packs/assets-v2/library.tar.gz',
  sha256: 'a'.repeat(64),
  bytes: 1_000_000,
  state
})

function drawn(listing: PackListing, asking: boolean): { buttons: Host[]; text: string } {
  stand.asking = asking
  const tree = (PackRow as (props: { pack: PackListing; inFlight: null; error: null }) => ReactNode)({ pack: listing, inFlight: null, error: null })
  const hosts = hostsOf(tree)
  return { buttons: hosts.filter((h) => h.type === 'button'), text: hosts.map((h) => textOf(h.props.children)).join('|') }
}
const named = (buttons: Host[], words: string): Host[] => buttons.filter((b) => textOf(b.props.children) === words)
const press = (button: Host): void => (button.props.onClick as (e: { detail: number }) => void)({ detail: 1 })

beforeEach(() => {
  stand.setters = []
  stand.remove = vi.fn(async () => undefined)
  stand.install = vi.fn(async () => undefined)
  stand.cancel = vi.fn(async () => undefined)
})

describe('Remove on a pack row', () => {
  it('asks first and removes nothing', () => {
    const { buttons, text } = drawn(pack({ kind: 'installed', version: 2 }), false)
    expect(text).not.toContain(PACK_REMOVE_ASK)
    const remove = named(buttons, 'Remove')
    expect(remove).toHaveLength(1)
    press(remove[0])
    expect(stand.remove).not.toHaveBeenCalled()
    expect(stand.setters).toEqual([true])
  })

  it('then shows the question with Remove it and Keep it, and no Remove', () => {
    const { buttons, text } = drawn(pack({ kind: 'installed', version: 2 }), true)
    expect(text).toContain(PACK_REMOVE_ASK)
    expect(PACK_REMOVE_ASK).toBe('Remove this pack? Clips made from its files may go missing.')
    expect(named(buttons, 'Remove it')).toHaveLength(1)
    expect(named(buttons, 'Keep it')).toHaveLength(1)
    expect(named(buttons, 'Remove')).toHaveLength(0)
  })

  it('Keep it leaves the pack and puts the row back', () => {
    const { buttons } = drawn(pack({ kind: 'installed', version: 2 }), true)
    press(named(buttons, 'Keep it')[0])
    expect(stand.remove).not.toHaveBeenCalled()
    expect(stand.setters).toEqual([false])
  })

  it('Remove it removes the pack, once', () => {
    const { buttons } = drawn(pack({ kind: 'installed', version: 2 }), true)
    press(named(buttons, 'Remove it')[0])
    expect(stand.remove.mock.calls).toEqual([['library']])
    expect(stand.setters).toEqual([false])
  })

  it('an installed held pack asks its own question: it cannot be downloaded again until released', () => {
    const { text } = drawn(pack({ kind: 'installed', version: 2, held: true }), true)
    expect(text).toContain(PACK_REMOVE_ASK_HELD)
    expect(PACK_REMOVE_ASK_HELD).toBe('Remove this pack? It cannot be downloaded again until it is released.')
    expect(text).not.toContain(PACK_REMOVE_ASK)
  })

  it('a row that is no longer a Remove (a download started) draws no question, whatever was asked', () => {
    const { buttons, text } = drawn(pack({ kind: 'available' }), true)
    expect(text).not.toContain(PACK_REMOVE_ASK)
    expect(named(buttons, 'Remove it')).toHaveLength(0)
    press(buttons[0])
    expect(stand.install.mock.calls).toEqual([['library']])
  })

  it('the questions hold no em dash and never the old name', () => {
    for (const q of [PACK_REMOVE_ASK, PACK_REMOVE_ASK_HELD]) {
      expect(q).not.toMatch(/\u2014/)
      expect(q).not.toMatch(/forge/i)
    }
  })
})

describe('the first-run setup card', () => {
  it('draws the library with this same row, so its Remove asks too', () => {
    const source = readFileSync(join(__dirname, '../../src/renderer/src/components/SetupScreen.tsx'), 'utf8')
    expect([...source.matchAll(/import \{[^}]*\bPackRow\b[^}]*\} from '\.\/PackList'/g)]).toHaveLength(1)
    expect([...source.matchAll(/<PackRow\b/g)]).toHaveLength(1)
  })
})
