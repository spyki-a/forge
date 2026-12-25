import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createElement, isValidElement, type ReactNode } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { clipSourceWindow, clipToRange, clipWords, cutFrames, DETACHED_NOTE, HOLD_NOTE, SPLIT_NOTE } from '@shared/edit/clipIt'
import { emptyProject, timelineFrameAt, type Clip, type MediaAsset, type Project } from '@shared/timeline'
import { PAUSE_BOUNDARY_MS, segmentIntoSentences, withWordText, type Transcript, type Word } from '@shared/transcript'
import { rowsOf, runFromRows } from '@shared/ingest/wordRun'
import { formatMark } from '@shared/ingest/section'
import { NEEDS_SPEECH_MODEL, speechModelLabel, speechModelPin, type SpeechModelName, type SpeechModelStatus } from '@shared/asr/speechModel'
import { SIDECAR_METHODS, type HelloResult } from '@shared/sidecar/protocol'
import type { SidecarStatus } from '@shared/sidecar/status'

/*
 * The Transcript tile's half of §3b.6 (docs/CLIPS.md §3b.8), rendered and
 * pressed: a selected timeline clip with a transcript shows the rows of the
 * words it PLAYS — TranscriptRows, the URL tile's own — each row's time where
 * it is on the timeline through the clip's speed; a click and a shift-click
 * pick a run and move the playhead to where the cut would open; **Cut to these
 * words** trims the clip to `clipToRange`'s in-point and length in ONE undo
 * step. No transcript, no rows; a hold says so in their place.
 *
 * As tests/renderer/ingestPanel.test.tsx does: static markup for what is on
 * screen, and — for the presses — the rows' half called as a function, the
 * store mocked to a plain selector over the REAL store's state, so every press
 * runs the real action. Every transcript is made up — NATO letters.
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
const { TranscriptPanel, TranscriptTile, TranscriptBody, ClipWords, EditClipWords, Vocabulary, CUT_TITLE, CLIP_ROWS_HINT, NO_WORDS_TEXT, NO_SOUND_TEXT, UNDER_GRAPHIC_NOTE, TILE_NO_TRANSCRIPT } = await import(
  '../../src/renderer/src/components/TranscriptPanel'
)
const { rowStamp } = await import('../../src/renderer/src/components/tools/TranscriptRows')
const { TRANSCRIBE_NEEDS_HELPER } = await import('../../src/renderer/src/components/MediaPool')
const { POINTER_TITLE } = await import('../../src/renderer/src/components/SettingsPanel')

const FPS = 30

/* ------------------------------------------------------------ fixtures */

const NAMES = ['alpha', 'bravo', 'charlie', 'delta']

/**
 * Rows of four words, 400 ms apart and 300 ms long, a full stop ending each,
 * at 16, 20, 24 and 28 s — and one word either side of what the clip plays
 * (5 s and 80 s), which are not its words.
 */
function talk(): Transcript {
  const spec: [string, number, number][] = [['zulu.', 5000, 5300]]
  for (const [r, at] of [16_000, 20_000, 24_000, 28_000].entries()) {
    NAMES.forEach((name, k) => spec.push([k === 3 ? `${name}${r}.` : name, at + k * 400, at + k * 400 + 300]))
  }
  spec.push(['yankee.', 80_000, 80_300])
  const words: Word[] = spec.map(([text, start, end], i) => ({ index: i, text, startMs: start, endMs: end, confidence: 0.9 }))
  return { assetId: 'talk', language: 'en', model: 'test', durationMs: 80_300, words, segments: segmentIntoSentences(words, PAUSE_BOUNDARY_MS) }
}

const TALK = talk()

const ASSET: MediaAsset = {
  id: 'talk',
  path: '/media/talk.mp4',
  name: 'talk',
  kind: 'video',
  durationFrames: 120 * FPS,
  width: 1920,
  height: 1080,
  fps: FPS,
  hasVideo: true,
  hasAudio: true,
  size: 1
}

/** The talk at 4 s on the timeline, at 2× from 15 s of source: it plays 15 s to 75 s. */
function clip(patch: Partial<Clip> = {}): Clip {
  return {
    id: 'c',
    assetId: 'talk',
    trackId: 'v1',
    start: 120,
    duration: 900,
    inPoint: 450,
    speed: 2,
    volume: 1,
    transform: { x: 0, y: 0, scale: 1, rotation: 0, opacity: 1 },
    color: { brightness: 0, contrast: 1, saturation: 1 },
    ...patch
  }
}

