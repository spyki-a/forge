import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { HELD_PACK_IDS, PACK_HELD } from '@shared/assets/pack'

/*
 * The harness bridge's packs (src/renderer/src/harness/bridge.ts) since the
 * held packs (2026-12-16): still its two packs, and its fake install refuses
 * a held id as main does, with the same sentence, before anything moves.
 */

type Bridge = {
  assetPacks: (refresh: boolean) => Promise<{ id: string; state: { kind: string } }[]>
  installAssetPack: (id: string) => Promise<unknown>
  removeAssetPack: (id: string) => Promise<{ id: string; state: { kind: string } }[]>
}
let bridge: Bridge

beforeEach(async () => {
  vi.resetModules()
  vi.stubGlobal('window', {})
  const mod = await import('../../src/renderer/src/harness/bridge')
  mod.installHarnessBridge()
  bridge = (window as unknown as { forge: Bridge }).forge
})

describe('the harness’s packs', () => {
  it('are still its two, and no held one among them', async () => {
    const listed = await bridge.assetPacks(false)
    expect(listed.map((p) => p.id)).toEqual(['library', 'stickers-telugu'])
    expect(listed.map((p) => p.state.kind)).toEqual(['available', 'unpublished'])
  })

  it('refuse a held id as main does', async () => {
    for (const id of HELD_PACK_IDS) await expect(bridge.installAssetPack(id), id).rejects.toThrow(PACK_HELD)
  })

  it('a held id removed is held again, as main lists it, and the library is available again', async () => {
    /*
     * Neither of the harness's two packs is held (they are kept as they were),
     * so the fake remove's held branch is read from its source: the remove
     * handler, sliced whole, maps a held id to held and anything else to
     * available. The library's half is pressed for real.
     */
    const source = readFileSync(join(__dirname, '..', '..', 'src', 'renderer', 'src', 'harness', 'bridge.ts'), 'utf8')
    const opens = [...source.matchAll(/removeAssetPack: async \(id: string\) => \{/g)]
    expect(opens).toHaveLength(1)
    const body = source.slice(opens[0].index!, source.indexOf('\n    },', opens[0].index!))
    expect(body).toContain("pack.state = HELD_PACK_IDS.has(id) ? { kind: 'held' } : { kind: 'available' }")
    const listed = await bridge.removeAssetPack('library')
    expect(listed.find((p) => p.id === 'library')!.state.kind).toBe('available')
  })
})
