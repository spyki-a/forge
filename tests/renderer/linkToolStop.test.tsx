import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createElement, isValidElement, type ReactNode } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { linkCacheKey, parseLink } from '@shared/ingest/url'
import type { LinkMeta } from '@shared/ingest/args'
import { SIDECAR_METHODS } from '@shared/sidecar/protocol'
import type { SidecarStatus } from '@shared/sidecar/status'
import type { Transcript, Word } from '@shared/transcript'
import { PAUSE_BOUNDARY_MS, segmentIntoSentences } from '@shared/transcript'

/*
 * The link tool's own fetch, said and stoppable (fine-tuning Round 6, item 8),
 * renderer only:
 *
 * - yt-dlp's status is the store's (`linkTool`), asked on the URL tile's
 *   mount and again after Get transcript, Whisper for a link and a download
 *   end, ONLY while it is not known to be ready (so `--version` is not
 *   started after every press); the first-download line goes once it is.
 * - While a link's details are read and the store KNOWS yt-dlp is not there
 *   (read, not ready; not known is not "not there"), the line says it is got
 *   first, for Get transcript and for Whisper's first stage.
 * - Get transcript's X beside its reading and fetching-captions lines drops
 *   the late answer and puts back what was there before the press. Nothing in
 *   main is aborted (no channel is added; tests/ytdlpLinkWiring.test.ts and
 *   tests/renderer/bridgeMethods.test.ts hold that).
 *
 * The store mocked to a plain selector over the REAL store's state
 * (ingestPanel.test.tsx's way), window.forge the test's own. Every word is
 * made up.
 */

vi.mock('../../src/renderer/src/store', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../src/renderer/src/store')>()
  const store = real.useEditor
  const useEditor = Object.assign((select: (s: unknown) => unknown) => select(store.getState()), {
    getState: store.getState,
    setState: store.setState,
    getInitialState: store.getInitialState,
    subscribe: store.subscribe
  })
  return { ...real, useEditor }
})

const { useEditor } = await import('../../src/renderer/src/store')
type UrlSource = NonNullable<ReturnType<typeof useEditor.getState>['urlSource']>
const { IngestPanel } = await import('../../src/renderer/src/components/IngestPanel')
const { GetTranscriptButton, LinkTranscriptStatus, READING_LINK, GETTING_YTDLP, STOP_TRANSCRIPT } = await import('../../src/renderer/src/components/tools/LinkTranscript')

const URL = 'https://www.youtube.com/watch?v=MadeUpTalkA'
const LINK = parseLink(URL)!
const LINK_KEY = linkCacheKey(LINK)
const HINT = 'The first download fetches yt-dlp (about 30MB). After that it is instant.'

const HELPER: SidecarStatus = {
  state: 'ready',
  source: { kind: 'env', python: 'C:\\Python312\\python.exe' },
  hello: { protocolVersion: 1, python: '3.12.10', platform: 'Windows-AMD64', capabilities: [SIDECAR_METHODS.transcribe], degraded: {}, executable: 'python.exe', prefix: '.', path: [] }
}

const META: LinkMeta = {
  id: LINK.videoId,
  title: 'A made-up talk',
  duration: 20,
  language: 'en',
  chapters: [],
  heatmap: null,
  channel: 'Made-up channel',
  uploader: 'Made-up channel',
  webpage_url: LINK.url,
  hasCaptions: true
}

function words(texts: string[]): Transcript {
  const list: Word[] = texts.map((text, i) => ({ index: i, text, startMs: i * 500, endMs: i * 500 + 400, confidence: 0.9 }))
  return { assetId: `url:${LINK_KEY}`, language: 'en', model: 'captions', durationMs: 5_000, words: list, segments: segmentIntoSentences(list, PAUSE_BOUNDARY_MS) }
}
const OLD = words(['zor', 'plim', 'tavek.'])
const NEW = words(['mubo', 'senra', 'drav.'])

function held<V>(): { promise: Promise<V>; resolve: (v: V) => void } {
  let resolve!: (v: V) => void
  const promise = new Promise<V>((r) => (resolve = r))
  return { promise, resolve }
}

let statusAsked = 0
let toolReady = false
let metaAnswers: { promise: Promise<LinkMeta>; resolve: (m: LinkMeta) => void }[] = []
let captionAnswers: { promise: Promise<unknown>; resolve: (c: unknown) => void }[] = []

