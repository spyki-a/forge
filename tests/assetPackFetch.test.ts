import { mkdir, mkdtemp, readdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { BUILT_IN_MANIFEST, HELD_PACK_IDS, PACK_HELD, PACK_RELEASE_ADDRESS, packNotDownloaded, packNotNow, type Pack } from '@shared/assets/pack'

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

beforeEach(() => {
  // main's last release answer is module state: every test starts held, whatever ran before it.
  packs.resetReleasedForTests()
})

afterEach(() => {
  vi.unstubAllGlobals()
  vi.useRealTimers()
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
    // Main's own sentence since Round 8 (item 15), the fetch's failure kept as its cause.
    await expect(packs.installPack(PACK)).rejects.toThrow(packNotDownloaded('Asset library'))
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
    await expect(packs.installPack(PACK)).rejects.toThrow(packNotNow('Asset library'))
    expect(arrayBuffer).not.toHaveBeenCalled()
  })

  it('a refusal by status says it could not be downloaded right now (Round 8, item 15: the status read as "Something went wrong")', async () => {
    standIn(() => new Response(null, { status: 404 }))
    await expect(packs.installPack(PACK)).rejects.toThrow(packNotNow('Asset library'))
  })
})

/** A 200 answering `body` as the release file. */
const file = (body: unknown): (() => Response) => () => new Response(JSON.stringify(body), { status: 200 })

const HELD = [...HELD_PACK_IDS]
const stateOf = (listed: { id: string; state: { kind: string } }[], id: string): string => listed.find((p) => p.id === id)!.state.kind

