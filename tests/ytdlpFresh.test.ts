import { describe, expect, it } from 'vitest'
import { CancelledError } from '../src/main/ffmpeg/run'
import { YtDlpExitError } from '../src/main/ingest/exitError'
import { createLinkTool, type FreshDeps, type LinkToolChoice } from '../src/main/ingest/fresh'
import type { IngestTool } from '../src/main/ingest/download'
import {
  YTDLP_FAILED_GETTING_NEWEST,
  YTDLP_GETTING_NEWEST,
  YTDLP_STALE_DAYS,
  YTDLP_TRYING_AGAIN,
  looksOffline,
  ytDlpIsStale
} from '@shared/ingest/fresh'

/*
 * yt-dlp kept fresh by the link actions themselves (src/main/ingest/fresh.ts;
 * docs/PRODUCT.md §7, item 1). Every dependency is a stand-in — the copy found,
 * the refresh, the manifest, the clock — and the work is a function that
 * succeeds or throws what download.ts and meta.ts throw. No network, no
 * process: binary.ts's own fetch is tests/ytdlpBinary.test.ts's, and the
 * handlers with the fake yt-dlp are tests/integration/ingestFresh.int.test.ts's.
 */

const DAY = 24 * 60 * 60 * 1000
const NOW = Date.parse('2026-12-09T12:00:00.000Z')
const iso = (ms: number): string => new Date(ms).toISOString()

const OLD: LinkToolChoice = { tool: { command: 'old-yt-dlp' }, source: 'managed', version: '2026.08.19' }
const NEW: LinkToolChoice = { tool: { command: 'new-yt-dlp' }, source: 'managed', version: '2026.12.01' }
const ENV: LinkToolChoice = { tool: { command: 'their-yt-dlp' }, source: 'env', version: '2026.08.19' }
const PATHED: LinkToolChoice = { tool: { command: 'path-yt-dlp' }, source: 'path', version: '2026.08.19' }

/** What yt-dlp says when it ran and failed, and when the network was away (measured, shared/ingest/fresh.ts). */
const PRIVATE = (): YtDlpExitError => new YtDlpExitError('Video unavailable. This video is private', ['ERROR: [youtube] abc: Video unavailable. This video is private'])
const OFFLINE = (): YtDlpExitError =>
  new YtDlpExitError("Unable to download webpage: HTTPSConnection(host='www.youtube.com', port=443): Failed to resolve 'www.youtube.com'", [
    "ERROR: [youtube] abc: Unable to download webpage: HTTPSConnection(host='www.youtube.com', port=443): Failed to resolve 'www.youtube.com' ([Errno 8] nodename nor servname provided, or not known)"
  ])

/** The error binary.ts throws when the rename over a running yt-dlp.exe is refused (Windows), as fetchFailureMessage wraps it. */
const RENAME_REFUSED = (): Error =>
  new Error("Downloads need yt-dlp, and it could not be fetched: EPERM: operation not permitted, rename 'yt-dlp.exe.1.download' -> 'yt-dlp.exe'")

interface Stand {
  deps: FreshDeps
  calls: { find: number; refresh: number }
  /** The signal each refresh was given. */
  refreshSignals: AbortSignal[]
  /** Why each refresh was asked for. */
  whys: string[]
}

function stand(over: {
  /** The copy found; a list gives one per call, the last repeated. */
  found?: LinkToolChoice | LinkToolChoice[]
  manifest?: unknown | (() => Promise<unknown>)
  refresh?: (signal: AbortSignal) => Promise<LinkToolChoice>
  now?: () => number
} = {}): Stand {
  const calls = { find: 0, refresh: 0 }
  const refreshSignals: AbortSignal[] = []
  const whys: string[] = []
  const manifest = over.manifest === undefined ? { version: OLD.version, fetchedAt: iso(NOW - 3 * DAY) } : over.manifest
  return {
    calls,
    refreshSignals,
    whys,
    deps: {
      find: async () => {
        calls.find++
        const found = over.found ?? OLD
        return Array.isArray(found) ? found[Math.min(calls.find, found.length) - 1] : found
      },
      refresh: async (_onMessage, signal, why) => {
        calls.refresh++
        refreshSignals.push(signal)
        whys.push(why)
        return (over.refresh ?? (async () => NEW))(signal)
      },
      manifest: typeof manifest === 'function' ? (manifest as () => Promise<unknown>) : async () => manifest,
      now: over.now ?? (() => NOW)
    }
  }
}