function load(patch: Partial<Clip> = {}, transcript: Transcript | null = TALK): void {
  const base = emptyProject()
  const project: Project = {
    ...base,
    settings: { ...base.settings, fps: FPS },
    assets: [ASSET],
    clips: [clip(patch)],
    transcripts: transcript ? { talk: transcript } : {}
  }
  useEditor.setState({ project, selectedClipIds: ['c'], selectedClipId: 'c', playhead: 0 })
}

beforeEach(() => {
  useEditor.setState(useEditor.getInitialState())
})
// A window stubbed by one case must not leak into the next.
afterEach(() => {
  vi.unstubAllGlobals()
})

const state = () => useEditor.getState()
const theClip = (): Clip => state().project.clips.find((c) => c.id === 'c')!
/** The words the selected clip plays, as the tile computes them. */
const played = (): Transcript => clipWords(TALK, clipSourceWindow(theClip(), FPS))!.transcript

/* ----------------------------------------------------------- the walk */

interface Host {
  type: string
  props: Record<string, unknown>
}

/**
 * Components left as they are, as a host named for them: they hold state of
 * their own (an open word's draft), which a call outside React cannot have,
 * and what a test needs of them is the props they were given.
 */
const LEAVES = new Set(['EditableWord'])

/** Every host element a tree comes to, its handlers included; components and memo rows called as React would. */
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
    if (LEAVES.has((type as { name: string }).name)) {
      out.push({ type: (type as { name: string }).name, props })
      return out
    }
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

/** The rows' half, as the panel draws it for the selected clip. */
const rowsHosts = (): Host[] => hosts(createElement(ClipWords, { clip: theClip(), words: played() }))
const cutButton = (): Host | undefined =>
  rowsHosts().find((h) => h.type === 'button' && textOf(h.props.children as ReactNode).trim() === 'Cut to these words')
const panel = (): string => renderToStaticMarkup(createElement(TranscriptPanel))
/** What is between the header and Listen for with Edit pressed: the words offered to correct. */
const editing = (): Word[] =>
  hosts(createElement(TranscriptBody, { clip: theClip(), transcript: state().project.transcripts.talk ?? null, editing: true }))
    .filter((h) => h.type === 'EditableWord')
    .map((h) => h.props.word as Word)
const EDIT_TITLE = 'Correct a misheard word: click it, type, Enter'

function under(attrs: Record<string, string>): { closest: (selector: string) => { getAttribute: (name: string) => string } | null } {
  return {
    closest: (selector) => {
      const name = selector.slice(1, -1)
      return name in attrs ? { getAttribute: () => attrs[name] } : null
    }
  }
}

function pressRow(row: number, shiftKey = false): void {
  const box = rowsHosts().find((h) => h.props['data-transcript-rows'] !== undefined)
  if (!box) throw new Error('no rows on screen')
  ;(box.props.onClick as (e: unknown) => void)({ target: under({ 'data-row-time': String(row) }), shiftKey })
}

/* -------------------------------------------------------------- tests */

/*
 * A graphic selected: the words are the footage clip's under it
 * (shared/wordsClip.ts; the user's "yes please" of 2026-11-27). Until then the
 * panel turned to "No transcript yet" the moment a graphic Find graphics had
 * just placed was selected to change it, and its rows, Graphics and the list
 * of what was found went away.
 */