describe('the pack list’s refresh: the owner’s release file', () => {
  it('asks exactly the release file, once, refusing a redirect, with no credentials, and nothing else', async () => {
    const { calls } = standIn(() => new Response(null, { status: 404 }))
    const listed = await packs.listPacks({ refresh: true })
    expect(calls).toHaveLength(1)
    expect(calls[0].url).toBe(PACK_RELEASE_ADDRESS)
    expect(calls[0].url).toBe('https://downloads.3dit.meme/packs/released.json')
    expect(calls[0].init?.redirect).toBe('error')
    expect(calls[0].init?.credentials).toBe('omit')
    expect(calls[0].init?.signal).toBeInstanceOf(AbortSignal)
    // Always the built-in list.
    expect(listed.map((p) => p.id)).toEqual(BUILT_IN_MANIFEST.packs.map((p) => p.id))
  })

  it('without a refresh asks nothing, and every held pack reads held', async () => {
    const { calls } = standIn(() => new Response(null, { status: 500 }))
    const listed = await packs.listPacks()
    expect(calls).toEqual([])
    for (const id of HELD) expect(stateOf(listed, id), id).toBe('held')
    expect(stateOf(listed, 'library')).toBe('available')
  })

  it('a 2xx releases what it names; the list without a refresh then shows the same', async () => {
    standIn(file({ released: [HELD[0], HELD[1], 'library', 'stickers-nope'] }))
    const listed = await packs.listPacks({ refresh: true })
    expect(stateOf(listed, HELD[0])).toBe('available')
    expect(stateOf(listed, HELD[1])).toBe('available')
    for (const id of HELD.slice(2)) expect(stateOf(listed, id), id).toBe('held')
    expect(stateOf(listed, 'library')).toBe('available')
    // The install handler's path (no refresh) sees the release too.
    const { calls } = standIn(() => new Response(null, { status: 500 }))
    const again = await packs.listPacks()
    expect(calls).toEqual([])
    expect(stateOf(again, HELD[0])).toBe('available')
    expect(packs.isHeld(HELD[0])).toBe(false)
    expect(packs.isHeld(HELD[2])).toBe(true)
    expect(packs.isHeld('library')).toBe(false)
  })

  it('a 404 after a release holds every pack again (the owner deleted the file)', async () => {
    standIn(file({ released: HELD }))
    for (const id of HELD) expect(stateOf(await packs.listPacks({ refresh: true }), id)).toBe('available')
    standIn(() => new Response(null, { status: 404 }))
    const listed = await packs.listPacks({ refresh: true })
    for (const id of HELD) expect(stateOf(listed, id), id).toBe('held')
  })

  it('a request that throws (offline, a redirect) keeps the last answer', async () => {
    standIn(file({ released: [HELD[0]] }))
    await packs.listPacks({ refresh: true })
    vi.stubGlobal('fetch', async () => {
      throw new TypeError('fetch failed', { cause: new Error('unexpected redirect') })
    })
    const listed = await packs.listPacks({ refresh: true })
    expect(stateOf(listed, HELD[0])).toBe('available')
    expect(stateOf(listed, HELD[1])).toBe('held')
  })

  it('an answer over 64 KiB in BYTES releases nothing, multi-byte characters included', async () => {
    // Fewer than 64 Ki characters but more than 64 KiB: a check on the text's length would let it through.
    const pad = 'é'.repeat(40_000)
    const body = JSON.stringify({ released: HELD, pad })
    expect(body.length).toBeLessThan(packs.RELEASE_MAX_BYTES)
    expect(Buffer.byteLength(body)).toBeGreaterThan(packs.RELEASE_MAX_BYTES)
    standIn(() => new Response(body, { status: 200 }))
    const listed = await packs.listPacks({ refresh: true })
    for (const id of HELD) expect(stateOf(listed, id), id).toBe('held')
    // And an ASCII one over the cap too.
    standIn(() => new Response(JSON.stringify({ released: HELD }) + ' '.repeat(packs.RELEASE_MAX_BYTES), { status: 200 }))
    for (const id of HELD) expect(stateOf(await packs.listPacks({ refresh: true }), id)).toBe('held')
    // The same file under the cap releases them: the cap, not the content, held them.
    standIn(file({ released: HELD, pad: 'é'.repeat(100) }))
    for (const id of HELD) expect(stateOf(await packs.listPacks({ refresh: true }), id)).toBe('available')
  })

  it('reads no further than the cap of an answer that never ends', async () => {
    let handedOut = 0
    standIn(
      () =>
        new Response(
          new ReadableStream<Uint8Array>({
            pull(controller) {
              handedOut += 1000
              controller.enqueue(new Uint8Array(1000).fill(32))
              if (handedOut > 10_000_000) controller.close()
            }
          }),
          { status: 200 }
        )
    )
    await packs.listPacks({ refresh: true })
    expect(handedOut).toBeLessThanOrEqual(packs.RELEASE_MAX_BYTES + 3000)
  })

  it('a 2xx that is not JSON, or not the file’s shape, releases nothing', async () => {
    for (const body of ['<html>captive portal</html>', '', 'null', '"released"', JSON.stringify(HELD), JSON.stringify({ released: 'all' })]) {
      standIn(file({ released: HELD }))
      await packs.listPacks({ refresh: true })
      standIn(() => new Response(body, { status: 200 }))
      const listed = await packs.listPacks({ refresh: true })
      for (const id of HELD) expect(stateOf(listed, id), body).toBe('held')
    }
  })

  it('a body that never ends settles within the time limit and keeps the last answer', async () => {
    standIn(file({ released: [HELD[0]] }))
    await packs.listPacks({ refresh: true })
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    let cancelled = false
    standIn(
      () =>
        new Response(
          new ReadableStream<Uint8Array>({
            start(controller) {
              // A first piece of a good-looking file, then nothing, ever.
              controller.enqueue(new TextEncoder().encode('{"released":['))
            },
            cancel() {
              cancelled = true
            }
          }),
          { status: 200 }
        )
    )
    let settled = false
    const pending = packs.listPacks({ refresh: true }).then((listed) => {
      settled = true
      return listed
    })
    await vi.advanceTimersByTimeAsync(packs.RELEASE_TIMEOUT_MS - 1)
    expect(settled).toBe(false)
    await vi.advanceTimersByTimeAsync(1)
    const listed = await pending
    expect(settled).toBe(true)
    expect(packs.RELEASE_TIMEOUT_MS).toBe(10_000)
    expect(stateOf(listed, HELD[0])).toBe('available')
    expect(stateOf(listed, HELD[1])).toBe('held')
    expect(cancelled).toBe(true)
  })
})

describe('installing a held pack', () => {
  const held = BUILT_IN_MANIFEST.packs.find((p) => HELD_PACK_IDS.has(p.id))!

  it('is refused before any request, with the app’s own sentence', async () => {
    const { calls } = standIn(() => new Response(new Uint8Array(10), { status: 200 }))
    await expect(packs.installPack(held)).rejects.toThrow(PACK_HELD)
    expect(calls).toEqual([])
  })

  it('once released, goes ahead to its own address', async () => {
    standIn(file({ released: [held.id] }))
    await packs.listPacks({ refresh: true })
    const { calls } = standIn(() => new Response(new Uint8Array(10), { status: 200 }))
    // The stand-in's ten bytes fail the checksum: the request was made, which is the point.
    await expect(packs.installPack(held)).rejects.toThrow(/checksum/)
    expect(calls.map((c) => c.url)).toEqual([held.url])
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
      // A held pack on disk reads installed too (with Remove), never held or stale.
      expect(p.state).toEqual(HELD_PACK_IDS.has(p.id) ? { kind: 'installed', version: p.version, held: true } : { kind: 'installed', version: p.version })
    }
  })
})
