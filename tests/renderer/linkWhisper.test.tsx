import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createElement, Fragment, isValidElement, type ReactNode } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { linkCacheKey, parseLink } from '@shared/ingest/url'
import type { IngestRequest, LinkMeta } from '@shared/ingest/args'
import { runFromRows, runRange } from '@shared/ingest/wordRun'
import type { LinkClip } from '@shared/ingest/linkClip'
import { HEARD_WORDS_GONE, LISTEN_BUSY, LISTEN_NOT_KEPT, LISTEN_NO_WORDS, heardTranscript, type ListenProgress } from '@shared/ingest/listen'
import { SPEECH_MODEL_NOT_DOWNLOADED } from '@shared/asr/speechModel'
import { SIDECAR_METHODS } from '@shared/sidecar/protocol'
import type { SidecarStatus } from '@shared/sidecar/status'
import { BEST_CLIPS_CANNOT_LISTEN, BEST_CLIPS_NEEDS_TRANSCRIPT, shownBestClips } from '@shared/bestclips/session'
import type { BestClipsResult } from '@shared/bestclips/run'
import { wordSourceOf } from '@shared/director/run'
import type { MediaAsset } from '@shared/timeline'
import type { Transcript, Word } from '@shared/transcript'

/*
 * "Transcribe with Whisper" for a LINK (the clip maker's lane 2, piece 3;
 * design 7), through the store and the URL tile: the gate before anything is
 * fetched, the details read first, main's press with the project's Listen for
 * words, the two stages' lines, the stop, the failure, one press at a time,
 * the words landing as the link's (and not over another link's on screen),
 * a second press replacing them, Clip download carrying them as the speech
 * model's, and the collect that finds them gone. window.forge is the test's
 * own: nothing is downloaded and no model runs. Every word is made up.
 *
 * Rendered to static markup, the store mocked to a plain selector over the
 * REAL store's state (ingestPanel.test.tsx's way), so every press runs the
 * real action.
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

const { useEditor, heardWordsLand } = await import('../../src/renderer/src/store')
const { IngestPanel } = await import('../../src/renderer/src/components/IngestPanel')
const LT = await import('../../src/renderer/src/components/tools/LinkTranscript')
const { BestClipsPointer } = await import('../../src/renderer/src/components/tools/BestClips')
const {
  GetTranscriptButton,
  LinkTranscriptStatus,
  TranscribeWithWhisper,
  WHISPER_BUTTON,
  LISTEN_SOUND,
  LISTEN_WORDS,
  LISTEN_FAILED,
  LISTEN_ELSEWHERE,
  READING_LINK,
  STOP_LISTEN,
  whisperLinkTitle,
  whisperLinkAgainTitle,
  whisperLinkOverCaptionsTitle,
  GET_TRANSCRIPT_TITLE,
  GET_TRANSCRIPT_OVER_HEARD_TITLE
} = LT

const URL = 'https://www.youtube.com/watch?v=MadeUpTalkA'
const OTHER = 'https://www.youtube.com/watch?v=MadeUpTalkB'
const LINK = parseLink(URL)!
const LINK_KEY = linkCacheKey(LINK)

const HELPER: SidecarStatus = {
  state: 'ready',
  source: { kind: 'env', python: 'C:\\Python312\\python.exe' },
  hello: { protocolVersion: 1, python: '3.12.10', platform: 'Windows-AMD64', capabilities: [SIDECAR_METHODS.transcribe], degraded: {}, executable: 'python.exe', prefix: '.', path: [] }
}
const NO_HELPER: SidecarStatus = {
  state: 'absent',
  offer: { supported: true, kind: 'install', bytes: 213_456_789, bytesOnDisk: 731_234_567, hosts: ['files.pythonhosted.org', 'github.com'] }
}
const SPEECH = { present: true, bytes: 486_539_264, label: 'the speech model', host: 'huggingface.co', model: 'small' as const }

function meta(url: string): LinkMeta {
  return {
    id: parseLink(url)!.videoId,
    title: 'A made-up talk',
    duration: 20,
    language: 'en',
    chapters: [{ start_time: 0, end_time: 20, title: 'All of it' }],
    heatmap: null,
    channel: 'Made-up channel',
    uploader: 'Made-up channel',
    webpage_url: parseLink(url)!.url,
    hasCaptions: false
  }
}

const NAMES = ['zor', 'plim', 'tavek', 'mubo', 'senra', 'drav', 'oppen', 'vestra']
/** Eight made-up words in two sentences, as the helper answers, made into the link's transcript as main makes it. */
function heard(url: string, model = 'faster-whisper/small/int8'): Transcript {
  const words: Word[] = NAMES.map((text, i) => ({
    index: i,
    text: i === 3 || i === 7 ? `${text}.` : text,
    startMs: 1_000 + i * 600 + (i >= 4 ? 2_000 : 0),
    endMs: 1_400 + i * 600 + (i >= 4 ? 2_000 : 0),
    confidence: 0.9
  }))
  return heardTranscript({ language: 'en', durationMs: 20_000, model, words }, linkCacheKey(parseLink(url)!))
}