describe('a selected graphic shows the words of the clip under it', () => {
  const graphic = (start: number): Clip =>
    clip({
      id: 'g',
      assetId: '',
      trackId: 'v2',
      start,
      duration: 90,
      inPoint: 0,
      speed: 1,
      graphic: { data: { template: 'lower-third', name: 'A Speaker', role: '' }, seconds: 3, beats: [0.5], place: { auto: true, third: 'bottom' }, seed: 1, version: 1 }
    })
  /** The talk on v1 (frames 120 to 1020) and a graphic on v2 starting at `start`, the graphic selected. */
  function loadWithGraphic(start: number, transcript: Transcript | null = TALK): void {
    load({}, transcript)
    useEditor.setState((s) => ({ project: { ...s.project, clips: [...s.project.clips, graphic(start)] }, selectedClipIds: ['g'], selectedClipId: 'g' }))
  }
  const tileLine = (): string => {
    const line = hosts(createElement(TranscriptTile)).find((h) => h.props['data-transcript-tile-line'] !== undefined)!
    return textOf(line.props.children as ReactNode)
  }

  it('the rows, Edit, Graphics and Listen for are the footage clip’s, with one line saying whose words these are', () => {
    loadWithGraphic(300)
    const html = panel()
    // The same rows the footage clip shows when it is the one selected.
    load()
    const own = panel()
    expect([...html.matchAll(/data-row-time=/g)].length).toBeGreaterThan(0)
    expect([...html.matchAll(/data-row-time=/g)]).toHaveLength([...own.matchAll(/data-row-time=/g)].length)
    expect(html).toContain('alpha')
    expect(html).toContain(EDIT_TITLE)
    expect(html).toContain('>Find graphics in this clip<')
    expect(html).not.toContain('No transcript yet')
    expect([...html.matchAll(/data-words-under-graphic=""/g)]).toHaveLength(1)
    expect(html).toContain(UNDER_GRAPHIC_NOTE)
    // The footage clip itself selected: its own words, and no such line.
    expect(own).not.toContain('data-words-under-graphic')
    expect(own).not.toContain(UNDER_GRAPHIC_NOTE)
  })

  it('the tile’s toggle is lit while the panel shows these words, and not while it does not', async () => {
    const { LIT, UNLIT } = await import('../../src/renderer/src/components/ui/lit')
    const toggle = (): string => String(hosts(createElement(TranscriptTile)).find((h) => h.props['data-clip-transcript-toggle'] !== undefined)!.props.className)
    const has = (cls: string, all: string): boolean => all.split(' ').every((c) => cls.split(' ').includes(c))
    loadWithGraphic(300)
    state().closeFoldout()
    expect(has(toggle(), UNLIT)).toBe(true)
    expect(has(toggle(), LIT)).toBe(false)
    state().openFoldout('transcript', 'clip')
    expect(has(toggle(), LIT)).toBe(true)
    state().openFoldout('clips')
    expect(has(toggle(), LIT)).toBe(false)
  })

  it('the tile’s line counts the footage clip’s transcript', () => {
    loadWithGraphic(300)
    expect(tileLine()).toBe(`${TALK.language} · ${TALK.words.length} words`)
    // Footage with no transcript under the graphic: the tile says that clip has none.
    loadWithGraphic(300, null)
    expect(tileLine()).toBe(TILE_NO_TRANSCRIPT)
  })

  it('a graphic past the end of every footage clip is read as itself, as before: no words, and no line', () => {
    loadWithGraphic(5000)
    const html = panel()
    expect(html).toContain('No transcript yet')
    expect(html).not.toContain('data-words-under-graphic')
    expect([...html.matchAll(/data-row-time=/g)]).toHaveLength(0)
  })
})

