import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createElement, Fragment, isValidElement, type ReactNode } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { linkCacheKey, parseLink } from '@shared/ingest/url'
import { buildYtDlpArgs, outputStem, type IngestRequest, type LinkMeta } from '@shared/ingest/args'
import { json3Kind, transcriptFromTracks } from '@shared/ingest/captions'
import { formatMark } from '@shared/ingest/section'
import { rowsOf, runFromRows, runOfChapter, runRange } from '@shared/ingest/wordRun'
import type { LinkClip } from '@shared/ingest/linkClip'
import { SIDECAR_METHODS } from '@shared/sidecar/protocol'
import { PLAIN_NO_NETWORK } from '@shared/errorText'
import type { SidecarStatus } from '@shared/sidecar/status'

/*
 * The URL tile's transcript, rendered and pressed (docs/CLIPS.md §3b.2–3b.5,
 * §3b.8): Get transcript shows rows; a click and a shift-click pick a run; the
 * handles snap to words; a chapter chip picks its words; Clip it — its button
 * "Clip download", beside Get's "Full download" — starts one
 * exact job for exactly the run's range, its argv holding one
 * `--download-sections`; Add another clip starts nothing and clears the run;
 * From and To mirror the run, read-only, while there are words, and are typed
 * when there are none — no captions, or a fetch that failed — where "This
 * video has no captions" says why and points at Transcribe with Whisper,
 * which makes the link's words from its sound (the clip maker's lane 2,
 * piece 3; its own walk is tests/renderer/linkWhisper.test.tsx).
 *
 * Since the clip maker's layout (2026-11-27) the link's transcript is in two
 * places: the URL tile keeps Get transcript, its status lines, the languages
 * and the no-captions block (`LinkTranscript`); the rows, the chips, the run's
 * line with its read-only From and To, Clip download and Add another clip are
 * the fold-out panel's Transcript tab beside the picture (`LinkWords`). Each
 * assertion reads the place its control is in now; "on screen" is both.
 *
 * Rendered to static markup for what is on screen, and — for the presses —
 * called as functions, the store mocked to a plain selector over the REAL
 * store's state, so every press runs the real action. The panel's transcript
 * half has no hook but the store's for exactly this; its row box carries every
 * handler and reads what was pressed from the element under the pointer, so a
 * press is that handler called with the element it would have found.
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

const { useEditor, wordsShown } = await import('../../src/renderer/src/store')
const { IngestPanel, KindsRow, LinkBox, DOWNLOAD, FULL_DOWNLOAD, FULL_DOWNLOAD_TITLE, QUALITY_LIST, FORMAT_LIST } = await import('../../src/renderer/src/components/IngestPanel')
const { QUALITIES } = await import('@shared/ingest/format')
const { FOLDOUT_CLIPS_EMPTY } = await import('../../src/renderer/src/components/tools/BestClips')
const { GetTranscriptButton, LinkTranscriptStatus, LinkTranscriptToggle, LinkWords, CLIP_DOWNLOAD_TITLE, TranscribeWithWhisper, NO_CAPTIONS_WHISPER, WHISPER_BUTTON } = await import('../../src/renderer/src/components/tools/LinkTranscript')
/**
 * The link's transcript in the URL tile: since piece 4 of the clip maker's layout, three parts the tile
 * places apart (Get transcript in a row with Analyse, the status lines under it, the toggle beside Clips).
 * Walked together, so every assertion that read the tile's half still reads all of it.
 */
const LinkTranscript = (): ReactNode =>
  createElement(
    Fragment,
    null,
    createElement(GetTranscriptButton),
    createElement(TranscribeWithWhisper),
    createElement(LinkTranscriptStatus),
    createElement(LinkTranscriptToggle)
  )
/** Transcribe with Whisper for the link in the box, as the tile draws it in Get transcript's row. */
const whisperButton = (): Host | undefined => buttonNamed(WHISPER_BUTTON)
/** No "Listen to it" anywhere: the greyed button of M0 is gone, Transcribe with Whisper is its press (piece 3). */
const LISTEN_TO_IT = 'Listen to it'

const URL = 'https://www.youtube.com/watch?v=MadeUpTalk2'
const NO_CAPTIONS = 'https://www.youtube.com/watch?v=MadeUpTalk3'
/** No language in its details, and — as yt-dlp lists them — no caption track of any kind (EFFECTS.md §51). */
const NO_TRACKS = 'https://www.youtube.com/watch?v=MadeUpTalk4'
/** No language in its details, but caption tracks: the language is asked. */
const NO_LANGUAGE = 'https://www.youtube.com/watch?v=MadeUpTalk5'
const LINK_KEY = linkCacheKey(parseLink(URL)!)

/* ------------------------------------------------------------ fixtures */

type Seg = { utf8: string; tOffsetMs?: number; acAsrConf?: number }

const NAMES = ['alpha', 'bravo', 'charlie', 'delta']

/** Four ASR lines of four made-up words, at 1, 5, 9 and 13 s — four rows, the last word of each ending a sentence. */
function json3(): unknown {
  return {
    wireMagic: 'pb3',
    events: [
      { tStartMs: 0, dDurationMs: 60_000, id: 1 },
      ...[1000, 5000, 9000, 13_000].map((at, r) => ({
        tStartMs: at,
        dDurationMs: 3000,
        wWinId: 1,
        segs: NAMES.map((name, k): Seg => {
          const text = k === 3 ? `${name}${r}.` : name
          return k === 0 ? { utf8: text, acAsrConf: 0 } : { utf8: ` ${text}`, tOffsetMs: k * 400, acAsrConf: 0 }
        })
      }))
    ]
  }
}

function meta(url: string): LinkMeta {
  if (url === NO_TRACKS || url === NO_LANGUAGE) {
    return {
      id: parseLink(url)!.videoId,
      title: 'A made-up walk',
      duration: 20,
      language: null,
      chapters: [],
      heatmap: null,
      channel: 'Made-up channel',
      uploader: 'Made-up channel',
      webpage_url: parseLink(url)!.url,
      hasCaptions: url === NO_LANGUAGE
    }
  }
  return {
    id: parseLink(url)!.videoId,
    title: 'A made-up talk',
    duration: 20,
    language: 'en',
    chapters: [
      { start_time: 0, end_time: 5, title: 'Opening' },
      { start_time: 5, end_time: 13, title: 'Middle' },
      { start_time: 13, end_time: 20, title: 'Close' }
    ],
    heatmap: null,
    channel: 'Made-up channel',
    uploader: 'Made-up channel',
    webpage_url: parseLink(url)!.url
  }
}

let started: { request: IngestRequest; clip: LinkClip | null }[] = []
let captions: (url: string, language: string) => Promise<unknown>

function fetchCaptions(url: string, language: string): unknown {
  const linkKey = linkCacheKey(parseLink(url)!)
  if (url === NO_CAPTIONS || url === NO_TRACKS || url === NO_LANGUAGE) return { linkKey, keys: ['en', 'en-orig'], tracks: [], transcript: null }
  const read = [{ key: 'en-orig', kind: json3Kind(json3())!, json: json3() }]
  return {
    linkKey,
    keys: ['en', 'en-orig'],
    tracks: read.map(({ key, kind }) => ({ key, kind, path: `/userData/url/${linkKey}/${linkKey}.captions.${key}.json3` })),
    transcript: transcriptFromTracks(read, `url:${linkKey}`, language)
  }
}

beforeEach(() => {
  started = []
  captions = async (url, language) => fetchCaptions(url, language)
  vi.stubGlobal('window', {
    forge: {
      ingestMeta: async (url: string) => meta(url),
      ingestCaptions: (url: string, language: string) => captions(url, language),
      startIngest: async (request: IngestRequest, clip?: LinkClip | null) => {
        started.push({ request, clip: clip ?? null })
        return { id: `job-${started.length}`, presetId: 'ingest', status: 'queued' }
      }
    }
  })
  useEditor.setState(useEditor.getInitialState())
})