/** A press main is answering, settled by the test. */
interface Pending {
  request: { url: string; initialPrompt?: string }
  resolve: (t: Transcript) => void
  reject: (e: Error) => void
}

let presses: Pending[] = []
let metaAsked: string[] = []
let cancels: string[] = []
let started: { request: IngestRequest; clip: LinkClip | null }[] = []
let collected: unknown = null

beforeEach(() => {
  presses = []
  metaAsked = []
  cancels = []
  started = []
  collected = null
  vi.stubGlobal('window', {
    forge: {
      ingestMeta: async (url: string) => {
        metaAsked.push(url)
        return meta(url)
      },
      ingestCaptions: async (url: string) => ({ linkKey: linkCacheKey(parseLink(url)!), keys: ['en', 'en-orig'], tracks: [], transcript: null }),
      ingestListen: (request: { url: string; initialPrompt?: string }) =>
        new Promise<Transcript>((resolve, reject) => presses.push({ request, resolve, reject })),
      cancelListen: async (url: string) => {
        cancels.push(url)
      },
      ingestCaptionTrack: async () => {
        throw new Error('The captions this clip was picked from are no longer on this machine')
      },
      startIngest: async (request: IngestRequest, clip?: LinkClip | null) => {
        started.push({ request, clip: clip ?? null })
        return { id: `job-${started.length}`, presetId: 'ingest', status: 'queued' }
      },
      collectIngest: async () => collected
    }
  })
  useEditor.setState(useEditor.getInitialState())
  useEditor.getState().setIngest({ url: URL })
})

afterEach(() => {
  vi.unstubAllGlobals()
})

const state = () => useEditor.getState()

/** The helper able to transcribe and the small model on disk: the gate open. */
function gateOpen(): void {
  useEditor.setState({ helperStatus: HELPER, speechModel: { ...SPEECH }, speechChoice: 'small' })
}

async function until(what: string, ok: () => boolean, ms = 2000): Promise<void> {
  const end = Date.now() + ms
  while (!ok()) {
    if (Date.now() > end) throw new Error(`timed out waiting for ${what}`)
    await new Promise((r) => setTimeout(r, 1))
  }
}

/** Press, and wait for main to be asked. */
async function pressed(): Promise<{ outcome: Promise<string>; press: Pending }> {
  const before = presses.length
  const outcome = state().transcribeLink()
  await until('main asked', () => presses.length > before)
  return { outcome, press: presses[presses.length - 1] }
}

/* ------------------------------------------------------------- walking */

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
  if (typeof type === 'function') {
    if ((type as { prototype?: { isReactComponent?: unknown } }).prototype?.isReactComponent) return out
    return hosts((type as (p: unknown) => ReactNode)(props), out)
  }
  const inner = (type as { type?: unknown } | null)?.type
  if (typeof inner === 'function') return hosts((inner as (p: unknown) => ReactNode)(props), out)
  if (typeof type === 'object' && type !== null) return out
  return hosts(props.children, out)
}

function textOf(node: ReactNode): string {
  if (typeof node === 'string' || typeof node === 'number') return String(node)
  if (Array.isArray(node)) return node.map((n) => textOf(n as ReactNode)).join('')
  if (isValidElement(node)) return textOf((node.props as { children?: ReactNode }).children)
  return ''
}

const Row = (): ReactNode => createElement(Fragment, null, createElement(GetTranscriptButton), createElement(TranscribeWithWhisper), createElement(LinkTranscriptStatus))
const rowHosts = (): Host[] => hosts(createElement(Row))
const button = (label: string): Host | undefined => rowHosts().find((h) => h.type === 'button' && textOf(h.props.children as ReactNode).trim() === label)
const whisper = (): Host | undefined => button(WHISPER_BUTTON)
const tile = (): string => renderToStaticMarkup(createElement(IngestPanel))