describe('the rows of a selected clip', () => {
  it('are the words the clip plays — not the ones before or after it — each row’s time where it is on the timeline', () => {
    load()
    const html = panel()
    expect(html).toContain('data-transcript-rows')
    const rows = rowsHosts().filter((h) => h.props['data-row'] !== undefined)
    expect(rows).toHaveLength(4)
    expect(rows).toHaveLength(rowsOf(played()).length)
    expect(html).toContain('charlie')
    expect(html).not.toContain('zulu')
    expect(html).not.toContain('yankee')
    // At 2× from 15 s, starting at 4 s: the row at 20 s of source is 4 + 5 / 2 = 6.5 s in.
    const times = rowsHosts().filter((h) => h.props['data-row-time'] !== undefined).map((h) => textOf(h.props.children as ReactNode))
    expect(times).toEqual(['0:04', '0:06', '0:08', '0:10'])
    expect(times[1]).toBe(rowStamp(((timelineFrameAt(theClip(), 20_000, FPS) ?? -1) / FPS) * 1000))
    // With nothing picked: the hint, and the cut greyed.
    expect(html).toContain(CLIP_ROWS_HINT)
    expect(cutButton()?.props.disabled).toBe(true)
    expect(cutButton()?.props.title).toBe(CUT_TITLE)
  })

  it('tint the row under the playhead, read through the clip’s speed', () => {
    load()
    // 8 s on the timeline is 4 s into the clip: at 2× from 15 s, source 23 s — no row (one ends at 21.5 s, the next starts at 24 s).
    useEditor.setState({ playhead: 8 * FPS })
    expect(rowsHosts().filter((h) => h.props['data-active'] !== undefined)).toHaveLength(0)
    // 6.6 s is 2.6 s in: source 20.2 s, inside the second row (20 s to 21.5 s). Read at 1× it would be 17.6 s — no row.
    useEditor.setState({ playhead: Math.round(6.6 * FPS) })
    const active = rowsHosts().filter((h) => h.props['data-active'] !== undefined)
    expect(active.map((h) => h.props['data-row'])).toEqual([1])
    // Off the clip, none.
    useEditor.setState({ playhead: 0 })
    expect(rowsHosts().filter((h) => h.props['data-active'] !== undefined)).toHaveLength(0)
  })

  it('are not there without a transcript, or a selected clip — the panel says what to do', () => {
    load({}, null)
    let html = panel()
    expect(html).not.toContain('data-transcript-rows')
    expect(html).not.toContain('Cut to these words')
    expect(html).toContain('No transcript yet')
    useEditor.setState({ selectedClipIds: [], selectedClipId: null })
    html = panel()
    expect(html).not.toContain('data-transcript-rows')
    expect(html).toContain('Select a clip to see its transcript')
  })

  it('give way to a note on a hold: one frame for its whole length, no words to cut to — and Edit still corrects', () => {
    load({ hold: true, duration: 60, speed: undefined })
    const html = panel()
    expect(html).toContain(HOLD_NOTE)
    expect(html).not.toContain('data-transcript-rows')
    expect(html).not.toContain('Cut to these words')
    // A note, not a block: the rest of the tile is there — Listen for, and Edit, which on a hold lists the whole transcript as it always did.
    expect(html).toContain('Listen for')
    expect(html).toContain(EDIT_TITLE)
    expect(editing().map((w) => w.startMs)).toEqual(TALK.words.map((w) => w.startMs))
  })

  it('of a split sound’s Vocals stay, to read and to jump by, with a note where the cut would be: the voice alone would leave its music', () => {
    load({ trackId: 'a1' })
    const half = (part: 'vocals' | 'music'): MediaAsset => ({ ...ASSET, id: part === 'vocals' ? 'talk' : part, kind: 'audio', hasVideo: false, half: { of: 'film', part, fromMs: 0 } })
    useEditor.setState((s) => ({
      project: { ...s.project, assets: [half('vocals'), half('music')], clips: [clip({ trackId: 'a1' }), clip({ id: 'm', assetId: 'music', trackId: 'a2' })] }
    }))
    const html = panel()
    expect(html).toContain('data-transcript-rows')
    expect(html).toContain(SPLIT_NOTE)
    expect(html).not.toContain(CLIP_ROWS_HINT)
    expect(html).toContain(EDIT_TITLE)
    // A row pressed still takes the playhead to its words, and the cut stays greyed, saying why.
    pressRow(1)
    // 20 s of source, at 2× from 15 s: 2.5 s into the clip, which starts at 4 s.
    expect(state().playhead).toBe(195)
    expect(cutButton()?.props).toMatchObject({ disabled: true, title: SPLIT_NOTE })
    const before = state().project
    state().cutToWords()
    expect(state().project).toBe(before)
    // The Music deleted, the voice is its own to cut.
    useEditor.setState((s) => ({ project: { ...s.project, clips: s.project.clips.filter((c) => c.id === 'c') } }))
    expect(panel()).not.toContain(SPLIT_NOTE)
    pressRow(1)
    expect(cutButton()?.props).toMatchObject({ disabled: false, title: CUT_TITLE })
  })

  it('give way to a note on a picture whose sound is on its own track — a cut would put them out of sync — and Edit still corrects', () => {
    load({ audioDetached: true })
    const html = panel()
    expect(html).toContain(DETACHED_NOTE)
    expect(html).not.toContain('data-transcript-rows')
    expect(html).not.toContain('Cut to these words')
    expect(html).toContain('Listen for')
    expect(html).toContain(EDIT_TITLE)
    expect(editing().map((w) => w.startMs)).toContain(20_000)
  })

  it('give way to a line when the clip plays a part where nothing is said — and offer no Edit, with nothing to correct', () => {
    // 40 s to 70 s of source: past the last row (28 s), before the last word (80 s).
    load({ inPoint: 1200, duration: 450 })
    const html = panel()
    expect(html).toContain(NO_WORDS_TEXT)
    expect(html).not.toContain('data-transcript-rows')
    expect(html).not.toContain(EDIT_TITLE)
    expect(html).toContain('Listen for')
  })
})

