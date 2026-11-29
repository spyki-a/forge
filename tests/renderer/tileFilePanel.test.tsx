import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createElement, isValidElement, type ReactNode } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { emptyProject, type MediaAsset } from '@shared/timeline'
import type { Transcript } from '@shared/transcript'
import { runFromRows } from '@shared/ingest/wordRun'
import { SIDECAR_METHODS } from '@shared/sidecar/protocol'
import type { SidecarStatus } from '@shared/sidecar/status'
import { NEEDS_SPEECH_MODEL } from '@shared/asr/speechModel'
import { CLIP_IT_CARD, CLIP_IT_CARD_FILE_TITLE, CLIP_IT_CARD_TITLE, cardKey } from '@shared/bestclips/cardClip'
import { BEST_CLIPS_NEEDS_TRANSCRIPT, BEST_CLIPS_NEEDS_WHISPER } from '@shared/bestclips/session'
import { fileSourceKey } from '@shared/tileSource'
import { linkCacheKey, parseLink } from '@shared/ingest/url'
import { LISTEN_BUSY } from '@shared/ingest/listen'

/*
 * The URL tile and the fold-out with the person's OWN video as the source
 * (the clip maker's lane 2, piece 2, designs 6 to 9), rendered and pressed
 * as tests/renderer/ingestPanel.test.tsx does: the store mocked to a plain
 * selector over the REAL store's state, so every press runs the real action.
 * Every word is made up.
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
const { IngestPanel, CHOOSE, CHOOSE_TITLE, BACK_TO_LINK_TITLE, LinkBox, SourceFileBox } = await import('../../src/renderer/src/components/IngestPanel')
const LT = await import('../../src/renderer/src/components/tools/LinkTranscript')
const { BestClips, BestClipsCards, BestClipsPointer, FOLDOUT_CLIPS_NO_FILE_WORDS } = await import('../../src/renderer/src/components/tools/BestClips')
const { WordsSwitch, FoldoutTranscriptFace, FOLDOUT_FILE_WORDS, FOLDOUT_LINK_WORDS, FOLDOUT_FILE_EMPTY, FOLDOUT_LINK_EMPTY } = await import('../../src/renderer/src/components/Foldout')

const FPS = 30
const state = () => useEditor.getState()

const ASSET: MediaAsset = {
  id: 'talk-file',
  path: '/media/talk.mp4',
  name: 'made-up talk.mp4',
  kind: 'video',
  durationFrames: 60 * FPS,
  width: 1920,
  height: 1080,
  fps: FPS,
  hasVideo: true,
  hasAudio: true,
  size: 1
}

/** Four rows of four made-up words, at 1, 5, 9 and 13 s, each row a sentence. */
function words(): Transcript {
  const NAMES = ['alpha', 'bravo', 'charlie', 'delta']
  const list = [1000, 5000, 9000, 13_000].flatMap((at, r) =>
    NAMES.map((name, k) => ({ index: r * 4 + k, text: k === 3 ? `${name}${r}.` : name, startMs: at + k * 400, endMs: at + k * 400 + 350, confidence: null }))
  )
  return {
    assetId: ASSET.id,
    language: 'en',
    model: 'made-up',
    durationMs: 20_000,
    words: list,
    segments: [0, 1, 2, 3].map((r) => ({ id: `s${r}`, startMs: list[r * 4].startMs, endMs: list[r * 4 + 3].endMs, text: list.slice(r * 4, r * 4 + 4).map((w) => w.text).join(' '), wordStart: r * 4, wordEnd: r * 4 + 3 }))
  }
}

const ready = (): SidecarStatus =>
  ({ state: 'ready', hello: { capabilities: [SIDECAR_METHODS.transcribe] } }) as unknown as SidecarStatus

/** The file in the project and the tile's source, with or without its words. */
function fileSource(withWords: boolean): void {
  const base = emptyProject()
  useEditor.setState({
    project: { ...base, settings: { ...base.settings, fps: FPS }, assets: [ASSET], transcripts: withWords ? { [ASSET.id]: words() } : {} },
    tileFile: { assetId: ASSET.id, words: null, run: null, anchorRow: null, clipped: false, failed: false }
  })
}

beforeEach(() => {
  vi.stubGlobal('window', { forge: {} })
  useEditor.setState(useEditor.getInitialState())
})

afterEach(() => {
  vi.unstubAllGlobals()
})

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