afterEach(() => {
  vi.unstubAllGlobals()
})

const state = () => useEditor.getState()

/* ----------------------------------------------------------- the walk */

interface Host {
  type: string
  props: Record<string, unknown>
}

/**
 * Every host element a tree of elements comes to, with its props — the
 * handlers included, which static markup drops. Function components and memo
 * rows are called as the renderer would call them (the store is a plain
 * selector here, so they have no hook of their own); an icon (forwardRef) and
 * a class are left alone.
 */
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

/** A host's text, as it would read on screen. */
function textOf(node: ReactNode): string {
  if (typeof node === 'string' || typeof node === 'number') return String(node)
  if (Array.isArray(node)) return node.map((n) => textOf(n as ReactNode)).join('')
  if (isValidElement(node)) return textOf((node.props as { children?: ReactNode }).children)
  return ''
}

/** The link's transcript as the window shows it: the URL tile's half, then the panel's beside the picture. */
const transcriptHosts = (): Host[] => [...hosts(createElement(LinkTranscript)), ...hosts(createElement(LinkWords))]
const buttonNamed = (label: string): Host | undefined =>
  transcriptHosts().find((h) => h.type === 'button' && textOf(h.props.children as ReactNode).trim() === label)
const rowBox = (): Host => {
  const box = transcriptHosts().find((h) => h.props['data-transcript-rows'] !== undefined)
  if (!box) throw new Error('no rows on screen')
  return box
}
const panel = (): string => renderToStaticMarkup(createElement(IngestPanel))
/** The fold-out's Transcript tab on the link's words. */
const words = (): string => renderToStaticMarkup(createElement(LinkWords))

/** What `closest` finds from a pressed element: the attributes named, on the elements around it. */
function under(attrs: Record<string, string>): { closest: (selector: string) => { getAttribute: (name: string) => string } | null } {
  return {
    closest: (selector) => {
      const name = selector.slice(1, -1)
      return name in attrs ? { getAttribute: () => attrs[name] } : null
    }
  }
}

/** Press a row's time (0-based), shift or not. */
function pressRow(row: number, shiftKey = false): void {
  ;(rowBox().props.onClick as (e: unknown) => void)({ target: under({ 'data-row-time': String(row) }), shiftKey })
}

/** Press a word, shift or not. */
function pressWord(word: number, shiftKey = false): void {
  ;(rowBox().props.onClick as (e: unknown) => void)({ target: under({ 'data-word': String(word) }), shiftKey })
}

/**
 * A key pressed on a focused handle. What the handler did besides moving it is
 * recorded: whether it stopped the key there, and which element it put focus
 * back on once the next frame was drawn (requestAnimationFrame is run at once).
 */
function pressKey(which: string, key: string): { stopped: boolean; focused: string[] } {
  const seen = { stopped: false, focused: [] as string[] }
  vi.stubGlobal('requestAnimationFrame', (f: () => void) => {
    f()
    return 0
  })
  const box = { querySelector: (selector: string) => ({ focus: () => seen.focused.push(selector) }) }
  ;(rowBox().props.onKeyDown as (e: unknown) => void)({
    target: under({ 'data-handle': which }),
    currentTarget: box,
    key,
    preventDefault: () => undefined,
    stopPropagation: () => {
      seen.stopped = true
    }
  })
  return seen
}

/** The link box, Choose and Download, as host elements. */
const linkBox = (): Host[] => hosts(createElement(LinkBox))
/** The link's Download button: the box's one button that downloads (`data-get`; beside it, since lane 2, the quiet Choose). */
const getButton = (): Host => {
  const found = linkBox().filter((h) => h.type === 'button' && h.props['data-get'] !== undefined)
  expect(found).toHaveLength(1)
  return found[0]
}

/** A box the drag handlers can read: four rows 40 px tall, and somewhere to keep the drag. */
function fakeBox(rowCount: number): Record<string, unknown> {
  const attrs = new Map<string, string>()
  return {
    getAttribute: (name: string) => attrs.get(name) ?? null,
    setAttribute: (name: string, value: string) => attrs.set(name, value),
    removeAttribute: (name: string) => attrs.delete(name),
    setPointerCapture: () => undefined,
    querySelectorAll: () =>
      Array.from({ length: rowCount }, (_, r) => ({
        getAttribute: () => String(r),
        getBoundingClientRect: () => ({ top: r * 40, bottom: r * 40 + 40 })
      }))
  }
}

/** Drag a handle to `y` on a fake box, as the pointer would: down on the handle, move on the box. */
function drag(which: 'start' | 'end', y: number): void {
  const box = fakeBox(rowsOf(state().urlSource!.transcript!).length)
  const noop = (): void => undefined
  ;(rowBox().props.onPointerDown as (e: unknown) => void)({ target: under({ 'data-handle': which }), currentTarget: box, pointerId: 1, preventDefault: noop })
  // The move handler of the render the drag began in, as React's would be until the run changes.
  ;(rowBox().props.onPointerMove as (e: unknown) => void)({ currentTarget: box, clientY: y })
}

async function getTranscript(url = URL): Promise<void> {
  state().setIngest({ url })
  const button = buttonNamed('Get transcript')
  expect(button, 'Get transcript').toBeTruthy()
  ;(button!.props.onClick as () => void)()
  await vi.waitFor(() => expect(['ready', 'none', 'failed']).toContain(state().urlSource?.status))
}

/* -------------------------------------------------------------- tests */

describe('Get transcript', () => {
  it('shows the link’s rows, time | text', async () => {
    expect(panel()).not.toContain('data-transcript-rows')
    expect(words()).not.toContain('data-transcript-rows')
    await getTranscript()
    const t = state().urlSource!.transcript!
    const rows = transcriptHosts().filter((h) => h.props['data-row'] !== undefined)
    expect(rows).toHaveLength(rowsOf(t).length)
    expect(rows.length).toBe(4)
    // Beside the picture, not in the URL tile.
    const html = words()
    expect(panel()).not.toContain('data-transcript-rows')
    expect(html).toContain('data-transcript-rows')
    expect(html).toContain('>0:05</button>')
    expect(html).toContain('charlie')
  })

  it('is greyed until the box holds a link', () => {
    state().setIngest({ url: '' })
    expect(buttonNamed('Get transcript')?.props.disabled).toBe(true)
    state().setIngest({ url: 'not a link' })
    expect(buttonNamed('Get transcript')?.props.disabled).toBe(true)
    state().setIngest({ url: URL })
    expect(buttonNamed('Get transcript')?.props.disabled).toBe(false)
  })

  it('failing — offline — says so, and From and To stay typed fields', async () => {
    captions = async () => {
      // yt-dlp's own words offline, as humanError keeps them (the critics' fix: they are now said in plain words).
      throw new Error('Unable to download webpage: <urlopen error [Errno 8] nodename nor servname provided, or not known>')
    }
    state().setIngest({ useRange: true })
    await getTranscript()
    expect(state().urlSource?.status).toBe('failed')
    const html = panel()
    expect(html).toContain('Could not get the transcript.')
    // Says it is offline, in the app's words: never yt-dlp's.
    expect(html).toContain(PLAIN_NO_NETWORK)
    expect(html).not.toContain('urlopen')
    expect(html).toContain('aria-label="From — minutes and seconds"')
    expect(html).toContain('aria-label="To — minutes and seconds"')
    expect(html).not.toMatch(/readonly/i)
    expect(html).not.toContain('data-transcript-rows')
    expect(words()).toBe('')
  })
})