describe('picking a run, and Cut to these words', () => {
  it('a click and a shift-click pick rows; the playhead goes to where the cut opens; the line says its length on the timeline', () => {
    load()
    const w = played()
    pressRow(1)
    pressRow(2, true)
    const run = runFromRows(w, 1, 2)
    expect(state().clipRun?.clipId).toBe('c')
    expect(state().clipRun?.run).toEqual(run)
    // Picking is not an edit.
    expect(state().past).toHaveLength(0)
    const cut = cutFrames(theClip(), w.words[run.from].startMs, w.words[run.to].endMs, FPS)!
    expect(state().playhead).toBe(cut.from)
    // 20 000 to 25 500 ms of source is 5.5 s — at 2×, 2.75 s on the timeline; the last word's end frame ceiled, 83 frames.
    expect(cut.to - cut.from).toBe(83)
    const html = panel()
    expect(html).toContain(`<span class="tabular-nums">${formatMark(((cut.to - cut.from) / FPS) * 1000)}</span> selected`)
    expect(formatMark(((cut.to - cut.from) / FPS) * 1000)).toBe('0:02.8')
    expect(html).not.toContain(CLIP_ROWS_HINT)
    expect(cutButton()?.props.disabled).toBe(false)
  })

  it('Cut to these words trims the clip to clipToRange’s in-point and length in ONE undo step; one undo puts it back', () => {
    load()
    const before = theClip()
    const w = played()
    pressRow(1)
    pressRow(2, true)
    const run = runFromRows(w, 1, 2)
    const predicted = clipToRange(state().project, 'c', w.words[run.from].startMs, w.words[run.to].endMs).project.clips.find((c) => c.id === 'c')!
    ;(cutButton()!.props.onClick as () => void)()

    const after = theClip()
    expect(after).toEqual(predicted)
    expect(after).toMatchObject({ start: 120, inPoint: 600, duration: 83, speed: 2 })
    expect(state().past).toHaveLength(1)
    expect(state().clipRun).toBeNull()
    // The clip now plays just the run: its rows are those two.
    expect(rowsHosts().filter((h) => h.props['data-row'] !== undefined)).toHaveLength(2)

    state().undo()
    expect(theClip()).toEqual(before)
  })

  it('a pick made over other words — the clip trimmed since — is not shown, and the cut is greyed again', () => {
    load()
    pressRow(1)
    expect(cutButton()?.props.disabled).toBe(false)
    // Trimmed on the timeline: the clip now plays from 22 s, so its words are other words.
    state().update((p) => ({ ...p, clips: p.clips.map((c) => (c.id === 'c' ? { ...c, inPoint: 660, duration: 600 } : c)) }))
    expect(cutButton()?.props.disabled).toBe(true)
    expect(panel()).toContain(CLIP_ROWS_HINT)
    expect(panel()).not.toMatch(/<\/span> selected/)
  })
})

describe('Edit', () => {
  it('corrects the clip’s word by the WHOLE transcript’s index — past the words before the clip, across a gap an emptied word left', () => {
    // "zulu." (index 0) emptied: nothing is renumbered, so a word's index is its position + 1 from here on.
    const gapped = withWordText(TALK, 0, '')
    expect(gapped.words[0].index).toBe(1)
    // From 20 s of source: the first row (16 s) is before the clip.
    load({ inPoint: 600 }, gapped)
    const words = clipWords(gapped, clipSourceWindow(theClip(), FPS))!
    expect(words.first).toBe(4)
    const list = hosts(createElement(EditClipWords, { clip: theClip(), transcript: gapped, words }))
    // The second row's "charlie", at 20 800 ms: position 2 in the clip's words, 6 in the whole, index 7.
    const charlie = list.find((h) => h.type === 'EditableWord' && (h.props.word as Word).startMs === 20_800)!
    expect((charlie.props.word as Word).index).toBe(2)
    ;(charlie.props.onEdit as (text: string) => void)('Charlie')
    const changed = state().project.transcripts.talk.words.filter((w) => w.text === 'Charlie')
    expect(changed.map((w) => [w.index, w.startMs])).toEqual([[7, 20_800]])
    // One correction, one undo step.
    expect(state().past).toHaveLength(1)
  })

  it('lists a word the clip’s edge cuts through — not one of its rows, but burned into its captions — and corrects it', () => {
    // From 20 200 ms of source: the second row's "alpha" (20 000–20 300) has its middle before the clip and its end inside it.
    load({ inPoint: 606 })
    const rowWords = played().words.map((w) => w.startMs)
    expect(rowWords).not.toContain(20_000)
    const listed = editing()
    expect(listed.map((w) => w.startMs)).toContain(20_000)
    expect(listed.map((w) => w.startMs).slice(1)).toEqual(rowWords)
    const html = renderToStaticMarkup(createElement(TranscriptBody, { clip: theClip(), transcript: TALK, editing: true }))
    expect(html).toContain('Click a word to correct it')
    // Corrected from here, it lands on the whole transcript's word: zulu, then the first row's four, so index 5.
    const alpha = hosts(createElement(TranscriptBody, { clip: theClip(), transcript: TALK, editing: true })).find(
      (h) => h.type === 'EditableWord' && (h.props.word as Word).startMs === 20_000
    )!
    ;(alpha.props.onEdit as (text: string) => void)('Alfa')
    expect(state().project.transcripts.talk.words.filter((w) => w.text === 'Alfa').map((w) => [w.index, w.startMs])).toEqual([[5, 20_000]])
  })
})

