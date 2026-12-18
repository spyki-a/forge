import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import ts from 'typescript'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { Children, createElement, Fragment, isValidElement, type ReactNode } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { linkCacheKey, parseLink } from '@shared/ingest/url'
import { FOLDOUT_START } from '@shared/foldout'
import { bestClips, NO_MODEL_NOTE, type BestClipCard, type BestClipsResult } from '@shared/bestclips/run'
import {
  BEST_CLIPS_CANNOT_LISTEN,
  BEST_CLIPS_NEEDS_TRANSCRIPT,
  BEST_CLIPS_RUNNING,
  BEST_CLIPS_RUNNING_ELSEWHERE,
  cardRange,
  cardWords,
  SCORED_BY_LABEL,
  STOP_WAITING
} from '@shared/bestclips/session'
import { SIDECAR_METHODS } from '@shared/sidecar/protocol'
import type { SidecarStatus } from '@shared/sidecar/status'
import { PAUSE_BOUNDARY_MS, segmentIntoSentences, type Transcript, type Word } from '@shared/transcript'
import { CAP_MS, CAP_WORDS } from '@shared/bestclips/windows'
import {
  ADD_FOLLOWS,
  ADD_KEEPS_SHAPE,
  ADD_TO_PROJECT,
  cardKey,
  CLIP_IT_CARD,
  newCardRecord,
  notLanded,
  NOT_NOW,
  QUESTION_HEAD,
  shapeLine,
  startNewProject,
  startNewSaved,
  startNewSaves,
  START_NEW_WAITS,
  STEP_LABEL,
  STEP_TEXT
} from '@shared/bestclips/cardClip'

/*
 * Best clips, rendered (docs/CLIPS.md §7.5's first half), in its two parts
 * since the clip maker's layout (2026-11-27):
 * - in the URL tile (`BestClips`): the heading, the four lengths as one
 *   fold-down list, How many and Size, Analyse (which opens the panel on
 *   Clips), the "Clips" toggle with the count, the no-captions line and the
 *   pointer to Get transcript — and never a card or a note;
 * - in the fold-out's Clips tab (`BestClipsCards`): the running line, the
 *   cards (title, why, range, words, who picked, the card's note, Clip it,
 *   the question, the steps), the result's notes, or the line for nothing yet
 *   — and never a result's `problems` or `askNotes`.
 * Rendered to static markup, the store mocked to a plain selector over the
 * REAL store's state (ingestPanel.test.tsx's way). Every transcript is made
 * up; the caseless title is \u escapes.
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

/** The catalog's hook, as the store's: a plain selector over the real catalog store, so Custom's font list can be walked as a function. */
vi.mock('../../src/renderer/src/catalog', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../src/renderer/src/catalog')>()
  const store = real.useCatalog
  const useCatalog = Object.assign((select: (s: unknown) => unknown) => select(store.getState()), {
    getState: store.getState,
    setState: store.setState,
    getInitialState: store.getInitialState,
    subscribe: store.subscribe
  })
  return { ...real, useCatalog }
})

const { useEditor } = await import('../../src/renderer/src/store')
const {
  BestClips,
  BestClipsCards,
  BEST_CLIPS_DURATION,
  BEST_CLIPS_DURATION_TITLE,
  CLIPS_TOGGLE,
  FOLDOUT_CLIPS_EMPTY,
  FOLDOUT_CLIPS_NO_LINK,
  FOLDOUT_CLIPS_NO_WORDS
} = await import('../../src/renderer/src/components/tools/BestClips')
const { IngestPanel } = await import('../../src/renderer/src/components/IngestPanel')
const { BEST_CLIPS_CAPTIONS_TITLE, CAPTIONS_PLACE } = await import('../../src/renderer/src/components/tools/BestClips')
const { LIT, UNLIT } = await import('../../src/renderer/src/components/ui/lit')
const { BEST_CLIPS_MUSIC_TITLE, BEST_CLIPS_MUSIC_REFUSED, BEST_CLIPS_CHOOSE_SONG } = await import('../../src/renderer/src/components/tools/BestClips')
const { BEST_CLIPS_ROW_LISTS, BEST_CLIPS_TRANSITIONS_LINK_TITLE, BEST_CLIPS_TRANSITIONS_OFF, BEST_CLIPS_TRANSITIONS_ON, BEST_CLIPS_TRANSITIONS_TITLE } = await import('../../src/renderer/src/components/tools/BestClips')
const { chipName } = await import('@shared/bestclips/music')
const { useCatalog } = await import('../../src/renderer/src/catalog')
const { fontSizeOfPercent } = await import('@shared/bestclips/captionChoice')
const { TranscribeWithWhisper, WHISPER_BUTTON } = await import('../../src/renderer/src/components/tools/LinkTranscript')

const URL = 'https://www.youtube.com/watch?v=MadeUpTalk6'
const LINK_KEY = linkCacheKey(parseLink(URL)!)

/** A made-up punctuated talk: `n` sentences of 8..14 Latin nonsense words (seeded), 280 ms a word, as tests/eval/bestClipsFixtures.ts builds them. */
function madeUpTalk(n: number, seed: number): Transcript {
  const VOCAB = ['zor', 'plim', 'tavek', 'mubo', 'senra', 'kilo', 'drav', 'oppen', 'vestra', 'nim', 'rulo', 'fesh', 'gandu', 'brel']
  let a = seed >>> 0
  const r = (): number => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
  const words: Word[] = []
  let at = 0
  for (let k = 0; k < n; k++) {
    const length = 8 + Math.floor(r() * 7)
    for (let i = 0; i < length; i++) {
      const last = i === length - 1
      const text = VOCAB[Math.floor(r() * 400) % VOCAB.length] + (last ? '.' : '')
      words.push({ index: words.length, text, startMs: at, endMs: at + 280, confidence: null })
      at += 280 + (last ? 300 : 60)
    }
  }
  return { assetId: 'url:test', language: 'en', model: 'test', durationMs: at, words, segments: segmentIntoSentences(words, PAUSE_BOUNDARY_MS, { maxWords: CAP_WORDS, maxMs: CAP_MS }) }
}

const T = madeUpTalk(60, 51)

function onLink(transcript: Transcript | null, status: 'ready' | 'none' | 'failed' = transcript ? 'ready' : 'none'): void {
  useEditor.setState((s) => ({
    ingest: { ...s.ingest, url: URL },
    urlSource: {
      linkKey: LINK_KEY,
      url: parseLink(URL)!.url,
      meta: null,
      fetchedAt: null,
      transcript,
      tracks: transcript ? [{ key: 'en-orig', kind: 'asr' }] : [],
      language: 'en',
      status,
      error: status === 'failed' ? 'offline' : null,
      run: null,
      anchorRow: null,
      clipped: false
    }
  }))
}

function withResult(result: BestClipsResult, targetMs = 60_000, transcript: Transcript = T): void {
  useEditor.setState((s) => ({ bestClips: { ...s.bestClips, targetMs, last: { linkKey: LINK_KEY, targetMs, picks: s.bestClips.picks, transcript, result } } }))
}