describe('picking a run', () => {
  it('a click picks a row; a shift-click on another row extends to it; a shift-click on a word moves the end there', async () => {
    await getTranscript()
    const t = state().urlSource!.transcript!
    pressRow(1)
    expect(state().urlSource!.run).toEqual(runFromRows(t, 1, 1))
    pressRow(3, true)
    expect(state().urlSource!.run).toEqual(runFromRows(t, 1, 3))
    pressWord(9, true)
    expect(state().urlSource!.run).toEqual({ from: 4, to: 9 })
    // A plain click on a word picks its row.
    pressWord(2)
    expect(state().urlSource!.run).toEqual(runFromRows(t, 0, 0))
  })

  it('the handles snap to words — Start to a word’s start, End to a word’s end — and the arrows move them a word', async () => {
    await getTranscript()
    const t = state().urlSource!.transcript!
    // Nothing picked: Start rests on the first word and End on the last.
    const handles = transcriptHosts().filter((h) => h.props['data-handle'] !== undefined)
    expect(handles.map((h) => [h.props['data-handle'], h.props['aria-label'], h.props['aria-valuenow']])).toEqual([
      ['start', 'Start', 0],
      ['end', 'End', t.words.length - 1]
    ])
    // Row 2 (y 40–80) spans 5000–6500 ms; 55% down is 5825 ms, nearest the third word's START (5800) — a word, not the row.
    drag('start', 40 + 0.55 * 40)
    expect(state().urlSource!.run).toEqual({ from: 6, to: t.words.length - 1 })
    // Row 3 (y 80–120) spans 9000–10 500 ms; 45% down is 9675 ms, nearest the second word's END (9800, against 9400).
    drag('end', 80 + 0.45 * 40)
    expect(state().urlSource!.run).toEqual({ from: 6, to: 9 })
    expect([t.words[8].endMs, t.words[9].endMs]).toEqual([9400, 9800])
    // The keyboard: End one word on, Start one word back.
    pressKey('end', 'ArrowDown')
    expect(state().urlSource!.run).toEqual({ from: 6, to: 10 })
    pressKey('start', 'ArrowUp')
    expect(state().urlSource!.run).toEqual({ from: 5, to: 10 })
  })

  it('a handle moved by a key keeps the focus — into the next row too — and the key stops there', async () => {
    await getTranscript()
    pressRow(1)
    expect(state().urlSource!.run).toEqual({ from: 4, to: 7 })
    // Word 7 ends row 2; one more is row 3's first word, where End is a new element.
    const step = pressKey('end', 'ArrowDown')
    expect(state().urlSource!.run).toEqual({ from: 4, to: 8 })
    expect(step.focused).toEqual(['[data-handle="end"]'])
    // The window's arrows move the playhead: a key the handle took goes no further.
    expect(step.stopped).toBe(true)
    const back = pressKey('start', 'ArrowLeft')
    expect(state().urlSource!.run).toEqual({ from: 3, to: 8 })
    expect(back.focused).toEqual(['[data-handle="start"]'])
    expect(back.stopped).toBe(true)
    // A key the handle does not take is left for the window.
    const other = pressKey('start', 'KeyS')
    expect(other).toEqual({ stopped: false, focused: [] })
  })

  it('shift-clicks a row from the row last clicked, either way — row 3, then row 1, then row 4 is rows 3–4', async () => {
    await getTranscript()
    const t = state().urlSource!.transcript!
    pressRow(2)
    pressRow(0, true)
    expect(state().urlSource!.run).toEqual(runFromRows(t, 0, 2))
    pressRow(3, true)
    expect(state().urlSource!.run).toEqual(runFromRows(t, 2, 3))
  })

  it('after a drag, a key or a word shift-click, a row shift-click extends the run on screen — the start just set stays', async () => {
    await getTranscript()
    const t = state().urlSource!.transcript!
    // Dragged: rows 2–3 picked, Start dragged up to row 1's third word (row 1, y 0–40, 1000–2500 ms; 1800 ms at 53%).
    pressRow(1)
    pressRow(2, true)
    drag('start', 0.53 * 40)
    expect(state().urlSource!.run).toEqual({ from: 2, to: 11 })
    pressRow(3, true)
    expect(state().urlSource!.run).toEqual({ from: 2, to: t.words.length - 1 })

    // A key: rows 2–3, Start two words back into row 1, then a shift-click on row 4.
    pressRow(1)
    pressRow(2, true)
    pressKey('start', 'ArrowUp')
    pressKey('start', 'ArrowUp')
    expect(state().urlSource!.run).toEqual({ from: 2, to: 11 })
    pressRow(3, true)
    expect(state().urlSource!.run).toEqual({ from: 2, to: t.words.length - 1 })

    // A word: row 2, its start shift-clicked back to word 2, then a shift-click on row 4.
    pressRow(1)
    pressWord(2, true)
    expect(state().urlSource!.run).toEqual({ from: 2, to: 7 })
    pressRow(3, true)
    expect(state().urlSource!.run).toEqual({ from: 2, to: t.words.length - 1 })
    // And the other way: row 3 with its end shift-clicked on to word 13, then row 1 — the start moves back, the end stays.
    pressRow(2)
    pressWord(13, true)
    expect(state().urlSource!.run).toEqual({ from: 8, to: 13 })
    pressRow(0, true)
    expect(state().urlSource!.run).toEqual({ from: 0, to: 13 })
  })

  it('says how long the run is: its range’s length', async () => {
    await getTranscript()
    const t = state().urlSource!.transcript!
    expect(words()).not.toContain(' selected')
    pressRow(1)
    pressRow(2, true)
    const range = runRange(t, runFromRows(t, 1, 2))
    expect(range.endMs - range.startMs).toBeGreaterThan(5000)
    expect(words()).toContain(`<span class="tabular-nums">${formatMark(range.endMs - range.startMs)}</span> selected`)
  })

  it('a chapter chip picks the words that start inside the chapter', async () => {
    await getTranscript()
    const t = state().urlSource!.transcript!
    const chips = transcriptHosts().filter((h) => h.props['data-chapter'] !== undefined)
    expect(chips).toHaveLength(3)
    ;(chips[1].props.onClick as () => void)()
    const middle = runOfChapter(t, meta(URL).chapters[1])
    expect(middle).toEqual({ from: 4, to: 11 })
    expect(state().urlSource!.run).toEqual(middle)
  })
})

