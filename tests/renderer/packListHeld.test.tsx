import { describe, expect, it, vi } from 'vitest'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { PACK_COMING_SOON_LABEL, type PackListing } from '@shared/assets/pack'

/*
 * The pack list with held packs (2026-12-16): each reads Coming soon on a
 * button that cannot be pressed, and a list with nothing on offer but held
 * or unreleased packs says so once, under it, as it does for unreleased ones.
 * Rendered over a plain-selector stand-in for the pack store, as
 * tests/renderer/libraryPacksOpen.test.tsx renders the Library.
 */

const stand = vi.hoisted(() => ({ packs: [] as unknown[], failed: new Map<string, string>() }))

vi.mock('../../src/renderer/src/packs', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../src/renderer/src/packs')>()
  const usePacks = (select: (s: unknown) => unknown) =>
    select({ ...real.usePacks.getState(), packs: stand.packs, loaded: true, loading: false, error: null, inFlight: new Map(), failed: stand.failed })
  return { ...real, usePacks }
})

const { PackList } = await import('../../src/renderer/src/components/PackList')

const pack = (id: string, state: PackListing['state']): PackListing => ({
  id,
  name: `Pack ${id}`,
  summary: `summary ${id}`,
  group: 'stickers',
  version: 1,
  url: `https://downloads.3dit.meme/packs/${id}.tar.gz`,
  sha256: 'a'.repeat(64),
  bytes: 1_000_000,
  state
})

const NONE = 'None have been released yet.'

function render(packs: PackListing[], failed: [string, string][] = []): string {
  stand.packs = packs
  stand.failed = new Map(failed)
  return renderToStaticMarkup(createElement(PackList))
}

describe('held packs in the list', () => {
  it('read Coming soon on a disabled button', () => {
    const html = render([pack('stickers-a', { kind: 'held' })])
    expect(html).toMatch(new RegExp(`<button disabled=""[^>]*>${PACK_COMING_SOON_LABEL}</button>`))
  })

  it('with nothing else on offer, the list says none have been released', () => {
    expect(render([pack('stickers-a', { kind: 'held' }), pack('stickers-b', { kind: 'unpublished' })])).toContain(NONE)
    expect(render([pack('stickers-a', { kind: 'held' })])).toContain(NONE)
  })

  it('beside a pack that can be got, it does not', () => {
    expect(render([pack('stickers-a', { kind: 'held' }), pack('library', { kind: 'available' })])).not.toContain(NONE)
  })

  it('a stored failure on a held row leaves its summary plain, not red', () => {
    const html = render([pack('stickers-a', { kind: 'held' })], [['stickers-a', 'the old failure']])
    expect(html).toContain('summary stickers-a')
    expect(html).not.toContain('the old failure')
    expect(html).not.toContain('text-red-800')
  })

  it('a failed Remove of an installed held pack shows its reason, in red', () => {
    const html = render([pack('stickers-a', { kind: 'installed', version: 1, held: true })], [['stickers-a', 'The file is in use.']])
    expect(html).toMatch(/text-red-800[^>]*>The file is in use\.<\/div>/)
    expect(html).toMatch(/<button[^>]*>.*Remove<\/button>/)
  })

  it('a failure on a pack that can be got still reads red, as before', () => {
    const html = render([pack('library', { kind: 'available' })], [['library', 'The download stopped.']])
    expect(html).toMatch(/text-red-800[^>]*>The download stopped\.<\/div>/)
  })
})