beforeEach(() => {
  statusAsked = 0
  toolReady = false
  metaAnswers = []
  captionAnswers = []
  vi.stubGlobal('window', {
    forge: {
      ingestStatus: async () => {
        statusAsked++
        return { ready: toolReady, tool: null, reason: toolReady ? null : 'not yet' }
      },
      ingestMeta: () => {
        const answer = held<LinkMeta>()
        metaAnswers.push(answer)
        return answer.promise
      },
      ingestCaptions: () => {
        const answer = held<unknown>()
        captionAnswers.push(answer)
        return answer.promise
      },
      ingestListen: async () => {
        throw new Error('Cancelled')
      },
      collectIngest: async () => {
        throw new Error('made-up collect failure')
      }
    }
  })
  useEditor.setState({ ...useEditor.getInitialState(), notices: [] })
  useEditor.getState().setIngest({ url: URL })
})

afterEach(() => {
  vi.unstubAllGlobals()
})

const state = () => useEditor.getState()

async function settle(): Promise<void> {
  for (let i = 0; i < 30; i++) await new Promise<void>((r) => setTimeout(r, 0))
}

function source(patch: Partial<UrlSource>): UrlSource {
  return { linkKey: LINK_KEY, url: LINK.url, meta: null, fetchedAt: null, transcript: null, tracks: [], language: null, status: 'meta', error: null, run: null, anchorRow: null, clipped: false, ...patch }
}

interface Host {
  type: string
  props: Record<string, unknown>
}
function hosts(node: ReactNode, out: Host[] = []): Host[] {
  if (Array.isArray(node)) {
    for (const child of node) hosts(child as ReactNode, out)
    return out
  }
  if (!isValidElement(node)) return out
  const props = node.props as Record<string, unknown> & { children?: ReactNode }
  const type = node.type as unknown
  if (typeof type === 'string') {
    out.push({ type, props })
    return hosts(props.children, out)
  }
  if (typeof type === 'function') return hosts((type as (p: unknown) => ReactNode)(props), out)
  return hosts(props.children, out)
}
const statusHtml = (): string => renderToStaticMarkup(createElement(LinkTranscriptStatus))

