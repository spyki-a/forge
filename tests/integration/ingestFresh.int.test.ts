import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import { mkdtemp, readdir, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { LinkRuns, metaHandler } from '../../src/main/ingest/meta'
import { downloadMedia, type IngestTool } from '../../src/main/ingest/download'
import { listenHandler } from '../../src/main/ingest/listen'
import { createLinkTool, type FreshDeps, type LinkToolChoice } from '../../src/main/ingest/fresh'
import { linkCacheKey, parseLink } from '@shared/ingest/url'
import { LISTEN_STAGING_PREFIX, type HeardWords } from '@shared/ingest/listen'
import { YTDLP_FAILED_GETTING_NEWEST, YTDLP_TRYING_AGAIN } from '@shared/ingest/fresh'

/*
 * The link tool that keeps yt-dlp fresh (src/main/ingest/fresh.ts), around the
 * real handlers and the real spawn, with the fake yt-dlp as both copies: the
 * "old" one fails as yt-dlp fails (FAKE_FAIL), the "new" one works. The refresh
 * is a stand-in that hands over the new copy — binary.ts's fetch has its own
 * tests (tests/ytdlpBinary.test.ts) — so nothing here touches the network.
 */

const FAKE = resolve(__dirname, '../fixtures/fake-yt-dlp.mjs')
const URL = 'https://www.youtube.com/watch?v=dQw4w9WgXcQ'
const DAY = 24 * 60 * 60 * 1000
const NOW = Date.parse('2026-12-09T12:00:00.000Z')

let dir = ''
let savedUserData: string | undefined

/** The fake, with its knobs; with `argvFile`, each run's argv recorded there, one JSON line a run. */
function tool(env: Record<string, string> = {}, argvFile?: string): IngestTool {
  const assignments = Object.entries(env).map(([k, v]) => `process.env.${k}=${JSON.stringify(v)};`)
  const record = argvFile
    ? `const fs=await import('node:fs');fs.appendFileSync(${JSON.stringify(argvFile)},JSON.stringify(process.argv.slice(1))+'\\n');`
    : ''
  return {
    command: process.execPath,
    prefixArgs: ['--input-type=module', '-e', `${assignments.join('')}${record}await import(${JSON.stringify(pathToFileURL(FAKE).href)});`, '--']
  }
}

const OLD = (env: Record<string, string> = { FAKE_FAIL: '1' }): LinkToolChoice => ({ tool: tool(env), source: 'managed', version: '2026.08.19' })
const NEW: LinkToolChoice = { tool: tool(), source: 'managed', version: '2026.12.01' }

/** A copy fetched three days ago, before this "run" began: not stale, not this run's. */
function deps(found: LinkToolChoice, fresh: LinkToolChoice = NEW): FreshDeps & { refreshes: () => number } {
  let refreshes = 0
  return {
    find: async () => found,
    refresh: async () => {
      refreshes++
      return fresh
    },
    manifest: async () => ({ version: found.version, fetchedAt: new Date(NOW - 3 * DAY).toISOString() }),
    now: () => NOW,
    refreshes: () => refreshes
  }
}

beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), 'forge-fresh-'))
  savedUserData = process.env.FORGE_TEST_USERDATA
  process.env.FORGE_TEST_USERDATA = join(dir, 'userData')
})

afterAll(async () => {
  if (savedUserData === undefined) delete process.env.FORGE_TEST_USERDATA
  else process.env.FORGE_TEST_USERDATA = savedUserData
  await rm(dir, { recursive: true, force: true }).catch(() => undefined)
})