const html = (c: () => ReactNode): string => renderToStaticMarkup(createElement(c))
const buttons = (c: () => ReactNode): Host[] => hosts(createElement(c)).filter((h) => h.type === 'button')
const named = (c: () => ReactNode, label: string): Host | undefined => buttons(c).find((b) => textOf(b.props.children as ReactNode).trim() === label)

describe('the tile with your own video as its source (design 6)', () => {
  it('the link box has a quiet Choose beside Download, which calls the store’s Choose', () => {
    let pressed = 0
    useEditor.setState({ chooseSourceFile: async () => void pressed++ })
    const choose = named(LinkBox, CHOOSE)!
    expect(choose.props.title).toBe(CHOOSE_TITLE)
    // Quiet: not the solid accent an action that downloads wears.
    expect(String(choose.props.className)).not.toContain('bg-accent-500')
    ;(choose.props.onClick as () => void)()
    expect(pressed).toBe(1)
    // Download is still there, after it (the sketch's order).
    const all = buttons(LinkBox)
    expect(all.findIndex((b) => b.props['data-choose'] !== undefined)).toBeLessThan(all.findIndex((b) => b.props['data-get'] !== undefined))
  })

  it('shows the file’s name read-only with a way back to a link, and draws no Download, kinds, range or Get transcript — but Best clips as for a link', () => {
    fileSource(false)
    const tile = html(IngestPanel)
    expect(tile).toContain('made-up talk.mp4')
    expect(tile).toContain(`title="${BACK_TO_LINK_TITLE}"`)
    expect(tile).not.toContain('data-get')
    expect(tile).not.toContain('data-choose')
    expect(tile).not.toContain('data-want')
    expect(tile).not.toContain('Just a part of it')
    expect(tile).not.toContain('Get transcript')
    expect(tile).not.toContain('placeholder="Paste a video link"')
    expect(tile).toContain('data-best-row')
    expect(tile).toContain('data-best-analyse')
    expect(tile).toContain(LT.WHISPER_BUTTON)
    // Whisper's lines, not a link's status lines, under Get transcript's row.
    expect(tile).toContain('data-whisper-status')
    // The way back clears the source; the file stays.
    const back = hosts(createElement(SourceFileBox)).find((h) => h.props['data-source-back'] !== undefined)!
    ;(back.props.onClick as () => void)()
    expect(state().tileFile).toBeNull()
    expect(state().project.assets).toHaveLength(1)
    expect(html(IngestPanel)).toContain('placeholder="Paste a video link"')
  })

  it('with a link in the box and no file, nothing of the file is drawn', () => {
    const tile = html(IngestPanel)
    expect(tile).not.toContain(LT.WHISPER_BUTTON)
    expect(tile).not.toContain('data-source-file')
    expect(tile).toContain('Get transcript')
  })

  /*
   * What only a LINK draws carries `data-link-only`, and the page's census
   * leaves it out of what a file's state is counted against (harness/census.ts
   * LINK_ONLY). Found on the page, 2026-11-29: the empty tile shows "Get
   * transcript", a file with no speech model shows "Get the speech model" in
   * its place, and that press's row ("Get", a part) was read absent. The rule
   * the census leans on is the second half here: with a file, NOTHING marked
   * is drawn.
   */
  it('marks what only a link draws (the box, the kinds, Just a part of it and its range, Get transcript), and draws none of it for a file', () => {
    const marked = (tile: string): string[] => [...tile.matchAll(/<\w+(?=[^>]*\sdata-link-only="")[^>]*>/g)].map((m) => m[0])
    state().setIngest({ url: 'https://example.com/watch?v=made-up', useRange: true })
    const tile = html(IngestPanel)
    // Get transcript's own button is one of them: the label the census tripped on.
    expect(tile).toMatch(/<button(?=[^>]*\sdata-link-only="")[^>]*>(?:(?!<\/button>)[\s\S])*Get transcript<\/button>/)
    // The box's row, the kinds' row, Just a part of it's row and the range's box: each root is marked.
    expect(hosts(createElement(LinkBox))[0].props['data-link-only']).toBe('')
    expect(marked(tile).some((tag) => tag.includes('data-fold-down='))).toBe(true)
    const part = tile.indexOf('data-just-a-part=""')
    expect(part).toBeGreaterThan(-1)
    expect(tile.lastIndexOf('data-link-only=""', part)).toBeGreaterThan(tile.lastIndexOf('data-fold-down=', part))
    expect(marked(tile).length).toBeGreaterThanOrEqual(5)

    fileSource(false)
    expect(marked(html(IngestPanel))).toEqual([])
  })
})