describe('yt-dlp’s status in the store', () => {
  it('is read while not known, and again after Get transcript ends only while it is not ready', async () => {
    await state().readLinkTool()
    expect(statusAsked).toBe(1)
    expect(state().linkTool).toEqual({ ready: false })
    // Get transcript, whose first read fetched yt-dlp in main.
    toolReady = true
    const press = state().getTranscript()
    await settle()
    metaAnswers[0].resolve(META)
    await settle()
    captionAnswers[0].resolve({ linkKey: LINK_KEY, keys: ['en'], tracks: [{ key: 'en', kind: 'lines' }], transcript: NEW })
    await press
    await settle()
    // MUTATION (getTranscript's re-read removed): fails here.
    expect(statusAsked).toBe(2)
    expect(state().linkTool).toEqual({ ready: true })
    // Known ready: never asked again, not on the next press and not on the tile's opening.
    const again = state().getTranscript('en')
    await settle()
    captionAnswers[1].resolve({ linkKey: LINK_KEY, keys: ['en'], tracks: [{ key: 'en', kind: 'lines' }], transcript: NEW })
    await again
    await state().readLinkTool()
    await settle()
    // MUTATION (readLinkTool without its "known ready" guard): fails here.
    expect(statusAsked).toBe(2)
  })

  it('is read again after Whisper for a link and after a download’s collect, while not ready', async () => {
    useEditor.setState({ helperStatus: HELPER, speechModel: { present: true, bytes: 1, label: 'the speech model', host: 'huggingface.co', model: 'small' }, speechChoice: 'small' })
    useEditor.setState({ urlSource: source({ status: 'ready', meta: META, transcript: OLD }) })
    expect(await state().transcribeLink()).toBe('cancelled')
    await settle()
    // MUTATION (transcribeLink's re-read removed): fails here.
    expect(statusAsked).toBe(1)
    await state().collectIngest('job-made-up')
    await settle()
    // MUTATION (collectIngest's re-read removed): fails here.
    expect(statusAsked).toBe(2)
  })

  it('is read again after a download that failed or was stopped (it may have fetched yt-dlp first), once per job', async () => {
    await state().readLinkTool()
    expect(state().linkTool).toEqual({ ready: false })
    const asked = statusAsked
    toolReady = true
    const ended = (id: string, status: 'failed' | 'cancelled') => ({ id, presetId: 'ingest', status, ...(status === 'failed' ? { error: 'made-up refusal' } : {}) }) as never
    state().setJobs([ended('tool-after-1', 'cancelled')])
    await settle()
    expect(statusAsked).toBe(asked + 1)
    expect(state().linkTool).toEqual({ ready: true })
    // Twenty broadcasts of the same end ask nothing more; nor does a later failure once it is known ready.
    toolReady = false
    useEditor.setState({ linkTool: { ready: false } })
    for (let i = 0; i < 20; i++) state().setJobs([ended('tool-after-1', 'cancelled')])
    await settle()
    expect(statusAsked).toBe(asked + 1)
    toolReady = true
    state().setJobs([ended('tool-after-1', 'cancelled'), ended('tool-after-2', 'failed')])
    await settle()
    expect(statusAsked).toBe(asked + 2)
    expect(state().linkTool).toEqual({ ready: true })
  })

  it('a failed ask leaves it not known', async () => {
    ;(window.forge as unknown as { ingestStatus: () => Promise<never> }).ingestStatus = async () => {
      throw new Error('made-up')
    }
    useEditor.setState({ linkTool: { ready: false } })
    await state().readLinkTool()
    expect(state().linkTool).toBeNull()
  })

  it('the first-download line is drawn while yt-dlp is known not to be there, and goes once it is', () => {
    const panel = (): string => renderToStaticMarkup(createElement(IngestPanel))
    useEditor.setState({ linkTool: { ready: false } })
    expect(panel()).toContain(HINT)
    // MUTATION (the hint read from a state of the panel's own, set once on mount, as before): fails here.
    useEditor.setState({ linkTool: { ready: true } })
    expect(panel()).not.toContain(HINT)
    useEditor.setState({ linkTool: null })
    expect(panel()).not.toContain(HINT)
  })
})

describe('the reading line', () => {
  it('says yt-dlp is got first only while the store knows it is not there', () => {
    useEditor.setState({ urlSource: source({ status: 'meta' }) })
    useEditor.setState({ linkTool: null })
    expect(statusHtml()).toContain(`>${READING_LINK}<`)
    expect(statusHtml()).not.toContain(GETTING_YTDLP)
    useEditor.setState({ linkTool: { ready: true } })
    expect(statusHtml()).toContain(`>${READING_LINK}<`)
    // MUTATION (readingLine answering READING_LINK always): fails here.
    useEditor.setState({ linkTool: { ready: false } })
    expect(statusHtml()).toContain(`>${GETTING_YTDLP}<`)
    expect(statusHtml()).not.toContain(READING_LINK)
  })

  it('the same for Whisper’s first stage, and only for that stage', () => {
    useEditor.setState({ urlSource: null, linkListen: { linkKey: LINK_KEY, url: LINK.url, stage: 'meta', progress: null }, linkTool: { ready: false } })
    expect(statusHtml()).toContain(`>${GETTING_YTDLP}<`)
    useEditor.setState({ linkTool: null })
    expect(statusHtml()).toContain(`>${READING_LINK}<`)
    useEditor.setState({ linkTool: { ready: false }, linkListen: { linkKey: LINK_KEY, url: LINK.url, stage: 'sound', progress: null } })
    expect(statusHtml()).not.toContain(GETTING_YTDLP)
  })
})