/** A work function that records which tool each run got, and answers or throws in turn. */
function work(...answers: (string | Error)[]): { run: (tool: IngestTool) => Promise<string>; ran: string[] } {
  const ran: string[] = []
  return {
    ran,
    run: async (tool) => {
      ran.push(tool.command)
      const answer = answers[ran.length - 1] ?? 'done'
      if (answer instanceof Error) throw answer
      return answer
    }
  }
}

async function rejection(promise: Promise<unknown>): Promise<unknown> {
  try {
    await promise
  } catch (err) {
    return err
  }
  throw new Error('expected a rejection')
}

const signal = (): AbortSignal => new AbortController().signal

describe('when the managed copy is stale', () => {
  it('is more than fourteen days, on both sides of the boundary', () => {
    expect(YTDLP_STALE_DAYS).toBe(14)
    const at = (ms: number): unknown => ({ fetchedAt: iso(ms) })
    expect(ytDlpIsStale(at(NOW - 14 * DAY), NOW)).toBe(false)
    expect(ytDlpIsStale(at(NOW - 14 * DAY + 1), NOW)).toBe(false)
    expect(ytDlpIsStale(at(NOW - 14 * DAY - 1), NOW)).toBe(true)
    expect(ytDlpIsStale(at(NOW - 40 * DAY), NOW)).toBe(true)
    expect(ytDlpIsStale(at(NOW), NOW)).toBe(false)
  })

  it('is any manifest that cannot say when: missing, unreadable, an unparseable date, a date in the future', () => {
    expect(ytDlpIsStale(null, NOW)).toBe(true)
    expect(ytDlpIsStale('{not json', NOW)).toBe(true)
    expect(ytDlpIsStale({ version: 'x' }, NOW)).toBe(true)
    expect(ytDlpIsStale({ fetchedAt: 'last Tuesday' }, NOW)).toBe(true)
    expect(ytDlpIsStale({ fetchedAt: iso(NOW + 60_000) }, NOW)).toBe(true)
  })
})