describe('Clip it, and Add another clip', () => {
  it('Clip download is greyed until a run is picked, and says it takes only the picked words', async () => {
    await getTranscript()
    expect(buttonNamed('Clip download')?.props.disabled).toBe(true)
    // The user's words for it (2026-10-06), and no button still called Clip it.
    expect(buttonNamed('Clip download')?.props.title).toBe(CLIP_DOWNLOAD_TITLE)
    expect(CLIP_DOWNLOAD_TITLE).toBe('Download only the words you picked and put them on the timeline')
    expect(buttonNamed('Clip it')).toBeUndefined()
    pressRow(1)
    expect(buttonNamed('Clip download')?.props.disabled).toBe(false)
    state().setUrlRun(null)
    expect(buttonNamed('Clip download')?.props.disabled).toBe(true)
  })

  it('takes the video, or its sound — never a song’s split left chosen from an earlier download', async () => {
    await getTranscript()
    const kinds: string[] = []
    for (const kind of ['instrumental', 'vocal', 'audio', 'video'] as const) {
      state().setIngest({ kind })
      pressRow(kinds.length)
      ;(buttonNamed('Clip download')!.props.onClick as () => void)()
      await vi.waitFor(() => expect(started).toHaveLength(kinds.length + 1))
      kinds.push(started[kinds.length].request.kind)
    }
    expect(kinds).toEqual(['video', 'video', 'audio', 'video'])
  })

  it('Clip it starts ONE exact job for exactly the run’s range, its argv holding one --download-sections', async () => {
    await getTranscript()
    const t = state().urlSource!.transcript!
    pressRow(1)
    pressRow(2, true)
    const range = runRange(t, runFromRows(t, 1, 2))
    ;(buttonNamed('Clip download')!.props.onClick as () => void)()
    await vi.waitFor(() => expect(state().urlSource?.clipped).toBe(true))

    expect(started).toHaveLength(1)
    const { request, clip } = started[0]
    expect(request.exact).toBe(true)
    expect(request.range).toEqual(range)
    expect(clip?.transcriptFrom.run).toEqual(runFromRows(t, 1, 2))
    expect(clip?.transcriptFrom.linkKey).toBe(LINK_KEY)
    const link = parseLink(request.url)!
    const { args } = buildYtDlpArgs(request, { ffmpegPath: '/ffmpeg', destDir: '/downloads', stem: outputStem(link, request) })
    const sections = args.filter((arg) => arg === '--download-sections')
    expect(sections).toHaveLength(1)
    expect(args[args.indexOf('--download-sections') + 1]).toBe(`*${(range.startMs / 1000).toFixed(3)}-${(range.endMs / 1000).toFixed(3)}`)
    // The plain Get keeps its fast default: the override changed only this job.
    expect(state().ingest.exact).toBe(false)
  })

  it('Add another clip starts nothing, keeps the rows and clears the run — and the next Clip it is a job of its own', async () => {
    await getTranscript()
    const t = state().urlSource!.transcript!
    pressRow(0)
    ;(buttonNamed('Clip download')!.props.onClick as () => void)()
    await vi.waitFor(() => expect(state().urlSource?.clipped).toBe(true))
    expect(buttonNamed('Clip download')).toBeUndefined()

    ;(buttonNamed('Add another clip')!.props.onClick as () => void)()
    expect(started).toHaveLength(1)
    expect(state().urlSource!.run).toBeNull()
    expect(state().urlSource!.transcript).toBe(t)
    expect(transcriptHosts().filter((h) => h.props['data-row'] !== undefined)).toHaveLength(4)
    expect(buttonNamed('Clip download')).toBeTruthy()

    pressRow(3)
    ;(buttonNamed('Clip download')!.props.onClick as () => void)()
    await vi.waitFor(() => expect(started).toHaveLength(2))
    const sections = started.map(({ request }) => {
      const { args } = buildYtDlpArgs(request, { ffmpegPath: '/ffmpeg', destDir: '/downloads', stem: outputStem(parseLink(request.url)!, request) })
      return args.filter((arg) => arg === '--download-sections').length
    })
    expect(sections).toEqual([1, 1])
    expect(started[1].request.range).toEqual(runRange(t, runFromRows(t, 3, 3)))
    expect(started[1].request.range).not.toEqual(started[0].request.range)
  })
})

describe('the From and To fields', () => {
  it('mirror the run, read-only, while there are words — and follow it when it changes', async () => {
    state().setIngest({ useRange: true })
    await getTranscript()
    const t = state().urlSource!.transcript!
    pressRow(1)
    // The typed fields are gone from the URL tile…
    expect(panel()).not.toContain('aria-label="From — minutes and seconds"')
    expect(panel()).not.toContain('aria-label="To — minutes and seconds"')
    // …and the run's own stand in their place, read-only, beside its rows in the panel.
    let html = words()
    let range = runRange(t, runFromRows(t, 1, 1))
    expect(html).toMatch(new RegExp(`<input readOnly="" data-mirror="from" class="[^"]*" value="${formatMark(range.startMs)}"/>`))
    expect(html).toMatch(new RegExp(`<input readOnly="" data-mirror="to" class="[^"]*" value="${formatMark(range.endMs)}"/>`))
    expect(html).toContain('set by the words you picked')

    pressRow(3, true)
    html = words()
    range = runRange(t, runFromRows(t, 1, 3))
    expect(html).toMatch(new RegExp(`<input readOnly="" data-mirror="from" class="[^"]*" value="${formatMark(range.startMs)}"/>`))
    expect(html).toMatch(new RegExp(`<input readOnly="" data-mirror="to" class="[^"]*" value="${formatMark(range.endMs)}"/>`))
  })

  it('are not sent by a plain Get while the words stand in for them — it takes the whole video, with its whole transcript — and are when typed', async () => {
    state().setIngest({ useRange: true, startMs: 2000, endMs: 4000 })
    await getTranscript()
    pressRow(1)
    const t = state().urlSource!.transcript!
    await state().startIngest()
    expect(started[0].request.range).toBeNull()
    // Round 6, item 7: the whole transcript rides along (it was null, and the video landed with no words).
    const whole = started[0].clip!
    expect(whole.transcriptFrom.run).toEqual({ from: 0, to: t.words.length - 1 })
    expect(whole.transcriptFrom.range.startMs).toBe(0)
    expect(whole.transcriptFrom.headOffsetMs).toBe(0)
    expect(whole.transcriptFrom.keys).toEqual(state().urlSource!.tracks.map((track) => track.key))
    // The box keeps the link: the rows stay.
    expect(state().ingest.url).toBe(URL)
    expect(wordsShown(state())).toBe(true)

    // A link with no words: the typed range is what Get asks for, at the form's (fast) cut.
    state().setIngest({ url: URL, useRange: true, startMs: 2000, endMs: 4000 })
    useEditor.setState({ urlSource: null })
    await state().startIngest()
    expect(started[1].request.range).toEqual({ startMs: 2000, endMs: 4000 })
    expect(started[1].request.exact).toBe(false)
  })

  it('while the words are shown, Download reads Full download, is not the accent button, and Enter does not press it', async () => {
    // No words: "Download" (the sketch's word, 2026-11-27, where it read "Get"), the accent button, and Enter in the box presses it.
    state().setIngest({ url: URL })
    let get = getButton()
    expect(textOf(get.props.children as ReactNode).trim()).toBe('Download')
    expect(get.props.title).toBe('Download and put it on the timeline')
    expect(String(get.props.className)).toContain('bg-accent-500')
    const enter = (): void => {
      const box = linkBox().find((h) => h.type === 'input')!
      ;(box.props.onKeyDown as (e: unknown) => void)({ key: 'Enter' })
    }
    enter()
    await vi.waitFor(() => expect(started).toHaveLength(1))
    expect(started[0].request.range).toBeNull()

    // Words on screen and a run picked, its range in the read-only From and To.
    state().setIngest({ url: URL })
    await getTranscript()
    pressRow(1)
    get = getButton()
    expect(textOf(get.props.children as ReactNode).trim()).toBe('Full download')
    expect(get.props.title).toBe(FULL_DOWNLOAD_TITLE)
    expect(FULL_DOWNLOAD_TITLE).toBe('Download the whole video and put it on the timeline')
    expect(String(get.props.className)).not.toContain('bg-accent-500')
    // Clip download is the accent button now.
    expect(String(buttonNamed('Clip download')!.props.className)).toContain('bg-accent-500')
    enter()
    await Promise.resolve()
    expect(started).toHaveLength(1)
    // Pressed, it takes what it says.
    ;(get.props.onClick as () => void)()
    await vi.waitFor(() => expect(started).toHaveLength(2))
    expect(started[1].request.range).toBeNull()
    // The whole transcript with it (Round 6, item 7); the first press, with no words, sent none.
    expect(started[0].clip).toBeNull()
    expect(started[1].clip!.transcriptFrom.run.from).toBe(0)
    expect(started[1].clip!.transcriptFrom.run.to).toBe(state().urlSource!.transcript!.words.length - 1)
  })

  it('are typed fields, as before, with no transcript', () => {
    state().setIngest({ url: URL, useRange: true })
    const html = panel()
    expect(html).toContain('aria-label="From — minutes and seconds"')
    expect(html).toContain('aria-label="To — minutes and seconds"')
    expect(html).not.toMatch(/readonly/i)
    expect(html).not.toContain('data-mirror')
  })
})