/* ------------------------------------------------------ the tile's Transcribe */

describe('the tile’s own Transcribe', () => {
  /*
   * Greyed as the Media pool's is (docs/CLIPS.md §3a.4 "Grey every Python
   * control by its own method"): by asr.transcribe and the speech model on
   * disk, never by a process being up. It was gated by nothing but a
   * transcription already running, so with no helper and no model it was
   * pressable, and ended in a notification instead of the pointer or the
   * sized press (a verifier's finding).
   */
  const helloWith = (capabilities: string[]): HelloResult => ({
    protocolVersion: 1,
    python: '3.12.10',
    platform: 'Windows-AMD64',
    capabilities,
    degraded: {},
    executable: 'C:\\Python312\\python.exe',
    prefix: 'C:\\Python312',
    path: []
  })
  const ready = (capabilities: string[]): SidecarStatus => ({ state: 'ready', hello: helloWith(capabilities), source: { kind: 'env', python: 'C:\\Python312\\python.exe' } })
  const SPEECH: SpeechModelStatus = { present: false, bytes: 486_539_264, label: 'the speech model', host: 'huggingface.co', model: 'small' }

  function withHelper(status: SidecarStatus | null, speechModel: SpeechModelStatus | null, transcript: Transcript | null = null): void {
    load({}, transcript)
    useEditor.setState({ helperStatus: status, speechModel, speechChoice: speechModel?.model ?? null })
  }

  /** The tile's Transcribe: the one button whose words are about transcribing. */
  function transcribeButton(html: string): string {
    const found = [...html.matchAll(/<button[^>]*>(?:Transcribe|Transcribe again with these words|Transcribing…)<\/button>/g)].map((m) => m[0])
    expect(found, 'one Transcribe button in the tile').toHaveLength(1)
    return found[0]
  }
  const pointers = (html: string): number => [...html.matchAll(/data-helper-pointer=""/g)].length

  it('is greyed with no helper installed, its title saying where the Install is, and the pointer under it', () => {
    withHelper({ state: 'absent', offer: { supported: true, kind: 'install', bytes: 1, bytesOnDisk: 1, hosts: [] } }, null)
    const html = panel()
    const button = transcribeButton(html)
    expect(button).toContain('disabled=""')
    expect(button).toContain(`title="${TRANSCRIBE_NEEDS_HELPER}"`)
    expect(pointers(html)).toBe(1)
    expect(html).toContain(`title="${POINTER_TITLE}"`)
  })

  it('is greyed for a ready helper without asr.transcribe, and for a bare interpreter', () => {
    for (const status of [ready([SIDECAR_METHODS.beats, SIDECAR_METHODS.faces]), ready([])]) {
      withHelper(status, { ...SPEECH, present: true })
      const html = panel()
      expect(transcribeButton(html)).toContain('disabled=""')
      expect(transcribeButton(html)).toContain(`title="${TRANSCRIBE_NEEDS_HELPER}"`)
      expect(pointers(html)).toBe(1)
    }
  })

  it('is greyed "needs the speech model" with the method and no model, the sized press under it', () => {
    withHelper(ready([SIDECAR_METHODS.transcribe]), { ...SPEECH })
    const html = panel()
    const button = transcribeButton(html)
    expect(button).toContain('disabled=""')
    expect(button).toContain(`title="${NEEDS_SPEECH_MODEL}"`)
    expect(html).toContain(`>${speechModelLabel(SPEECH)}</button>`)
    expect(pointers(html)).toBe(0)
  })

  it('says the helper is starting before main has answered', () => {
    withHelper(null, null)
    const html = panel()
    expect(transcribeButton(html)).toContain('disabled=""')
    expect(transcribeButton(html)).toContain('title="the AI helper is starting"')
    expect(pointers(html)).toBe(0)
  })

  it('can be pressed with the method and the model on disk, its title as before, and again over a transcript', () => {
    withHelper(ready([SIDECAR_METHODS.transcribe]), { ...SPEECH, present: true })
    const fresh = transcribeButton(panel())
    expect(fresh).not.toContain('disabled=""')
    expect(fresh).toContain('title="Transcribe this clip, listening for these words"')
    withHelper(ready([SIDECAR_METHODS.transcribe]), { ...SPEECH, present: true }, TALK)
    const again = panel()
    expect(again).toContain('>Transcribe again with these words</button>')
    expect(transcribeButton(again)).not.toContain('disabled=""')
    expect(pointers(again)).toBe(0)
  })

  it('is gated on the CHOSEN model, its "Transcribe again with these words" too, with the chosen model’s sized press', async () => {
    const statusOf = (model: SpeechModelName, present: boolean): SpeechModelStatus => ({ ...SPEECH, present, bytes: speechModelPin(model).bytes, model })
    const onDisk: Partial<Record<SpeechModelName, boolean>> = { small: true }
    vi.stubGlobal('window', {
      forge: {
        setSetting: async () => ({}),
        speechModel: async (request: { model?: SpeechModelName }) => statusOf(request.model ?? 'small', onDisk[request.model ?? 'small'] === true)
      }
    })
    withHelper(ready([SIDECAR_METHODS.transcribe]), statusOf('small', true), TALK)
    useEditor.setState({ speechModels: { small: statusOf('small', true) } })
    expect(transcribeButton(panel())).not.toContain('disabled=""')
    await state().chooseSpeechModel('medium')
    const html = panel()
    expect(html).toContain('Transcribe again with these words')
    expect(transcribeButton(html)).toContain('disabled=""')
    expect(transcribeButton(html)).toContain(`title="${NEEDS_SPEECH_MODEL}"`)
    expect(html).toContain(`>${speechModelLabel({ bytes: 1_530_571_735 })}</button>`)
    onDisk['large-v3'] = true
    await state().chooseSpeechModel('large-v3')
    const again = panel()
    expect(transcribeButton(again)).not.toContain('disabled=""')
    expect(transcribeButton(again)).toContain('title="Transcribe this clip again with these words — corrections made here are replaced"')
    expect(again).not.toContain('Get the speech model')
  })
})

