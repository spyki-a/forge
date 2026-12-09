import { mkdir, mkdtemp, readdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { BUILT_IN_MANIFEST, type Pack } from '@shared/assets/pack'

/*
 * The packs' requests, against a stand-in fetch (no network, a temp userData).
 *
 * Since 2026-12-08 the packs are on the owner's storage, downloads.3dit.meme,
 * which answers 200 itself: nothing there redirects, so main follows no
 * redirect for a pack or for the manifest beside it (it followed any while
 * the packs were GitHub release assets), sends no credentials, and reads no
 * more of an answer than the pack's published size. The checksum still
 * decides what is unpacked (tests/integration/assetPackInstall.int.test.ts).
 */

let userData = ''
let packs: typeof import('../src/main/assets/packs')

beforeAll(async () => {
  userData = await mkdtemp(join(tmpdir(), 'forge-packfetch-'))
  process.env.FORGE_TEST_USERDATA = userData
  packs = await import('../src/main/assets/packs')
})

afterEach(() => {
  vi.unstubAllGlobals()
})

afterAll(async () => {
  delete process.env.FORGE_TEST_USERDATA
  await rm(userData, { recursive: true, force: true })
})

const PACK: Pack = {
  id: 'library',
  name: 'Asset library',
  summary: 'fonts',
  group: 'library',
  version: 1,
  url: 'https://downloads.3dit.meme/packs/assets-v2/library.tar.gz',
  sha256: 'b'.repeat(64),
  bytes: 1000
}

/** A stand-in fetch that records each call and answers with `answer`. */
function standIn(answer: () => Response): { calls: { url: string; init: RequestInit | undefined }[] } {
  const calls: { url: string; init: RequestInit | undefined }[] = []
  vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
    calls.push({ url: String(url), init })
    return answer()
  })
  return { calls }
}

describe('a pack’s download', () => {
  it('asks the pack’s own address, refusing a redirect, with no credentials', async () => {
    const { calls } = standIn(() => new Response(new Uint8Array(10), { status: 200 }))
    await expect(packs.installPack(PACK)).rejects.toThrow(/checksum/)
    expect(calls).toHaveLength(1)
    expect(calls[0].url).toBe(PACK.url)
    expect(calls[0].init?.redirect).toBe('error')
    expect(calls[0].init?.credentials).toBe('omit')
    // The time limit and the cancel still ride on the signal.
    expect(calls[0].init?.signal).toBeInstanceOf(AbortSignal)
  })

  it('a redirect fails the install and writes nothing', async () => {
    // What Node's fetch does with redirect: 'error' and a 302: it throws.
    vi.stubGlobal('fetch', async (_url: string, init?: RequestInit) => {
      if (init?.redirect === 'error') throw new TypeError('fetch failed', { cause: new Error('unexpected redirect') })
      return new Response(new Uint8Array(10), { status: 200 })
    })
    await expect(packs.installPack(PACK)).rejects.toThrow(/fetch failed/)
    expect((await readdir(userData)).filter((n) => n !== 'logs')).toEqual([])
  })

  it('reads no further than the pack’s published size, then refuses on the checksum', async () => {
    const CHUNK = 100
    let handedOut = 0
    standIn(
      () =>
        new Response(
          // An answer that never ends: only the cap can stop the read.
          new ReadableStream<Uint8Array>({
            pull(controller) {
              handedOut += CHUNK
              controller.enqueue(new Uint8Array(CHUNK))
              if (handedOut > 1_000_000) controller.close()
            }
          }),
          { status: 200 }
        )
    )
    await expect(packs.installPack(PACK)).rejects.toThrow(/did not match its published checksum/)
    // At most the size plus a chunk read, and a chunk the stream had queued ahead.
    expect(handedOut).toBeLessThanOrEqual(PACK.bytes + 3 * CHUNK)
  })

  it('a file of the published size reaches the unpacking', async () => {
    const { createHash } = await import('node:crypto')
    const body = new Uint8Array(PACK.bytes).fill(7)
    const sha256 = createHash('sha256').update(body).digest('hex')
    standIn(() => new Response(body, { status: 200 }))
    // Past the checksum (so all of it was read), to the unpacking, which a run of 7s is not.
    await expect(packs.installPack({ ...PACK, sha256 })).rejects.not.toThrow(/checksum/)
  })

  it('an answer with no body to stream is refused, never read whole some other way', async () => {
    // Node's fetch gives a 200 a body; this is the shape it would take if not.
    const arrayBuffer = vi.fn(async () => new ArrayBuffer(10 * PACK.bytes))
    vi.stubGlobal('fetch', async () => ({ ok: true, status: 200, headers: new Headers(), body: null, arrayBuffer }))
    await expect(packs.installPack(PACK)).rejects.toThrow('Asset library could not be fetched (200)')
    expect(arrayBuffer).not.toHaveBeenCalled()
  })

  it('a refusal by status names the status, as before', async () => {
    standIn(() => new Response(null, { status: 404 }))
    await expect(packs.installPack(PACK)).rejects.toThrow('Asset library could not be fetched (404)')
  })
})

describe('the pack list’s refresh', () => {
  it('asks manifest.json beside the library, on downloads.3dit.meme, refusing a redirect, with no credentials', async () => {
    expect(packs.manifestAddress()).toBe('https://downloads.3dit.meme/packs/assets-v2/manifest.json')
    const { calls } = standIn(() => new Response(null, { status: 404 }))
    const listed = await packs.listPacks({ refresh: true })
    expect(calls).toHaveLength(1)
    expect(calls[0].url).toBe(packs.manifestAddress())
    expect(calls[0].init?.redirect).toBe('error')
    expect(calls[0].init?.credentials).toBe('omit')
    // A 404 leaves the built-in list standing.
    expect(listed.map((p) => p.id)).toEqual(BUILT_IN_MANIFEST.packs.map((p) => p.id))
  })

  it('without a refresh asks nothing', async () => {
    const { calls } = standIn(() => new Response(null, { status: 500 }))
    await packs.listPacks()
    expect(calls).toEqual([])
  })
})

describe('a pack installed from its old address', () => {
  afterEach(async () => {
    await rm(packs.packRoot(), { recursive: true, force: true })
  })

  it('still reads as installed once its url moves: the receipt is keyed by id and holds no url', async () => {
    // The receipt installPack writes, as a build before 2026-12-08 wrote it
    // for a pack fetched from GitHub: id, version, time, count; no address.
    const dir = join(packs.packRoot(), '.packs')
    await mkdir(dir, { recursive: true })
    for (const pack of BUILT_IN_MANIFEST.packs) {
      const receipt = { id: pack.id, version: pack.version, installedAt: '2026-12-01T00:00:00.000Z', files: 1 }
      await writeFile(join(dir, `${pack.id}.json`), JSON.stringify(receipt))
    }
    const listed = await packs.listPacks()
    expect(listed.length).toBe(BUILT_IN_MANIFEST.packs.length)
    for (const p of listed) {
      expect(p.url.startsWith('https://downloads.3dit.meme/packs/')).toBe(true)
      expect(p.state).toEqual({ kind: 'installed', version: p.version })
    }
  })
})
