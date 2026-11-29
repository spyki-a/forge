import { useCallback, useEffect, useRef, type ReactNode, type RefObject } from 'react'
import { usePanelRef, type PanelImperativeHandle, type PanelSize } from 'react-resizable-panels'
import { X } from 'lucide-react'
import {
  FOLDOUT_OPEN,
  followFoldout,
  foldoutResized,
  foldoutTranscript,
  type FoldoutTab,
  type FoldoutWords
} from '@shared/foldout'
import { clipSelected, sourceIsFile, useEditor, wordsShown } from '../store'
import { ErrorBoundary } from './ErrorBoundary'
import { BestClipsCards } from './tools/BestClips'
import { LinkWords } from './tools/LinkTranscript'
import { TranscriptPanel } from './TranscriptPanel'
import { lit } from './ui/lit'

/**
 * The fold-out panel beside the picture: Clips and Transcript (the clip
 * maker's layout, 2026-11-27; the rules are shared/foldout.ts).
 *
 * The left column is about 240 px and kept the two longest things in the app
 * — the Best clips cards and the transcript rows — with the Trimmer dock
 * opening in the same column under them. They unfold here instead, between
 * the tool strip and the picture, and the picture shrinks beside the panel:
 * it is never covered, and the Preview never moves in the tree (App.tsx).
 *
 * On screen it has no name of its own: a bar with its two tabs, the open one
 * selected, and a close button; under it the open tab's body, which scrolls
 * inside the panel. Each body is in its own error boundary, keyed by the tab,
 * as the Shelf's panels are: a throw in one replaces that body, not the
 * window.
 *
 * Shut, it draws nothing at all — an empty root, so the census and the
 * harness still find the panel by `data-foldout="shut"` — and its Panel is
 * collapsed to zero with its divider disabled (App.tsx `FoldoutDivider`).
 *
 * No transform, filter or backdrop-filter here or on anything around it: the
 * full-window pickers are `fixed`, and any of those on an ancestor would
 * become their containing block (CurveTray.tsx's head comment).
 *
 * No hook but the store's, so a test can call it as a function.
 */

/** The bar's tabs, as a group: its name for a screen reader. */
export const FOLDOUT_TABS_LABEL = 'Clips and transcript'
export const FOLDOUT_CLIPS_TAB = 'Clips'
export const FOLDOUT_TRANSCRIPT_TAB = 'Transcript'
export const FOLDOUT_CLIPS_TAB_TITLE = 'The best clips found in the link or your video'
export const FOLDOUT_TRANSCRIPT_TAB_TITLE = 'The words of the link or your video, or of the selected clip'
export const FOLDOUT_CLOSE_TITLE = 'Close and give the picture its room back'

/** The Transcript tab asked for the link's words, with none ready and no clip selected. */
export const FOLDOUT_LINK_EMPTY = 'No words from a link yet. Paste a link in the URL tile and press Get transcript or Transcribe with Whisper.'
/** The same, while the URL tile's source is the person's own video with no words yet. */
export const FOLDOUT_FILE_EMPTY = 'Your video has no words yet. Press Transcribe with Whisper in the URL tile.'
/** The Transcript tab asked for the selected clip's words, with no clip selected and no link words ready. */
export const FOLDOUT_CLIP_EMPTY = 'Select a clip on the timeline to see its words here.'

/** The Transcript tab's two-way switch, with both transcripts there: its name, and its two sides. */
export const FOLDOUT_WORDS_LABEL = 'Whose words'
export const FOLDOUT_LINK_WORDS = 'The link'
export const FOLDOUT_LINK_WORDS_TITLE = 'The words of the video whose link is in the URL tile'
/** The switch's first side while the URL tile's source is the person's own video. */
export const FOLDOUT_FILE_WORDS = 'Your video'
export const FOLDOUT_FILE_WORDS_TITLE = 'The words of your own video, chosen in the URL tile'
export const FOLDOUT_CLIP_WORDS = 'The selected clip'
export const FOLDOUT_CLIP_WORDS_TITLE = 'The words of the clip selected on the timeline'

const TABS = [
  { id: 'clips', label: FOLDOUT_CLIPS_TAB, title: FOLDOUT_CLIPS_TAB_TITLE },
  { id: 'transcript', label: FOLDOUT_TRANSCRIPT_TAB, title: FOLDOUT_TRANSCRIPT_TAB_TITLE }
] as const satisfies readonly { id: FoldoutTab; label: string; title: string }[]