/** No AI helper on this machine, and one that can transcribe (ingestPanel.test.tsx's shapes). */
const NO_HELPER: SidecarStatus = {
  state: 'absent',
  offer: { supported: true, kind: 'install', bytes: 213_456_789, bytesOnDisk: 731_234_567, hosts: ['files.pythonhosted.org', 'github.com'] }
}
const HELPER: SidecarStatus = {
  state: 'ready',
  source: { kind: 'env', python: 'C:\\Python312\\python.exe' },
  hello: { protocolVersion: 1, python: '3.12.10', platform: 'Windows-AMD64', capabilities: [SIDECAR_METHODS.transcribe], degraded: {}, executable: 'python.exe', prefix: '.', path: [] }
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

/**
 * The URL tile's part: `BestClips`, which since the user's re-ordering of 2026-11-27 ("a row of selection
 * and in the end anallyse … like a check listing") draws all of it itself — the heading with the Clips
 * toggle, the row of choices (How many, Duration, Size, Captions) ending in Analyse, and the pointer under it.
 * (Piece 4 of the layout had the tile place four separate parts, Analyse beside Get transcript.) Walked
 * whole, so every assertion that read the section still reads all of what the tile shows of Best clips.
 */
const TILE_PARTS = [BestClips]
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
const shown = (): Host[] => TILE_PARTS.flatMap((part) => hosts(createElement(part)))
const markup = (): string => TILE_PARTS.map((part) => renderToStaticMarkup(createElement(part))).join('')
const buttonNamed = (label: string): Host | undefined => shown().find((h) => h.type === 'button' && textOf(h.props.children as ReactNode).trim() === label)
const withAttr = (name: string): Host[] => shown().filter((h) => h.props[name] !== undefined)
/** The fold-out's Clips tab. */
const tab = (): Host[] => hosts(createElement(BestClipsCards))
const tabMarkup = (): string => renderToStaticMarkup(createElement(BestClipsCards))
const inTab = (name: string): Host[] => tab().filter((h) => h.props[name] !== undefined)
/** A choice's or Escape's handler reads its event for the focus; none is in the page here. */
const NO_EVENT = { currentTarget: null }
/** The length list's own button, and its choices once open. */
const lengthButton = (): Host => {
  const found = shown().filter((h) => h.type === 'button' && h.props['aria-expanded'] !== undefined && h.props.title === BEST_CLIPS_DURATION_TITLE)
  expect(found).toHaveLength(1)
  return found[0]
}
const openLengths = (): void => (lengthButton().props.onClick as () => void)()
/** Everything the URL tile's part must never draw: a card, the cards' list, a note, the running line. */
const LONG_THINGS = ['data-best-card', 'data-best-cards', 'data-best-note', 'data-best-model-note', 'data-best-running', 'data-card-title', 'data-best-clip-it']

beforeEach(() => {
  vi.stubGlobal('window', { forge: {} })
  useEditor.setState(useEditor.getInitialState())
})

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('the Best clips section', () => {
  it('is not there without a link in the box', () => {
    expect(markup()).toBe('')
  })

  it('shows its heading, the four lengths as one fold-down list with 1 min picked, and Analyse ready over the link’s words', () => {
    onLink(T)
    const heading = shown().find((h) => h.type === 'h3')
    expect(heading && textOf(heading.props.children as ReactNode).trim()).toBe('Best clips')
    // Folded: one button saying what it chooses and what is chosen, and no choice drawn.
    expect(textOf(lengthButton().props.children as ReactNode)).toBe(`${BEST_CLIPS_DURATION}·1 min`)
    expect(lengthButton().props['aria-expanded']).toBe(false)
    expect(withAttr('data-best-length')).toHaveLength(0)
    openLengths()
    expect(lengthButton().props['aria-expanded']).toBe(true)
    const lengths = withAttr('data-best-length')
    expect(lengths.map((h) => textOf(h.props.children as ReactNode))).toEqual(['1 min', '2 min', '3 min', '4 min'])
    expect(lengths.map((h) => h.props['data-best-length'])).toEqual(['60000', '120000', '180000', '240000'])
    expect(lengths.map((h) => h.props['aria-pressed'])).toEqual([true, false, false, false])
    const analyse = buttonNamed('Analyse')!
    expect(analyse.props.disabled).toBe(false)
    expect(markup()).not.toContain(BEST_CLIPS_NEEDS_TRANSCRIPT)
  })

  it('picks a length when one is pressed: the same store value the four buttons set, and the list folds saying it', () => {
    onLink(T)
    openLengths()
    ;(buttonNamed('3 min')!.props.onClick as (e: unknown) => void)(NO_EVENT)
    expect(useEditor.getState().bestClips.targetMs).toBe(180_000)
    expect(useEditor.getState().foldDownOpen).toBe(null)
    expect(withAttr('data-best-length')).toHaveLength(0)
    expect(textOf(lengthButton().props.children as ReactNode)).toBe(`${BEST_CLIPS_DURATION}·3 min`)
    openLengths()
    expect(withAttr('data-best-length').map((h) => h.props['aria-pressed'])).toEqual([false, false, true, false])
  })

  it('sits in the URL tile’s panel, after the link’s transcript', () => {
    onLink(T)
    const panel = renderToStaticMarkup(createElement(IngestPanel))
    const at = panel.indexOf('data-best-clips')
    expect([...panel.matchAll(/data-best-clips=/g)]).toHaveLength(1)
    // The link's transcript in the tile is Get transcript and its toggle since the clip maker's
    // layout; its rows are the panel's beside the picture (ingestPanel.test.tsx holds that).
    expect([...panel.matchAll(/>Get transcript</g)]).toHaveLength(1)
    expect(at).toBeGreaterThan(panel.indexOf('>Get transcript<'))
    expect(at).toBeGreaterThan(panel.indexOf('data-link-transcript-toggle'))
    expect(panel.indexOf('data-link-transcript-toggle')).toBeGreaterThan(-1)
  })

  it('points at Get transcript, with Analyse greyed, before there are words', () => {
    onLink(null, 'failed')
    expect(markup()).toContain(BEST_CLIPS_NEEDS_TRANSCRIPT)
    expect(buttonNamed('Analyse')!.props.disabled).toBe(true)
  })

  it('on a video with no captions points at Transcribe with Whisper, with the AI helper or without it: the line itself never sends the user to install the helper', () => {
    onLink(null, 'none')
    for (const helperStatus of [NO_HELPER, HELPER, null]) {
      useEditor.setState({ helperStatus })
      const pointer = withAttr('data-best-pointer').map((h) => textOf(h.props.children as ReactNode))
      expect(pointer, JSON.stringify(helperStatus?.state ?? null)).toEqual([BEST_CLIPS_CANNOT_LISTEN])
      expect(pointer[0]).toContain(WHISPER_BUTTON)
      // The section names no helper: with none, the Whisper button's own pointer, in the row above, does.
      expect(markup()).not.toMatch(/needs the AI helper/u)
      expect(buttonNamed('Analyse')!.props.disabled).toBe(true)
    }
  })

  it('names, on a video with no captions, a button the tile draws for that link and that can be pressed once the helper and the speech model are there', () => {
    // LinkTranscript's Whisper button, parsed: a bare `disabled` would mean it can never be pressed, and the line would point at nothing.
    const file = resolve(__dirname, '../../src/renderer/src/components/tools/LinkTranscript.tsx')
    const sf = ts.createSourceFile('LinkTranscript.tsx', readFileSync(file, 'utf8'), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX)
    const whisper: ts.JsxElement[] = []
    const visit = (node: ts.Node): void => {
      if (
        ts.isJsxElement(node) &&
        node.openingElement.tagName.getText(sf) === 'button' &&
        node.children.some((c) => ts.isJsxExpression(c) && c.expression?.getText(sf) === 'WHISPER_BUTTON')
      ) {
        whisper.push(node)
      }
      ts.forEachChild(node, visit)
    }
    visit(sf)
    // The file's and the link's (the line under the row says the button's name as text, not as a button).
    expect(whisper.length).toBeGreaterThanOrEqual(2)
    for (const button of whisper) {
      const disabled = button.openingElement.attributes.properties.find((a) => ts.isJsxAttribute(a) && a.name.getText(sf) === 'disabled')
      expect(disabled !== undefined && ts.isJsxAttribute(disabled) && disabled.initializer !== undefined, 'a Whisper button greyed for good').toBe(true)
    }
    // Rendered for the link with no captions: drawn, and pressable with the helper and the model on this computer.
    onLink(null, 'none')
    useEditor.setState({ helperStatus: HELPER, speechModel: { present: true, bytes: 486_539_264, label: 'the speech model', host: 'huggingface.co', model: 'small' } })
    const drawn = hosts(createElement(TranscribeWithWhisper)).find((h) => h.type === 'button' && textOf(h.props.children as ReactNode).trim() === WHISPER_BUTTON)
    expect(drawn, 'no Transcribe with Whisper for a link with no captions').toBeTruthy()
    expect(drawn!.props.disabled).toBe(false)
  })

  it('shows a running state while Analyse runs (in the Clips tab), with Analyse and the length list greyed, and the list folded', () => {
    onLink(T)
    // The list left open when Analyse was pressed: it folds, so no length can be picked mid-run.
    useEditor.getState().setFoldDownOpen('best-length')
    useEditor.setState((s) => ({ bestClips: { ...s.bestClips, running: { linkKey: LINK_KEY, targetMs: 60_000, picks: 3, transcript: T } } }))
    expect(tabMarkup()).toContain(BEST_CLIPS_RUNNING)
    expect(tabMarkup()).not.toContain(BEST_CLIPS_RUNNING_ELSEWHERE)
    expect(inTab('data-best-running').map((h) => h.props['data-best-running'])).toEqual(['here'])
    expect(buttonNamed('Analyse')!.props.disabled).toBe(true)
    expect(lengthButton().props.disabled).toBe(true)
    expect(lengthButton().props['aria-expanded']).toBe(false)
    expect(withAttr('data-best-length')).toHaveLength(0)
    // Pressed anyway, the greyed button opens nothing either.
    useEditor.getState().setFoldDownOpen(null)
    openLengths()
    expect(withAttr('data-best-length')).toHaveLength(0)
  })

  it('says a run is another video’s when it is not this link’s or these captions’, and still points at Get transcript', () => {
    onLink(T)
    useEditor.setState((s) => ({ bestClips: { ...s.bestClips, running: { linkKey: 'yt-another', targetMs: 60_000, picks: 3, transcript: T } } }))
    expect(tabMarkup()).toContain(BEST_CLIPS_RUNNING_ELSEWHERE)
    expect(tabMarkup()).not.toContain(BEST_CLIPS_RUNNING)
    expect(buttonNamed('Analyse')!.props.disabled).toBe(true)
    // The tile says why Analyse is greyed, whether the panel is open or not: the pointer, never the running line.
    expect(withAttr('data-best-pointer').map((h) => textOf(h.props.children as ReactNode))).toEqual([BEST_CLIPS_RUNNING_ELSEWHERE])
    // The same link, captions fetched again since: also not this panel's run.
    useEditor.setState((s) => ({ bestClips: { ...s.bestClips, running: { linkKey: LINK_KEY, targetMs: 60_000, picks: 3, transcript: madeUpTalk(60, 51) } } }))
    expect(tabMarkup()).toContain(BEST_CLIPS_RUNNING_ELSEWHERE)
    expect(withAttr('data-best-pointer').map((h) => textOf(h.props.children as ReactNode))).toEqual([BEST_CLIPS_RUNNING_ELSEWHERE])
    // No words on this link: the pointer still shows while another link's run goes on.
    onLink(null, 'failed')
    expect(markup()).toContain(BEST_CLIPS_NEEDS_TRANSCRIPT)
    // This link's own run: the spinner on Analyse and the tab's line, no pointer.
    onLink(T)
    useEditor.setState((s) => ({ bestClips: { ...s.bestClips, running: { linkKey: LINK_KEY, targetMs: 60_000, picks: 3, transcript: T } } }))
    expect(withAttr('data-best-pointer')).toHaveLength(0)
  })

  it('draws no card, no note and no running line in the URL tile, in any state', async () => {
    const result = await bestClips(T, null, 60_000)
    const states: [string, () => void][] = [
      ['no link', () => undefined],
      ['a link with no words', () => onLink(null, 'failed')],
      ['no captions', () => onLink(null, 'none')],
      ['words', () => onLink(T)],
      ['running here', () => {
        onLink(T)
        useEditor.setState((s) => ({ bestClips: { ...s.bestClips, running: { linkKey: LINK_KEY, targetMs: 60_000, picks: 3, transcript: T } } }))
      }],
      ['running elsewhere', () => {
        onLink(T)
        useEditor.setState((s) => ({ bestClips: { ...s.bestClips, running: { linkKey: 'yt-another', targetMs: 60_000, picks: 3, transcript: T } } }))
      }],
      ['a result', () => {
        onLink(T)
        withResult({ ...result, note: 'A plain made-up shortfall.' })
      }]
    ]
    for (const [name, put] of states) {
      useEditor.setState(useEditor.getInitialState())
      put()
      for (const attr of LONG_THINGS) expect(withAttr(attr), `${name}: ${attr}`).toHaveLength(0)
      const html = markup()
      // Running elsewhere, the tile's pointer says so (a greyed Analyse says why); the running line itself stays the tab's (data-best-running, above).
      const elsewhere = name === 'running elsewhere'
      for (const words of [BEST_CLIPS_RUNNING, ...(elsewhere ? [] : [BEST_CLIPS_RUNNING_ELSEWHERE]), NO_MODEL_NOTE, 'A plain made-up shortfall.', `${CLIP_IT_CARD}</button>`, ...result.cards.map((c) => c.why)]) {
        expect(html, `${name}: ${words}`).not.toContain(words)
      }
      if (elsewhere) expect([...html.matchAll(new RegExp(BEST_CLIPS_RUNNING_ELSEWHERE.replace('.', '\\.'), 'g'))], name).toHaveLength(1)
      // The whole URL tile too, not only its four Best clips parts: the tile is what places them, so a
      // tab put back into it (the cards beside the options) is caught here. Each attribute is matched with
      // its `=` so `data-best-clips-tab` is not taken for `data-best-clips`, nor `data-best-card` for `data-best-cards`.
      const tile = renderToStaticMarkup(createElement(IngestPanel))
      for (const attr of [...LONG_THINGS, 'data-best-clips-tab', 'data-best-empty']) {
        expect(tile.includes(`${attr}=`), `${name}: the URL tile draws ${attr}`).toBe(false)
      }
      for (const words of [BEST_CLIPS_RUNNING, NO_MODEL_NOTE, 'A plain made-up shortfall.', ...result.cards.map((c) => c.why)]) {
        expect(tile, `${name}: the URL tile says ${words}`).not.toContain(words)
      }
    }
    // The last state is not vacuous: the tab draws them (Size's tooltip says "Clip it" too, so the button's own text is looked for).
    expect(inTab('data-best-card')).toHaveLength(result.cards.length)
    expect(tabMarkup()).toContain(`${CLIP_IT_CARD}</button>`)
    expect(inTab('data-best-note')).toHaveLength(1)
  })

  it('every fold-down button in the row is the direct-child button of a [data-fold-down] box of its own: where a choice or Escape puts the keyboard back', () => {
    onLink(T)
    openLengths()
    // FoldDown.tsx `refocus` takes the FIRST direct-child button[aria-expanded] of the NEAREST [data-fold-down]. With
    // several chips in the row, each chip and its list sit in a box of their own; a chip put bare into the row would
    // have no root of its own (or, were the row a root, would steal or lose another chip's focus).
    // MUTATION (the How many chip's button rendered straight into the row, its box gone): fails "bare in the row".
    // CHECK THE OTHER WAY: a fourth chip added through rowChip (a box of its own) leaves this test green.
    const section = (BestClips as () => ReactNode)()
    interface El {
      props: Record<string, unknown> & { children?: ReactNode }
      type: unknown
    }
    const rows: El[] = []
    const folding: { el: El; parent: El | null }[] = []
    const walk = (node: ReactNode, parent: El | null, insideRow: boolean): void => {
      if (Array.isArray(node)) return node.forEach((n) => walk(n as ReactNode, parent, insideRow))
      if (!isValidElement(node)) return
      const el = node as unknown as El
      const row = el.props['data-best-row'] !== undefined
      if (row) rows.push(el)
      if (insideRow && el.type === 'button' && el.props['aria-expanded'] !== undefined) folding.push({ el, parent })
      walk(el.props.children, el, insideRow || row)
    }
    walk(section, null, false)
    expect(rows).toHaveLength(1)
    const row = rows[0]
    /** The elements the DOM will hold as direct children: a fragment adds no element, so its children are the parent's own. */
    const kids = (children: ReactNode): El[] =>
      Children.toArray(children)
        .filter(isValidElement)
        .flatMap((c) => (c.type === Fragment ? kids((c.props as { children?: ReactNode }).children) : [c as unknown as El]))
    const chipsIn = (children: ReactNode): El[] => kids(children).filter((c) => c.type === 'button' && c.props['aria-expanded'] !== undefined)
    // The row itself is not a fold-down root, and no bare chip is its direct child.
    expect(row.props['data-fold-down']).toBeUndefined()
    expect(chipsIn(row.props.children).map((c) => String(c.props.title)), 'bare in the row').toEqual([])
    // Every fold-down button is the direct child of a [data-fold-down] box, and each box holds exactly one.
    expect(folding.length).toBeGreaterThanOrEqual(3)
    const boxes = new Set<El>()
    for (const { el, parent } of folding) {
      expect(parent?.props['data-fold-down'], String(el.props.title)).toBeDefined()
      expect(chipsIn(parent!.props.children), String(parent!.props['data-fold-down'])).toHaveLength(1)
      boxes.add(parent!)
    }
    expect(boxes.size).toBe(folding.length)
    // Membership: lane 2's three chips and lane 3's Captions are among them (a later lane's chip may join).
    const ids = [...boxes].map((b) => b.props['data-fold-down'])
    expect(ids).toEqual(expect.arrayContaining(['best-count', 'best-length', 'best-size', 'best-captions']))
    // And each box is laid out as the row's own, so the chip stays a member of the row's flex line.
    for (const box of boxes) expect(String(box.props.className)).toMatch(/(^|\s)contents(\s|$)/)
  })

  it('reads How many, Duration, Size, then Analyse, in ONE row: the choices first and Analyse last', () => {
    for (const status of ['failed', 'ready'] as const) {
      useEditor.setState(useEditor.getInitialState())
      onLink(status === 'ready' ? T : null, status)
      // Before any result, as after: the count and the size are chosen before Analyse.
      expect(withAttr('data-best-how-many'), status).toHaveLength(1)
      expect(withAttr('data-best-size-chip'), status).toHaveLength(1)
    }
    const order = shown().filter((h) => ['data-best-how-many', 'data-best-duration', 'data-best-size-chip', 'data-best-analyse'].some((a) => h.props[a] !== undefined))
    expect(order.map((h) => ['how-many', 'duration', 'size-chip', 'analyse'].find((a) => h.props[`data-best-${a}`] !== undefined))).toEqual(['how-many', 'duration', 'size-chip', 'analyse'])
    const tile = renderToStaticMarkup(createElement(IngestPanel))
    for (const mark of ['data-best-row', 'data-best-how-many', 'data-best-duration', 'data-best-size-chip', 'data-best-analyse']) expect([...tile.matchAll(new RegExp(`${mark}=`, 'g'))], mark).toHaveLength(1)
    const at = (mark: string): number => tile.indexOf(`${mark}=`)
    expect(at('data-best-how-many')).toBeGreaterThan(at('data-best-row'))
    expect(at('data-best-duration')).toBeGreaterThan(at('data-best-how-many'))
    expect(at('data-best-size-chip')).toBeGreaterThan(at('data-best-duration'))
    expect(at('data-best-analyse')).toBeGreaterThan(at('data-best-size-chip'))
    // Analyse is IN the row (each chip's box opens and closes inside it; the row is never closed before Analyse).
    expect(stillInside(tile, at('data-best-row'), at('data-best-analyse'))).toBe(true)
    // And the walk can say no: the section's own end is past the row's.
    expect(stillInside(tile, at('data-best-row'), tile.indexOf('</section>', at('data-best-row')))).toBe(false)
    // Analyse is pushed to the row's end, and is the row's one solid button: a chosen choice is lit instead.
    const analyse = shown().find((h) => h.props['data-best-analyse'] !== undefined)!
    expect(String(analyse.props.className)).toMatch(/(^|\s)ml-auto(\s|$)/)
    expect(String(analyse.props.className)).toMatch(/(^|\s)bg-accent-500(\s|$)/)
    for (const choice of order.slice(0, 3)) expect(String(choice.props.className)).not.toMatch(/(^|\s)bg-accent-500(\s|$)/)
    // Make it vertical is gone: Size replaced it.
    expect(tile).not.toContain('Make it vertical')
    expect(tile).not.toContain('data-best-vertical')
  })

  it('Size: a chip reading the size chosen, its list 16:9, 9:16, 1:1 on a line of its own; a choice sets the value both Clip it plans read', () => {
    onLink(T)
    const chip = (): Host => withAttr('data-best-size-chip')[0]
    expect(textOf(chip().props.children as ReactNode)).toBe('Size·9:16')
    expect(chip().props['aria-expanded']).toBe(false)
    expect(withAttr('data-best-size')).toHaveLength(0)
    ;(chip().props.onClick as () => void)()
    expect(useEditor.getState().foldDownOpen).toBe('best-size')
    const sizes = withAttr('data-best-size')
    expect(sizes.map((h) => h.props['data-best-size'])).toEqual(['16:9', '9:16', '1:1'])
    expect(sizes.map((h) => h.props['aria-pressed'])).toEqual([false, true, false])
    // The list is in the flow, on a line of its own under the row (after Analyse): never floating.
    const group = shown().find((h) => h.props.id === 'fold-down-best-size')!
    expect(String(group.props.className)).toMatch(/(^|\s)basis-full(\s|$)/)
    expect(String(group.props.className)).toMatch(/(^|\s)order-last(\s|$)/)
    expect(String(group.props.className)).not.toMatch(/absolute|fixed/)
    ;(sizes[2].props.onClick as (e: unknown) => void)(NO_EVENT)
    expect(useEditor.getState().bestClipsSize).toBe('1:1')
    expect(useEditor.getState().foldDownOpen).toBe(null)
    expect(textOf(chip().props.children as ReactNode)).toBe('Size·1:1')
    // Size is read at Clip it, not by Analyse: it stays live while Analyse runs.
    useEditor.setState((s) => ({ bestClips: { ...s.bestClips, running: { linkKey: LINK_KEY, targetMs: 60_000, picks: 3, transcript: T } } }))
    expect(chip().props.disabled).toBeFalsy()
    // Clip it plans from that same value: both of the store's plans read it, and nothing reads the retired switch.
    const store = readFileSync(resolve(__dirname, '../../src/renderer/src/store.ts'), 'utf8')
    expect([...store.matchAll(/cardClipPlan\(get\(\)\.project, get\(\)\.bestClipsSize,/g)]).toHaveLength(2)
    expect([...store.matchAll(/cardClipPlan\(/g)]).toHaveLength(2)
    expect(store).not.toContain('bestClipsVertical')
  })

  it('How many: a chip reading the count (3 at first), its list 1, 2, 3, 4 and Custom; a number chooses and folds; the count changed clears the cards', async () => {
    onLink(T)
    const chip = (): Host => withAttr('data-best-how-many')[0]
    expect(textOf(chip().props.children as ReactNode)).toBe('How many·3')
    ;(chip().props.onClick as () => void)()
    const picks = (): Host[] => withAttr('data-best-picks')
    expect(picks().map((h) => textOf(h.props.children as ReactNode))).toEqual(['1', '2', '3', '4', 'Custom'])
    expect(picks().map((h) => h.props['aria-pressed'])).toEqual([false, false, true, false, false])
    // A result for 3 on screen: a count changed drops it, as a length changed does.
    withResult(await bestClips(T, null, 60_000))
    expect(useEditor.getState().bestClips.last).not.toBeNull()
    ;(picks()[3].props.onClick as (e: unknown) => void)(NO_EVENT)
    expect(useEditor.getState().bestClips.picks).toBe(4)
    expect(useEditor.getState().bestClips.last).toBeNull()
    expect(useEditor.getState().foldDownOpen).toBe(null)
    expect(textOf(chip().props.children as ReactNode)).toBe('How many·4')
    // Greyed and folded while Analyse runs, as Duration is.
    useEditor.getState().setFoldDownOpen('best-count')
    useEditor.setState((s) => ({ bestClips: { ...s.bestClips, running: { linkKey: LINK_KEY, targetMs: 60_000, picks: 4, transcript: T } } }))
    expect(chip().props.disabled).toBe(true)
    expect(chip().props['aria-expanded']).toBe(false)
    expect(picks()).toHaveLength(0)
  })

  it('How many’s Custom shows a number box on the list’s line: a whole number from 1 to 10 is taken on Enter or leaving the box; anything else is refused in place, the range said', () => {
    onLink(T)
    useEditor.getState().setFoldDownOpen('best-count')
    const custom = (): Host | undefined => withAttr('data-best-picks').find((h) => h.props['data-best-picks'] === 'custom')
    const box = (): Host | undefined => withAttr('data-best-custom')[0]
    expect(box()).toBeUndefined()
    ;(custom()!.props.onClick as (e: unknown) => void)(NO_EVENT)
    // Custom keeps the list open (it is not a count yet) and shows the box holding the count, Custom lit.
    expect(useEditor.getState().foldDownOpen).toBe('best-count')
    expect(box()!.props.value).toBe('3')
    expect(custom()!.props['aria-pressed']).toBe(true)
    expect(box()!.props['aria-invalid']).toBe(false)
    const type = (text: string): void => (box()!.props.onChange as (e: unknown) => void)({ target: { value: text } })
    const key = (k: string): void => (box()!.props.onKeyDown as (e: unknown) => void)({ key: k, stopPropagation: () => undefined, currentTarget: null })
    for (const refused of ['11', '0', '4.5', 'seven', '-2']) {
      type(refused)
      expect(box()!.props['aria-invalid'], refused).toBe(true)
      expect(withAttr('data-best-custom-range').map((h) => textOf(h.props.children as ReactNode)), refused).toEqual(['Type a whole number from 1 to 10.'])
      key('Enter')
      // Refused in place: the count unchanged, the box and its words still there.
      expect(useEditor.getState().bestClips.picks, refused).toBe(3)
      expect(box()!.props.value, refused).toBe(refused)
    }
    type('10')
    expect(withAttr('data-best-custom-range')).toHaveLength(0)
    key('Enter')
    expect(useEditor.getState().bestClips.picks).toBe(10)
    expect(useEditor.getState().foldDownOpen).toBe(null)
    expect(textOf(withAttr('data-best-how-many')[0].props.children as ReactNode)).toBe('How many·10')
    // Opened again on a count not listed, Custom is the lit choice and the box shows it.
    useEditor.getState().setFoldDownOpen('best-count')
    expect(custom()!.props['aria-pressed']).toBe(true)
    expect(box()!.props.value).toBe('10')
    // Leaving the box takes a good count too.
    type('7')
    ;(box()!.props.onBlur as () => void)()
    expect(useEditor.getState().bestClips.picks).toBe(7)
    // A listed number pressed: the box goes, the number lit.
    ;(withAttr('data-best-picks').find((h) => h.props['data-best-picks'] === '2')!.props.onClick as (e: unknown) => void)(NO_EVENT)
    useEditor.getState().setFoldDownOpen('best-count')
    expect(box()).toBeUndefined()
    expect(withAttr('data-best-picks').map((h) => h.props['aria-pressed'])).toEqual([false, true, false, false, false])
  })

  it('Escape in the Custom box throws the typed count away: the count and the cards stay, the list folds', async () => {
    onLink(T)
    withResult(await bestClips(T, null, 60_000))
    const before = useEditor.getState().bestClips.last
    expect(before).not.toBeNull()
    useEditor.getState().setFoldDownOpen('best-count')
    ;(withAttr('data-best-picks').find((h) => h.props['data-best-picks'] === 'custom')!.props.onClick as (e: unknown) => void)(NO_EVENT)
    ;(withAttr('data-best-custom')[0].props.onChange as (e: unknown) => void)({ target: { value: '5' } })
    // One render's handlers, fired as the browser fires them: the box's keydown, then the list's (bubbled), whose
    // refocus moves the keyboard to the chip and so blurs the box (its onBlur, same closure) before the list folds.
    const box = withAttr('data-best-custom')[0]
    const root = shown().find((h) => h.props['data-fold-down'] === 'best-count')!
    const escape = { key: 'Escape', stopPropagation: () => undefined, currentTarget: null }
    ;(box.props.onKeyDown as (e: unknown) => void)(escape)
    ;(box.props.onBlur as () => void)()
    ;(root.props.onKeyDown as (e: unknown) => void)(escape)
    // MUTATION (Escape returns without clearing the draft, commit reads the render's draft): picks 5, the cards gone.
    expect(useEditor.getState().bestClips.picks).toBe(3)
    expect(useEditor.getState().bestClips.last).toBe(before)
    expect(useEditor.getState().bestClipsPicksText).toBeNull()
    expect(useEditor.getState().foldDownOpen).toBeNull()
  })

  it('opens the panel on Clips when Analyse is pressed, and still runs the store’s Analyse once', () => {
    onLink(T)
    const analyse = vi.fn(async () => undefined)
    useEditor.setState({ analyseBestClips: analyse })
    for (const from of [null, 'transcript'] as const) {
      useEditor.setState({ foldout: FOLDOUT_START })
      if (from) useEditor.getState().openFoldout(from)
      analyse.mockClear()
      ;(buttonNamed('Analyse')!.props.onClick as () => void)()
      expect(useEditor.getState().foldout, String(from)).toMatchObject({ open: true, tab: 'clips' })
      expect(analyse, String(from)).toHaveBeenCalledTimes(1)
    }
  })

  it('folds the length list for good when Analyse is pressed: it does not unfold again when the run ends', () => {
    onLink(T)
    useEditor.setState({ analyseBestClips: vi.fn(async () => undefined) })
    openLengths()
    expect(withAttr('data-best-length')).toHaveLength(4)
    ;(buttonNamed('Analyse')!.props.onClick as () => void)()
    // The run ends (the stub never set it running): the list stays folded.
    useEditor.setState((s) => ({ bestClips: { ...s.bestClips, running: null } }))
    expect(useEditor.getState().foldDownOpen).toBe(null)
    expect(withAttr('data-best-length')).toHaveLength(0)
    expect(lengthButton().props['aria-expanded']).toBe(false)
    // Another fold-down's open state is not Analyse's to fold.
    useEditor.getState().setFoldDownOpen('another-list')
    ;(buttonNamed('Analyse')!.props.onClick as () => void)()
    expect(useEditor.getState().foldDownOpen).toBe('another-list')
  })

  it('folds EVERY list of the row for good when Analyse is pressed: How many, Duration, Size, Captions and Music each', () => {
    // Written out, not read from BEST_CLIPS_ROW_LISTS: a list dropped from that constant must fail here.
    // Transitions is not here: on a link (this test's source) its chip is greyed and its list never opens; its own
    // Analyse-folds test in the Transitions block below, on your own video, holds 'best-transitions' in that constant.
    const lists: [string, string][] = [
      ['best-count', 'data-best-picks'],
      ['best-length', 'data-best-length'],
      ['best-size', 'data-best-size'],
      ['best-captions', 'data-best-captions'],
      ['best-music', 'data-best-music']
    ]
    onLink(T)
    useEditor.setState({ analyseBestClips: vi.fn(async () => undefined) })
    for (const [id, choice] of lists) {
      useEditor.getState().setFoldDownOpen(id)
      expect(withAttr(choice).length, id).toBeGreaterThan(0)
      ;(buttonNamed('Analyse')!.props.onClick as () => void)()
      useEditor.setState((s) => ({ bestClips: { ...s.bestClips, running: null } }))
      // MUTATION (an id dropped from BEST_CLIPS_ROW_LISTS): that list is still open and its choices drawn.
      expect(useEditor.getState().foldDownOpen, id).toBe(null)
      expect(withAttr(choice), id).toHaveLength(0)
    }
  })

  it('has a Clips toggle that opens and closes the panel on Clips, pressed while it shows, saying how many were found', async () => {
    onLink(T)
    const toggle = (): Host => {
      const found = withAttr('data-best-toggle')
      expect(found).toHaveLength(1)
      return found[0]
    }
    const press = (): void => (toggle().props.onClick as () => void)()
    expect(textOf(toggle().props.children as ReactNode)).toBe(CLIPS_TOGGLE)
    expect(toggle().props['aria-pressed']).toBe(false)
    press()
    expect(useEditor.getState().foldout).toMatchObject({ open: true, tab: 'clips' })
    expect(toggle().props['aria-pressed']).toBe(true)
    press()
    expect(useEditor.getState().foldout.open).toBe(false)
    expect(toggle().props['aria-pressed']).toBe(false)
    // Open on the other tab it is not pressed, and pressing it turns the panel to Clips.
    useEditor.getState().openFoldout('transcript')
    expect(toggle().props['aria-pressed']).toBe(false)
    press()
    expect(useEditor.getState().foldout).toMatchObject({ open: true, tab: 'clips' })
    // The count: the cards found for this link and length, and nothing when there are none.
    expect(withAttr('data-best-count')).toHaveLength(0)
    const result = await bestClips(T, null, 60_000)
    withResult(result)
    expect(withAttr('data-best-count').map((h) => textOf(h.props.children as ReactNode))).toEqual([String(result.cards.length)])
    expect(textOf(toggle().props.children as ReactNode)).toBe(`${CLIPS_TOGGLE}${result.cards.length}`)
    withResult(fakeResult([], 'A plain made-up shortfall.'))
    expect(withAttr('data-best-count')).toHaveLength(0)
    withResult(result)
    useEditor.setState((s) => ({ bestClips: { ...s.bestClips, targetMs: 120_000 } }))
    expect(withAttr('data-best-count')).toHaveLength(0)
  })
})

/*
 * The Captions chip (the clip maker's lane 3, piece 3, design 7 and 8): after
 * Size, before Analyse, always lit; One look, Smart 2, Smart 3 and Custom on
 * a line of its own; Custom's font, size and place under them. Session
 * state: never Analyse's, never the project's.
 */
describe('the Captions chip in Best clips’ row', () => {
  const chip = (): Host => {
    const found = withAttr('data-best-captions-chip')
    expect(found).toHaveLength(1)
    return found[0]
  }
  const choices = (): Host[] => withAttr('data-best-captions')
  const press = (h: Host | undefined, event: unknown = NO_EVENT): void => (h!.props.onClick as (e: unknown) => void)(event)
  const choice = (value: string): Host | undefined => choices().find((h) => h.props['data-best-captions'] === value)

  it('sits after Size and before Analyse, in the row, reading "Captions · One look", lit as a chosen value always is', () => {
    onLink(T)
    expect(textOf(chip().props.children as ReactNode)).toBe('Captions·One look')
    expect(String(chip().props.className)).toContain(LIT)
    expect(chip().props.title).toBe(BEST_CLIPS_CAPTIONS_TITLE)
    const tile = renderToStaticMarkup(createElement(IngestPanel))
    const at = (mark: string): number => tile.indexOf(`${mark}=`)
    expect([...tile.matchAll(/data-best-captions-chip=/g)]).toHaveLength(1)
    // MUTATION (the chip drawn after Analyse): fails the second order check.
    expect(at('data-best-captions-chip')).toBeGreaterThan(at('data-best-size-chip'))
    expect(at('data-best-analyse')).toBeGreaterThan(at('data-best-captions-chip'))
    expect(stillInside(tile, at('data-best-row'), at('data-best-analyse'))).toBe(true)
  })

  it('unfolds One look, Smart 2, Smart 3 and Custom on a line of its own; a choice folds the list and the chip says it; nothing is asked again or undone', async () => {
    onLink(T)
    withResult(await bestClips(T, null, 60_000))
    const result = useEditor.getState().bestClips.last
    const depth = useEditor.getState().past.length
    press(chip())
    expect(useEditor.getState().foldDownOpen).toBe('best-captions')
    expect(choices().map((h) => textOf(h.props.children as ReactNode))).toEqual(['One look', 'Smart 2', 'Smart 3', 'Custom'])
    expect(choices().map((h) => h.props['aria-pressed'])).toEqual([true, false, false, false])
    const group = shown().find((h) => h.props.id === 'fold-down-best-captions')!
    expect(String(group.props.className)).toMatch(/(^|\s)basis-full(\s|$)/)
    expect(String(group.props.className)).toMatch(/(^|\s)order-last(\s|$)/)
    expect(String(group.props.className)).not.toMatch(/absolute|fixed/)
    press(choice('smart2'))
    expect(useEditor.getState().bestClipsCaptions.choice).toBe('smart2')
    expect(useEditor.getState().foldDownOpen).toBeNull()
    expect(textOf(chip().props.children as ReactNode)).toBe('Captions·Smart 2')
    // Not part of what Analyse asks: the cards stay, and nothing went on the history or marked the project changed.
    expect(useEditor.getState().bestClips.last).toBe(result)
    expect(useEditor.getState().past.length).toBe(depth)
    expect(useEditor.getState().dirty).toBe(false)
    expect('looks' in useEditor.getState().project.captions).toBe(false)
  })

  it('stays live while Analyse runs: the chip pressable and its list open (Size’s rule, not How many’s)', () => {
    onLink(T)
    useEditor.getState().setFoldDownOpen('best-captions')
    useEditor.setState((s) => ({ bestClips: { ...s.bestClips, running: { linkKey: LINK_KEY, targetMs: 60_000, picks: 3, transcript: T } } }))
    expect(chip().props.disabled).toBeFalsy()
    // MUTATION (isOpen without the captions list's exception): the list folds while Analyse runs.
    expect(chip().props['aria-expanded']).toBe(true)
    expect(choices()).toHaveLength(4)
    // A choice pressed mid-run leaves the run, its last result, the history and the unsaved mark alone.
    // MUTATION (setBestClipsCaptionChoice also clearing bestClips.running): the run is dropped and this fails.
    const running = useEditor.getState().bestClips.running
    const last = useEditor.getState().bestClips.last
    const depth = useEditor.getState().past.length
    const untouched = (): void => {
      expect(useEditor.getState().bestClips.running).toBe(running)
      expect(useEditor.getState().bestClips.last).toBe(last)
      expect(useEditor.getState().past.length).toBe(depth)
      expect(useEditor.getState().dirty).toBe(false)
    }
    press(choice('smart2'))
    expect(useEditor.getState().bestClipsCaptions.choice).toBe('smart2')
    untouched()
    press(chip())
    press(choice('custom'))
    expect(useEditor.getState().bestClipsCaptions.choice).toBe('custom')
    expect(chip().props['aria-expanded']).toBe(true)
    untouched()
    press(withAttr('data-best-captions-larger')[0])
    expect(useEditor.getState().bestClipsCaptions.custom.fontSize).toBeDefined()
    untouched()
  })

  it('folds from the Font control on Escape, while every other key stays in the select', () => {
    onLink(T)
    useEditor.getState().setBestClipsCaptionChoice('custom')
    useEditor.getState().setFoldDownOpen('best-captions')
    const select = withAttr('data-best-captions-font')[0]
    const keyed = (key: string): { stopped: boolean; event: unknown } => {
      const out = { stopped: false, event: null as unknown }
      out.event = { key, target: select, currentTarget: null, stopPropagation: () => (out.stopped = true) }
      return out
    }
    // MUTATION (the select swallowing Escape too): Escape no longer reaches the list's box.
    const escape = keyed('Escape')
    ;(select.props.onKeyDown as (e: unknown) => void)(escape.event)
    expect(escape.stopped).toBe(false)
    const letter = keyed('a')
    ;(select.props.onKeyDown as (e: unknown) => void)(letter.event)
    expect(letter.stopped).toBe(true)
    // The Escape the select let through is the captions box's: the list folds.
    const box = shown().find((h) => h.props['data-fold-down'] === 'best-captions')!
    ;(box.props.onKeyDown as (e: unknown) => void)(keyed('Escape').event)
    expect(useEditor.getState().foldDownOpen).toBeNull()
  })

  it('names Place’s group by its word, and moves the keyboard off a size button that its press greys', () => {
    onLink(T)
    useEditor.getState().setBestClipsCaptionChoice('custom')
    useEditor.getState().setFoldDownOpen('best-captions')
    // MUTATION (aria-labelledby dropped from the Place group): the group has no name.
    const group = shown().find((h) => h.props.role === 'group' && h.props['aria-labelledby'] === 'best-captions-place')
    expect(group).toBeDefined()
    const named = shown().filter((h) => h.props.id === 'best-captions-place')
    expect(named.map((h) => textOf(h.props.children as ReactNode))).toEqual([CAPTIONS_PLACE])
    // A greyed button drops the keyboard to the page, where Escape folds nothing: landing on an end moves it to the other button.
    // MUTATION (step() never moving the keyboard): neither focus is called.
    const pressFrom = (name: string): string[] => {
      const asked: string[] = []
      const from = { parentElement: { querySelector: (q: string) => ({ focus: () => asked.push(q) }) } }
      press(withAttr(name)[0], { currentTarget: from })
      return asked
    }
    useEditor.getState().setBestClipsCaptionCustom({ fontSize: fontSizeOfPercent(29) })
    expect(pressFrom('data-best-captions-larger')).toEqual(['[data-best-captions-smaller]'])
    expect(useEditor.getState().bestClipsCaptions.custom.fontSize).toBe(fontSizeOfPercent(30))
    useEditor.getState().setBestClipsCaptionCustom({ fontSize: fontSizeOfPercent(3) })
    expect(pressFrom('data-best-captions-smaller')).toEqual(['[data-best-captions-larger]'])
    // Not at an end: the keyboard stays where it is.
    expect(pressFrom('data-best-captions-larger')).toEqual([])
  })

  it('Custom keeps the list open and shows Font, Size and Place as the project’s style has them; only what is changed is kept', () => {
    onLink(T)
    useEditor.getState().setFoldDownOpen('best-captions')
    expect(withAttr('data-best-captions-custom')).toHaveLength(0)
    press(choice('custom'))
    expect(useEditor.getState().foldDownOpen).toBe('best-captions')
    expect(textOf(chip().props.children as ReactNode)).toBe('Captions·Custom')
    expect(withAttr('data-best-captions-custom')).toHaveLength(1)
    // Pop, the empty project's style: Anton, 84 points (8 % of the frame), at the bottom.
    const font = withAttr('data-best-captions-font')[0]
    expect(font.type).toBe('select')
    expect(font.props.value).toBe('Anton')
    expect(font.props.id).toBe('best-captions-font')
    expect(shown().some((h) => h.type === 'label' && h.props.htmlFor === 'best-captions-font' && textOf(h.props.children as ReactNode) === 'Font')).toBe(true)
    const size = (): string => textOf(withAttr('data-best-captions-size')[0].props.children as ReactNode)
    expect(size()).toBe('8%')
    const places = (): Host[] => withAttr('data-best-captions-place')
    expect(places().map((h) => textOf(h.props.children as ReactNode))).toEqual(['Top', 'Middle', 'Bottom'])
    expect(places().map((h) => h.props['aria-pressed'])).toEqual([false, false, true])
    // Nothing changed yet: nothing kept.
    expect(useEditor.getState().bestClipsCaptions.custom).toEqual({})

    press(withAttr('data-best-captions-larger')[0])
    expect(useEditor.getState().bestClipsCaptions.custom).toEqual({ fontSize: fontSizeOfPercent(9) })
    expect(size()).toBe('9%')
    press(places()[0])
    expect(useEditor.getState().bestClipsCaptions.custom).toEqual({ fontSize: fontSizeOfPercent(9), position: 'top' })
    expect(places().map((h) => h.props['aria-pressed'])).toEqual([true, false, false])
    expect(String(places()[0].props.className)).toContain(LIT)
    ;(font.props.onChange as (e: unknown) => void)({ target: { value: 'Montserrat' } })
    expect(useEditor.getState().bestClipsCaptions.custom.fontFamily).toBe('Montserrat')
    expect(withAttr('data-best-captions-font')[0].props.value).toBe('Montserrat')
    // Custom's values belong to Best clips' row only: the project's style is untouched.
    expect(useEditor.getState().project.captions.overrides).toBeUndefined()
  })

  it('Custom put back to what the style shows keeps nothing, so Clip it writes One look’s change', async () => {
    const { choiceEffect } = await import('@shared/bestclips/captionChoice')
    onLink(T)
    useEditor.getState().setFoldDownOpen('best-captions')
    press(choice('custom'))
    const size = (): string => textOf(withAttr('data-best-captions-size')[0].props.children as ReactNode)
    // Pop: 84 points, shown as 8 %. 8 % back as points is 86, so a stored number here would be a change the owner never made.
    expect(size()).toBe('8%')
    press(withAttr('data-best-captions-larger')[0])
    expect(useEditor.getState().bestClipsCaptions.custom.fontSize).toBe(fontSizeOfPercent(9))
    press(withAttr('data-best-captions-smaller')[0])
    expect(size()).toBe('8%')
    expect('fontSize' in useEditor.getState().bestClipsCaptions.custom).toBe(false)
    const font = (): Host => withAttr('data-best-captions-font')[0]
    ;(font().props.onChange as (e: unknown) => void)({ target: { value: 'Montserrat' } })
    expect(useEditor.getState().bestClipsCaptions.custom.fontFamily).toBe('Montserrat')
    ;(font().props.onChange as (e: unknown) => void)({ target: { value: 'Anton' } })
    expect(font().props.value).toBe('Anton')
    expect('fontFamily' in useEditor.getState().bestClipsCaptions.custom).toBe(false)
    expect(useEditor.getState().bestClipsCaptions.custom).toEqual({})
    expect(choiceEffect(useEditor.getState().bestClipsCaptions)).toEqual({ kind: 'one' })
  })

  it('Size steps a whole per cent inside the OUTPUT strip’s 2 to 30, each end greyed', () => {
    onLink(T)
    useEditor.getState().setBestClipsCaptionChoice('custom')
    useEditor.getState().setFoldDownOpen('best-captions')
    useEditor.getState().setBestClipsCaptionCustom({ fontSize: fontSizeOfPercent(30) })
    expect(withAttr('data-best-captions-larger')[0].props.disabled).toBe(true)
    expect(withAttr('data-best-captions-smaller')[0].props.disabled).toBe(false)
    useEditor.getState().setBestClipsCaptionCustom({ fontSize: fontSizeOfPercent(2) })
    expect(withAttr('data-best-captions-smaller')[0].props.disabled).toBe(true)
    press(withAttr('data-best-captions-smaller')[0])
    expect(useEditor.getState().bestClipsCaptions.custom.fontSize).toBe(fontSizeOfPercent(2))
    for (const name of ['data-best-captions-smaller', 'data-best-captions-larger']) {
      const b = withAttr(name)[0]
      expect(b.type, name).toBe('button')
      expect(b.props['aria-label'], name).toBeTruthy()
    }
  })

  it('the font list is the catalog’s families, with the style’s own first when the catalog does not hold it; nothing floats', () => {
    onLink(T)
    useEditor.getState().setBestClipsCaptionChoice('custom')
    useEditor.getState().setFoldDownOpen('best-captions')
    const options = (): string[] => shown().filter((h) => h.type === 'option').map((h) => String(h.props.value))
    expect(options()).toEqual(['Anton'])
    const entry = (family: string) => ({ id: `font-${family}`, kind: 'font', name: family, path: `fonts/${family}.ttf`, meta: { family } })
    const catalogState = (useCatalog as unknown as { getState: () => { catalog: unknown }; setState: (p: unknown) => void })
    const kept = catalogState.getState().catalog
    catalogState.setState({ catalog: { version: 1, entries: [entry('Made Up Sans'), entry('Anton'), entry('Made Up Serif')] } })
    try {
      expect(options()).toEqual(['Anton', 'Made Up Sans', 'Made Up Serif'])
    } finally {
      catalogState.setState({ catalog: kept })
    }
    const custom = withAttr('data-best-captions-custom')[0]
    expect(String(custom.props.className)).toMatch(/(^|\s)flex-wrap(\s|$)/)
    for (const h of shown().filter((x) => x.props['data-best-captions-custom'] !== undefined || x.type === 'select')) expect(String(h.props.className)).not.toMatch(/absolute|fixed/)
  })
})

/*
 * The Music chip (the clip maker's lane 4, piece 1): after Captions, before
 * Analyse; an on / off chip, lit only with a song chosen; Off, Choose a song…
 * and the song on a line of its own; the refusal under them. Session state:
 * never Analyse's, never the project's.
 */
describe('the Music chip in Best clips’ row', () => {
  const SONG = { path: '/music/our first dance at the lake, final mix.mp3', name: 'our first dance at the lake, final mix.mp3', durationMs: 20_000 }
  const chip = (): Host => {
    const found = withAttr('data-best-music-chip')
    expect(found).toHaveLength(1)
    return found[0]
  }
  const choices = (): Host[] => withAttr('data-best-music')
  const press = (h: Host | undefined, event: unknown = NO_EVENT): void => (h!.props.onClick as (e: unknown) => void)(event)
  const choice = (value: string): Host | undefined => choices().find((h) => h.props['data-best-music'] === value)

  it('sits after Captions and before Analyse, reading "Music · Off" UNLIT; with a song chosen, its name cut in the middle, LIT, the whole name in the tooltip', () => {
    onLink(T)
    expect(textOf(chip().props.children as ReactNode)).toBe('Music·Off')
    // MUTATION (rowChip's `on` ignored, every chip LIT): Off reads as chosen.
    expect(String(chip().props.className)).toContain(UNLIT)
    expect(String(chip().props.className)).not.toContain(LIT)
    expect(chip().props.title).toBe(BEST_CLIPS_MUSIC_TITLE)
    const tile = renderToStaticMarkup(createElement(IngestPanel))
    const at = (mark: string): number => tile.indexOf(`${mark}=`)
    expect([...tile.matchAll(/data-best-music-chip=/g)]).toHaveLength(1)
    expect(at('data-best-music-chip')).toBeGreaterThan(at('data-best-captions-chip'))
    expect(at('data-best-analyse')).toBeGreaterThan(at('data-best-music-chip'))
    expect(stillInside(tile, at('data-best-row'), at('data-best-analyse'))).toBe(true)

    useEditor.setState({ bestClipsMusic: { song: SONG, known: SONG } })
    expect(textOf(chip().props.children as ReactNode)).toBe(`Music·${chipName(SONG.name)}`)
    expect(chipName(SONG.name)).not.toBe(SONG.name)
    expect(String(chip().props.className)).toContain(LIT)
    expect(chip().props.title).toBe(`${BEST_CLIPS_MUSIC_TITLE}: ${SONG.name}`)
  })

  it('unfolds Off, Choose a song… and, once one is chosen, the song, on a line of its own; Off and back is one press each; nothing undone or asked again', async () => {
    onLink(T)
    withResult(await bestClips(T, null, 60_000))
    const result = useEditor.getState().bestClips.last
    const depth = useEditor.getState().past.length
    press(chip())
    expect(useEditor.getState().foldDownOpen).toBe('best-music')
    expect(choices().map((h) => textOf(h.props.children as ReactNode))).toEqual(['Off', BEST_CLIPS_CHOOSE_SONG])
    expect(choices().map((h) => h.props['aria-pressed'])).toEqual([true, false])
    const group = shown().find((h) => h.props.id === 'fold-down-best-music')!
    expect(String(group.props.className)).toMatch(/(^|\s)basis-full(\s|$)/)
    expect(String(group.props.className)).toMatch(/(^|\s)order-last(\s|$)/)
    useEditor.setState({ bestClipsMusic: { song: SONG, known: SONG } })
    expect(choices().map((h) => [h.props['data-best-music'], h.props['aria-pressed']])).toEqual([['off', false], ['choose', false], ['song', true]])
    expect(choice('song')!.props.title).toBe(SONG.name)
    press(choice('off'))
    expect(useEditor.getState().bestClipsMusic).toEqual({ song: null, known: SONG })
    expect(useEditor.getState().foldDownOpen).toBeNull()
    press(chip())
    press(choice('song'))
    expect(useEditor.getState().bestClipsMusic.song).toEqual(SONG)
    // Not part of what Analyse asks, never the project's: the cards stay, nothing on the history, not changed.
    expect(useEditor.getState().bestClips.last).toBe(result)
    expect(useEditor.getState().past.length).toBe(depth)
    expect(useEditor.getState().dirty).toBe(false)
  })

  it('Choose a song… asks for the file and keeps the list open; a refused file is said under the list, and folding the list takes the line away', () => {
    onLink(T)
    const asked = vi.fn(async () => undefined)
    useEditor.setState({ chooseBestClipsSong: asked })
    useEditor.getState().setFoldDownOpen('best-music')
    press(choice('choose'))
    expect(asked).toHaveBeenCalledTimes(1)
    expect(useEditor.getState().foldDownOpen).toBe('best-music')
    useEditor.setState({ bestClipsMusicRefused: true })
    const refusal = withAttr('data-best-music-refused')
    expect(refusal.map((h) => textOf(h.props.children as ReactNode))).toEqual([BEST_CLIPS_MUSIC_REFUSED])
    expect(refusal[0].props.role).toBe('alert')
    press(chip())
    expect(useEditor.getState().foldDownOpen).toBeNull()
    expect(useEditor.getState().bestClipsMusicRefused).toBe(false)
  })

  it('stays live while Analyse runs: the chip pressable and its list open', () => {
    onLink(T)
    useEditor.getState().setFoldDownOpen('best-music')
    useEditor.setState((s) => ({ bestClips: { ...s.bestClips, running: { linkKey: LINK_KEY, targetMs: 60_000, picks: 3, transcript: T } } }))
    expect(chip().props.disabled).toBeFalsy()
    // MUTATION (the music list dropped from LIVE_IN_A_RUN): the list folds while Analyse runs.
    expect(chip().props['aria-expanded']).toBe(true)
    expect(choices().length).toBeGreaterThan(0)
  })
})

/*
 * The Transitions chip (the clip maker's lane 4, piece 2): after Music, before
 * Analyse; an on / off chip, lit only while On; live for the owner's own video,
 * greyed for a link, where it reads Off whatever is set, its reason in its
 * tooltip. Session state, read at Clip it: live while Analyse runs.
 */
describe('the Transitions chip in Best clips’ row', () => {
  const FILE = { id: 'own-talk', path: '/media/own talk.mp4', name: 'own talk.mp4', kind: 'video' as const, durationFrames: 9000, width: 1920, height: 1080, fps: 30, hasVideo: true, hasAudio: true, size: 1 }
  const chip = (): Host => {
    const found = withAttr('data-best-transitions-chip')
    expect(found).toHaveLength(1)
    return found[0]
  }
  const choices = (): Host[] => withAttr('data-best-transitions')
  const press = (h: Host | undefined, event: unknown = NO_EVENT): void => (h!.props.onClick as (e: unknown) => void)(event)
  /** The owner's own video as the tile's source, with its words. */
  const onFile = (): void => {
    useEditor.setState((s) => ({
      ingest: { ...s.ingest, url: '' },
      project: { ...s.project, assets: [FILE], transcripts: { [FILE.id]: { ...T, assetId: FILE.id } } },
      tileFile: { assetId: FILE.id, words: null, run: null, anchorRow: null, clipped: false, failed: false }
    }))
  }

  it('for a link: after Music and before Analyse, greyed, reading "Transitions · Off" UNLIT even when On is set, the reason in its tooltip', () => {
    onLink(T)
    useEditor.getState().setBestClipsTransitions(true)
    expect(textOf(chip().props.children as ReactNode)).toBe('Transitions·Off')
    // MUTATION (the chip not greyed for a link): pressable, and its list opens.
    expect(chip().props.disabled).toBe(true)
    expect(String(chip().props.className)).toContain(UNLIT)
    expect(chip().props.title).toBe(BEST_CLIPS_TRANSITIONS_LINK_TITLE)
    useEditor.getState().setFoldDownOpen('best-transitions')
    expect(chip().props['aria-expanded']).toBe(false)
    expect(choices()).toEqual([])
    const tile = renderToStaticMarkup(createElement(IngestPanel))
    const at = (mark: string): number => tile.indexOf(`${mark}=`)
    expect([...tile.matchAll(/data-best-transitions-chip=/g)]).toHaveLength(1)
    expect(at('data-best-transitions-chip')).toBeGreaterThan(at('data-best-music-chip'))
    expect(at('data-best-analyse')).toBeGreaterThan(at('data-best-transitions-chip'))
    expect(stillInside(tile, at('data-best-row'), at('data-best-analyse'))).toBe(true)
  })

  it('for your own video: live, "Transitions · Off" unlit, then On from its list, LIT; Off and On on a line of their own; no undo, not dirty', () => {
    onFile()
    expect(useEditor.getState().bestClipsTransitions).toBe(false)
    expect(chip().props.disabled).toBeFalsy()
    expect(chip().props.title).toBe(BEST_CLIPS_TRANSITIONS_TITLE)
    expect(textOf(chip().props.children as ReactNode)).toBe('Transitions·Off')
    expect(String(chip().props.className)).toContain(UNLIT)
    const depth = useEditor.getState().past.length
    press(chip())
    expect(useEditor.getState().foldDownOpen).toBe('best-transitions')
    expect(choices().map((h) => [textOf(h.props.children as ReactNode), h.props['aria-pressed']])).toEqual([
      [BEST_CLIPS_TRANSITIONS_OFF, true],
      [BEST_CLIPS_TRANSITIONS_ON, false]
    ])
    const group = shown().find((h) => h.props.id === 'fold-down-best-transitions')!
    expect(String(group.props.className)).toMatch(/(^|\s)basis-full(\s|$)/)
    press(choices().find((h) => h.props['data-best-transitions'] === 'on'))
    expect(useEditor.getState().bestClipsTransitions).toBe(true)
    expect(useEditor.getState().foldDownOpen).toBeNull()
    expect(textOf(chip().props.children as ReactNode)).toBe('Transitions·On')
    // MUTATION (the chip drawn always unlit, or always lit): On must read as chosen and Off as not.
    expect(String(chip().props.className)).toContain(LIT)
    expect(chip().props['data-lit']).toBe(true)
    expect(useEditor.getState().past.length).toBe(depth)
    expect(useEditor.getState().dirty).toBe(false)
  })

  it('stays live while Analyse runs, and pressing Analyse folds its list', () => {
    onFile()
    useEditor.setState({ analyseBestClips: vi.fn(async () => undefined) })
    useEditor.getState().setFoldDownOpen('best-transitions')
    expect(choices().length).toBeGreaterThan(0)
    ;(buttonNamed('Analyse')!.props.onClick as () => void)()
    // MUTATION (the list dropped from BEST_CLIPS_ROW_LISTS): it is still open and its choices drawn.
    expect(useEditor.getState().foldDownOpen).toBe(null)
    expect(choices()).toHaveLength(0)
    expect(BEST_CLIPS_ROW_LISTS).toContain('best-transitions')
    useEditor.getState().setFoldDownOpen('best-transitions')
    useEditor.setState((s) => ({ bestClips: { ...s.bestClips, running: { linkKey: 'file:own-talk', targetMs: 60_000, picks: 3, transcript: T } } }))
    expect(chip().props.disabled).toBeFalsy()
    // MUTATION (the list dropped from LIVE_IN_A_RUN): it folds while Analyse runs.
    expect(chip().props['aria-expanded']).toBe(true)
  })
})

describe('the Clips tab with nothing to show', () => {
  const line = (): string[] => inTab('data-best-empty').map((h) => textOf(h.props.children as ReactNode))

  it('says what to press, in one line, for each state before a result', () => {
    expect(line()).toEqual([FOLDOUT_CLIPS_NO_LINK])
    onLink(null, 'failed')
    expect(line()).toEqual([FOLDOUT_CLIPS_NO_WORDS])
    onLink(null, 'none')
    expect(line()).toEqual([BEST_CLIPS_CANNOT_LISTEN])
    onLink(T)
    expect(line()).toEqual([FOLDOUT_CLIPS_EMPTY])
    for (const html of [tabMarkup()]) expect(html).not.toContain('data-best-card')
  })

  it('says nothing of the kind while a run goes on, or once there is a result', async () => {
    onLink(T)
    useEditor.setState((s) => ({ bestClips: { ...s.bestClips, running: { linkKey: LINK_KEY, targetMs: 60_000, picks: 3, transcript: T } } }))
    expect(line()).toEqual([])
    useEditor.setState((s) => ({ bestClips: { ...s.bestClips, running: { linkKey: 'yt-another', targetMs: 60_000, picks: 3, transcript: T } } }))
    expect(line()).toEqual([])
    useEditor.setState((s) => ({ bestClips: { ...s.bestClips, running: null } }))
    withResult(await bestClips(T, null, 60_000))
    expect(line()).toEqual([])
    // Analysed and nothing found: the result's own note, not these lines.
    withResult(fakeResult([], 'A plain made-up shortfall.'))
    expect(line()).toEqual([])
    expect(inTab('data-best-note').map((h) => textOf(h.props.children as ReactNode))).toEqual(['A plain made-up shortfall.'])
  })
})

describe('the cards', () => {
  it('show each card’s title, why, range, words and who picked it, and the no-model note under them', async () => {
    onLink(T)
    const result = await bestClips(T, null, 60_000)
    expect(result.cards).toHaveLength(3)
    withResult(result)
    const cards = inTab('data-best-card')
    expect(cards.map((h) => h.props['data-best-card'])).toEqual(result.cards.map((c) => c.windowId))
    const html = tabMarkup()
    for (const card of result.cards) {
      expect(html).toContain(card.title.replace(/&/g, '&amp;'))
      expect(html).toContain(card.why)
      expect(html).toContain(cardRange(card))
      expect(html).toContain(cardWords(card))
    }
    expect(inTab('data-card-by').map((h) => textOf(h.props.children as ReactNode))).toEqual([SCORED_BY_LABEL.signals, SCORED_BY_LABEL.signals, SCORED_BY_LABEL.signals])
    expect(inTab('data-best-model-note').map((h) => textOf(h.props.children as ReactNode))).toEqual([NO_MODEL_NOTE])
  })

  it('show "Picked by the model" for a model’s card, and the card’s own note', () => {
    onLink(T)
    const card: BestClipCard = { windowId: 'w3', startMs: 61_000, endMs: 121_500, words: 150, title: 'zor plim', why: 'It is clear.', scoredBy: 'model', note: 'A plain made-up note.' }
    withResult(fakeResult([card]))
    expect(inTab('data-card-by').map((h) => textOf(h.props.children as ReactNode))).toEqual([SCORED_BY_LABEL.model])
    expect(inTab('data-card-range').map((h) => textOf(h.props.children as ReactNode))).toEqual(['1:01.0 – 2:01.5'])
    expect(inTab('data-card-note').map((h) => textOf(h.props.children as ReactNode))).toEqual(['A plain made-up note.'])
  })

  it('show the result’s note alone when there are no cards', () => {
    onLink(T)
    withResult(fakeResult([], 'A plain made-up shortfall.'))
    expect(inTab('data-best-card')).toHaveLength(0)
    expect(inTab('data-best-cards')).toHaveLength(0)
    expect(inTab('data-best-note').map((h) => textOf(h.props.children as ReactNode))).toEqual(['A plain made-up shortfall.'])
  })

  it('are not shown for another length than the one picked', async () => {
    onLink(T)
    withResult(await bestClips(T, null, 60_000))
    expect(inTab('data-best-card')).toHaveLength(3)
    useEditor.setState((s) => ({ bestClips: { ...s.bestClips, targetMs: 120_000 } }))
    expect(inTab('data-best-card')).toHaveLength(0)
  })

  it('never show a result’s problems or askNotes, whatever they hold', () => {
    onLink(T)
    const card: BestClipCard = { windowId: 'w1', startMs: 0, endMs: 60_000, words: 140, title: 'zor', why: 'It is.', scoredBy: 'model' }
    withResult({
      ...fakeResult([card]),
      problems: [{ path: '$.picks[0]', message: 'PROBLEM-SENTINEL http://10.0.0.1:1234 sk-sentinel' }],
      askNotes: ['ASKNOTE-SENTINEL the first answer was not JSON']
    })
    const html = tabMarkup()
    expect(html).toContain('zor')
    expect(html).not.toContain('PROBLEM-SENTINEL')
    expect(html).not.toContain('ASKNOTE-SENTINEL')
    expect(html).not.toContain('sk-sentinel')
  })

  it('wrap a title in any script whole: never cut, clamped or truncated', () => {
    onLink(T)
    // 60 made-up graphemes (Georgian Mkhedruli code points, written lower-case here), and a run with combining marks.
    const caseless = Array.from({ length: 60 }, (_, i) => String.fromCharCode(0x10d0 + ((i * 7) % 33))).join('')
    const marked = Array.from({ length: 20 }, (_, i) => String.fromCharCode(0x61 + (i % 26)) + '\u0301').join('')
    const title = `${caseless} ${marked}`
    // A why of 120 caseless graphemes with no space: it wraps too, in the grid a why that did not would run past its card.
    const why = Array.from({ length: 120 }, (_, i) => String.fromCharCode(0x10d0 + ((i * 5) % 33))).join('')
    const card: BestClipCard = { windowId: 'w2', startMs: 0, endMs: 60_000, words: 140, title, why, scoredBy: 'model' }
    withResult(fakeResult([card]))
    const whyHost = inTab('data-card-why')[0]
    expect(textOf(whyHost.props.children as ReactNode)).toBe(why)
    const whyCls = String(whyHost.props.className)
    expect(whyCls).toContain('[overflow-wrap:anywhere]')
    expect(whyCls).toContain('whitespace-normal')
    expect(whyCls).not.toMatch(/truncate|line-clamp|text-ellipsis|whitespace-nowrap|overflow-hidden/)
    const titleHost = inTab('data-card-title')[0]
    expect(textOf(titleHost.props.children as ReactNode)).toBe(title)
    const cls = String(titleHost.props.className)
    expect(cls).toContain('[overflow-wrap:anywhere]')
    expect(cls).toContain('whitespace-normal')
    expect(cls).not.toMatch(/truncate|line-clamp|text-ellipsis|whitespace-nowrap|overflow-hidden/)
    expect(tabMarkup()).toContain(title)
  })

  it('sit one to a row in a narrow panel and more in a wide one: a grid that fills, each card at least 15rem or the panel’s width', async () => {
    onLink(T)
    withResult(await bestClips(T, null, 60_000))
    const list = inTab('data-best-cards')
    expect(list).toHaveLength(1)
    const cls = String(list[0].props.className).split(/\s+/)
    expect(cls).toContain('grid')
    expect(cls).toContain('[grid-template-columns:repeat(auto-fill,minmax(min(15rem,100%),1fr))]')
    // A card's text column may shrink and wrap, never run out of the card.
    // The text column is the card's second child, and it carries min-w-0: a flex item's floor is otherwise its longest word.
    const cards = tab().filter((h) => h.props['data-best-card'] !== undefined)
    expect(cards).toHaveLength(3)
    for (const card of cards) {
      expect(String(card.props.className).split(/\s+/)).toContain('flex')
      const kids = (Array.isArray(card.props.children) ? card.props.children : [card.props.children]).filter((k: unknown) => isValidElement(k)) as { props: { className?: string } }[]
      expect(kids).toHaveLength(2)
      expect(String(kids[1].props.className).split(/\s+/)).toContain('min-w-0')
    }
  })
})

/** A result with these cards, as `bestClips` shapes it. */
function fakeResult(cards: BestClipCard[], note: string | null = null): BestClipsResult {
  return {
    targetMs: 60_000,
    cards,
    note,
    modelNote: null,
    model: null,
    askNotes: [],
    problems: [],
    fallback: null,
    candidates: { targetMs: 60_000, windows: [], candidates: [], note }
  }
}

describe('Clip it on a card (§7.5 steps 0 to 5)', () => {
  const A: BestClipCard = { windowId: 'w1', startMs: 0, endMs: 60_000, words: 150, title: 'zor plim', why: 'It is clear.', scoredBy: 'signals' }
  const B: BestClipCard = { ...A, windowId: 'w5', startMs: 70_000, endMs: 131_000 }
  const C: BestClipCard = { ...A, windowId: 'w9', startMs: 140_000, endMs: 199_000 }
  const footOf = (windowId: string): Host[] => {
    const all = tab()
    const at = all.findIndex((h) => h.props['data-best-clip-it'] === windowId)
    expect(at, windowId).toBeGreaterThan(-1)
    return hosts(all[at].props.children as ReactNode)
  }
  const buttonsIn = (list: Host[]): string[] => list.filter((h) => h.type === 'button').map((h) => textOf(h.props.children as ReactNode).trim())
  const textsIn = (list: Host[]): string[] => list.filter((h) => typeof h.props.children === 'string').map((h) => h.props.children as string)

  beforeEach(() => {
    onLink(T)
    withResult(fakeResult([A, B, C]))
  })

  it('puts Clip it at the foot of every card, and Size in the URL tile, 9:16 by default', () => {
    for (const card of [A, B, C]) expect(buttonsIn(footOf(card.windowId)), card.windowId).toEqual([CLIP_IT_CARD])
    // The size is the tile's, never the tab's.
    expect(inTab('data-best-size-chip')).toHaveLength(0)
    expect(inTab('data-best-size')).toHaveLength(0)
    expect(useEditor.getState().bestClipsSize).toBe('9:16')
    expect(withAttr('data-best-size-chip')).toHaveLength(1)
  })

  it('asks on the card pressed, in these words, saying what each answer does; the other cards wait', () => {
    useEditor.setState((s) => ({
      dirty: true,
      bestClipsQuestion: { key: cardKey(LINK_KEY, B), card: B, linkKey: LINK_KEY, transcript: T },
      project: { ...s.project, settings: { ...s.project.settings, width: 1920, height: 1080 } }
    }))
    const foot = footOf(B.windowId)
    expect(buttonsIn(foot)).toEqual([`${startNewProject('9:16')}${startNewSaves('9:16')}`, `${ADD_TO_PROJECT}${ADD_KEEPS_SHAPE}`, NOT_NOW])
    expect(textsIn(foot)).toEqual(expect.arrayContaining([QUESTION_HEAD, startNewProject('9:16'), startNewSaves('9:16'), ADD_TO_PROJECT, ADD_KEEPS_SHAPE, NOT_NOW]))
    expect(startNewProject('9:16')).toBe('Start a new 9:16 project for this clip')
    expect(foot.filter((h) => h.props['data-best-choice'] !== undefined).map((h) => h.props['data-best-choice'])).toEqual(['new', 'add', 'cancel'])
    for (const other of [A, C]) {
      const clipIt = footOf(other.windowId).find((h) => h.type === 'button')
      expect(clipIt?.props.disabled, other.windowId).toBe(true)
    }
  })

  it('greys every card’s Clip it while a download is being asked for', () => {
    for (const card of [A, B, C]) expect(footOf(card.windowId).find((h) => h.type === 'button')?.props.disabled, card.windowId).toBe(false)
    useEditor.setState((s) => ({ ingest: { ...s.ingest, busy: true } }))
    for (const card of [A, B, C]) {
      const clipIt = footOf(card.windowId).filter((h) => h.type === 'button')
      expect(buttonsIn(clipIt), card.windowId).toEqual([CLIP_IT_CARD])
      expect(clipIt[0].props.disabled, card.windowId).toBe(true)
    }
  })

  it('a question asked over OTHER words (the link’s words replaced since) is drawn on no card and greys no Clip it; over these words it is shown and greys the rest', () => {
    // Asked over a transcript no longer on screen, on card A's own stretch (the worst case: the same key).
    const old = madeUpTalk(60, 51)
    useEditor.setState({ bestClipsQuestion: { key: cardKey(LINK_KEY, A), card: A, linkKey: LINK_KEY, transcript: old } })
    expect(inTab('data-best-question')).toEqual([])
    for (const card of [A, B, C]) {
      const clipIt = footOf(card.windowId).filter((h) => h.type === 'button')
      expect(buttonsIn(clipIt), card.windowId).toEqual([CLIP_IT_CARD])
      // MUTATION (blocked: question !== null): every Clip it greyed with nothing to answer.
      expect(clipIt[0].props.disabled, card.windowId).toBe(false)
    }
    // The same question over the words on screen: shown on A, and B and C wait for it.
    useEditor.setState({ bestClipsQuestion: { key: cardKey(LINK_KEY, A), card: A, linkKey: LINK_KEY, transcript: T } })
    expect(inTab('data-best-question')).toHaveLength(1)
    for (const card of [B, C]) expect(footOf(card.windowId).find((h) => h.type === 'button')?.props.disabled, card.windowId).toBe(true)
  })

  it('says a saved project stays as it is, and that Add follows faces on a canvas narrower than a landscape video (9:16 or 1:1)', () => {
    for (const canvas of [{ width: 1080, height: 1920 }, { width: 1080, height: 1080 }]) {
      useEditor.setState((s) => ({
        dirty: false,
        projectPath: '/projects/a.forge',
        bestClipsQuestion: { key: cardKey(LINK_KEY, A), card: A, linkKey: LINK_KEY, transcript: T },
        project: { ...s.project, settings: { ...s.project.settings, ...canvas } }
      }))
      expect(textsIn(footOf(A.windowId)), JSON.stringify(canvas)).toEqual(expect.arrayContaining([startNewSaved('9:16'), ADD_FOLLOWS]))
      expect(textsIn(footOf(A.windowId)), JSON.stringify(canvas)).not.toContain(startNewSaves('9:16'))
      expect(textsIn(footOf(A.windowId)), JSON.stringify(canvas)).not.toContain(ADD_KEEPS_SHAPE)
    }
  })

  it('names the Size chosen in the question’s words: 1:1 chosen, "Start a new 1:1 project", and no 9:16 anywhere on the card', () => {
    useEditor.setState((s) => ({
      dirty: true,
      bestClipsSize: '1:1',
      bestClipsQuestion: { key: cardKey(LINK_KEY, A), card: A, linkKey: LINK_KEY, transcript: T },
      project: { ...s.project, settings: { ...s.project.settings, width: 1920, height: 1080 } }
    }))
    // MUTATION (Question given startNewProject('9:16') whatever the size): fails this arrayContaining.
    expect(textsIn(footOf(A.windowId))).toEqual(expect.arrayContaining(['Start a new 1:1 project for this clip', startNewSaves('1:1'), ADD_KEEPS_SHAPE]))
    expect(textsIn(footOf(A.windowId)).join(' ')).not.toContain('9:16')
  })

  it('says a project never saved to a file of its own (recovered from autosave, clean) is saved first', () => {
    useEditor.setState({ dirty: false, projectPath: null, bestClipsQuestion: { key: cardKey(LINK_KEY, A), card: A, linkKey: LINK_KEY, transcript: T } })
    expect(textsIn(footOf(A.windowId))).toContain(startNewSaves('9:16'))
    expect(textsIn(footOf(A.windowId))).not.toContain(startNewSaved('9:16'))
  })

  it('greys Start new, saying why, while another card’s clip is still downloading into this project', () => {
    const going = newCardRecord(cardKey(LINK_KEY, C), LINK_KEY, C, { reframe: true, shape: 'set', projectId: useEditor.getState().project.id ?? null })
    useEditor.setState({ bestClipsClipped: { [going.key]: going }, bestClipsQuestion: { key: cardKey(LINK_KEY, A), card: A, linkKey: LINK_KEY, transcript: T } })
    const foot = footOf(A.windowId)
    expect(textsIn(foot)).toContain(START_NEW_WAITS)
    expect(foot.find((h) => h.props['data-best-choice'] === 'new')?.props.disabled).toBe(true)
    expect(foot.find((h) => h.props['data-best-choice'] === 'add')?.props.disabled).toBe(false)
  })

  it('a clipped card whose clip is no longer on this timeline (undone) hides what no longer holds and offers Clip it again', () => {
    let record = newCardRecord(cardKey(LINK_KEY, A), LINK_KEY, A, { reframe: true, shape: 'set' })
    record = { ...record, clipId: 'c-gone', steps: record.steps.map((st) => (st.name === 'download' ? { ...st, state: 'done', text: STEP_TEXT.landed } : st)) }
    useEditor.setState({ bestClipsClipped: { [record.key]: record } })
    const foot = footOf(A.windowId)
    expect(buttonsIn(foot)).toEqual([CLIP_IT_CARD])
    expect(textsIn(foot)).not.toContain(STEP_TEXT.landed)
  })

  it('lists what ran and what was skipped on a clipped card, in order, with no Clip it; the others keep theirs', () => {
    let record = newCardRecord(cardKey(LINK_KEY, A), LINK_KEY, A, { reframe: true, shape: 'set' })
    record = { ...record, clipId: 'c1', steps: record.steps.map((st) => (st.name === 'download' ? { ...st, state: 'done', text: STEP_TEXT.landed } : st.name === 'reframe' ? { ...st, state: 'skipped', text: STEP_TEXT.reframeNoHelper } : st)) }
    // The clip it landed is on this timeline (only its id is read here).
    useEditor.setState((s) => ({ bestClipsClipped: { [record.key]: record }, project: { ...s.project, clips: [{ ...(s.project.clips[0] ?? {}), id: 'c1' } as (typeof s.project.clips)[number]] } }))
    const foot = footOf(A.windowId)
    expect(buttonsIn(foot)).toEqual([])
    const steps = foot.filter((h) => h.props['data-card-step'] !== undefined)
    // Every step of the record, in the record's order: the drawn list is the record's, so a later lane's step joins it
    // without this changing. The steps known today, with what this record says of each, are its first ones.
    const drawn = steps.map((h) => [h.props['data-card-step'], h.props['data-step-state']])
    expect(drawn).toEqual(record.steps.map((st) => [st.name, st.state]))
    expect(drawn.slice(0, 6)).toEqual([
      ['download', 'done'],
      ['shape', 'done'],
      ['reframe', 'skipped'],
      ['captions', 'waiting'],
      ['graphics', 'waiting'],
      ['music', 'waiting']
    ])
    expect(textsIn(foot)).toEqual(expect.arrayContaining([STEP_LABEL.download, STEP_TEXT.landed, STEP_LABEL.reframe, STEP_TEXT.reframeNoHelper, shapeLine('set', '9:16')]))
    for (const other of [B, C]) expect(buttonsIn(footOf(other.windowId)), other.windowId).toEqual([CLIP_IT_CARD])
  })

  it('offers Clip it again under a download that did not land', () => {
    const record = notLanded(newCardRecord(cardKey(LINK_KEY, C), LINK_KEY, C, { reframe: true, shape: 'set' }), STEP_TEXT.downloadFailed)
    useEditor.setState({ bestClipsClipped: { [record.key]: record } })
    const foot = footOf(C.windowId)
    expect(buttonsIn(foot)).toEqual([CLIP_IT_CARD])
    expect(textsIn(foot)).toContain(STEP_TEXT.downloadFailed)
  })
})

describe('the source', () => {
  /*
   * The component reads a result's cards, note and modelNote, and nothing
   * else of it: a read of `problems`, `askNotes` or `fallback` anywhere in it
   * — a property, an element access with a string, or a destructured name —
   * fails here. Parsed, so the head comment's mention of them is not a read.
   */
  const file = resolve(__dirname, '../../src/renderer/src/components/tools/BestClips.tsx')
  const text = readFileSync(file, 'utf8')

  function reads(source: string): string[] {
    const sf = ts.createSourceFile('BestClips.tsx', source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX)
    const out: string[] = []
    const visit = (node: ts.Node): void => {
      if (ts.isPropertyAccessExpression(node)) out.push(node.name.text)
      else if (ts.isElementAccessExpression(node) && ts.isStringLiteralLike(node.argumentExpression)) out.push(node.argumentExpression.text)
      else if (ts.isBindingElement(node)) out.push((node.propertyName ?? node.name).getText(sf))
      ts.forEachChild(node, visit)
    }
    visit(sf)
    return out
  }

  it('reads cards, note and modelNote of a result, and never problems, askNotes or fallback', () => {
    const names = reads(text)
    expect(names).toContain('cards')
    expect(names).toContain('modelNote')
    for (const banned of ['problems', 'askNotes', 'fallback']) expect(names, banned).not.toContain(banned)
  })

  it('catches such a read, written any of three ways', () => {
    expect(reads('const a = result.problems')).toContain('problems')
    expect(reads("const a = result['askNotes']")).toContain('askNotes')
    expect(reads('const { fallback } = result')).toContain('fallback')
  })
})

/*
 * Analyse's Stop (fine-tuning Round 6, item 10): an X on the Clips tab's
 * running line, for a run here and for one elsewhere, its title and label
 * saying what it does; pressed, the store's stopBestClips. None without a run.
 */
describe('the running line’s Stop', () => {
  const stops = (): Host[] => inTab('data-best-stop')

  it('is beside the running line here and elsewhere, titled and labelled "Stop waiting for the model", and stops the wait', () => {
    onLink(T)
    let stopped = 0
    useEditor.setState({ stopBestClips: () => void stopped++ })
    for (const linkKey of [LINK_KEY, 'yt-another']) {
      useEditor.setState((s) => ({ bestClips: { ...s.bestClips, running: { linkKey, targetMs: 60_000, picks: 3, transcript: T } } }))
      const found = stops()
      // MUTATION (the X drawn for a run here only): the elsewhere pass fails here.
      expect(found, linkKey).toHaveLength(1)
      expect(found[0].props.title).toBe(STOP_WAITING)
      expect(found[0].props['aria-label']).toBe(STOP_WAITING)
      ;(found[0].props.onClick as () => void)()
    }
    expect(stopped).toBe(2)
    expect(STOP_WAITING).toBe('Stop waiting for the model')
  })

  it('is not drawn while nothing runs', () => {
    onLink(T)
    useEditor.setState((s) => ({ bestClips: { ...s.bestClips, running: null } }))
    expect(stops()).toHaveLength(0)
    expect(tabMarkup()).not.toContain(STOP_WAITING)
  })
})