/** No AI helper on this machine: the state every tester starts in (docs/CLIPS.md §3a.4's Not installed). */
const NO_HELPER: SidecarStatus = {
  state: 'absent',
  offer: { supported: true, kind: 'install', bytes: 213_456_789, bytesOnDisk: 731_234_567, hosts: ['files.pythonhosted.org', 'github.com'] }
}
const helloWith = (capabilities: string[]): SidecarStatus => ({
  state: 'ready',
  source: { kind: 'env', python: 'C:\\Python312\\python.exe' },
  hello: { protocolVersion: 1, python: '3.12.10', platform: 'Windows-AMD64', capabilities, degraded: {}, executable: 'python.exe', prefix: '.', path: [] }
})
const SPEECH = { present: false, bytes: 486_539_264, label: 'the speech model', host: 'huggingface.co', model: 'small' as const }

describe('a video with no captions', () => {
  it('says so, points at Transcribe with Whisper, gates it as every transcription is, and keeps From and To typed', async () => {
    state().setHelperStatus(NO_HELPER)
    state().setIngest({ useRange: true })
    await getTranscript(NO_CAPTIONS)
    expect(state().urlSource?.status).toBe('none')
    const html = panel()
    expect(html).toContain('This video has no captions')
    expect(html).toContain(NO_CAPTIONS_WHISPER)
    expect(html).not.toContain(LISTEN_TO_IT)
    // Greyed with no AI helper, and the pointer to Settings under it.
    expect(whisperButton()?.props.disabled).toBe(true)
    expect(html).toContain('needs the AI helper')
    expect(html).toContain('aria-label="From — minutes and seconds"')
    expect(html).not.toMatch(/readonly/i)
    expect(html).not.toContain('data-transcript-rows')

    // A helper up without the method is no helper for this: the reason is the method's, not the process's.
    state().setHelperStatus(helloWith([SIDECAR_METHODS.beats]))
    expect(panel()).toContain('needs the AI helper')
    expect(whisperButton()?.props.disabled).toBe(true)

    // With the method and no speech model, it says so, and offers the model's own sized press.
    state().setHelperStatus(helloWith([SIDECAR_METHODS.transcribe]))
    useEditor.setState({ speechModel: { ...SPEECH } })
    expect(panel()).toContain('needs the speech model')
    expect(panel()).toContain('data-speech-press')
    expect(panel()).not.toContain('needs the AI helper')
    expect(whisperButton()?.props.disabled).toBe(true)

    // With both it can be pressed; rendering it downloads nothing.
    useEditor.setState({ speechModel: { ...SPEECH, present: true } })
    expect(whisperButton()?.props.disabled).toBe(false)
    expect(panel()).not.toContain('needs the AI helper')
    expect(panel()).not.toContain('needs the speech model')
    expect(panel()).not.toContain('>soon<')
    expect(started).toHaveLength(0)

    // The CHOSEN model's: Medium chosen and not here, though Small is, says so again.
    useEditor.setState({ speechModels: { small: { ...SPEECH, present: true } }, speechChoice: 'small' })
    vi.stubGlobal('window', { ...window, forge: { ...window.forge, setSetting: async () => ({}), speechModel: async () => ({ ...SPEECH, bytes: 1_530_571_735, model: 'medium' }) } })
    await state().chooseSpeechModel('medium')
    expect(panel()).toContain('needs the speech model')
    expect(whisperButton()?.props.disabled).toBe(true)
  })

  it('makes "needs the AI helper" a pointer that opens Settings at the AI helper, its words unchanged', async () => {
    state().setHelperStatus(NO_HELPER)
    await getTranscript(NO_CAPTIONS)
    const pointer = transcriptHosts().find((h) => h.type === 'button' && textOf(h.props.children as ReactNode).trim() === 'needs the AI helper')
    expect(pointer, 'the pointer').toBeTruthy()
    expect(pointer!.props.title).toBe('install it in Settings')
    expect(state().settingsOpen).toBe(false)
    ;(pointer!.props.onClick as (e: unknown) => void)({ detail: 0 })
    expect(state().settingsOpen).toBe(true)
    expect(state().settingsPage).toBe('helper')
  })

  it('with no language and no caption track of any kind, says so at once — no language to choose, From and To typed, Transcribe with Whisper pointed at and greyed without the helper', async () => {
    state().setHelperStatus(NO_HELPER)
    state().setIngest({ useRange: true })
    await getTranscript(NO_TRACKS)
    expect(state().urlSource?.status).toBe('none')
    const html = panel()
    expect(html).toContain('This video has no captions')
    expect(html).toContain(NO_CAPTIONS_WHISPER)
    expect(html).not.toContain(LISTEN_TO_IT)
    expect(whisperButton()?.props.disabled).toBe(true)
    expect(html).toContain('needs the AI helper')
    expect(html).toContain('aria-label="From — minutes and seconds"')
    expect(html).toContain('aria-label="To — minutes and seconds"')
    expect(html).not.toMatch(/readonly/i)
    expect(html).not.toContain('Choose the language')
    expect(html).not.toContain('data-chapter')
    expect(started).toHaveLength(0)
  })

  it('with no language but caption tracks, asks for the language, and From and To stay typed', async () => {
    state().setIngest({ url: NO_LANGUAGE, useRange: true })
    ;(buttonNamed('Get transcript')!.props.onClick as () => void)()
    await vi.waitFor(() => expect(state().urlSource?.status).toBe('language'))
    const html = panel()
    expect(html).toContain('Choose the language')
    expect(html).not.toContain('This video has no captions')
    expect(html).toContain('aria-label="From — minutes and seconds"')
    expect(html).not.toMatch(/readonly/i)
  })

  it('lets a chapter chip set From and To instead', async () => {
    await getTranscript(NO_CAPTIONS)
    const chips = transcriptHosts().filter((h) => h.props['data-chapter'] !== undefined)
    ;(chips[2].props.onClick as () => void)()
    expect(state().ingest).toMatchObject({ useRange: true, startMs: 13_000, endMs: 20_000 })
  })
})

/* ------------------------------------------- the URL tile's rows (the clip maker's layout, piece 4) */

/**
 * The row is still open at `to`: walking the markup from the row's own tag, no `</div>` closes more boxes
 * than were opened. A later choice with a list of its own brings a box of its own INTO the row, which is
 * right and must not fail this; Analyse moved out of the row closes the row first, and does.
 */
function stillInside(html: string, from: number, to: number): boolean {
  let depth = 0
  for (const m of html.slice(from, to).matchAll(/<(\/?)div\b/g)) {
    depth += m[1] ? -1 : 1
    if (depth < 0) return false
  }
  return true
}

