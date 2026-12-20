import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createHash } from 'node:crypto'
import { gzipSync } from 'node:zlib'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  packNotDownloaded,
  packNotNow,
  packStalled,
  packTooSlow,
  type Pack
} from '@shared/assets/pack'
import { PLAIN_DISK_FULL, PLAIN_NO_ANSWER, PLAIN_TOO_SLOW, SOMETHING_WENT_WRONG, plainError } from '@shared/errorText'
import { tarOf } from './fixtures/tarWriter'

/*
 * A pack download that fails (fine-tuning Round 8, items 15 and 16), against
 * a stand-in fetch: no network, a temp userData. Each failure is what main
 * throws and what the row shows for it, bare and as Electron's IPC wraps it.
 *
 * Before: offline read as the model server's "Nothing answered" sentence, a
 * refusal by status as "Something went wrong", a stalled body as the bare
 * word "terminated" after undici's 300 s, and the whole limit as "stopped
 * responding" while bytes were still moving. Now each says what happened in
 * main's own words, a stall ends after a minute with no bytes, and a slow
 * download that keeps moving is never stopped by it.
 *
 * The stand-in honours the request's signal as Node's fetch does: a request
 * still waiting for its answer rejects with an AbortError when it aborts.
 */

const disk = vi.hoisted(() => ({ full: false }))

vi.mock('node:fs/promises', async (importOriginal) => {
  const real = await importOriginal<typeof import('node:fs/promises')>()
  return {
    ...real,
    writeFile: async (...args: Parameters<typeof real.writeFile>) => {
      if (disk.full) throw Object.assign(new Error(`ENOSPC: no space left on device, write`), { code: 'ENOSPC' })
      return real.writeFile(...args)
    }
  }
})

let userData = ''
let packs: typeof import('../src/main/assets/packs')

beforeAll(async () => {
  userData = await mkdtemp(join(tmpdir(), 'forge-packfail-'))
  process.env.FORGE_TEST_USERDATA = userData
  packs = await import('../src/main/assets/packs')
})

beforeEach(() => {
  packs.resetReleasedForTests()
  disk.full = false
})