describe('a stale copy is fetched again before the action runs', () => {
  it('a copy fetched fifteen days ago: refreshed once, the row says so, and the action runs the fresh copy', async () => {
    const s = stand({ manifest: { fetchedAt: iso(NOW - 15 * DAY) } })
    const heard: string[] = []
    const w = work('ok')
    expect(await createLinkTool(s.deps).use(w.run, { signal: signal(), onMessage: (m) => heard.push(m) })).toBe('ok')
    expect(s.calls.refresh).toBe(1)
    expect(w.ran).toEqual(['new-yt-dlp'])
    expect(heard).toEqual([YTDLP_GETTING_NEWEST])
    // One try: the copy there works, so the network being away costs no minute of waits.
    expect(s.whys).toEqual(['stale'])
  })

  it('a copy fetched thirteen days ago: not refreshed, the action runs it as today', async () => {
    const s = stand({ manifest: { fetchedAt: iso(NOW - 13 * DAY) } })
    const w = work('ok')
    const heard: string[] = []
    expect(await createLinkTool(s.deps).use(w.run, { signal: signal(), onMessage: (m) => heard.push(m) })).toBe('ok')
    expect(s.calls.refresh).toBe(0)
    expect(w.ran).toEqual(['old-yt-dlp'])
    expect(heard).toEqual([])
  })

  it('each of the four manifests that cannot say when makes the copy stale, through the tool', async () => {
    const manifests: (() => Promise<unknown>)[] = [
      async () => null,
      async () => {
        throw new Error('EACCES')
      },
      async () => ({ fetchedAt: 'not a date' }),
      async () => ({ fetchedAt: iso(NOW + DAY) })
    ]
    for (const manifest of manifests) {
      const s = stand({ manifest })
      const w = work('ok')
      await createLinkTool(s.deps).use(w.run, { signal: signal() })
      expect(s.calls.refresh).toBe(1)
      expect(w.ran).toEqual(['new-yt-dlp'])
    }
  })

  it('a copy from FORGE_YTDLP is never refreshed, however old', async () => {
    const s = stand({ found: ENV, manifest: null })
    const w = work('ok')
    await createLinkTool(s.deps).use(w.run, { signal: signal() })
    expect(s.calls.refresh).toBe(0)
    expect(w.ran).toEqual(['their-yt-dlp'])
  })

  it('a copy from FORGE_YTDLP does not wait for another action’s refresh, nor run what it brings', async () => {
    let release!: () => void
    const gate = new Promise<void>((r) => (release = r))
    let found: LinkToolChoice = OLD
    const s = stand({
      manifest: null,
      refresh: async () => {
        await gate
        return NEW
      }
    })
    s.deps.find = async () => found
    const tool = createLinkTool(s.deps)
    const stale = tool.use(work('a').run, { signal: signal() })
    await new Promise((r) => setTimeout(r, 10))
    // FORGE_YTDLP is set now (as a test of the order would): its copy runs at once, the refresh still under way.
    found = ENV
    const w = work('mine')
    expect(await tool.use(w.run, { signal: signal() })).toBe('mine')
    expect(w.ran).toEqual(['their-yt-dlp'])
    release()
    await stale
  })

  it('a copy on PATH is never refreshed for its age: only the managed copy is', async () => {
    const s = stand({ found: PATHED, manifest: null })
    const w = work('ok')
    await createLinkTool(s.deps).use(w.run, { signal: signal() })
    expect(s.calls.refresh).toBe(0)
    expect(w.ran).toEqual(['path-yt-dlp'])
  })

  it('a refresh that fails keeps the copy there was, and the action carries on with it', async () => {
    const s = stand({
      manifest: null,
      refresh: async () => {
        throw new Error('Downloads need yt-dlp, and it could not be fetched: GitHub answered 503')
      }
    })
    const w = work('ok')
    expect(await createLinkTool(s.deps).use(w.run, { signal: signal() })).toBe('ok')
    expect(w.ran).toEqual(['old-yt-dlp'])
  })

  it('WINDOWS: a rename refused over a running yt-dlp.exe fails soft — the old copy runs', async () => {
    const s = stand({ manifest: null, refresh: async () => Promise.reject(RENAME_REFUSED()) })
    const w = work('ok')
    expect(await createLinkTool(s.deps).use(w.run, { signal: signal() })).toBe('ok')
    expect(w.ran).toEqual(['old-yt-dlp'])
  })

  it('is tried at most once a run, whatever its result', async () => {
    let fail = true
    const s = stand({
      manifest: null,
      refresh: async () => {
        if (fail) throw new Error('offline')
        return NEW
      }
    })
    const tool = createLinkTool(s.deps)
    await tool.use(work('ok').run, { signal: signal() })
    fail = false
    await tool.use(work('ok').run, { signal: signal() })
    await tool.use(work('ok').run, { signal: signal() })
    expect(s.calls.refresh).toBe(1)
  })

  it('two actions that start together with a stale copy make one refresh, and both run the fresh copy', async () => {
    let release!: () => void
    const gate = new Promise<void>((r) => (release = r))
    const s = stand({
      manifest: null,
      refresh: async () => {
        await gate
        return NEW
      }
    })
    const tool = createLinkTool(s.deps)
    const a = work('a')
    const b = work('b')
    const both = Promise.all([tool.use(a.run, { signal: signal() }), tool.use(b.run, { signal: signal() })])
    await new Promise((r) => setTimeout(r, 10))
    release()
    expect(await both).toEqual(['a', 'b'])
    expect(s.calls.refresh).toBe(1)
    expect([...a.ran, ...b.ran]).toEqual(['new-yt-dlp', 'new-yt-dlp'])
  })

  it('a cancel during the refresh is a cancel, and the refresh is stopped when nobody waits on it', async () => {
    const s = stand({
      manifest: null,
      refresh: (sig) => new Promise((_, reject) => sig.addEventListener('abort', () => reject(new CancelledError()), { once: true }))
    })
    const cancel = new AbortController()
    const w = work('ok')
    const pending = createLinkTool(s.deps).use(w.run, {
      signal: cancel.signal,
      onMessage: (m) => {
        if (m === YTDLP_GETTING_NEWEST) setTimeout(() => cancel.abort(), 5)
      }
    })
    const err = await rejection(pending)
    expect(err).toBeInstanceOf(CancelledError)
    expect(w.ran).toEqual([])
    expect(s.refreshSignals[0].aborted).toBe(true)
  })
})