describe('the URL tile’s rows, in the order of the user’s sketch (2026-11-27)', () => {
  const kinds = (): Host[] => hosts(createElement(KindsRow))
  const chip = (id: string): Host => {
    const found = kinds().filter((h) => h.type === 'button' && h.props['data-want'] === id)
    expect(found, id).toHaveLength(1)
    return found[0]
  }
  const press = (h: Host | undefined, event: unknown = { currentTarget: null }): void => (h!.props.onClick as (e: unknown) => void)(event)
  const choices = (attr: 'data-quality' | 'data-format'): Host[] => kinds().filter((h) => h.type === 'button' && h.props[attr] !== undefined)
  const chipText = (id: string): string => textOf(chip(id).props.children as ReactNode)

  /*
   * The order since the user's word of 2026-11-27 evening ("a row of selection and in the end anallyse … put
   * the analyse button after all the toggeles like a check listing"). Piece 4 of the layout had Get transcript
   * and Analyse on one row, the two toggles in Just a part's row and Best clips' options last, as that
   * morning's sketch drew it.
   */
  it('runs link box, kinds, Just a part, Get transcript with its toggle and lines, then Best clips: heading and Clips toggle, the row of choices ending in Analyse, the pointer', () => {
    // A link whose fetch failed: Just a part of it shows, and so does the pointer.
    useEditor.setState((s) => ({
      ingest: { ...s.ingest, url: URL },
      urlSource: {
        linkKey: LINK_KEY, url: parseLink(URL)!.url, meta: null, fetchedAt: null, transcript: null, tracks: [], language: null,
        status: 'failed', error: 'offline', run: null, anchorRow: null, clipped: false
      }
    }))
    const html = panel()
    const marks = [
      'placeholder="Paste a video link"',
      'data-want="video"',
      'data-just-a-part',
      // With its `="`: bare, it is a prefix of the rows' own `data-transcript-rows` (tools/TranscriptRows.tsx).
      'data-transcript-row="',
      '>Get transcript<',
      'data-url-toggles',
      'Could not get the transcript.',
      // With its `=`: bare, it also matched the Clips tab's `data-best-clips-tab`, and found the tab by coincidence.
      'data-best-clips="',
      'data-best-toggle',
      'data-best-row',
      'data-best-how-many',
      'data-best-duration',
      'data-best-size-chip',
      'data-best-analyse',
      'data-best-pointer'
    ]
    const at = marks.map((m) => {
      expect([...html.matchAll(new RegExp(m.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'g'))], m).toHaveLength(1)
      return html.indexOf(m)
    })
    for (let i = 1; i < at.length; i++) expect(at[i], `${marks[i]} after ${marks[i - 1]}`).toBeGreaterThan(at[i - 1])
    const between = (from: string, to: string): string => html.slice(at[marks.indexOf(from)], at[marks.indexOf(to)])
    // The choices and Analyse are ONE row: the row is never closed before Analyse (a later choice may bring a box of its own into it).
    expect(stillInside(html, at[marks.indexOf('data-best-row')], at[marks.indexOf('data-best-analyse')])).toBe(true)
    // The pointer is under the row, not in it: by then the row has closed.
    expect(stillInside(html, at[marks.indexOf('data-best-row')], at[marks.indexOf('data-best-pointer')])).toBe(false)
    // Get transcript no longer shares a row with Analyse: its row closes, and Best clips' section opens, between them.
    expect(between('>Get transcript<', 'data-best-analyse')).toContain('<section data-best-clips=""')
    // The Clips toggle is in the heading's row, before the row of choices.
    expect(between('data-best-clips="', 'data-best-row')).toContain('>Best clips</h3>')
  })

  it('draws every part of the link’s transcript and of Best clips once: the Transcript toggle in Get transcript’s row, the Clips toggle in Best clips’ heading row', async () => {
    await getTranscript()
    const html = panel()
    for (const mark of ['>Get transcript<', 'data-best-analyse', 'data-link-transcript-toggle', 'data-best-toggle', 'data-best-clips=', 'data-best-how-many', 'data-best-size-chip', 'data-fold-down="best-count"', 'data-fold-down="best-length"', 'data-fold-down="best-size"', 'data-transcript-row="', 'data-best-row']) {
      expect([...html.matchAll(new RegExp(mark, 'g'))], mark).toHaveLength(1)
    }
    const transcriptRow = html.slice(html.indexOf('data-transcript-row="'), html.indexOf('data-best-clips='))
    expect(transcriptRow.indexOf('>Get transcript<')).toBeGreaterThan(-1)
    expect(transcriptRow.indexOf('data-link-transcript-toggle')).toBeGreaterThan(transcriptRow.indexOf('>Get transcript<'))
    expect(transcriptRow).not.toContain('data-best-toggle')
    const heading = html.slice(html.indexOf('data-best-clips='), html.indexOf('data-best-row'))
    expect(heading.indexOf('data-best-toggle')).toBeGreaterThan(heading.indexOf('>Best clips</h3>'))
    expect(heading).not.toContain('data-link-transcript-toggle')
    // The Clips tab's empty line names where Analyse is now.
    expect(FOLDOUT_CLIPS_EMPTY).toBe('No clips yet. Press Analyse in the URL tile, at the end of Best clips’ row.')
  })

  it('the chosen kind’s chip says its choice and is the list’s button; the others are plain chips', () => {
    state().setIngest({ kind: 'video', quality: '1080p' })
    expect(chipText('video')).toBe('Video·1080p')
    expect(chip('video').props['aria-pressed']).toBe(true)
    expect(chip('video').props['aria-expanded']).toBe(false)
    // Folded, its list is not in the page: the chip names no list until it unfolds.
    expect(chip('video').props['aria-controls']).toBeUndefined()
    state().setFoldDownOpen(QUALITY_LIST)
    expect(chip('video').props['aria-controls']).toBe(`fold-down-${QUALITY_LIST}`)
    state().setFoldDownOpen(null)
    for (const id of ['audio', 'instrumental', 'vocal']) {
      expect(chipText(id)).toBe({ audio: 'Audio', instrumental: 'Instrumental', vocal: 'Vocal' }[id])
      expect(chip(id).props['aria-pressed']).toBe(false)
      expect(chip(id).props['aria-expanded']).toBeUndefined()
    }
    state().setIngest({ quality: '2160p' })
    expect(chipText('video')).toBe('Video·4K')
    state().setIngest({ kind: 'vocal', audioFormat: 'mp3' })
    expect(chipText('vocal')).toBe('Vocal·mp3')
    expect(chip('vocal').props['aria-controls']).toBeUndefined()
    state().setFoldDownOpen(FORMAT_LIST)
    expect(chip('vocal').props['aria-controls']).toBe(`fold-down-${FORMAT_LIST}`)
    state().setFoldDownOpen(null)
    expect(renderToStaticMarkup(createElement(KindsRow))).toMatch(/<span class="uppercase">mp3<\/span>/)
  })

  it('folded, no choice is drawn; a press on the chosen kind unfolds its list under the row, in the flow, and a second folds it', () => {
    expect(choices('data-quality')).toHaveLength(0)
    press(chip('video'))
    expect(state().foldDownOpen).toBe(QUALITY_LIST)
    expect(chip('video').props['aria-expanded']).toBe(true)
    expect(choices('data-quality').map((h) => textOf(h.props.children as ReactNode))).toEqual(['4K', '1080p', '720p', '480p'])
    const html = renderToStaticMarkup(createElement(KindsRow))
    expect(html).toContain(`id="fold-down-${QUALITY_LIST}"`)
    expect(html).toContain('aria-label="Quality"')
    expect(html).not.toMatch(/\b(?:fixed|absolute)\b/)
    // On a line of its own under the kinds, inside the row that is the fold-down's root.
    expect(html).toMatch(new RegExp(`^<div data-fold-down="${QUALITY_LIST}" data-open="true"`))
    expect(html).toMatch(new RegExp(`<div id="fold-down-${QUALITY_LIST}" role="group" aria-label="Quality" class="[^"]*basis-full`))
    press(chip('video'))
    expect(state().foldDownOpen).toBe(null)
    expect(choices('data-quality')).toHaveLength(0)
  })

  it('every quality chooses the same store value its button did, and the list folds saying it', () => {
    for (const quality of QUALITIES) {
      press(chip('video'))
      const choice = choices('data-quality').find((h) => h.props['data-quality'] === quality)
      expect(choice, quality).toBeTruthy()
      press(choice)
      expect(state().ingest.quality).toBe(quality)
      expect(state().ingest.kind).toBe('video')
      expect(state().foldDownOpen).toBe(null)
      expect(chipText('video')).toBe(`Video·${quality === '2160p' ? '4K' : quality}`)
    }
  })

  it('every format chooses the same store value its button did, with the same tooltips, for each of the three sound kinds', () => {
    for (const kind of ['audio', 'instrumental', 'vocal'] as const) {
      press(chip(kind))
      expect(state().ingest.kind).toBe(kind)
      for (const format of ['mp3', 'm4a'] as const) {
        press(chip(kind))
        expect(state().foldDownOpen).toBe(FORMAT_LIST)
        const shown = choices('data-format')
        expect(shown.map((h) => textOf(h.props.children as ReactNode))).toEqual(['m4a', 'mp3'])
        expect(shown.map((h) => h.props.title)).toEqual([
          'What the site already stores — copied out, no re-encode',
          'Re-encoded to mp3, for somewhere that insists on it'
        ])
        expect(String(shown[0].props.className)).toContain('uppercase')
        press(shown.find((h) => h.props['data-format'] === format))
        expect(state().ingest.audioFormat).toBe(format)
        expect(state().foldDownOpen).toBe(null)
      }
    }
  })

  it('a press on another kind chooses it and folds the list that was open; it does not open its own', () => {
    press(chip('video'))
    expect(state().foldDownOpen).toBe(QUALITY_LIST)
    press(chip('instrumental'))
    expect(state().ingest.kind).toBe('instrumental')
    expect(state().foldDownOpen).toBe(null)
    expect(choices('data-format')).toHaveLength(0)
    // Another list's open state (Best clips' length) is left alone.
    state().setFoldDownOpen('best-length')
    press(chip('audio'))
    expect(state().ingest.kind).toBe('audio')
    expect(state().foldDownOpen).toBe('best-length')
  })

  it('Escape folds the open list and is kept from the window; folded, Escape is the window’s', () => {
    const escape = (): boolean => {
      let stopped = false
      ;(kinds()[0].props.onKeyDown as (e: unknown) => void)({ key: 'Escape', currentTarget: null, stopPropagation: () => (stopped = true) })
      return stopped
    }
    press(chip('video'))
    expect(escape()).toBe(true)
    expect(state().foldDownOpen).toBe(null)
    expect(escape()).toBe(false)
  })

  it('says "split after downloading" under the row for Instrumental and Vocal only', () => {
    for (const [kind, shown] of [['video', false], ['audio', false], ['instrumental', true], ['vocal', true]] as const) {
      state().setIngest({ kind })
      expect(renderToStaticMarkup(createElement(KindsRow)).includes('>split after downloading<'), kind).toBe(shown)
    }
  })

  it('every kind, quality and format the store takes is reachable from the row', () => {
    expect(kinds().filter((h) => h.props['data-want'] !== undefined).map((h) => h.props['data-want'])).toEqual(['video', 'audio', 'instrumental', 'vocal'])
    press(chip('video'))
    expect(choices('data-quality').map((h) => h.props['data-quality'])).toEqual([...QUALITIES])
  })

  it('the kinds row is the same with the link’s words shown, and Just a part of it gives way to them', async () => {
    state().setIngest({ url: URL })
    const before = renderToStaticMarkup(createElement(KindsRow))
    expect(panel()).toContain('Just a part of it')
    await getTranscript()
    expect(renderToStaticMarkup(createElement(KindsRow))).toBe(before)
    expect(panel()).not.toContain('Just a part of it')
    expect(panel()).toContain('data-link-transcript-toggle')
  })

  it('names the link’s button Download, or Full download with words; the box keeps 5.5rem and the button wraps under it before squeezing it', () => {
    expect(DOWNLOAD).toBe('Download')
    expect(FULL_DOWNLOAD).toBe('Full download')
    const [row] = linkBox()
    expect(String(row.props.className).split(/\s+/)).toEqual(expect.arrayContaining(['flex', 'flex-wrap']))
    const box = linkBox().find((h) => h.type === 'input')!
    expect(String(box.props.className).split(/\s+/)).toEqual(expect.arrayContaining(['min-w-[5.5rem]', 'basis-[5.5rem]', 'flex-1']))
    expect(String(getButton().props.className).split(/\s+/)).toContain('shrink-0')
  })
})