export function Foldout(): ReactNode {
  const open = useEditor((s) => s.foldout.open)
  const tab = useEditor((s) => s.foldout.tab)
  const openFoldout = useEditor((s) => s.openFoldout)
  const closeFoldout = useEditor((s) => s.closeFoldout)

  if (!open) return <div data-foldout="shut" className="h-full" />

  return (
    <div data-foldout={tab} className="flex h-full min-h-0 min-w-0 flex-col bg-ink-900">
      <div className="flex h-7 shrink-0 items-center gap-1 border-b border-ink-850 pl-1.5 pr-1">
        <div role="tablist" aria-label={FOLDOUT_TABS_LABEL} className="flex min-w-0 items-center gap-1">
          {TABS.map(({ id, label, title }) => (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={tab === id}
              // Only the open tab's panel is in the page, so only it is pointed at.
              aria-controls={tab === id ? `foldout-${id}` : undefined}
              data-foldout-tab={id}
              id={`foldout-tab-${id}`}
              onClick={() => openFoldout(id)}
              title={title}
              className={`rounded px-1.5 py-0.5 text-[10.5px] transition-colors ${
                tab === id
                  ? 'bg-accent-900 text-accent-400'
                  : 'text-ink-500 hover:bg-ink-850 hover:text-ink-300'
              }`}
            >
              {label}
            </button>
          ))}
        </div>
        <button
          type="button"
          data-foldout-close
          onClick={closeFoldout}
          title={FOLDOUT_CLOSE_TITLE}
          aria-label={FOLDOUT_CLOSE_TITLE}
          className="ml-auto flex size-5 shrink-0 items-center justify-center rounded text-ink-500 transition-colors hover:bg-ink-800 hover:text-ink-200"
        >
          <X size={13} />
        </button>
      </div>

      {/* The open tab's body: everything under the bar, scrolled here, cut at the panel's edge. */}
      <div
        id={`foldout-${tab}`}
        role="tabpanel"
        aria-labelledby={`foldout-tab-${tab}`}
        data-foldout-body={tab}
        className="min-h-0 min-w-0 flex-1 overflow-y-auto overflow-x-hidden p-2"
      >
        <ErrorBoundary key={tab}>{tab === 'clips' ? <FoldoutClips /> : <FoldoutTranscript />}</ErrorBoundary>
      </div>
    </div>
  )
}

/**
 * The Clips tab: what Best clips found (tools/BestClips.tsx `BestClipsCards`:
 * the running line, the cards, the notes, or what to press first). Its lines
 * for nothing yet live there with the rest of Best clips' words.
 */
export function FoldoutClips(): ReactNode {
  return <BestClipsCards />
}

/**
 * The Transcript tab: the link's words or the selected clip's, by
 * `foldoutTranscript` — and, when both exist, a small two-way switch at its
 * top to choose (no switch with one).
 *
 * The face sits in its own error boundary, keyed by the words SHOWN: a throw
 * in one transcript is not carried over to the other by the switch, which
 * stays outside it so the person can always switch away.
 *
 * A column the tab's height, so the selected clip's transcript gives its rows
 * what is left and the body scrolls the rest (TranscriptPanel.tsx's own rule,
 * kept in the picture's height, which can be short).
 */
export function FoldoutTranscript(): ReactNode {
  // Three plain values, each its own selector: an object built in a selector is new every time.
  const asked = useEditor((s) => s.foldout.words)
  const link = useEditor((s) => wordsShown(s))
  const clip = useEditor((s) => clipSelected(s))
  const file = useEditor((s) => sourceIsFile(s))
  const openFoldout = useEditor((s) => s.openFoldout)
  const shown = foldoutTranscript(asked, { link, clip })
  return (
    <div data-foldout-transcript="" className="flex h-full min-h-0 flex-col">
      {link && clip && <WordsSwitch shown={shown.words} file={file} onPick={(words) => openFoldout('transcript', words)} />}
      <ErrorBoundary key={`transcript:${shown.words}`}>
        <FoldoutTranscriptFace words={shown.words} ready={shown.ready} file={file} />
      </ErrorBoundary>
    </div>
  )
}

const WORDS_SIDES = [
  { id: 'link', label: FOLDOUT_LINK_WORDS, title: FOLDOUT_LINK_WORDS_TITLE },
  { id: 'clip', label: FOLDOUT_CLIP_WORDS, title: FOLDOUT_CLIP_WORDS_TITLE }
] as const satisfies readonly { id: FoldoutWords; label: string; title: string }[]

/**
 * The two-way switch: the side showing pressed and lit (ui/lit.ts, as every
 * chosen choice is), the other one click away. Its first side says "Your
 * video" where it says "The link" while the URL tile's source is the
 * person's own video (`file`).
 */