describe('a failure in yt-dlp itself fetches a newer one and tries once more', () => {
  it('a newer version: the action runs again with it, and that is the result', async () => {
    const s = stand()
    const heard: string[] = []
    const w = work(PRIVATE(), 'second')
    expect(await createLinkTool(s.deps).use(w.run, { signal: signal(), onMessage: (m) => heard.push(m) })).toBe('second')
    expect(s.calls.refresh).toBe(1)
    expect(w.ran).toEqual(['old-yt-dlp', 'new-yt-dlp'])
    expect(heard).toEqual([YTDLP_FAILED_GETTING_NEWEST, YTDLP_TRYING_AGAIN])
    // The full retry: here the fetch is the only way on.
    expect(s.whys).toEqual(['failed'])
  })

  it('the same version: no retry, and the first failure exactly as it was', async () => {
    const s = stand({ refresh: async () => ({ ...NEW, version: OLD.version }) })
    const first = PRIVATE()
    const w = work(first, 'never')
    expect(await rejection(createLinkTool(s.deps).use(w.run, { signal: signal() }))).toBe(first)
    expect(w.ran).toEqual(['old-yt-dlp'])
    // It is the newest there is, so nothing was missed.
    expect(first.newestMissed).toBe(false)
  })

  it('a refresh that fails: the first failure exactly as it was, and it knows that a newer copy was not to be had', async () => {
    const s = stand({ refresh: async () => Promise.reject(RENAME_REFUSED()) })
    const first = PRIVATE()
    const w = work(first, 'never')
    expect(await rejection(createLinkTool(s.deps).use(w.run, { signal: signal() }))).toBe(first)
    expect(w.ran).toEqual(['old-yt-dlp'])
    expect(first.newestMissed).toBe(true)
  })

  it('one retry only: a second failure is the result, and nothing is fetched again', async () => {
    const s = stand()
    const second = PRIVATE()
    const w = work(PRIVATE(), second, 'never')
    expect(await rejection(createLinkTool(s.deps).use(w.run, { signal: signal() }))).toBe(second)
    expect(w.ran).toEqual(['old-yt-dlp', 'new-yt-dlp'])
    expect(s.calls.refresh).toBe(1)
    expect(second.newestMissed).toBe(false)
  })

  it('not for a cancel, a refusal before yt-dlp ran, or the network being away', async () => {
    for (const thrown of [new CancelledError(), new Error('That is not a link yt-dlp can read'), new Error('Could not start yt-dlp: ENOENT'), OFFLINE()]) {
      const s = stand()
      const w = work(thrown, 'never')
      expect(await rejection(createLinkTool(s.deps).use(w.run, { signal: signal() }))).toBe(thrown)
      expect(s.calls.refresh).toBe(0)
      expect(w.ran).toHaveLength(1)
    }
  })

  it('not for a copy from FORGE_YTDLP', async () => {
    const s = stand({ found: ENV })
    const first = PRIVATE()
    expect(await rejection(createLinkTool(s.deps).use(work(first).run, { signal: signal() }))).toBe(first)
    expect(s.calls.refresh).toBe(0)
  })

  it('not for a copy fetched during this run', async () => {
    let clock = NOW
    const s = stand({ manifest: async () => ({ version: OLD.version, fetchedAt: iso(NOW + 60_000) }), now: () => clock })
    const tool = createLinkTool(s.deps)
    // An hour on: the copy was fetched a minute after this run began.
    clock = NOW + 60 * 60_000
    const first = PRIVATE()
    expect(await rejection(tool.use(work(first).run, { signal: signal() }))).toBe(first)
    expect(s.calls.refresh).toBe(0)
  })

  it('but for an older copy, when the one fetched during this run is another version: that newer copy runs, and nothing is fetched again', async () => {
    // The action ran the old copy; another action's refresh has since written a newer one this run.
    let clock = NOW
    const s = stand({ found: [OLD, NEW], manifest: async () => ({ version: NEW.version, fetchedAt: iso(NOW + 60_000) }), now: () => clock })
    const tool = createLinkTool(s.deps)
    clock = NOW + 60 * 60_000
    const heard: string[] = []
    const w = work(PRIVATE(), 'second')
    expect(await tool.use(w.run, { signal: signal(), onMessage: (m) => heard.push(m) })).toBe('second')
    expect(s.calls.refresh).toBe(0)
    expect(w.ran).toEqual(['old-yt-dlp', 'new-yt-dlp'])
    expect(heard).toEqual([YTDLP_TRYING_AGAIN])
  })

  it('and when the copy found now is not the one the manifest names, it is fetched as before', async () => {
    let clock = NOW
    const s = stand({ manifest: async () => ({ version: NEW.version, fetchedAt: iso(NOW + 60_000) }), now: () => clock })
    const tool = createLinkTool(s.deps)
    clock = NOW + 60 * 60_000
    const w = work(PRIVATE(), 'second')
    expect(await tool.use(w.run, { signal: signal() })).toBe('second')
    expect(s.calls.refresh).toBe(1)
    expect(w.ran).toEqual(['old-yt-dlp', 'new-yt-dlp'])
  })

  it('a copy on PATH that fails: the fetch makes a managed copy, and the action runs that', async () => {
    const s = stand({ found: PATHED })
    const w = work(PRIVATE(), 'second')
    expect(await createLinkTool(s.deps).use(w.run, { signal: signal() })).toBe('second')
    expect(w.ran).toEqual(['path-yt-dlp', 'new-yt-dlp'])
  })

  it('an action whose stale refresh already ran is not refreshed again on its failure', async () => {
    const s = stand({ manifest: null, refresh: async () => Promise.reject(new Error('offline')) })
    const first = PRIVATE()
    expect(await rejection(createLinkTool(s.deps).use(work(first).run, { signal: signal() }))).toBe(first)
    expect(s.calls.refresh).toBe(1)
    expect(first.newestMissed).toBe(true)
    // One that came, and was refused all the same, is the newest.
    const fresh = PRIVATE()
    await rejection(createLinkTool(stand({ manifest: null }).deps).use(work(fresh).run, { signal: signal() }))
    expect(fresh.newestMissed).toBe(false)
  })

  it('two actions failing together make one refresh, and each runs once more', async () => {
    let release!: () => void
    const gate = new Promise<void>((r) => (release = r))
    const s = stand({
      refresh: async () => {
        await gate
        return NEW
      }
    })
    const tool = createLinkTool(s.deps)
    const a = work(PRIVATE(), 'a')
    const b = work(PRIVATE(), 'b')
    const both = Promise.all([tool.use(a.run, { signal: signal() }), tool.use(b.run, { signal: signal() })])
    await new Promise((r) => setTimeout(r, 10))
    release()
    expect(await both).toEqual(['a', 'b'])
    expect(s.calls.refresh).toBe(1)
  })

  it('one of two waiting actions cancels: the refresh goes on for the other', async () => {
    let release!: () => void
    const gate = new Promise<void>((r) => (release = r))
    const s = stand({
      refresh: async () => {
        await gate
        return NEW
      }
    })
    const tool = createLinkTool(s.deps)
    const cancel = new AbortController()
    const a = tool.use(work(PRIVATE(), 'a').run, { signal: cancel.signal })
    const b = tool.use(work(PRIVATE(), 'b').run, { signal: signal() })
    await new Promise((r) => setTimeout(r, 10))
    cancel.abort()
    expect(await rejection(a)).toBeInstanceOf(CancelledError)
    expect(s.refreshSignals[0].aborted).toBe(false)
    release()
    expect(await b).toBe('b')
  })

  it('a cancel during the refresh is a cancel', async () => {
    const s = stand({ refresh: (sig) => new Promise((_, reject) => sig.addEventListener('abort', () => reject(new CancelledError()), { once: true })) })
    const cancel = new AbortController()
    const w = work(PRIVATE(), 'never')
    const pending = createLinkTool(s.deps).use(w.run, {
      signal: cancel.signal,
      onMessage: (m) => {
        if (m === YTDLP_FAILED_GETTING_NEWEST) setTimeout(() => cancel.abort(), 5)
      }
    })
    expect(await rejection(pending)).toBeInstanceOf(CancelledError)
    expect(w.ran).toEqual(['old-yt-dlp'])
  })

  it('a cancel during the retry is a cancel', async () => {
    const s = stand()
    const cancel = new AbortController()
    let runs = 0
    const pending = createLinkTool(s.deps).use(
      async () => {
        runs++
        if (runs === 1) throw PRIVATE()
        cancel.abort()
        // What download.ts does on a cancel: the run closes, and it rejects as cancelled.
        throw new CancelledError()
      },
      { signal: cancel.signal }
    )
    expect(await rejection(pending)).toBeInstanceOf(CancelledError)
    expect(runs).toBe(2)
  })
})

