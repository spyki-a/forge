import { basename } from 'node:path'
import { describe, expect, it } from 'vitest'
import { BUILT_IN_MANIFEST, isPublished } from '@shared/assets/pack'

/*
 * The twelve packs' addresses, moved off GitHub (the owner's decision of
 * 2026-12-08: the repositories go private after the launch, so the app must
 * need nothing of the owner's there). Each pack is now on the owner's own
 * storage, https://downloads.3dit.meme/packs/<the release it was cut as>/
 * <the same file name>: THE SAME FILES, so not one checksum or size moved.
 *
 * The values below are copied from BUILT_IN_MANIFEST at 4baaa71, when the
 * packs were still GitHub release assets on spyki-a/forge-assets. A later
 * edit that changes a checksum or a size without a version bump fails here;
 * one that bumps the version fails here too, and must be read and carried
 * over on purpose.
 */

const HOST = 'downloads.3dit.meme'

/** id, the release and file under /packs/, version, sha256, bytes: as at 4baaa71. */
const AT_4BAAA71: [string, string, number, string, number][] = [
  ['library', 'assets-v2/library.tar.gz', 2, '63a1055f70a44bcfaf0b59f93f863a9f0350d33dcabe5619e36d7438ef0251d0', 54_609_954],
  ['sfx-meme-sounds', 'stickers-v1/sfx-meme-sounds.tar.gz', 1, '76423d63302de9ea7a4d06a8d63140450ca997e6e7b00ffe509679596b8007e4', 6_642_078],
  ['stickers-epic-fails-accidents', 'stickers-v1/stickers-epic-fails-accidents.tar.gz', 2, '942e1724bbc19ecf4c7f378d62ff2670a750549683d3847b92f46adb901870a7', 22_738_791],
  ['stickers-global-editing-memes', 'stickers-v1/stickers-global-editing-memes.tar.gz', 2, 'd44e454ef1359a28cf032ceee70136210af2a86d3d574731c79aee454a4abfb0', 26_997_473],
  ['stickers-global-memes-and-streamers-2025-2026', 'stickers-v1/stickers-global-memes-and-streamers-2025-2026.tar.gz', 2, '59e9dece2d8af1e5d08d1c4e24f72cd6636e52eb643142e2d51bb1192e46da5b', 23_729_039],
  ['stickers-hindi-meme-punchlines', 'stickers-v1/stickers-hindi-meme-punchlines.tar.gz', 2, '41612d8ddfdefcdb89c7a555af5654f803acac6d28e341b4fe14e6d19812af60', 20_253_784],
  ['stickers-indian-media-and-tv-debates', 'stickers-v1/stickers-indian-media-and-tv-debates.tar.gz', 2, 'e29ea240d4e8f721a5956ac22fe15b554c3911d3532641a69cbf47b105ffe5c8', 19_729_171],
  ['stickers-indian-standup-and-reality-tv', 'stickers-v1/stickers-indian-standup-and-reality-tv.tar.gz', 2, '2e2c8d40eea52d90016f18ae73e83aa85d3759119f6f8a73967c6adc39264828', 23_643_025],
  ['stickers-middle-eastern-and-global-culture', 'stickers-v1/stickers-middle-eastern-and-global-culture.tar.gz', 2, 'dcd694c760e445c5e9bf51d02b92a39597d76def5aacc361e7515688e07bc067', 31_228_993],
  ['stickers-spongebob-cutaways', 'stickers-v1/stickers-spongebob-cutaways.tar.gz', 2, '4cccd0923960fce996e6395983b2c6dc2755f1c7494abbaff25c8bc84b3e9c32', 438_123],
  ['stickers-tech-and-business-titans', 'stickers-v1/stickers-tech-and-business-titans.tar.gz', 2, '27e821242a662d8ee5908136cabce04affcad8a30e0ba9aba3d14a8c2ed1dc89', 16_983_431],
  ['stickers-telugu-memes-and-punchlines', 'stickers-v1/stickers-telugu-memes-and-punchlines.tar.gz', 2, 'bc7d384f53f3cae0fd8cc724e09e0a6aa94c72473b614b8549d28e1c450ecf10', 39_841_798]
]

const packs = BUILT_IN_MANIFEST.packs

describe('the packs’ addresses, on the owner’s own storage', () => {
  it('lists the same twelve packs as before, by id', () => {
    expect(AT_4BAAA71).toHaveLength(12)
    expect(packs.map((p) => p.id).sort()).toEqual(AT_4BAAA71.map(([id]) => id).sort())
  })

  it('every pack is https, on downloads.3dit.meme exactly, under /packs/, with nothing after the path', () => {
    for (const pack of packs) {
      const url = new URL(pack.url)
      expect(url.href, pack.id).toBe(pack.url)
      expect(url.protocol, pack.id).toBe('https:')
      expect(url.host, pack.id).toBe(HOST)
      expect(url.username + url.password + url.port + url.search + url.hash, pack.id).toBe('')
      expect(url.pathname.startsWith('/packs/'), pack.id).toBe(true)
      expect(isPublished(pack), pack.id).toBe(true)
    }
  })

  it('every pack keeps its release and file name, its version, its sha256 and its size', () => {
    for (const [id, path, version, sha256, bytes] of AT_4BAAA71) {
      const pack = packs.find((p) => p.id === id)!
      expect(pack.url, id).toBe(`https://${HOST}/packs/${path}`)
      // A name, so its basename: the file is the one that was published, by name.
      expect(basename(new URL(pack.url).pathname), id).toBe(basename(path))
      expect(pack.version, id).toBe(version)
      expect(pack.sha256, id).toBe(sha256)
      expect(pack.bytes, id).toBe(bytes)
    }
  })

  it('names no GitHub host for any pack', () => {
    for (const pack of packs) expect(pack.url, pack.id).not.toMatch(/github/i)
  })
})
