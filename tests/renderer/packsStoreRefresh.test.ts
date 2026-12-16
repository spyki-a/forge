import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { PackListing } from '@shared/assets/pack'

/*
 * The pack store's loads (src/renderer/src/packs.ts), since the held packs
 * (2026-12-16): a refresh reads the owner's release file, so it is only ever
 * a press, and a press is not lost to a load already running. A refresh asked
 * for during a load runs when that load ends; a plain load asked for during
 * one is answered by it. After an install the person pressed, the list is
 * read again as a refresh.
 */

vi.mock('../../src/renderer/src/catalog', () => ({
  useCatalog: { getState: () => ({ load: async () => undefined, loadTransitions: async () => undefined }) }
}))

const { usePacks } = await import('../../src/renderer/src/packs')

const listing = (id: string, kind: 'held' | 'available' | 'installed'): PackListing =>
  ({
    id,
    name: id,
    summary: id,
    group: 'stickers',
    version: 1,
    url: `https://downloads.3dit.meme/packs/${id}.tar.gz`,
    sha256: 'a'.repeat(64),
    bytes: 10,
    state: kind === 'installed' ? { kind, version: 1 } : { kind }
  }) as PackListing

let answers: Array<(packs: PackListing[]) => void> = []
const forge = {
  assetPacks: vi.fn(
    (_refresh: boolean) => new Promise<PackListing[]>((resolve) => answers.push(resolve))
  ),
  installAssetPack: vi.fn(async (id: string) => listing(id, 'installed')),
  cancelAssetPack: vi.fn(async () => undefined),
  removeAssetPack: vi.fn(async () => []),
  onPackProgress: vi.fn(() => () => undefined)
}

const settle = async (): Promise<void> => {
  for (let i = 0; i < 5; i++) await new Promise((resolve) => setTimeout(resolve, 0))
}

beforeEach(() => {
  answers = []
  for (const spy of Object.values(forge)) spy.mockClear()
  vi.stubGlobal('window', { forge })
  usePacks.setState({ ...usePacks.getInitialState(), inFlight: new Map(), failed: new Map() })
})
afterEach(() => {
  vi.unstubAllGlobals()
})

describe('a refresh pressed during a load', () => {
  it('runs when the running load ends, not dropped', async () => {
    const first = usePacks.getState().load()
    const pressed = usePacks.getState().load(true)
    expect(forge.assetPacks.mock.calls).toEqual([[false]])
    answers[0]([listing('stickers-a', 'held')])
    await settle()
    expect(forge.assetPacks.mock.calls).toEqual([[false], [true]])
    answers[1]([listing('stickers-a', 'available')])
    await Promise.all([first, pressed])
    await settle()
    expect(usePacks.getState().packs[0].state.kind).toBe('available')
    expect(usePacks.getState().loading).toBe(false)
  })

  it('a plain load during a load asks nothing more', async () => {
    const first = usePacks.getState().load(true)
    void usePacks.getState().load()
    answers[0]([])
    await first
    await settle()
    expect(forge.assetPacks.mock.calls).toEqual([[true]])
  })
})

describe('after an install the person pressed', () => {
  it('reads the list again as a refresh', async () => {
    await usePacks.getState().install('library')
    await settle()
    expect(forge.installAssetPack.mock.calls).toEqual([['library']])
    expect(forge.assetPacks.mock.calls).toEqual([[true]])
  })
})