describe('the network being away, as yt-dlp says it', () => {
  it('reads the measured lines, and not an ordinary failure', () => {
    expect(looksOffline(["ERROR: [generic] v: Unable to download webpage: HTTPSConnection(host='x.invalid', port=443): Failed to resolve 'x.invalid' ([Errno 8] nodename nor servname provided, or not known)"])).toBe(true)
    expect(
      looksOffline([
        `ERROR: [youtube] dQw4w9WgXcQ: Unable to download API page: ('Unable to connect to proxy', NewConnectionError("HTTPSConnection(host='127.0.0.1', port=9): Failed to establish a new connection: [Errno 1] Operation not permitted"))`
      ])
    ).toBe(true)
    expect(
      looksOffline([
        "ERROR: [generic] v: Unable to download webpage: HTTPSConnectionPool(host='x.invalid', port=443): Read timed out. (read timeout=20.0) (caused by TransportError(\"HTTPSConnectionPool(host='x.invalid', port=443): Read timed out. (read timeout=20.0)\"))"
      ])
    ).toBe(true)
    expect(looksOffline(['ERROR: [youtube] abc: Video unavailable. This video is private'])).toBe(false)
    expect(looksOffline(['ERROR: [youtube] abc: Sign in to confirm you’re not a bot'])).toBe(false)
  })

  it('reads only the line the failure is reported by: a slow fragment or a warning on the way is not the network being away', () => {
    expect(looksOffline(['[download] Got error: Read timed out. Retrying fragment 3 (1/10)...', 'ERROR: unable to download video data: HTTP Error 403: Forbidden'])).toBe(false)
    expect(looksOffline(['WARNING: [youtube] x: Read timed out. Retrying (1/3)...', 'ERROR: [youtube] x: Requested format is not available'])).toBe(false)
    // A timed-out line that IS the reported one still reads as away; with no ERROR line, the last line is the one.
    expect(looksOffline(['WARNING: something', "ERROR: [generic] v: Unable to download webpage: HTTPSConnectionPool(host='x.invalid', port=443): Read timed out."])).toBe(true)
    expect(looksOffline(['[download] Destination: x', "Failed to resolve 'x.invalid'"])).toBe(true)
    // The last ERROR line, even with a line after it.
    expect(looksOffline(['ERROR: [youtube] x: Video unavailable', 'WARNING: Read timed out. Retrying (1/3)...'])).toBe(false)
    expect(looksOffline(["ERROR: [generic] v: Unable to download webpage: Failed to resolve 'x.invalid'", '[info] cleaning up'])).toBe(true)
  })

  it('through the tool: a site that changed, after a slow fragment, fetches a newer yt-dlp', async () => {
    const s = stand()
    const changed = new YtDlpExitError('unable to download video data: HTTP Error 403: Forbidden', [
      '[download] Got error: Read timed out. Retrying fragment 3 (1/10)...',
      'ERROR: unable to download video data: HTTP Error 403: Forbidden'
    ])
    const w = work(changed, 'second')
    expect(await createLinkTool(s.deps).use(w.run, { signal: signal() })).toBe('second')
    expect(s.calls.refresh).toBe(1)
  })
})