describe('what the census counts in the empty project is what a fresh tile draws', () => {
  /*
   * The census counts a url row whose state is "none" against a base of
   * nothing: it must be on screen the moment the URL tile opens, as a whole
   * text node, a title or a placeholder. A control folded away by default (the
   * quality list, since piece 4) belongs to the recipe that unfolds it — and
   * no other test sees a row left behind, because only the page counts.
   */
  const census = JSON.parse(readFileSync(resolve(__dirname, '../fixtures/ui-census.json'), 'utf8')) as {
    label: string
    match: string
    home: string
    needs: string
    file: string
  }[]
  /** The tile's own files; a row from elsewhere in the url home is not drawn by IngestPanel. */
  const TILE = ['src/renderer/src/components/IngestPanel.tsx', 'src/shared/ingest/format.ts', 'src/renderer/src/components/tools/LinkTranscript.tsx']
  /** Shown only once the tool check answers (an effect, which static markup never runs): the harness bridge answers it on the page. */
  const AFTER_EFFECT = ['The first download fetches yt-dlp (about 30MB). After that it is instant.']
  const escaped = (text: string): string => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#x27;')
  const quoted = (text: string): string => escaped(text).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

  it('every url row with state "none" from the tile’s files is drawn by a fresh tile', () => {
    const rows = census.filter((r) => r.home === 'url' && r.needs === 'none' && TILE.includes(r.file) && !AFTER_EFFECT.includes(r.label))
    expect(rows.map((r) => r.label)).toEqual(expect.arrayContaining(['Download', 'Video', '1080p', 'Get transcript']))
    const html = panel()
    for (const row of rows) {
      const where =
        row.match === 'text'
          ? new RegExp(`(?:>|-->)\\s*${quoted(row.label)}\\s*(?:<)`)
          : new RegExp(`${row.match}="${quoted(row.label)}"`)
      expect(html, `${row.match} ${row.label}`).toMatch(where)
    }
  })

  it('the qualities folded away are counted where they unfold', () => {
    for (const label of ['4K', '720p', '480p']) {
      const row = census.find((r) => r.home === 'url' && r.label === label)
      expect(row?.needs, label).toBe('link-qualities')
    }
  })
})

/*
 * What is selected is lit (ui/lit.ts). The user, 2026-11-27: "make each glow
 * when its selected for easy identification of what has been selected and
 * which is not … every toggele selected get highlight". One look for every
 * choice that is on, in the whole tile; the solid accent fill is kept for the
 * buttons that ACT (Download, Analyse), so a row of lit choices ending in
 * Analyse does not read as a row of Analyse buttons.
 */