/* ---------------------------------------------------------------- tests */

/** The link's caption track, as main answers Get transcript: the same eight made-up words, a site's automatic track. */
function captionsAnswer(url: string): void {
  const linkKey = linkCacheKey(parseLink(url)!)
  ;(window.forge as unknown as { ingestCaptions: (u: string) => Promise<unknown> }).ingestCaptions = async () => ({
    linkKey,
    keys: ['en', 'en-orig'],
    tracks: [{ key: 'en-orig', kind: 'asr', path: '/made-up/track.json3' }],
    transcript: { ...heard(url), model: 'youtube-asr' }
  })
}

describe('Transcribe with Whisper for a link, through the store', () => {
  it('is refused before anything is fetched unless the AI helper can transcribe and the chosen speech model is on disk', async () => {
    /** The press's outcome, or 'pending' if it is still waiting on something after a moment: a press that went on to fetch fails here rather than hanging. */
    const settled = (p: Promise<string>): Promise<string> => Promise.race([p, new Promise<string>((r) => setTimeout(() => r('pending'), 20))])
    useEditor.setState({ helperStatus: NO_HELPER, speechModel: { ...SPEECH } })
    expect(await settled(state().transcribeLink())).toBe('refused')
    useEditor.setState({ helperStatus: HELPER, speechModel: { ...SPEECH, present: false } })
    expect(await settled(state().transcribeLink())).toBe('refused')
    useEditor.setState({ helperStatus: null, speechModel: { ...SPEECH } })
    expect(await settled(state().transcribeLink())).toBe('refused')
    expect(metaAsked).toEqual([])
    expect(presses).toEqual([])
    expect(state().linkListen).toBeNull()
  })

  it('reads the details first when Get transcript has not, then asks main with the canonical link and the project’s Listen for words — the whole video, never a range', async () => {
    gateOpen()
    state().setVocabulary('Zorvath, Quelmira')
    // Just a part of it set: the press still takes the whole video (the rows must be in its clock).
    state().setIngest({ url: `${URL}&t=30s`, useRange: true, startMs: 30_000, endMs: 60_000 })
    const outcome = state().transcribeLink()
    expect(state().linkListen).toMatchObject({ linkKey: LINK_KEY, url: LINK.url, stage: 'meta' })
    await until('main asked', () => presses.length === 1)
    expect(metaAsked).toEqual([LINK.url])
    expect(Object.keys(presses[0].request).sort()).toEqual(['initialPrompt', 'url'])
    expect(presses[0].request.url).toBe(LINK.url)
    expect(presses[0].request.initialPrompt).toContain('Zorvath')
    expect(state().linkListen?.stage).toBe('sound')
    presses[0].resolve(heard(URL))
    expect(await outcome).toBe('done')
    expect(state().linkListen).toBeNull()
  })

  it('lands the words exactly as captions’ words land: the link’s record, ready, no track, no run, marked as the speech model’s, the details kept', async () => {
    gateOpen()
    const { outcome, press } = await pressed()
    const words = heard(URL)
    press.resolve(words)
    expect(await outcome).toBe('done')
    const source = state().urlSource!
    expect(source).toMatchObject({ linkKey: LINK_KEY, url: LINK.url, status: 'ready', tracks: [], run: null, clipped: false, bySpeechModel: true, error: null })
    expect(source.transcript).toBe(words)
    expect(source.meta?.title).toBe('A made-up talk')
    expect(source.fetchedAt).not.toBeNull()
    // Trusted as Whisper's words, not as a site's automatic track.
    expect(wordSourceOf(source.transcript!)).toBe('whisper')
  })

  it('reuses details Get transcript read, and asks main straight away', async () => {
    gateOpen()
    await state().getTranscript()
    expect(state().urlSource?.status).toBe('none')
    expect(metaAsked).toHaveLength(1)
    const outcome = state().transcribeLink()
    expect(state().linkListen?.stage).toBe('sound')
    await until('main asked', () => presses.length === 1)
    expect(metaAsked).toHaveLength(1)
    presses[0].resolve(heard(URL))
    expect(await outcome).toBe('done')
  })

  it('follows main’s progress for its own link only', async () => {
    gateOpen()
    const { outcome, press } = await pressed()
    const update = (p: Partial<ListenProgress>): void => state().setListenProgress({ linkKey: LINK_KEY, stage: 'sound', progress: null, ...p })
    update({ stage: 'sound', progress: 0.4 })
    expect(state().linkListen).toMatchObject({ stage: 'sound', progress: 0.4 })
    state().setListenProgress({ linkKey: linkCacheKey(parseLink(OTHER)!), stage: 'words', progress: 0.9 })
    expect(state().linkListen).toMatchObject({ stage: 'sound', progress: 0.4 })
    update({ stage: 'words', progress: 0.25 })
    expect(state().linkListen).toMatchObject({ stage: 'words', progress: 0.25 })
    press.resolve(heard(URL))
    await outcome
  })

  it('stops through main once main has started, and a stop is not a failure', async () => {
    gateOpen()
    const { outcome, press } = await pressed()
    state().cancelListen()
    expect(cancels).toEqual([LINK.url])
    press.reject(new Error('Cancelled'))
    expect(await outcome).toBe('cancelled')
    expect(state().linkListen).toBeNull()
    expect(state().linkListenFailed).toBeNull()
    expect(state().urlSource?.transcript ?? null).toBeNull()
  })

  it('stops at once while the details are read, and the late answer is dropped without asking main', async () => {
    gateOpen()
    let answer: (m: LinkMeta) => void = () => undefined
    ;(window.forge as unknown as { ingestMeta: (url: string) => Promise<LinkMeta> }).ingestMeta = () => new Promise((r) => (answer = r))
    const outcome = state().transcribeLink()
    expect(state().linkListen?.stage).toBe('meta')
    state().cancelListen()
    expect(state().linkListen).toBeNull()
    expect(cancels).toEqual([])
    answer(meta(URL))
    expect(await outcome).toBe('cancelled')
    expect(presses).toEqual([])
  })

  it('says a failure in its own words, asks after a model gone from disk, and a new press clears the failure', async () => {
    gateOpen()
    let { outcome, press } = await pressed()
    press.reject(new Error('made-up: the link is private'))
    expect(await outcome).toBe('failed')
    expect(state().linkListenFailed).toEqual({ linkKey: LINK_KEY, error: 'made-up: the link is private' })
    const html = tile()
    expect(html).toContain(LISTEN_FAILED)
    expect(html).toContain('made-up: the link is private')
    ;({ outcome, press } = await pressed())
    expect(state().linkListenFailed).toBeNull()
    press.reject(new Error(`${SPEECH_MODEL_NOT_DOWNLOADED} (small)`))
    expect(await outcome).toBe('failed')
    expect(state().speechModel).toBeNull()
  })

  it('says so when the speech model heard no words, and keeps no record', async () => {
    gateOpen()
    const { outcome, press } = await pressed()
    press.resolve({ ...heard(URL), words: [], segments: [] })
    expect(await outcome).toBe('failed')
    expect(state().linkListenFailed?.error).toBe(LISTEN_NO_WORDS)
    expect(state().urlSource?.transcript ?? null).toBeNull()
  })

  it('runs one press at a time: another link’s press is refused in plain words, and so is a second press of the same link', async () => {
    gateOpen()
    const { outcome, press } = await pressed()
    state().setIngest({ url: OTHER })
    expect(await state().transcribeLink()).toBe('refused')
    expect(state().notices.map((n) => n.text)).toContain(LISTEN_BUSY)
    state().setIngest({ url: URL })
    expect(await state().transcribeLink()).toBe('refused')
    expect(presses).toHaveLength(1)
    press.resolve(heard(URL))
    await outcome
  })

  it('does not fetch the captions while it makes the same link’s words, nor start while they are fetched', async () => {
    gateOpen()
    const { outcome, press } = await pressed()
    const asked = metaAsked.length
    await state().getTranscript()
    expect(metaAsked).toHaveLength(asked)
    press.resolve(heard(URL))
    await outcome
    useEditor.setState((s) => ({ urlSource: { ...s.urlSource!, status: 'captions' } }))
    expect(await state().transcribeLink()).toBe('refused')
  })

  it('a second press replaces the words, and with them the run and a Best clips result made on the old ones', async () => {
    gateOpen()
    let { outcome, press } = await pressed()
    const first = heard(URL)
    press.resolve(first)
    await outcome
    state().setUrlRun(runFromRows(first, 0, 0))
    expect(state().urlSource?.run).not.toBeNull()
    const result = { cards: [], candidates: { windows: [] } } as unknown as BestClipsResult
    useEditor.setState((s) => ({ bestClips: { ...s.bestClips, last: { linkKey: LINK_KEY, targetMs: s.bestClips.targetMs, picks: s.bestClips.picks, transcript: first, result } } }))
    expect(shownBestClips(state().bestClips, state().urlSource)).toBe(result)
    ;({ outcome, press } = await pressed())
    const second = heard(URL, 'faster-whisper/medium/int8')
    press.resolve(second)
    await outcome
    expect(state().urlSource?.transcript).toBe(second)
    expect(state().urlSource?.run).toBeNull()
    expect(shownBestClips(state().bestClips, state().urlSource)).toBeNull()
  })

  it('replaces CAPTIONS’ words with the speech model’s (marked, no track, the run, clipped and the cards gone), and Get transcript after it takes the mark off again', async () => {
    gateOpen()
    captionsAnswer(URL)
    await state().getTranscript()
    const captions = state().urlSource!
    expect(captions).toMatchObject({ status: 'ready', tracks: [{ key: 'en-orig', kind: 'asr' }] })
    expect(captions.bySpeechModel).toBeUndefined()
    state().setUrlRun(runFromRows(captions.transcript!, 1, 2))
    useEditor.setState((s) => ({ urlSource: { ...s.urlSource!, clipped: true } }))
    const result = { cards: [], candidates: { windows: [] } } as unknown as BestClipsResult
    useEditor.setState((s) => ({ bestClips: { ...s.bestClips, last: { linkKey: LINK_KEY, targetMs: s.bestClips.targetMs, picks: s.bestClips.picks, transcript: captions.transcript!, result } } }))
    expect(shownBestClips(state().bestClips, state().urlSource)).toBe(result)

    // Whisper over the captions: pressable, and it replaces them.
    expect(whisper()!.props.disabled).toBe(false)
    const { outcome, press } = await pressed()
    const words = heard(URL)
    press.resolve(words)
    expect(await outcome).toBe('done')
    const after = state().urlSource!
    expect(after.transcript).toBe(words)
    expect(after).toMatchObject({ tracks: [], bySpeechModel: true, run: null, clipped: false })
    expect(shownBestClips(state().bestClips, state().urlSource)).toBeNull()
    state().setUrlRun(runFromRows(words, 1, 1))
    await state().clipItFromLink()
    expect(started.at(-1)?.clip?.transcriptFrom).toMatchObject({ keys: [], bySpeechModel: true })

    // Get transcript again: the captions' words, their track, no mark.
    await state().getTranscript()
    const back = state().urlSource!
    expect(back.status).toBe('ready')
    expect(back.tracks.map((t) => t.key)).toEqual(['en-orig'])
    expect(back.bySpeechModel).toBeUndefined()
    state().setUrlRun(runFromRows(back.transcript!, 1, 1))
    await state().clipItFromLink()
    const sent = started.at(-1)?.clip?.transcriptFrom
    expect(sent?.keys).toEqual(['en-orig'])
    expect(sent?.bySpeechModel).toBeUndefined()
  })

  it('closes a card’s question asked over the captions’ words when the speech model’s words land over them', async () => {
    gateOpen()
    captionsAnswer(URL)
    await state().getTranscript()
    const captions = state().urlSource!.transcript!
    const card = { windowId: 'w1', startMs: 1_000, endMs: 6_000, words: 8, title: 'zor plim', why: 'Made up.', scoredBy: 'signals' as const }
    useEditor.setState({ bestClipsQuestion: { key: `${LINK_KEY}|1000-6000`, card, linkKey: LINK_KEY, transcript: captions } })
    const { outcome, press } = await pressed()
    press.resolve(heard(URL))
    expect(await outcome).toBe('done')
    // MUTATION (the landing set without bestClipsQuestion: null): the question over the old words stays open.
    expect(state().bestClipsQuestion).toBeNull()
  })

  it('says a failure from main in plain words, without Electron’s "Error invoking remote method" wrapper', async () => {
    gateOpen()
    const { outcome, press } = await pressed()
    press.reject(new Error("Error invoking remote method 'ingest:listen': Error: made-up: the video is private"))
    expect(await outcome).toBe('failed')
    expect(state().linkListenFailed).toEqual({ linkKey: LINK_KEY, error: 'made-up: the video is private' })
    // The same wrapper round a Stop is still a stop, and a failure that merely mentions cancelling is still a failure.
    let next = await pressed()
    next.press.reject(new Error("Error invoking remote method 'ingest:listen': CancelledError: Cancelled"))
    expect(await next.outcome).toBe('cancelled')
    expect(state().linkListenFailed).toBeNull()
    next = await pressed()
    next.press.reject(new Error('made-up: the upload was cancelled by its owner'))
    expect(await next.outcome).toBe('failed')
    expect(state().linkListenFailed?.error).toBe('made-up: the upload was cancelled by its owner')
  })

  it('lands over another link that shows NO words (no captions, a failure, a language to pick), but not over one whose captions are being read', async () => {
    gateOpen()
    const otherKey = linkCacheKey(parseLink(OTHER)!)
    const otherRecord = (status: 'none' | 'failed' | 'language' | 'captions' | 'meta') => ({
      linkKey: otherKey, url: parseLink(OTHER)!.url, meta: null, fetchedAt: null, transcript: null, tracks: [], language: null, status, error: status === 'failed' ? 'made-up' : null, run: null, anchorRow: null, clipped: false
    })
    state().setIngest({ url: OTHER })
    for (const status of ['none', 'failed', 'language'] as const) {
      useEditor.setState({ urlSource: otherRecord(status) })
      expect(heardWordsLand(state(), LINK_KEY)).toBe(true)
    }
    for (const status of ['captions', 'meta'] as const) {
      useEditor.setState({ urlSource: otherRecord(status) })
      expect(heardWordsLand(state(), LINK_KEY)).toBe(false)
    }
    // End to end: the press finishes while the other link says it has no captions — the words are kept, no notice.
    state().setIngest({ url: URL })
    const { outcome, press } = await pressed()
    state().setIngest({ url: OTHER })
    useEditor.setState({ urlSource: otherRecord('none') })
    const words = heard(URL)
    press.resolve(words)
    expect(await outcome).toBe('done')
    expect(state().urlSource?.linkKey).toBe(LINK_KEY)
    expect(state().urlSource?.transcript).toBe(words)
    expect(state().notices.map((n) => n.text)).not.toContain(LISTEN_NOT_KEPT)
  })

  it('never lands over another link’s words the box shows: the finished words are not kept, and a notice says so', async () => {
    gateOpen()
    const { outcome, press } = await pressed()
    // The owner pasted another link and fetched its captions meanwhile.
    state().setIngest({ url: OTHER })
    const other = heard(OTHER)
    useEditor.setState({
      urlSource: { linkKey: linkCacheKey(parseLink(OTHER)!), url: parseLink(OTHER)!.url, meta: null, fetchedAt: null, transcript: other, tracks: [{ key: 'en-orig', kind: 'asr' }], language: 'en', status: 'ready', error: null, run: null, anchorRow: null, clipped: false }
    })
    expect(heardWordsLand(state(), LINK_KEY)).toBe(false)
    press.resolve(heard(URL))
    expect(await outcome).toBe('cancelled')
    expect(state().urlSource?.transcript).toBe(other)
    expect(state().notices.map((n) => n.text)).toContain(LISTEN_NOT_KEPT)
    // With no words of its own on screen (an empty box), the record is free to take them.
    state().setIngest({ url: '' })
    expect(heardWordsLand(state(), LINK_KEY)).toBe(true)
  })
})