export function WordsSwitch({ shown, file = false, onPick }: { shown: FoldoutWords; file?: boolean; onPick: (words: FoldoutWords) => void }): ReactNode {
  const sides = WORDS_SIDES.map((side) => (file && side.id === 'link' ? { ...side, label: FOLDOUT_FILE_WORDS, title: FOLDOUT_FILE_WORDS_TITLE } : side))
  return (
    <div role="group" aria-label={FOLDOUT_WORDS_LABEL} data-foldout-switch="" className="mb-2 flex shrink-0 flex-wrap gap-1.5 px-0.5 pt-0.5">
      {sides.map(({ id, label, title }) => (
        <button
          key={id}
          type="button"
          data-foldout-side={id}
          aria-pressed={shown === id}
          onClick={() => onPick(id)}
          title={title}
          className={`rounded px-2 py-0.5 text-[10.5px] transition-colors ${lit(shown === id)}`}
        >
          {label}
        </button>
      ))}
    </div>
  )
}

/**
 * What the Transcript tab draws for one answer of `foldoutTranscript`: the
 * link's words (tools/LinkTranscript.tsx `LinkWords`: the chapter chips, the
 * rows, the run with its From and To, Clip download, Add another clip), or
 * the selected clip's whole transcript (`TranscriptPanel`: Edit, the rows and
 * Cut to these words, Graphics with Find graphics, Listen for and Transcribe),
 * or the asked one's empty line.
 */
export function FoldoutTranscriptFace({ words, ready, file = false }: { words: FoldoutWords; ready: boolean; file?: boolean }): ReactNode {
  if (ready && words === 'link') {
    return (
      <div data-foldout-words="link">
        <LinkWords />
      </div>
    )
  }
  if (ready) {
    return (
      <div data-foldout-words="clip" className="flex min-h-0 flex-1 flex-col">
        <TranscriptPanel />
      </div>
    )
  }
  // `data-foldout-empty`: the line for nothing yet, which words replace (the census leaves it out of what a state adds to).
  return (
    <div data-foldout-words={words} data-foldout-empty="">
      <Line>{words === 'link' ? (file ? FOLDOUT_FILE_EMPTY : FOLDOUT_LINK_EMPTY) : FOLDOUT_CLIP_EMPTY}</Line>
    </div>
  )
}

function Line({ children }: { children: ReactNode }): ReactNode {
  return <p className="text-[11px] leading-snug text-ink-500">{children}</p>
}

/**
 * The fold-out's Panel, kept in step with the store: the Curve tray's way
 * (CurveTray.tsx `useTrayPanel`), whose comment says why each part is as it is.
 *
 * - The store changes (a toggle, a tab, the close button): the Panel is
 *   resized open to where it was last left, or collapsed to nothing.
 * - The Panel changes (a drag on its divider, its keyboard, the window): its
 *   `onResize` writes into the store whether it is open, so dragging it shut
 *   closes it.
 * Each side acts only when the two disagree (shared/foldout.ts
 * `followFoldout`, `foldoutResized`).
 *
 * Followed by a subscription, not a selector: App calls this, and a selector
 * would re-render the whole window — the Preview among it — on every open.
 */
export function useFoldoutPanel(): {
  panelRef: RefObject<PanelImperativeHandle | null>
  onResize: (size: PanelSize) => void
} {
  const panelRef = usePanelRef()
  const width = useRef<number | string>(FOLDOUT_OPEN)

  useEffect(() => {
    const follow = (open: boolean): void => {
      const panel = panelRef.current
      if (!panel) return
      try {
        // The Group refused (no room): say so, rather than draw the open panel in nothing.
        if (followFoldout(panel, open, width.current) === 'refused') useEditor.getState().closeFoldout()
      } catch {
        // The Group has not laid out yet. Its first onResize reports the real state.
      }
    }
    follow(useEditor.getState().foldout.open)
    return useEditor.subscribe((state, prev) => {
      if (state.foldout.open !== prev.foldout.open) follow(state.foldout.open)
    })
  }, [panelRef])

  const onResize = useCallback((size: PanelSize): void => {
    const now = foldoutResized(size)
    if (now.width !== null) width.current = now.width
    const { foldout, openFoldout, closeFoldout } = useEditor.getState()
    if (now.open !== foldout.open) {
      if (now.open) openFoldout(foldout.tab)
      else {
        /*
         * Shut from the Panel's side: a drag on its divider. On its way shut
         * that drag passed through the floor, which is the last width it
         * recorded — so the next open would be the narrowest panel there is
         * (measured on the page, 2026-11-27: dragged shut from 463 px, opened
         * again at 280). A panel dragged away opens next at its first size;
         * one shut with the close button or a toggle keeps where it was left.
         */
        width.current = FOLDOUT_OPEN
        closeFoldout()
      }
    }
  }, [])

  return { panelRef, onResize }
}
