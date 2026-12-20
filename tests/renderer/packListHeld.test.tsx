import { describe, expect, it, vi } from 'vitest'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { BUILT_IN_MANIFEST, HELD_PACK_IDS, heldPacksName, PACK_COMING_SOON_LABEL, PACK_HELD_INSTALLED, PACK_REFRESH_LABEL, type PackListing } from '@shared/assets/pack'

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

  it('a stored failure on a held row is never drawn, nor red', () => {
    // Since Round 8 (item 3) a held row is the folded one: its line is the held packs' names, not a summary.
    const html = render([pack('stickers-a', { kind: 'held' })], [['stickers-a', 'the old failure']])
    expect(html).toContain('>Pack stickers-a</div>')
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

/*
 * The held packs not on disk fold into ONE row (fine-tuning Round 8, item 3):
 * eleven identical Coming soon rows sat above the library's tiles. Its name
 * counts them by kind, its line names them, and its one button is the same
 * disabled Coming soon. By state: an installed held pack keeps its own row
 * with Remove, a released one is no longer held.
 */
describe('the held packs fold into one row', () => {
  const COMING_SOON = new RegExp(`<button disabled=""[^>]*>${PACK_COMING_SOON_LABEL}</button>`, 'g')
  const comingSoon = (html: string): number => [...html.matchAll(COMING_SOON)].length
  const listed = (state: (id: string) => PackListing['state']): PackListing[] =>
    BUILT_IN_MANIFEST.packs.map((p) => ({ ...p, state: state(p.id) }) as PackListing)
  const today = listed((id) => (HELD_PACK_IDS.has(id) ? { kind: 'held' } : { kind: 'available' }))

  it('eleven held packs and the library: one Coming soon row, named by its count', () => {
    const html = render(today)
    expect(comingSoon(html)).toBe(1)
    expect(html).toContain('>10 sticker packs and 1 sound pack</div>')
    // Its line names them all, joined, clamped, with the whole list as its title.
    const names = BUILT_IN_MANIFEST.packs.filter((p) => HELD_PACK_IDS.has(p.id)).map((p) => p.name)
    for (const name of names) expect(html, name).toContain(name.replace(/&/g, '&amp;'))
    expect(html).toMatch(/line-clamp-2[^>]*>Meme sound effects, /)
    // No held pack's own summary (the meme sounds' carried an em dash).
    for (const p of BUILT_IN_MANIFEST.packs.filter((p) => HELD_PACK_IDS.has(p.id))) expect(html, p.id).not.toContain(p.summary.replace(/&/g, '&amp;'))
    // The library keeps its own row and its Get.
    expect(html).toMatch(/<button[^>]*>.*Get · \d+ MB<\/button>/)
  })

  it('names one held pack alone in the singular, and two of a kind in the plural', () => {
    expect(heldPacksName([pack('stickers-a', { kind: 'held' })])).toBe('1 sticker pack')
    expect(heldPacksName([{ ...pack('sfx-a', { kind: 'held' }), group: 'sounds' }, { ...pack('sfx-b', { kind: 'held' }), group: 'sounds' }])).toBe('2 sound packs')
    expect(heldPacksName([pack('a', { kind: 'held' }), { ...pack('b', { kind: 'held' }), group: 'sounds' }, pack('c', { kind: 'held' })])).toBe('2 sticker packs and 1 sound pack')
    expect(render([pack('stickers-a', { kind: 'held' })])).toContain('>1 sticker pack</div>')
  })

  it('with none held, there is no folded row', () => {
    const html = render(listed(() => ({ kind: 'available' })))
    expect(comingSoon(html)).toBe(0)
    expect(html).not.toContain('sticker pack')
  })

  it('an installed held pack keeps its own row with Remove, and is not counted in the fold', () => {
    const one = BUILT_IN_MANIFEST.packs.find((p) => p.id.startsWith('stickers-'))!
    const html = render(listed((id) => (id === one.id ? { kind: 'installed', version: 2, held: true } : HELD_PACK_IDS.has(id) ? { kind: 'held' } : { kind: 'available' })))
    expect(comingSoon(html)).toBe(1)
    expect(html).toContain('>9 sticker packs and 1 sound pack</div>')
    expect(html).toContain(`>${one.name.replace(/&/g, '&amp;')}</div>`)
    expect(html).toContain(PACK_HELD_INSTALLED)
    expect(html).toMatch(/<button[^>]*>.*Remove<\/button>/)
  })

  it('a released pack is no longer held: its own row, its own Get', () => {
    const one = BUILT_IN_MANIFEST.packs.find((p) => p.id === 'sfx-meme-sounds')!
    const html = render(listed((id) => (id === one.id || !HELD_PACK_IDS.has(id) ? { kind: 'available' } : { kind: 'held' })))
    expect(html).toContain('>10 sticker packs</div>')
    expect(html).toContain(`>${one.name}</div>`)
    expect(comingSoon(html)).toBe(1)
  })
})

describe('the refresh button', () => {
  it('says what it does, as its title and its name, from one constant (Round 8, item 17)', () => {
    const html = render([pack('library', { kind: 'available' })])
    expect(PACK_REFRESH_LABEL).toBe('Check which packs are available')
    const refresh = [...html.matchAll(/<button[^>]*title="([^"]*)"[^>]*aria-label="([^"]*)"[^>]*>/g)]
    expect(refresh).toHaveLength(1)
    expect(refresh[0][1]).toBe(PACK_REFRESH_LABEL)
    expect(refresh[0][2]).toBe(PACK_REFRESH_LABEL)
  })
})