/* ------------------------------------------- Round 6: sound, and a running Transcribe */

describe('a clip with nothing to transcribe (fine-tuning Round 6, item 12)', () => {
  const TRANSCRIBE = /<button[^>]*>(?:Transcribe|Transcribe again with these words|Transcribing…)<\/button>/g
  const tileText = (): string => {
    const line = hosts(createElement(TranscriptTile)).find((h) => h.props['data-transcript-tile-line'] !== undefined)!
    return textOf(line.props.children as ReactNode)
  }
  /** The talk's clip, its file made `patch`: a photo, a silent video, music. */
  function loadAs(patch: Partial<MediaAsset>, transcript: Transcript | null = null): void {
    load({}, transcript)
    useEditor.setState((s) => ({ project: { ...s.project, assets: s.project.assets.map((a) => (a.id === 'talk' ? { ...a, ...patch } : a)) } }))
  }

  it('a photo clip: the tile and the panel say it has no sound to transcribe, with no Listen for and no Transcribe', () => {
    loadAs({ kind: 'image', hasAudio: false, fps: null })
    expect(tileText()).toBe(NO_SOUND_TEXT)
    const html = panel()
    expect(html).toContain(`>${NO_SOUND_TEXT}<`)
    expect(html).not.toContain('No transcript yet')
    expect([...html.matchAll(TRANSCRIBE)]).toHaveLength(0)
    expect(html).not.toContain('forge-vocabulary')
    expect(html).not.toContain('Listen for')
  })

  it('a silent video: the same line, no Listen for, no Transcribe', () => {
    // MUTATION (nothingToTranscribe reads `asset.kind === 'image'` only, as the panel did): fails here.
    loadAs({ hasAudio: false })
    expect(tileText()).toBe(NO_SOUND_TEXT)
    const html = panel()
    expect(html).toContain(`>${NO_SOUND_TEXT}<`)
    expect([...html.matchAll(TRANSCRIBE)]).toHaveLength(0)
    expect(html).not.toContain('forge-vocabulary')
  })

  it('a video with sound, and music: unchanged, the no-transcript line and one Transcribe', () => {
    for (const patch of [{}, { kind: 'audio' as const, hasVideo: false, width: null, height: null }]) {
      loadAs(patch)
      expect(tileText()).toBe(TILE_NO_TRANSCRIPT)
      const html = panel()
      expect(html).not.toContain(NO_SOUND_TEXT)
      expect(html).toContain('No transcript yet')
      expect([...html.matchAll(TRANSCRIBE)]).toHaveLength(1)
      expect(html).toContain('forge-vocabulary')
    }
  })

  it('a silent video that HAS words (a link’s, landed on it): its rows and its Listen for, never the no-sound line', () => {
    loadAs({ hasAudio: false }, TALK)
    expect(tileText()).toBe(`${TALK.language} · ${TALK.words.length} words`)
    const html = panel()
    expect(html).not.toContain(NO_SOUND_TEXT)
    expect(html).toContain('data-transcript-rows')
    expect(html).toContain('forge-vocabulary')
  })
})