describe('Transcribe with Whisper (design 7), gated as every transcription is', () => {
  it('no AI helper: greyed, its title the reason, and the pointer to Settings under the row', () => {
    fileSource(false)
    useEditor.setState({ helperStatus: { state: 'failed', error: 'none' } as unknown as SidecarStatus })
    const button = named(LT.TranscribeWithWhisper, LT.WHISPER_BUTTON)!
    expect(button.props.disabled).toBe(true)
    expect(String(button.props.title)).toContain('needs the AI helper')
    expect(html(LT.FileWordsStatus)).toContain('data-helper-pointer')
  })

  it('the speech model not on this computer: greyed, and the speech model’s own sized press is offered; nothing else downloads', () => {
    fileSource(false)
    useEditor.setState({
      helperStatus: ready(),
      speechModel: { present: false, bytes: 464_000_000, label: 'the speech model', host: 'example.invalid', model: 'small' } as never
    })
    const button = named(LT.TranscribeWithWhisper, LT.WHISPER_BUTTON)!
    expect(button.props.disabled).toBe(true)
    expect(button.props.title).toBe(NEEDS_SPEECH_MODEL)
    expect(html(LT.FileWordsStatus)).toContain('data-speech-press')
  })

  it('ready: pressable, its title naming the speech model chosen in Settings; again with words, the title says they are replaced', () => {
    fileSource(false)
    useEditor.setState({ helperStatus: ready(), speechChoice: 'medium', speechModel: { present: true, bytes: 1, label: 'x', host: 'x', model: 'medium' } as never })
    let button = named(LT.TranscribeWithWhisper, LT.WHISPER_BUTTON)!
    expect(button.props.disabled).toBe(false)
    expect(button.props.title).toBe(LT.whisperTitle('medium'))
    expect(html(LT.FileWordsStatus)).toContain(LT.FILE_NO_WORDS)
    fileSource(true)
    button = named(LT.TranscribeWithWhisper, LT.WHISPER_BUTTON)!
    expect(button.props.title).toBe(LT.whisperAgainTitle('medium'))
    expect(html(LT.FileWordsStatus)).not.toContain(LT.FILE_NO_WORDS)
  })

  it('a press whose words land opens the panel beside the picture on them; one that failed leaves it shut', async () => {
    fileSource(true)
    useEditor.setState({ helperStatus: ready(), speechModel: { present: true, bytes: 1, label: 'x', host: 'x', model: 'small' } as never })
    let answer = 'failed'
    useEditor.setState({ transcribeSourceFile: async () => answer as never })
    const press = async (): Promise<void> => {
      await (named(LT.TranscribeWithWhisper, LT.WHISPER_BUTTON)!.props.onClick as () => Promise<void> | void)()
      await new Promise((r) => setTimeout(r, 0))
    }
    await press()
    expect(state().foldout.open).toBe(false)
    answer = 'done'
    await press()
    expect(state().foldout).toMatchObject({ open: true, tab: 'transcript', words: 'link' })

    // Pressed for the file, ended after the way back to a link that has words: the panel is not opened on the link's.
    state().closeFoldout()
    const url = 'https://www.youtube.com/watch?v=madeupvid01'
    useEditor.setState((s) => ({
      ingest: { ...s.ingest, url },
      urlSource: { linkKey: linkCacheKey(parseLink(url)!), url, meta: null, fetchedAt: null, transcript: words(), tracks: [{ key: 'en', kind: 'manual' }], language: 'en', status: 'ready', error: null, run: null, anchorRow: null, clipped: false } as never,
      transcribeSourceFile: async () => {
        useEditor.setState({ tileFile: null })
        return 'done' as never
      }
    }))
    await press()
    expect(state().tileFile).toBeNull()
    expect(state().foldout.open).toBe(false)
  })

  it('while it runs: the running line with its per cent and a Stop that cancels this file; after a failure, the failure line', () => {
    fileSource(false)
    useEditor.setState({ helperStatus: ready(), transcribing: { [ASSET.id]: { progress: 0.4 } } })
    const running = html(LT.FileWordsStatus)
    expect(running).toContain(LT.WHISPER_RUNNING)
    expect(running).toContain('40%')
    const cancelled: string[] = []
    useEditor.setState({ cancelTranscribe: (id: string) => void cancelled.push(id) })
    const stop = hosts(createElement(LT.FileWordsStatus)).find((h) => h.props['data-whisper-stop'] !== undefined)!
    ;(stop.props.onClick as () => void)()
    expect(cancelled).toEqual([ASSET.id])
    expect(named(LT.TranscribeWithWhisper, LT.WHISPER_BUTTON)!.props.disabled).toBe(true)

    useEditor.setState({ transcribing: {}, tileFile: { ...state().tileFile!, failed: true }, speechModel: { present: true, bytes: 1, label: 'x', host: 'x', model: 'small' } as never })
    expect(html(LT.FileWordsStatus)).toContain(LT.WHISPER_FAILED)
    // The speech model gone since (a failure can take it): no "try again" beside a greyed button; the sized press says what is missing.
    useEditor.setState({ speechModel: null })
    expect(html(LT.FileWordsStatus)).not.toContain(LT.WHISPER_FAILED)
  })
})