describe('what is selected in the URL tile is lit, and what is not is not', async () => {
  const { LIT, UNLIT, lit } = await import('../../src/renderer/src/components/ui/lit')

  /** Every button the tile draws: its attributes, as written in the markup. */
  const buttons = (html = panel()): { attrs: string; cls: string }[] =>
    [...html.matchAll(/<button([^>]*)>/g)].map((m) => ({ attrs: m[1], cls: /class="([^"]*)"/.exec(m[1])?.[1] ?? '' }))
  const one = (mark: string, html = panel()): { attrs: string; cls: string } => {
    const found = buttons(html).filter((b) => b.attrs.includes(mark))
    expect(found, mark).toHaveLength(1)
    return found[0]
  }
  const isLit = (b: { cls: string }): boolean => LIT.split(' ').every((c) => b.cls.split(' ').includes(c))
  const isUnlit = (b: { cls: string }): boolean => UNLIT.split(' ').every((c) => b.cls.split(' ').includes(c))

  it('the look is a tint, a ring and a glow — never the solid fill of a button that acts — and its shadow is a theme token', () => {
    expect(lit(true)).toBe(LIT)
    expect(lit(false)).toBe(UNLIT)
    expect(LIT.split(' ')).toContain('shadow-lit')
    expect(LIT.split(' ')).not.toContain('bg-accent-500')
    expect(UNLIT).not.toMatch(/shadow|accent/)
    const css = readFileSync(resolve(__dirname, '../../src/renderer/src/styles.css'), 'utf8')
    expect([...css.matchAll(/^\s*--shadow-lit:\s*[^;]*var\(--color-accent-500\)[^;]*;/gm)]).toHaveLength(1)
    // Inside the one @theme block: Tailwind makes the `shadow-lit` utility only from a token declared there.
    expect([...css.matchAll(/@theme \{/g)]).toHaveLength(1)
    const theme = css.slice(css.indexOf('@theme {'), css.indexOf('\n}', css.indexOf('@theme {')))
    expect(theme).toMatch(/^\s*--shadow-lit:/m)
  })

  it('the chosen kind is lit and the other three are not; choosing another moves the light', () => {
    state().setIngest({ url: URL, kind: 'video' })
    for (const kind of ['video', 'audio', 'instrumental', 'vocal']) {
      const chip = one(`data-want="${kind}"`)
      expect(isLit(chip), kind).toBe(kind === 'video')
      expect(isUnlit(chip), kind).toBe(kind !== 'video')
    }
    state().setIngest({ kind: 'vocal' })
    expect(isLit(one('data-want="vocal"'))).toBe(true)
    expect(isLit(one('data-want="video"'))).toBe(false)
  })

  it('the chosen quality and the chosen format are the lit ones in their unfolded lists', () => {
    state().setIngest({ url: URL, kind: 'video', quality: '720p' })
    state().setFoldDownOpen(QUALITY_LIST)
    for (const quality of QUALITIES) expect(isLit(one(`data-quality="${quality}"`)), quality).toBe(quality === '720p')
    state().setIngest({ kind: 'audio', audioFormat: 'mp3' })
    state().setFoldDownOpen(FORMAT_LIST)
    expect(isLit(one('data-format="mp3"'))).toBe(true)
    expect(isLit(one('data-format="m4a"'))).toBe(false)
  })

  it('Just a part of it is lit while it is on, and of its two cuts the chosen one', () => {
    state().setIngest({ url: URL, useRange: false })
    expect(isUnlit(one('data-just-a-part'))).toBe(true)
    state().setIngest({ useRange: true, exact: false })
    expect(isLit(one('data-just-a-part'))).toBe(true)
    const cuts = (): { attrs: string; cls: string }[] => buttons().filter((b) => /title="(Re-encodes at the marks|Copies the streams)/.test(b.attrs))
    expect(cuts()).toHaveLength(2)
    // Written Fast cut, then Exact cut.
    expect(cuts().map(isLit)).toEqual([true, false])
    state().setIngest({ exact: true })
    expect(cuts().map(isLit)).toEqual([false, true])
  })

  it('in Best clips’ row How many, Duration, Size and Captions are lit (each always has a value), and Analyse is the solid button', () => {
    state().setIngest({ url: URL })
    for (const size of ['16:9', '9:16', '1:1'] as const) {
      useEditor.setState({ bestClipsSize: size })
      for (const chip of ['data-best-how-many', 'data-best-duration', 'data-best-size-chip', 'data-best-captions-chip']) expect(isLit(one(chip)), `${chip} at ${size}`).toBe(true)
    }
    // The Music chip is an on / off chip (the clip maker's lane 4): unlit while Off, lit with a song chosen.
    expect(isUnlit(one('data-best-music-chip'))).toBe(true)
    const song = { path: '/music/a made-up song.mp3', name: 'a made-up song.mp3', durationMs: 20_000 }
    useEditor.setState({ bestClipsMusic: { song, known: song } })
    expect(isLit(one('data-best-music-chip'))).toBe(true)
    useEditor.setState({ bestClipsMusic: { song: null, known: song } })
    // The chosen captions choice is the lit one in its unfolded list, whichever it is.
    for (const [i, choice] of (['one', 'smart2', 'smart3', 'custom'] as const).entries()) {
      state().setBestClipsCaptionChoice(choice)
      state().setFoldDownOpen('best-captions')
      expect(buttons().filter((b) => b.attrs.includes('data-best-captions=')).map(isLit), choice).toEqual([0, 1, 2, 3].map((k) => k === i))
    }
    state().setBestClipsCaptionChoice('one')
    // The chosen count and the chosen size are the lit ones in their unfolded lists.
    state().setFoldDownOpen('best-count')
    expect(buttons().filter((b) => b.attrs.includes('data-best-picks=')).map(isLit)).toEqual([false, false, true, false, false])
    state().setFoldDownOpen('best-size')
    expect(buttons().filter((b) => b.attrs.includes('data-best-size=')).map(isLit)).toEqual([false, false, true])
    state().setFoldDownOpen(null)
    const analyse = one('data-best-analyse')
    expect(isLit(analyse)).toBe(false)
    expect(analyse.cls.split(' ')).toContain('bg-accent-500')
    // The chosen length is the lit one in the unfolded list.
    state().setFoldDownOpen('best-length')
    expect(buttons().filter((b) => b.attrs.includes('data-best-length=')).map(isLit)).toEqual([true, false, false, false])
  })

  it('the Transcript and Clips toggles are lit while the panel shows what they open', async () => {
    await getTranscript()
    state().closeFoldout()
    expect(isUnlit(one('data-link-transcript-toggle'))).toBe(true)
    expect(isUnlit(one('data-best-toggle'))).toBe(true)
    state().openFoldout('transcript', 'link')
    expect(isLit(one('data-link-transcript-toggle'))).toBe(true)
    expect(isLit(one('data-best-toggle'))).toBe(false)
    state().openFoldout('clips')
    expect(isLit(one('data-link-transcript-toggle'))).toBe(false)
    expect(isLit(one('data-best-toggle'))).toBe(true)
  })

  it('no choice wears the solid accent, in any of these states — that is for a button that acts, and Analyse is one', async () => {
    /** A choice says what it is: pressed or not, or the button of a list. A button that acts says neither. */
    const isChoice = (b: { attrs: string }): boolean => /aria-(pressed|expanded)=/.test(b.attrs)
    const check = (): void => {
      const all = buttons()
      expect(all.filter(isChoice).length).toBeGreaterThan(4)
      for (const b of all.filter(isChoice)) expect(b.cls.split(' '), b.attrs).not.toContain('bg-accent-500')
      expect(one('data-best-analyse').cls.split(' ')).toContain('bg-accent-500')
      expect(isChoice(one('data-best-analyse'))).toBe(false)
      // Every button that says it is pressed is lit, every one that says it is not is not.
      for (const b of all) {
        const pressed = /aria-pressed="(true|false)"/.exec(b.attrs)?.[1]
        if (pressed === undefined) continue
        expect(isLit(b), b.attrs).toBe(pressed === 'true')
      }
    }
    state().setIngest({ url: URL, kind: 'video', useRange: true })
    state().setFoldDownOpen(QUALITY_LIST)
    check()
    // With no words the link's own button is the accent one too (Download).
    expect(one('data-get="plain"').cls.split(' ')).toContain('bg-accent-500')
    await getTranscript()
    state().openFoldout('clips')
    state().setFoldDownOpen('best-length')
    check()
    // With the link's words on screen it is "Full download", no longer the accent button.
    expect(one('data-get="full"').cls.split(' ')).not.toContain('bg-accent-500')
  })
})