describe('ingest:meta with the link tool', () => {
  it('a copy that fails in yt-dlp itself: a newer one is fetched, the read runs again, and its answer is the answer', async () => {
    const d = deps(OLD())
    const meta = await metaHandler(new LinkRuns(), createLinkTool(d))({ url: URL })
    expect(meta.title).toBeTruthy()
    expect(d.refreshes()).toBe(1)
  })

  it('the same version after the refresh: the first failure, word for word as today', async () => {
    const d = deps(OLD(), { ...OLD({}), version: '2026.08.19' })
    await expect(metaHandler(new LinkRuns(), createLinkTool(d))({ url: URL })).rejects.toThrow(/^fake: Video unavailable\. This video is private$/)
    expect(d.refreshes()).toBe(1)
  })

  it('the network away, as yt-dlp says it: no refresh, the failure as today', async () => {
    const line = "ERROR: [youtube] dQw4w9WgXcQ: Unable to download webpage: HTTPSConnection(host='www.youtube.com', port=443): Failed to resolve 'www.youtube.com' ([Errno 8] nodename nor servname provided, or not known)"
    const d = deps(OLD({ FAKE_FAIL: '1', FAKE_ERROR: line }))
    await expect(metaHandler(new LinkRuns(), createLinkTool(d))({ url: URL })).rejects.toThrow(/Failed to resolve/)
    expect(d.refreshes()).toBe(0)
  })

  it('FORGE_YTDLP’s copy that fails: never refreshed, the failure as today', async () => {
    const d = deps({ ...OLD(), source: 'env' })
    await expect(metaHandler(new LinkRuns(), createLinkTool(d))({ url: URL })).rejects.toThrow(/^fake: Video unavailable\. This video is private$/)
    expect(d.refreshes()).toBe(0)
  })
})

describe('a download with the link tool, as ipc.ts runs it', () => {
  it('fails in yt-dlp itself, the row says what it does, and the second run’s file is the result', async () => {
    const d = deps(OLD())
    const heard: string[] = []
    const destDir = join(dir, 'downloads')
    const done = await createLinkTool(d).use((t) => downloadMedia({ url: URL, kind: 'video', quality: '1080p' }, t, () => undefined, { destDir }).promise, {
      signal: new AbortController().signal,
      onMessage: (m) => heard.push(m)
    })
    expect(done.cached).toBe(false)
    expect(await readdir(destDir)).toContain(done.path.split(/[\\/]/).at(-1))
    expect(heard).toEqual([YTDLP_FAILED_GETTING_NEWEST, YTDLP_TRYING_AGAIN])
  })
})

describe('"Transcribe with Whisper" for a link, with the link tool', () => {
  it('the sound’s download fails in yt-dlp itself, runs again with the newer copy into the same staging folder, and the folder goes', async () => {
    const root = join(dir, 'listen')
    const argvFile = join(dir, 'listen-argv.jsonl')
    const d = deps({ ...OLD(), tool: tool({ FAKE_FAIL: '1', FAKE_EXT: 'm4a' }, argvFile) }, { ...NEW, tool: tool({ FAKE_EXT: 'm4a' }, argvFile) })
    const linkKey = linkCacheKey(parseLink(URL)!)
    const paths: string[] = []
    const handler = listenHandler(new LinkRuns(), {
      findTool: createLinkTool(d),
      ready: async () => undefined,
      transcribe: async (request) => {
        paths.push(request.path)
        const heard: HeardWords = { language: 'en', durationMs: 20_000, model: 'faster-whisper/small/int8', words: [{ index: 0, text: 'zor', startMs: 0, endMs: 300, confidence: 0.9 }] }
        return heard
      },
      onProgress: () => undefined,
      dirFor: (key) => join(root, 'url', key)
    })
    await handler.listen({ url: URL })
    expect(d.refreshes()).toBe(1)
    expect(paths).toHaveLength(1)
    const left = await readdir(join(root, 'url', linkKey)).catch(() => [] as string[])
    expect(left.filter((n) => n.startsWith(LISTEN_STAGING_PREFIX))).toEqual([])
    // Both runs wrote into the one staging folder of this press.
    const runs = (await readFile(argvFile, 'utf8')).split('\n').filter(Boolean).map((l) => JSON.parse(l) as string[])
    expect(runs).toHaveLength(2)
    const into = runs.map((argv) => argv[argv.indexOf('-P') + 1])
    expect(into[0]).toBe(into[1])
  })
})

describe('ingest:captions with the link tool', () => {
  it('a caption fetch that fails in yt-dlp itself runs again with the newer copy', async () => {
    const d = deps(OLD())
    const { captionsHandler } = await import('../../src/main/ingest/meta')
    const got = await captionsHandler(new LinkRuns(), createLinkTool(d))({ url: URL, language: 'en' })
    expect(got.tracks.length).toBeGreaterThan(0)
    expect(d.refreshes()).toBe(1)
  })
})