describe('a link’s Whisper press still running once the box no longer holds that link', () => {
  const LISTEN = { linkKey: 'MadeUpTalkQ', url: 'https://www.youtube.com/watch?v=MadeUpTalkQ', stage: 'words' as const, progress: 0.3 }

  it('with your own video as the source: the line and its Stop under the row, and the file’s Whisper greyed, saying why; its press refused', async () => {
    fileSource(false)
    useEditor.setState({ helperStatus: ready(), speechModel: { present: true, bytes: 1, label: 'x', host: 'x', model: 'small' } as never, linkListen: LISTEN })
    const tile = html(IngestPanel)
    // MUTATION (FileWordsStatus without ListenElsewhere): neither the line nor a Stop is anywhere.
    expect(tile).toContain(LT.LISTEN_ELSEWHERE)
    const cancels: number[] = []
    useEditor.setState({ cancelListen: () => void cancels.push(1) })
    const stop = hosts(createElement(LT.LinkTranscriptStatus)).find((h) => h.props['data-listen-stop'] !== undefined)!
    expect(stop.props.title).toBe(LT.STOP_LISTEN)
    ;(stop.props.onClick as () => void)()
    expect(cancels).toEqual([1])
    // One press at a time on the one AI helper.
    const whisper = named(LT.TranscribeWithWhisper, LT.WHISPER_BUTTON)!
    expect(whisper.props.disabled).toBe(true)
    expect(whisper.props.title).toBe(LISTEN_BUSY)
    const transcribed: string[] = []
    useEditor.setState({ transcribeAsset: async (id: string) => (transcribed.push(id), 'done') } as never)
    expect(await state().transcribeSourceFile()).toBe('refused')
    expect(transcribed).toEqual([])
  })

  it('with the box empty (Choose, then the way back): the line and its Stop still there', () => {
    useEditor.setState({ linkListen: LISTEN })
    state().setIngest({ url: '' })
    // MUTATION (LinkWhisperStatus returning null on an empty box): the press runs on unseen and unstoppable.
    expect(html(LT.LinkTranscriptStatus)).toContain(LT.LISTEN_ELSEWHERE)
    expect(hosts(createElement(LT.LinkTranscriptStatus)).some((h) => h.props['data-listen-stop'] !== undefined)).toBe(true)
    // Nothing running: nothing drawn.
    useEditor.setState({ linkListen: null })
    expect(html(LT.LinkTranscriptStatus)).not.toContain(LT.LISTEN_ELSEWHERE)
  })

  it('while your own video’s Whisper runs, Best clips’ pointer does not send the owner to the greyed button', () => {
    fileSource(false)
    useEditor.setState({ helperStatus: ready(), transcribing: { [ASSET.id]: { progress: 0.4 } } })
    // MUTATION (the pointer ignoring the file's running press): BEST_CLIPS_NEEDS_WHISPER drawn.
    expect(html(BestClipsPointer)).not.toContain(BEST_CLIPS_NEEDS_WHISPER)
    useEditor.setState({ transcribing: {} })
    expect(html(BestClipsPointer)).toContain(BEST_CLIPS_NEEDS_WHISPER)
  })
})