afterEach(() => {
  vi.unstubAllGlobals()
  vi.useRealTimers()
  disk.full = false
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

/** What the row shows for a failure main threw: bare, and as Electron's invoke rejects with it. */
const shown = (err: Error): [string, string] => [
  plainError(err),
  plainError(new Error(`Error invoking remote method 'assets:installPack': Error: ${err.message}`))
]

/** A stand-in fetch; `answer` gets the request's signal. Returns the call count. */
function fetchWith(answer: (signal: AbortSignal) => Promise<Response> | Response): { calls: () => number } {
  let calls = 0
  vi.stubGlobal('fetch', async (_url: string, init?: RequestInit) => {
    calls++
    return answer(init!.signal!)
  })
  return { calls: () => calls }
}

/** A request whose answer never comes, until its signal aborts, as Node's fetch does. */
const neverAnswers = (signal: AbortSignal): Promise<Response> =>
  new Promise((_resolve, reject) => {
    signal.addEventListener('abort', () => reject(new DOMException('This operation was aborted', 'AbortError')), { once: true })
  })

/** A body that errors itself when the request aborts, as undici's does. */
function bodyOf(signal: AbortSignal, start: (controller: ReadableStreamDefaultController<Uint8Array>) => void): ReadableStream<Uint8Array> {
  return new ReadableStream<Uint8Array>({
    start(controller) {
      signal.addEventListener('abort', () => controller.error(new DOMException('This operation was aborted', 'AbortError')), { once: true })
      start(controller)
    }
  })
}

/** installPack, its settling recorded so a pending one can be told from a settled one. */
function installing(pack: Pack = PACK, options: Parameters<typeof packs.installPack>[1] = {}) {
  const state = { settled: false, error: null as Error | null }
  const done = packs.installPack(pack, options).then(
    () => {
      state.settled = true
    },
    (err: Error) => {
      state.settled = true
      state.error = err
    }
  )
  return { state, done }
}

describe('a pack download that fails says why, in main’s own words', () => {
  it('the limits are a minute with no bytes and thirty minutes in all', () => {
    expect(packs.PACK_STALL_MS).toBe(60_000)
    expect(packs.DOWNLOAD_TIMEOUT_MS).toBe(30 * 60_000)
  })

  it('offline at the start (Node’s “fetch failed”, ENETUNREACH under it): the not-downloaded sentence, the cause kept', async () => {
    const cause = Object.assign(new Error('connect ENETUNREACH 104.21.0.1:443'), { code: 'ENETUNREACH' })
    const { calls } = fetchWith(() => {
      throw new TypeError('fetch failed', { cause })
    })
    const err = await packs.installPack(PACK).then(
      () => null,
      (e: Error) => e
    )
    expect(err?.message).toBe(packNotDownloaded('Asset library'))
    expect(err?.message).toBe('Asset library could not be downloaded. Check the internet connection, then try again.')
    expect((err?.cause as TypeError).message).toBe('fetch failed')
    expect(shown(err!)).toEqual([err!.message, err!.message])
    // Never the model server's sentence, and nothing retried by itself.
    expect(shown(err!)).not.toContain(PLAIN_NO_ANSWER)
    expect(calls()).toBe(1)
  })

  it('a name that does not resolve: the same', async () => {
    fetchWith(() => {
      throw new TypeError('fetch failed', { cause: Object.assign(new Error('getaddrinfo ENOTFOUND downloads.3dit.meme'), { code: 'ENOTFOUND' }) })
    })
    await expect(packs.installPack(PACK)).rejects.toThrow(packNotDownloaded('Asset library'))
  })

  for (const status of [404, 403, 500]) {
    it(`a refusal by status (${status}): could not be downloaded right now, nothing about the connection or the status`, async () => {
      const { calls } = fetchWith(() => new Response(null, { status }))
      const err = await packs.installPack(PACK).then(
        () => null,
        (e: Error) => e
      )
      expect(err?.message).toBe(packNotNow('Asset library'))
      expect(err?.message).toBe('Asset library could not be downloaded right now. Try again later.')
      expect(err?.message).not.toContain(String(status))
      expect(shown(err!)).toEqual([err!.message, err!.message])
      expect(shown(err!)).not.toContain(SOMETHING_WENT_WRONG)
      expect(calls()).toBe(1)
    })
  }

  it('an answer with no body: could not be downloaded right now', async () => {
    vi.stubGlobal('fetch', async () => ({ ok: true, status: 200, headers: new Headers(), body: null }))
    await expect(packs.installPack(PACK)).rejects.toThrow(packNotNow('Asset library'))
  })

  it('a body that breaks off (undici’s “terminated”): the not-downloaded sentence, not the bare word', async () => {
    fetchWith(
      () =>
        new Response(
          new ReadableStream<Uint8Array>({
            start(controller) {
              controller.enqueue(new Uint8Array(10))
              controller.error(new TypeError('terminated'))
            }
          }),
          { status: 200 }
        )
    )
    const err = await packs.installPack(PACK).then(
      () => null,
      (e: Error) => e
    )
    expect(err?.message).toBe(packNotDownloaded('Asset library'))
    expect(shown(err!)).toEqual([err!.message, err!.message])
  })

  it('a request whose answer never comes: the stall sentence after a minute, not before', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    const { calls } = fetchWith(neverAnswers)
    const { state, done } = installing()
    await vi.advanceTimersByTimeAsync(packs.PACK_STALL_MS - 1)
    expect(state.settled).toBe(false)
    await vi.advanceTimersByTimeAsync(1)
    await done
    expect(state.error?.message).toBe(packStalled('Asset library'))
    expect(state.error?.message).toBe('Asset library stopped downloading: nothing arrived for a minute. Check the internet connection, then try again.')
    expect(shown(state.error!)).toEqual([state.error!.message, state.error!.message])
    expect(shown(state.error!)).not.toContain(PLAIN_TOO_SLOW)
    expect(calls()).toBe(1)
  })

  it('a body that stalls after some bytes: the stall sentence a minute after the last piece', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    let second: () => void = () => undefined
    fetchWith(
      (signal) =>
        new Response(
          bodyOf(signal, (controller) => {
            controller.enqueue(new Uint8Array(10))
            second = () => controller.enqueue(new Uint8Array(10))
          }),
          { status: 200 }
        )
    )
    const { state, done } = installing()
    await vi.advanceTimersByTimeAsync(40_000)
    // A second piece forty seconds in restarts the minute.
    second()
    await vi.advanceTimersByTimeAsync(packs.PACK_STALL_MS - 1)
    expect(state.settled).toBe(false)
    await vi.advanceTimersByTimeAsync(1)
    await done
    expect(state.error?.message).toBe(packStalled('Asset library'))
  })

  it('a stall ends the read even when the body does nothing with the abort', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    fetchWith(
      () =>
        new Response(
          new ReadableStream<Uint8Array>({
            start(controller) {
              controller.enqueue(new Uint8Array(10))
            }
          }),
          { status: 200 }
        )
    )
    const { state, done } = installing()
    await vi.advanceTimersByTimeAsync(packs.PACK_STALL_MS)
    await done
    expect(state.error?.message).toBe(packStalled('Asset library'))
  })

  it('a slow download that sends a byte every fifty seconds for five minutes is never stopped by the stall', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    let sent = 0
    fetchWith(
      (signal) =>
        new Response(
          bodyOf(signal, (controller) => {
            const next = (): void => {
              setTimeout(() => {
                controller.enqueue(new Uint8Array(1))
                sent++
                if (sent * 50 >= 300) controller.close()
                else next()
              }, 50_000)
            }
            next()
          }),
          { status: 200 }
        )
    )
    const { state, done } = installing()
    await vi.advanceTimersByTimeAsync(299_000)
    expect(state.settled).toBe(false)
    await vi.advanceTimersByTimeAsync(1_000)
    await done
    expect(sent).toBe(6)
    // All six bytes read to the end: it failed on the checksum, as six bytes must, never on a limit.
    expect(state.error?.message).toMatch(/did not match its published checksum/)
  })

  it('an answer that comes after fifty seconds restarts the minute: a first piece fifty seconds later is not a stall', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    fetchWith(
      (signal) =>
        new Promise<Response>((resolve) => {
          setTimeout(() => {
            resolve(
              new Response(
                bodyOf(signal, (controller) => {
                  setTimeout(() => {
                    if (signal.aborted) return
                    controller.enqueue(new Uint8Array(10))
                    controller.close()
                  }, 50_000)
                }),
                { status: 200 }
              )
            )
          }, 50_000)
        })
    )
    const { state, done } = installing()
    await vi.advanceTimersByTimeAsync(100_000)
    await done
    // Read to the end: the ten bytes fail the checksum, never the stall.
    expect(state.error?.message).toMatch(/did not match its published checksum/)
  })

  it('the whole limit, while bytes keep arriving: took too long, at thirty minutes and not before', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    fetchWith(
      (signal) =>
        new Response(
          bodyOf(signal, (controller) => {
            const next = (): void => {
              setTimeout(() => {
                if (signal.aborted) return
                controller.enqueue(new Uint8Array(1))
                next()
              }, 30_000)
            }
            next()
          }),
          { status: 200 }
        )
    )
    const { state, done } = installing({ ...PACK, bytes: 1_000_000 })
    await vi.advanceTimersByTimeAsync(packs.DOWNLOAD_TIMEOUT_MS - 1)
    expect(state.settled).toBe(false)
    await vi.advanceTimersByTimeAsync(1)
    await done
    expect(state.error?.message).toBe(packTooSlow('Asset library'))
    expect(state.error?.message).toBe('Asset library took too long to download. Check the internet connection, then try again.')
    expect(shown(state.error!)).toEqual([state.error!.message, state.error!.message])
  })

  it('the person’s own cancel says nothing new: the cancel, before any limit', async () => {
    const controller = new AbortController()
    fetchWith(
      (signal) =>
        new Response(
          bodyOf(signal, (body) => {
            body.enqueue(new Uint8Array(10))
          }),
          { status: 200 }
        )
    )
    const { state, done } = installing(PACK, { signal: controller.signal })
    await new Promise((resolve) => setTimeout(resolve, 0))
    controller.abort()
    await done
    expect(state.error?.name).toBe('CancelledError')
  })

  it('a wrong checksum keeps its words', async () => {
    fetchWith(() => new Response(new Uint8Array(10), { status: 200 }))
    const err = await packs.installPack(PACK).then(
      () => null,
      (e: Error) => e
    )
    expect(err?.message).toMatch(/^Asset library did not match its published checksum \(.+\)\. Nothing was installed\.$/)
  })

  it('a download that ended leaves no stall timer behind: a minute later nothing aborts it', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    let seen: AbortSignal | null = null
    fetchWith((signal) => {
      seen = signal
      return new Response(new Uint8Array(10), { status: 200 })
    })
    // The bytes arrived whole; the wrong checksum is said after the download returned.
    await expect(packs.installPack(PACK)).rejects.toThrow(/did not match its published checksum/)
    await vi.advanceTimersByTimeAsync(packs.PACK_STALL_MS + 1_000)
    expect(seen).not.toBeNull()
    expect(seen!.aborted).toBe(false)
  })

  it('a full disk while unpacking keeps its words: the disk is full', async () => {
    const tar = gzipSync(tarOf([{ name: 'fonts/a.txt', body: 'a', gnuMagic: true }]))
    const sha256 = createHash('sha256').update(tar).digest('hex')
    fetchWith(() => new Response(tar, { status: 200 }))
    disk.full = true
    const err = await packs.installPack({ ...PACK, sha256, bytes: tar.byteLength }).then(
      () => null,
      (e: Error) => e
    )
    expect(err?.message).toMatch(/ENOSPC/)
    expect(shown(err!)).toEqual([PLAIN_DISK_FULL, PLAIN_DISK_FULL])
  })
})

describe('the new sentences on screen', () => {
  const sentences = [packNotDownloaded, packNotNow, packStalled, packTooSlow].map((f) => f('Asset library'))

  it('each reaches the row as written, bare and through the IPC’s wrapping, never caught by another rule', () => {
    for (const sentence of sentences) {
      expect(shown(new Error(sentence)), sentence).toEqual([sentence, sentence])
    }
  })

  it('hold no em dash and never the old name', () => {
    for (const sentence of sentences) {
      expect(sentence).not.toMatch(/\u2014/)
      expect(sentence).not.toMatch(/forge/i)
    }
  })
})
