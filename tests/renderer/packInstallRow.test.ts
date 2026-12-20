import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { packButton, PACK_FINISHING_LABEL, type PackListing } from '@shared/assets/pack'

/*
 * One install, event by event, as the row draws it (fine-tuning Round 8,
 * item 11). Main sends its last event, progress 1 and "<name> installed",
 * and then rescans the library before its invoke answers; the renderer then
 * rescans the catalogue and tags the transitions, which takes seconds. The
 * row read Cancel with a full bar through all of it, and Cancel did nothing.
 * Now it reads Finishing… (pressable by nobody) once main says it is done,
 * and Remove as soon as main's answer lands, while the rescan still runs.
 * A failure and a cancel still clear the row.
 *
 * The real pack store over a stand-in bridge, as packsStoreRefresh.test.ts
 * runs it; the catalogue's rescan is a gate this test opens.
 */

const gate = vi.hoisted(() => ({ open: () => undefined as void, rescans: 0 }))

vi.mock('../../src/renderer/src/catalog', () => ({
  useCatalog: {
    getState: () => ({
      load: async () => undefined,
      loadTransitions: () =>
        new Promise<void>((resolve) => {
          gate.rescans++
          gate.open = resolve
        })
    })
  }
}))

const { usePacks } = await import('../../src/renderer/src/packs')

const LIBRARY: PackListing = {
  id: 'library',
  name: 'Asset library',
  summary: 'fonts',
  group: 'library',
  version: 2,
  url: 'https://downloads.3dit.meme/packs/assets-v2/library.tar.gz',
  sha256: 'a'.repeat(64),
  bytes: 1_000_000,
  state: { kind: 'available' }
}
const INSTALLED: PackListing = { ...LIBRARY, state: { kind: 'installed', version: 2 } }

let progress: (event: { id: string; progress: number | null; message: string }) => void = () => undefined
let answer: { resolve: (listing: PackListing) => void; reject: (err: Error) => void } = { resolve: () => undefined, reject: () => undefined }

const forge = {
  assetPacks: vi.fn(async () => [usePacks.getState().packs[0]]),
  installAssetPack: vi.fn(
    (_id: string) =>
      new Promise<PackListing>((resolve, reject) => {
        answer = { resolve, reject }
      })
  ),
  cancelAssetPack: vi.fn(async () => undefined),
  removeAssetPack: vi.fn(async () => []),
  onPackProgress: vi.fn((listener: typeof progress) => {
    progress = listener
    return () => undefined
  })
}

const settle = async (): Promise<void> => {
  for (let i = 0; i < 5; i++) await new Promise((resolve) => setTimeout(resolve, 0))
}

/** The library row's button as PackRow draws it from the store. */
function row(): ReturnType<typeof packButton> {
  const s = usePacks.getState()
  const pack = s.packs.find((p) => p.id === 'library')!
  return packButton(pack, pack.state, s.inFlight.get('library') ?? null, s.failed.get('library') ?? null)
}

beforeEach(() => {
  for (const spy of Object.values(forge)) spy.mockClear()
  gate.rescans = 0
  vi.stubGlobal('window', { forge })
  usePacks.setState({ ...usePacks.getInitialState(), packs: [LIBRARY], loaded: true, inFlight: new Map(), failed: new Map() })
  usePacks.getState().watch()
})
afterEach(() => {
  gate.open()
  vi.unstubAllGlobals()
})

describe('one install, as its row says it', () => {
  it('Cancel while it downloads, Finishing… once main says it is done, Remove when main answers, while the rescan still runs', async () => {
    const install = usePacks.getState().install('library')
    expect(row()).toMatchObject({ action: 'cancel', label: 'Cancel', busy: true })

    progress({ id: 'library', progress: 0, message: 'fetching Asset library' })
    progress({ id: 'library', progress: 0.5, message: 'fetching Asset library' })
    expect(row()).toMatchObject({ action: 'cancel', label: 'Cancel', progress: 0.5 })
    progress({ id: 'library', progress: null, message: 'checking what arrived' })
    progress({ id: 'library', progress: null, message: 'unpacking 25 of 400' })
    expect(row()).toMatchObject({ action: 'cancel', label: 'Cancel', progress: null })

    // main's last event: done, and main is rescanning. No Cancel that does nothing.
    progress({ id: 'library', progress: 1, message: 'Asset library installed' })
    expect(row()).toEqual({ action: null, label: PACK_FINISHING_LABEL, progress: 1, detail: 'Asset library installed', busy: true })
    expect(PACK_FINISHING_LABEL).toBe('Finishing…')

    // main answers: Remove at once, though the catalogue's rescan has not finished.
    answer.resolve(INSTALLED)
    await settle()
    expect(gate.rescans).toBe(1)
    expect(usePacks.getState().inFlight.has('library')).toBe(false)
    expect(row()).toMatchObject({ action: 'remove', label: 'Remove', busy: false })

    // A late event after the row stopped being busy brings nothing back.
    progress({ id: 'library', progress: 1, message: 'Asset library installed' })
    expect(row()).toMatchObject({ action: 'remove', label: 'Remove' })

    gate.open()
    await install
    expect(row()).toMatchObject({ action: 'remove', label: 'Remove', busy: false })
  })

  it('a failure still clears the row, and says why', async () => {
    const install = usePacks.getState().install('library')
    progress({ id: 'library', progress: 0.3, message: 'fetching Asset library' })
    answer.reject(new Error('Asset library could not be downloaded. Check the internet connection, then try again.'))
    await install
    expect(usePacks.getState().inFlight.has('library')).toBe(false)
    expect(row()).toMatchObject({
      action: 'install',
      label: 'Try again',
      busy: false,
      detail: 'Asset library could not be downloaded. Check the internet connection, then try again.'
    })
  })

  it('a cancel still clears the row and shows no failure', async () => {
    const install = usePacks.getState().install('library')
    progress({ id: 'library', progress: 0.3, message: 'fetching Asset library' })
    await usePacks.getState().cancel('library')
    answer.reject(new Error('Cancelled'))
    await install
    await settle()
    expect(usePacks.getState().inFlight.has('library')).toBe(false)
    expect(usePacks.getState().failed.has('library')).toBe(false)
    expect(forge.cancelAssetPack.mock.calls).toEqual([['library']])
  })
})