describe('the tile’s Transcribe while it runs (fine-tuning Round 6, item 9)', () => {
  const STOP = 'Stop transcribing'
  function running(progress: number | null, message?: string): void {
    load({}, null)
    useEditor.setState({ transcribing: { talk: { progress, ...(message ? { message } : {}) } } })
  }
  /** The Vocabulary's hosts, drawn inside a render so its own hooks have a component to belong to. */
  function vocabularyHosts(): Host[] {
    let found: Host[] = []
    function Probe(): null {
      found = hosts(Vocabulary({ assetId: 'talk', hasTranscript: false }))
      return null
    }
    renderToStaticMarkup(createElement(Probe))
    return found
  }

  it('keeps the button’s text alone, with the percent and the Stop beside it, and none of the helper’s own message', () => {
    running(0.25, 'loading the small model from a made-up cache')
    const html = panel()
    const busy = [...html.matchAll(/<button[^>]*>(?:Transcribe|Transcribe again with these words|Transcribing…)<\/button>/g)].map((m) => m[0])
    expect(busy).toHaveLength(1)
    expect(busy[0]).toContain('>Transcribing…</button>')
    // MUTATION (the percent drawn inside the button): the matcher above finds none.
    expect(html).toContain('>25%</span>')
    expect(html).toContain(`title="${STOP}"`)
    expect(html).toContain(`aria-label="${STOP}"`)
    expect(html).not.toContain('made-up cache')
    // One Stop, in the running row.
    expect([...html.matchAll(/data-transcribe-stop=""/g)]).toHaveLength(1)
  })

  it('shows no percent until the helper says how far', () => {
    running(null)
    const html = panel()
    expect(html).toContain('>Transcribing…</button>')
    // MUTATION (the percent drawn whatever progress is, as 0%): fails here.
    expect(html).not.toMatch(/\d+%/)
    expect(html).toContain(`title="${STOP}"`)
  })

  it('its Stop cancels this clip’s file, and only while it runs', () => {
    running(0.4)
    const cancelled: string[] = []
    useEditor.setState({ cancelTranscribe: (id: string) => void cancelled.push(id) })
    const stop = vocabularyHosts().find((h) => h.props['data-transcribe-stop'] !== undefined)
    expect(stop?.props.title).toBe(STOP)
    expect(stop?.props['aria-label']).toBe(STOP)
    ;(stop!.props.onClick as () => void)()
    // MUTATION (the X wired to cancelTranscribe(asset another id)): fails here.
    expect(cancelled).toEqual(['talk'])
    useEditor.setState({ transcribing: {} })
    expect(vocabularyHosts().some((h) => h.props['data-transcribe-stop'] !== undefined)).toBe(false)
    expect(panel()).not.toContain(STOP)
  })
})