describe('the word "Whisper" on screen', () => {
  it('is written in a notice only as the button’s own name: elsewhere the thing is "the speech model"', () => {
    for (const notice of [HEARD_WORDS_GONE, LISTEN_NOT_KEPT, LISTEN_NO_WORDS]) {
      expect(notice.split(WHISPER_BUTTON).join('')).not.toMatch(/whisper/i)
    }
  })
})

describe('Clip download on the speech model’s words', () => {
  async function heardRun(): Promise<Transcript> {
    gateOpen()
    const { outcome, press } = await pressed()
    const words = heard(URL)
    press.resolve(words)
    await outcome
    state().setUrlRun(runFromRows(words, 1, 1))
    return words
  }

  it('starts one exact job of the run’s range, its words carried as the speech model’s, with no track', async () => {
    const words = await heardRun()
    await state().clipItFromLink()
    expect(started).toHaveLength(1)
    const range = runRange(words, state().urlSource!.run!)
    expect(started[0].request.range).toEqual(range)
    expect(started[0].clip?.transcriptFrom).toMatchObject({ linkKey: LINK_KEY, keys: [], bySpeechModel: true, range })
    expect(state().urlSource?.clipped).toBe(true)
  })

  it('lands the clip with the run’s words while they are on screen, and without them, saying why, once they are gone', async () => {
    const words = await heardRun()
    await state().clipItFromLink()
    const clip = started[0].clip!
    const asset: MediaAsset = { id: 'asset-dl', path: '/downloads/x.mp4', name: 'A made-up talk', kind: 'video', durationFrames: 300, width: 1280, height: 720, fps: 30, hasVideo: true, hasAudio: true, size: 1 }
    collected = { path: asset.path, asset, cached: false, approximateRange: false, requestedRange: clip.transcriptFrom.range, stems: null, link: clip }
    await state().collectIngest('job-1')
    const run = state().urlSource!.run!
    expect(run.to).toBeGreaterThan(run.from)
    expect(state().project.transcripts[asset.id]?.words.map((w) => w.text)).toEqual(words.words.slice(run.from, run.to + 1).map((w) => w.text))
    expect(state().notices.map((n) => n.text).some((t) => t.includes('without its words'))).toBe(false)

    // Gone: the record replaced by another link's (or a reload took it).
    state().addAnotherClip()
    state().setUrlRun(runFromRows(words, 1, 1))
    await state().clipItFromLink()
    useEditor.setState({ urlSource: null })
    collected = { path: '/downloads/y.mp4', asset: { ...asset, id: 'asset-dl2', path: '/downloads/y.mp4' }, cached: false, approximateRange: false, requestedRange: clip.transcriptFrom.range, stems: null, link: started[1].clip }
    await state().collectIngest('job-2')
    expect(state().project.transcripts['asset-dl2']).toBeUndefined()
    expect(state().notices.map((n) => n.text)).toContain(`That clip landed without its words: ${HEARD_WORDS_GONE}`)
  })
})