describe('the words of your own video beside the picture, and Clip it (design 8)', () => {
  it('the rows, a run picked, and ONE button: Clip it (not Clip download), no chapter chips; once placed, the line and Add another clip', () => {
    fileSource(true)
    expect(html(LT.LinkWords)).toContain('data-transcript-rows')
    state().setUrlRun(runFromRows(words(), 1, 2))
    // setUrlRun picked over the project's words of the file: the same transcript object.
    useEditor.setState((s) => ({ tileFile: { ...s.tileFile!, words: s.project.transcripts[ASSET.id] } }))
    const panel = html(LT.LinkWords)
    expect(panel).not.toContain('Clip download')
    expect(panel).not.toContain('data-chapter')
    const clip = named(LT.LinkWords, CLIP_IT_CARD)!
    expect(clip.props.title).toBe(LT.CLIP_IT_FILE_TITLE)
    expect(clip.props.disabled).toBe(false)
    ;(clip.props.onClick as () => void)()
    expect(state().project.clips).toHaveLength(1)
    expect(html(LT.LinkWords)).toContain(LT.FILE_CLIPPED)
    expect(named(LT.LinkWords, 'Add another clip')).toBeDefined()
    expect(html(LT.LinkWords)).not.toContain('when the download is done')
  })

  it('the toggle reads the file’s words, titled for your video; the switch says Your video; the empty line points at Whisper', () => {
    fileSource(true)
    const toggle = hosts(createElement(LT.LinkTranscriptToggle)).find((h) => h.props['data-link-transcript-toggle'] !== undefined)!
    expect(toggle.props.title).toBe(LT.FILE_TRANSCRIPT_TOGGLE_TITLE)
    const sides = (file: boolean): string[] => buttons(() => createElement(WordsSwitch, { shown: 'link', file, onPick: () => undefined })).map((b) => textOf(b.props.children as ReactNode))
    expect(sides(true)).toContain(FOLDOUT_FILE_WORDS)
    expect(sides(true)).not.toContain(FOLDOUT_LINK_WORDS)
    expect(sides(false)).toContain(FOLDOUT_LINK_WORDS)
    const empty = (file: boolean): string => renderToStaticMarkup(createElement(FoldoutTranscriptFace, { words: 'link', ready: false, file }))
    expect(empty(true)).toContain(FOLDOUT_FILE_EMPTY)
    expect(empty(false)).toContain(FOLDOUT_LINK_EMPTY)
  })
})

describe('Best clips on your own video (design 9)', () => {
  it('with no words yet the pointer and the Clips tab point at Whisper, not at Get transcript', () => {
    fileSource(false)
    expect(html(BestClipsPointer)).toContain(BEST_CLIPS_NEEDS_WHISPER)
    expect(html(BestClipsPointer)).not.toContain(BEST_CLIPS_NEEDS_TRANSCRIPT)
    expect(html(BestClipsCards)).toContain(FOLDOUT_CLIPS_NO_FILE_WORDS)
    expect(html(BestClips)).toContain('data-best-analyse')
  })

  it('a card of the file says what is true of it: no download and no link’s credit', () => {
    fileSource(true)
    const t = state().project.transcripts[ASSET.id]!
    const card = { windowId: 'w1', startMs: 1000, endMs: 9000, title: 'A made-up stretch', why: 'made up', words: 8, scoredBy: 'signals' as const }
    useEditor.setState((s) => ({
      bestClips: {
        ...s.bestClips,
        last: { linkKey: fileSourceKey(ASSET.id), targetMs: s.bestClips.targetMs, picks: s.bestClips.picks, transcript: t, result: { cards: [card], candidates: { windows: [] }, note: null, modelNote: null } as never }
      }
    }))
    const clip = named(BestClipsCards, CLIP_IT_CARD)!
    expect(clip.props.title).toBe(CLIP_IT_CARD_FILE_TITLE)
    expect(clip.props.title).not.toBe(CLIP_IT_CARD_TITLE)

    // A link's download being asked for does not hold a card of your own video: Clip it pressable, the question's answers too.
    useEditor.setState((s) => ({ ingest: { ...s.ingest, busy: true } }))
    expect(named(BestClipsCards, CLIP_IT_CARD)!.props.disabled).toBe(false)
    useEditor.setState({ bestClipsQuestion: { key: cardKey(fileSourceKey(ASSET.id), card), card, linkKey: fileSourceKey(ASSET.id), transcript: t } })
    const choices = hosts(createElement(BestClipsCards)).filter((h) => h.props['data-best-choice'] === 'new' || h.props['data-best-choice'] === 'add')
    expect(choices).toHaveLength(2)
    expect(choices.every((c) => c.props.disabled === false)).toBe(true)
  })
})