describe('Get transcript’s Stop', () => {
  const stopButtons = (): Host[] => hosts(createElement(LinkTranscriptStatus)).filter((h) => h.props['data-transcript-stop'] !== undefined)

  it('is drawn beside the reading and fetching-captions lines only, titled what it does', () => {
    for (const status of ['meta', 'captions'] as const) {
      useEditor.setState({ urlSource: source({ status, meta: status === 'captions' ? META : null }) })
      const stops = stopButtons()
      expect(stops, status).toHaveLength(1)
      expect(stops[0].props.title).toBe(STOP_TRANSCRIPT)
      expect(stops[0].props['aria-label']).toBe(STOP_TRANSCRIPT)
    }
    for (const status of ['ready', 'failed', 'none', 'language'] as const) {
      useEditor.setState({ urlSource: source({ status, meta: META, transcript: status === 'ready' ? OLD : null, error: status === 'failed' ? 'made-up' : null }) })
      expect(stopButtons(), status).toHaveLength(0)
    }
  })

  it('with nothing before the press: the empty state back, the late answer dropped, and a second press works', async () => {
    const press = state().getTranscript()
    await settle()
    expect(state().urlSource?.status).toBe('meta')
    ;(stopButtons()[0].props.onClick as () => void)()
    expect(state().urlSource).toBeNull()
    metaAnswers[0].resolve(META)
    await press
    await settle()
    // The late details are dropped (with nothing on screen for the link, `current()` drops them whatever the turn).
    expect(state().urlSource).toBeNull()
    expect(captionAnswers).toHaveLength(0)
    // A second press goes through to the words.
    const second = state().getTranscript()
    await settle()
    metaAnswers[1].resolve(META)
    await settle()
    captionAnswers[0].resolve({ linkKey: LINK_KEY, keys: ['en'], tracks: [{ key: 'en', kind: 'lines' }], transcript: NEW })
    await second
    expect(state().urlSource?.status).toBe('ready')
    expect(state().urlSource?.transcript).toBe(NEW)
  })

  it('with words before the press: those words come back, and the late captions do not replace them', async () => {
    const before = source({ status: 'ready', meta: META, transcript: OLD, tracks: [{ key: 'en', kind: 'lines' }], language: 'en' })
    useEditor.setState({ urlSource: before })
    // A language chosen again: the details are known, so it fetches the captions.
    const press = state().getTranscript('en')
    await settle()
    expect(state().urlSource?.status).toBe('captions')
    state().stopTranscript()
    // MUTATION (stopTranscript putting back the empty state whatever was there): fails here.
    expect(state().urlSource).toBe(before)
    captionAnswers[0].resolve({ linkKey: LINK_KEY, keys: ['en'], tracks: [{ key: 'en', kind: 'lines' }], transcript: NEW })
    await press
    await settle()
    // MUTATION (stopTranscript without raising urlFetchSeq): the late captions land over the words, and this fails.
    expect(state().urlSource).toBe(before)
    expect(state().urlSource?.transcript).toBe(OLD)
  })

  it('a stopped press opens nothing when its answer comes late: the panel stays as the person left it', async () => {
    const before = source({ status: 'ready', meta: META, transcript: OLD, tracks: [{ key: 'en', kind: 'lines' }], language: 'en' })
    useEditor.setState({ urlSource: before })
    const shut = state().foldout
    const button = hosts(createElement(GetTranscriptButton)).find((h) => h.type === 'button')!
    ;(button.props.onClick as () => void)()
    await settle()
    expect(state().urlSource?.status).toBe('captions')
    state().stopTranscript()
    expect(state().urlSource).toBe(before)
    captionAnswers[0].resolve({ linkKey: LINK_KEY, keys: ['en'], tracks: [{ key: 'en', kind: 'lines' }], transcript: NEW })
    await settle()
    expect(state().foldout).toEqual(shut)
    // A press that is not stopped still opens the panel on its words.
    ;(hosts(createElement(GetTranscriptButton)).find((h) => h.type === 'button')!.props.onClick as () => void)()
    await settle()
    captionAnswers[1].resolve({ linkKey: LINK_KEY, keys: ['en'], tracks: [{ key: 'en', kind: 'lines' }], transcript: NEW })
    await settle()
    expect(state().urlSource?.transcript).toBe(NEW)
    expect(state().foldout).not.toEqual(shut)
  })

  it('never puts back a record that was itself still reading: the empty state instead', async () => {
    useEditor.setState({ urlSource: source({ status: 'meta' }) })
    const press = state().getTranscript()
    await settle()
    expect(state().urlSource?.status).toBe('meta')
    state().stopTranscript()
    expect(state().urlSource).toBeNull()
    for (const answer of metaAnswers) answer.resolve(META)
    await press
  })

  it('does nothing outside the reading and fetching states', () => {
    const ready = source({ status: 'ready', meta: META, transcript: OLD })
    useEditor.setState({ urlSource: ready })
    state().stopTranscript()
    expect(state().urlSource).toBe(ready)
  })
})