describe('the URL tile for a link', () => {
  it('draws Transcribe with Whisper after Get transcript, quiet, titled with what it downloads and the chosen model, for any link', () => {
    gateOpen()
    const all = rowHosts().filter((h) => h.type === 'button')
    const names = all.map((h) => textOf(h.props.children as ReactNode).trim())
    expect(names.indexOf(WHISPER_BUTTON)).toBeGreaterThan(names.indexOf('Get transcript'))
    const b = whisper()!
    expect(b.props.disabled).toBe(false)
    expect(b.props.title).toBe(whisperLinkTitle('small'))
    expect(String(b.props.title)).toContain('Nothing is downloaded before you press')
    expect(String(b.props.className)).not.toContain('bg-accent-500')
    // Not for an empty box, nor for text that is not a link.
    state().setIngest({ url: '' })
    expect(whisper()).toBeUndefined()
    state().setIngest({ url: 'not a link' })
    expect(whisper()).toBeUndefined()
  })

  it('says a press replaces the words once the link has some, and says again what it downloads', async () => {
    gateOpen()
    const { outcome, press } = await pressed()
    press.resolve(heard(URL))
    await outcome
    expect(whisper()!.props.title).toBe(whisperLinkAgainTitle('small'))
    expect(String(whisper()!.props.title)).toContain('MB an hour, the whole video')
    // Get transcript now says its captions would replace the speech model's words.
    expect(button('Get transcript')!.props.title).toBe(GET_TRANSCRIPT_OVER_HEARD_TITLE)
  })

  it('over CAPTIONS’ words, says what it downloads (the size, the whole video) and that the captions’ words go — never "again"', async () => {
    gateOpen()
    captionsAnswer(URL)
    await state().getTranscript()
    expect(state().urlSource?.status).toBe('ready')
    const title = String(whisper()!.props.title)
    expect(title).toBe(whisperLinkOverCaptionsTitle('small'))
    expect(title).toContain('MB an hour, the whole video')
    expect(title).toContain('captions’ words')
    expect(title).not.toContain('again')
    expect(button('Get transcript')!.props.title).toBe(GET_TRANSCRIPT_TITLE)
  })

  it('opens the words beside the picture when the press it made lands them, and not when it fails', async () => {
    gateOpen()
    useEditor.setState({ foldout: { open: false, tab: 'clips', words: 'link' } })
    ;(whisper()!.props.onClick as () => void)()
    await until('main asked', () => presses.length === 1)
    presses[0].reject(new Error('made-up: offline'))
    await until('the press ended', () => state().linkListen === null)
    await new Promise((r) => setTimeout(r, 5))
    expect(state().foldout.open).toBe(false)
    ;(whisper()!.props.onClick as () => void)()
    await until('main asked again', () => presses.length === 2)
    presses[1].resolve(heard(URL))
    await until('the panel opened', () => state().foldout.open)
    expect(state().foldout).toMatchObject({ open: true, tab: 'transcript', words: 'link' })
  })

  it('Best clips points at no press while Whisper makes the words of the link in the box (both presses are greyed)', async () => {
    gateOpen()
    const pointer = (): string => renderToStaticMarkup(createElement(BestClipsPointer))
    expect(pointer()).toContain(BEST_CLIPS_NEEDS_TRANSCRIPT)
    const { outcome, press } = await pressed()
    expect(pointer()).not.toContain(BEST_CLIPS_NEEDS_TRANSCRIPT)
    // A no-captions link being transcribed: not the "no captions, press Whisper" line either.
    useEditor.setState({ urlSource: { linkKey: LINK_KEY, url: LINK.url, meta: meta(URL), fetchedAt: null, transcript: null, tracks: [], language: null, status: 'none', error: null, run: null, anchorRow: null, clipped: false } })
    expect(pointer()).not.toContain(BEST_CLIPS_CANNOT_LISTEN)
    // Another link in the box while it runs: that link's pointer is said as ever.
    state().setIngest({ url: OTHER })
    expect(pointer()).toContain(BEST_CLIPS_NEEDS_TRANSCRIPT)
    state().setIngest({ url: URL })
    press.resolve(heard(URL))
    await outcome
  })

  it('draws each stage’s line with how far and its stop, greys itself and Get transcript, and stops through the store', async () => {
    gateOpen()
    let answer: (m: LinkMeta) => void = () => undefined
    ;(window.forge as unknown as { ingestMeta: (url: string) => Promise<LinkMeta> }).ingestMeta = () => new Promise((r) => (answer = r))
    const outcome = state().transcribeLink()
    expect(tile()).toContain(READING_LINK)
    answer(meta(URL))
    await until('main asked', () => presses.length === 1)
    state().setListenProgress({ linkKey: LINK_KEY, stage: 'sound', progress: 0.4 })
    let html = tile()
    expect(html).toContain(LISTEN_SOUND)
    expect(html).toContain('40%')
    expect(whisper()!.props.disabled).toBe(true)
    expect(button('Get transcript')!.props.disabled).toBe(true)
    state().setListenProgress({ linkKey: LINK_KEY, stage: 'words', progress: 0.25 })
    html = tile()
    expect(html).toContain(LISTEN_WORDS)
    expect(html).toContain('25%')
    const stop = rowHosts().find((h) => h.props['data-listen-stop'] !== undefined)!
    expect(stop.props.title).toBe(STOP_LISTEN)
    ;(stop.props.onClick as () => void)()
    expect(cancels).toEqual([LINK.url])
    presses[0].reject(new Error('Cancelled'))
    await outcome
    expect(tile()).not.toContain(LISTEN_WORDS)
  })

  it('shows another link’s press under this link’s row, greyed and titled so, with that press’s stop', async () => {
    gateOpen()
    const { outcome, press } = await pressed()
    state().setIngest({ url: OTHER })
    expect(tile()).toContain(LISTEN_ELSEWHERE)
    expect(whisper()!.props.disabled).toBe(true)
    expect(whisper()!.props.title).toBe(LISTEN_BUSY)
    press.resolve(heard(URL))
    await outcome
  })

  it('greys itself with the reason while the gate is shut, with the pointer, the speech model’s press or the helper starting under the row — and pressing nothing downloads', () => {
    useEditor.setState({ helperStatus: NO_HELPER })
    expect(whisper()!.props.disabled).toBe(true)
    expect(tile()).toContain('data-helper-pointer')
    // The markup tests/integration/m0Exit.int.test.ts reads on a real link with no captions (skipped without the network).
    expect(tile()).toMatch(/<button type="button" data-whisper=""[^>]*disabled=""[^>]*>(?:(?!<\/button>).)*Transcribe with Whisper<\/button>/)
    useEditor.setState({ helperStatus: HELPER, speechModel: { ...SPEECH, present: false } })
    expect(whisper()!.props.disabled).toBe(true)
    expect(tile()).toContain('data-speech-press')
    useEditor.setState({ helperStatus: null })
    expect(whisper()!.props.title).toBe('the AI helper is starting')
    expect(started).toEqual([])
    expect(presses).toEqual([])
  })

  it('shows the failure only while a press could be tried again', async () => {
    gateOpen()
    const { outcome, press } = await pressed()
    press.reject(new Error('made-up: offline'))
    await outcome
    expect(tile()).toContain(LISTEN_FAILED)
    useEditor.setState({ helperStatus: NO_HELPER })
    expect(tile()).not.toContain(LISTEN_FAILED)
  })
})
